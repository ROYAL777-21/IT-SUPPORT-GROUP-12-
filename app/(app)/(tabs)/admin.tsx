import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  Button,
  Card,
  Divider,
  EmptyState,
  FilterChip,
  ListItem,
  Screen,
  Text,
  TextField,
} from '@/components';
import { useAuth } from '@/hooks/useAuth';
import type { DirectoryUser, RosterConfig } from '@/models/admin';
import {
  demoteFromSupport,
  getRosterConfig,
  listDirectory,
  listRosterEmails,
  parseRosterEmails,
  promoteToSupport,
  replaceRoster,
  rosterKey,
  setRosterEnforced,
} from '@/services/adminService';
import { useTheme } from '@/theme';

type Section = 'staff' | 'registrations';

/**
 * The admin side. Two jobs: decide who is support staff, and keep the app in
 * step with who Eduvos says is still registered. Everything here is enforced
 * by firestore.rules (`isAdmin()`); this tab only being visible to admins is
 * a convenience.
 */
export default function AdminScreen() {
  const { user, isAdmin } = useAuth();
  const { spacing, colors } = useTheme();

  const [section, setSection] = useState<Section>('staff');
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [roster, setRoster] = useState<Set<string>>(new Set());
  const [config, setConfig] = useState<RosterConfig>({ enforced: false, count: 0, importedAt: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pasted, setPasted] = useState('');
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [people, rosterEmails, rosterConfig] = await Promise.all([
        listDirectory(),
        listRosterEmails(),
        getRosterConfig(),
      ]);
      setDirectory(people);
      setRoster(rosterEmails);
      setConfig(rosterConfig);
    } catch {
      setError('Could not load. Check your connection and that you are signed in as an admin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void load();
    }
  }, [isAdmin, load]);

  const people = useMemo(() => directory.filter((entry) => entry.uid !== user?.uid), [directory, user?.uid]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle
      ? people.filter(
          (entry) =>
            entry.email.toLowerCase().includes(needle) ||
            entry.displayName.toLowerCase().includes(needle),
        )
      : people;
  }, [people, search]);

  const staff = filtered.filter((entry) => entry.isStaff);
  const others = filtered.filter((entry) => !entry.isStaff);

  const notRegistered = useMemo(
    () =>
      config.count > 0
        ? people.filter((entry) => !entry.isStaff && !roster.has(rosterKey(entry.email)))
        : [],
    [people, roster, config.count],
  );

  async function run(task: () => Promise<void>, failure: string) {
    setWorking(true);
    try {
      await task();
      await load();
    } catch {
      Alert.alert('Not saved', failure);
    } finally {
      setWorking(false);
    }
  }

  function confirmRoleChange(person: DirectoryUser) {
    const promoting = !person.isStaff;
    Alert.alert(
      promoting ? 'Make support staff?' : 'Remove support access?',
      promoting
        ? `${person.displayName} will see the whole queue and be able to update every ticket.`
        : `${person.displayName} will go back to a normal student account straight away.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: promoting ? 'Promote' : 'Demote',
          style: promoting ? 'default' : 'destructive',
          onPress: () =>
            void run(
              () => (promoting ? promoteToSupport(person, user?.uid ?? '') : demoteFromSupport(person.uid)),
              'Could not change this role. You may be offline.',
            ),
        },
      ],
    );
  }

  const incoming = useMemo(() => parseRosterEmails(pasted), [pasted]);

  function confirmImport() {
    const incomingSet = new Set(incoming);
    const dropped = people.filter(
      (entry) => !entry.isStaff && roster.has(rosterKey(entry.email)) && !incomingSet.has(rosterKey(entry.email)),
    ).length;
    Alert.alert(
      'Replace the registration list?',
      `${incoming.length} addresses will become the new list.` +
        (dropped > 0 ? ` ${dropped} current student${dropped === 1 ? '' : 's'} will no longer be on it.` : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Import',
          onPress: () =>
            void run(async () => {
              await replaceRoster(incoming);
              setPasted('');
            }, 'The import failed part-way. Run it again — it is safe to repeat.'),
        },
      ],
    );
  }

  function toggleEnforcement() {
    if (!config.enforced && config.count === 0) {
      Alert.alert('Import a list first', 'Turning this on with an empty list would lock every student out.');
      return;
    }
    Alert.alert(
      config.enforced ? 'Stop checking registration?' : 'Start checking registration?',
      config.enforced
        ? 'Everyone with an Eduvos email will be able to use the app again.'
        : `Students whose email is not on the list of ${config.count} will lose access to their tickets. Staff are never affected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: config.enforced ? 'Turn off' : 'Turn on',
          style: config.enforced ? 'default' : 'destructive',
          onPress: () => void run(() => setRosterEnforced(!config.enforced), 'Could not save. You may be offline.'),
        },
      ],
    );
  }

  if (!isAdmin) {
    return (
      <Screen>
        <EmptyState icon="lock-closed-outline" title="Admins only" message="You do not have access to this area." />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <View style={{ paddingTop: spacing.md, gap: spacing.md }}>
        <View>
          <Text variant="title">Admin</Text>
          <Text variant="caption" tone="muted">
            Manage support staff and who counts as a registered student.
          </Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          <FilterChip label="Staff" selected={section === 'staff'} onPress={() => setSection('staff')} />
          <FilterChip
            label="Registrations"
            selected={section === 'registrations'}
            onPress={() => setSection('registrations')}
          />
        </ScrollView>

        {error ? (
          <Card>
            <View style={{ gap: spacing.sm }}>
              <Text variant="body" tone="danger">{error}</Text>
              <Button title="Try again" variant="secondary" onPress={() => void load()} />
            </View>
          </Card>
        ) : null}

        {loading ? (
          <Text variant="caption" tone="muted">Loading…</Text>
        ) : section === 'staff' ? (
          <View style={{ gap: spacing.md }}>
            <TextField
              label="Find a person"
              value={search}
              onChangeText={setSearch}
              placeholder="Name or email"
              autoCapitalize="none"
              autoCorrect={false}
              hint="People appear here after they have signed in to the app once."
            />

            <Text variant="overline" tone="muted">SUPPORT STAFF ({staff.length})</Text>
            {staff.length === 0 ? (
              <Text variant="caption" tone="muted">No staff yet. Promote someone below.</Text>
            ) : (
              <Card flush>
                {staff.map((person, index) => (
                  <View key={person.uid}>
                    {index > 0 ? <Divider /> : null}
                    <ListItem
                      title={person.displayName}
                      subtitle={person.email}
                      leading={<Ionicons name="shield-checkmark" size={20} color={colors.success} />}
                      onPress={() => !working && confirmRoleChange(person)}
                      destructive
                    />
                  </View>
                ))}
              </Card>
            )}

            <Text variant="overline" tone="muted">EVERYONE ELSE ({others.length})</Text>
            {others.length === 0 ? (
              <Text variant="caption" tone="muted">Nobody else has signed in yet.</Text>
            ) : (
              <Card flush>
                {others.map((person, index) => (
                  <View key={person.uid}>
                    {index > 0 ? <Divider /> : null}
                    <ListItem
                      title={person.displayName}
                      subtitle={person.email}
                      leading={<Ionicons name="person-outline" size={20} color={colors.textMuted} />}
                      onPress={() => !working && confirmRoleChange(person)}
                    />
                  </View>
                ))}
              </Card>
            )}

            <Text variant="caption" tone="faint">
              Tap a person to promote or demote them. Accounts given support through the older
              script route must be removed with that script instead.
            </Text>
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            <Card>
              <View style={{ gap: spacing.sm }}>
                <Text variant="bodyStrong">
                  {config.enforced ? 'Checking is ON' : 'Checking is OFF'}
                </Text>
                <Text variant="caption" tone="muted">
                  {config.count > 0
                    ? `${config.count} registered addresses` +
                      (config.importedAt ? ` · imported ${new Date(config.importedAt).toLocaleDateString()}` : '')
                    : 'No list imported yet.'}
                </Text>
                <Text variant="caption" tone="muted">
                  When on, a student who is not on the list can no longer see or log tickets and is
                  shown a message explaining why.
                </Text>
                <Button
                  title={config.enforced ? 'Turn checking off' : 'Turn checking on'}
                  variant={config.enforced ? 'secondary' : 'primary'}
                  loading={working}
                  onPress={toggleEnforcement}
                />
              </View>
            </Card>

            <TextField
              label="Paste the current list from Eduvos"
              value={pasted}
              onChangeText={setPasted}
              multiline
              numberOfLines={6}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={'student1@vossie.net\nstudent2@vossie.net'}
              hint={
                incoming.length > 0
                  ? `${incoming.length} email addresses found.`
                  : 'One per line, or a whole CSV — anything that is not an email address is ignored.'
              }
            />
            <Button
              title="Import and replace list"
              disabled={incoming.length === 0}
              loading={working}
              onPress={confirmImport}
            />

            <Text variant="overline" tone="muted">NOT ON THE LIST ({notRegistered.length})</Text>
            {config.count === 0 ? (
              <Text variant="caption" tone="muted">Import a list to see who is missing from it.</Text>
            ) : notRegistered.length === 0 ? (
              <Text variant="caption" tone="muted">Every signed-up student is on the list.</Text>
            ) : (
              <Card flush>
                {notRegistered.map((person, index) => (
                  <View key={person.uid}>
                    {index > 0 ? <Divider /> : null}
                    <ListItem
                      title={person.displayName}
                      subtitle={person.email}
                      leading={<Ionicons name="person-remove-outline" size={20} color={colors.warning} />}
                    />
                  </View>
                ))}
              </Card>
            )}
          </View>
        )}
      </View>
    </Screen>
  );
}

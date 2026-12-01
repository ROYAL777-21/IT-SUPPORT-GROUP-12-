import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  writeBatch,
} from '@react-native-firebase/firestore';

import { getFirestoreDb } from '@/config/firebase';
import type {
  DirectoryUser,
  RegistrationStatus,
  RosterConfig,
  StaffEntry,
} from '@/models/admin';
import type { UserProfile } from '@/models/user';

/**
 * Everything the admin screens do. All of it is enforced by firestore.rules
 * (`isAdmin()`), not by this file — the admin tab being hidden from other
 * people is a convenience, not a control.
 *
 * Why Firestore documents instead of custom claims: claims can only be set
 * from server code, and this project runs on the free plan with none. A
 * `staff/{uid}` document the rules look up gives the same result, and
 * demoting takes effect on the next request rather than after the cached
 * token expires.
 */

const BATCH_LIMIT = 400; // Firestore allows 500 writes per batch.
const EMAIL_PATTERN = /[^\s,;"'<>()]+@[^\s,;"'<>()]+\.[^\s,;"'<>()]+/g;

export function rosterKey(email: string): string {
  return email.trim().toLowerCase();
}

/** Does this person have a staff document? Fails closed on any error. */
export async function hasStaffEntry(uid: string): Promise<boolean> {
  try {
    return (await getDoc(doc(getFirestoreDb(), 'staff', uid))).exists();
  } catch {
    return false;
  }
}

/**
 * Whether the signed-in student is on the current Eduvos registration list.
 * Only meaningful once an admin has turned enforcement on. Anything we cannot
 * establish (offline, no config yet) is 'unknown', which the app treats as
 * allowed — the server rules are what actually block, and locking someone out
 * of their own cached tickets because the network dropped would be wrong.
 */
export async function getRegistrationStatus(email: string): Promise<RegistrationStatus> {
  try {
    const db = getFirestoreDb();
    const config = await getDoc(doc(db, 'config', 'roster'));
    if (!config.exists() || config.data()?.enforced !== true) {
      return 'active';
    }
    const entry = await getDoc(doc(db, 'roster', rosterKey(email)));
    return entry.exists() ? 'active' : 'inactive';
  } catch {
    return 'unknown';
  }
}

export async function getRosterConfig(): Promise<RosterConfig> {
  const snapshot = await getDoc(doc(getFirestoreDb(), 'config', 'roster'));
  const data = snapshot.exists() ? snapshot.data() : undefined;
  return {
    enforced: data?.enforced === true,
    count: typeof data?.count === 'number' ? data.count : 0,
    importedAt: typeof data?.importedAt === 'number' ? data.importedAt : null,
  };
}

export async function listDirectory(): Promise<DirectoryUser[]> {
  const db = getFirestoreDb();
  const [users, staff] = await Promise.all([
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'staff')),
  ]);
  const staffIds = new Set(staff.docs.map((entry) => entry.id));

  return users.docs
    .map((entry) => {
      const data = entry.data() as Partial<UserProfile>;
      return {
        uid: entry.id,
        email: data.email ?? '',
        displayName: data.displayName ?? data.email ?? entry.id,
        studentNumber: data.studentNumber,
        isStaff: staffIds.has(entry.id),
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function promoteToSupport(user: DirectoryUser, adminUid: string): Promise<void> {
  const entry: StaffEntry = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    grantedBy: adminUid,
    grantedAt: Date.now(),
  };
  await setDoc(doc(getFirestoreDb(), 'staff', user.uid), entry);
}

export async function demoteFromSupport(uid: string): Promise<void> {
  await deleteDoc(doc(getFirestoreDb(), 'staff', uid));
}

/** Pulls every email address out of pasted text — a CSV, a column, anything. */
export function parseRosterEmails(text: string): string[] {
  const found = text.match(EMAIL_PATTERN) ?? [];
  return [...new Set(found.map(rosterKey))];
}

/**
 * Replaces the registration list with `emails`: adds the new ones and removes
 * anyone who is no longer on it. That removal is the whole point — it is how
 * a student who has left Eduvos stops being recognised.
 */
export async function replaceRoster(emails: string[]): Promise<RosterConfig> {
  const db = getFirestoreDb();
  const next = new Set(emails.map(rosterKey));
  const existing = await getDocs(collection(db, 'roster'));

  const ops: { kind: 'set' | 'delete'; id: string }[] = [];
  for (const id of next) {
    ops.push({ kind: 'set', id });
  }
  for (const entry of existing.docs) {
    if (!next.has(entry.id)) {
      ops.push({ kind: 'delete', id: entry.id });
    }
  }

  const now = Date.now();
  for (let start = 0; start < ops.length; start += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const op of ops.slice(start, start + BATCH_LIMIT)) {
      const ref = doc(db, 'roster', op.id);
      if (op.kind === 'set') {
        batch.set(ref, { email: op.id, importedAt: now });
      } else {
        batch.delete(ref);
      }
    }
    await batch.commit();
  }

  const config = { count: next.size, importedAt: now };
  await setDoc(doc(db, 'config', 'roster'), config, { merge: true });
  return { enforced: (await getRosterConfig()).enforced, ...config };
}

export async function setRosterEnforced(enforced: boolean): Promise<void> {
  await setDoc(doc(getFirestoreDb(), 'config', 'roster'), { enforced }, { merge: true });
}

export async function listRosterEmails(): Promise<Set<string>> {
  const snapshot = await getDocs(collection(getFirestoreDb(), 'roster'));
  return new Set(snapshot.docs.map((entry) => entry.id));
}

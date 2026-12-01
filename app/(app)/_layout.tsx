import { Redirect, Stack } from 'expo-router';

import { EmptyState, Screen } from '@/components';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/theme';

export default function AppLayout() {
  const { user, profileComplete, registered, signOut } = useAuth();
  const { colors } = useTheme();

  if (!user) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  if (!registered) {
    return (
      <Screen>
        <EmptyState
          icon="school-outline"
          title="Registration not confirmed"
          message="Your email address is no longer on the current Eduvos registration list, so your tickets are not available. If you think this is a mistake, contact the Eduvos IT desk."
          actionTitle="Sign out"
          onAction={() => void signOut()}
        />
      </Screen>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      {/*
       * Onboarding is a route rather than a modal so it survives a reload with
       * the same guard: a profile without a student number cannot reach the
       * tabs, and the ticket form can therefore assume it has one.
       */}
      <Stack.Protected guard={!profileComplete}>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={profileComplete}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="ticket/[id]"
          options={{ title: 'Ticket', headerBackTitle: 'Back' }}
        />
      </Stack.Protected>
    </Stack>
  );
}

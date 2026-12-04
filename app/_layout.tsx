import { Stack } from "expo-router";
import StreakNotificationSetup from "../components/StreakNotificationSetup";
import { AuthProvider } from "../components/AuthGate";

export default function RootLayout() {
  return (
    <AuthProvider>
      <StreakNotificationSetup />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="game" />
      </Stack>
    </AuthProvider>
  );
}

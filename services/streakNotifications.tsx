import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const SCHEDULED_ID_KEY = "@englishcrossword/streak-notification-id";

// Carrega o expo-notifications de forma segura: se o módulo nativo
// não existir (ex.: Expo Go), o app continua abrindo normalmente.
let Notifications: typeof import("expo-notifications") | null = null;
try {
  Notifications = require("expo-notifications");
} catch (e) {
  console.warn("expo-notifications indisponível neste ambiente:", e);
}

if (Notifications) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (e) {
    console.warn("Não foi possível configurar o handler de notificações:", e);
  }
}

/** Agenda um lembrete diário sem apagar notificações de outras funcionalidades. */
export async function scheduleStreakReminder(): Promise<void> {
  if (!Notifications) return;

  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("streak-reminders", {
        name: "Ofensiva diária",
        importance: Notifications.AndroidImportance.DEFAULT,
        sound: "default",
      });
    }

    const permission = await Notifications.getPermissionsAsync();
    let granted = permission.granted;

    if (!granted && permission.canAskAgain) {
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return;

    const previousId = await AsyncStorage.getItem(SCHEDULED_ID_KEY);
    if (previousId) {
      await Notifications.cancelScheduledNotificationAsync(previousId).catch(
        () => undefined
      );
    }

    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: "🔥 Não perca sua ofensiva!",
        body: "Pratique inglês hoje e mantenha sua sequência no EnglishCrossword.",
        sound: "default",
        data: { type: "streak-reminder" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: 19,
        minute: 0,
        ...(Platform.OS === "android" ? { channelId: "streak-reminders" } : {}),
      },
    });

    await AsyncStorage.setItem(SCHEDULED_ID_KEY, id);
  } catch (error) {
    // Uma falha de notificação não deve impedir a abertura do jogo.
    console.warn("Não foi possível configurar o lembrete de ofensiva:", error);
  }
}
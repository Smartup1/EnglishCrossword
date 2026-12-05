import * as SecureStore from "expo-secure-store";

export type AuthProvider = "google" | "email";

export type AuthProfile = {
  id: string;
  name: string;
  email?: string;
  avatar?: string;
  provider: AuthProvider;
  idToken?: string;
};

const SESSION_KEY = "english_crossword_auth_session";

export function getGoogleClientId(): string | undefined {
  return process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || undefined;
}

// O Google devolve o login ao app por um esquema derivado do Client ID Android.
export function getGoogleRedirectUri(clientId: string): string {
  return `com.googleusercontent.apps.${clientId.replace(".apps.googleusercontent.com", "")}:/oauthredirect`;
}

export async function loadAuthSession(): Promise<AuthProfile | null> {
  const value = await SecureStore.getItemAsync(SESSION_KEY);
  if (!value) return null;
  try {
    return JSON.parse(value) as AuthProfile;
  } catch {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    return null;
  }
}

export async function saveAuthSession(profile: AuthProfile) {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(profile));
}

export async function clearAuthSession() {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

export function decodeJwtPayload(token: string): Record<string, unknown> {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("Token OAuth inválido");
  const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const decoded = globalThis.atob(padded);
  return JSON.parse(decodeURIComponent(
    Array.from(decoded)
      .map(char => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`)
      .join("")
  ));
}

export function profileFromIdToken(idToken: string, provider: AuthProvider = "google"): AuthProfile {
  const claims = decodeJwtPayload(idToken);
  const id = String(claims.sub ?? "");
  if (!id) throw new Error("O provedor não retornou uma identidade válida");
  return {
    id,
    name: String(claims.name ?? claims.email ?? "Jogador"),
    email: typeof claims.email === "string" ? claims.email : undefined,
    avatar: typeof claims.picture === "string" ? claims.picture : undefined,
    provider,
    idToken,
  };
}

import * as AuthSession from "expo-auth-session";
import { AuthProfile, getGoogleClientId, getGoogleRedirectUri, profileFromIdToken } from "./auth";

const discovery: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenEndpoint: "https://oauth2.googleapis.com/token",
};

export const CANCELLED = "Login cancelado.";

// Authorization Code + PKCE (fluxo aceito pelo Google para clientes Android).
export async function googleLogin(): Promise<AuthProfile> {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error("Configure EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID antes de gerar o APK.");
  const redirectUri = getGoogleRedirectUri(clientId);
  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    scopes: ["openid", "profile", "email"],
    responseType: AuthSession.ResponseType.Code,
    usePKCE: true,
  });
  const result = await request.promptAsync(discovery);
  if (result.type !== "success") throw new Error(CANCELLED);
  const tokens = await AuthSession.exchangeCodeAsync(
    { clientId, code: result.params.code, redirectUri, extraParams: { code_verifier: request.codeVerifier ?? "" } },
    discovery
  );
  if (!tokens.idToken) throw new Error("O Google não retornou o token de identidade.");
  return profileFromIdToken(tokens.idToken, "google");
}

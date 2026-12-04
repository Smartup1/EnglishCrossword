import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Alert, ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import * as AuthSession from "expo-auth-session";
import { enableCloudPush, signInCloud, signOutCloud, syncProgress } from "../services/cloudProgress";
import { AuthProfile, clearAuthSession, getGoogleClientId, getGoogleRedirectUri, loadAuthSession, profileFromIdToken, saveAuthSession } from "../services/auth";

WebBrowser.maybeCompleteAuthSession();

const discovery: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
  tokenEndpoint: "https://oauth2.googleapis.com/token",
};

const CANCELLED = "Login cancelado.";

function useAuth() {
  const [user, setUser] = useState<AuthProfile | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    enableCloudPush();
    loadAuthSession()
      .then(async session => {
        // Já logado: tenta sincronizar antes de abrir o jogo, mas com limite de tempo
        // (offline ou rede lenta não pode travar a tela de carregamento).
        if (session) {
          await Promise.race([syncProgress().catch(() => null), new Promise(resolve => setTimeout(resolve, 2500))]);
        }
        setUser(session);
      })
      .finally(() => setLoading(false));
  }, []);
  const signIn = useCallback(async (profile: AuthProfile) => {
    await saveAuthSession(profile);
    // Se o Supabase não estiver configurado ou falhar, o jogo segue só local.
    if (await signInCloud(profile.idToken)) await syncProgress();
    setUser(profile);
  }, []);
  const signOut = useCallback(async () => { await signOutCloud(); await clearAuthSession(); setUser(null); }, []);
  return useMemo(() => ({ user, loading, signIn, signOut }), [user, loading, signIn, signOut]);
}

// Authorization Code + PKCE (fluxo aceito pelo Google para clientes Android).
async function googleLogin(): Promise<AuthProfile> {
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

export function LoginScreen({ onSignIn }: { onSignIn: (profile: AuthProfile) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const configured = Boolean(getGoogleClientId());
  const login = async () => {
    setBusy(true);
    try {
      await onSignIn(await googleLogin());
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível entrar agora.";
      if (message !== CANCELLED) Alert.alert("Não foi possível entrar", message);
    } finally { setBusy(false); }
  };
  return (
    <View style={styles.container}>
      <Text style={styles.logo}>ENGLISH</Text>
      <Text style={styles.title}>CROSSWORD</Text>
      <Text style={styles.subtitle}>Entre para salvar seu progresso e sua sequência.</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Acesse sua conta</Text>
        <Text style={styles.cardHint}>Seus dados de jogo continuam protegidos neste aparelho.</Text>
        {busy && <ActivityIndicator color="#7dd3fc" style={styles.spinner} />}
        <TouchableOpacity disabled={busy || !configured} activeOpacity={0.82} onPress={login} style={[styles.loginButton, !configured && styles.disabledButton]}>
          <Text style={styles.providerIcon}>G</Text>
          <Text style={styles.loginButtonText}>Continuar com Google</Text>
        </TouchableOpacity>
      </View>
      {!configured && <Text style={styles.footnote}>Login indisponível: defina EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID no build.</Text>}
    </View>
  );
}

const AuthContext = createContext<ReturnType<typeof useAuth> | null>(null);
export function useRequiredAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider ausente");
  return value;
}

export function AccountButton() {
  const { user, signOut } = useRequiredAuth();
  if (!user) return null;
  return (
    <TouchableOpacity style={styles.accountButton} onPress={() => Alert.alert("Conta", user.email ?? user.name, [{ text: "Sair", style: "destructive", onPress: signOut }, { text: "Fechar" }])}>
      <Text style={styles.accountText}>● {user.name}</Text>
    </TouchableOpacity>
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (auth.loading) return <View style={styles.loading}><ActivityIndicator color="#7dd3fc" size="large" /></View>;
  if (!auth.user) return <LoginScreen onSignIn={auth.signIn} />;
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#101522", alignItems: "center", justifyContent: "center", padding: 24 },
  loading: { flex: 1, backgroundColor: "#101522", alignItems: "center", justifyContent: "center" },
  logo: { fontSize: 18, fontWeight: "900", letterSpacing: 6, color: "#7dd3fc" },
  title: { fontSize: 38, fontWeight: "900", letterSpacing: 2, color: "#fff", marginTop: 4 },
  subtitle: { color: "#94a3b8", marginTop: 12, fontSize: 15, textAlign: "center" },
  card: { width: "100%", backgroundColor: "#182033", borderRadius: 20, borderWidth: 1, borderColor: "#334155", padding: 20, marginTop: 32 },
  cardTitle: { color: "#fff", fontSize: 20, fontWeight: "900", textAlign: "center" },
  cardHint: { color: "#94a3b8", fontSize: 13, textAlign: "center", lineHeight: 19, marginTop: 8, marginBottom: 18 },
  spinner: { marginBottom: 12 },
  loginButton: { minHeight: 52, borderRadius: 13, backgroundColor: "#26324a", borderWidth: 1, borderColor: "#475569", flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  disabledButton: { opacity: 0.42 },
  providerIcon: { color: "#fff", width: 28, fontSize: 20, fontWeight: "900", textAlign: "center" },
  loginButtonText: { flex: 1, color: "#fff", fontSize: 15, fontWeight: "800", marginLeft: 10 },
  footnote: { color: "#64748b", fontSize: 11, textAlign: "center", marginTop: 18 },
  accountButton: { position: "absolute", top: 54, right: 18, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 16, backgroundColor: "#182033", borderWidth: 1, borderColor: "#334155" },
  accountText: { color: "#bbf7d0", fontSize: 11, fontWeight: "800", maxWidth: 150 },
});

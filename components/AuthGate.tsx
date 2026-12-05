import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Alert, ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { enableCloudPush, signInCloud, signOutCloud, syncProgress } from "../services/cloudProgress";
import { AuthProfile, clearAuthSession, loadAuthSession, saveAuthSession } from "../services/auth";
import LoginScreen from "./LoginScreen";

WebBrowser.maybeCompleteAuthSession();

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
    // E-mail já entra direto no Supabase; o Google troca o ID token por uma sessão.
    const cloudOk = profile.provider === "email" ? true : await signInCloud(profile.idToken);
    if (cloudOk) await syncProgress();
    setUser(profile);
  }, []);
  const signOut = useCallback(async () => { await signOutCloud(); await clearAuthSession(); setUser(null); }, []);
  return useMemo(() => ({ user, loading, signIn, signOut }), [user, loading, signIn, signOut]);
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
  loading: { flex: 1, backgroundColor: "#101522", alignItems: "center", justifyContent: "center" },
  accountButton: { position: "absolute", top: 54, right: 18, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 16, backgroundColor: "#182033", borderWidth: 1, borderColor: "#334155" },
  accountText: { color: "#bbf7d0", fontSize: 11, fontWeight: "800", maxWidth: 150 },
});

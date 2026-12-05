import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  KeyboardTypeOptions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AuthProfile, getGoogleClientId } from "../services/auth";
import {
  emailAuthAvailable,
  emailConfirmReset,
  emailRequestReset,
  emailResendSignup,
  emailSignIn,
  emailSignUp,
  emailVerifySignup,
} from "../services/cloudProgress";
import { CANCELLED, googleLogin } from "../services/googleLogin";

type Mode = "login" | "signup" | "verify" | "forgot" | "reset";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

const TITLES: Record<Mode, { title: string; hint: string }> = {
  login: { title: "Bem-vindo de volta", hint: "Entre para salvar seu progresso e sua sequência em qualquer aparelho." },
  signup: { title: "Crie sua conta", hint: "Leva menos de um minuto e seu progresso fica salvo na nuvem." },
  verify: { title: "Confirme seu e-mail", hint: "Digite o código que enviamos para o seu e-mail." },
  forgot: { title: "Recuperar senha", hint: "Informe seu e-mail e enviaremos um código para criar uma nova senha." },
  reset: { title: "Nova senha", hint: "Digite o código recebido e escolha uma nova senha." },
};

function Field(props: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  secure?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoComplete?: React.ComponentProps<typeof TextInput>["autoComplete"];
  maxLength?: number;
  editable?: boolean;
  autoCapitalize?: "none" | "words";
  centered?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <View style={[styles.inputWrap, focused && styles.inputFocused, props.editable === false && styles.inputDisabled]}>
        <TextInput
          style={[styles.input, props.centered && styles.inputCentered]}
          value={props.value}
          onChangeText={props.onChangeText}
          placeholder={props.placeholder}
          placeholderTextColor="#64748b"
          secureTextEntry={props.secure && !visible}
          keyboardType={props.keyboardType}
          autoComplete={props.autoComplete}
          autoCapitalize={props.autoCapitalize ?? "none"}
          autoCorrect={false}
          maxLength={props.maxLength}
          editable={props.editable !== false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {props.secure && (
          <TouchableOpacity onPress={() => setVisible(v => !v)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={styles.toggle}>{visible ? "Ocultar" : "Mostrar"}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

export default function LoginScreen({ onSignIn }: { onSignIn: (profile: AuthProfile) => Promise<void> }) {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const googleConfigured = Boolean(getGoogleClientId());
  const formLocked = busy || !emailAuthAvailable;
  const cleanEmail = email.trim().toLowerCase();

  const go = (next: Mode, message?: string) => {
    setMode(next);
    setError(null);
    setInfo(message ?? null);
    setCode("");
    if (next === "login" || next === "signup" || next === "forgot") setPassword("");
  };

  // Executa uma ação com spinner, mostrando o erro na própria tela (sem pop-up).
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Não foi possível concluir agora.";
      if (message !== CANCELLED) setError(message);
    } finally {
      setBusy(false);
    }
  };

  const validEmail = () => {
    if (EMAIL_RE.test(cleanEmail)) return true;
    setError("Digite um e-mail válido.");
    return false;
  };
  const validPassword = () => {
    if (password.length >= MIN_PASSWORD) return true;
    setError(`A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);
    return false;
  };
  const validCode = () => {
    if (code.trim().length >= 6) return true;
    setError("Digite o código completo recebido por e-mail.");
    return false;
  };

  const submit = () => {
    setError(null);
    if (mode === "login") {
      if (!validEmail()) return;
      if (!password) return setError("Digite sua senha.");
      return run(async () => {
        try {
          await onSignIn(await emailSignIn(cleanEmail, password));
        } catch (e) {
          // Conta criada mas ainda sem confirmação: reenvia o código e abre a tela de confirmação.
          if (e instanceof Error && e.message.includes("Confirme seu e-mail")) {
            await emailResendSignup(cleanEmail).catch(() => undefined);
            go("verify", `Enviamos um novo código para ${cleanEmail}.`);
            return;
          }
          throw e;
        }
      });
    }
    if (mode === "signup") {
      if (name.trim().length < 2) return setError("Digite seu nome.");
      if (!validEmail() || !validPassword()) return;
      return run(async () => {
        const profile = await emailSignUp(name.trim(), cleanEmail, password);
        if (profile) await onSignIn(profile);
        else go("verify", `Enviamos um código de confirmação para ${cleanEmail}.`);
      });
    }
    if (mode === "verify") {
      if (!validCode()) return;
      return run(async () => onSignIn(await emailVerifySignup(cleanEmail, code.trim())));
    }
    if (mode === "forgot") {
      if (!validEmail()) return;
      return run(async () => {
        await emailRequestReset(cleanEmail);
        go("reset", `Se existir uma conta para ${cleanEmail}, o código chegará em instantes.`);
      });
    }
    if (!validCode() || !validPassword()) return;
    return run(async () => onSignIn(await emailConfirmReset(cleanEmail, code.trim(), password)));
  };

  const resend = () =>
    run(async () => {
      await emailResendSignup(cleanEmail);
      setInfo(`Novo código enviado para ${cleanEmail}.`);
    });

  const google = () => run(async () => onSignIn(await googleLogin()));

  const primaryLabel = {
    login: "Entrar",
    signup: "Criar conta",
    verify: "Confirmar e-mail",
    forgot: "Enviar código",
    reset: "Salvar nova senha",
  }[mode];

  const showTabs = mode === "login" || mode === "signup";
  const showGoogle = showTabs;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.mascotWrap}>
            <Image source={require("../assets/image/GatoEnglishFeliz.jpg")} style={styles.mascot} resizeMode="cover" />
          </View>
          <Text style={styles.brand}>ENGLISH</Text>
          <Text style={styles.brandTitle}>CROSSWORD</Text>
        </View>

        <View style={styles.card}>
          {showTabs && (
            <View style={styles.tabs}>
              {(["login", "signup"] as const).map(tab => (
                <TouchableOpacity key={tab} style={[styles.tab, mode === tab && styles.tabActive]} onPress={() => go(tab)} disabled={busy}>
                  <Text style={[styles.tabText, mode === tab && styles.tabTextActive]}>{tab === "login" ? "Entrar" : "Criar conta"}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Text style={styles.cardTitle}>{TITLES[mode].title}</Text>
          <Text style={styles.cardHint}>{TITLES[mode].hint}</Text>

          {error && <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text></View>}
          {info && !error && <View style={styles.infoBox}><Text style={styles.infoText}>{info}</Text></View>}

          {mode === "signup" && (
            <Field label="Nome" value={name} onChangeText={setName} placeholder="Como quer ser chamado" autoCapitalize="words" autoComplete="name" editable={!formLocked} />
          )}
          {(mode === "login" || mode === "signup" || mode === "forgot") && (
            <Field label="E-mail" value={email} onChangeText={setEmail} placeholder="voce@exemplo.com" keyboardType="email-address" autoComplete="email" editable={!formLocked} />
          )}
          {(mode === "verify" || mode === "reset") && (
            <Field label="Código" value={code} onChangeText={value => setCode(value.replace(/\D/g, ""))} placeholder="000000" keyboardType="number-pad" maxLength={8} centered editable={!formLocked} />
          )}
          {(mode === "login" || mode === "signup" || mode === "reset") && (
            <Field
              label={mode === "reset" ? "Nova senha" : "Senha"}
              value={password}
              onChangeText={setPassword}
              placeholder={mode === "login" ? "Sua senha" : `Mínimo de ${MIN_PASSWORD} caracteres`}
              secure
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              editable={!formLocked}
            />
          )}

          {mode === "login" && (
            <TouchableOpacity onPress={() => go("forgot")} disabled={busy} style={styles.forgot}>
              <Text style={styles.link}>Esqueci minha senha</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity disabled={formLocked} activeOpacity={0.85} onPress={submit} style={[styles.primary, formLocked && styles.disabled]}>
            {busy ? <ActivityIndicator color="#0b1220" /> : <Text style={styles.primaryText}>{primaryLabel}</Text>}
          </TouchableOpacity>

          {mode === "verify" && (
            <TouchableOpacity onPress={resend} disabled={busy} style={styles.centerLink}>
              <Text style={styles.link}>Não recebeu? Reenviar código</Text>
            </TouchableOpacity>
          )}
          {mode !== "login" && mode !== "signup" && (
            <TouchableOpacity onPress={() => go("login")} disabled={busy} style={styles.centerLink}>
              <Text style={styles.link}>Voltar para entrar</Text>
            </TouchableOpacity>
          )}

          {showGoogle && (
            <>
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>ou</Text>
                <View style={styles.dividerLine} />
              </View>
              <TouchableOpacity disabled={busy || !googleConfigured} activeOpacity={0.85} onPress={google} style={[styles.google, (busy || !googleConfigured) && styles.disabled]}>
                <View style={styles.googleBadge}><Text style={styles.googleBadgeText}>G</Text></View>
                <Text style={styles.googleText}>Continuar com Google</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {!emailAuthAvailable && <Text style={styles.footnote}>Login por e-mail indisponível: defina as variáveis do Supabase no build.</Text>}
        {!googleConfigured && <Text style={styles.footnote}>Login com Google indisponível: defina EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID no build.</Text>}
        <Text style={styles.legal}>Seus dados de jogo ficam salvos neste aparelho e sincronizam com a sua conta.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#101522" },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 22, paddingTop: 56, paddingBottom: 32 },
  header: { alignItems: "center", marginBottom: 22 },
  mascotWrap: { width: 92, height: 92, borderRadius: 46, overflow: "hidden", backgroundColor: "#fdf6e3", borderWidth: 3, borderColor: "#7dd3fc" },
  mascot: { width: "100%", height: "100%" },
  brand: { fontSize: 14, fontWeight: "900", letterSpacing: 6, color: "#7dd3fc", marginTop: 14 },
  brandTitle: { fontSize: 32, fontWeight: "900", letterSpacing: 2, color: "#fff", marginTop: 2 },
  card: { width: "100%", backgroundColor: "#182033", borderRadius: 22, borderWidth: 1, borderColor: "#334155", padding: 20 },
  tabs: { flexDirection: "row", backgroundColor: "#0f172a", borderRadius: 13, padding: 4, marginBottom: 20 },
  tab: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 10 },
  tabActive: { backgroundColor: "#26324a" },
  tabText: { color: "#94a3b8", fontSize: 14, fontWeight: "800" },
  tabTextActive: { color: "#fff" },
  cardTitle: { color: "#fff", fontSize: 21, fontWeight: "900" },
  cardHint: { color: "#94a3b8", fontSize: 13, lineHeight: 19, marginTop: 6, marginBottom: 18 },
  errorBox: { backgroundColor: "#3b1620", borderColor: "#7f1d2d", borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 14 },
  errorText: { color: "#fecaca", fontSize: 13, lineHeight: 18 },
  infoBox: { backgroundColor: "#12304a", borderColor: "#1d4f78", borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 14 },
  infoText: { color: "#bae6fd", fontSize: 13, lineHeight: 18 },
  field: { marginBottom: 14 },
  label: { color: "#cbd5e1", fontSize: 12, fontWeight: "800", marginBottom: 6, letterSpacing: 0.4 },
  inputWrap: { flexDirection: "row", alignItems: "center", backgroundColor: "#0f172a", borderRadius: 13, borderWidth: 1.5, borderColor: "#334155", paddingHorizontal: 14 },
  inputFocused: { borderColor: "#7dd3fc" },
  inputDisabled: { opacity: 0.5 },
  input: { flex: 1, color: "#fff", fontSize: 15, paddingVertical: 14 },
  inputCentered: { textAlign: "center", fontSize: 22, fontWeight: "800", letterSpacing: 6 },
  toggle: { color: "#7dd3fc", fontSize: 12, fontWeight: "800", marginLeft: 10 },
  forgot: { alignSelf: "flex-end", marginTop: -4, marginBottom: 16 },
  link: { color: "#7dd3fc", fontSize: 13, fontWeight: "800" },
  centerLink: { alignSelf: "center", marginTop: 16 },
  primary: { minHeight: 52, borderRadius: 14, backgroundColor: "#38bdf8", alignItems: "center", justifyContent: "center", marginTop: 4 },
  primaryText: { color: "#0b1220", fontSize: 16, fontWeight: "900" },
  disabled: { opacity: 0.45 },
  dividerRow: { flexDirection: "row", alignItems: "center", marginVertical: 20 },
  dividerLine: { flex: 1, height: 1, backgroundColor: "#334155" },
  dividerText: { color: "#64748b", fontSize: 12, fontWeight: "800", marginHorizontal: 12 },
  google: { minHeight: 52, borderRadius: 14, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  googleBadge: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#4285F4", alignItems: "center", justifyContent: "center", marginRight: 12 },
  googleBadgeText: { color: "#fff", fontSize: 14, fontWeight: "900" },
  googleText: { color: "#1f2937", fontSize: 15, fontWeight: "800" },
  footnote: { color: "#64748b", fontSize: 11, textAlign: "center", marginTop: 14 },
  legal: { color: "#64748b", fontSize: 11, textAlign: "center", marginTop: 18, lineHeight: 16 },
});

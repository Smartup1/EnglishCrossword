import {
  emptyProgress,
  levelForXp,
  loadProgress,
  PlayerProgress,
  saveProgressLocal,
  setProgressSavedListener,
} from "./progressStorage";
import type { User } from "@supabase/supabase-js";
import { AuthProfile } from "./auth";
import { supabase, supabaseConfigured } from "./supabase";

/**
 * Sincroniza o PlayerProgress com o Supabase (tabela player_progress).
 * O AsyncStorage continua sendo a fonte primária (funciona offline); a nuvem
 * é um espelho: baixa e mescla no login, e envia (com debounce) a cada save.
 */

const PUSH_DELAY_MS = 2000;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let latest: PlayerProgress | null = null;

const maxDate = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : a ?? b);

/** Mescla o progresso do aparelho com o da nuvem sem perder nada ganho em nenhum dos dois. */
export function mergeProgress(local: PlayerProgress, remote: PlayerProgress): PlayerProgress {
  const xp = Math.max(local.xp, remote.xp);
  // "Lado mais avançado" (mais XP) decide os campos que não dá para fundir por máximo.
  const lead = local.xp >= remote.xp ? local : remote;

  const categoryLevels: Record<string, number> = { ...remote.categoryLevels };
  for (const [key, level] of Object.entries(local.categoryLevels)) {
    categoryLevels[key] = Math.max(level, categoryLevels[key] ?? 1);
  }

  return {
    xp,
    level: levelForXp(xp),
    // Moedas sobem e descem (gastos), então não dá para usar máximo: vale o lado com mais XP.
    coins: lead.coins,
    wordsLearned: Array.from(new Set([...local.wordsLearned, ...remote.wordsLearned])),
    streak: lead.streak,
    bestStreak: Math.max(local.bestStreak, remote.bestStreak),
    lastGoalDate: maxDate(local.lastGoalDate, remote.lastGoalDate),
    dailyDate: lead.dailyDate,
    dailyWords: lead.dailyWords,
    categoryLevels,
  };
}

async function currentUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

async function pushNow(progress: PlayerProgress): Promise<void> {
  if (!supabase) return;
  const userId = await currentUserId();
  if (!userId) return;
  const { error } = await supabase.from("player_progress").upsert({
    user_id: userId,
    data: progress,
    updated_at: new Date().toISOString(),
  });
  if (error) console.warn("[cloudProgress] push falhou:", error.message);
}

/** Agenda o envio (junta vários saves seguidos em um só). */
function schedulePush(progress: PlayerProgress) {
  if (!supabase) return;
  latest = progress;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (latest) void pushNow(latest);
  }, PUSH_DELAY_MS);
}

/** Liga o envio automático a todo saveProgress() do app. Chamar uma vez na inicialização. */
export function enableCloudPush() {
  setProgressSavedListener(schedulePush);
}

/**
 * Depois do login (ou ao abrir o app já logado): baixa, mescla com o local,
 * grava o resultado nos dois lados e devolve o progresso final.
 */
export async function syncProgress(): Promise<PlayerProgress | null> {
  if (!supabase) return null;
  const userId = await currentUserId();
  if (!userId) return null;

  const local = await loadProgress();
  const { data, error } = await supabase
    .from("player_progress")
    .select("data")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.warn("[cloudProgress] pull falhou:", error.message);
    return null;
  }

  const remote = data?.data ? { ...emptyProgress(), ...(data.data as Partial<PlayerProgress>) } : null;
  const merged = remote ? mergeProgress(local, remote) : local;

  await saveProgressLocal(merged);
  await pushNow(merged);
  return merged;
}

/** Envia pendências e encerra a sessão do Supabase (logout). */
export async function signOutCloud(): Promise<void> {
  if (!supabase) return;
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
    if (latest) await pushNow(latest);
  }
  latest = null;
  await supabase.auth.signOut();
}

/** Entra no Supabase com o ID token do Google que o app já obtém no login. */
export async function signInCloud(idToken: string | undefined): Promise<boolean> {
  if (!supabase || !idToken) return false;
  const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token: idToken });
  if (error) {
    console.warn("[cloudProgress] login no Supabase falhou:", error.message);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Login por e-mail e senha (Supabase Auth). Cadastro e recuperação de senha usam
// um código de 6 dígitos enviado por e-mail, que é digitado no próprio app.
// ---------------------------------------------------------------------------

export const emailAuthAvailable = supabaseConfigured;

function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "E-mail ou senha incorretos.";
  if (m.includes("email not confirmed")) return "Confirme seu e-mail antes de entrar.";
  if (m.includes("already registered") || m.includes("already been registered")) return "Este e-mail já tem cadastro. Tente entrar.";
  if (m.includes("rate limit") || m.includes("too many") || m.includes("seconds")) return "Muitas tentativas. Aguarde um pouco e tente de novo.";
  if (m.includes("expired") || m.includes("invalid")) return "Código inválido ou expirado.";
  if (m.includes("password") && (m.includes("least") || m.includes("weak") || m.includes("short"))) return "Senha muito fraca. Use pelo menos 8 caracteres.";
  if (m.includes("same password") || m.includes("different from the old")) return "A nova senha precisa ser diferente da atual.";
  if (m.includes("network") || m.includes("fetch")) return "Sem conexão. Verifique a internet e tente de novo.";
  return "Não foi possível concluir agora. Tente novamente.";
}

function requireSupabase() {
  if (!supabase) throw new Error("Login por e-mail indisponível neste build.");
  return supabase;
}

function profileFromUser(user: User, fallbackName?: string): AuthProfile {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const email = user.email ?? undefined;
  return {
    id: user.id,
    name: String(meta.name ?? fallbackName ?? email?.split("@")[0] ?? "Jogador"),
    email,
    provider: "email",
  };
}

export async function emailSignIn(email: string, password: string): Promise<AuthProfile> {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(friendlyAuthError(error?.message ?? ""));
  return profileFromUser(data.user);
}

/** Devolve o perfil se já entrou (confirmação de e-mail desligada) ou null se falta confirmar o código. */
export async function emailSignUp(name: string, email: string, password: string): Promise<AuthProfile | null> {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({ email, password, options: { data: { name } } });
  if (error) throw new Error(friendlyAuthError(error.message));
  // E-mail já cadastrado e confirmado: o Supabase responde sem erro, mas sem identidades.
  if (data.user && (data.user.identities?.length ?? 0) === 0) throw new Error(friendlyAuthError("already registered"));
  if (data.session && data.user) return profileFromUser(data.user, name);
  return null;
}

export async function emailVerifySignup(email: string, code: string): Promise<AuthProfile> {
  const client = requireSupabase();
  const { data, error } = await client.auth.verifyOtp({ email, token: code, type: "signup" });
  if (error || !data.user) throw new Error(friendlyAuthError(error?.message ?? "invalid"));
  return profileFromUser(data.user);
}

export async function emailResendSignup(email: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.auth.resend({ type: "signup", email });
  if (error) throw new Error(friendlyAuthError(error.message));
}

export async function emailRequestReset(email: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.auth.resetPasswordForEmail(email);
  if (error) throw new Error(friendlyAuthError(error.message));
}

export async function emailConfirmReset(email: string, code: string, newPassword: string): Promise<AuthProfile> {
  const client = requireSupabase();
  const verified = await client.auth.verifyOtp({ email, token: code, type: "recovery" });
  if (verified.error || !verified.data.user) throw new Error(friendlyAuthError(verified.error?.message ?? "invalid"));
  const updated = await client.auth.updateUser({ password: newPassword });
  if (updated.error) throw new Error(friendlyAuthError(updated.error.message));
  return profileFromUser(verified.data.user);
}

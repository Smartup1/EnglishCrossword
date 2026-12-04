import {
  emptyProgress,
  levelForXp,
  loadProgress,
  PlayerProgress,
  saveProgressLocal,
  setProgressSavedListener,
} from "./progressStorage";
import { supabase } from "./supabase";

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

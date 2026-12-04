-- Rode este script no SQL Editor do Supabase (uma vez).
-- Uma linha por jogador; o JSON "data" guarda o PlayerProgress inteiro.

create table if not exists public.player_progress (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.player_progress enable row level security;

-- Cada jogador só enxerga e altera a PRÓPRIA linha.
create policy "progress_select_own" on public.player_progress
  for select using (auth.uid() = user_id);

create policy "progress_insert_own" on public.player_progress
  for insert with check (auth.uid() = user_id);

create policy "progress_update_own" on public.player_progress
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

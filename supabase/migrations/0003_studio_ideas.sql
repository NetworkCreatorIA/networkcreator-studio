-- Perfil de contenido + "Necesito ideas".

alter table public.studio_profiles
  add column if not exists content_description text,
  add column if not exists topics text[] not null default '{}',
  add column if not exists tone text,
  add column if not exists audience text,
  add column if not exists instagram_handle text;

-- Ideas para grabar (gancho + guion). Las crea el servidor (con tope diario);
-- el usuario las ve y cambia su estado.
create table if not exists public.studio_ideas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null,
  hook        text not null,
  content     jsonb not null,   -- { beats[], cta, on_screen_text, shot, duration_s, topic, format }
  status      text not null default 'new' check (status in ('new', 'saved', 'recorded', 'discarded')),
  created_at  timestamptz not null default now()
);
create index if not exists studio_ideas_user_idx on public.studio_ideas (user_id, created_at desc);

alter table public.studio_ideas enable row level security;
create policy "studio_ideas select own" on public.studio_ideas
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "studio_ideas update own" on public.studio_ideas
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "studio_ideas delete own" on public.studio_ideas
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Un vídeo hablando puede venir de una idea: así su título y hashtags salen del guion.
alter table public.studio_clips
  add column if not exists idea_id uuid references public.studio_ideas(id) on delete set null;

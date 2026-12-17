-- Chat de edición con IA: lo que pide el usuario sobre un vídeo y lo que la IA cambió.
create table if not exists public.studio_edit_chat (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  target_kind text not null check (target_kind in ('variant', 'animation')),
  target_id   uuid not null,
  role        text not null check (role in ('user', 'assistant')),
  text        text not null check (char_length(text) <= 2000),
  changes     text[],
  created_at  timestamptz not null default now()
);
create index if not exists studio_edit_chat_target_idx on public.studio_edit_chat (target_id, created_at);
create index if not exists studio_edit_chat_user_idx on public.studio_edit_chat (user_id, created_at desc);

alter table public.studio_edit_chat enable row level security;
create policy "studio_edit_chat read own" on public.studio_edit_chat
  for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete, truncate on public.studio_edit_chat from anon, authenticated;
revoke all on public.studio_edit_chat from anon;

-- Librería de música (la sube el equipo desde /admin/musica). Solo el servidor
-- la lee y la escribe: los usuarios no ven ni descargan las pistas sueltas.
create table if not exists public.studio_tracks (
  id            uuid primary key default gen_random_uuid(),
  style         text not null check (style in ('energetica', 'chill', 'epica', 'lofi')),
  title         text not null,
  storage_path  text not null unique,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists studio_tracks_style_idx on public.studio_tracks (style) where active;
alter table public.studio_tracks enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio-music', 'studio-music', false, 52428800,
        array['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav'])
on conflict (id) do nothing;

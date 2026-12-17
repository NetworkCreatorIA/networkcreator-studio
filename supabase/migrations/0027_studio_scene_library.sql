-- Biblioteca compartida de escenas reales (Formato C). Cada vídeo/foto de Pexels o imagen
-- generada que se usa una vez se guarda aquí con sus etiquetas, y la próxima animación de
-- CUALQUIER usuario que pida lo mismo la reutiliza sin gastar cuota.
--
-- Solo el worker (service role) la lee y escribe: ningún usuario puede listarla ni
-- descargar los archivos (misma regla que los sonidos de Pixabay).

create table if not exists public.studio_scene_assets (
  id            uuid primary key default gen_random_uuid(),
  tags          text[] not null,
  query         text not null,
  kind          text not null check (kind in ('video', 'image')),
  source        text not null check (source in ('pexels', 'ia')),
  source_id     text,
  storage_path  text not null unique,
  duration_s    real,
  created_by    uuid references auth.users(id) on delete set null,
  uses          integer not null default 1,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz not null default now()
);
create unique index if not exists studio_scene_assets_src_idx on public.studio_scene_assets (source, source_id) where source_id is not null;
create index if not exists studio_scene_assets_tags_idx on public.studio_scene_assets using gin (tags);
create index if not exists studio_scene_assets_quota_idx on public.studio_scene_assets (created_by, source, created_at);

alter table public.studio_scene_assets enable row level security;
revoke all on public.studio_scene_assets from anon, authenticated;

-- Bucket privado sin políticas: solo el service role entra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio-scenes', 'studio-scenes', false, 62914560, array['video/mp4', 'image/jpeg'])
on conflict (id) do nothing;

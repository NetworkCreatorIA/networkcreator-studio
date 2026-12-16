-- Fotos y logos del usuario para ponerlos dentro de los Reels.
create table if not exists public.studio_assets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  storage_path  text not null unique,
  file_name     text,
  is_logo       boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists studio_assets_user_idx on public.studio_assets (user_id, created_at desc);
alter table public.studio_assets enable row level security;
create policy "studio_assets own" on public.studio_assets
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Imágenes encima de un clip: [{ asset_id, start_s, end_s, position, size }]. Valen para todas sus variantes.
alter table public.studio_clips add column if not exists overlays jsonb not null default '[]'::jsonb;

-- El bucket ahora también acepta imágenes (en <usuario>/assets/).
update storage.buckets
  set allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm', 'image/png', 'image/jpeg', 'image/webp']
  where id = 'studio-clips';

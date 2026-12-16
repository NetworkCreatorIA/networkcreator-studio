-- Sincronización desde la carpeta de música del Mac: el nombre del archivo
-- original evita subir dos veces la misma canción.
alter table public.studio_tracks add column if not exists source_name text;
alter table public.studio_tracks add column if not exists size_bytes bigint;
create unique index if not exists studio_tracks_source_idx on public.studio_tracks (source_name) where source_name is not null;

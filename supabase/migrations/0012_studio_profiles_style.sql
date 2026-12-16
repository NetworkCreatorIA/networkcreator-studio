-- "Mi estilo": color de la palabra destacada y del resto del texto que el
-- usuario elige al editar un vídeo. Se aplica a sus proyectos nuevos.
alter table public.studio_profiles
  add column if not exists style jsonb not null default '{}'::jsonb
  check (jsonb_typeof(style) = 'object' and pg_column_size(style) < 2048);

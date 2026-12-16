-- Nombre del proyecto (1 clip = 1 proyecto = 10 vídeos). Si es null, la app
-- lo llama «Proyecto día N» por orden de subida.
alter table public.studio_clips
  add column if not exists title text check (title is null or char_length(title) between 1 and 60);

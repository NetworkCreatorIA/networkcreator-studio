-- La biblioteca de escenas también guarda vídeos y fotos de Pixabay (Pexels dejó de dar claves).
alter table public.studio_scene_assets drop constraint if exists studio_scene_assets_source_check;
alter table public.studio_scene_assets add constraint studio_scene_assets_source_check check (source in ('pexels', 'pixabay', 'ia'));

-- Escenas animadas generadas por IA (personajes 2D/3D) en la biblioteca compartida.
alter table public.studio_scene_assets drop constraint if exists studio_scene_assets_source_check;
alter table public.studio_scene_assets add constraint studio_scene_assets_source_check check (source in ('pexels', 'pixabay', 'ia', 'ia_video'));
update storage.buckets set file_size_limit = 104857600 where id = 'studio-scenes';

-- Marcas (flecha + rótulo) de cada escena animada de la biblioteca: dónde señalar el
-- detalle fino del paso (x, y de 0 a 1). Así una escena reutilizada lleva sus flechas.
alter table public.studio_scene_assets add column if not exists marcas jsonb;

-- Generación automática de las 10 variantes al terminar el análisis del clip.
-- autogen_at se marca de forma atómica para no generar dos veces el mismo clip.
alter table public.studio_clips add column if not exists autogen_at timestamptz;

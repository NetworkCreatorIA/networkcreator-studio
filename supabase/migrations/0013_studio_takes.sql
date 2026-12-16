-- Vídeo hablando grabado en varias tomas: las tomas son clips con take_of
-- apuntando al «montaje», que es el clip-proyecto (el que da los 10 vídeos).
--   montaje.is_montage      = true
--   montaje.takes_expected  = cuántas tomas se subieron (null mientras se suben)
--   montaje.takes_order     = [{ id, skip, why }] en el orden final (null = sin ordenar)
--   montaje.takes_ordered_at  marca atómica para ordenar una sola vez
--   toma.recorded_at        = cuándo se grabó (metadatos del vídeo), para ordenar
alter table public.studio_clips
  add column if not exists take_of uuid references public.studio_clips(id) on delete cascade,
  add column if not exists is_montage boolean not null default false,
  add column if not exists takes_expected int check (takes_expected is null or takes_expected between 1 and 60),
  add column if not exists takes_order jsonb,
  add column if not exists takes_ordered_at timestamptz,
  add column if not exists recorded_at timestamptz;

create index if not exists studio_clips_take_of_idx on public.studio_clips (take_of) where take_of is not null;

-- Vídeos animados en el calendario: título del post, exactamente 5 hashtags y hora de salida.
alter table public.studio_animations add column if not exists caption text check (caption is null or char_length(caption) <= 300);
alter table public.studio_animations add column if not exists hashtags text[] check (hashtags is null or cardinality(hashtags) = 5);
alter table public.studio_animations add column if not exists scheduled_for timestamptz;
alter table public.studio_animations drop constraint if exists studio_animations_status_check;
alter table public.studio_animations add constraint studio_animations_status_check
  check (status in ('guiones', 'queued', 'running', 'ready', 'failed', 'approved', 'discarded', 'scheduled', 'published'));
-- Programado = tiene hora y sus 5 hashtags.
alter table public.studio_animations drop constraint if exists studio_animations_scheduled_check;
alter table public.studio_animations add constraint studio_animations_scheduled_check
  check (status not in ('scheduled', 'published') or (scheduled_for is not null and hashtags is not null and output_path is not null));
create index if not exists studio_animations_sched_idx on public.studio_animations (user_id, scheduled_for) where scheduled_for is not null;

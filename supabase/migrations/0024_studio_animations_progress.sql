-- Progreso del render de cada vídeo animado (lo escribe el worker; la app lo enseña en vivo).
alter table public.studio_animations
  add column if not exists progress smallint not null default 0 check (progress between 0 and 100),
  add column if not exists stage text check (char_length(stage) <= 80);

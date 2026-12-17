-- Formato C · vídeo animado con voz en off («tablero vivo», Kit 03).
--
-- Una fila por vídeo. La primera versión (parent_id null) guarda los 3 guiones
-- propuestos; el usuario edita uno y lo aprueba (script). «Generar las 10» crea
-- 10 filas hijas (parent_id) con su variante (gancho, voz, música, paleta…).
--   speeches  = [{ titulo, lineas: [..] }] (3 propuestas, editables)
--   script    = guion aprobado, una frase por elemento
--   plan      = plan de escenas de la IA { escenas: [{ frase, clave, rotulo, pieza, en_palabra, detalle, sonido }] }
--   variant   = { i, paleta, subtitulos, final, gancho, musica, velocidad }
create table if not exists public.studio_animations (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  parent_id     uuid references public.studio_animations(id) on delete cascade,
  topic         text not null check (char_length(topic) between 1 and 300),
  details       text check (char_length(details) <= 2000),
  idea_id       uuid references public.studio_ideas(id) on delete set null,
  speeches      jsonb not null default '[]'::jsonb,
  script        text[] check (script is null or cardinality(script) between 1 and 80),
  voice         text check (voice is null or char_length(voice) between 3 and 80),
  speed         real not null default 1.05 check (speed between 0.9 and 1.15),
  variant       jsonb not null default '{}'::jsonb,
  plan          jsonb,
  voiceover_id  uuid references public.studio_voiceovers(id) on delete set null,
  status        text not null default 'guiones'
                check (status in ('guiones', 'queued', 'running', 'ready', 'failed', 'approved', 'discarded')),
  output_path   text,
  duration_s    numeric(7,2),
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists studio_animations_user_idx on public.studio_animations (user_id, created_at desc);
create index if not exists studio_animations_parent_idx on public.studio_animations (parent_id);

alter table public.studio_animations enable row level security;
-- Leer las suyas. Crear y cambiar, solo el servidor (con las comprobaciones de plan y coste).
create policy "studio_animations read own" on public.studio_animations
  for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.studio_animations from anon, authenticated;

create or replace function public.studio_animations_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists studio_animations_touch on public.studio_animations;
create trigger studio_animations_touch before update on public.studio_animations
  for each row execute function public.studio_animations_touch();

alter table public.studio_jobs drop constraint if exists studio_jobs_type_check;
alter table public.studio_jobs add constraint studio_jobs_type_check
  check (type in ('render_variant', 'classify_clip', 'transcribe_clip', 'assemble_takes', 'voiceover', 'clone_voice', 'render_animation'));

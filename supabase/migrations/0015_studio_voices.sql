-- Voces en off (formato C · animación con voz en off).
--
-- studio_voiceovers: cada voz en off generada (frase a frase). La usan la prueba
-- de voces del perfil y, después, los vídeos animados.
--   voice      = id del catálogo (lib/voices.ts) o 'propia:<uuid de studio_voices>'
--   lines      = el guion, una frase por elemento
--   timings    = { duration, lines: [{ i, text, s, e, words: [{ w, s, e }] }] }
--   audio_path = <usuario>/voz/<id>.m4a en el bucket studio-clips
create table if not exists public.studio_voiceovers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  voice       text not null check (char_length(voice) between 3 and 80),
  lines       text[] not null check (cardinality(lines) between 1 and 80),
  speed       real not null default 1 check (speed between 0.8 and 1.2),
  purpose     text not null default 'prueba' check (purpose in ('prueba', 'animacion')),
  status      text not null default 'queued' check (status in ('queued', 'running', 'ready', 'failed')),
  audio_path  text,
  timings     jsonb,
  error       text,
  created_at  timestamptz not null default now()
);
create index if not exists studio_voiceovers_user_idx on public.studio_voiceovers (user_id, created_at desc);
alter table public.studio_voiceovers enable row level security;
-- Leer las suyas. Crear y cambiar, solo el servidor (encola el trabajo a la vez).
create policy "studio_voiceovers read own" on public.studio_voiceovers
  for select to authenticated using ((select auth.uid()) = user_id);

-- «Mi propia voz» (clonada en ElevenLabs). Solo la del propio usuario y con su
-- permiso: se guarda el texto exacto que aceptó y cuándo.
create table if not exists public.studio_voices (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 40),
  provider          text not null default 'elevenlabs' check (provider in ('elevenlabs')),
  provider_voice_id text,
  sample_path       text not null,
  consent_text      text not null,
  consented_at      timestamptz not null,
  status            text not null default 'queued' check (status in ('queued', 'running', 'ready', 'failed')),
  error             text,
  created_at        timestamptz not null default now()
);
create index if not exists studio_voices_user_idx on public.studio_voices (user_id, created_at desc);
alter table public.studio_voices enable row level security;
create policy "studio_voices read own" on public.studio_voices
  for select to authenticated using ((select auth.uid()) = user_id);

-- Voz elegida por defecto para los vídeos animados.
alter table public.studio_profiles add column if not exists default_voice text;

-- Trabajos nuevos. assemble_takes faltaba aquí desde 0013 (el montaje de tomas no se podía encolar).
alter table public.studio_jobs drop constraint if exists studio_jobs_type_check;
alter table public.studio_jobs add constraint studio_jobs_type_check
  check (type in ('render_variant', 'classify_clip', 'transcribe_clip', 'assemble_takes', 'voiceover', 'clone_voice'));

-- El bucket acepta audio (grabación para clonar la voz, voces generadas).
update storage.buckets
  set allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm', 'image/png', 'image/jpeg', 'image/webp',
                                 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/ogg']
  where id = 'studio-clips';

-- Network Creator Studio: tablas propias, en el MISMO proyecto de Supabase que
-- NetworkCreator. Todo lleva el prefijo studio_ para no tocar nada de la app
-- antigua (app_state, etc.). Cada usuario solo ve y cambia lo suyo (RLS).
--
-- Aplicada el 2026-12-16 en el proyecto de NetworkCreator (migración studio_0001).

-- ---------------------------------------------------------------------------
-- Perfil del creador en Studio (plan, cupo diario, gustos)
-- ---------------------------------------------------------------------------
create table if not exists public.studio_profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  plan         text not null default 'none' check (plan in ('none', 'basico', 'pro')),
  daily_limit  int  not null default 0 check (daily_limit between 0 and 50),
  niche        text,
  likes        jsonb not null default '[]'::jsonb,
  dislikes     jsonb not null default '[]'::jsonb,
  autopilot    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Clips subidos. kind: de fondo (se quita su audio), hablando (se mantiene la
-- voz) o pendiente de clasificar.
-- ---------------------------------------------------------------------------
create table if not exists public.studio_clips (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  kind          text not null default 'unknown' check (kind in ('broll', 'talking', 'unknown')),
  kind_source   text not null default 'user' check (kind_source in ('user', 'auto')),
  storage_path  text not null unique,
  file_name     text,
  duration_s    numeric(7,2),
  width         int,
  height        int,
  status        text not null default 'uploaded'
                check (status in ('uploaded', 'processing', 'ready', 'failed')),
  times_used    int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists studio_clips_user_idx on public.studio_clips (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Variantes: cada clip da ~10 (frase, música, color, ritmo). Siempre 5 hashtags.
-- ---------------------------------------------------------------------------
create table if not exists public.studio_variants (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  clip_id        uuid not null references public.studio_clips(id) on delete cascade,
  params         jsonb not null,            -- { phrase, music, color, pace }
  caption        text,
  hashtags       text[] not null check (cardinality(hashtags) = 5),
  status         text not null default 'queued'
                 check (status in ('queued', 'rendering', 'ready', 'scheduled', 'published', 'failed')),
  output_path    text,
  scheduled_for  timestamptz,
  published_at   timestamptz,
  ig_media_id    text,
  is_trial       boolean not null default true,
  created_at     timestamptz not null default now()
);
create index if not exists studio_variants_user_idx on public.studio_variants (user_id, scheduled_for);

-- ---------------------------------------------------------------------------
-- Cola de trabajos para el worker de render (solo la usa el servidor).
-- ---------------------------------------------------------------------------
create table if not exists public.studio_jobs (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  type        text not null check (type in ('render_variant', 'classify_clip')),
  payload     jsonb not null,
  status      text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts    int not null default 0,
  last_error  text,
  locked_at   timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists studio_jobs_pending_idx on public.studio_jobs (status, created_at);

-- Reserva atómica del siguiente trabajo (evita que dos workers cojan el mismo).
create or replace function public.studio_claim_job()
returns setof public.studio_jobs
language sql
security definer
set search_path = public
as $$
  update public.studio_jobs j
     set status = 'running', locked_at = now(), attempts = attempts + 1
   where j.id = (
     select id from public.studio_jobs
      where status = 'pending'
      order by created_at
      for update skip locked
      limit 1
   )
  returning j.*;
$$;
revoke all on function public.studio_claim_job() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Seguridad: cada usuario solo lo suyo. studio_jobs: sin acceso desde el
-- navegador (solo service role, que se salta RLS).
-- ---------------------------------------------------------------------------
alter table public.studio_profiles enable row level security;
alter table public.studio_clips    enable row level security;
alter table public.studio_variants enable row level security;
alter table public.studio_jobs     enable row level security;

create policy "studio_profiles own" on public.studio_profiles
  for select using (auth.uid() = user_id);
create policy "studio_profiles insert own" on public.studio_profiles
  for insert with check (auth.uid() = user_id and plan = 'none' and daily_limit = 0);
-- plan y daily_limit solo los cambia el servidor (webhook de Hotmart).
create policy "studio_profiles update own" on public.studio_profiles
  for update using (auth.uid() = user_id);

create or replace function public.studio_profiles_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (new.plan is distinct from old.plan or new.daily_limit is distinct from old.daily_limit) then
    raise exception 'plan y daily_limit solo los cambia el servidor';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists studio_profiles_guard on public.studio_profiles;
create trigger studio_profiles_guard before update on public.studio_profiles
  for each row execute function public.studio_profiles_guard();

create policy "studio_clips own" on public.studio_clips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "studio_variants read own" on public.studio_variants
  for select using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Almacenamiento: bucket privado. Ruta obligatoria: <user_id>/<archivo>.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio-clips', 'studio-clips', false, 524288000,
        array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

create policy "studio-clips read own" on storage.objects
  for select using (bucket_id = 'studio-clips' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "studio-clips upload own" on storage.objects
  for insert with check (bucket_id = 'studio-clips' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "studio-clips delete own" on storage.objects
  for delete using (bucket_id = 'studio-clips' and (storage.foldername(name))[1] = auth.uid()::text);

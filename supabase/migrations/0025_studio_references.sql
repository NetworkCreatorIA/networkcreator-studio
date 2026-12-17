-- «Hazlo como este»: el usuario sube un reel que le gusta y la app saca su
-- ESTRUCTURA (formato, gancho, ritmo, texto en pantalla, audio) para hacer uno suyo.
-- Regla: se copia la estructura, nunca el vídeo ni el texto. El vídeo se borra en
-- cuanto el worker lo mide; los fotogramas y la transcripción, en cuanto la IA saca la ficha.
create table if not exists public.studio_references (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  topic        text check (char_length(topic) <= 300),
  storage_path text,
  status       text not null default 'queued'
               check (status in ('queued', 'measuring', 'measured', 'analyzing', 'ready', 'failed')),
  progress     smallint not null default 0 check (progress between 0 and 100),
  metrics      jsonb,   -- lo que mide el worker (duración, cortes, voz, palabras/s…)
  ficha        jsonb,   -- la estructura que saca la IA
  versions     jsonb,   -- 3 versiones del usuario con esa estructura
  error        text check (char_length(error) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists studio_references_user_idx on public.studio_references (user_id, created_at desc);

create or replace function public.studio_references_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists studio_references_touch on public.studio_references;
create trigger studio_references_touch before update on public.studio_references
  for each row execute function public.studio_references_touch();

alter table public.studio_references enable row level security;
create policy "studio_references read own" on public.studio_references
  for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete, truncate on public.studio_references from anon, authenticated;
revoke all on public.studio_references from anon;

alter table public.studio_jobs drop constraint if exists studio_jobs_type_check;
alter table public.studio_jobs add constraint studio_jobs_type_check
  check (type in ('render_variant', 'classify_clip', 'transcribe_clip', 'assemble_takes', 'voiceover', 'clone_voice', 'render_animation', 'analyze_reference'));

-- Instagram: cada usuario conecta su cuenta profesional (Instagram Login) y la app
-- sube sola sus vídeos programados como REELS DE PRUEBA (trial reels: solo los ven
-- quienes no le siguen; pasarlos al perfil lo decide el usuario en Instagram).
-- Permisos que se piden: perfil básico, publicar contenido y estadísticas. Nunca mensajes.

create table if not exists public.studio_instagram (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  ig_user_id    text not null,
  username      text,
  account_type  text,
  token_enc     text not null,                -- token largo cifrado (lib/igtoken.ts, STUDIO_TOKEN_KEY)
  expires_at    timestamptz,
  scopes        text[] not null default '{}',
  auto_publish  boolean not null default true,
  status        text not null default 'ok' check (status in ('ok', 'error')),
  last_error    text check (char_length(last_error) <= 1000),
  connected_at  timestamptz not null default now(),
  refreshed_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.studio_instagram enable row level security;
create policy "studio_instagram leer la mía" on public.studio_instagram
  for select to authenticated using (user_id = (select auth.uid()));
-- El token nunca sale del servidor: el usuario solo puede leer estas columnas.
revoke all on public.studio_instagram from anon, authenticated;
grant select (user_id, ig_user_id, username, account_type, expires_at, scopes, auto_publish, status, last_error, connected_at)
  on public.studio_instagram to authenticated;

-- Estado de la subida a Instagram de cada vídeo programado.
do $$
declare t text;
begin
  foreach t in array array['studio_variants', 'studio_animations'] loop
    execute format('alter table public.%I
      add column if not exists ig_status text check (ig_status in (''publishing'', ''retry'', ''published'', ''failed'')),
      add column if not exists ig_attempts integer not null default 0,
      add column if not exists ig_retry_at timestamptz,
      add column if not exists ig_container_id text,
      add column if not exists ig_media_id text,
      add column if not exists ig_permalink text,
      add column if not exists ig_error text check (char_length(ig_error) <= 1000),
      add column if not exists published_at timestamptz', t);
    execute format('create index if not exists %I on public.%I (scheduled_for) where status = ''scheduled''', t || '_ig_due_idx', t);
  end loop;
end $$;

-- Tendencias de Reels que el radar diario descubre en Instagram.
-- Nombre sin el prefijo studio_ a petición de Marc (17-12-2026): la llena el radar, no la app.
--
-- Solo escribe el servidor (service role, que se salta RLS). Los usuarios con
-- sesión solo leen. La app usa las vigentes: últimos 14 días y estado ≠ obsoleto.
-- Los audios NO se descargan ni se meten en los vídeos: la app solo le dice al
-- usuario cuál añadir en Instagram al publicar y desde qué segundo.
create table if not exists public.radar_tendencias (
  id                uuid primary key default gen_random_uuid(),
  fecha             date not null default current_date,
  tipo              text not null check (tipo in ('gancho', 'formato', 'audio', 'idea')),
  texto             text not null check (char_length(texto) between 1 and 500),
  ejemplo           text check (ejemplo is null or char_length(ejemplo) <= 1000),
  cuenta_origen     text check (cuenta_origen is null or cuenta_origen ~ '^@?[A-Za-z0-9._]{1,30}$'),
  multiplo_visitas  numeric(10, 2) check (multiplo_visitas is null or multiplo_visitas >= 0),
  num_reels         integer check (num_reels is null or num_reels >= 0),
  estado            text not null default 'subiendo' check (estado in ('subiendo', 'en_pico', 'bajando', 'obsoleto')),
  -- Solo para tipo = 'audio'
  audio_nombre      text check (audio_nombre is null or char_length(audio_nombre) <= 200),
  audio_url         text check (audio_url is null or audio_url ~ '^https://'),
  audio_drop_s      numeric(6, 2) check (audio_drop_s is null or audio_drop_s >= 0),
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now(),
  constraint radar_audio_campos check (
    (tipo = 'audio' and audio_nombre is not null)
    or (tipo <> 'audio' and audio_nombre is null and audio_url is null and audio_drop_s is null)
  ),
  -- Una tendencia por día, tipo y texto: el radar puede repetir el envío sin duplicar (upsert).
  constraint radar_tendencias_unica unique (fecha, tipo, texto)
);

create index if not exists radar_tendencias_vigentes_idx on public.radar_tendencias (fecha desc, tipo) where estado <> 'obsoleto';

create or replace function public.radar_tendencias_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;
drop trigger if exists radar_tendencias_touch on public.radar_tendencias;
create trigger radar_tendencias_touch before update on public.radar_tendencias
  for each row execute function public.radar_tendencias_touch();

alter table public.radar_tendencias enable row level security;
-- Leer: cualquier usuario con sesión. Sin políticas de escritura: solo el servidor.
create policy "radar_tendencias leer" on public.radar_tendencias
  for select to authenticated using (true);
revoke insert, update, delete, truncate on public.radar_tendencias from anon, authenticated;
revoke all on public.radar_tendencias from anon;

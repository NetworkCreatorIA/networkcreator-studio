-- Patrones de edición que el radar saca cada domingo de sus «fichas de edición»
-- (lo que tienen en común los reels que más revientan frente a los normales).
-- La app los usa como punto de partida al generar las 10 variantes (lib/patterns.ts).
-- Solo escribe el servidor (el radar); los usuarios con sesión solo leen.
-- Sin prefijo studio_ a petición del usuario, como radar_tendencias.

create table if not exists public.radar_patrones_edicion (
  id              uuid primary key default gen_random_uuid(),
  semana          date not null default current_date,   -- el domingo de la tanda
  formato         text not null check (formato in ('frase_clip', 'cabeza_parlante', 'animacion')),
  parametro       text not null check (parametro in (
                    'duracion_s', 'corte_cada_s', 'encuadre', 'texto_posicion', 'texto_estilo', 'tipografia',
                    'texto_tamano', 'texto_color', 'transicion', 'movimiento', 'musica_entrada_s', 'drop_s',
                    'voz', 'gancho_3s', 'estructura')),
  valor           text not null check (char_length(valor) between 1 and 300),
  fichas          integer not null check (fichas >= 1),  -- en cuántas fichas se basa
  multiplo        numeric(10,2) check (multiplo >= 0),   -- cuánto mejor funcionan los que lo cumplen
  notas           text check (char_length(notas) <= 1000),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  constraint radar_patrones_unico unique (semana, formato, parametro, valor)
);

create index if not exists radar_patrones_semana_idx on public.radar_patrones_edicion (semana desc, formato);

create or replace function public.radar_patrones_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;
drop trigger if exists radar_patrones_touch on public.radar_patrones_edicion;
create trigger radar_patrones_touch before update on public.radar_patrones_edicion
  for each row execute function public.radar_patrones_touch();

alter table public.radar_patrones_edicion enable row level security;
create policy "radar_patrones leer" on public.radar_patrones_edicion
  for select to authenticated using (true);
revoke insert, update, delete, truncate on public.radar_patrones_edicion from anon, authenticated;
revoke all on public.radar_patrones_edicion from anon;

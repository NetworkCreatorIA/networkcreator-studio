-- Conocimiento del radar: lo que ha aprendido sobre qué hace reventar un reel
-- (Radar/CONOCIMIENTO.md en el Mac de Marc). El radar lo sube cada día con el
-- conector de Supabase; la app usa la versión más reciente en los prompts de la IA.
create table if not exists public.radar_conocimiento (
  fecha date primary key,
  texto text not null check (char_length(texto) between 1 and 40000),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create or replace function public.radar_conocimiento_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;
drop trigger if exists radar_conocimiento_touch on public.radar_conocimiento;
create trigger radar_conocimiento_touch before update on public.radar_conocimiento
  for each row execute function public.radar_conocimiento_touch();

alter table public.radar_conocimiento enable row level security;
-- Leer: cualquier usuario con sesión. Escribir: solo el servidor (y el radar con el conector).
create policy "radar_conocimiento leer" on public.radar_conocimiento
  for select to authenticated using (true);
revoke insert, update, delete, truncate on public.radar_conocimiento from anon, authenticated;
revoke all on public.radar_conocimiento from anon;

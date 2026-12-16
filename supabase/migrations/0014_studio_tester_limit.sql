-- Cuentas de prueba del equipo: sin tope práctico de vídeos al día.
-- Los planes de pago siguen en 10 (Básico) y 20 (Pro); solo el servidor cambia daily_limit.
alter table public.studio_profiles drop constraint if exists studio_profiles_daily_limit_check;
alter table public.studio_profiles add constraint studio_profiles_daily_limit_check check (daily_limit between 0 and 1000);

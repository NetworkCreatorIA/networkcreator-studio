-- Trabajo nuevo: transcribir un clip que el usuario marcó a mano como "hablando".
alter table public.studio_jobs drop constraint if exists studio_jobs_type_check;
alter table public.studio_jobs add constraint studio_jobs_type_check
  check (type in ('render_variant', 'classify_clip', 'transcribe_clip'));

-- Eventos de Hotmart de los productos de Studio. Sirve para no procesar dos
-- veces el mismo aviso y para activar el plan a quien paga ANTES de
-- registrarse (se aplica cuando entra con ese email). Solo el servidor.
create table if not exists public.studio_billing_events (
  id          bigint generated always as identity primary key,
  event_key   text not null unique,
  event       text not null,
  email       text not null,
  product_id  text,
  plan        text check (plan in ('basico', 'pro')),
  action      text not null check (action in ('grant', 'revoke', 'ignore')),
  user_id     uuid references auth.users(id) on delete set null,
  applied_at  timestamptz,
  payload     jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists studio_billing_events_email_idx on public.studio_billing_events (lower(email)) where applied_at is null;
alter table public.studio_billing_events enable row level security;

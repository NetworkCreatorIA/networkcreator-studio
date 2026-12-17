-- Errores del navegador de los usuarios (app/reportClientError.ts), para depurar lo
-- que falla en los móviles. Solo escribe y lee el servidor.
create table if not exists public.studio_client_errors (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete cascade,
  where_      text,
  message     text not null,
  stack       text,
  digest      text,
  url         text,
  user_agent  text,
  created_at  timestamptz not null default now()
);
alter table public.studio_client_errors enable row level security;
revoke all on public.studio_client_errors from anon, authenticated;
create index if not exists studio_client_errors_created_idx on public.studio_client_errors (created_at desc);

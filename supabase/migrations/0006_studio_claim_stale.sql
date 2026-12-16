-- Si el worker se cae a mitad de un trabajo, este se queda en "running".
-- Ahora también se recogen los que llevan más de 30 minutos bloqueados
-- (máximo 3 intentos, para que un vídeo que tumba el worker no se repita sin fin).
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
         or (status = 'running' and locked_at < now() - interval '30 minutes' and attempts < 3)
      order by created_at
      for update skip locked
      limit 1
   )
  returning j.*;
$$;
revoke all on function public.studio_claim_job() from public, anon, authenticated;

-- Transcripción (palabras con tiempos) de los vídeos hablando. La rellena el
-- worker la primera vez que renderiza el clip y se reutiliza en sus variantes.
alter table public.studio_clips add column if not exists transcript jsonb;

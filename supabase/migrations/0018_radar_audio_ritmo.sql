-- Audios en tendencia: desde qué segundo de la canción ponerlo en Instagram, su ritmo
-- y en qué segundos del vídeo caen los compases fuertes (cada 4 pulsos).
-- audio_drop_s sigue siendo el segundo DEL VÍDEO donde cae el golpe.
alter table public.radar_tendencias
  add column if not exists audio_inicio_s numeric(7,2) check (audio_inicio_s >= 0),
  add column if not exists audio_bpm numeric(6,2) check (audio_bpm between 40 and 250),
  add column if not exists audio_compases_s numeric[] check (
    audio_compases_s is null or (cardinality(audio_compases_s) <= 200 and 0 <= all (audio_compases_s) and 600 >= all (audio_compases_s))
  );

alter table public.radar_tendencias drop constraint if exists radar_audio_campos;
alter table public.radar_tendencias add constraint radar_audio_campos check (
  (tipo = 'audio' and audio_nombre is not null)
  or (tipo <> 'audio' and audio_nombre is null and audio_url is null and audio_drop_s is null
      and audio_inicio_s is null and audio_bpm is null and audio_compases_s is null)
);

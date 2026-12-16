-- "Cuéntame quién eres": texto largo y libre (historia, a qué se dedica, cómo
-- habla). Cuanto más escribe, mejor contenido personal le hace la IA.
alter table public.studio_profiles
  add column if not exists about text check (about is null or char_length(about) <= 20000);

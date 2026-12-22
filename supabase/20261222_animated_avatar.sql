-- Após 20261216_hero_avatars.sql. A política de leitura continua restrita ao dono.
-- A RPC só grava avatar. Uma cópia em original_avatar sobrevive inclusive ao reset da foto.
begin;
alter table public.hero_avatars add column if not exists original_avatar text;
alter table public.hero_avatars drop constraint hero_avatars_avatar_check,
  add constraint hero_avatars_avatar_check check (octet_length(avatar) <= 524288 and
    (avatar ~ '^data:image/(jpeg|png|webp|gif);base64,[a-zA-Z0-9+/]+=*$'
      or (avatar ~ '^https?://[^[:space:]]+$' and length(avatar) <= 4096)));
commit;

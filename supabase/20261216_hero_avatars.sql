-- Miniaturas de 320px e links ficam fora do JWT e das consultas de progresso.
create table public.hero_avatars (
  user_id uuid primary key references auth.users(id) on delete cascade,
  avatar text check (octet_length(avatar) <= 524288 and
    (avatar ~ '^data:image/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$'
      or (avatar ~ '^https?://[^[:space:]]+$' and length(avatar) <= 4096)))
);

alter table public.hero_avatars enable row level security;
revoke all on public.hero_avatars from public, anon, authenticated;
grant select on public.hero_avatars to authenticated;
create policy read_own_avatar on public.hero_avatars for select to authenticated
  using (user_id = (select auth.uid()));

-- Uma linha nula indica restauração explícita da foto padrão, inclusive em
-- dispositivos que ainda tenham uma cópia local de uma versão anterior.
create function public.save_hero_avatar(p_avatar text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Faça login para salvar a foto'; end if;
  insert into public.hero_avatars (user_id, avatar) values (auth.uid(), p_avatar)
  on conflict (user_id) do update set avatar = excluded.avatar;
end;
$$;
revoke all on function public.save_hero_avatar(text) from public, anon;
grant execute on function public.save_hero_avatar(text) to authenticated;

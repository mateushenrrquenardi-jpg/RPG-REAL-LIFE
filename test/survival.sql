-- Rodar por inteiro em banco de teste com um perfil. Nenhuma alteração deve persistir.
begin;
do $test$
declare
  u uuid;
  d date := public.rpg_today();
  w date := d - extract(dow from d)::int;
  q public.quests;
  b jsonb;
  cash int;
  xp int;
  previous_hp int;
begin
  select user_id into strict u from public.profiles;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.refresh_daily_routines();
  delete from rpg_internal.boss_weeks where user_id=u;
  update public.profiles set nivel=14,exp_atual=90,exp_necessaria=100 where user_id=u;
  if public.get_weekly_boss() is not null then raise exception 'Bloqueio'; end if;
  q := public.save_daily_quest(null,'Teste 14','forca',7,null,'inteligencia',false);
  perform public.complete_quest(q.id);
  b := public.get_weekly_boss();
  if (b->>'hp')::int is distinct from 100 or b->>'hero_hp' is not null or jsonb_array_length(b->'hits')<>0
    then raise exception 'Liberação no 15'; end if;
  update public.profiles set exp_atual=90,exp_necessaria=100 where user_id=u;
  q := public.save_daily_quest(null,'Teste 15','forca',7,null,'inteligencia',false);
  perform public.complete_quest(q.id);
  b := public.get_weekly_boss();
  if (b->>'hp')::int is distinct from 90 or (b->>'hero_hp')::int is distinct from 180
    or b->>'max_hp'<>'100' or b->'attacks'<>'[]'::jsonb then raise exception 'Transição para 16'; end if;
  perform rpg_internal.boss_defend(d);
  perform rpg_internal.boss_defend(d-1);
  if b is distinct from public.get_weekly_boss() then raise exception 'Dano antes da hora'; end if;
  if rpg_internal.boss_damage(0,0,0)<>0 or rpg_internal.boss_damage(5,5,0)<>0
    or rpg_internal.boss_damage(4,5,0)<>10 or rpg_internal.boss_damage(3,5,0)<>20
    or rpg_internal.boss_damage(2,5,0)<>30 or rpg_internal.boss_damage(1,5,2)<>60
    then raise exception 'Faixas de dano'; end if;
  if rpg_internal.boss_difficulty(16,'forca',w-700)<>420 then raise exception 'HP padrão'; end if;
  insert into public.practice_attribute_completions(user_id,quest_id,completed_on,practice_attribute)
    select u,gen_random_uuid(),w-701,'forca' from generate_series(1,140);
  if rpg_internal.boss_difficulty(16,'forca',w-700)<>490 or rpg_internal.boss_difficulty(16,'forca',w-699)<>420
    then raise exception 'Histórico e semana parcial'; end if;

  -- Semanas antigas isoladas do histórico de jogo.
  delete from rpg_internal.boss_weeks where user_id=u;
  update rpg_internal.boss_access set arena_on=w-700,survival_on=w-700 where user_id=u;
  select gold,exp_atual into cash,xp from public.profiles where user_id=u;
  perform rpg_internal.boss_defend(w-700);
  perform rpg_internal.boss_defend(w-700);
  select hero_hp into previous_hp from rpg_internal.boss_weeks where user_id=u and week_start=w-700;
  if previous_hp is distinct from 140 then raise exception 'Ataque duplicado'; end if;
  perform rpg_internal.boss_defend(w-694);
  if not exists(select from rpg_internal.boss_attacks where user_id=u and attack_day=w-694 and finisher=54 and remaining=46)
    then raise exception 'Golpe final'; end if;
  update rpg_internal.boss_access set defense_next=w-7 where user_id=u;
  b := public.get_weekly_boss();
  if b is distinct from public.get_weekly_boss() or b is null or (b->>'max_hp')::int<420
    or b->>'week'<>w::text or not exists(select from public.profiles where user_id=u and gold=cash and exp_atual=xp)
    then raise exception 'Fechamento offline'; end if;
  update rpg_internal.boss_weeks set hero_hp=0 where user_id=u and week_start=w;
  b := public.get_weekly_boss();
  q := public.save_daily_quest(null,'Teste derrota','forca',7,null,'magia',false);
  perform public.complete_quest(q.id);
  if public.get_weekly_boss() is distinct from b then raise exception 'Ataque após derrota'; end if;
  if (rpg_internal.boss_for_day(w+7)).hero_hp is distinct from 180 then raise exception 'Recuperação'; end if;
end;
$test$;
rollback;

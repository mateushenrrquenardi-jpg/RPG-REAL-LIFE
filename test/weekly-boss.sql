-- Teste transacional para banco com um único perfil. Executar inteiro.
begin;
do $test$
declare
  u uuid;
  d date := public.rpg_today();
  w date := d - extract(dow from d)::int;
  q public.quests;
  m public.quests;
  state_ jsonb;
  cash int;
  xp int;
  victory_count int;
  new_boss rpg_internal.boss_weeks;
begin
  select user_id into strict u from public.profiles;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.refresh_daily_routines();
  -- Isolar o teste das batalhas e metas reais. Tudo é revertido no fim.
  delete from rpg_internal.boss_weeks where user_id=u;
  update public.profiles set nivel=14 where user_id=u;
  update public.profiles set nivel=15,exp_atual=0,exp_necessaria=1000 where user_id=u;
  select count(*) into victory_count from public.gold_transactions where user_id=u and origin='boss_victory';
  state_ := public.get_weekly_boss();
  if state_->>'hp'<>'100' or state_->>'weakness'<>'inteligencia' or (state_->>'ends')::date<>w+7
    then raise exception 'estreia'; end if;

  q := public.save_daily_quest(null,'Foco','forca',7,null,'inteligencia',false);
  perform public.complete_quest(q.id);
  if public.get_weekly_boss()->>'hp'<>'90' then raise exception 'fraqueza'; end if;
  q := public.save_daily_quest(null,'Sem vínculo','forca',7,null,null,false);
  perform public.complete_quest(q.id);
  q := public.save_daily_quest(null,'Água','forca',7,null,'forca',false);
  m := public.save_quest(null,'Teste volume','principal','forca',7,'medidor_diario','Volume','ml',1000,0,null,null,q.id,80);
  perform public.add_daily_meter_progress(m.id,500,'ml');
  if public.get_weekly_boss()->>'hp'<>'90' then raise exception 'parcial ou sem vínculo'; end if;
  perform public.add_daily_meter_progress(m.id,500,'ml');
  perform public.add_daily_meter_progress(m.id,250,'ml');
  perform public.refresh_daily_routines();
  state_ := public.get_weekly_boss();
  if state_->>'hp'<>'87' or jsonb_array_length(state_->'hits')<>2 then raise exception 'medidor duplicado'; end if;

  q := public.save_quest(null,'Teste final','side','carisma',7);
  perform public.set_quest_practice_attribute(q.id,'carisma');
  update rpg_internal.boss_weeks set hp=2 where user_id=u and week_start=w;
  update public.profiles set exp_atual=0 where user_id=u returning gold into cash;
  perform public.complete_quest(q.id);
  perform public.get_weekly_boss();
  state_ := public.get_weekly_boss();
  if state_->>'hp'<>'0' or state_->'gallery'->0->>'won' is null
    or state_->'hits'->0->>'damage'<>'2'
    or not exists(select from public.profiles where user_id=u and exp_atual=10 and gold=cash+53)
    then raise exception 'vitória e Gold da side'; end if;
  q := public.save_daily_quest(null,'Após vitória','forca',7,null,'forca',false);
  perform public.complete_quest(q.id);
  if (select count(*) from public.gold_transactions where user_id=u and origin='boss_victory')<>victory_count+1
    or state_<>public.get_weekly_boss() then raise exception 'prêmio ou golpe repetido'; end if;

  -- Simular fechamento atrasado de sábado e nova semana sem alterar o relógio.
  update rpg_internal.boss_access set arena_on=w-7 where user_id=u;
  delete from rpg_internal.boss_weeks where user_id=u;
  insert into rpg_internal.boss_weeks(user_id,week_start,starts_on,weakness,hp)
    values(u,w-7,w-7,'inteligencia',15);
  q := public.save_daily_quest(null,'Zero Feed','forca',7,null,null,true);
  update public.quests set avoid_next_on=w-2,routine_started_on=w-2 where id=q.id;
  insert into public.daily_failures(quest_id,user_id,failed_on)
    select q.id,u,t::date from generate_series(w-2,d-1,interval '1 day') t where t::date<>w-1;
  state_ := public.get_weekly_boss();
  if state_->'gallery'->0->>'won' is distinct from (w-1)::text or state_->>'hp'<>'100'
    or state_->>'weakness'='inteligencia' or
    (select count(*) from rpg_internal.boss_hits where user_id=u and quest_id=q.id and damage=15)<>1
    then raise exception 'virada de domingo, falha ou Zero Feed'; end if;
  select gold,exp_atual into cash,xp from public.profiles where user_id=u;
  new_boss := rpg_internal.boss_for_day(w+7);
  if new_boss.hp<>100 or new_boss.weakness=state_->>'weakness'
    or not exists(select from public.profiles where user_id=u and gold=cash and exp_atual=xp)
    then raise exception 'fuga ou penalidade'; end if;
end;
$test$;
rollback;

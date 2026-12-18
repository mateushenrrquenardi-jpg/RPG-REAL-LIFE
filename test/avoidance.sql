-- Teste de integração em banco de perfil único. Sempre reverter.
begin;
do $test$
declare
  u uuid;
  q public.quests;
  manual public.quests;
  d date := public.rpg_today();
  lvl int;
  cash int;
  retry boolean := false;
  state_ record;
begin
  select user_id into strict u from public.profiles;
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform public.refresh_daily_routines();
  select nivel, gold into lvl, cash from public.profiles where user_id = u;
  update public.profiles set exp_atual = 0, exp_necessaria = 100 where user_id = u;
  perform public.ensure_practice_attributes();
  update public.practice_attributes set last_decay_on = d-3, carisma = 0, magia = 100 where user_id = u;
  q := public.save_daily_quest(null, 'Teste Evitar', 'carisma', 5, null, 'carisma', true);
  if q.avoid_next_on is distinct from d then raise exception 'início incorreto'; end if;
  perform public.set_daily_failure(q.id, d, true);
  perform public.set_daily_failure(q.id, d, true);
  select * into strict state_ from public.get_avoidance_state() where quest_id = q.id;
  if not state_.failed or state_.streak <> 0 then raise exception 'registro de falha'; end if;
  perform public.set_daily_failure(q.id, d, false);
  if exists(select from public.daily_failures where quest_id = q.id) then raise exception 'desfazer'; end if;
  begin
    perform public.set_daily_failure(q.id, d-1, true);
  exception when raise_exception then retry := true;
  end;
  if not retry then raise exception 'aceitou dia anterior'; end if;
  retry := false;
  begin
    perform public.complete_quest(q.id);
  exception when raise_exception then retry := true;
  end;
  if not retry then raise exception 'conclusão manual indevida'; end if;
  update public.quests set avoid_next_on = d-3, routine_started_on = d-3 where id = q.id;
  perform rpg_internal.close_all_days();
  perform public.refresh_daily_routines();
  perform public.get_practice_attributes();
  if (select count(*) from public.daily_completions where quest_id=q.id) <> 3
    or exists(select from public.daily_completions where quest_id=q.id and completed_on >= d)
    or (select count(*) from public.practice_attribute_completions where quest_id=q.id) <> 3
    or (select count(*) from public.history where user_id=u and acao='Teste Evitar'
      and (created_at at time zone 'America/Manaus')::date between d-3 and d-1) <> 3
    or not exists(select from public.profiles where user_id=u and exp_atual=30 and gold=cash+21 and nivel=lvl)
    or not exists(select from public.practice_attributes where user_id=u and carisma=12 and magia=97)
  then raise exception 'recuperação ou duplicidade'; end if;
  select * into strict state_ from public.get_avoidance_state() where quest_id=q.id;
  if state_.streak <> 3 or state_.failed then raise exception 'sequência de três dias'; end if;

  q := public.save_daily_quest(null,'Teste Falha','magia',7,null,'magia',true);
  update public.quests set avoid_next_on=d-2, routine_started_on=d-2 where id=q.id;
  insert into public.daily_failures values(q.id,u,d-1);
  update public.practice_attributes set last_decay_on=d-2,magia=99 where user_id=u;
  update public.profiles set exp_atual=95 where user_id=u;
  perform public.refresh_daily_routines();
  if not exists(select from public.profiles where user_id=u and exp_atual=5 and gold=cash+78 and nivel=lvl+1)
    or not exists(select from public.practice_attributes where user_id=u and magia=99)
    or (select count(*) from public.daily_completions where quest_id=q.id) <> 1
    or not exists(select from public.quests where id=q.id and routine_started_on=d)
    or not exists(select from public.get_avoidance_state() where quest_id=q.id and streak=0)
  then raise exception 'falha, nível ou limite de 100'; end if;

  manual := public.save_daily_quest(null,'Teste Realizar','magia',7,null,null,false);
  perform public.complete_quest(manual.id);
  manual := public.save_daily_quest(manual.id,manual.nome,'magia',7,null,null,true);
  if manual.avoid_next_on is distinct from d+1 or
     not exists(select from public.profiles where user_id=u and exp_atual=15 and gold=cash+85)
  then raise exception 'conversão de diária já paga'; end if;
end;
$test$;
rollback;

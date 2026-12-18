-- Teste de integração para banco com um único perfil. Reverter sempre.
begin;
do $test$
declare
  uid_ uuid;
  daily_ public.quests;
  water public.quests;
  counter public.quests;
  response jsonb;
  rejected boolean := false;
begin
  select user_id into strict uid_ from public.profiles;
  perform set_config('request.jwt.claim.sub',uid_::text,true);
  daily_ := public.save_daily_quest(null,'Teste água','forca',7,null,'forca',false);
  water := public.save_quest(null,'Teste volume','principal','forca',7,'medidor_diario','Volume','ml',2500,0,null,null,daily_.id,80);
  perform public.add_daily_meter_progress(water.id,250,'ml');
  perform public.add_daily_meter_progress(water.id,500,'ml');
  response := public.add_daily_meter_progress(water.id,1000,'ml');
  if (response->>'goal_current')::numeric <> 1750 or (response->>'daily_synced')::boolean then
    raise exception 'Erro ao somar água'; end if;
  response := public.add_daily_meter_progress(water.id,250,'ml');
  if not (response->>'daily_synced')::boolean then raise exception 'Diária de água'; end if;
  response := public.add_daily_meter_progress(water.id,1000,'ml');
  if (response->>'goal_current')::numeric <> 2500 or (response->>'added')::numeric <> 500
    or (response->>'daily_synced')::boolean or (select count(*) from public.daily_completions where quest_id=daily_.id) <> 1
    then raise exception 'Limite ou recompensa duplicada'; end if;

  daily_ := public.save_daily_quest(null,'Teste contagem','magia',7,null,null,false);
  counter := public.save_quest(null,'Teste unidades','principal','magia',7,'medidor_diario','Contagem','unidades',3,0,null,null,daily_.id,66);
  response := public.add_daily_meter_progress(counter.id,1,'unidades');
  if (response->>'daily_synced')::boolean then raise exception 'Conclusão antecipada'; end if;
  response := public.add_daily_meter_progress(counter.id,1,'unidades');
  if not (response->>'daily_synced')::boolean then raise exception 'Diária de contagem'; end if;
  perform public.add_daily_meter_progress(counter.id,1,'unidades');
  if (select count(*) from public.daily_completions where quest_id=daily_.id) <> 1 then raise exception 'Contagem duplicada'; end if;
  update public.quests set goal_last_reset_on=public.rpg_today()-1 where id=counter.id;
  response := public.add_daily_meter_progress(counter.id,1,'unidades');
  if (response->>'goal_current')::numeric <> 1 then raise exception 'Virada do dia'; end if;
  begin
    perform public.add_daily_meter_progress(counter.id,250,'ml');
  exception when raise_exception then rejected := true;
  end;
  if not rejected then raise exception 'Unidade incorreta aceita'; end if;
end;
$test$;
rollback;

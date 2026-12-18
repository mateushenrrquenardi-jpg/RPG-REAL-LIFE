-- Soma ao valor salvo, mesmo se outro aparelho já tiver atualizado o medidor.
-- A conclusão da diária e as recompensas continuam em update_main_quest_progress.
begin;
create function public.add_daily_meter_progress(p_quest_id uuid, p_amount numeric, p_unit text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  meter public.quests;
  initial numeric;
  target numeric;
begin
  if p_amount is null or p_amount <= 0 or p_amount >= 'Infinity'::numeric then
    raise exception 'Informe uma quantidade positiva.';
  end if;
  perform rpg_internal.close_days();
  select * into meter from public.quests
  where id = p_quest_id and user_id = auth.uid() and tipo = 'principal'
    and goal_type = 'medidor_diario' and status = 'ativa'
  for update;
  if not found or meter.goal_unit is distinct from p_unit or meter.goal_total is null then
    raise exception 'Medidor alterado. Atualize o painel.';
  end if;
  initial := case when meter.goal_last_reset_on = public.rpg_today()
    then coalesce(meter.goal_current, 0) else 0 end;
  target := least(meter.goal_total, initial + p_amount);
  if target <= initial then
    return jsonb_build_object('goal_current', initial, 'added', 0);
  end if;
  return public.update_main_quest_progress(meter.id, target)
    || jsonb_build_object('added', target - initial);
end;
$$;
revoke all on function public.add_daily_meter_progress(uuid,numeric,text) from public, anon;
grant execute on function public.add_daily_meter_progress(uuid,numeric,text) to authenticated;
commit;

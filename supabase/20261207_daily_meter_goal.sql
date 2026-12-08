-- Meta do tipo "medidor_diario": progresso diário com reset automático na virada do dia (America/Manaus)
-- e conclusão automática da diária vinculada ao atingir o percentual mínimo configurado (padrão: 80%).
-- Execute após 20261207_sync_main_quest_to_daily.sql.

alter table public.quests
  add column if not exists goal_trigger_pct integer not null default 80,
  add column if not exists goal_last_reset_on date;

update public.quests
set goal_last_reset_on = coalesce(public.rpg_today(), current_date)
where goal_last_reset_on is null;

alter table public.quests drop constraint if exists quests_goal_trigger_pct_check;
alter table public.quests add constraint quests_goal_trigger_pct_check
  check (goal_trigger_pct between 1 and 100);

alter table public.quests drop constraint if exists quests_goal_type_check;
alter table public.quests add constraint quests_goal_type_check
  check (goal_type is null or goal_type in ('livro', 'curso', 'compra', 'treino', 'protocolo', 'medidor_diario'));

alter table public.quests drop constraint if exists quests_goal_unit_check;
alter table public.quests add constraint quests_goal_unit_check
  check (goal_unit is null or goal_unit in ('paginas', 'aulas', 'porcentagem', 'horas', 'reais', 'treinos', 'dias', 'litros', 'ml', 'unidades'));

-- Atualiza refresh_daily_routines para também zerar metas do tipo medidor_diario na virada do dia.
create or replace function public.refresh_daily_routines()
returns void language plpgsql security definer set search_path = public as $$
declare
  q public.quests;
  v_today date := coalesce(public.rpg_today(), current_date);
  week_start date := v_today - extract(dow from v_today)::integer;
  completed_last_week integer;
  stage_days integer;
begin
  -- Zera medidores diários cujo último reset foi em um dia anterior.
  update public.quests
  set goal_current = 0,
      goal_last_reset_on = v_today
  where user_id = auth.uid()
    and goal_type = 'medidor_diario'
    and status = 'ativa'
    and coalesce(goal_last_reset_on, v_today - 1) < v_today;

  for q in select * from public.quests where user_id = auth.uid() and tipo = 'diaria' loop
    if q.weekly_target = 7 then
      if q.routine_started_on < v_today and exists (
        select 1 from generate_series(q.routine_started_on, v_today - 1, interval '1 day') as required(day)
        where not exists (
          select 1 from public.daily_completions dc where dc.quest_id = q.id and dc.completed_on = required.day::date
        )
      ) then
        update public.quests set routine_started_on = v_today, routine_fixed = false where id = q.id;
        q.routine_started_on := v_today;
        q.routine_fixed := false;
      end if;
    elsif q.routine_started_on < week_start then
      select count(*) into completed_last_week from public.daily_completions
        where quest_id = q.id and completed_on >= week_start - 7 and completed_on < week_start;
      if completed_last_week < q.weekly_target then
        update public.quests set routine_started_on = week_start, routine_fixed = false where id = q.id;
        q.routine_started_on := week_start;
        q.routine_fixed := false;
      end if;
    end if;

    stage_days := public.routine_stage_days(q.routine_level);
    if v_today - q.routine_started_on >= stage_days then
      if q.routine_level < 5 then
        update public.quests set routine_level = q.routine_level + 1, routine_started_on = v_today, routine_fixed = false where id = q.id;
      else
        update public.quests set routine_fixed = true where id = q.id;
      end if;
    end if;

    update public.quests set status = case when exists (
      select 1 from public.daily_completions dc where dc.quest_id = q.id and dc.completed_on = v_today
    ) then 'concluida' else 'ativa' end, completed_at = case when exists (
      select 1 from public.daily_completions dc where dc.quest_id = q.id and dc.completed_on = v_today
    ) then coalesce(completed_at, now()) else null end where id = q.id;
  end loop;
end;
$$;

-- Atualiza save_quest para suportar medidor_diario e p_goal_trigger_pct.
drop function if exists public.save_quest(uuid, text, text, text, integer, text, text, text, numeric, numeric, date, text, uuid);

create function public.save_quest(
  p_quest_id uuid,
  p_nome text,
  p_tipo text,
  p_atributo text,
  p_weekly_target integer default 7,
  p_goal_type text default null,
  p_goal_target_name text default null,
  p_goal_unit text default null,
  p_goal_total numeric default null,
  p_goal_current numeric default 0,
  p_goal_period_month date default null,
  p_descricao text default null,
  p_linked_daily_quest_id uuid default null,
  p_goal_trigger_pct integer default 80
)
returns public.quests language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests;
  v_today date := coalesce(public.rpg_today(), current_date);
begin
  if nullif(trim(p_nome), '') is null or char_length(trim(p_nome)) > 160 then raise exception 'Nome da quest inválido'; end if;
  if char_length(coalesce(p_descricao, '')) > 500 then raise exception 'Observação muito longa'; end if;
  if p_tipo not in ('side', 'principal', 'diaria') then raise exception 'Tipo de quest inválido'; end if;
  if p_atributo not in ('forca', 'magia', 'carisma', 'inteligencia') then raise exception 'Atributo inválido'; end if;
  if p_weekly_target not between 1 and 7 then raise exception 'Meta semanal inválida'; end if;

  if p_goal_trigger_pct is null then
    p_goal_trigger_pct := 80;
  end if;
  if p_goal_trigger_pct not between 1 and 100 then
    raise exception 'Percentual mínimo inválido';
  end if;

  if p_tipo <> 'principal' then
    p_goal_type := null; p_goal_target_name := null; p_goal_unit := null; p_goal_total := null; p_goal_current := 0; p_goal_period_month := null;
    p_linked_daily_quest_id := null;
    p_goal_trigger_pct := 80;
  else
    if p_linked_daily_quest_id is not null then
      if p_quest_id is not null and p_linked_daily_quest_id = p_quest_id then
        raise exception 'Uma missão não pode ser vinculada a si mesma';
      end if;
      if not exists (
        select 1 from public.quests
        where id = p_linked_daily_quest_id and user_id = auth.uid() and tipo = 'diaria'
      ) then
        raise exception 'Diária vinculada não encontrada';
      end if;
    end if;

    if p_goal_type is not null then
      if p_goal_type not in ('livro', 'curso', 'compra', 'treino', 'protocolo', 'medidor_diario') then raise exception 'Tipo de meta inválido'; end if;
      if nullif(trim(p_goal_target_name), '') is null or char_length(trim(p_goal_target_name)) > 160 then raise exception 'Nome da meta inválido'; end if;
      if p_goal_total is null or p_goal_total <= 0 or p_goal_current < 0 or p_goal_current > p_goal_total then raise exception 'Valores de progresso inválidos'; end if;
      if (p_goal_type = 'livro' and p_goal_unit <> 'paginas')
        or (p_goal_type = 'curso' and p_goal_unit not in ('aulas', 'porcentagem', 'horas'))
        or (p_goal_type = 'compra' and p_goal_unit <> 'reais')
        or (p_goal_type = 'treino' and p_goal_unit <> 'treinos')
        or (p_goal_type = 'protocolo' and p_goal_unit <> 'dias')
        or (p_goal_type = 'medidor_diario' and p_goal_unit not in ('litros', 'ml', 'unidades')) then
        raise exception 'Unidade de meta inválida';
      end if;
      if p_goal_type = 'treino' then
        if p_goal_period_month is null then raise exception 'Mês de referência do treino inválido'; end if;
        p_goal_period_month := date_trunc('month', p_goal_period_month)::date;
      else
        p_goal_period_month := null;
      end if;
    else
      p_goal_target_name := null; p_goal_unit := null; p_goal_total := null; p_goal_current := 0; p_goal_period_month := null;
      p_goal_trigger_pct := 80;
    end if;
  end if;

  if p_quest_id is null then
    insert into public.quests (
      user_id, nome, descricao, tipo, atributo, weekly_target,
      goal_type, goal_target_name, goal_unit, goal_total, goal_current, goal_period_month,
      linked_daily_quest_id, goal_trigger_pct, goal_last_reset_on
    )
    values (
      auth.uid(), trim(p_nome), nullif(trim(p_descricao), ''), p_tipo, p_atributo,
      case when p_tipo = 'diaria' then p_weekly_target else 7 end,
      p_goal_type, nullif(trim(p_goal_target_name), ''), p_goal_unit, p_goal_total, p_goal_current, p_goal_period_month,
      p_linked_daily_quest_id, p_goal_trigger_pct, v_today
    )
    returning * into v_quest;
  else
    select * into v_quest from public.quests where id = p_quest_id and user_id = auth.uid() for update;
    if not found then raise exception 'Quest não encontrada'; end if;
    update public.quests set
      nome = trim(p_nome),
      descricao = nullif(trim(p_descricao), ''),
      tipo = p_tipo,
      atributo = p_atributo,
      weekly_target = case when p_tipo = 'diaria' then p_weekly_target else 7 end,
      goal_type = p_goal_type,
      goal_target_name = nullif(trim(p_goal_target_name), ''),
      goal_unit = p_goal_unit,
      goal_total = p_goal_total,
      goal_current = p_goal_current,
      goal_period_month = p_goal_period_month,
      linked_daily_quest_id = p_linked_daily_quest_id,
      goal_trigger_pct = p_goal_trigger_pct,
      goal_last_reset_on = coalesce(goal_last_reset_on, v_today)
    where id = p_quest_id returning * into v_quest;
    if p_goal_type is not null and p_goal_type <> 'medidor_diario' then
      perform public.update_main_quest_progress(p_quest_id, p_goal_current);
      select * into v_quest from public.quests where id = p_quest_id;
    end if;
  end if;
  return v_quest;
end;
$$;

-- Atualiza update_main_quest_progress para suportar medidor_diario (reset automático, sem marcos de 400 GOLD, disparo por percentual).
create or replace function public.update_main_quest_progress(p_quest_id uuid, p_goal_current numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests;
  v_profile public.profiles;
  v_linked_daily public.quests;
  v_today date := coalesce(public.rpg_today(), current_date);
  v_milestone integer;
  v_reward integer;
  v_awarded integer := 0;
  v_prev_current numeric;
  v_new_current numeric;
  v_trigger_pct integer;
  v_should_sync boolean := false;
  v_daily_synced boolean := false;
  v_daily_already_completed boolean := false;
  v_daily_synced_name text := null;
  v_final_gold integer;
begin
  select * into v_quest from public.quests
  where id = p_quest_id and user_id = auth.uid() and tipo = 'principal' and status = 'ativa'
  for update;
  if not found or v_quest.goal_type is null or v_quest.goal_total is null or v_quest.goal_total <= 0 then
    raise exception 'Meta principal não encontrada';
  end if;

  v_prev_current := coalesce(v_quest.goal_current, 0);
  if v_quest.goal_type = 'medidor_diario' and coalesce(v_quest.goal_last_reset_on, v_today - 1) < v_today then
    v_prev_current := 0;
  end if;

  v_new_current := greatest(0, least(p_goal_current, v_quest.goal_total));
  select * into v_profile from public.profiles where user_id = auth.uid() for update;
  if not found then raise exception 'Perfil não encontrado'; end if;

  -- Marcos únicos de até 400 GOLD valem apenas para metas de longo prazo (não para medidores que zeram todo dia).
  if v_quest.goal_type <> 'medidor_diario' then
    for v_milestone, v_reward in select * from (values (25, 40), (50, 60), (75, 80), (100, 220)) as rewards(milestone, reward)
    loop
      if (v_new_current / v_quest.goal_total) * 100 >= v_milestone
        and not exists (select 1 from public.main_quest_gold_milestones where quest_id = v_quest.id and milestone = v_milestone) then
        v_profile.gold := coalesce(v_profile.gold, 0) + v_reward;
        v_awarded := v_awarded + v_reward;
        insert into public.main_quest_gold_milestones (user_id, quest_id, milestone, gold_awarded)
        values (auth.uid(), v_quest.id, v_milestone, v_reward);
        insert into public.gold_transactions (user_id, transaction_type, origin, description, amount, balance_after)
        values (auth.uid(), 'credit', 'marco_missao_principal', format('Marco de %s%%: %s', v_milestone, v_quest.nome), v_reward, v_profile.gold);
      end if;
    end loop;
  end if;

  update public.quests
  set goal_current = v_new_current,
      goal_last_reset_on = case when goal_type = 'medidor_diario' then v_today else goal_last_reset_on end
  where id = v_quest.id;

  if v_awarded > 0 then
    update public.profiles set gold = v_profile.gold, updated_at = now() where user_id = auth.uid();
  end if;

  v_final_gold := v_profile.gold;

  if v_quest.goal_type = 'medidor_diario' then
    v_trigger_pct := coalesce(v_quest.goal_trigger_pct, 80);
    v_should_sync := (v_new_current / v_quest.goal_total) * 100 >= v_trigger_pct;
  else
    v_should_sync := v_new_current > v_prev_current;
  end if;

  if v_should_sync and v_quest.linked_daily_quest_id is not null then
    perform public.refresh_daily_routines();
    select * into v_linked_daily from public.quests
    where id = v_quest.linked_daily_quest_id and user_id = auth.uid() and tipo = 'diaria';

    if found then
      v_daily_synced_name := v_linked_daily.nome;
      if v_linked_daily.status = 'ativa' then
        perform public.complete_quest(v_linked_daily.id);
        v_daily_synced := true;
        select gold into v_final_gold from public.profiles where user_id = auth.uid();
      elsif v_linked_daily.status = 'concluida' then
        v_daily_already_completed := true;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'gold_awarded', v_awarded,
    'gold', v_final_gold,
    'goal_current', v_new_current,
    'daily_synced', v_daily_synced,
    'daily_already_completed', v_daily_already_completed,
    'daily_synced_name', v_daily_synced_name
  );
end;
$$;

grant execute on function public.refresh_daily_routines() to authenticated;
grant execute on function public.save_quest(uuid, text, text, text, integer, text, text, text, numeric, numeric, date, text, uuid, integer) to authenticated;
grant execute on function public.update_main_quest_progress(uuid, numeric) to authenticated;

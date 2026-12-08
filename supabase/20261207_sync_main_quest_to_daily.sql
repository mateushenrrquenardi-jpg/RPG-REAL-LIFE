-- Sincronização automática de missão principal com rotina diária.
-- Ao registrar avanço de progresso em uma missão principal vinculada a uma diária,
-- a diária é concluída automaticamente hoje (caso ainda esteja ativa).
-- Execute após 20261118_routine_successful_weeks.sql.

alter table public.quests
  add column if not exists linked_daily_quest_id uuid references public.quests(id) on delete set null;

alter table public.quests drop constraint if exists quests_linked_daily_no_self_check;
alter table public.quests add constraint quests_linked_daily_no_self_check
  check (linked_daily_quest_id is null or linked_daily_quest_id <> id);

create index if not exists quests_linked_daily_idx
  on public.quests (linked_daily_quest_id)
  where linked_daily_quest_id is not null;

-- Atualiza save_quest para aceitar p_linked_daily_quest_id.
drop function if exists public.save_quest(uuid, text, text, text, integer, text, text, text, numeric, numeric, date, text);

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
  p_linked_daily_quest_id uuid default null
)
returns public.quests language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests;
begin
  if nullif(trim(p_nome), '') is null or char_length(trim(p_nome)) > 160 then raise exception 'Nome da quest inválido'; end if;
  if char_length(coalesce(p_descricao, '')) > 500 then raise exception 'Observação muito longa'; end if;
  if p_tipo not in ('side', 'principal', 'diaria') then raise exception 'Tipo de quest inválido'; end if;
  if p_atributo not in ('forca', 'magia', 'carisma', 'inteligencia') then raise exception 'Atributo inválido'; end if;
  if p_weekly_target not between 1 and 7 then raise exception 'Meta semanal inválida'; end if;

  if p_tipo <> 'principal' then
    p_goal_type := null; p_goal_target_name := null; p_goal_unit := null; p_goal_total := null; p_goal_current := 0; p_goal_period_month := null;
    p_linked_daily_quest_id := null;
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
      if p_goal_type not in ('livro', 'curso', 'compra', 'treino', 'protocolo') then raise exception 'Tipo de meta inválido'; end if;
      if nullif(trim(p_goal_target_name), '') is null or char_length(trim(p_goal_target_name)) > 160 then raise exception 'Nome da meta inválido'; end if;
      if p_goal_total is null or p_goal_total <= 0 or p_goal_current < 0 or p_goal_current > p_goal_total then raise exception 'Valores de progresso inválidos'; end if;
      if (p_goal_type = 'livro' and p_goal_unit <> 'paginas')
        or (p_goal_type = 'curso' and p_goal_unit not in ('aulas', 'porcentagem', 'horas'))
        or (p_goal_type = 'compra' and p_goal_unit <> 'reais')
        or (p_goal_type = 'treino' and p_goal_unit <> 'treinos')
        or (p_goal_type = 'protocolo' and p_goal_unit <> 'dias') then raise exception 'Unidade de meta inválida'; end if;
      if p_goal_type = 'treino' then
        if p_goal_period_month is null then raise exception 'Mês de referência do treino inválido'; end if;
        p_goal_period_month := date_trunc('month', p_goal_period_month)::date;
      else
        p_goal_period_month := null;
      end if;
    else
      p_goal_target_name := null; p_goal_unit := null; p_goal_total := null; p_goal_current := 0; p_goal_period_month := null;
    end if;
  end if;

  if p_quest_id is null then
    insert into public.quests (
      user_id, nome, descricao, tipo, atributo, weekly_target,
      goal_type, goal_target_name, goal_unit, goal_total, goal_current, goal_period_month,
      linked_daily_quest_id
    )
    values (
      auth.uid(), trim(p_nome), nullif(trim(p_descricao), ''), p_tipo, p_atributo,
      case when p_tipo = 'diaria' then p_weekly_target else 7 end,
      p_goal_type, nullif(trim(p_goal_target_name), ''), p_goal_unit, p_goal_total, p_goal_current, p_goal_period_month,
      p_linked_daily_quest_id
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
      linked_daily_quest_id = p_linked_daily_quest_id
    where id = p_quest_id returning * into v_quest;
    if p_goal_type is not null then
      perform public.update_main_quest_progress(p_quest_id, p_goal_current);
      select * into v_quest from public.quests where id = p_quest_id;
    end if;
  end if;
  return v_quest;
end;
$$;

-- Atualiza update_main_quest_progress para concluir a diária vinculada ao avançar progresso.
create or replace function public.update_main_quest_progress(p_quest_id uuid, p_goal_current numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests;
  v_profile public.profiles;
  v_linked_daily public.quests;
  v_milestone integer;
  v_reward integer;
  v_awarded integer := 0;
  v_prev_current numeric;
  v_new_current numeric;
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
  v_new_current := greatest(0, least(p_goal_current, v_quest.goal_total));
  select * into v_profile from public.profiles where user_id = auth.uid() for update;
  if not found then raise exception 'Perfil não encontrado'; end if;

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

  update public.quests set goal_current = v_new_current where id = v_quest.id;
  if v_awarded > 0 then
    update public.profiles set gold = v_profile.gold, updated_at = now() where user_id = auth.uid();
  end if;

  v_final_gold := v_profile.gold;

  -- Sincronização automática: se houve avanço real de progresso e existe diária vinculada, conclui a diária hoje.
  if v_new_current > v_prev_current and v_quest.linked_daily_quest_id is not null then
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

grant execute on function public.save_quest(uuid, text, text, text, integer, text, text, text, numeric, numeric, date, text, uuid) to authenticated;
grant execute on function public.update_main_quest_progress(uuid, numeric) to authenticated;

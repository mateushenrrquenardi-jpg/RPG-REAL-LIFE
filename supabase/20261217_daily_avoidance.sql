-- Após as migrações de rotina, prática e metas. O cursor é o primeiro dia
-- em aberto. NULL mantém a conclusão manual, inclusive para diárias antigas.
begin;
create schema if not exists rpg_internal;
revoke all on schema rpg_internal from public, anon, authenticated;

alter table public.quests add column avoid_next_on date,
  add constraint avoid_daily_only check (avoid_next_on is null or tipo = 'diaria');

create table public.daily_failures (
  quest_id uuid not null references public.quests(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  failed_on date not null,
  primary key (quest_id, failed_on)
);
alter table public.daily_failures enable row level security;
revoke all on public.daily_failures from public, anon, authenticated;
grant select on public.daily_failures to authenticated;
create policy own_failures on public.daily_failures for select to authenticated
  using (user_id = (select auth.uid()));

-- As mesmas recompensas de complete_quest, com data efetiva explícita.
create or replace function rpg_internal.award_quest(p_quest_id uuid, p_day date, p_auto boolean)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests; v_profile public.profiles; v_exp integer; v_pontos integer; v_gold integer := 0;
  v_routine_days integer := 0; v_stage_days integer := 0; v_level_gold integer := 0;
  v_time timestamptz := case when p_auto then
    (p_day + time '23:59:59') at time zone 'America/Manaus' else now() end;
begin
  select * into v_quest from public.quests where id = p_quest_id and user_id = auth.uid() and (p_auto or status = 'ativa') for update;
  if not found then raise exception 'Quest nao encontrada ou ja concluida'; end if;
  if p_auto then
    if v_quest.tipo <> 'diaria' or v_quest.avoid_next_on is distinct from p_day or p_day >= public.rpg_today() then
      raise exception 'Fechamento inválido';
    end if;
  elsif v_quest.avoid_next_on is not null then
    raise exception 'Esta diária é fechada automaticamente à meia-noite.';
  end if;
  if v_quest.tipo = 'diaria' then
    insert into public.daily_completions (quest_id, user_id, completed_on, created_at)
    values (v_quest.id, auth.uid(), p_day, v_time);
    v_gold := 7;
    select count(*) into v_routine_days from public.daily_completions where quest_id = v_quest.id and completed_on >= v_quest.routine_started_on and completed_on <= p_day;
    v_stage_days := public.routine_stage_days(v_quest.routine_level);
    if not coalesce(v_quest.routine_fixed, false) and v_routine_days >= v_stage_days then
      if v_quest.routine_level = 1 then v_gold := v_gold + 50; update public.quests set routine_level = 2, routine_started_on = p_day + 1 where id = v_quest.id;
      elsif v_quest.routine_level = 2 then v_gold := v_gold + 75; update public.quests set routine_level = 3, routine_started_on = p_day + 1 where id = v_quest.id;
      elsif v_quest.routine_level = 3 then v_gold := v_gold + 120; update public.quests set routine_level = 4, routine_started_on = p_day + 1 where id = v_quest.id;
      elsif v_quest.routine_level = 4 then v_gold := v_gold + 180; update public.quests set routine_level = 5, routine_started_on = p_day + 1 where id = v_quest.id;
      elsif v_quest.routine_level >= 5 then v_gold := v_gold + 800; update public.quests set routine_fixed = true where id = v_quest.id;
      end if;
    end if;
  elsif v_quest.tipo = 'side' then v_gold := 3;
  end if;
  v_exp := case when v_quest.tipo = 'principal' then 30 else 10 end;
  v_pontos := case when v_quest.tipo = 'principal' then 3 else 1 end;
  if not p_auto then
    update public.quests set status = 'concluida', completed_at = now() where id = v_quest.id;
  end if;
  select * into v_profile from public.profiles where user_id = auth.uid() for update;
  v_profile.exp_atual := v_profile.exp_atual + v_exp;
  v_profile.gold := coalesce(v_profile.gold, 0) + v_gold;
  case v_quest.atributo when 'forca' then v_profile.forca := v_profile.forca + v_pontos; when 'magia' then v_profile.magia := v_profile.magia + v_pontos; when 'carisma' then v_profile.carisma := v_profile.carisma + v_pontos; when 'inteligencia' then v_profile.inteligencia := v_profile.inteligencia + v_pontos; end case;
  while v_profile.exp_atual >= v_profile.exp_necessaria loop
    v_profile.exp_atual := v_profile.exp_atual - v_profile.exp_necessaria;
    v_level_gold := round(v_profile.exp_necessaria / 2.0)::integer;
    v_gold := v_gold + v_level_gold;
    v_profile.gold := v_profile.gold + v_level_gold;
    v_profile.nivel := v_profile.nivel + 1;
    v_profile.exp_necessaria := round(v_profile.exp_necessaria * 1.2);
  end loop;
  update public.profiles set nivel = v_profile.nivel, exp_atual = v_profile.exp_atual, exp_necessaria = v_profile.exp_necessaria,
    forca = v_profile.forca, magia = v_profile.magia, carisma = v_profile.carisma, inteligencia = v_profile.inteligencia,
    gold = v_profile.gold, updated_at = now() where user_id = auth.uid();
  if v_gold > 0 then insert into public.gold_transactions (user_id, transaction_type, origin, description, amount, balance_after, created_at)
    values (auth.uid(), 'credit', 'quest_concluida', 'GOLD recebido ao concluir: ' || v_quest.nome, v_gold, v_profile.gold, v_time); end if;
  insert into public.history (user_id, acao, exp_ganho, atributo, pontos, nivel_atual, created_at)
  values (auth.uid(), v_quest.nome, v_exp, v_quest.atributo, v_pontos, v_profile.nivel, v_time);
  return v_profile;
end;
$$;

-- Em uma recuperação, avance somente as rotinas de evitação, dia por dia.
create or replace function rpg_internal.refresh_for_day(v_today date, p_avoid_only boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  q public.quests;
  week_start date := v_today - extract(dow from v_today)::integer;
  completed_last_week integer;
  stage_days integer;
begin
  -- Zera medidores diários cujo último reset foi em um dia anterior.
  update public.quests
  set goal_current = 0,
      goal_last_reset_on = v_today
  where user_id = auth.uid()
    and not p_avoid_only and goal_type = 'medidor_diario'
    and status = 'ativa'
    and coalesce(goal_last_reset_on, v_today - 1) < v_today;

  for q in select * from public.quests where user_id = auth.uid() and tipo = 'diaria'
    and (not p_avoid_only or avoid_next_on = v_today) order by id loop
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

-- A proteção em 100 considera as práticas do próprio dia antes do desconto.
create or replace function rpg_internal.decay_until(today_local date)
returns void language plpgsql security definer set search_path = public as $$
declare
  pending date;
  days_closed integer;
  practiced text[];
begin
  perform public.ensure_practice_attributes();
  select last_decay_on into pending from public.practice_attributes
  where user_id = auth.uid() for update;
  days_closed := today_local - pending;
  if days_closed <= 0 then return; end if;

  select array(select distinct practice_attribute from public.practice_attribute_completions
    where user_id = auth.uid() and completed_on = pending) into practiced;

  update public.practice_attributes set
    forca = greatest(0, forca - days_closed + case when forca = 100 and 'forca' = any(practiced) then 1 else 0 end),
    magia = greatest(0, magia - days_closed + case when magia = 100 and 'magia' = any(practiced) then 1 else 0 end),
    inteligencia = greatest(0, inteligencia - days_closed + case when inteligencia = 100 and 'inteligencia' = any(practiced) then 1 else 0 end),
    carisma = greatest(0, carisma - days_closed + case when carisma = 100 and 'carisma' = any(practiced) then 1 else 0 end),
    last_decay_on = today_local, updated_at = now()
  where user_id = auth.uid();
end;
$$;

-- As conclusões de dias passados já são processadas em ordem pelo fechamento.
create or replace function public.record_practice_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests;
  v_today date := public.rpg_today();
begin
  if tg_table_name = 'daily_completions' then
    v_today := new.completed_on;
    select * into v_quest from public.quests where id = new.quest_id and user_id = auth.uid();
  else
    v_quest := new;
  end if;
  if v_quest.user_id is distinct from auth.uid() then return new; end if;

  if v_quest.practice_attribute is not null then
    if v_today = public.rpg_today() then perform public.apply_practice_attribute_decay(); end if;
    insert into public.practice_attribute_completions (user_id, quest_id, practice_attribute, completed_on)
    values (auth.uid(), v_quest.id, v_quest.practice_attribute, v_today)
    on conflict (quest_id, completed_on) do nothing;
    if not found then return new; end if;
    update public.practice_attributes set
      forca = case when v_quest.practice_attribute = 'forca' then least(100, forca + 5) else forca end,
      magia = case when v_quest.practice_attribute = 'magia' then least(100, magia + 5) else magia end,
      inteligencia = case when v_quest.practice_attribute = 'inteligencia' then least(100, inteligencia + 5) else inteligencia end,
      carisma = case when v_quest.practice_attribute = 'carisma' then least(100, carisma + 5) else carisma end,
      updated_at = now()
    where user_id = auth.uid();
  end if;
  return new;
end;
$$;

-- Cron, abertura do app e ações manuais compartilham o mesmo bloqueio por conta.
create function rpg_internal.close_days()
returns void language plpgsql security definer set search_path = public as $$
declare
  uid_ uuid := auth.uid();
  today_ date := public.rpg_today();
  d date;
  qid uuid;
begin
  if uid_ is null then raise exception 'Faça login para acessar as diárias.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid_::text, 713));
  select min(avoid_next_on) into d from public.quests where user_id = uid_;
  while d < today_ loop
    perform rpg_internal.decay_until(d);
    for qid in select id from public.quests
      where user_id = uid_ and avoid_next_on = d order by id for update
    loop
      if not exists (select from public.daily_failures where quest_id = qid and failed_on = d)
         and not exists (select from public.daily_completions where quest_id = qid and completed_on = d) then
        perform rpg_internal.award_quest(qid, d, true);
      end if;
      update public.quests set avoid_next_on = d + 1 where id = qid;
    end loop;
    d := d + 1;
    perform rpg_internal.refresh_for_day(d, true);
    perform rpg_internal.decay_until(d);
  end loop;
end;
$$;

create or replace function public.refresh_daily_routines()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform rpg_internal.close_days();
  perform rpg_internal.refresh_for_day(public.rpg_today(), false);
end;
$$;

create or replace function public.apply_practice_attribute_decay()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform rpg_internal.close_days();
  perform rpg_internal.decay_until(public.rpg_today());
end;
$$;

create or replace function public.complete_quest(p_quest_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
begin
  perform public.refresh_daily_routines();
  return rpg_internal.award_quest(p_quest_id, public.rpg_today(), false);
end;
$$;

-- Uma rotina de evitação nunca pode ser dada como concluída por outra meta.
create function rpg_internal.guard_avoidance()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.linked_daily_quest_id is not null and exists (
    select from public.quests where id = new.linked_daily_quest_id and avoid_next_on is not null
  ) then raise exception 'Vincule uma diária do modo Realizar.'; end if;
  if new.tipo <> 'diaria' then new.avoid_next_on := null; end if;
  if new.avoid_next_on is not null and exists (
    select from public.quests where linked_daily_quest_id = new.id
  ) then raise exception 'Desvincule a missão principal antes de escolher Evitar.'; end if;
  if tg_op = 'UPDATE' and old.avoid_next_on is not null and new.avoid_next_on is null then
    if old.avoid_next_on < public.rpg_today() then raise exception 'Atualize as diárias antes de editar.'; end if;
    if exists (select from public.daily_failures where quest_id = new.id and failed_on = public.rpg_today())
      then raise exception 'Desfaça a falha de hoje antes de mudar o modo.'; end if;
  end if;
  return new;
end;
$$;
create trigger guard_avoidance before insert or update of tipo, linked_daily_quest_id, avoid_next_on
on public.quests for each row execute function rpg_internal.guard_avoidance();

-- Salva os dados da diária, o atributo e o modo na mesma transação.
create function public.save_daily_quest(p_quest_id uuid, p_nome text, p_atributo text,
  p_weekly_target integer, p_descricao text, p_practice_attribute text, p_avoid boolean)
returns public.quests language plpgsql security definer set search_path = public as $$
declare q public.quests;
begin
  perform public.refresh_daily_routines();
  q := public.save_quest(p_quest_id, p_nome, 'diaria', p_atributo, p_weekly_target,
    p_descricao => p_descricao, p_goal_trigger_pct => 80);
  perform public.set_quest_practice_attribute(q.id, p_practice_attribute);
  update public.quests set avoid_next_on = case when p_avoid then
    coalesce(avoid_next_on, public.rpg_today() + case when exists (
      select from public.daily_completions where quest_id = q.id and completed_on = public.rpg_today()
    ) then 1 else 0 end) else null end
  where id = q.id and user_id = auth.uid() returning * into strict q;
  return q;
end;
$$;

-- O cliente envia a data exibida para que uma aba antiga não mude o dia errado.
create function public.set_daily_failure(p_quest_id uuid, p_day date, p_failed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_day is distinct from public.rpg_today() or p_failed is null then
    raise exception 'O dia mudou. Atualize as diárias.';
  end if;
  perform rpg_internal.close_days();
  perform 1 from public.quests where id = p_quest_id and user_id = auth.uid()
    and tipo = 'diaria' and avoid_next_on = p_day for update;
  if not found or exists (select from public.daily_completions where quest_id = p_quest_id and completed_on = p_day)
    then raise exception 'Esta diária não está aberta no modo Evitar.'; end if;
  if p_failed then
    insert into public.daily_failures (quest_id, user_id, failed_on)
      values (p_quest_id, auth.uid(), p_day) on conflict do nothing;
  else
    delete from public.daily_failures where quest_id = p_quest_id and user_id = auth.uid() and failed_on = p_day;
  end if;
end;
$$;

create function public.get_avoidance_state()
returns table(quest_id uuid, day_key date, failed boolean, streak integer)
language sql stable security definer set search_path = public as $$
  select q.id, public.rpg_today(), exists (
    select from public.daily_failures f where f.quest_id = q.id and f.failed_on = public.rpg_today()
  ), (select count(*)::integer from (
    select dc.completed_on, row_number() over(order by dc.completed_on desc)::integer as n
    from public.daily_completions dc where dc.quest_id = q.id and dc.completed_on < public.rpg_today()
  ) days where days.completed_on = public.rpg_today() - days.n)
  from public.quests q where q.user_id = auth.uid() and q.avoid_next_on is not null;
$$;

revoke all on function public.save_daily_quest(uuid,text,text,integer,text,text,boolean),
  public.set_daily_failure(uuid,date,boolean), public.get_avoidance_state() from public, anon;
grant execute on function public.save_daily_quest(uuid,text,text,integer,text,text,boolean),
  public.set_daily_failure(uuid,date,boolean), public.get_avoidance_state() to authenticated;

-- Execução exclusiva do agendador. A conta vem das pendências, nunca do cliente.
create function rpg_internal.close_all_days()
returns void language plpgsql set search_path = pg_catalog as $$
declare owner_id uuid;
begin
  for owner_id in select distinct user_id from public.quests
      where avoid_next_on < public.rpg_today() order by user_id
  loop
    perform set_config('request.jwt.claim.sub', owner_id::text, true);
    perform rpg_internal.close_days();
  end loop;
end;
$$;
revoke all on all functions in schema rpg_internal from public, anon, authenticated;
create extension if not exists pg_cron;
-- 04:00 UTC corresponde à meia-noite em Manaus.
select cron.schedule('rpg-evitar-manaus', '0 4 * * *', 'select rpg_internal.close_all_days()');
commit;

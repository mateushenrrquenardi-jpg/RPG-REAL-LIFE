-- Barras de ritmo de prática. Elas são independentes dos atributos de XP do perfil.
-- Execute após 20261207_daily_meter_goal.sql.

alter table public.quests
  add column if not exists practice_attribute text;

alter table public.quests drop constraint if exists quests_practice_attribute_check;
alter table public.quests add constraint quests_practice_attribute_check
  check (practice_attribute is null or practice_attribute in ('forca', 'magia', 'inteligencia', 'carisma'));

create table if not exists public.practice_attributes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  forca integer not null default 0 check (forca between 0 and 100),
  magia integer not null default 0 check (magia between 0 and 100),
  inteligencia integer not null default 0 check (inteligencia between 0 and 100),
  carisma integer not null default 0 check (carisma between 0 and 100),
  last_decay_on date not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.practice_attribute_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quest_id uuid not null, -- manter a prática mesmo após excluir a missão
  practice_attribute text not null check (practice_attribute in ('forca', 'magia', 'inteligencia', 'carisma')),
  completed_on date not null,
  created_at timestamptz not null default now(),
  unique (quest_id, completed_on)
);

create index if not exists practice_attribute_completions_user_day_idx
  on public.practice_attribute_completions (user_id, practice_attribute, completed_on);

alter table public.practice_attributes enable row level security;
alter table public.practice_attribute_completions enable row level security;

-- A implantação não transforma nem desconta pontos históricos: todas as barras começam em zero hoje.
insert into public.practice_attributes (user_id, last_decay_on)
select user_id, coalesce(public.rpg_today(), current_date) from public.profiles
on conflict (user_id) do nothing;

create or replace function public.ensure_practice_attributes()
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.practice_attributes (user_id, last_decay_on)
  values (auth.uid(), coalesce(public.rpg_today(), current_date))
  on conflict (user_id) do nothing;
end;
$$;

-- Processa somente dias já encerrados. A data é guardada no servidor, portanto recargas
-- e reaberturas não repetem descontos.
create or replace function public.apply_practice_attribute_decay()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_state public.practice_attributes;
  v_today date := coalesce(public.rpg_today(), current_date);
  v_end date := coalesce(public.rpg_today(), current_date) - 1;
  v_forca integer;
  v_magia integer;
  v_inteligencia integer;
  v_carisma integer;
begin
  perform public.ensure_practice_attributes();
  select * into v_state from public.practice_attributes where user_id = auth.uid() for update;
  if v_state.last_decay_on > v_end then return; end if;

  select count(*) into v_forca from generate_series(v_state.last_decay_on, v_end, interval '1 day') d
    where not exists (select 1 from public.practice_attribute_completions c where c.user_id = auth.uid() and c.practice_attribute = 'forca' and c.completed_on = d::date);
  select count(*) into v_magia from generate_series(v_state.last_decay_on, v_end, interval '1 day') d
    where not exists (select 1 from public.practice_attribute_completions c where c.user_id = auth.uid() and c.practice_attribute = 'magia' and c.completed_on = d::date);
  select count(*) into v_inteligencia from generate_series(v_state.last_decay_on, v_end, interval '1 day') d
    where not exists (select 1 from public.practice_attribute_completions c where c.user_id = auth.uid() and c.practice_attribute = 'inteligencia' and c.completed_on = d::date);
  select count(*) into v_carisma from generate_series(v_state.last_decay_on, v_end, interval '1 day') d
    where not exists (select 1 from public.practice_attribute_completions c where c.user_id = auth.uid() and c.practice_attribute = 'carisma' and c.completed_on = d::date);

  update public.practice_attributes set
    forca = greatest(0, forca - v_forca), magia = greatest(0, magia - v_magia),
    inteligencia = greatest(0, inteligencia - v_inteligencia), carisma = greatest(0, carisma - v_carisma),
    last_decay_on = v_end + 1, updated_at = now()
  where user_id = auth.uid();
end;
$$;

create or replace function public.get_practice_attributes()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_state public.practice_attributes;
begin
  perform public.apply_practice_attribute_decay();
  select * into v_state from public.practice_attributes where user_id = auth.uid();
  return jsonb_build_object('forca', v_state.forca, 'magia', v_state.magia, 'inteligencia', v_state.inteligencia, 'carisma', v_state.carisma);
end;
$$;

create or replace function public.set_quest_practice_attribute(p_quest_id uuid, p_practice_attribute text)
returns public.quests language plpgsql security definer set search_path = public as $$
declare v_quest public.quests;
begin
  if p_practice_attribute is not null and p_practice_attribute not in ('forca', 'magia', 'inteligencia', 'carisma') then
    raise exception 'Atributo de prática inválido';
  end if;
  update public.quests set practice_attribute = p_practice_attribute
  where id = p_quest_id and user_id = auth.uid() returning * into v_quest;
  if not found then raise exception 'Quest não encontrada'; end if;
  return v_quest;
end;
$$;

-- O ganho é aplicado dentro da mesma transação da conclusão, uma única vez para a conclusão válida.
create or replace function public.record_practice_completion()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_quest public.quests;
  v_today date := public.rpg_today();
begin
  if tg_table_name = 'daily_completions' then
    select * into v_quest from public.quests where id = new.quest_id and user_id = auth.uid();
  else
    v_quest := new;
  end if;
  if v_quest.user_id is distinct from auth.uid() then return new; end if;

  if v_quest.practice_attribute is not null then
    perform public.apply_practice_attribute_decay();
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

-- O refresh também atualiza status de diárias. Só a inserção confirma uma prática.
create trigger practice_daily after insert on public.daily_completions
for each row execute function public.record_practice_completion();

create trigger practice_once after update of status on public.quests
for each row when (new.tipo <> 'diaria' and old.status = 'ativa' and new.status = 'concluida')
execute function public.record_practice_completion();

revoke insert, update, delete on public.practice_attributes, public.practice_attribute_completions from authenticated, anon;
grant execute on function public.get_practice_attributes() to authenticated;
grant execute on function public.set_quest_practice_attribute(uuid, text) to authenticated;

-- Após 20261217_daily_avoidance.sql. Preserva saldos e registros de conclusão.
begin;

alter table public.practice_attributes
  add column if not exists masculinidade integer not null default 0 check (masculinidade between 0 and 100),
  add column if not exists gain_forca integer not null default 5 check (gain_forca between 1 and 100),
  add column if not exists gain_magia integer not null default 4 check (gain_magia between 1 and 100),
  add column if not exists gain_inteligencia integer not null default 4 check (gain_inteligencia between 1 and 100),
  add column if not exists gain_carisma integer not null default 5 check (gain_carisma between 1 and 100),
  add column if not exists gain_masculinidade integer not null default 5 check (gain_masculinidade between 1 and 100);

alter table public.quests drop constraint quests_practice_attribute_check,
  add constraint quests_practice_attribute_check check (practice_attribute in ('forca', 'magia', 'inteligencia', 'carisma', 'masculinidade'));
alter table public.practice_attribute_completions drop constraint practice_attribute_completions_practice_attribute_check,
  add constraint practice_attribute_completions_practice_attribute_check check (practice_attribute in ('forca', 'magia', 'inteligencia', 'carisma', 'masculinidade'));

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
    masculinidade = greatest(0, masculinidade - days_closed + case when masculinidade = 100 and 'masculinidade' = any(practiced) then 1 else 0 end),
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
      forca = case when v_quest.practice_attribute = 'forca' then least(100, forca + gain_forca) else forca end,
      magia = case when v_quest.practice_attribute = 'magia' then least(100, magia + gain_magia) else magia end,
      inteligencia = case when v_quest.practice_attribute = 'inteligencia' then least(100, inteligencia + gain_inteligencia) else inteligencia end,
      carisma = case when v_quest.practice_attribute = 'carisma' then least(100, carisma + gain_carisma) else carisma end,
      masculinidade = case when v_quest.practice_attribute = 'masculinidade' then least(100, masculinidade + gain_masculinidade) else masculinidade end,
      updated_at = now()
    where user_id = auth.uid();
  end if;
  return new;
end;
$$;

create or replace function public.get_practice_attributes()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_state public.practice_attributes;
begin
  perform public.apply_practice_attribute_decay();
  select * into v_state from public.practice_attributes where user_id = auth.uid();
  return jsonb_build_object(
    'forca', v_state.forca,
    'magia', v_state.magia,
    'inteligencia', v_state.inteligencia,
    'carisma', v_state.carisma,
    'masculinidade', v_state.masculinidade,
    'gains', jsonb_build_object(
      'forca', v_state.gain_forca,
      'magia', v_state.gain_magia,
      'inteligencia', v_state.gain_inteligencia,
      'carisma', v_state.gain_carisma,
      'masculinidade', v_state.gain_masculinidade
    )
  );
end;
$$;

create or replace function public.set_quest_practice_attribute(p_quest_id uuid, p_practice_attribute text)
returns public.quests language plpgsql security definer set search_path = public as $$
declare v_quest public.quests;
begin
  if p_practice_attribute is not null and p_practice_attribute not in ('forca', 'magia', 'inteligencia', 'carisma', 'masculinidade') then
    raise exception 'Atributo de prática inválido';
  end if;
  update public.quests set practice_attribute = p_practice_attribute
  where id = p_quest_id and user_id = auth.uid() returning * into v_quest;
  if not found then raise exception 'Quest não encontrada'; end if;
  return v_quest;
end;
$$;

-- O estado lido ao abrir o formulário impede sobrescrever uma conclusão em outro dispositivo.
create or replace function public.save_practice_settings(p_before jsonb, p_values jsonb, p_gains jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
  current_state jsonb;
begin
  current_state := public.get_practice_attributes();
  if current_state is distinct from p_before then
    raise exception 'Os atributos mudaram. Feche e abra o editor para conferir os valores.';
  end if;
  foreach k in array array['forca', 'magia', 'inteligencia', 'carisma', 'masculinidade'] loop
    if not coalesce(jsonb_typeof(p_values->k) = 'number' and (p_values->>k) ~ '^(100|[1-9]?[0-9])$'
                and jsonb_typeof(p_gains->k) = 'number' and (p_gains->>k) ~ '^(100|[1-9][0-9]?)$', false) then
      raise exception 'Use pontos inteiros de 0 a 100 e ganhos de 1 a 100.';
    end if;
  end loop;

  update public.practice_attributes set
    forca = (p_values->>'forca')::integer,
    gain_forca = (p_gains->>'forca')::integer,
    magia = (p_values->>'magia')::integer,
    gain_magia = (p_gains->>'magia')::integer,
    inteligencia = (p_values->>'inteligencia')::integer,
    gain_inteligencia = (p_gains->>'inteligencia')::integer,
    carisma = (p_values->>'carisma')::integer,
    gain_carisma = (p_gains->>'carisma')::integer,
    masculinidade = (p_values->>'masculinidade')::integer,
    gain_masculinidade = (p_gains->>'masculinidade')::integer,
    updated_at = now()
  where user_id = auth.uid();
  return public.get_practice_attributes();
end;
$$;
revoke all on function public.save_practice_settings(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_practice_settings(jsonb, jsonb, jsonb) to authenticated;

commit;

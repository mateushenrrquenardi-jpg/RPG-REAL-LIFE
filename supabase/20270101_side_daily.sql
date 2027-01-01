begin;
create function rpg_internal.side_daily_ok(d uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select from public.quests q where q.id=d and q.user_id=auth.uid()
    and q.tipo='diaria' and q.avoid_next_on is null and not q.life_design_daily
    and not exists(select from public.quests m where m.user_id=q.user_id and m.tipo='principal'
      and m.status='ativa' and m.goal_type is not null and m.linked_daily_quest_id=d))
$$;
revoke all on function rpg_internal.side_daily_ok(uuid) from public, anon, authenticated;

do $migration$
declare
  src text := pg_get_functiondef('public.save_quest(uuid,text,text,text,integer,text,text,text,numeric,numeric,date,text,uuid,integer)'::regprocedure);
  old_line text := 'p_linked_daily_quest_id := null;';
begin
  if position(old_line in src)=0 or array_length(string_to_array(src,old_line),1)<>2
    or (select trim(prosrc) from pg_proc where oid='public.complete_quest(uuid)'::regprocedure)
      not like '%return rpg_internal.award_quest(p_quest_id, public.rpg_today(), false);%'
    then raise exception 'Confira save_quest e complete_quest'; end if;
  execute replace(src,old_line,$patch$
    if p_tipo='side' and p_linked_daily_quest_id is not null then
      if p_linked_daily_quest_id=p_quest_id or not rpg_internal.side_daily_ok(p_linked_daily_quest_id)
        then raise exception 'Escolha uma diária manual disponível.'; end if;
    else p_linked_daily_quest_id := null; end if;
  $patch$);
end;
$migration$;

create or replace function public.complete_quest(p_quest_id uuid)
returns public.profiles language plpgsql security definer set search_path='' as $$
declare
  d uuid;
  hero public.profiles;
  today date := public.rpg_today();
begin
  perform public.refresh_daily_routines();
  hero := rpg_internal.award_quest(p_quest_id,today,false);
  select linked_daily_quest_id into d from public.quests
    where id=p_quest_id and user_id=auth.uid() and tipo='side';
  if d is not null then
    perform 1 from public.quests where id=d and user_id=auth.uid() and status='ativa' for update;
    if found and rpg_internal.side_daily_ok(d) and not exists(
      select from public.daily_completions where user_id=auth.uid() and quest_id=d and completed_on=today
    ) then
      hero := rpg_internal.award_quest(d,today,false);
    end if;
    -- A Side concluída não deve bloquear uma futura mudança da diária para Evitar.
    update public.quests set linked_daily_quest_id=null where id=p_quest_id and user_id=auth.uid();
  end if;
  return hero;
end;
$$;
commit;

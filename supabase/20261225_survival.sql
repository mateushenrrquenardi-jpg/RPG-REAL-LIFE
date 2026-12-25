-- RPG 3.1. Executar uma vez, após 20261225_weekly_boss.sql.
begin;

alter table rpg_internal.boss_weeks
  drop constraint boss_weeks_hp_check,
  add column max_hp integer not null default 100 check (max_hp >= 100),
  add column hero_hp integer,
  add column hero_max integer,
  add constraint boss_weeks_hp_check check (hp between 0 and max_hp),
  add constraint hero_bounds check ((hero_hp is null and hero_max is null) or
    (hero_max is not null and hero_max>0 and hero_hp is not null and hero_hp between 0 and hero_max));

-- As datas impedem que o fechamento atrasado de uma diária ataque antes do desbloqueio.
create table rpg_internal.boss_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  arena_on date not null,
  survival_on date,
  defense_next date
);
create table rpg_internal.boss_attacks (
  user_id uuid not null,
  week_start date not null,
  attack_day date not null,
  required int not null,
  completed int not null,
  failures int not null,
  damage int not null,
  finisher int not null,
  remaining int not null,
  primary key (user_id, attack_day),
  foreign key (user_id, week_start) references rpg_internal.boss_weeks on delete cascade
);
alter table rpg_internal.boss_access enable row level security;
alter table rpg_internal.boss_attacks enable row level security;
revoke all on rpg_internal.boss_access, rpg_internal.boss_attacks from public, anon, authenticated;

insert into rpg_internal.boss_access(user_id,arena_on,survival_on,defense_next)
select user_id,public.rpg_today(),case when nivel>=16 then public.rpg_today() end,
  case when nivel>=16 then public.rpg_today() end from public.profiles where nivel>=15;

create function rpg_internal.track_boss_level()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  today_ date := public.rpg_today();
  start_ date := case when new.nivel>=16 then today_ end;
begin
  if new.nivel<15 then
    delete from rpg_internal.boss_access where user_id=new.user_id;
  else
    insert into rpg_internal.boss_access as a(user_id,arena_on,survival_on,defense_next)
      values(new.user_id,today_,start_,start_)
    on conflict (user_id) do update set
      survival_on=case when new.nivel>=16 then coalesce(a.survival_on,start_) end,
      defense_next=case when new.nivel>=16 then coalesce(a.defense_next,start_) end;
  end if;
  return new;
end;
$$;
create trigger boss_level after update of nivel on public.profiles
  for each row when (old.nivel is distinct from new.nivel)
  execute function rpg_internal.track_boss_level();
create trigger boss_new_profile after insert on public.profiles
  for each row when (new.nivel>=15) execute function rpg_internal.track_boss_level();

-- Dano potencial, inclusive após vencer um Boss. A janela de 28 dias exclui o dia de abertura.
create function rpg_internal.boss_difficulty(lvl int, weakness_ text, starts date)
returns int language sql stable set search_path='' as $$
  with actions as (
    select quest_id,completed_on,practice_attribute from public.practice_attribute_completions
      where user_id=auth.uid() and completed_on>=starts-28 and completed_on<starts
    union all
    select dc.quest_id, dc.completed_on, null::text from public.daily_completions dc
      join public.quests q on q.id=dc.quest_id and q.user_id=dc.user_id
      where dc.user_id=auth.uid() and dc.completed_on>=starts-28 and dc.completed_on<starts
        and q.avoid_next_on is not null and lower(q.nome) ~ 'zero[^[:alnum:]]*feed'
        and not exists(select from public.practice_attribute_completions pc
          where pc.quest_id=dc.quest_id and pc.completed_on=dc.completed_on)
  ), history_ as (
    select coalesce(sum(case
      when weakness_='inteligencia' and q.avoid_next_on is not null and lower(q.nome) ~ 'zero[^[:alnum:]]*feed' then 15
      when a.practice_attribute=weakness_ then 10 when a.practice_attribute is not null then 3 else 0 end),0) as total
    from actions a left join public.quests q on q.id=a.quest_id and q.user_id=auth.uid()
  )
  select greatest(100,ceil(greatest(100+20*lvl,1.4*total/4)*(7-extract(dow from starts))/7)::int)
  from history_;
$$;

create or replace function rpg_internal.boss_for_day(d date)
returns rpg_internal.boss_weeks language plpgsql set search_path = '' as $$
declare
  u uuid := auth.uid();
  w date := d - extract(dow from d)::int;
  previous_ rpg_internal.boss_weeks;
  fight rpg_internal.boss_weeks;
  target text;
  gate rpg_internal.boss_access;
  lvl int;
  capacity int;
  next_max int;
begin
  if u is null then raise exception 'Entre no RPG para acessar a batalha.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,713));
  select nivel into lvl from public.profiles where user_id=u;
  select * into gate from rpg_internal.boss_access where user_id=u;
  if not found or coalesce(lvl,0)<15 or d<gate.arena_on then return null; end if;
  select * into fight from rpg_internal.boss_weeks where user_id=u and week_start=w for update;
  if not found then
    select * into previous_ from rpg_internal.boss_weeks where user_id=u order by week_start desc limit 1;
    if not found then
      target := 'inteligencia';
    else
      if previous_.week_start > w then return null; end if;
      -- Preferir o menor saldo entre atributos com missões e variar o inimigo.
      select k into target from unnest(array['forca','magia','carisma','masculinidade','inteligencia']) with ordinality s(k,i)
      left join public.practice_attributes a on a.user_id=u
      where k <> previous_.weakness
      order by exists(select from public.quests q where q.user_id=u and q.practice_attribute=k
        and (q.tipo='diaria' or q.status='ativa')) desc,
        coalesce((to_jsonb(a)->>k)::int,0), i limit 1;
    end if;
    insert into rpg_internal.boss_weeks(user_id,week_start,starts_on,weakness)
      values(u,w,greatest(w,gate.arena_on),target) returning * into fight;
  end if;
  if lvl>=16 and gate.survival_on<=d then
    capacity := 100+5*lvl;
    if fight.hero_max is null then
      -- Não aumentar a meta de uma luta já ferida ou ganha no nível 15.
      next_max := case when fight.hp=fight.max_hp
        then rpg_internal.boss_difficulty(lvl,fight.weakness,greatest(w,gate.survival_on))
        else fight.max_hp end;
      update rpg_internal.boss_weeks set hero_max=capacity,hero_hp=capacity,
        max_hp=next_max,hp=hp+next_max-max_hp
        where user_id=u and week_start=w returning * into fight;
    elsif capacity>fight.hero_max and fight.hero_hp>0 then
      update rpg_internal.boss_weeks set hero_hp=hero_hp+capacity-hero_max, hero_max=capacity
        where user_id=u and week_start=w returning * into fight;
    end if;
  else
    -- Uma leitura anterior ao nível 16 nunca expõe ou usa a vida do herói.
    fight.hero_hp := null;
    fight.hero_max := null;
  end if;
  return fight;
end;
$$;

create or replace function rpg_internal.boss_strike()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  q public.quests;
  d date;
  b rpg_internal.boss_weeks;
  points integer;
  balance integer;
  special boolean;
begin
  if u is null or u is distinct from new.user_id then return new; end if;
  if tg_table_name='daily_completions' then
    d := new.completed_on;
    select * into q from public.quests where id=new.quest_id and user_id=u;
    if not found then return new; end if;
  else
    d := public.rpg_today();
    q := new;
  end if;
  special := q.avoid_next_on is not null and lower(q.nome) ~ 'zero[^[:alnum:]]*feed';
  if q.practice_attribute is null and not special then return new; end if;
  b := rpg_internal.boss_for_day(d);
  if b.user_id is null or d < b.starts_on or b.hp=0 or b.hero_hp=0 then return new; end if;
  points := case when special and b.weakness='inteligencia' then 15
                 when q.practice_attribute=b.weakness then 10
                 when q.practice_attribute is not null then 3 else 0 end;
  if points=0 then return new; end if;
  points := least(points,b.hp);
  insert into rpg_internal.boss_hits(user_id,week_start,quest_id,hit_on,title,damage)
    values(u,b.week_start,q.id,d,q.nome,points) on conflict do nothing;
  if not found then return new; end if;
  update rpg_internal.boss_weeks set hp=hp-points, won_on=case when hp=points then d end
    where user_id=u and week_start=b.week_start;
  if points=b.hp then
    update public.profiles set gold=coalesce(gold,0)+50 where user_id=u returning gold into strict balance;
    insert into public.gold_transactions(user_id,transaction_type,origin,description,amount,balance_after,created_at)
      values(u,'credit','boss_victory','Boss semanal derrotado · '||to_char(b.week_start,'DD/MM/YYYY'),50,balance,
        case when d<public.rpg_today() then (d+time '23:59:59') at time zone 'America/Manaus' else now() end);
  end if;
  return new;
end;
$$;

create function rpg_internal.boss_damage(done_ int, due_ int, failures_ int)
returns int language sql immutable as $$
  select 10*failures_ + case
    when done_>=due_ then 0 when done_*5>=due_*4 then 10
    when done_*5>=due_*3 then 20 when done_*5>=due_*2 then 30 else 40 end;
$$;

-- Após o fechamento de Evitar. O par conta/dia torna o ataque idempotente.
create function rpg_internal.boss_defend(d date)
returns void language plpgsql set search_path='' as $$
declare
  u uuid := auth.uid();
  b rpg_internal.boss_weeks;
  due_ int;
  done_ int;
  failures_ int;
  loss int;
  final_ int;
begin
  if d>=public.rpg_today() then return; end if;
  b := rpg_internal.boss_for_day(d);
  if b.hero_hp is null or b.hero_hp=0 or b.hp=0 then return; end if;
  -- Uma folga é válida enquanto a meta semanal ainda puder ser cumprida.
  with daily as (
    select q.id,q.weekly_target,
      count(dc.quest_id) filter(where dc.completed_on<d) as prior,
      count(dc.quest_id) filter(where dc.completed_on=d)>0 as done
    from public.quests q left join public.daily_completions dc
      on dc.user_id=q.user_id and dc.quest_id=q.id and dc.completed_on between b.week_start and d
    where q.user_id=u and q.tipo='diaria'
    group by q.id,q.weekly_target
  )
  select count(*),count(*) filter(where done) into due_,done_ from daily
    where prior<weekly_target and (done or weekly_target-prior > b.week_start+6-d);
  select count(*) into failures_ from public.daily_failures where user_id=u and failed_on=d;
  loss := least(b.hero_hp,rpg_internal.boss_damage(done_,due_,failures_));
  final_ := case when d=b.week_start+6 then least(b.hero_hp-loss,round(b.hero_max*0.30)::int) else 0 end;
  insert into rpg_internal.boss_attacks(user_id,week_start,attack_day,required,completed,failures,damage,finisher,remaining)
    values(u,b.week_start,d,due_,done_,failures_,loss,final_,b.hero_hp-loss-final_) on conflict do nothing;
  if found then
    update rpg_internal.boss_weeks set hero_hp=hero_hp-loss-final_ where user_id=u and week_start=b.week_start;
  end if;
end;
$$;

create or replace function rpg_internal.close_days()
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
  d := least(d,(select defense_next from rpg_internal.boss_access where user_id=uid_));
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
    update rpg_internal.boss_access set defense_next=d+1 where user_id=uid_ and defense_next=d;
    if found then perform rpg_internal.boss_defend(d); end if;
    d := d + 1;
    perform rpg_internal.refresh_for_day(d, true);
    perform rpg_internal.decay_until(d);
  end loop;
end;
$$;

create or replace function rpg_internal.close_all_days()
returns void language plpgsql set search_path = pg_catalog as $$
declare owner_id uuid;
begin
  for owner_id in select distinct user_id from public.quests
      where avoid_next_on < public.rpg_today()
      union select user_id from rpg_internal.boss_access where defense_next<public.rpg_today() order by user_id
  loop
    perform set_config('request.jwt.claim.sub', owner_id::text, true);
    perform rpg_internal.close_days();
  end loop;
end;
$$;

create or replace function public.get_weekly_boss()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b rpg_internal.boss_weeks;
  today_ date := public.rpg_today();
begin
  if not exists(select from public.profiles where user_id=auth.uid() and nivel>=15) then return null; end if;
  perform rpg_internal.close_days();
  b := rpg_internal.boss_for_day(today_);
  if b.user_id is null then return null; end if;
  return jsonb_build_object(
    'max_hp',b.max_hp, 'hero_hp',b.hero_hp, 'hero_max',b.hero_max,
    'attacks',coalesce((select jsonb_agg(jsonb_build_object('day',attack_day,'due',required,'done',completed,
      'failures',failures,'damage',damage,'final',finisher,'remaining',remaining) order by attack_day desc)
      from rpg_internal.boss_attacks where b.hero_max is not null and user_id=b.user_id and week_start=b.week_start),'[]'::jsonb),
    'week',b.week_start,'ends',b.week_start+7,'weakness',b.weakness,'hp',b.hp,'won',b.won_on,
    'hits',coalesce((select jsonb_agg(jsonb_build_object('title',title,'day',hit_on,'damage',damage)
      order by hit_on desc,created_at desc) from rpg_internal.boss_hits
      where user_id=b.user_id and week_start=b.week_start),'[]'::jsonb),
    'gallery',coalesce((select jsonb_agg(jsonb_build_object('week',week_start,'weakness',weakness,'won',won_on,'hp',hp,
      'hero_hp',hero_hp,'final',coalesce((select max(finisher) from rpg_internal.boss_attacks a
        where a.user_id=b.user_id and a.week_start=bw.week_start),0))
      order by week_start desc) from rpg_internal.boss_weeks bw
      where user_id=b.user_id and (week_start<b.week_start or hp=0 or hero_hp=0)),'[]'::jsonb)
  );
end;
$$;

revoke all on function rpg_internal.boss_defend(date),rpg_internal.track_boss_level(),
  rpg_internal.boss_damage(int,int,int), rpg_internal.boss_difficulty(int,text,date)
  from public,anon,authenticated;
commit;

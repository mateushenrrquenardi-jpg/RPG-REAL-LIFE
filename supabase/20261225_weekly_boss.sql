-- Após 20261221_practice_settings e 20261217_daily_avoidance.
-- Uma luta começa na primeira sincronização. Nenhum ataque é importado do histórico.
begin;

create table rpg_internal.boss_weeks (
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  starts_on date not null,
  weakness text not null check (weakness in ('inteligencia','forca','magia','carisma','masculinidade')),
  hp integer not null default 100 check (hp between 0 and 100),
  won_on date,
  primary key (user_id, week_start),
  check ((hp = 0) = (won_on is not null)),
  check (starts_on between week_start and week_start+6),
  check (won_on between starts_on and week_start+6)
);

-- Conservar os acertos e seus nomes mesmo quando a missão for editada ou removida.
create table rpg_internal.boss_hits (
  user_id uuid not null,
  week_start date not null,
  quest_id uuid not null,
  hit_on date not null,
  title text not null,
  damage integer not null check (damage between 1 and 15),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, quest_id, hit_on),
  foreign key (user_id, week_start) references rpg_internal.boss_weeks on delete cascade
);
create index boss_hits_week on rpg_internal.boss_hits(user_id, week_start, hit_on desc, created_at desc);
alter table rpg_internal.boss_weeks enable row level security;
alter table rpg_internal.boss_hits enable row level security;
revoke all on rpg_internal.boss_weeks, rpg_internal.boss_hits from public, anon, authenticated;

create function rpg_internal.boss_for_day(d date)
returns rpg_internal.boss_weeks language plpgsql set search_path = '' as $$
declare
  u uuid := auth.uid();
  w date := d - extract(dow from d)::int;
  previous_ rpg_internal.boss_weeks;
  fight rpg_internal.boss_weeks;
  target text;
begin
  if u is null then raise exception 'Entre no RPG para acessar a batalha.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,713));
  select * into fight from rpg_internal.boss_weeks where user_id=u and week_start=w for update;
  if found then return fight; end if;
  select * into previous_ from rpg_internal.boss_weeks where user_id=u order by week_start desc limit 1;
  if not found then
    -- Ignorar fechamentos pendentes de antes da estreia.
    if d <> public.rpg_today() then return null; end if;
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
    values(u,w,case when previous_.week_start is null then d else w end,target) returning * into fight;
  return fight;
end;
$$;

create function rpg_internal.boss_strike()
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
  if b.user_id is null or d < b.starts_on or b.hp=0 then return new; end if;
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

-- O medidor dispara apenas a conclusão da diária. O refresh de status não é um ataque.
create trigger boss_daily after insert on public.daily_completions
  for each row execute function rpg_internal.boss_strike();
create trigger boss_once after update of status on public.quests
  for each row when (new.tipo <> 'diaria' and old.status='ativa' and new.status='concluida')
  execute function rpg_internal.boss_strike();

create function public.get_weekly_boss()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b rpg_internal.boss_weeks;
  today_ date := public.rpg_today();
begin
  perform rpg_internal.close_days();
  b := rpg_internal.boss_for_day(today_);
  return jsonb_build_object(
    'week',b.week_start,'ends',b.week_start+7,'weakness',b.weakness,'hp',b.hp,'won',b.won_on,
    'hits',coalesce((select jsonb_agg(jsonb_build_object('title',title,'day',hit_on,'damage',damage)
      order by hit_on desc,created_at desc) from rpg_internal.boss_hits
      where user_id=b.user_id and week_start=b.week_start),'[]'::jsonb),
    'gallery',coalesce((select jsonb_agg(jsonb_build_object('week',week_start,'weakness',weakness,'won',won_on,'hp',hp)
      order by week_start desc) from rpg_internal.boss_weeks
      where user_id=b.user_id and (week_start<b.week_start or hp=0)),'[]'::jsonb)
  );
end;
$$;

revoke all on function rpg_internal.boss_for_day(date), rpg_internal.boss_strike(), public.get_weekly_boss() from public, anon, authenticated;
grant execute on function public.get_weekly_boss() to authenticated;
commit;

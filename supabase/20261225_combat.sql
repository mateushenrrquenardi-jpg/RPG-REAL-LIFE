-- RPG 3.2 a 3.6. Aplicar após 20261225_survival.sql.
begin;
alter table rpg_internal.boss_access add column unlocks jsonb not null default '{}';
alter table rpg_internal.boss_weeks
  add column reward int not null default 50,
  add column shield boolean not null default false,
  add column stone boolean not null default false,
  add column fury_on date,
  add column bought_on date,
  add column lost boolean not null default false;
alter table rpg_internal.boss_hits drop constraint boss_hits_damage_check,
  add constraint boss_hits_damage_check check (damage between 1 and 160),
  add column special int check(special between 1 and 4),
  add column critical boolean not null default false,
  add unique(user_id,week_start,special);
alter table rpg_internal.boss_attacks add column healing int not null default 0,
  add column guarded boolean not null default false, add column saved boolean not null default false;

create table rpg_internal.boss_deaths(
  user_id uuid not null, week_start date not null, died date not null,
  gold_lost int not null, xp_lost int not null,
  progress text[] not null default '{}', revived date,
  primary key(user_id,week_start),
  foreign key(user_id,week_start) references rpg_internal.boss_weeks on delete cascade
);
create unique index one_pending_death on rpg_internal.boss_deaths(user_id) where revived is null;
alter table rpg_internal.boss_deaths enable row level security;
revoke all on rpg_internal.boss_deaths from public,anon,authenticated;

-- O fechamento de uma diária antiga nunca libera uma penalidade para o passado.
create function rpg_internal.combat_unlocks(old_ jsonb,lvl int)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_object_agg(n::text,coalesce(old_->>n::text,public.rpg_today()::text)),'{}')
  from generate_series(17,least(21,lvl)) n;
$$;
update rpg_internal.boss_access a set unlocks=rpg_internal.combat_unlocks('{}',p.nivel)
  from public.profiles p where p.user_id=a.user_id and p.nivel>=17;

create or replace function rpg_internal.track_boss_level()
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
    update rpg_internal.boss_access set unlocks=rpg_internal.combat_unlocks(unlocks,new.nivel)
      where user_id=new.user_id;
  end if;
  return new;
end;
$$;

create function rpg_internal.combat_level(d date)
returns int language sql stable set search_path='' as $$
  select coalesce(max(k::int),0) from rpg_internal.boss_access a,
    lateral jsonb_each_text(a.unlocks) m(k,v)
    where a.user_id=auth.uid() and v::date<=d;
$$;

create function rpg_internal.combat_bonuses()
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('power',forca/25,'regen',magia/20,'crit',inteligencia/5,
    'prize',carisma/5,'armor',masculinidade/4)
    from public.practice_attributes where user_id=auth.uid();
$$;

create function rpg_internal.boss_phase(hp_ int,max_ int)
returns int language sql immutable as $$
  select case when hp_=0 then 0 when hp_*10<=max_*3 then 3 when hp_*10<=max_*6 then 2 else 1 end;
$$;

-- Uma única via de dano, vitória e lançamento no extrato.
create function rpg_internal.combat_hit(b rpg_internal.boss_weeks,d date,qid uuid,title_ text,points int,slot int)
returns void language plpgsql set search_path='' as $$
declare
  u uuid:=auth.uid();
  bonus jsonb;
  crit boolean:=false;
  prize int:=50;
  balance int;
begin
  if b.hp=0 or b.hero_hp=0 or b.lost or points<=0 then return; end if;
  if rpg_internal.combat_level(d)>=17 then
    bonus:=rpg_internal.combat_bonuses();
    prize:=50+coalesce((bonus->>'prize')::int,0);
    if slot is null then
      crit:=random()*100<coalesce((bonus->>'crit')::int,0);
      points:=(points+coalesce((bonus->>'power')::int,0))*case when crit then 2 else 1 end;
    end if;
    if b.fury_on=d then points:=points*2; end if;
  end if;
  points:=least(points,b.hp);
  insert into rpg_internal.boss_hits(user_id,week_start,quest_id,hit_on,title,damage,special,critical)
    values(u,b.week_start,qid,d,title_,points,slot,crit) on conflict do nothing;
  if not found then return; end if;
  update rpg_internal.boss_weeks set hp=hp-points,won_on=case when hp=points then d end,reward=prize
    where user_id=u and week_start=b.week_start;
  if points=b.hp then
    update public.profiles set gold=coalesce(gold,0)+prize where user_id=u returning gold into strict balance;
    insert into public.gold_transactions(user_id,transaction_type,origin,description,amount,balance_after,created_at)
      values(u,'credit','boss_victory','Boss semanal derrotado · '||to_char(b.week_start,'DD/MM/YYYY'),prize,balance,
        case when d<public.rpg_today() then (d+time '23:59:59') at time zone 'America/Manaus' else now() end);
  end if;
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
  recovery rpg_internal.boss_deaths;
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
  if b.user_id is null or d < b.starts_on then return new; end if;
  select * into recovery from rpg_internal.boss_deaths where user_id=u and revived is null for update;
  if found then
    if d>recovery.died and q.practice_attribute is not null and not (q.practice_attribute=any(recovery.progress)) then
      recovery.progress:=array_append(recovery.progress,q.practice_attribute);
      update rpg_internal.boss_deaths set progress=recovery.progress,
        revived=case when cardinality(recovery.progress)=3 then d end
        where user_id=u and week_start=recovery.week_start;
      if cardinality(recovery.progress)=3 then
        update rpg_internal.boss_weeks set hero_hp=(hero_max+1)/2 where user_id=u and week_start=b.week_start;
      end if;
    end if;
    return new;
  end if;
  points := case when special and b.weakness='inteligencia' then 15
                 when q.practice_attribute=b.weakness then 10
                 when q.practice_attribute is not null then 3 else 0 end;
  if points=0 then return new; end if;
  perform rpg_internal.combat_hit(b,d,q.id,q.nome,points,null);
  return new;
end;
$$;

create or replace function rpg_internal.boss_defend(d date)
returns void language plpgsql set search_path='' as $$
declare
  u uuid := auth.uid();
  b rpg_internal.boss_weeks;
  due_ int;
  done_ int;
  failures_ int;
  loss int;
  final_ int;
  lvl int:=rpg_internal.combat_level(d);
  phase_ int:=1;
  bonus jsonb;
  heal int:=0;
  guarded_ boolean:=false;
  saved_ boolean:=false;
  hp_ int;
  coins int;
  xp int;
  balance int;
begin
  if d>=public.rpg_today() then return; end if;
  b := rpg_internal.boss_for_day(d);
  if b.hero_hp is null or b.hero_hp=0 or b.hp=0 or b.lost
    or exists(select from rpg_internal.boss_deaths where user_id=u and revived is null) then return; end if;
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

  loss:=rpg_internal.boss_damage(done_,due_,failures_);
  if lvl>=21 then phase_:=rpg_internal.boss_phase(b.hp,b.max_hp); end if;
  if lvl>=17 then
    bonus:=rpg_internal.combat_bonuses();
    if phase_<3 then heal:=least(b.hero_max-b.hero_hp,coalesce((bonus->>'regen')::int,0)); end if;
    loss:=round(loss*(1+(phase_-1)*0.25)*(100-coalesce((bonus->>'armor')::int,0))/100)::int;
  end if;
  hp_:=b.hero_hp+heal;
  if b.shield and loss>0 then guarded_:=true; loss:=0; end if;
  loss:=least(loss,hp_);
  final_:=case when d=b.week_start+6 then least(hp_-loss,round(b.hero_max*0.30)::int) else 0 end;
  if b.shield and not guarded_ and final_>0 then guarded_:=true; final_:=0; end if;
  hp_:=hp_-loss-final_;
  if hp_=0 and b.stone then saved_:=true; hp_:=1; end if;
  insert into rpg_internal.boss_attacks(user_id,week_start,attack_day,required,completed,failures,damage,finisher,remaining,healing,guarded,saved)
    values(u,b.week_start,d,due_,done_,failures_,loss,final_,hp_,heal,guarded_,saved_) on conflict do nothing;
  if not found then return; end if;
  update rpg_internal.boss_weeks set hero_hp=hp_,shield=shield and not guarded_,
    stone=stone and not saved_,lost=hp_=0 where user_id=u and week_start=b.week_start;
  if hp_=0 and lvl>=18 then
    select coalesce(gold,0)/5,exp_atual/4 into strict coins,xp from public.profiles where user_id=u for update;
    insert into rpg_internal.boss_deaths(user_id,week_start,died,gold_lost,xp_lost)
      values(u,b.week_start,d,coins,xp);
    update public.profiles set gold=gold-coins,exp_atual=exp_atual-xp where user_id=u returning gold into balance;
    if coins>0 then
      insert into public.gold_transactions(user_id,transaction_type,origin,description,amount,balance_after,created_at)
        values(u,'debit','boss_death','Derrota · '||to_char(d,'DD/MM/YYYY'),coins,balance,
          (d+1)::timestamp at time zone 'America/Manaus');
    end if;
  end if;
end;
$$;

create function rpg_internal.boss_specials(weak text)
returns table(slot int,title text,damage int) language sql immutable as $$
  select i::int,t, (array[40,50,80,60])[i] from unnest(case weak
    when 'inteligencia' then array['Passe duas horas acordado sem celular','Leia 30 páginas além da meta','Passe um dia sem redes sociais','Estude com foco por uma hora']
    when 'forca' then array['Caminhe mais 15 minutos','Faça uma sessão extra de mobilidade','Organize uma atividade ao ar livre e participe','Experimente uma atividade física nova']
    when 'magia' then array['Reserve 15 minutos para uma oração extra','Escreva uma reflexão sobre sua fé','Dedique uma hora a um ato de serviço','Estude e compartilhe uma passagem inspiradora']
    when 'carisma' then array['Envie uma mensagem de gratidão a alguém distante','Faça uma ligação para ouvir alguém sem distrações','Planeje e realize um encontro a dois','Ajude alguém numa tarefa sem que peça']
    when 'masculinidade' then array['Resolva uma pequena pendência adiada','Conserte ou organize algo em casa','Cumpra um compromisso antigo que ficou pendente','Dedique uma hora a uma responsabilidade evitada']
  end) with ordinality as s(t,i);
$$;
create function rpg_internal.combat_items()
returns table(code text,title text,cost int) language sql immutable as $$
  values ('small','Poção pequena',50),('large','Poção grande',120),('shield','Escudo',150),
    ('stone','Pedra da ressurreição',500),('fury','Elixir de fúria',200);
$$;

-- A data protege contra uma tela aberta na véspera. Preço e dano vêm apenas do servidor.
create function public.boss_action(action_ text,day_ date)
returns void language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  d date:=public.rpg_today();
  b rpg_internal.boss_weeks;
  lvl int;
  item record;
  balance int;
begin
  if u is null or day_ is distinct from d then raise exception 'Atualize a arena para o dia de hoje.'; end if;
  perform rpg_internal.close_days();
  lvl:=rpg_internal.combat_level(d);
  if lvl<19 then raise exception 'Recurso bloqueado.'; end if;
  b:=rpg_internal.boss_for_day(d);
  if b.user_id is null or b.hp=0 or b.hero_hp=0 or b.lost or
    exists(select from rpg_internal.boss_deaths where user_id=u and revived is null)
    then raise exception 'Sem batalha ativa.'; end if;
  select * into item from rpg_internal.boss_specials(b.weakness) where action_='special-'||slot;
  if found then
    perform rpg_internal.combat_hit(b,d,gen_random_uuid(),item.title,item.damage,item.slot);
    return;
  end if;
  if lvl<20 then raise exception 'Loja bloqueada.'; end if;
  select * into item from rpg_internal.combat_items() where code=action_;
  if not found then raise exception 'Item inválido.'; end if;
  if b.bought_on=d then raise exception 'Limite de um item por dia.'; end if;
  if (action_ in ('small','large') and b.hero_hp=b.hero_max) or
     (action_='shield' and b.shield) or (action_='stone' and b.stone)
    then raise exception 'Efeito já ativo ou vida cheia.'; end if;
  update public.profiles set gold=gold-item.cost where user_id=u and gold>=item.cost returning gold into balance;
  if not found then raise exception 'Gold insuficiente.'; end if;
  insert into public.gold_transactions(user_id,transaction_type,origin,description,amount,balance_after)
    values(u,'debit','boss_item',item.title,item.cost,balance);
  update rpg_internal.boss_weeks set bought_on=d,
    shield=shield or action_='shield',stone=stone or action_='stone',
    fury_on=case when action_='fury' then d else fury_on end,
    hero_hp=least(hero_max,hero_hp+case action_ when 'small' then 20 when 'large' then 50 else 0 end)
    where user_id=u and week_start=b.week_start;
end;
$$;
create or replace function public.get_weekly_boss()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b rpg_internal.boss_weeks;
  lvl int;
  extras jsonb:='{}';
  death rpg_internal.boss_deaths;
  bonus jsonb;
  today_ date := public.rpg_today();
begin
  if not exists(select from public.profiles where user_id=auth.uid() and nivel>=15) then return null; end if;
  perform rpg_internal.close_days();
  b := rpg_internal.boss_for_day(today_);
  if b.user_id is null then return null; end if;
  lvl:=rpg_internal.combat_level(today_);
  if lvl>=17 then
    bonus:=rpg_internal.combat_bonuses();
    extras:=jsonb_build_object('day',today_,'bonus',bonus,
      'reward',case when b.hp=0 then b.reward else 50+coalesce((bonus->>'prize')::int,0) end,
      'wins',(select count(*) from rpg_internal.boss_weeks where user_id=b.user_id and hp=0),
      'survived',(select count(*) from rpg_internal.boss_weeks bw where bw.user_id=b.user_id and bw.week_start<b.week_start
        and bw.hero_hp>0 and not bw.lost and not exists(select from rpg_internal.boss_deaths bd where
          bd.user_id=b.user_id and bd.died<bw.week_start and (bd.revived is null or bd.revived>=bw.week_start+7))));
  end if;
  if lvl>=18 then
    select * into death from rpg_internal.boss_deaths where user_id=b.user_id order by died desc limit 1;
    if found and death.revived is null then b.hero_hp:=0; end if;
    extras:=extras||jsonb_build_object('lost',b.lost,
      'death',case when death.died is not null then to_jsonb(death)-'user_id' end,
      'deaths',(select count(*) from rpg_internal.boss_deaths where user_id=b.user_id),
      'revivals',(select count(revived) from rpg_internal.boss_deaths where user_id=b.user_id));
  end if;
  if lvl>=19 then
    extras:=extras||jsonb_build_object('specials',(select jsonb_agg(to_jsonb(s)||jsonb_build_object('done',
      exists(select from rpg_internal.boss_hits h where h.user_id=b.user_id and h.week_start=b.week_start and h.special=s.slot))
      order by s.slot) from rpg_internal.boss_specials(b.weakness) s));
  end if;
  if lvl>=20 then
    extras:=extras||jsonb_build_object('items',(select jsonb_agg(to_jsonb(i) order by cost) from rpg_internal.combat_items() i),
      'shield',b.shield,'stone',b.stone,'fury',b.fury_on=today_,'purchased',b.bought_on=today_);
  end if;
  if lvl>=21 then
    extras:=extras||jsonb_build_object('phase',rpg_internal.boss_phase(b.hp,b.max_hp));
  end if;
  return extras||jsonb_build_object(
    'max_hp',b.max_hp, 'hero_hp',b.hero_hp, 'hero_max',b.hero_max,
    'attacks',coalesce((select jsonb_agg(jsonb_build_object('day',attack_day,'due',required,'done',completed,
      'failures',failures,'damage',damage,'final',finisher,'remaining',remaining,'healing',healing,'guarded',guarded,'saved',saved) order by attack_day desc)
      from rpg_internal.boss_attacks where b.hero_max is not null and user_id=b.user_id and week_start=b.week_start),'[]'::jsonb),
    'week',b.week_start,'ends',b.week_start+7,'weakness',b.weakness,'hp',b.hp,'won',b.won_on,
    'hits',coalesce((select jsonb_agg(jsonb_build_object('title',title,'critical',critical,'day',hit_on,'damage',damage)
      order by hit_on desc,created_at desc) from rpg_internal.boss_hits
      where user_id=b.user_id and week_start=b.week_start),'[]'::jsonb),
    'gallery',coalesce((select jsonb_agg(jsonb_build_object('week',week_start,'weakness',weakness,'won',won_on,'hp',hp,
      'hero_hp',hero_hp,'lost',lost,'reward',reward,'final',coalesce((select max(finisher) from rpg_internal.boss_attacks a
        where a.user_id=b.user_id and a.week_start=bw.week_start),0))
      order by week_start desc) from rpg_internal.boss_weeks bw
      where user_id=b.user_id and (week_start<b.week_start or hp=0 or hero_hp=0 or lost)),'[]'::jsonb)
  );
end;
$$;

revoke all on function rpg_internal.combat_unlocks(jsonb,int),rpg_internal.combat_level(date),
  rpg_internal.combat_bonuses(),rpg_internal.boss_phase(int,int),
  rpg_internal.combat_hit(rpg_internal.boss_weeks,date,uuid,text,int,int),
  rpg_internal.boss_specials(text),rpg_internal.combat_items(),public.boss_action(text,date)
  from public,anon,authenticated;
grant execute on function public.boss_action(text,date) to authenticated;
commit;

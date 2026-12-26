-- Banco de teste com um perfil. Execute inteiro para reverter as simulações.
begin;
do $test$
declare
  u uuid;
  d date:=public.rpg_today();
  w date:=d-extract(dow from d)::int;
  b jsonb;
  q public.quests;
  a text;
begin
  select user_id into strict u from public.profiles;
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.refresh_daily_routines();
  delete from rpg_internal.boss_weeks where user_id=u;
  update public.profiles set nivel=14,exp_atual=100,exp_necessaria=2000,gold=1000 where user_id=u;
  update public.profiles set nivel=16 where user_id=u;
  update public.practice_attributes set forca=100,magia=100,inteligencia=0,carisma=100,masculinidade=100 where user_id=u;
  if public.get_weekly_boss()?'bonus' then raise exception '16 antecipado'; end if;
  update public.profiles set nivel=17 where user_id=u;
  b:=public.get_weekly_boss();
  if b->>'reward' is distinct from '70' or b?'death' or b->'bonus'->>'armor'<>'25' then raise exception '17'; end if;
  q:=public.save_daily_quest(null,'Teste 17','forca',7,null,'inteligencia',false);
  perform public.complete_quest(q.id);
  if public.get_weekly_boss()->'hits'->0->>'damage' is distinct from '14' then raise exception 'Força'; end if;
  update public.profiles set nivel=18,exp_atual=100,gold=1000 where user_id=u;
  if public.get_weekly_boss()?'specials' or rpg_internal.combat_level(d-1)>=18 then raise exception '18 antecipado'; end if;
  begin
    perform public.boss_action('special-1',d);
    raise exception 'especial liberada antes';
  exception when raise_exception then if sqlerrm<>'Recurso bloqueado.' then raise; end if; end;
  -- Simular um dia fechado de uma semana antiga, sem mudar o relógio.
  delete from rpg_internal.boss_weeks where user_id=u;
  update rpg_internal.boss_access set arena_on=w-700,survival_on=w-700,unlocks=jsonb_build_object('17',w-700,'18',w-700) where user_id=u;
  perform rpg_internal.boss_for_day(w-700);
  update rpg_internal.boss_weeks set hero_hp=1 where user_id=u;
  perform rpg_internal.boss_defend(w-700);
  perform rpg_internal.boss_defend(w-700);
  b:=public.get_weekly_boss();
  if b->>'hero_hp' is distinct from '0' or b->>'deaths'<>'1' or b->'death'->>'gold_lost'<>'200'
    or not exists(select from public.profiles where user_id=u and nivel=18 and gold=800 and exp_atual=75)
    then raise exception 'Morte e cobrança única'; end if;
  foreach a in array array['forca','forca','magia','carisma'] loop
    q:=public.save_daily_quest(null,'Teste retorno '||a,'forca',7,null,a,false);
    perform public.complete_quest(q.id);
    if a='magia' and public.get_weekly_boss()->>'hero_hp'<>'0' then raise exception 'Atributo duplicado'; end if;
  end loop;
  b:=public.get_weekly_boss();
  if b->>'hero_hp' is distinct from '95' or b->>'revivals'<>'1' or b->'hits'<>'[]'::jsonb then raise exception 'Retorno'; end if;
  update public.profiles set nivel=19 where user_id=u;
  b:=public.get_weekly_boss();
  if jsonb_array_length(b->'specials') is distinct from 4 or b?'items' then raise exception '19'; end if;
  begin
    perform public.boss_action('shield',d);
    raise exception 'loja antes da hora';
  exception when raise_exception then if sqlerrm<>'Loja bloqueada.' then raise; end if; end;
  perform public.boss_action('special-1',d);
  perform public.boss_action('special-1',d);
  if (public.get_weekly_boss()->>'hp')::int<>(b->>'hp')::int-40 then raise exception 'Especial repetida'; end if;
  update public.profiles set nivel=20,gold=1000 where user_id=u;
  perform public.boss_action('small',d);
  b:=public.get_weekly_boss();
  if b?'phase' or b->>'hero_hp'<>'125' or (select gold from public.profiles where user_id=u)<>950 then raise exception 'Poção'; end if;
  begin
    perform public.boss_action('large',d);
    raise exception 'compra duplicada';
  exception when raise_exception then if sqlerrm<>'Limite de um item por dia.' then raise; end if; end;
  update public.profiles set nivel=21 where user_id=u;
  update rpg_internal.boss_weeks set max_hp=500,hp=301,bought_on=null where user_id=u and week_start=w;
  if public.get_weekly_boss()->>'phase' is distinct from '1' or rpg_internal.boss_phase(300,500)<>2 or rpg_internal.boss_phase(150,500)<>3 then raise exception 'Fases'; end if;
  perform public.boss_action('fury',d);
  perform public.boss_action('special-2',d);
  b:=public.get_weekly_boss();
  if b->>'hp'<>'201' or b->>'phase'<>'2' then raise exception 'Elixir'; end if;
  perform public.boss_action('special-3',d);
  if public.get_weekly_boss()->>'phase'<>'3' then raise exception 'Desespero'; end if;
  perform public.boss_action('special-4',d);
  b:=public.get_weekly_boss();
  if b->>'hp'<>'0' or b->>'reward'<>'70' or (select gold from public.profiles where user_id=u)<>820 then raise exception 'Prêmio único'; end if;
  -- Verificar resistência, cura, escudo e pedra numa segunda luta.
  delete from rpg_internal.boss_weeks where user_id=u;
  update rpg_internal.boss_access set unlocks=rpg_internal.combat_unlocks(jsonb_build_object('21',w-700),21) where user_id=u;
  perform rpg_internal.boss_for_day(w-700);
  update rpg_internal.boss_weeks set hero_hp=100,max_hp=500,hp=300 where user_id=u;
  perform rpg_internal.boss_defend(w-700);
  if not exists(select from rpg_internal.boss_attacks where user_id=u and healing=5 and damage=38 and remaining=67)
    then raise exception 'Fúria e defesa'; end if;
  update rpg_internal.boss_weeks set hp=150,hero_hp=1,shield=true,stone=true where user_id=u;
  perform rpg_internal.boss_defend(w-699);
  perform rpg_internal.boss_defend(w-698);
  if not exists(select from rpg_internal.boss_attacks where user_id=u and guarded and healing=0)
    or not exists(select from rpg_internal.boss_attacks where user_id=u and saved and remaining=1)
    then raise exception 'Proteções'; end if;
  perform rpg_internal.boss_defend(w-697);
  if not exists(select from rpg_internal.boss_deaths where user_id=u and died=w-697)
    then raise exception 'Pedra consumida duas vezes'; end if;
  begin
    perform public.boss_action('large',d);
    raise exception 'Compra durante morte';
  exception when raise_exception then if sqlerrm<>'Sem batalha ativa.' then raise; end if; end;
  begin
    perform public.boss_action('special-1',d-1);
    raise exception 'Ação antiga';
  exception when raise_exception then if sqlerrm<>'Atualize a arena para o dia de hoje.' then raise; end if; end;
end;
$test$;
rollback;

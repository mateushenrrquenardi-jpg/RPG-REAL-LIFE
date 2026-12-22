-- Banco de teste com um perfil. Reverte inclusive as recompensas das missões temporárias.
begin;
do $test$
declare
  u uuid;
  q public.quests;
  k text;
  d date := public.rpg_today();
  zeroes jsonb := '{"forca":0,"magia":0,"inteligencia":0,"carisma":0,"masculinidade":0}';
  gains jsonb := '{"forca":5,"magia":4,"inteligencia":4,"carisma":5,"masculinidade":5}';
  initial jsonb;
  state_ jsonb;
  hero jsonb;
begin
  select user_id into strict u from public.profiles;
  perform set_config('request.jwt.claim.sub',u::text,true);
  initial := public.get_practice_attributes();
  select to_jsonb(p) into hero from public.profiles p where user_id=u;
  state_ := public.save_practice_settings(initial, zeroes, gains);
  if state_ - 'gains' <> zeroes or state_->'gains' <> gains
     or hero <> (select to_jsonb(p) from public.profiles p where user_id=u) then
    raise exception 'edição alterou o perfil ou falhou';
  end if;
  begin
    perform public.save_practice_settings(state_,zeroes,gains || '{"magia":0}');
    raise exception 'aceitou ganho zero' using errcode='22023';
  exception when raise_exception then null;
  end;
  foreach k in array array['forca','magia','inteligencia','carisma','masculinidade',null] loop
    q := public.save_daily_quest(null,'Teste ' || coalesce(k,'sem atributo'),'forca',5,null,k,false);
    perform public.complete_quest(q.id);
  end loop;
  if public.get_practice_attributes() - 'gains' <> gains then raise exception 'ganhos incorretos'; end if;
  begin
    perform public.save_practice_settings(state_,zeroes,gains);
    raise exception 'sobrescreveu saldo desatualizado' using errcode='22023';
  exception when raise_exception then null;
  end;
  state_ := public.save_practice_settings(public.get_practice_attributes(),zeroes,gains || '{"masculinidade":7}');
  q := public.save_daily_quest(null,'Teste novo ganho','forca',5,null,'masculinidade',false);
  perform public.complete_quest(q.id);
  state_ := public.get_practice_attributes();
  if state_ - 'gains' <> zeroes || '{"masculinidade":7}'::jsonb or state_ <> public.get_practice_attributes() then
    raise exception 'ganho personalizado ou recarga incorreta';
  end if;
  perform public.save_practice_settings(state_,zeroes || '{"masculinidade":99}',gains);
  q := public.save_daily_quest(null,'Teste limite','forca',5,null,'masculinidade',false);
  perform public.complete_quest(q.id);
  perform rpg_internal.decay_until(d+1);
  if public.get_practice_attributes()->>'masculinidade' <> '100' then raise exception 'teto com prática'; end if;
  perform rpg_internal.decay_until(d+2);
  perform rpg_internal.decay_until(d+2);
  if public.get_practice_attributes() - 'gains' <> zeroes || '{"masculinidade":99}'::jsonb then
    raise exception 'desconto, piso ou independência';
  end if;
end;
$test$;
rollback;

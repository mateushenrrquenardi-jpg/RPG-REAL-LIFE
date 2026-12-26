-- Banco de teste com um perfil. Rodar por inteiro, incluindo o rollback.
begin;
do $test$
declare
  u uuid;
  d date:=public.rpg_today();
  a jsonb;
  b jsonb;
  q public.quests;
  before_ jsonb;
  previous_id uuid;
begin
  select user_id into strict u from public.profiles;
  perform set_config('request.jwt.claim.sub',u::text,true);
  select to_jsonb(p)-'daily_suggestions_enabled' into before_ from public.profiles p where user_id=u;
  update public.quest_suggestions set suggested_on=d-20000 where user_id=u and suggested_on=d;
  if (select count(distinct practice_attribute) from public.quest_suggestion_templates where topic is not null)<>5
    or (select count(*) from public.quest_suggestion_templates where topic is not null)<>50 then raise exception 'Catálogo'; end if;
  perform public.set_daily_suggestions_enabled(false);
  if public.get_daily_quest_suggestion() is not null or exists(select from public.quest_suggestions where user_id=u and suggested_on=d)
    then raise exception 'Desligar deve impedir a geração'; end if;
  perform public.set_daily_suggestions_enabled(true);
  a:=public.get_daily_quest_suggestion();
  b:=public.get_daily_quest_suggestion();
  if a->>'first_open' is distinct from 'true' or b->>'first_open' is distinct from 'false' or
    a->>'id' is distinct from b->>'id' or a->>'suggested_on'<>d::text or a->>'reason' is null then raise exception 'Reabertura'; end if;
  perform public.set_daily_suggestions_enabled(false);
  if public.get_daily_quest_suggestion() is not null then raise exception 'Pendência com sinal desligado'; end if;
  begin
    perform public.accept_quest_suggestion((a->>'id')::uuid);
    raise exception 'Aceitou com sinal desligado';
  exception when raise_exception then if sqlerrm<>'Sugestões desativadas.' then raise; end if; end;
  perform public.set_daily_suggestions_enabled(true);
  if b is distinct from public.get_daily_quest_suggestion() then raise exception 'Religar trocou a sugestão'; end if;
  previous_id:=(a->>'id')::uuid;
  update public.quest_suggestions set suggested_on=d-1 where id=previous_id
    and not exists(select from public.quest_suggestions where user_id=u and suggested_on=d-1);
  if not found then
    update public.quest_suggestions set suggested_on=d-20001 where user_id=u and suggested_on=d-1;
    update public.quest_suggestions set suggested_on=d-1 where id=previous_id;
  end if;
  begin
    perform public.accept_quest_suggestion(previous_id);
    raise exception 'Aceitou missão antiga';
  exception when raise_exception then if sqlerrm not like 'Esta sugestão expirou%' then raise; end if; end;
  b:=public.get_daily_quest_suggestion();
  if b->>'name' is null or b->>'name'=a->>'name' then raise exception 'Repetição'; end if;
  perform public.dismiss_quest_suggestion((b->>'id')::uuid);
  perform public.set_daily_suggestions_enabled(false);
  perform public.set_daily_suggestions_enabled(true);
  if public.get_daily_quest_suggestion() is not null then raise exception 'Ignorou a dispensa'; end if;
  update public.quest_suggestions set suggested_on=d-20002 where id=(b->>'id')::uuid;
  -- Isolar o vínculo com o quinto atributo sem alterar o sorteio dos demais testes.
  update public.quest_suggestion_templates set active=false where practice_attribute<>'masculinidade';
  a:=public.get_daily_quest_suggestion();
  q:=public.accept_quest_suggestion((a->>'id')::uuid);
  if q.practice_attribute is distinct from 'masculinidade' or q.atributo<>'forca' or q.tipo<>'side'
    or q.descricao is distinct from a->>'description' or q.nome is distinct from a->>'name'
    or public.get_daily_quest_suggestion() is not null then raise exception 'Aceite e vínculo'; end if;
  begin
    perform public.accept_quest_suggestion((a->>'id')::uuid);
    raise exception 'Duplicou missão';
  exception when raise_exception then if sqlerrm not like 'Esta sugestão expirou%' then raise; end if; end;
  if (select to_jsonb(p)-'daily_suggestions_enabled' from public.profiles p where user_id=u) is distinct from before_
    then raise exception 'Aceite mudou o progresso'; end if;
  update public.quest_suggestions set suggested_on=d-20003 where user_id=u and suggested_on=d;
  update public.quest_suggestion_templates set active=(topic='webinar') where topic is not null;
  update public.life_goals set status='pausado' where user_id=u and status='ativo' and nome ~* '(webinar|palestra|apresentaç|seminário)';
  if public.get_daily_quest_suggestion() is not null then raise exception 'Meta pausada'; end if;
  insert into public.life_goals(user_id,nome,horizon,area) values(u,'Webinar de teste','submeta','carreira');
  a:=public.get_daily_quest_suggestion();
  if a->>'reason' is distinct from 'Em foco · Webinar de teste' then raise exception 'Meta ativa'; end if;
end;
$test$;
rollback;

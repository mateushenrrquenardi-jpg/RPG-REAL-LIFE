-- Sugestões opcionais. Aplicar após 20261225_combat.sql.
begin;
alter table public.profiles add column daily_suggestions_enabled boolean not null default true;
alter table public.quest_suggestion_templates
  add column practice_attribute text check (practice_attribute in ('forca','magia','inteligencia','carisma','masculinidade')),
  add column topic text,
  add column minutes int check (minutes between 1 and 60);
alter table public.quest_suggestions add column reason text;
-- Os modelos antigos continuam disponíveis para o histórico e propostas em aberto.
insert into public.quest_suggestion_templates(id,name,description,attribute,practice_attribute,topic,minutes) values
  ('sinal-inteligencia-1','O caso que abre a sala','Invente um caso de atendimento em quatro frases. Pare antes da decisão e escreva duas opções para o público votar. Use apenas personagens e dados fictícios.','inteligencia','inteligencia','webinar',15),
  ('sinal-inteligencia-2','A pergunta incômoda','Escreva a pergunta mais difícil que alguém poderia fazer depois da apresentação. Responda em três frases e marque o que ainda precisa conferir.','inteligencia','inteligencia','webinar',10),
  ('sinal-inteligencia-3','Um slide a menos','Rascunhe um slide com uma ideia, uma ilustração e uma pergunta. Depois corte tudo que você consegue explicar melhor em voz alta.','inteligencia','inteligencia','webinar',15),
  ('sinal-inteligencia-4','Antes e depois','Escolha uma melhoria que você fez no trabalho. Registre o problema, sua intervenção e uma medida que mostraria se ela funcionou.','inteligencia','inteligencia','carreira',15),
  ('sinal-inteligencia-5','Cadeira de gestor','Pegue uma decisão da semana. Escreva duas alternativas, o custo de cada uma e qual recomendaria se a decisão fosse sua.','inteligencia','inteligencia','carreira',10),
  ('sinal-inteligencia-6','Da página para a rua','Volte ao último trecho que marcou. Escolha uma ideia e faça um pequeno teste dela hoje. Registre o que aconteceu em uma frase.','inteligencia','inteligencia','livro',10),
  ('sinal-inteligencia-7','Livro fechado','Sem consultar o livro, escreva uma ideia que ficou na cabeça. Reabra o capítulo e corrija um detalhe que sua memória deixou escapar.','inteligencia','inteligencia','livro',5),
  ('sinal-inteligencia-8','Professor por três minutos','Escolha um conceito da última aula. Grave uma explicação de até três minutos para um iniciante. Ouça e anote onde travou.','inteligencia','inteligencia','curso',15),
  ('sinal-inteligencia-9','Prova surpresa','Crie três perguntas sobre o último assunto que estudou. Responda sem olhar as anotações e confira em qual ponto precisa voltar.','inteligencia','inteligencia','curso',10),
  ('sinal-inteligencia-10','O efeito dominó','Anote três tarefas de hoje. Circule a que simplificaria as outras duas e faça o primeiro movimento antes de abrir outra aba.','inteligencia','inteligencia','foco',5),
  ('sinal-carisma-1','Microfone aberto','Grave o primeiro minuto da apresentação. Comece com uma pergunta que o público reconheça na própria rotina. Ouça e refaça uma vez sem ler.','carisma','carisma','webinar',10),
  ('sinal-carisma-2','Tradutor de plantão','Escolha um termo técnico da apresentação. Explique em voz alta usando uma situação do cotidiano e troque cada sigla por palavras comuns.','carisma','carisma','webinar',10),
  ('sinal-carisma-3','Radar de liderança','Peça a um colega uma sugestão concreta sobre como você poderia facilitar o trabalho dele. Ouça até o fim e anote uma ação.','carisma','carisma','carreira',10),
  ('sinal-carisma-4','Crédito a quem merece','Diga a alguém da equipe exatamente qual atitude facilitou seu dia e o que mudou por causa dela.','carisma','carisma','carreira',5),
  ('sinal-carisma-5','Encontro de bolso','Monte um convite a dois com horário, lugar e um detalhe que tenha a cara de vocês. Cuide da logística e faça o convite.','carisma','carisma','casal',15),
  ('sinal-carisma-6','Sem tentar consertar','Pergunte qual foi a parte mais pesada do dia. Ouça sem interromper e confirme o que entendeu antes de oferecer qualquer solução.','carisma','carisma','casal',10),
  ('sinal-carisma-7','Vi o que você fez','Lembre de algo que sua parceira fez e que costuma passar despercebido. Agradeça citando o gesto e o impacto dele em você.','carisma','carisma','casal',5),
  ('sinal-carisma-8','Quem manda é ela','Deixe sua filha escolher uma brincadeira. Entregue a ela o comando por vinte minutos, com o telefone guardado.','carisma','carisma','familia',20),
  ('sinal-carisma-9','História em dupla','Invente a primeira frase de uma aventura. Convide alguém da família a continuar e alternem as falas até chegar a um final inesperado.','carisma','carisma','familia',10),
  ('sinal-carisma-10','Arquivo de família','Pergunte a um familiar qual era sua brincadeira favorita na infância. Guarde um detalhe da história para contar em casa.','carisma','carisma','familia',10),
  ('sinal-magia-1','Versículo em movimento','Escolha uma passagem que leu recentemente. Transforme um ensinamento em um gesto concreto de hoje e faça esse gesto.','magia','magia','fe',10),
  ('sinal-magia-2','Um nome na oração','Lembre de alguém que comentou uma dificuldade com você. Reserve cinco minutos para orar por essa pessoa e pela situação específica.','magia','magia','fe',5),
  ('sinal-magia-3','Carta de gratidão','Escreva uma oração curta sobre uma ajuda que recebeu e só percebeu depois. Inclua o nome de quem esteve presente.','magia','magia','fe',10),
  ('sinal-magia-4','Eco de domingo','Recupere uma frase da última mensagem que ouviu na igreja. Escreva em que situação da próxima semana quer se lembrar dela.','magia','magia','fe',10),
  ('sinal-magia-5','Um gesto em segredo','Escolha uma necessidade pequena que percebeu em casa ou na comunidade. Faça algo para atendê-la sem buscar reconhecimento.','magia','magia','fe',10),
  ('sinal-magia-6','O que ficou em aberto','Volte à última leitura bíblica e escreva uma pergunta sincera sobre ela. Marque o trecho que motivou a dúvida.','magia','magia','fe',5),
  ('sinal-magia-7','Modo silencioso','Deixe o telefone em outro cômodo. Passe cinco minutos em silêncio e registre qual preocupação voltou mais vezes.','magia','magia','pausa',5),
  ('sinal-magia-8','Fim de expediente','Antes de entrar no ritmo de casa, escreva o que ficou pendente e qual será o primeiro passo amanhã. Feche a lista e guarde o telefone.','magia','magia','pausa',10),
  ('sinal-magia-9','Três cenas boas','Anote três cenas simples do dia que você gostaria de lembrar daqui a um ano. Escolha uma e agradeça por ela em oração.','magia','magia','pausa',5),
  ('sinal-magia-10','Bênção da casa','Pense em uma qualidade que admira em cada pessoa da sua casa. Inclua essas qualidades em uma oração de gratidão.','magia','magia','familia',10),
  ('sinal-forca-1','Rota inédita','Faça uma caminhada leve por um caminho diferente. Encontre um ponto de referência que nunca tinha notado e volte no seu ritmo.','forca','forca','movimento',15),
  ('sinal-forca-2','Volta no quarteirão','Depois de uma refeição, troque dez minutos de tela por uma volta a pé, se estiver confortável.','forca','forca','movimento',10),
  ('sinal-forca-3','Missão sem motor','Escolha um deslocamento curto que possa fazer a pé com tranquilidade. Resolva a tarefa e registre quanto tempo levou.','forca','forca','movimento',15),
  ('sinal-forca-4','Duas pausas de cinco','Em dois intervalos do dia, levante da cadeira e caminhe por cinco minutos. A missão termina na segunda pausa.','forca','forca','movimento',10),
  ('sinal-forca-5','Kit de largada','Escolha o próximo horário de treino. Deixe roupa, calçado e garrafa prontos no mesmo lugar e marque o horário na agenda.','forca','forca','treino',10),
  ('sinal-forca-6','Diário de campo','Compare seus dois últimos treinos ou caminhadas. Registre uma diferença que percebeu e uma coisa que quer manter no próximo.','forca','forca','treino',10),
  ('sinal-forca-7','Plano para o dia cheio','Reserve no calendário uma janela de movimento e uma segunda opção mais curta caso a primeira caia. Separe o que vai precisar.','forca','forca','treino',5),
  ('sinal-forca-8','Expedição em família','Convide alguém de casa para uma volta sem telas. Cada um escolhe uma cor e procura cinco coisas daquela cor pelo caminho.','forca','forca','familia',20),
  ('sinal-forca-9','Trilha sonora ao vivo','Caminhe durante duas músicas que você gosta. Deixe a lista pronta antes de sair e mantenha a tela guardada até o fim.','forca','forca','movimento',10),
  ('sinal-forca-10','Troca de cenário','No intervalo mais longo do dia, vá a pé até um espaço aberto e passe alguns minutos longe da mesa de trabalho.','forca','forca','pausa',10),
  ('sinal-masculinidade-1','Ponta solta','Escolha uma pequena pendência da casa que você já notou mais de uma vez. Resolva hoje sem esperar que alguém lembre.','forca','masculinidade','casa',15),
  ('sinal-masculinidade-2','Do começo ao fim','Assuma uma tarefa doméstica inteira. Inclua separar o material, fazer a tarefa e devolver tudo ao lugar.','forca','masculinidade','casa',20),
  ('sinal-masculinidade-3','Menos uma preocupação','Identifique uma tarefa que sua parceira costuma precisar organizar. Combine de assumir a próxima execução e já resolva a primeira etapa.','forca','masculinidade','casal',10),
  ('sinal-masculinidade-4','Interceptar o impulso','Identifique o horário em que costuma abrir o feed por reflexo. Antes dele, tire o atalho da tela inicial e deixe uma alternativa concreta à mão.','forca','masculinidade','foco',10),
  ('sinal-masculinidade-5','Primeiro o difícil','Abra a tarefa que vem evitando e trabalhe nela por quinze minutos. Termine com algo visível, como um rascunho ou uma decisão registrada.','forca','masculinidade','foco',15),
  ('sinal-masculinidade-6','Quebra de padrão','Escreva uma situação que costuma tirar você do rumo. Complete a frase “Quando isso acontecer, vou…” e ensaie a alternativa uma vez.','forca','masculinidade','foco',5),
  ('sinal-masculinidade-7','Fechar a brecha','Identifique o momento mais difícil do protocolo ativo. Mude uma coisa no ambiente agora para facilitar a próxima decisão.','forca','masculinidade','protocolo',10),
  ('sinal-masculinidade-8','Plano de contingência','Escolha um obstáculo provável para hoje e prepare uma resposta que preserve o combinado do seu protocolo.','forca','masculinidade','protocolo',5),
  ('sinal-masculinidade-9','Palavra empenhada','Recupere uma entrega que você prometeu. Conclua a próxima etapa e deixe registrado o que falta e quando vai terminar.','forca','masculinidade','carreira',15),
  ('sinal-masculinidade-10','Amanhã começa hoje','Escolha uma responsabilidade de amanhã que costuma gerar correria. Prepare tudo que puder agora e deixe uma instrução curta para a manhã.','forca','masculinidade','casa',10);

create function public.set_daily_suggestions_enabled(p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or p_enabled is null then raise exception 'Preferência inválida.'; end if;
  update public.profiles set daily_suggestions_enabled=p_enabled where user_id=auth.uid();
  if not found then raise exception 'Perfil não encontrado.'; end if;
  return p_enabled;
end;
$$;

create or replace function public.get_daily_quest_suggestion()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  d date:=public.rpg_today();
  s public.quest_suggestions;
  t public.quest_suggestion_templates;
  first_ boolean:=false;
  webinar text;
  career text;
  book text;
  course text;
  protocol text;
  weakness_ text;
  bars jsonb;
  weekend boolean:=extract(dow from d) in (0,6);
begin
  -- Serializa a primeira abertura entre dispositivos, inclusive ao alternar a preferência.
  perform 1 from public.profiles where user_id=u and daily_suggestions_enabled for update;
  if not found then return null; end if;
  select * into s from public.quest_suggestions where user_id=u and suggested_on=d;
  if not found then
    select left(nome,90) into webinar from public.life_goals where user_id=u and status='ativo'
      and nome ~* '(webinar|palestra|apresentaç|seminário)' order by updated_at desc limit 1;
    select left(nome,90) into career from public.life_goals where user_id=u and status='ativo' and area='carreira'
      order by case horizon when '1_ano' then 1 when 'submeta' then 2 else 3 end, updated_at desc limit 1;
    select max(left(nome,90)) filter(where tipo='principal' and nome ~* 'livro'),
      max(left(nome,90)) filter(where nome ~* '(curso|certificaç|estudo)'),
      max(left(nome,90)) filter(where tipo='principal' and goal_type='protocolo' and coalesce(goal_current,0)<goal_total)
      into book,course,protocol from public.quests where user_id=u and status='ativa';
    select to_jsonb(a) into bars from public.practice_attributes a where user_id=u;
    select b.weakness into weakness_ from rpg_internal.boss_weeks b
      join public.profiles p using(user_id)
      where b.user_id=u and p.nivel>=15 and b.week_start=d-extract(dow from d)::int
        and b.hp>0 and not b.lost and b.hero_hp is distinct from 0
        and not exists(select from rpg_internal.boss_deaths where user_id=u and revived is null);

    with recent as (
      select h.template_id,h.suggested_on,r.topic,r.practice_attribute
      from public.quest_suggestions h join public.quest_suggestion_templates r on r.id=h.template_id
      where h.user_id=u and h.suggested_on between d-30 and d-1
    ), candidates as (
      select m.*,
        case m.topic when 'webinar' then webinar when 'carreira' then career when 'protocolo' then protocol
          when 'livro' then book when 'curso' then course end as focus_,
        coalesce((bars->>m.practice_attribute)::int,0) as points_,
        (select count(distinct completed_on) from public.practice_attribute_completions c
          where c.user_id=u and c.practice_attribute=m.practice_attribute and c.completed_on between d-7 and d-1) as days_,
        (select max(suggested_on) from recent where template_id=m.id) as last_seen
      from public.quest_suggestion_templates m
      where m.active and m.topic is not null
        and not exists(select from public.quests q where q.user_id=u and q.status='ativa' and lower(trim(q.nome))=lower(m.name))
    ), choices as (
      select c.*,
        case when topic='protocolo' then 12 when topic='webinar' and not weekend then 9
          when weekend and topic in ('familia','casal') then 7 when focus_ is not null then 4 else 0 end
        + case when practice_attribute=weakness_ then 5 else 0 end
        + (100-points_)/20.0 + (7-days_)*0.6
        - 9*(select count(*) from recent r where r.topic=c.topic and r.suggested_on>=d-5)
        - 6*(select count(*) from recent r where r.practice_attribute=c.practice_attribute and r.suggested_on>=d-2)
        + random()*6 as score
      from candidates c where focus_ is not null or topic not in ('webinar','protocolo','curso')
    )
    insert into public.quest_suggestions(user_id,template_id,suggested_on,reason)
      select u,id,d,case
        when focus_ is not null then 'Em foco · '||focus_
        when practice_attribute=weakness_ then 'Aproveite a fraqueza do Boss desta semana.'
        when weekend and topic in ('familia','casal') then 'Uma pausa para estar junto neste fim de semana.'
        when days_=0 then 'Este atributo ficou sem prática nos últimos 7 dias.'
        when days_=1 then 'Você praticou este atributo em 1 dos últimos 7 dias.'
        else 'Você praticou este atributo em '||days_||' dos últimos 7 dias.' end
      from choices order by last_seen asc nulls first, score desc limit 1
      returning * into s;
    if not found then return null; end if;
    first_:=true;
  end if;
  if s.status<>'pending' then return null; end if;
  select * into t from public.quest_suggestion_templates where id=s.template_id;
  return jsonb_build_object('id',s.id,'status',s.status,'suggested_on',s.suggested_on,'first_open',first_,
    'name',t.name,'description',t.description,'quest_type',t.quest_type,'attribute',t.attribute,
    'weekly_target',t.weekly_target,'practice_attribute',t.practice_attribute,'minutes',t.minutes,'reason',s.reason);
end;
$$;

create or replace function public.accept_quest_suggestion(p_suggestion_id uuid)
returns public.quests language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  s public.quest_suggestions;
  t public.quest_suggestion_templates;
  q public.quests;
begin
  perform 1 from public.profiles where user_id=u and daily_suggestions_enabled for update;
  if not found then raise exception 'Sugestões desativadas.'; end if;
  select * into s from public.quest_suggestions where id=p_suggestion_id and user_id=u
    and suggested_on=public.rpg_today() and status='pending' for update;
  if not found then raise exception 'Esta sugestão expirou ou já foi respondida.'; end if;
  select * into strict t from public.quest_suggestion_templates where id=s.template_id and active;
  if exists(select from public.quests where user_id=u and status='ativa' and lower(trim(nome))=lower(t.name)) then
    raise exception 'Essa missão já está em andamento.';
  end if;
  insert into public.quests(user_id,nome,descricao,tipo,atributo,weekly_target,practice_attribute)
    values(u,t.name,t.description,t.quest_type,t.attribute,t.weekly_target,t.practice_attribute) returning * into q;
  update public.quest_suggestions set status='accepted',quest_id=q.id,responded_at=now() where id=s.id;
  return q;
end;
$$;

create or replace function public.dismiss_quest_suggestion(p_suggestion_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.quest_suggestions set status='dismissed',responded_at=now()
    where id=p_suggestion_id and user_id=auth.uid() and status='pending' and suggested_on=public.rpg_today();
  if not found then raise exception 'Esta sugestão expirou ou já foi respondida.'; end if;
end;
$$;
revoke all on function public.set_daily_suggestions_enabled(boolean), public.get_daily_quest_suggestion(),
  public.accept_quest_suggestion(uuid),public.dismiss_quest_suggestion(uuid) from public,anon;
grant execute on function public.set_daily_suggestions_enabled(boolean), public.get_daily_quest_suggestion(),
  public.accept_quest_suggestion(uuid),public.dismiss_quest_suggestion(uuid) to authenticated;
commit;

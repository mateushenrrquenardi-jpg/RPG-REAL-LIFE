-- Desafios compartilham o progresso em dias, sem ativar o modo protocolo.
-- Aplicar após 20261207_daily_meter_goal.sql. Não reclassifica missões existentes.
begin;
alter table public.quests drop constraint quests_goal_type_check;
alter table public.quests add constraint quests_goal_type_check
  check (goal_type is null or goal_type in
    ('livro', 'curso', 'compra', 'treino', 'protocolo', 'desafio', 'medidor_diario'));

-- Altera apenas as duas validações de save_quest. Se a definição tiver
-- mudado, aborta a transação em vez de substituir a lógica de progresso.
do $migration$
declare
  fn regprocedure := 'public.save_quest(uuid,text,text,text,integer,text,text,text,numeric,numeric,date,text,uuid,integer)';
  def text := pg_get_functiondef(fn);
begin
  if position($s$'protocolo', 'medidor_diario'$s$ in def) = 0
     or position($s$p_goal_type = 'protocolo' and p_goal_unit <> 'dias'$s$ in def) = 0 then
    raise exception 'Verifique as validações de save_quest antes de migrar';
  end if;
  def := replace(def, $s$'protocolo', 'medidor_diario'$s$, $s$'protocolo', 'desafio', 'medidor_diario'$s$);
  def := replace(def, $s$p_goal_type = 'protocolo' and p_goal_unit <> 'dias'$s$,
                      $s$p_goal_type in ('protocolo', 'desafio') and p_goal_unit <> 'dias'$s$);
  execute def;
end;
$migration$;
commit;

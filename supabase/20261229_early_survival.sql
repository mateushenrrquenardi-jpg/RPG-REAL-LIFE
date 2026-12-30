begin;
-- O nível 15 já é exigido na entrada da arena. A data individual continua
-- sendo preenchida automaticamente apenas no nível 16, salvo antecipação.
do $migration$
declare
  source text := pg_get_functiondef('rpg_internal.boss_for_day(date)'::regprocedure);
  old_gate text := 'if lvl>=16 and gate.survival_on<=d then';
  new_gate text := 'if lvl>=15 and gate.survival_on<=d then';
begin
  if strpos(source,old_gate)>0 then
    execute replace(source,old_gate,new_gate);
  elsif strpos(source,new_gate)=0 then
    raise exception 'Regra de sobrevivência incompatível';
  end if;
end $migration$;

-- A primeira vitória permanece na galeria e é a única premiada da semana.
alter table rpg_internal.boss_weeks
  add column first_win date,
  add column rematch_at timestamptz,
  add constraint boss_rematch_pair check ((first_win is null) = (rematch_at is null));

do $migration$
declare
  hit text := pg_get_functiondef('rpg_internal.combat_hit(rpg_internal.boss_weeks,date,uuid,text,integer,integer)'::regprocedure);
  view_ text := pg_get_functiondef('public.get_weekly_boss()'::regprocedure);
begin
  if strpos(hit,'if points=b.hp then')=0 or strpos(hit,'reward=prize')=0
    or strpos(view_,'''won'',won_on')=0 or strpos(view_,'''won'',b.won_on')=0
    or strpos(view_,'and (week_start<b.week_start')=0
    or strpos(view_,'where user_id=b.user_id and week_start=b.week_start)')=0
    or strpos(view_,'and hp=0)')=0 then
    raise exception 'Versão de combate incompatível';
  end if;
  hit:=replace(hit,'if points=b.hp then','if points=b.hp and b.first_win is null then');
  hit:=replace(hit,'reward=prize','reward=case when first_win is null then prize else reward end');
  execute hit;
  view_:=replace(view_,'''won'',b.won_on','''won'',b.won_on,''rematch'',b.first_win is not null');
  view_:=replace(view_,'''won'',won_on,''hp'',hp','''won'',coalesce(first_win,won_on),''hp'',case when first_win is null then hp else 0 end');
  view_:=replace(view_,'and (week_start<b.week_start','and (first_win is not null or week_start<b.week_start');
  view_:=replace(view_,'and hp=0)','and (hp=0 or first_win is not null))');
  view_:=replace(view_,'where user_id=b.user_id and week_start=b.week_start)',
    'where user_id=b.user_id and week_start=b.week_start and (b.rematch_at is null or created_at>=b.rematch_at))');
  execute view_;
end $migration$;
commit;

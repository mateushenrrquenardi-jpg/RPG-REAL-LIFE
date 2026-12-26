-- Marca a diária de consulta independentemente do título. A ativação é por
-- conta, sem cadastrar missões para os demais usuários ou recriar excluídas.
begin;
alter table public.quests add column if not exists life_design_daily boolean not null default false
  check (not life_design_daily or (tipo = 'diaria' and avoid_next_on is null));

create unique index if not exists quests_one_life_design_daily
  on public.quests (user_id) where life_design_daily;
commit;

# Ordem de migrations

Execute no SQL Editor do Supabase, uma única vez e exatamente nesta ordem. Não execute arquivos antigos depois dos mais recentes: alguns deles redefinem funções como `complete_quest`.

1. `20260906_daily_routines.sql`
2. `20260906_fix_routine_timezone.sql`
3. `20260907_main_quest_goals.sql`
4. `20260910_goal_compra.sql`
5. `20260910_gold_rewards.sql`
6. `20260910_gold_side_quests.sql`
7. `20260911_gold_on_levelup.sql`
8. `20260911_gold_routine_milestones.sql`
9. `20260912_main_quest_gold_milestones.sql`
10. `20260912_gold_ledger_store.sql`
11. `20260912_secure_writes.sql`
12. `20260913_training_monthly_goal.sql`
13. `20260913_levelup_half_gold.sql`
14. `20260913_clean_date_history.sql`
15. `20260913_daily_quest_suggestions.sql`
16. `20260919_quest_details_and_notes.sql`
17. `20261026_goal_protocolo.sql`
18. `20261026_life_design.sql`
19. `20261118_routine_successful_weeks.sql`
20. `20261207_sync_main_quest_to_daily.sql`
21. `20261207_daily_meter_goal.sql`
22. `20261216_practice_attributes.sql`

## Convenções

- Migrations são aditivas e não devem ser editadas após entrar em produção.
- Toda mudança futura de banco deve receber um novo arquivo datado nesta pasta.
- Faça backup antes de executar migrations em um banco com dados reais.
- O código do site deve ser publicado somente depois das migrations necessárias estarem aplicadas.

## Conferência pós-migration

Depois da etapa 16, valide: criar, editar e cancelar uma quest com observações; abrir o dossiê de uma quest; receber e aceitar/dispensar uma proposta diária; registrar progresso de livro, curso e treino; registrar um marco de dias limpo no Painel do Herói; concluir uma quest, subir de nível, criar/remover um Custom Contract e resgatar uma recompensa. Também confirme que GOLD, EXP e atributos continuam sendo atualizados apenas pelas funções do banco.

# Notas técnicas

- Aplique `supabase/20261221_practice_settings.sql` após `20261217_daily_avoidance.sql`. A migração preserva os saldos. Ganhos por conclusão são definidos por conta em Configurações → Editar atributos. O editor compara o estado atual com o recebido na abertura antes de salvar. Execute `test/practice-settings.sql` em banco de teste com um perfil, incluindo o rollback.

- `js/rules.js` concentra regras determinísticas que possuem testes nativos do Node.
- Aplique `supabase/20261217_meter_shortcuts.sql` após `20261217_daily_avoidance.sql`. Os atalhos e a entrada manual dos medidores passam o incremento na unidade cadastrada. O banco soma ao valor atual e chama a regra existente de progresso. Teste de integração com reversão em `test/meter-shortcuts.sql` para banco de perfil único.
- O navegador lê dados diretamente apenas quando permitido; escritas sensíveis usam RPCs com `security definer`, escopo de `auth.uid()` e validação de domínio.
- Consultas de linha do tempo e loja são limitadas; o painel usa `get_hero_overview()` para agregados, evitando carregar o histórico inteiro.
- Os parâmetros de versão nos scripts e estilos são atualizados a cada release para impedir cache antigo no GitHub Pages.
- Aplique `supabase/20261216_hero_avatars.sql` antes de publicar a sincronização das fotos. A conta lê sua miniatura via RLS e grava com `save_hero_avatar`. Cache local e metadados antigos continuam como fallback.
- Aplique `supabase/20261216_goal_desafio.sql` após a migração do medidor diário. Desafios e protocolos usam dias. Só protocolos ativos com dias restantes ativam o painel laranja. Missões antigas mantêm o tipo original até a edição.
- Aplique `supabase/20261217_daily_avoidance.sql` depois das migrações de prática e antes de publicar o modo Evitar. O job `rpg-evitar-manaus` roda às 04h UTC (meia-noite em Manaus). A abertura do painel recupera pendências pelo mesmo caminho. `avoid_next_on` nulo indica Realizar. O histórico de sucessos permanece em `daily_completions` e falhas ficam em `daily_failures`. Para validar em um banco de teste de perfil único, execute `test/avoidance.sql` completo, incluindo o rollback.

# Notas técnicas

- `js/rules.js` concentra regras determinísticas que possuem testes nativos do Node.
- O navegador lê dados diretamente apenas quando permitido; escritas sensíveis usam RPCs com `security definer`, escopo de `auth.uid()` e validação de domínio.
- Consultas de linha do tempo e loja são limitadas; o painel usa `get_hero_overview()` para agregados, evitando carregar o histórico inteiro.
- Os parâmetros de versão nos scripts e estilos são atualizados a cada release para impedir cache antigo no GitHub Pages.
- Aplique `supabase/20261216_hero_avatars.sql` antes de publicar a sincronização das fotos. A conta lê sua miniatura via RLS e grava com `save_hero_avatar`. Cache local e metadados antigos continuam como fallback.
- Aplique `supabase/20261216_goal_desafio.sql` após a migração do medidor diário. Desafios e protocolos usam dias. Só protocolos ativos com dias restantes ativam o painel laranja. Missões antigas mantêm o tipo original até a edição.

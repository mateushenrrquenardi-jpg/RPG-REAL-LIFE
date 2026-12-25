# RPG 3.0 · Roteiro das batalhas semanais

[Abrir o treino sem login](https://mateushenrrquenardi-jpg.github.io/RPG-REAL-LIFE/?treino=boss) · [Abrir o RPG](https://mateushenrrquenardi-jpg.github.io/RPG-REAL-LIFE/)

## 1 · Agora, em dois minutos

Abra **BOSS → Simular batalha** ou use o link de treino. O teste roda na memória. Não registra missões, XP, pontos, troféus ou Gold.

- [ ] Comece com o Devorador de Mentes em **100 HP**. Toque em **Fraqueza**, **Outro** e **Zero Feed**, nessa ordem. A barra deve passar por **90 → 87 → 72**.
- [ ] Toque mais cinco vezes em **Zero Feed**. A vida para em zero. O último golpe consome só os 12 HP restantes. Confira o aviso de vitória e o registro de golpes.
- [ ] Toque em **Reiniciar**, depois **Virar semana**. O inimigo foge. Os botões de ataque ficam desativados.
- [ ] Use **Trocar Boss** para ver os cinco desenhos e suas fraquezas. O golpe especial aparece somente contra o Devorador.
- [ ] Saia do treino. Confira que a vida do Boss real e o saldo da loja permaneceram iguais.

## 2 · Hoje, na sua conta

A estreia é um ciclo curto, de 25/12/2026 até o fim de 26/12. A primeira semana completa começa em 27/12. Cada semana vai de domingo a sábado no horário de Manaus.

- [ ] Na entrada, confira o alerta de chegada e o botão vermelho à direita de **Home**. Veja se **Life** e **Home** continuam funcionando. No celular, role para cima para revelar a barra inferior.
- [ ] Abra **Boss** e confira o nome, a vida atual, a fraqueza e o prazo. Não há dano retroativo. Só a conclusão registrada após a ativação acerta o alvo.
- [ ] Quando fizer uma missão real de Inteligência, procure um golpe de **10 HP** pelo nome da missão. Uma missão de outro atributo tira **3 HP**. Uma sem atributo não causa dano, exceto o golpe especial abaixo.
- [ ] Recarregue a página. A vida e o registro devem continuar iguais. Alterar o saldo ou ganho da barra de prática também não causa dano.
- [ ] No medidor de água, um lançamento parcial não ataca. Ao atingir o percentual configurado, a diária vinculada ataca uma vez se tiver atributo e ainda estiver pendente. O volume adicional não repete o golpe.

## 3 · Na próxima manhã

- [ ] Confira o **Zero Feed** em modo Evitar. Um dia encerrado sem falha tira **15 HP** do Devorador, em vez do dano comum. Em outras semanas vale o atributo vinculado. Se houve falha, não há golpe. Desfazer a falha antes da meia-noite permite o fechamento normal.
- [ ] O registro usa a data da prática, mesmo se o RPG estiver fechado. No domingo, o sábado ainda conta para o Boss anterior.

## 4 · Na vitória ou no domingo

- [ ] Ao zerar a vida real, confira o aviso, o troféu na galeria, o fim do sinal vermelho e **um crédito de 50 Gold** no extrato da loja. O prêmio é adicional às recompensas normais da missão. Reabra o app para conferir que não há novo crédito.
- [ ] Se sobrar vida à meia-noite de domingo, a galeria mostra a fuga e os HP restantes. Não há perda de XP, Gold ou pontos por deixar o Boss fugir.
- [ ] O novo adversário começa com 100 HP. O jogo evita repetir o último e prioriza o menor saldo entre os demais atributos com missões disponíveis. A escolha vale por toda a semana.

| Boss | Fraqueza |
| --- | --- |
| O Devorador de Mentes | Inteligência |
| O Senhor da Inércia | Força |
| O Silenciador | Magia |
| O Espectro da Indiferença | Carisma |
| O Domador de Instintos | Masculinidade |

## Próximas atualizações propostas

| Quando avaliar | Atualização | Como decidir |
| --- | --- | --- |
| Após a estreia | 3.0.1 · Ajustes de interface | Anotar se algum texto corta, se o botão vermelho fica visível no protocolo e se o golpe aparece ao concluir uma missão. |
| Após uma semana completa | 3.0.2 · Equilíbrio | Anotar dia da vitória ou HP que sobraram e quais atividades mais contribuíram. Se a luta acabar cedo demais, testar outro HP no treino antes de mudar a semana real. |
| Após duas semanas | 3.1 · Conquistas | Avaliar medalhas de primeira vitória, vitória no sábado e coleção dos cinco inimigos. Conferir que releituras do histórico não duplicam medalhas. |
| Após validar as conquistas | 3.2 · Personalização | Testar molduras cosméticas no avatar estático e animado, com restauração do original. |

Para relatar uma divergência, informe o dia, o nome da missão, o HP antes e depois e se era treino ou batalha real.

## Verificação técnica

Execute `npm run verify` na pasta do projeto. A migração `supabase/20261225_weekly_boss.sql` depende de `20261217_daily_avoidance.sql` e `20261221_practice_settings.sql`. Em um banco de teste com um perfil, execute `test/weekly-boss.sql` por inteiro, incluindo a reversão ao final. O teste cobre medidores, fechamento atrasado, golpe final, prêmio único e virada sem penalidade.

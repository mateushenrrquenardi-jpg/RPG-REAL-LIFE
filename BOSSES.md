# RPG 3.1 · Roteiro das batalhas semanais

[Abrir o RPG](https://mateushenrrquenardi-jpg.github.io/RPG-REAL-LIFE/)

## 1 · Até o nível 14

- [ ] Confira o botão cinza **NV. 15**. Ele fica bloqueado, inclusive pelo antigo link de treino. Não há alertas, golpes ou recompensas de Boss.

## 2 · Nível 15, treino

Abra **BOSS → Simular batalha**. O treino mantém as regras do nível 15 e roda na memória. Não registra missões, XP, pontos, troféus ou Gold.

- [ ] Comece com o Devorador de Mentes em **100 HP**. Toque em **Fraqueza**, **Outro** e **Zero Feed**, nessa ordem. A barra deve passar por **90 → 87 → 72**.
- [ ] Toque mais cinco vezes em **Zero Feed**. A vida para em zero. O último golpe consome só os 12 HP restantes. Confira o aviso de vitória e o registro de golpes.
- [ ] Toque em **Reiniciar**, depois **Virar semana**. O inimigo foge. Os botões de ataque ficam desativados.
- [ ] Use **Trocar Boss** para ver os cinco desenhos e suas fraquezas. O golpe especial aparece somente contra o Devorador.
- [ ] Saia do treino. Confira que a vida do Boss real e o saldo da loja permaneceram iguais.

## 3 · Nível 15, batalha real

O primeiro Boss aparece com 100 HP ao alcançar o nível 15. A semana vai de domingo a sábado no horário de Manaus.

- [ ] Na entrada, confira o alerta de chegada e o botão vermelho à direita de **Home**. Veja se **Life** e **Home** continuam funcionando. No celular, role para cima para revelar a barra inferior.
- [ ] Abra **Boss** e confira o nome, a vida atual, a fraqueza e o prazo. Não há dano retroativo. Só a conclusão registrada após a ativação acerta o alvo.
- [ ] Quando fizer uma missão real de Inteligência, procure um golpe de **10 HP** pelo nome da missão. Uma missão de outro atributo tira **3 HP**. Uma sem atributo não causa dano, exceto o golpe especial abaixo.
- [ ] Recarregue a página. A vida e o registro devem continuar iguais. Alterar o saldo ou ganho da barra de prática também não causa dano.
- [ ] No medidor de água, um lançamento parcial não ataca. Ao atingir o percentual configurado, a diária vinculada ataca uma vez se tiver atributo e ainda estiver pendente. O volume adicional não repete o golpe.

## 4 · Na próxima manhã

- [ ] Confira o **Zero Feed** em modo Evitar. Um dia encerrado sem falha tira **15 HP** do Devorador, em vez do dano comum. Em outras semanas vale o atributo vinculado. Se houve falha, não há golpe. Desfazer a falha antes da meia-noite permite o fechamento normal.
- [ ] O registro usa a data da prática, mesmo se o RPG estiver fechado. No domingo, o sábado ainda conta para o Boss anterior.

## 5 · Na vitória ou no domingo

- [ ] Ao zerar a vida real, confira o aviso, o troféu na galeria, o fim do sinal vermelho e **um crédito de 50 Gold** no extrato da loja. O prêmio é adicional às recompensas normais da missão. Reabra o app para conferir que não há novo crédito.
- [ ] Se sobrar vida à meia-noite de domingo, a galeria mostra a fuga e os HP restantes. Não há perda de XP, Gold ou pontos por deixar o Boss fugir.
- [ ] No nível 15, o novo adversário começa com 100 HP. O jogo evita repetir o último e prioriza o menor saldo entre os demais atributos com missões disponíveis. A escolha vale por toda a semana.

| Boss | Fraqueza |
| --- | --- |
| O Devorador de Mentes | Inteligência |
| O Senhor da Inércia | Força |
| O Silenciador | Magia |
| O Espectro da Indiferença | Carisma |
| O Domador de Instintos | Masculinidade |

## 6 · Nível 16, sobrevivência

- [ ] Confira os **180 HP** acima do XP. A vida máxima é 100 + 5 por nível. Uma luta já ferida ou vencida mantém os HP do Boss até domingo.
- [ ] Em uma semana completa, o Boss começa com o maior valor entre **100 + 20 por nível** e **140% da média semanal** de dano potencial dos últimos 28 dias contra a fraqueza dele. Na primeira semana parcial o valor é proporcional aos dias restantes, com mínimo de 100 HP.
- [ ] Abra **Sobrevivência** depois da meia-noite. Confira as diárias, as falhas e o dano. Recarregar mantém a mesma vida. Uma folga permitida pela meta semanal não conta como diária perdida.
- [ ] Cumprir todas as diárias exigidas evita o dano básico. A partir de 80%, 60% e 40%, o dano é de 10, 20 e 30 HP, respectivamente. Abaixo de 40%, são 40 HP. Cada falha em Evitar soma 10 HP. Um Boss vencido não ataca.
- [ ] Se o Boss sobreviver ao sábado, confira o golpe final de até 30% da sua vida máxima na galeria. Com zero HP, a luta acaba e as missões continuam funcionando. A vida volta cheia no domingo.

Para relatar uma divergência, informe o dia, o nome da missão, o HP antes e depois e se era treino ou batalha real.

## Verificação técnica

Execute `npm run verify` na pasta do projeto. A migração `supabase/20261225_weekly_boss.sql` depende de `20261217_daily_avoidance.sql` e `20261221_practice_settings.sql`. Aplique em seguida `supabase/20261225_survival.sql`. Em um banco de teste com um perfil, execute `test/weekly-boss.sql` e `test/survival.sql` por inteiro, incluindo a reversão ao final de cada arquivo.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, describe, slotAt } = require('../js/weekly-focus.js');
const quest = (done, status = 'ativa', target = 5) => ({ tipo: 'diaria', weekly_target: target, status, routine: { weekly_completed: done } });
test('22h em Manaus continua no dia local mesmo quando UTC já virou', () => {
  const slots = ['16:59','17:00','20:00','23:00'].map(t => slotAt(new Date('2027-01-01T'+t+':00Z')));
  assert.deepEqual(slots, [undefined,13,16,19]);
  assert.equal(slotAt(new Date('2027-01-02T02:00:00Z')),22);
  assert.equal(slotAt(new Date('2027-01-02T04:00:00Z')),undefined);
});
test('7/7 continua prioritária após uma falha e fica protegida após a conclusão', () => {
  const today='2027-01-01';
  const focus=evaluate(quest(1,'ativa',7),today);
  assert.equal(focus.state,'critical');
  assert.match(describe(focus,true),/amanhã/);
  assert.equal(evaluate(quest(2,'concluida',7),today).state,'safe');
});
test('5/7 na sexta exige 3 já feitos e no sábado exige 4 para haver última chance', () => {
  const friday='2027-01-01', saturday='2027-01-02';
  assert.equal(evaluate(quest(4),friday).spare,1);
  assert.equal(evaluate(quest(3),friday).state,'critical');
  assert.match(describe(evaluate(quest(3),friday),true),/domingo/);
  assert.equal(evaluate(quest(4,'concluida'),friday).state,'flexible');
  assert.equal(evaluate(quest(3),saturday).state,'lost');
  assert.match(describe(evaluate(quest(4),saturday)),/Última chance/);
});
test('meta 5/7 mantém folgas e fica crítica quando todos os dias restantes são necessários', () => {
  assert.equal(evaluate(quest(0), '2026-12-27').spare, 2); // domingo
  assert.equal(evaluate(quest(1), '2026-12-30').state, 'critical'); // quarta
  assert.equal(evaluate(quest(1), '2026-12-31').state, 'lost');
});
test('conclusão de hoje não conta como oportunidade futura, e meta cumprida não alerta', () => {
  assert.equal(evaluate(quest(2, 'concluida'), '2026-12-30').available, 3);
  assert.equal(evaluate(quest(5, 'concluida'), '2026-12-30').state, 'met');
  assert.equal(evaluate({ ...quest(0), avoid_next_on: '2026-12-27' }, '2026-12-30'), null);
});

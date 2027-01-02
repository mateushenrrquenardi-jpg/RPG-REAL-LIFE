const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../js/weekly-focus.js');
const quest = (done, status = 'ativa', target = 5) => ({ tipo: 'diaria', weekly_target: target, status, routine: { weekly_completed: done } });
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

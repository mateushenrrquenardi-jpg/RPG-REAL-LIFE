const test = require("node:test");
const assert = require("node:assert/strict");
const { progressPercent, crossedMilestoneRewards, formatSuccessfulWeeks, practiceValueAfterDays, practiceValueAfterCompletion } = require("../js/rules.js");

test("limita o percentual de progresso entre 0 e 100", () => {
  assert.equal(progressPercent(-10, 100), 0);
  assert.equal(progressPercent(25, 100), 25);
  assert.equal(progressPercent(1000, 100), 100);
});

test("identifica todos os marcos cruzados em uma única atualização", () => {
  assert.deepEqual(crossedMilestoneRewards(80, 100), [
    { milestone: 25, gold: 40 },
    { milestone: 50, gold: 60 },
    { milestone: 75, gold: 80 },
  ]);
});

test("não volta a pagar marcos já registrados", () => {
  assert.deepEqual(crossedMilestoneRewards(100, 100, [25, 50, 75]), [{ milestone: 100, gold: 220 }]);
});

test("formata contador de semanas de sucesso", () => {
  assert.equal(formatSuccessfulWeeks(0), "0 SEMANAS DE SUCESSO");
  assert.equal(formatSuccessfulWeeks(1), "1 SEMANA DE SUCESSO");
  assert.equal(formatSuccessfulWeeks(2), "2 SEMANAS DE SUCESSO");
  assert.equal(formatSuccessfulWeeks(null), "0 SEMANAS DE SUCESSO");
});

test("ritmo de prática segue ganho e descontos por dias encerrados", () => {
  const afterCompletion = practiceValueAfterCompletion(0);
  assert.equal(afterCompletion, 5);
  assert.equal(practiceValueAfterDays(afterCompletion, [false, false]), 3);
  assert.equal(practiceValueAfterCompletion(3), 8);
});

test("ritmo de prática respeita limites e não desconta dias com prática", () => {
  assert.equal(practiceValueAfterCompletion(98), 100);
  assert.equal(practiceValueAfterDays(1, [false, false]), 0);
  assert.equal(practiceValueAfterDays(5, [true, false]), 4);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { TITLES } = require("../js/constants.js");

test("cada nível de 1 a 100 tem um título exclusivo", () => {
  assert.equal(TITLES.length, 100);
  TITLES.forEach(([level, title], index) => {
    assert.equal(level, index + 1);
    assert.ok(title.trim());
  });
  assert.equal(new Set(TITLES.map(([, title]) => title)).size, 100);
  assert.equal(TITLES[12][1], "Guerreiro Destemido");
  assert.equal(TITLES[99][1], "Nardi, a Lenda Viva");
});

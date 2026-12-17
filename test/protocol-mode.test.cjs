const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

test("o painel acompanha os protocolos ativos e volta ao normal ao sair", async () => {
  const root = new Set(["data-theme"]);
  const mode = {};
  const context = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: {
      documentElement: { toggleAttribute: (key, on) => on ? root.add(key) : root.delete(key) },
      querySelector: selector => selector === "#hero-mode" ? mode : null,
    },
    db: { getQuests: async () => context.quests, resetDailies: async () => {} },
  });
  const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
  vm.runInContext(source.split("init().catch(")[0], context);
  const protocol = { tipo: "principal", goal_type: "protocolo", status: "ativa", goal_total: 14, goal_current: 2 };
  const challenge = { ...protocol, goal_type: "desafio" };
  const reached = { ...protocol, goal_current: "14", goal_total: "14" };
  const done = { ...protocol, status: "concluida" };
  const book = { ...protocol, goal_type: "livro" };
  for (const [quests, active] of [
    [[book, done], false], [[protocol, protocol], true], [[done, protocol], true],
    [[done, done], false], [[protocol], true], [[], false], [[protocol], true],
    [[challenge], false], [[challenge, protocol], true], [[challenge, reached], false],
    [[{ ...protocol, goal_current: 0 }], true], [[{ ...protocol, goal_total: null }], false],
    [[{ ...protocol, tipo: "diaria" }], false], [[{ ...protocol, status: "cancelada" }], false],
  ]) {
    context.quests = quests;
    await context.loadQuests();
    assert.equal(root.has("data-protocol"), active);
    assert.equal(mode.textContent, active ? "Protocolo ativo" : "RPG Real Life");
  }
  context.setAppVisible(false);
  assert.deepEqual([...root], ["data-theme"]);
});

test("criação e edição preservam os dias ao alternar entre desafio e protocolo", () => {
  const fields = {};
  const context = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: { querySelector: selector => ({ value: fields[selector] }) },
  });
  const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
  vm.runInContext(source.split("init().catch(")[0], context);
  for (const prefix of ["q", "edit-q"]) {
    fields[`#${prefix}-tipo`] = "principal";
    fields[`#${prefix}-goal-protocolo-nome`] = "Meta de dias";
    fields[`#${prefix}-goal-protocolo-current`] = "2";
    fields[`#${prefix}-goal-protocolo-total`] = "14";
    for (const type of ["desafio", "protocolo"]) {
      fields[`#${prefix}-goal-type`] = type;
      assert.deepEqual({ ...context.getGoalFromForm(prefix) }, {
        type, targetName: "Meta de dias", unit: "dias", current: 2, total: 14,
      });
    }
  }
});

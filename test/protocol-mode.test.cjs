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
  const protocol = { tipo: "principal", goal_type: "protocolo", status: "ativa" };
  const done = { ...protocol, status: "concluida" };
  const book = { ...protocol, goal_type: "livro" };
  for (const [quests, active] of [
    [[book, done], false], [[protocol, protocol], true], [[done, protocol], true],
    [[done, done], false], [[protocol], true], [[], false], [[protocol], true],
  ]) {
    context.quests = quests;
    await context.loadQuests();
    assert.equal(root.has("data-protocol"), active);
    assert.equal(mode.textContent, active ? "Protocolo ativo" : "RPG Real Life");
  }
  context.setAppVisible(false);
  assert.deepEqual([...root], ["data-theme"]);
});

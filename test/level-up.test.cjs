const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function simulate(level) {
  const nodes = {};
  for (const [, id] of read("index.html").matchAll(/id="(level-up-[^"]+)"/g)) {
    nodes["#" + id] = {};
  }
  nodes["#prog-input-value"] = { value: "1" };
  const modal = nodes["#level-up-modal"];
  modal.showModal = () => { modal.open = true; };
  const messages = [];
  const ctx = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: { querySelector: selector => nodes[selector] },
    messages, after: { user_id: "test", nivel: level, gold: 125 },
  });
  vm.runInContext(read("app.js").split("init().catch(")[0] + `
    currentHero = { user_id: "test", nivel: 13, gold: 25 };
    loadedQuests = [{ id: "1", tipo: "diaria", nome: "Leitura" }];
    currentProgressQuest = { id: "2", goal_type: "livro", goal_total: 100 };
    const db = {
      resetDailies: async () => {},
      completeQuest: async () => ({ hero: after }),
      updateQuestProgress: async () => ({ result: { daily_synced: true, daily_synced_name: "Leitura" } })
    };
    toast = message => messages.push(message);
    loadHero = async () => { currentHero = after; };
    loadQuests = loadShop = closeProgressModal = () => {};
  `, ctx);
  return { ctx, nodes, modal, messages };
}

for (const action of ["completeQuest('1')", "saveQuestProgress({preventDefault(){}})"]) {
  test("aviso de nível na ação " + action, async () => {
    const { ctx, nodes, modal, messages } = simulate(14);
    await vm.runInContext(action, ctx);
    assert.deepEqual(messages, []);
    assert.equal(modal.open, true);
    assert.equal(nodes["#level-up-number"].textContent, 14);
    assert.equal(nodes["#level-up-title"].textContent, "Guerreiro de Aço");
    assert.equal(nodes["#level-up-gold"].textContent, "+100 GOLD");
    assert.match(nodes["#level-up-quest"].textContent, /Leitura/);
    const ordinary = simulate(13);
    await vm.runInContext(action, ordinary.ctx);
    assert.ok(!ordinary.modal.open);
    assert.equal(ordinary.messages.length, 1);
  });
}

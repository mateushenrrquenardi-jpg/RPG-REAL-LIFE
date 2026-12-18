const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
const meter = {
  id: "water", nome: "Água", tipo: "principal", status: "ativa",
  goal_type: "medidor_diario", goal_unit: "ml", goal_total: 2500, goal_current: 0,
};

function panel() {
  const ctx = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    db: {}, messages: [], meter,
  });
  vm.runInContext(source.split("init().catch(")[0] + `
    loadedQuests = [meter];
    toast = message => messages.push(message);
    loadQuests = loadHero = loadShop = async () => {};
  `, ctx);
  return ctx;
}

test("atalhos usam a unidade do medidor, sem depender do nome", () => {
  const c = panel();
  const values = q => [...c.meterShortcuts(q).matchAll(/data-amount="([^"]+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(values(meter), [250, 500, 1000]);
  assert.deepEqual(values({ ...meter, goal_unit: "litros" }), [.25, .5, 1]);
  assert.deepEqual(values({ ...meter, goal_unit: "unidades" }), [1]);
  assert.deepEqual(values({ ...meter, goal_type: "livro" }), []);
  assert.deepEqual(values({ ...meter, tipo: "diaria" }), []);
  assert.deepEqual(values({ ...meter, status: "concluida" }), []);
  assert.match(c.questHtml(meter), /data-action="progress"/);
  assert.equal((c.meterShortcuts({ ...meter, goal_current: 2500 }).match(/disabled/g) || []).length, 3);
  assert.doesNotMatch(c.meterShortcuts({ ...meter, goal_current: 2000 }), /disabled/);
});

test("atalhos aparecem nos detalhes e em Progresso, sem ocupar a lista principal", () => {
  const c = panel();
  const nodes = {};
  c.document = { querySelector: selector => nodes[selector] ??= { showModal() {} } };
  for (const unit of ["ml", "litros", "unidades"]) {
    c.quest = { ...meter, goal_unit: unit };
    vm.runInContext("loadedQuests = [quest]", c);
    const card = c.questHtml(c.quest);
    assert.doesNotMatch(card, /meter-add|meter-shortcuts/);
    assert.match(card, /goal-track/);
    assert.match(card, /data-action="progress"/);
    c.openQuestDetails(meter.id);
    c.openProgressModal(meter.id);
    for (const selector of ["#detail-quest-progress", "#prog-quest-summary"]) {
      const buttons = nodes[selector].innerHTML.match(/data-action="meter-add"/g);
      assert.equal(buttons?.length, unit === "unidades" ? 1 : 3);
    }
  }
});

test("um toque envia só o incremento, bloqueia repetição e confirma a soma efetiva", async () => {
  const c = panel();
  const button = { dataset: { id: "water", amount: "1000", unit: "ml" }, textContent: "+1 L" };
  const calls = [];
  let finish;
  c.db.addDailyMeterProgress = (...args) => {
    calls.push(args);
    return new Promise(resolve => { finish = resolve; });
  };
  const pending = c.addMeterShortcut(button);
  await c.addMeterShortcut(button);
  assert.deepEqual(calls, [["water", 1000, "ml"]]);
  assert.equal(button.disabled, true);
  finish({ result: { goal_current: 2500, added: 500 } });
  await pending;
  assert.equal(button.disabled, false);
  assert.match(c.messages[0], /\+500 ml/);
});

test("falha na gravação libera o atalho para tentar de novo", async () => {
  const c = panel();
  const button = { dataset: { id: "water", amount: "250", unit: "ml" }, textContent: "+250 ml" };
  c.db.addDailyMeterProgress = async () => { throw new Error("Sem conexão"); };
  await c.addMeterShortcut(button);
  assert.equal(button.disabled, false);
  c.db.addDailyMeterProgress = async () => ({ result: { goal_current: 250, added: 250 } });
  await c.addMeterShortcut(button);
  assert.equal(c.messages[0], "Sem conexão");
  assert.match(c.messages[1], /\+250 ml/);
});

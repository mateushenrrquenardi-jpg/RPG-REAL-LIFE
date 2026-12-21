const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function screen() {
  const nodes = {};
  const ctx = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: { querySelector: selector => nodes[selector] },
  });
  vm.runInContext(read("app.js").split("init().catch(")[0], ctx);
  return { ctx, nodes };
}

const daily = {
  id: "q1", nome: "Rotina", tipo: "diaria", status: "ativa", weekly_target: 5,
  routine: { weekly_completed: 2, successful_weeks: 1 }, practice_attribute: "carisma",
};
const avoid = {
  ...daily, avoid_next_on: "2026-12-18",
  avoidance: { day_key: "2026-12-18", streak: 3, failed: false },
};

test("Evitar mostra a sequência e só permite falha ou desfazer no dia exibido", () => {
  const { ctx } = screen();
  const html = ctx.questHtml(avoid);
  assert.match(html, /Em controle/);
  assert.match(html, /3 dias seguidos até ontem/);
  assert.match(html, /Registrar falha/);
  assert.match(html, /data-day="2026-12-18" data-failed="true"/);
  assert.doesNotMatch(html, /data-action="complete"/);
  const failed = { ...avoid, avoidance: { ...avoid.avoidance, failed: true } };
  assert.match(ctx.questHtml(failed), /quest-item failed/);
  assert.match(ctx.primaryAction(failed, true), /data-failed="false">Desfazer falha/);
  assert.doesNotMatch(ctx.primaryAction(failed, true), /detail-complete/);
  assert.match(ctx.questHtml(daily), /data-action="complete"/);
  const paid = ctx.questHtml({ ...avoid, status: "concluida" });
  assert.match(paid, /Evitar amanhã/);
  assert.doesNotMatch(paid, /Registrar falha/);
});

test("diárias de evitação ficam depois das concluídas, inclusive ao registrar ou desfazer falha", async () => {
  const { ctx, nodes } = screen();
  nodes["#daily-list"] = {};
  nodes["#hero-mode"] = {};
  ctx.document.documentElement = { toggleAttribute() {} };
  const quests = [
    avoid,
    { ...daily, id: "q2", status: "concluida" },
    { ...daily, id: "q3" },
    { ...avoid, id: "q4", status: "concluida" },
    { ...daily, id: "q5" },
    { ...avoid, id: "q6" },
  ];
  ctx.db = { resetDailies: async () => {}, getQuests: async () => quests };
  for (const failed of [false, true, false]) {
    quests[0] = { ...avoid, avoidance: { ...avoid.avoidance, failed } };
    await ctx.loadQuests();
    const ids = [...nodes["#daily-list"].innerHTML.matchAll(/data-action="details" data-id="([^"]+)"/g)];
    assert.deepEqual(ids.map(match => match[1]), ["q3", "q5", "q2", "q1", "q4", "q6"]);
  }
});

test("só diárias de realização podem ser vinculadas a uma missão principal", () => {
  const { ctx } = screen();
  const select = {};
  ctx.quests = [avoid, { ...daily, id: "q2", nome: "Leitura" }];
  vm.runInContext("loadedQuests = quests", ctx);
  ctx.populateLinkedDailySelect(select, "q1");
  assert.match(select.innerHTML, /Leitura/);
  assert.doesNotMatch(select.innerHTML, /Rotina/);
  assert.equal(select.value, "");
});

test("salvar o modo preserva meta e atributo, desfazer envia estado explícito", async () => {
  const calls = [];
  const client = { rpc: async (name, params) => { calls.push([name, params]); return {}; } };
  const db = vm.runInNewContext(read("db.js") + "\ndb", { supabase: { createClient: () => client } });
  await db.saveDailyQuest("q1", { name: "Rotina", attribute: "forca", practice: "carisma", weeklyTarget: 5, avoid: true });
  await db.setDailyFailure("q1", avoid.avoidance.day_key, false);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["save_daily_quest", { p_quest_id: "q1", p_nome: "Rotina", p_descricao: null, p_weekly_target: 5,
      p_atributo: "forca", p_practice_attribute: "carisma", p_avoid: true }],
    ["set_daily_failure", { p_quest_id: "q1", p_day: "2026-12-18", p_failed: false }],
  ]);
});

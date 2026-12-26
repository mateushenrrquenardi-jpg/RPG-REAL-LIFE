const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const goals = [
  {id:"c", parent_id:"b", horizon:"submeta", nome:"Aula <1>", status:"concluido"},
  {id:"a", horizon:"5_anos", nome:"Carreira internacional", status:"ativo"},
  {id:"b", parent_id:"a", horizon:"1_ano", nome:"Estudar", status:"pausado",
    descricao:"Praticar toda manhã", area:"educacao", linked_quest_id:"q"},
];

function lifeDesign() {
  const nodes = {};
  const node = selector => nodes[selector] ??= {
    dataset:{}, focus(){}, showModal(){this.open = true;}, close(){this.open = false;},
  };
  const app = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: {querySelector:node},
    db: {
      getLifeGoals:async () => goals,
      getQuests:async () => [{id:"q", nome:"Leitura & escrita", tipo:"principal"}],
    },
  });
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  vm.runInContext(source.split("init().catch(")[0], app);
  return {app, node};
}

const cardIds = html => Array.from(html.matchAll(/data-id="([^"]+)"/g), m => m[1]);

test("cada meta fica no próprio prazo, sem árvore ou descrições na tela principal", () => {
  const {app} = lifeDesign();
  const html = app.lifeSectionsHtml(goals);
  assert.deepEqual(cardIds(html), ["a","b","c"]);
  const sections = html.split("</section>").slice(0,-1);
  assert.deepEqual(sections.map(s => s.match(/<h2 [^>]*>([^<]+)/)[1]),
    ["Meta de Vida","10 Anos","5 Anos","1 Ano","Submetas"]);
  assert.deepEqual(sections.map(cardIds), [[],[],["a"],["b"],["c"]]);
  assert.match(sections[2], /1 dependente/);
  assert.match(sections[3], /Educação.*Pausado.*1 submeta/);
  assert.match(sections[4], /Aula &lt;1&gt;/);
  assert.doesNotMatch(html, /life-goal-children|Praticar toda manhã|Editar meta|Excluir/);
});

test("cada bloco vazio permite criar no seu prazo e a Meta de Vida é única", () => {
  const {app} = lifeDesign();
  const empty = app.lifeSectionsHtml([]);
  assert.deepEqual(Array.from(empty.matchAll(/data-horizon="([^"]+)"/g), m => m[1]),
    ["vida","10_anos","5_anos","1_ano","submeta"]);
  const filled = app.lifeSectionsHtml([{id:"v", nome:"Projeto", horizon:"vida", status:"ativo"}]);
  assert.doesNotMatch(filled, /data-horizon="vida"/);
  assert.deepEqual(cardIds(filled), ["v"]);
});

test("conta apenas dependentes diretas e preserva a ordem de cada prazo", () => {
  const {app} = lifeDesign();
  const html = app.lifeSectionsHtml([...goals, {...goals[0], id:"d", nome:"Segunda aula"}]);
  assert.match(html, /1 dependente/);
  assert.match(html, /2 submetas/);
  assert.deepEqual(cardIds(html), ["a","b","c","d"]);
});

test("vínculos ausentes ou circulares não ocultam nem repetem cards", () => {
  const {app} = lifeDesign();
  const html = app.lifeSectionsHtml([goals[0], {...goals[1], parent_id:"ausente"}, {...goals[2], parent_id:"c"}]);
  assert.deepEqual(cardIds(html).sort(), ["a","b","c"]);
});

test("detalhes mostram os vínculos e trocam de meta sem reaproveitar dados da anterior", async () => {
  const {app, node} = lifeDesign();
  await app.loadLifeDesign();
  app.openLifeDetails("b");
  assert.equal(node("#life-details").open, true);
  assert.equal(node("#life-detail-description").textContent, goals[2].descricao);
  assert.match(node("#life-detail-meta").innerHTML, /Educação.*Pausado/);
  assert.match(node("#life-detail-links").innerHTML, /Leitura &amp; escrita/);
  assert.deepEqual(cardIds(node("#life-detail-links").innerHTML), ["a","c"]);
  assert.equal(node("#life-add-child").textContent, "+ Submeta");
  app.openLifeDetails("c");
  assert.equal(node("#life-detail-name").textContent, "Aula <1>");
  assert.equal(node("#life-detail-description").hidden, true);
  assert.doesNotMatch(node("#life-detail-links").innerHTML, /Leitura/);
  assert.deepEqual(cardIds(node("#life-detail-links").innerHTML), ["b"]);
  assert.equal(node("#life-add-child").hidden, true);
});

test("formulário mantém vínculos na edição e preenche a superior ao criar uma submeta", async () => {
  const {app, node} = lifeDesign();
  await app.loadLifeDesign();
  app.openLifeDetails("b");
  await app.openLifeGoalModal("b");
  assert.equal(node("#life-details").open, false);
  assert.equal(node("#lg-parent").value, "a");
  assert.equal(node("#lg-quest").value, "q");
  await app.openLifeGoalModal(null, "submeta", "b");
  assert.equal(node("#lg-parent").value, "b");
  assert.equal(node("#lg-horizon").value, "submeta");
  assert.equal(node("#lg-quest").value, "");
});

const visitQuest = {id:"visit", tipo:"diaria", nome:"Rever prioridades", life_design_daily:true, status:"ativa"};

function visitFixture() {
  const {app, node} = lifeDesign();
  const events = [];
  const daily = {...visitQuest};
  vm.runInContext('activeUserId = "user"; toast = () => {}; refresh = async () => {};', app);
  app.db.getQuests = async () => [{...daily, id:"other", nome:"Consulta ao Life Design", life_design_daily:false}, {...daily}];
  app.db.resetDailies = async () => { events.push("reset"); daily.status = "ativa"; };
  app.db.completeQuest = async id => {
    events.push(id);
    daily.status = "concluida";
    return {hero:{gold:7}};
  };
  return {app, node, daily, events};
}

test("só a consulta abre Life Design em vez de oferecer conclusão manual", () => {
  const {app} = lifeDesign();
  for (const detail of [true, false]) {
    assert.match(app.primaryAction(visitQuest, detail), /data-action="open-life"/);
  }
  assert.match(app.primaryAction({...visitQuest, status:"concluida"}), /disabled/);
  assert.match(app.primaryAction({...visitQuest, life_design_daily:false}), /data-action="complete"/);
  assert.doesNotMatch(app.primaryAction({...visitQuest, tipo:"principal"}), /open-life/);
});

test("só a visita explícita registra a consulta, uma vez por dia de Manaus", async () => {
  const {app, events} = visitFixture();
  app.currentManausDayKey = () => "2026-12-26";
  await app.loadLifeDesign();
  assert.deepEqual(events, []);
  await app.loadLifeDesign({visit:true});
  await app.loadLifeDesign({visit:true});
  assert.deepEqual(events, ["reset","visit"]);
  app.currentManausDayKey = () => "2026-12-27";
  await app.loadLifeDesign({visit:true});
  assert.deepEqual(events, ["reset","visit","reset","visit"]);
});

test("toques repetidos durante a gravação não enviam outra conclusão", async () => {
  const {app, events} = visitFixture();
  let finish, start;
  const started = new Promise(resolve => { start = resolve; });
  app.db.completeQuest = id => {
    events.push(id);
    start();
    return new Promise(resolve => { finish = resolve; });
  };
  const first = app.loadLifeDesign({visit:true});
  await started;
  await app.loadLifeDesign({visit:true});
  finish({hero:{gold:7}});
  await first;
  assert.deepEqual(events, ["reset","visit"]);
});

test("erro ao abrir, troca de conta e missão ausente não geram recompensa", async () => {
  const {app, node, events} = visitFixture();
  app.db.getLifeGoals = async () => { throw Error("offline"); };
  await app.loadLifeDesign({visit:true});
  assert.match(node("#life-goals").innerHTML, /life-retry/);
  app.db.getLifeGoals = async () => { vm.runInContext('activeUserId = "other"', app); return []; };
  await app.loadLifeDesign({visit:true});
  app.db.getQuests = async () => [];
  await app.loadLifeDesign({visit:true});
  assert.deepEqual(events, ["reset"]);
});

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

test("cada meta aparece uma vez, logo abaixo da superior, com os detalhes ocultos", () => {
  const {app} = lifeDesign();
  const html = app.lifeTreeHtml(goals);
  assert.deepEqual(cardIds(html), ["a","b","c"]);
  assert.equal(html.match(/life-goal-children/g).length, 2);
  assert.match(html, /Aula &lt;1&gt;/);
  assert.doesNotMatch(html, /Praticar toda manhã|Educação|Editar meta|Excluir/);
  assert.match(app.lifeTreeHtml([]), /primeira meta/);
});

test("vínculos ausentes ou circulares não ocultam nem repetem cards", () => {
  const {app} = lifeDesign();
  const html = app.lifeTreeHtml([goals[0], {...goals[1], parent_id:"ausente"}, {...goals[2], parent_id:"c"}]);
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

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const app = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8").split("init().catch(")[0];

function fixture() {
  const nodes = {};
  const node = key => nodes[key] ??= { hidden: false, classList: {add(){},remove(){}}, dataset: {} };
  const modal = node("#quest-suggestion-modal");
  modal.open = false;
  modal.showModal = () => { modal.open = true; };
  modal.close = () => { modal.open = false; };
  const toggle = node("#daily-signal-enabled");
  const context = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: {querySelector: key => key === "dialog[open]" ? (modal.open ? modal : null) : node(key)},
    db: {setDailySuggestionsEnabled: async value => value},
    setTimeout(){}, clearTimeout(){}, console
  });
  vm.runInContext(app + '\nactiveUserId="player";currentHero={daily_suggestions_enabled:true};renderSuggestionSetting();', context);
  const suggestion = {status:"pending",first_open:true,suggested_on:context.currentManausDayKey(),
    name:"Primeiro minuto",description:"Ensaie.",quest_type:"side",practice_attribute:"carisma",minutes:10,reason:"Em foco · Webinar"};
  context.db.getDailyQuestSuggestion = async () => suggestion;
  const switchTo = async value => {
    toggle.checked = value;
    await context.toggleDailySuggestion({currentTarget:toggle});
  };
  return { context, node, modal, toggle, suggestion, switchTo };
}

test("sugestão pendente só reabre manualmente e aguarda outros avisos", async () => {
  const {context,node,modal,suggestion} = fixture();
  context.document.hidden = true;
  await context.checkQuestSuggestion();
  assert(!modal.open);
  context.document.hidden = false;
  context.showQueuedSuggestion();
  assert(modal.open);
  assert.equal(node("#suggestion-practice").textContent,"Carisma");
  assert.equal(node("#suggestion-duration").textContent,"10 min");
  assert.equal(node("#suggestion-reason").textContent,suggestion.reason);
  modal.close();
  suggestion.first_open = false;
  await context.checkQuestSuggestion();
  assert(!modal.open);
  assert(!node("#review-daily-signal").hidden);
  await context.checkQuestSuggestion(true);
  assert(modal.open);
  context.closeQuestSuggestion();
  suggestion.status = "dismissed";
  await context.checkQuestSuggestion();
  assert(!modal.open);
  assert(node("#review-daily-signal").hidden);
});

test("desligar cancela a consulta em curso e impede novas sugestões", async () => {
  const {context,modal,toggle,suggestion,switchTo} = fixture();
  let release, calls=0;
  context.db.getDailyQuestSuggestion = () => new Promise(resolve=>{ calls++; release=resolve; });
  const pending = context.checkQuestSuggestion();
  await switchTo(false);
  release(suggestion);
  await pending;
  await context.checkQuestSuggestion();
  assert.equal(calls,1);
  assert(!modal.open && !toggle.checked && !toggle.disabled);
  context.db.getDailyQuestSuggestion = async()=>suggestion;
  await switchTo(true);
  assert(modal.open && toggle.checked);
});

test("se o banco recusar a gravação, o controle volta à preferência anterior", async () => {
  const {context,toggle,switchTo} = fixture();
  context.db.setDailySuggestionsEnabled = async()=>{throw Error("offline");};
  await switchTo(false);
  assert(toggle.checked && !toggle.disabled);
});

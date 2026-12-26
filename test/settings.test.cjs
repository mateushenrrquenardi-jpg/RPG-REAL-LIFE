const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function settings(storage = new Map()) {
  const nodes = {};
  const node = key => nodes[key] ??= {classList:{toggle:(key,on)=>{ nodes[key]=on; }}};
  const app = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: {
      documentElement: {setAttribute:(k,v)=>{nodes[k]=v;},getAttribute:k=>nodes[k]},
      querySelector:node, querySelectorAll:key=>[node(key)],
    },
    localStorage:{getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val)},
  });
  vm.runInContext(read("app.js").split("init().catch(")[0]+"\ntoast = () => {};", app);
  app.initTheme();
  return {app,node,nodes};
}

test("modo claro sincroniza painel e Config, inclusive depois de recarregar",()=>{
  const storage = new Map();
  const {node,nodes}=settings(storage);
  const toggle=node("#btn-toggle-theme-config");
  assert.equal(toggle.checked,false);
  toggle.checked=true;
  toggle.onchange({currentTarget:toggle});
  assert.equal(nodes["data-theme"],"light");
  assert.equal(node(".theme-toggle-text").textContent,"ESCURO");
  const next=settings(storage);
  assert(next.node("#btn-toggle-theme-config").checked);
  next.node(".btn-theme-toggle").onclick({stopPropagation(){}});
  assert.equal(next.node("#btn-toggle-theme-config").checked,false);
  assert.equal(storage.get("rpg_theme"),"dark");
});

test("saldo e pontos começam ocultos, são independentes e ficam salvos por jogador",()=>{
  const storage = new Map();
  const {app,node,nodes}=settings(storage);
  app.loadPanelOptions("A");
  assert(node("#hero-balance").hidden);
  assert.equal(nodes["show-values"],false);
  const gold=node("#show-hero-gold"), values=node("#show-practice-values");
  gold.checked=true;
  gold.onchange();
  assert(!node("#hero-balance").hidden);
  assert.equal(nodes["show-values"],false);
  values.checked=true;
  values.onchange();
  const next=settings(storage);
  next.app.loadPanelOptions("A");
  assert(next.nodes["show-values"] && !next.node("#hero-balance").hidden);
  next.app.loadPanelOptions("B");
  assert(!next.nodes["show-values"] && next.node("#hero-balance").hidden);
});

test("Config mantém as quatro chaves, o atalho da loja e o reset recolhido",()=>{
  const section=read("index.html").split('id="tab-config"')[1].split('id="tab-boss"')[0];
  assert.equal(section.match(/role="switch"/g).length,4);
  assert.match(section,/id="btn-open-shop" aria-controls="tab-loja"/);
  assert.match(section,/<details id="reset-settings">[\s\S]*id="btn-reset-data"[\s\S]*<\/details>/);
});

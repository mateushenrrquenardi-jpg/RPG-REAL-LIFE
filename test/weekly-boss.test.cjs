const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
function create(extra={}) {
  const context = vm.createContext(extra);
  vm.runInContext(read("js/boss.js"), context);
  return context.WeeklyBoss;
}

test("treino do Devorador mantém a luta real e limita o golpe final", () => {
  const boss = create();
  const first = boss.training();
  let b = first;
  for (const [action,hp] of [["weak",90],["other",87],["feed",72]]) {
    b = boss.simulate(b, action);
    assert.equal(b.hp, hp);
  }
  for (let i=0; i<5; i++) b = boss.simulate(b,"feed");
  assert.equal(b.hp,0);
  assert.equal(b.hits[0].damage,12);
  assert.equal(boss.simulate(b,"expire"),b);
  assert.equal(boss.simulate(b,"weak"),b);
  assert.equal(first.hp,100);
  assert.equal(first.hits.length,0);
});

test("fuga encerra o treino e as cinco fraquezas têm sua própria batalha", () => {
  const boss = create();
  let b = boss.simulate(boss.training(),"expire");
  assert.equal(b.escaped,true);
  assert.equal(boss.simulate(b,"weak").hp,100);
  const keys = new Set();
  for(let i=0;i<5;i++) {
    b = boss.simulate(b,"next");
    assert.equal(b.hp,100);
    assert.equal(b.escaped,false);
    keys.add(b.weakness);
    if (b.weakness!=="inteligencia") assert.equal(boss.simulate(b,"feed").hp,100);
  }
  assert.equal(keys.size,5);
  assert.equal(b.weakness,"inteligencia");
});

test("botão à direita acende apenas na luta real ativa e ignora respostas antigas",async()=>{
  const buttons=read("index.html").split('<nav id="system-dock"')[1].split("</nav>")[0];
  assert.match(buttons,/btn-dock-life-design[\s\S]*btn-dock-home[\s\S]*btn-dock-boss/);
  const classes=new Set();
  const button={classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)},setAttribute(){}};
  const nodes={"#btn-dock-boss":button,"#boss-damage":{},"#dock-boss-label":{},"#hero-vitals":{}};
  let get;
  const boss=create({activeUserId:"u", $:s=>nodes[s], clearTimeout(){},setTimeout(){},
    db:{getWeeklyBoss:()=>get()}});
  const active={hp:100,week:"2026-12-20"};
  get=()=>active;
  await boss.sync("u",15);
  assert(classes.has("is-hostile"));
  let finish;
  get=()=>new Promise(r=>{finish=r;});
  const slow=boss.sync("u");
  get=()=>({...active,hp:0});
  await boss.sync("u");
  finish(active);
  await slow;
  assert(!classes.has("is-hostile"));
  assert(classes.has("is-won"));
  assert(boss.wonNow());
  get=()=>{throw new Error("offline")};
  await boss.sync("u");
  assert.equal(classes.size,0);
});

test("link antigo de treino passa pelo login e pelo bloqueio",()=>{
  const db=vm.runInNewContext(read("db.js")+"\ndb",{location:{search:"?treino=boss"},URLSearchParams,
    supabase:{createClient:()=>({})}});
  assert.equal(typeof db.getWeeklyBoss,"function");
  assert.equal(create().preview,undefined);
  assert.doesNotMatch(read("app.js"),/WeeklyBoss\.preview/);
  assert.match(read("index.html"),/id="btn-dock-boss"[^>]*disabled/);
});

test("nível 14 não consulta a arena, 15 libera Boss, 16 libera vida e derrota desliga o alerta",async()=>{
  const nodes={}, classes=new Set();
  const $=s=>nodes[s]??={replaceChildren(){},style:{},setAttribute(){},
    classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)}};
  let count=0, hp=null;
  const boss=create({activeUserId:"u",$,clearTimeout(){},setTimeout(){},
    db:{getWeeklyBoss:()=>{count++;return {week:"2026-12-20",hp:200,max_hp:420,hero_hp:hp,hero_max:180}}}});
  await boss.sync("u",14);
  assert.equal(count,0);
  assert.equal(boss.canEnter(),false);
  assert($("#btn-dock-boss").disabled);
  await boss.sync("u",15);
  assert(boss.canEnter());
  assert($("#hero-vitals").hidden);
  hp=175;
  await boss.sync("u",15);
  assert(!$("#hero-vitals").hidden);
  assert.equal($("#hero-hp-value").textContent,"175 / 180");
  hp=180;
  await boss.sync("u",16);
  assert(!$("#hero-vitals").hidden);
  assert.equal($("#hero-hp-value").textContent,"180 / 180");
  hp=0;
  await boss.sync("u");
  assert(!classes.has("is-hostile"));
  assert.equal($("#hero-hp-fill").style.width,"0%");
  boss.reset();
  assert(!boss.canEnter());
  assert($("#hero-vitals").hidden);
});

test("sequência 17 a 21 respeita os desbloqueios e a perda da luta após reviver",async()=>{
  const nodes={};
  const $=s=>nodes[s]??={replaceChildren(){},style:{},dataset:{},setAttribute(){},classList:{toggle(){}}};
  let response, phase;
  const boss=create({activeUserId:"u",$,clearInterval(){},setInterval(){},clearTimeout(){},setTimeout(){},
    escapeHtml:String,practiceNames:{forca:"Força"},BossArt:{play:(_canvas,_key,_still,p)=>{phase=p},stop(){}},
    db:{getWeeklyBoss:()=>response}});
  for(const level of [17,18,19,20,21]) {
    response={week:"2026-12-20",ends:"2026-12-27",hp:100,max_hp:500,hero_hp:100,hero_max:200,
      attacks:[],hits:[],gallery:[],weakness:"forca",reward:62,bonus:{power:1,armor:9,regen:2,prize:12,crit:8},
      items:[{code:"stone",title:"Pedra",cost:500}],specials:[{slot:1,title:"Caminhada",damage:40}],phase:level>=21?3:undefined};
    await boss.sync("u",level);
    if (level===17) boss.tab("boss");
    assert.equal($("#boss-bonuses").hidden,false);
    assert.equal($("#boss-specials").hidden,level<19);
    assert.equal($("#shop-survival").hidden,level<20);
    assert.equal($("#boss-shop").hidden,level<20);
    assert.equal(phase,level===21?3:undefined);
    assert.match($("#boss-gold").textContent,/62 Gold/);
  }
  response={...response,hero_hp:0,lost:true,death:{died:"2026-12-23",progress:["forca"]}};
  await boss.sync("u",21);
  assert.match($("#hero-recovery").innerHTML,/1\/3/);
  assert($("#boss-shop").hidden);
  response={...response,hero_hp:100,death:{...response.death,revived:"2026-12-24"}};
  await boss.sync("u",21);
  assert($("#hero-recovery").hidden);
  assert($("#boss-shop").hidden);
  assert.equal($("#boss-arena").dataset.result,"lost");
});

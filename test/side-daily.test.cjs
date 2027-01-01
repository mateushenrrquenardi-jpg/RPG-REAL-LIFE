const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("Side oferece apenas diárias manuais e mostra o vínculo no card", () => {
  const nodes = {};
  const node = key => nodes[key] ??= {style:{},value:""};
  const app = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document:{querySelector:node},
    quests:[
      {id:"a",nome:"Leitura",status:"concluida"},
      {id:"b",nome:"Evitar",avoid_next_on:"2027-01-01"},
      {id:"c",nome:"LIFE",life_design_daily:true},
      {id:"d",nome:"Água"},
      {id:"e",nome:"Medidor",tipo:"principal",goal_type:"medidor_diario",linked_daily_quest_id:"d"},
    ].map(q=>({tipo:"diaria",status:"ativa",...q})),
  });
  vm.runInContext(read("app.js").split("init().catch(")[0]+"\nloadedQuests=quests;",app);
  const html=read("index.html");
  for (const prefix of ["q","edit-q"]) {
    const field=node("#"+prefix+"-side-daily");
    assert(html.includes('id="'+prefix+'-side-daily"'));
    const sync=prefix==="q"?app.syncGoalFields:app.syncEditGoalFields;
    node("#"+prefix+"-tipo").value="side";
    sync();
    assert.equal(node("#"+prefix+"-side-link").hidden,false);
    app.populateLinkedDailySelect(field,"a",true);
    assert.match(field.innerHTML,/Leitura/);
    assert.doesNotMatch(field.innerHTML,/Evitar|LIFE|Água/);
    assert.equal(app.dailyLinkFromForm(prefix,"side"),"a");
    node("#"+prefix+"-tipo").value="diaria";
    sync();
    assert.equal(node("#"+prefix+"-side-link").hidden,true);
    assert.equal(app.dailyLinkFromForm(prefix,"diaria"),null);
    app.populateLinkedDailySelect(field,"",true);
    assert.equal(app.dailyLinkFromForm(prefix,"side"),null);
  }
  assert.match(app.questHtml({id:"s",tipo:"side",nome:"Capítulo",status:"ativa",linked_daily_quest_id:"a"}),/Diária: Leitura/);
});

test("save_quest recebe o vínculo na criação e permite removê-lo na edição",async()=>{
  const calls=[];
  const client={rpc:async(name,args)=>{calls.push([name,args.p_linked_daily_quest_id]);return {data:{id:"s"}};}};
  const db=vm.runInNewContext(read("db.js")+"\ndb",{supabase:{createClient:()=>client}});
  await db.addQuest("Teste","side","forca",7,null,"","a");
  await db.updateQuest("s",{nome:"Teste",tipo:"side",atributo:"forca",linkedDailyQuestId:"b"});
  await db.updateQuest("s",{nome:"Teste",tipo:"side",atributo:"forca",linkedDailyQuestId:null});
  assert.deepEqual(calls,[["save_quest","a"],["save_quest","b"],["save_quest",null]]);
});

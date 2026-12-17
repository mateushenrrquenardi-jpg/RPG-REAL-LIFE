const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("foto sobrevive a um navegador limpo e a restauração do padrão invalida caches antigos", async () => {
  const user = { id: "a", user_metadata: { custom_avatar: "https://example.com/antiga" } };
  const photo = "data:image/png;base64,AQID";
  let row = null, offline = false;
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(table) { assert.equal(table, "hero_avatars"); return this; },
    select(column) { assert.equal(column, "avatar"); return this; },
    eq(column, id) { assert.equal(column, "user_id"); assert.equal(id, user.id); return this; },
    maybeSingle: async () => offline ? { error: {} } : { data: row },
    async rpc(name, params) {
      assert.equal(name, "save_hero_avatar");
      if (offline) return { error: { message: "offline" } };
      row = { avatar: params.p_avatar };
      return {};
    },
  };
  function browser() {
    const cache = new Map();
    return vm.runInNewContext(read("db.js") + "\ndb", {
      supabase: { createClient: () => client },
      localStorage: { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) },
    });
  }
  const first = browser();
  assert.equal(await first.getAvatar(), user.user_metadata.custom_avatar);
  await first.setAvatar(photo);
  const second = browser();
  assert.equal(await second.getAvatar(), photo);
  offline = true;
  await assert.rejects(second.setAvatar(null), /offline/);
  assert.equal(await second.getAvatar(), photo);
  offline = false;
  await first.setAvatar(null);
  assert.equal(await second.getAvatar(), null);
  assert.equal(await browser().getAvatar(), null);
});

test("a primeira exibição aguarda o protocolo e o avatar, inclusive após novo login", async () => {
  assert.match(read("index.html"), /<html[^>]+data-starting/);
  const attrs = new Set(["data-starting"]);
  const app = { hidden: true }, auth = {}, avatar = {};
  const elements = { "#app-screen": app, "#auth-screen": auth, "#hero-mode": {}, "#hero-avatar": avatar };
  let quests, failed = false;
  const context = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: {
      documentElement: {
        setAttribute: key => attrs.add(key), removeAttribute: key => attrs.delete(key),
        hasAttribute: key => attrs.has(key),
        toggleAttribute: (key, on) => on ? attrs.add(key) : attrs.delete(key),
      },
      querySelector: selector => elements[selector] || null,
    },
    db: {
      resetDailies: async () => {},
      getQuests: () => quests,
      getAvatar: async () => "foto",
    },
    console: { error() {} },
    startupFailed: () => { failed = true; },
  });
  vm.runInContext(read("app.js").split("init().catch(")[0] +
    "\nloadHero = loadShop = checkQuestSuggestion = async () => {};", context);
  for (const active of [true, false]) {
    let resolveQuests;
    quests = new Promise(resolve => { resolveQuests = resolve; });
    const opening = context.boot({ user: { id: "a" } });
    assert.equal(attrs.has("data-starting"), true);
    assert.equal(app.hidden, true);
    resolveQuests([{ tipo: "principal", goal_type: active ? "protocolo" : "desafio", status: "ativa", goal_total: 14, goal_current: 2 }]);
    await opening;
    assert.equal(failed, false);
    assert.equal(attrs.has("data-starting"), false);
    assert.equal(attrs.has("data-protocol"), active);
    assert.equal(app.hidden, false);
    assert.equal(avatar.src, "foto");
    await context.boot(null);
    assert.equal(auth.hidden, false);
    assert.equal(attrs.has("data-protocol"), false);
    assert.match(avatar.src, /placeholder/);
  }
  context.db.getQuests = async () => { throw new Error("offline"); };
  await context.boot({ user: { id: "a" } });
  assert.equal(failed, true);
  assert.equal(attrs.has("data-starting"), true);
  assert.equal(app.hidden, true);
  await context.boot(null);
  assert.equal(attrs.has("data-starting"), false);
  assert.equal(auth.hidden, false);
});

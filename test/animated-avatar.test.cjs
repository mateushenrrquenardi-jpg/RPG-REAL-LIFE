const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function app() {
  const nodes = {};
  const context = vm.createContext({
    RPG_CONFIG: require("../js/constants.js"), RPG_RULES: require("../js/rules.js"),
    document: { querySelector: key => nodes[key] ??= { dataset: {} } },
    FileReader: class {
      readAsDataURL(file) { this.onload({ target: { result: file.src } }); }
    },
    Image: class { set src(value) { this.onload(); } },
  });
  vm.runInContext(read("app.js").split("init().catch(")[0], context);
  return { context, nodes };
}

test("GIF conserva os quadros sem passar pelo canvas e respeita o limite da URL", async () => {
  const { context } = app();
  const src = "data:image/gif;base64,R0lGODlh" + "A".repeat(524286 - 30);
  const file = { type: "image/gif", src, size: 393198 };
  assert.equal(await context.processImageFile(file), src);
  await assert.rejects(context.processImageFile({ ...file, size: 393199 }), /grande/);
  await assert.rejects(context.processImageFile({ ...file, src: "data:image/gif;base64,AAAA" }), /inválido/);
});

test("selecionar a cópia só muda a prévia até confirmar a gravação", async () => {
  const { context, nodes } = app();
  const original = "data:image/png;base64,AQID";
  const gif = "data:image/gif;base64,R0lGODlh";
  nodes["#hero-avatar"] = { src: gif };
  nodes["#avatar-modal"] = {
    showModal() { this.open = true; }, close() { this.open = false; },
  };
  let saved = null;
  context.db = {
    getOriginalAvatar: async () => original,
    setAvatar: async src => { saved = src; },
  };
  context.toast = () => {};
  await context.openAvatarModal();
  nodes["#btn-original-avatar"].onclick();
  assert.equal(nodes["#avatar-modal-preview"].src, original);
  assert.equal(nodes["#hero-avatar"].src, gif);
  assert.equal(saved, null);
  await context.saveAvatar();
  assert.equal(saved, original);
  assert.equal(nodes["#hero-avatar"].src, original);
  context.db.getOriginalAvatar = async () => null;
  await context.openAvatarModal();
  assert.equal(nodes["#btn-original-avatar"].hidden, true);
});

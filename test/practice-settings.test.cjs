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
    document: { querySelector: key => nodes[key] ??= { style: {}, closest: () => ({}) } },
  });
  vm.runInContext(read("app.js").split("init().catch(")[0], ctx);
  return { ctx, nodes };
}

const gains = { forca: 5, magia: 4, inteligencia: 4, carisma: 5, masculinidade: 5 };
test("as cinco barras e os dois formulários usam os mesmos atributos", () => {
  const html = read("index.html");
  for (const key of Object.keys(gains)) {
    assert.ok(html.includes('id="practice-' + key + '-fill"'));
    for (const id of ["q-practice-atrib", "edit-q-practice-atrib"]) {
      const select = html.split('id="' + id + '"')[1].split("</select>")[0];
      assert.ok(select.includes('value="' + key + '"'));
    }
  }
});

test("detalhes usam os ganhos configurados para qualquer tipo de missão", () => {
  const { ctx, nodes } = screen();
  ctx.renderPractice({ gains, masculinidade: 16 });
  assert.equal(nodes["#practice-masculinidade-fill"].style.width, "16%");
  assert.equal(nodes["#practice-forca-fill"].style.width, "0%");
  for (const tipo of ["principal", "diaria", "side"]) {
    for (const [practice_attribute, gain] of Object.entries(gains)) {
      const quest = { tipo, practice_attribute };
      assert.ok(ctx.questRewardText(quest).endsWith("+" + gain + " " + ctx.practiceName(quest)));
    }
  }
  ctx.renderPractice({ gains: { ...gains, masculinidade: 7 } });
  assert.equal(ctx.questRewardText({ tipo: "diaria", practice_attribute: "masculinidade" }), "+10 EXP · +7 GOLD · +7 Masculinidade");
  assert.equal(ctx.questRewardText({ tipo: "diaria", practice_attribute: null }), "+10 EXP · +7 GOLD");
});

test("uma edição recusada mantém o formulário aberto e não muda as barras", async () => {
  const { ctx, nodes } = screen();
  const before = { gains, magia: 12 };
  ctx.renderPractice(before);
  const elements = {};
  for (const key of Object.keys(gains)) {
    elements[key] = { valueAsNumber: 0 };
    elements["gain_" + key] = { valueAsNumber: gains[key] };
  }
  const button = { dataset: {} };
  const form = { elements, querySelector: () => button };
  ctx.db = { savePracticeSettings: async (state, values, config) => {
    assert.equal(state, before);
    assert.equal(values.magia, 0);
    assert.equal(config.inteligencia, 4);
    throw Error("Os atributos mudaram.");
  } };
  await ctx.savePracticeEditor({ currentTarget: form, preventDefault() {} }, before, null);
  assert.equal(nodes["#practice-error"].textContent, "Os atributos mudaram.");
  assert.equal(nodes["#practice-magia-fill"].style.width, "12%");
  assert.equal(button.disabled, false);
});

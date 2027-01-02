const { TITLES, ROUTINE_LEVELS, SHOP_PRODUCTS, SHOP_CATEGORIES } = RPG_CONFIG;
const { progressPercent, formatSuccessfulWeeks } = RPG_RULES;
const $ = (selector) => document.querySelector(selector);
const titleFor = (level) => TITLES.reduce((current, [minimum, title]) => Number(level) >= minimum ? title : current, "Iniciante");
const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
let loadedQuests = [];
let pendingAvatarData = null;
let avatarSelection = 0;
let currentProgressQuest = null;
let currentHero = null;
const practiceNames = { forca: "Força", magia: "Magia", inteligencia: "Inteligência", carisma: "Carisma", masculinidade: "Masculinidade" };
let practiceGains = {};
let activeUserId = null;
let currentQuestSuggestion = null;
let suggestionRequest = 0;
let suggestionQueued = false;
let savingSuggestionSetting = false;
let currentQuestDetail = null;
let lastDockScrollY = 0;

function toast(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3500);
}

function busy(button, active, text = "Salvando...") {
  if (!button) return;
  if (active) {
    button.dataset.label = button.textContent;
    button.textContent = text;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
    button.disabled = false;
  }
}

function isDayGoal(type) {
  return type === "protocolo" || type === "desafio";
}

function updateProtocolMode(quests) {
  const active = quests.some(q => q.tipo === "principal" && q.goal_type === "protocolo" &&
    q.status === "ativa" && Number(q.goal_current ?? 0) < Number(q.goal_total));
  document.documentElement.toggleAttribute("data-protocol", active);
  $("#hero-mode").textContent = active ? "Protocolo ativo" : "RPG Real Life";
}

function setAppVisible(signedIn) {
  if (!signedIn) updateProtocolMode([]);
  const authScreen = $("#auth-screen");
  const appScreen = $("#app-screen");
  if (authScreen) authScreen.hidden = signedIn;
  if (appScreen) appScreen.hidden = !signedIn;
}

async function loadHero() {
  const userId = activeUserId;
  const [hero, practiceAttributes] = await Promise.all([
    db.getHero(),
    db.getPracticeAttributes().catch(() => null),
  ]);
  if (userId !== activeUserId) return;
  currentHero = hero;
  if (!savingSuggestionSetting) {
    if (hero.daily_suggestions_enabled === false && currentQuestSuggestion) closeQuestSuggestion();
    renderSuggestionSetting();
  }
  const exp = Number(hero.exp_atual), need = Number(hero.exp_necessaria);
  const expFill = $("#exp-fill");
  const expVal = $("#exp-val");
  if (expFill) expFill.style.width = `${Math.max(0, Math.min(100, Math.round((exp / need) * 100)))}%`;
  if (expVal) expVal.textContent = `${exp} / ${need}`;

  const heroClass = $("#hero-class");
  if (heroClass) heroClass.textContent = `// ${titleFor(hero.nivel).toUpperCase()} - NV.${hero.nivel}`;

  const gold = Number(hero.gold != null ? hero.gold : 0);
  const heroGold = $("#hero-gold");
  if (heroGold) heroGold.textContent = gold;
  const shopGold = $("#shop-gold");
  if (shopGold) shopGold.textContent = gold;

  renderPractice(practiceAttributes);
  updateLifeDesignAccess();
  await globalThis.WeeklyBoss?.sync(userId, Number(hero.nivel));
}

function renderPractice(practiceAttributes) {
  const practice = practiceAttributes || {};
  practiceGains = practice.gains || {};
  $(".practice-attributes").hidden = !practiceAttributes;
  for (const selector of ["#q-practice-atrib", "#edit-q-practice-atrib"]) {
    $(selector).disabled = !practiceAttributes;
    $(selector).closest("label").hidden = !practiceAttributes;
  }
  Object.keys(practiceNames).forEach((attribute) => {
    const value = Math.max(0, Math.min(100, Number(practice[attribute] || 0)));
    const valueEl = $(`#practice-${attribute}-value`);
    const fillEl = $(`#practice-${attribute}-fill`);
    if (valueEl) valueEl.textContent = value;
    if (fillEl) fillEl.style.width = `${value}%`;
  });
}

async function openPracticeEditor() {
  const button = $("#btn-edit-practice");
  const userId = activeUserId;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  try {
    const before = await db.getPracticeAttributes();
    if (userId !== activeUserId) return;
    renderPractice(before);
    const modal = $("#practice-modal");
    const form = $("#practice-form");
    $("#practice-error").textContent = "";
    $("#practice-fields").innerHTML = Object.entries(practiceNames).map(([key, name]) => `
      <span>${name}</span>
      <input aria-label="Saldo de ${name}" name="${key}" type="number" inputmode="numeric" min="0" max="100" required value="${Number(before[key])}">
      <input aria-label="Ganho de ${name}" name="gain_${key}" type="number" inputmode="numeric" min="1" max="100" required value="${Number(before.gains[key])}">
    `).join("");
    form.onsubmit = (event) => savePracticeEditor(event, before, userId);
    modal.showModal();
  } catch (error) {
    toast(error.message || "Não foi possível carregar os atributos.");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

async function savePracticeEditor(event, before, userId) {
  const form = event.currentTarget;
  const modal = $("#practice-modal");
  event.preventDefault();
  if (userId !== activeUserId) return modal.close();
  const values = {}, gains = {};
  for (const key of Object.keys(practiceNames)) {
    values[key] = form.elements[key].valueAsNumber;
    gains[key] = form.elements["gain_" + key].valueAsNumber;
  }
  const submit = form.querySelector("button[type=submit]");
  busy(submit, true);
  try {
    const saved = await db.savePracticeSettings(before, values, gains);
    if (userId !== activeUserId) return;
    renderPractice(saved);
    modal.close();
    toast("Atributos atualizados.");
  } catch (error) {
    $("#practice-error").textContent = error.message || "Não foi possível salvar os atributos.";
  } finally {
    busy(submit, false);
  }
}

function renderAvatar(avatar) {
  const defaultAvatar = "assets/avatar-placeholder.svg?v=20260921-1";
  const currentAvatarSrc = avatar || defaultAvatar;
  const configAvatar = $("#config-avatar");
  if (configAvatar) configAvatar.src = currentAvatarSrc;
  const heroAvatar = $("#hero-avatar");
  if (heroAvatar) {
    heroAvatar.src = currentAvatarSrc;
    heroAvatar.alt = avatar ? "Avatar de Mateus" : "Avatar padrão do herói";
  }
  const preview = $("#avatar-modal-preview");
  if (preview) {
    preview.src = currentAvatarSrc;
    preview.alt = avatar ? "Preview do avatar de Mateus" : "Preview do avatar padrão";
  }
}

function formatGold(value) { return Number(value || 0).toLocaleString("pt-BR"); }

function profileMetric(label, value, detail = "") {
  return `<article class="profile-metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</article>`;
}

function renderProfilePanel(hero, overview, history, goldHistory) {
  const summary = $("#profile-summary");
  if (summary) summary.innerHTML = `
    <div class="profile-identity"><span class="system-label">// REGISTRO DE JORNADA</span><h1>NV. ${hero.nivel} · ${escapeHtml(titleFor(hero.nivel))}</h1><p>Seu estado atual, conquistas acumuladas e histórico de evolução.</p></div>
    <div class="profile-metrics">
      ${profileMetric("GOLD ATUAL", `${formatGold(hero.gold)} GOLD`, "Saldo disponível")}
      ${profileMetric("GOLD RECEBIDO", `${formatGold(overview.gold_earned)} GOLD`, "Registrado no extrato")}
      ${profileMetric("ATIVIDADES", overview.completed_activity_count, "Conclusões registradas")}
      ${profileMetric("QUESTS FINALIZADAS", overview.completed_quest_count, "Metas encerradas")}
      ${profileMetric("LIVROS LIDOS", overview.books_read, "Metas de leitura concluídas")}
      ${profileMetric("CURSOS CONCLUÍDOS", overview.courses_completed, "Metas de curso concluídas")}
      ${profileMetric("TREINOS CONCLUÍDOS", overview.workout_goals_completed || 0, "Metas mensais concluídas")}
      ${profileMetric("COMPRAS PLANEJADAS", overview.purchase_goals_completed, "Metas de compra concluídas")}
      ${profileMetric("PROTOCOLOS CONCLUÍDOS", overview.protocol_goals_completed || 0, "Desafios de dias concluídos")}
    </div>`;
  const timeline = [...history.map((item) => ({ date: item.created_at, title: item.acao, type: "Atividade", detail: `+${item.exp_ganho} EXP` })), ...goldHistory.map((item) => ({ date: item.created_at, title: item.description || item.origin || "Movimentação GOLD", type: item.transaction_type === "debit" ? "Resgate" : "GOLD", detail: `${item.transaction_type === "debit" ? "-" : "+"}${formatGold(item.amount)} GOLD · saldo ${formatGold(item.balance_after)}` }))].sort((a, b) => new Date(b.date) - new Date(a.date));
  const timelineEl = $("#profile-timeline");
  if (timelineEl) timelineEl.innerHTML = timeline.length ? timeline.slice(0, 12).map((item) => `<article class="history-item profile-timeline-item"><div class="history-title">${escapeHtml(item.title)}</div><div class="history-meta"><span class="badge">${escapeHtml(item.type)}</span><span class="badge">${escapeHtml(item.detail)}</span><span class="badge">${escapeHtml(formatDate(item.date))}</span></div></article>`).join("") : `<p class="state-text">Sua linha do tempo aparecerá quando concluir a primeira atividade.</p>`;
}

const HORIZON_LABELS = { vida: "Meta de Vida", "10_anos": "10 Anos", "5_anos": "5 Anos", "1_ano": "1 Ano", submeta: "Submeta" };
const AREA_LABELS = { saude: "Saúde", carreira: "Carreira", financeiro: "Financeiro", pessoal: "Pessoal", relacionamento: "Relacionamento", espiritual: "Espiritual", lazer: "Lazer", educacao: "Educação" };
const STATUS_LABELS = { ativo: "Ativo", pausado: "Pausado", concluido: "Concluído" };
let loadedLifeGoals = [];
let lifeQuestNames = new Map();
let lifeRequest = 0;
const nextHorizon = { vida: "10_anos", "10_anos": "5_anos", "5_anos": "1_ano", "1_ano": "submeta" };

function lifeGoalCardHtml(goal, dependentCount = null) {
  const horizon = HORIZON_LABELS[goal.horizon] || goal.horizon;
  const status = STATUS_LABELS[goal.status] || goal.status;
  const area = AREA_LABELS[goal.area];
  const inOverview = dependentCount !== null;
  const dependentLabel = goal.horizon === "1_ano" ? "submeta" : "dependente";
  const summary = dependentCount ? dependentCount + " " + dependentLabel + (dependentCount === 1 ? "" : "s") : "";
  const label = [horizon, goal.nome, inOverview && area, status, summary].filter(Boolean).join(" · ");
  return `<button type="button" class="life-goal-card" data-action="life-details" data-id="${escapeHtml(goal.id)}"
    data-status="${escapeHtml(goal.status)}" aria-haspopup="dialog" aria-label="${escapeHtml(label)}">
    <span class="life-status" aria-hidden="true"></span>
    <span class="life-goal-copy">
      ${inOverview ? "" : `<small>${escapeHtml(horizon)}</small>`}
      <strong>${escapeHtml(goal.nome)}</strong>
      ${inOverview ? `<span class="life-card-meta">
        ${area ? `<span class="badge">${escapeHtml(area)}</span>` : ""}
        <span class="life-state">${escapeHtml(status)}</span>
        ${summary ? `<span class="life-count">${summary}</span>` : ""}
      </span>` : ""}
    </span>
  </button>`;
}

function lifeSectionsHtml(goals) {
  const counts = new Map();
  for (const goal of goals) {
    if (goal.parent_id) counts.set(goal.parent_id, (counts.get(goal.parent_id) || 0) + 1);
  }
  return Object.entries(HORIZON_LABELS).map(([horizon, label]) => {
    const items = goals.filter(goal => goal.horizon === horizon);
    const title = horizon === "submeta" ? "Submetas" : label;
    const isLife = horizon === "vida";
    const add = isLife ? "Definir" : "+ Adicionar";
    return `<section class="panel life-section" aria-labelledby="life-title-${horizon}">
      <header class="panel-header">
        <div>
          ${isLife ? '<span class="system-label">// Life Design</span>' : ""}
          <h2 id="life-title-${horizon}">${title}</h2>
        </div>
        ${isLife && items.length ? "" : `<button type="button" class="btn btn-ghost" data-action="life-add"
          data-horizon="${horizon}" aria-label="${add} · ${title}" aria-haspopup="dialog">${add}</button>`}
      </header>
      ${items.length ? `<ul class="life-goal-list">${items.map(goal =>
        `<li>${lifeGoalCardHtml(goal, counts.get(goal.id) || 0)}</li>`).join("")}</ul>` : ""}
    </section>`;
  }).join("");
}

function openLifeDetails(id) {
  const goal = loadedLifeGoals.find(g => g.id === id);
  if (!goal) return;
  const modal = $("#life-details");
  const parent = loadedLifeGoals.find(g => g.id === goal.parent_id);
  const children = loadedLifeGoals.filter(g => g.parent_id === id);
  const quest = lifeQuestNames.get(goal.linked_quest_id);
  modal.dataset.id = id;
  $("#life-detail-horizon").textContent = HORIZON_LABELS[goal.horizon];
  $("#life-detail-name").textContent = goal.nome;
  $("#life-detail-meta").innerHTML = [AREA_LABELS[goal.area], STATUS_LABELS[goal.status]]
    .filter(Boolean).map(label => `<span class="badge">${escapeHtml(label)}</span>`).join("");
  $("#life-detail-description").textContent = goal.descricao || "";
  $("#life-detail-description").hidden = !goal.descricao;
  $("#life-detail-links").innerHTML = [
    quest ? `<section><h3>Missão vinculada</h3><p>${escapeHtml(quest)}</p></section>` : "",
    parent ? `<section><h3>Meta superior</h3>${lifeGoalCardHtml(parent)}</section>` : "",
    children.length ? `<section><h3>${goal.horizon === "1_ano" ? "Submetas" : "Metas dependentes"}</h3>${children.map(child => lifeGoalCardHtml(child)).join("")}</section>` : ""
  ].join("");
  const next = nextHorizon[goal.horizon];
  const add = $("#life-add-child");
  add.hidden = !next;
  if (next) add.textContent = next === "submeta" ? "+ Submeta" : "+ Meta de " + HORIZON_LABELS[next].toLowerCase();
  if (!modal.open) modal.showModal();
  else $("#life-detail-name").focus({preventScroll:true});
  modal.scrollTop = 0;
}

const pendingLifeVisits = new Set();

async function loadLifeDesign({ visit = false } = {}) {
  const request = ++lifeRequest;
  const owner = activeUserId;
  const list = $("#life-goals");
  list.innerHTML = '<p class="state-text">Carregando metas…</p>';
  try {
    if (visit) await syncDay();
    if (owner !== activeUserId || request !== lifeRequest) return;
    const [goals, quests] = await Promise.all([db.getLifeGoals(), db.getQuests()]);
    if (owner !== activeUserId || request !== lifeRequest) return;
    loadedLifeGoals = goals;
    lifeQuestNames = new Map(quests.map(q => [q.id, q.nome]));
    list.innerHTML = lifeSectionsHtml(goals);
    if (visit && owner) {
      const daily = quests.find(q => isLifeDaily(q) && q.status === "ativa");
      if (daily && !pendingLifeVisits.has(daily.id)) {
        pendingLifeVisits.add(daily.id);
        try {
          await completeQuest(daily.id, null, daily);
        } finally {
          pendingLifeVisits.delete(daily.id);
        }
      }
    }
  } catch (error) {
    if (owner !== activeUserId || request !== lifeRequest) return;
    list.innerHTML = '<button type="button" class="btn btn-ghost" data-action="life-retry">Tentar novamente</button>';
    toast(error.message || "Não foi possível carregar suas metas.");
  }
}

function populateLifeGoalForm(goal, allQuests) {
  const horizonSelect = $("#lg-horizon");
  const parentSelect = $("#lg-parent");
  const questSelect = $("#lg-quest");

  parentSelect.innerHTML = '<option value="">— Nenhuma —</option>';
  loadedLifeGoals.forEach((g) => {
    if (goal && String(g.id) === String(goal.id)) return;
    parentSelect.innerHTML += `<option value="${g.id}" data-horizon="${g.horizon}">${escapeHtml(HORIZON_LABELS[g.horizon] || g.horizon)}: ${escapeHtml(g.nome)}</option>`;
  });

  questSelect.innerHTML = '<option value="">— Nenhuma —</option>';
  allQuests.filter((q) => q.tipo === "principal").forEach((q) => {
    questSelect.innerHTML += `<option value="${q.id}">${escapeHtml(q.nome)}</option>`;
  });

  if (goal) {
    $("#lg-id").value = goal.id || "";
    $("#lg-nome").value = goal.nome || "";
    $("#lg-descricao").value = goal.descricao || "";
    $("#lg-horizon").value = goal.horizon || "1_ano";
    $("#lg-area").value = goal.area || "";
    $("#lg-parent").value = goal.parent_id || "";
    $("#lg-status").value = goal.status || "ativo";
    $("#lg-quest").value = goal.linked_quest_id || "";
    $("#life-goal-modal-title").textContent = "Editar Meta";
  } else {
    $("#lg-id").value = "";
    $("#lg-nome").value = "";
    $("#lg-descricao").value = "";
    $("#lg-horizon").value = "1_ano";
    $("#lg-area").value = "";
    $("#lg-parent").value = "";
    $("#lg-status").value = "ativo";
    $("#lg-quest").value = "";
    $("#life-goal-modal-title").textContent = "Nova Meta";
  }
}

async function openLifeGoalModal(goalId, defaultHorizon, parentId = null) {
  const modal = $("#life-goal-modal");
  if (!modal) return;
  try {
    const quests = await db.getQuests();
    if (goalId) {
      const goal = loadedLifeGoals.find((g) => String(g.id) === String(goalId));
      if (!goal) return toast("Meta não encontrada.");
      populateLifeGoalForm(goal, quests);
    } else {
      populateLifeGoalForm(null, quests);
      if (defaultHorizon) $("#lg-horizon").value = defaultHorizon;
      if (parentId) $("#lg-parent").value = parentId;
    }
    if ($("#life-details").open) $("#life-details").close();
    if (modal.showModal) modal.showModal(); else modal.setAttribute("open", "");
  } catch (error) { toast(error.message || "Erro ao abrir formulário."); }
}

async function handleLifeGoalSubmit(event) {
  event.preventDefault();
  const id = $("#lg-id").value || null;
  const nome = $("#lg-nome").value.trim();
  const descricao = $("#lg-descricao").value.trim();
  const horizon = $("#lg-horizon").value;
  const area = $("#lg-area").value || null;
  const parentId = $("#lg-parent").value || null;
  const status = $("#lg-status").value;
  const linkedQuestId = $("#lg-quest").value || null;

  if (!nome) return toast("Informe o nome da meta.");

  try {
    await db.saveLifeGoal({ id, nome, descricao, horizon, area, parentId, status, linkedQuestId, sortOrder: 0 });
    const modal = $("#life-goal-modal");
    if (modal && modal.close) modal.close(); else if (modal) modal.removeAttribute("open");
    toast(id ? "Meta atualizada!" : "Meta criada!");
    await loadLifeDesign();
  } catch (error) { toast(error.message || "Erro ao salvar meta."); }
}

async function handleLifeGoalDelete(id) {
  const goal = loadedLifeGoals.find((g) => String(g.id) === String(id));
  if (!goal) return toast("Meta não encontrada.");
  if (!confirm(`Deletar "${goal.nome}"?${goal.horizon === "vida" ? " Esta é sua Meta de Vida." : ""}`)) return;
  try {
    await db.deleteLifeGoal(id);
    $("#life-details").close();
    toast("Meta deletada.");
    await loadLifeDesign();
  } catch (error) { toast(error.message || "Erro ao deletar meta."); }
}

async function openProfilePanel() {
  showTab("profile");
  const summary = $("#profile-summary"), timeline = $("#profile-timeline");
  if (summary) summary.innerHTML = `<p class="state-text">Carregando dados do herói...</p>`;
  if (timeline) timeline.innerHTML = `<p class="state-text">Carregando histórico...</p>`;
  try {
    const [hero, overview, history, goldHistory] = await Promise.all([
      db.getHero(), db.getHeroOverview(), db.getHistorico(12), db.getGoldHistory(12),
    ]);
    renderProfilePanel(hero, overview, history, goldHistory);
  } catch (error) { toast(error.message || "Não foi possível carregar o painel do herói."); }
}

function suggestionTypeLabel(type) {
  if (type === "principal") return "Missão Principal";
  if (type === "diaria") return "Rotina Diária";
  return "Side Quest";
}

function renderSuggestionSetting() {
  const toggle = $("#daily-signal-enabled");
  if (!toggle) return;
  toggle.disabled = savingSuggestionSetting || !currentHero;
  if (!savingSuggestionSetting) toggle.checked = currentHero?.daily_suggestions_enabled !== false;
  $("#daily-signal-state").textContent = savingSuggestionSetting ? "Salvando preferência…" :
    toggle.checked ? "Na primeira abertura do dia, pelo horário de Manaus." :
      "Desativada para esta conta.";
  $("#review-daily-signal").hidden = savingSuggestionSetting || !toggle.checked || !currentQuestSuggestion;
}

function closeQuestSuggestion() {
  suggestionRequest++;
  suggestionQueued = false;
  currentQuestSuggestion = null;
  const modal = $("#quest-suggestion-modal");
  if (modal?.open) modal.close();
  renderSuggestionSetting();
}

function showQueuedSuggestion() {
  const suggestion = currentQuestSuggestion;
  if (!suggestionQueued || !suggestion || document.hidden || document.querySelector("dialog[open]")) return;
  if (suggestion.suggested_on !== currentManausDayKey() || currentHero?.daily_suggestions_enabled === false) {
    closeQuestSuggestion();
    return;
  }
  suggestionQueued = false;
  $("#suggestion-name").textContent = suggestion.name;
  $("#suggestion-description").textContent = suggestion.description;
  $("#suggestion-type").textContent = suggestionTypeLabel(suggestion.quest_type);
  for (const [id, value] of [
    ["reason", suggestion.reason],
    ["duration", suggestion.minutes && suggestion.minutes + " min"],
    ["practice", practiceNames[suggestion.practice_attribute]],
  ]) {
    const el = $("#suggestion-" + id);
    el.textContent = value || "";
    el.hidden = !value;
  }
  $("#quest-suggestion-modal").showModal();
}

async function checkQuestSuggestion(review = false) {
  if (!activeUserId || savingSuggestionSetting || currentHero?.daily_suggestions_enabled === false) return;
  const request = ++suggestionRequest;
  try {
    const suggestion = await db.getDailyQuestSuggestion();
    if (request !== suggestionRequest || currentHero?.daily_suggestions_enabled === false) return;
    if (!suggestion || suggestion.status !== "pending") {
      closeQuestSuggestion();
      if (review) toast("Não há sugestão pendente para hoje.");
      return;
    }
    currentQuestSuggestion = suggestion;
    renderSuggestionSetting();
    suggestionQueued = review || suggestion.first_open;
    showQueuedSuggestion();
  } catch (error) {
    console.warn("Não foi possível carregar a proposta diária.", error);
    if (review) toast("Não foi possível abrir a sugestão. Tente de novo.");
  }
}

async function toggleDailySuggestion(event) {
  if (savingSuggestionSetting || !currentHero || !activeUserId) return;
  const userId = activeUserId;
  const enabled = event.currentTarget.checked;
  savingSuggestionSetting = true;
  suggestionRequest++;
  renderSuggestionSetting();
  try {
    const saved = await db.setDailySuggestionsEnabled(enabled);
    if (activeUserId !== userId) return;
    currentHero.daily_suggestions_enabled = saved;
    if (!saved) closeQuestSuggestion();
  } catch (error) {
    if (activeUserId === userId) toast("Não foi possível salvar a preferência. Tente novamente.");
    return;
  } finally {
    if (activeUserId === userId) {
      savingSuggestionSetting = false;
      renderSuggestionSetting();
    }
  }
  if (enabled) await checkQuestSuggestion();
}

async function acceptQuestSuggestion(event) {
  if (!currentQuestSuggestion) return;
  const button = event.currentTarget;
  busy(button, true, "Adotando...");
  try {
    const suggestionName = currentQuestSuggestion.name;
    await db.acceptQuestSuggestion(currentQuestSuggestion.id);
    closeQuestSuggestion();
    await refresh();
    toast("Quest opcional adicionada: " + suggestionName + ".");
  } catch (error) {
    toast(error.message || "Não foi possível adicionar esta quest.");
  } finally {
    busy(button, false);
  }
}

async function dismissQuestSuggestion(event) {
  if (!currentQuestSuggestion) return;
  const button = event.currentTarget;
  busy(button, true, "Dispensando...");
  try {
    await db.dismissQuestSuggestion(currentQuestSuggestion.id);
    closeQuestSuggestion();
    toast("Proposta dispensada. Um novo sinal chegará amanhã.");
  } catch (error) {
    toast(error.message || "Não foi possível dispensar esta proposta.");
  } finally {
    busy(button, false);
  }
}

function rarityClass(rarity) { return `rarity-${String(rarity || "Common").toLowerCase()}`; }
function rewardCardHtml(reward, { custom = false } = {}) {
  const gold = Number(currentHero?.gold || 0), price = Number(reward.price ?? reward.gold_price), realValue = reward.realValue ?? reward.real_value;
  const pct = progressPercent(gold, price), canBuy = gold >= price;
  const realText = realValue != null ? `<span class="badge">LIMITE: R$ ${formatReais(realValue)}</span>` : "";
  return `<article class="reward-card"><div class="reward-card-top"><div><div class="reward-name">${escapeHtml(reward.name)}</div><div class="reward-code">// ${escapeHtml(reward.code || "Custom Contract")}</div></div><span class="badge ${rarityClass(reward.rarity)}">${escapeHtml(reward.rarity || "Common")}</span></div><p class="reward-description">${escapeHtml(reward.description || "Recompensa personalizada.")}</p><div class="reward-detail-row"><span class="badge">${escapeHtml(reward.category || "Custom")}</span>${realText}<span class="badge reward-price">${formatGold(price)} GOLD</span></div>${custom ? `<div class="goal-card shop-progress"><div class="goal-top"><span class="goal-rank">Progresso do contrato</span><span>${formatGold(Math.min(gold, price))}/${formatGold(price)} GOLD · ${pct}%</span></div><div class="goal-track"><div class="goal-fill" style="width:${pct}%"></div></div></div>` : ""}<div class="reward-detail-row"><button class="btn reward-buy" type="button" data-action="redeem" data-product-id="${escapeHtml(reward.id || "")}" data-custom-id="${custom ? escapeHtml(reward.id) : ""}" ${canBuy ? "" : "disabled"}>${canBuy ? "Resgatar recompensa" : `Faltam ${formatGold(price - gold)} GOLD`}</button>${custom ? `<button class="btn btn-delete" type="button" data-action="delete-custom-reward" data-custom-id="${escapeHtml(reward.id)}" aria-label="Remover contrato">X</button>` : ""}</div></article>`;
}
function renderGoldHistory(rows) {
  const list = $("#gold-history-list"), filter = $("#gold-history-filter")?.value || "all", filtered = filter === "all" ? rows : rows.filter((item) => item.transaction_type === filter);
  if (list) list.innerHTML = filtered.length ? filtered.slice(0, 50).map((item) => `<article class="history-item"><div class="history-title">${escapeHtml(item.description || item.origin || "Movimentação GOLD")}</div><div class="history-meta"><span class="badge ${item.transaction_type === "credit" ? "gold-credit" : "gold-debit"}">${item.transaction_type === "credit" ? "+" : "-"}${formatGold(item.amount)} GOLD</span><span class="badge">${escapeHtml(item.origin || "Sistema")}</span><span class="badge">SALDO: ${formatGold(item.balance_after)}</span><span class="badge">${escapeHtml(formatDate(item.created_at))}</span></div></article>`).join("") : `<p class="state-text">Nenhuma movimentação neste filtro.</p>`;
}
function renderShop(products, customRewards, transactions) {
  const categories = $("#shop-categories"), customList = $("#custom-rewards-list");
  if (categories) categories.innerHTML = SHOP_CATEGORIES.map((category) => { const items = products.filter((product) => product.category === category); return `<section><h3 class="shop-category-title">${category}<small>${items.length} recompensas</small></h3><div class="shop-grid">${items.map((product) => rewardCardHtml(product)).join("")}</div></section>`; }).join("");
  if (customList) customList.innerHTML = customRewards.length ? customRewards.map((reward) => rewardCardHtml(reward, { custom: true })).join("") : `<p class="state-text">Nenhum contrato personalizado ativo.</p>`;
  renderGoldHistory(transactions);
}
async function loadShop() {
  const userId = activeUserId;
  try {
    const [customRewards, transactions] = await Promise.all([db.getCustomRewards(), db.getGoldHistory(50)]);
    if (userId === activeUserId) renderShop(SHOP_PRODUCTS, customRewards, transactions);
  } catch (error) {
    if (userId === activeUserId) toast(error.message || "Erro ao carregar a loja.");
  }
}
async function redeemShopReward(button) {
  const customId = button.dataset.customId, product = customId ? (await db.getCustomRewards()).find((item) => String(item.id) === String(customId)) : SHOP_PRODUCTS.find((item) => item.id === button.dataset.productId);
  if (!product) return toast("Recompensa não encontrada.");
  const price = Number(product.price ?? product.gold_price), name = product.name;
  if (!confirm(`Resgatar “${name}” por ${formatGold(price)} GOLD?`)) return;
  busy(button, true, "Resgatando...");
  try { const result = await db.redeemReward({ name, category: product.category || "Custom", goldPrice: price, description: product.description, realValue: product.realValue ?? product.real_value, rarity: product.rarity, customRewardId: customId || null }); await loadHero(); await loadShop(); toast(`${name} resgatado. Saldo atual: ${formatGold(result.gold)} GOLD.`); } catch (error) { toast(error.message || "Não foi possível resgatar a recompensa."); } finally { busy(button, false); }
}
async function createCustomReward(event) {
  const form = event.currentTarget;
  event.preventDefault(); const button = event.submitter || $("#custom-reward-form button[type=submit]"), name = $("#custom-reward-name").value.trim(), description = $("#custom-reward-description").value.trim(), rawPrice = $("#custom-reward-gold-price").value, rawRealValue = $("#custom-reward-real-value").value, goldPrice = Number(rawPrice), realValue = rawRealValue === "" ? null : Number(rawRealValue);
  if (!name || !rawPrice || !Number.isInteger(goldPrice) || goldPrice <= 0) return toast("Informe nome e um preço inteiro em GOLD maior que zero.");
  if (realValue != null && (!Number.isFinite(realValue) || realValue < 0)) return toast("Informe um valor real estimado válido.");
  busy(button, true);
  try {
    await db.addCustomReward({ name, description, realValue, goldPrice, rarity: $("#custom-reward-rarity").value });
    form.reset();
    await loadShop();
    toast("Contrato criado.");
  } catch (error) {
    toast(error.message || "Erro ao criar contrato.");
  } finally {
    busy(button, false);
  }
}
async function removeCustomReward(button) { if (!confirm("Remover este Custom Contract? Isso não altera o saldo de GOLD.")) return; busy(button, true, "Removendo..."); try { await db.deleteCustomReward(button.dataset.customId); await loadShop(); toast("Contrato removido."); } catch (error) { toast(error.message || "Erro ao remover contrato."); } finally { busy(button, false); } }

function goalUnitLabel(unit, count) {
  if (unit === "paginas") return count === 1 ? "página" : "páginas";
  if (unit === "aulas") return count === 1 ? "aula" : "aulas";
  if (unit === "treinos") return count === 1 ? "treino" : "treinos";
  if (unit === "horas") return count === 1 ? "hora" : "horas";
  if (unit === "porcentagem") return "%";
  if (unit === "reais") return "R$";
  if (unit === "dias") return count === 1 ? "dia" : "dias";
  return "";
}

function formatReais(value) {
  return Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function goalUnitFor(quest) {
  if (isDayGoal(quest.goal_type)) return "dias";
  return quest.goal_unit || (quest.goal_type === "livro" ? "paginas" : quest.goal_type === "compra" ? "reais" : quest.goal_type === "treino" ? "treinos" : quest.goal_type === "medidor_diario" ? "litros" : "aulas");
}

function goalUnitSuffix(unit) {
  if (unit === "litros") return "L";
  if (unit === "ml") return "ml";
  if (unit === "unidades") return "un";
  return "";
}

function currentMonthInputValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function formatGoalMonth(value) {
  if (!value) return "";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(date).toUpperCase();
}

function meterShortcuts(quest) {
  if (quest.tipo !== "principal" || quest.goal_type !== "medidor_diario" || quest.status !== "ativa") return "";
  const unit = quest.goal_unit;
  if (!["ml", "litros", "unidades"].includes(unit)) return "";
  const amounts = unit === "unidades" ? [1] : [250, 500, 1000];
  const full = Number(quest.goal_current) >= Number(quest.goal_total);
  const buttons = amounts.map(value => {
    const label = unit === "unidades" ? "+1" : value === 1000 ? "+1 L" : `+${value} ml`;
    const amount = unit === "litros" ? value / 1000 : value;
    return `<button type="button" class="btn btn-progress" data-action="meter-add"
      data-id="${escapeHtml(quest.id)}" data-amount="${amount}" data-unit="${unit}"
      aria-label="Registrar ${label} em ${escapeHtml(quest.nome)}" ${full ? "disabled" : ""}>${label}</button>`;
  });
  return `<div class="meter-shortcuts" role="group" aria-label="Registro rápido">${buttons.join("")}</div>`;
}

function goalHtml(quest) {
  if (quest.tipo !== "principal" || !quest.goal_type || !quest.goal_total) return "";
  const total = Number(quest.goal_total);
  const current = Number(quest.goal_current || 0);
  const pct = progressPercent(current, total);
  const isDailyMeter = quest.goal_type === "medidor_diario";
  const triggerPct = isDailyMeter ? Math.max(1, Math.min(100, Number(quest.goal_trigger_pct || 80))) : 100;
  const isComplete = isDailyMeter ? current * 100 >= total * triggerPct : current >= total;
  const unit = goalUnitFor(quest);
  const targetName = escapeHtml(quest.goal_target_name || quest.nome);
  const periodMonth = quest.goal_type === "treino" ? formatGoalMonth(quest.goal_period_month) : "";
  let progressText;
  if (unit === "porcentagem") {
    progressText = `${current}/${total}%`;
  } else if (unit === "reais") {
    progressText = `R$ ${formatReais(current)} / R$ ${formatReais(total)} · ${pct}%`;
  } else if (unit === "paginas") {
    progressText = `${current}/${total} PÁGINAS · ${pct}%`;
  } else if (unit === "aulas") {
    progressText = `${current}/${total} AULAS · ${pct}%`;
  } else if (unit === "treinos") {
    progressText = `${current}/${total} TREINOS · ${pct}%`;
  } else if (unit === "horas") {
    progressText = `${current}/${total} HORAS · ${pct}%`;
  } else if (unit === "dias") {
    progressText = `${current}/${total} DIAS · ${pct}%`;
  } else if (unit === "litros" || unit === "ml" || unit === "unidades") {
    const suffix = goalUnitSuffix(unit);
    progressText = `${current}/${total} ${suffix} · ${pct}% (meta ${triggerPct}%)`;
  } else {
    progressText = `${current}/${total} · ${pct}%`;
  }
  const cardClass = `goal-card${isDailyMeter ? " goal-card--daily-meter" : ""}${isComplete ? " goal-complete" : ""}`;
  const thresholdMark = isDailyMeter && triggerPct < 100
    ? `<span class="goal-threshold-mark" style="left:${triggerPct}%" title="Meta diária: ${triggerPct}%"></span>`
    : "";
  const dailyMetaLabel = isDailyMeter ? ` · ZERA TODO DIA` : "";
  return `<div class="${cardClass}"><div class="goal-top"><span class="goal-rank">${targetName}${periodMonth ? ` · ${escapeHtml(periodMonth)}` : ""}${dailyMetaLabel}</span><span>${escapeHtml(progressText)}</span></div><div class="goal-track" aria-label="Progresso da meta">${thresholdMark}<div class="goal-fill" style="width:${pct}%"></div></div></div>`;
}

function routineHtml(quest, detail = false) {
  const routine = quest.routine;
  if (!routine) return "";
  const levelIdx = Math.min(Math.max(Number(quest.routine_level || 1), 1), ROUTINE_LEVELS.length) - 1;
  const level = ROUTINE_LEVELS[levelIdx];
  const days = Math.min(Number(routine.routine_days || 0), level.days);
  const pct = progressPercent(days, level.days);
  const fixed = routine.routine_fixed;
  const levelNum = String(quest.routine_level || 1).padStart(2, "0");
  const rankLabel = fixed ? "ROTINA FIXADA" : `Nivel ${levelNum} - ${level.name}`;
  const weeklyTarget = Math.max(1, Math.min(7, Number(quest.weekly_target || 7)));
  const weeklyCompleted = Number(routine.weekly_completed || 0);
  const successfulWeeks = Number(routine.successful_weeks || 0);
  const isTargetMet = weeklyCompleted >= weeklyTarget;
  const weeklyStatus = isTargetMet ? ' <span class="routine-meta-ok">✓ META</span>' : "";
  const weeksLabel = successfulWeeks === 1 ? "SEMANA DE SUCESSO" : "SEMANAS DE SUCESSO";

  const streak = Number(quest.avoidance?.streak || 0);
  const sequence = avoids(quest) && quest.status !== "concluida"
    ? `<div class="avoid-streak">${streak} ${streak === 1 ? "dia seguido" : "dias seguidos"} até ontem</div>` : "";
  const focus = globalThis.WeeklyFocus?.evaluate(quest, currentManausDayKey());
  const focusText = focus ? WeeklyFocus.describe(focus, detail) : "";
  return `${sequence}<div class="routine-card ${fixed ? "routine-fixed" : ""}"><div class="routine-top"><span class="routine-rank">${rankLabel}</span><span>${days}/${level.days} DIAS · ${pct}%</span></div><div class="routine-track" aria-label="Progresso da rotina"><div class="routine-fill" style="width:${pct}%"></div></div><div class="routine-bottom"><span>SEMANA: <strong>${weeklyCompleted}/${weeklyTarget} DIAS</strong>${weeklyStatus}</span><span><strong>${successfulWeeks}</strong> ${weeksLabel}</span></div>${focusText ? `<div class="weekly-focus weekly-focus--${focus.state}">${focus.state === 'critical' ? '⚠ ' : ''}${focusText}</div>` : ''}</div>`;
}

function questDescription(quest) {
  if (quest.descricao && quest.descricao.trim()) return quest.descricao.trim();
  if (quest.tipo === "diaria") return "Rotina recorrente para fortalecer consistência e evolução gradual.";
  if (quest.tipo === "principal") return "Missão de impacto maior. Defina um objetivo claro e avance com intenção.";
  return "Quest opcional de desenvolvimento: conclua quando a ação estiver realmente feita.";
}

function questTypeLabel(quest) {
  return quest.tipo === "principal" ? "Missão Principal" : quest.tipo === "diaria" ? "Rotina Diária" : "Side Quest";
}

function practiceName(quest) {
  return practiceNames[quest.practice_attribute] || "";
}

function questRewardText(quest) {
  const reward = quest.tipo === "principal" ? "+30 EXP" : quest.tipo === "diaria" ? "+10 EXP · +7 GOLD" : "+10 EXP · +3 GOLD";
  const name = practiceName(quest);
  const gain = practiceGains[quest.practice_attribute];
  return name && gain ? reward + " · +" + gain + " " + name : reward;
}

function linkedDailyQuestName(quest) {
  if (!quest?.linked_daily_quest_id || quest.tipo === "diaria") return "";
  const daily = loadedQuests.find((item) => String(item.id) === String(quest.linked_daily_quest_id) && item.tipo === "diaria");
  return daily ? daily.nome : "";
}

function populateLinkedDailySelect(selectEl, selectedId = "", side = false, ownId = "") {
  if (!selectEl) return;
  const automatic = new Set(loadedQuests.filter(q => q.tipo === "principal" && q.goal_type && q.status === "ativa")
    .map(q => q.linked_daily_quest_id));
  const dailies = loadedQuests.filter(q => q.tipo === "diaria" && !avoids(q) && !isLifeDaily(q)
    && String(q.id) !== String(ownId) && !(side && automatic.has(q.id)));
  const currentVal = selectedId ? String(selectedId) : "";
  selectEl.innerHTML = [
    side ? '<option value="">Nenhuma</option>' : '<option value="">Nenhuma (manual)</option>',
    ...dailies.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.nome)}</option>`),
  ].join("");
  selectEl.value = dailies.some((d) => String(d.id) === currentVal) ? currentVal : "";
}

function dailyLinkFromForm(prefix, type) {
  if (type === "side") return $(`#${prefix}-side-daily`).value || null;
  if (type === "principal") return $(`#${prefix}-linked-daily`).value || null;
  return null;
}

function avoids(quest) {
  return quest.tipo === "diaria" && Boolean(quest.avoid_next_on);
}

function isLifeDaily(quest) {
  return quest?.tipo === "diaria" && quest.life_design_daily === true && !avoids(quest);
}

function dailySortGroup(quest) {
  if (avoids(quest)) return 2;
  return quest.status === "concluida" ? 1 : 0;
}

function statusBadge(quest) {
  if (quest.status === "concluida") return '<span class="badge badge-done">Concluída</span>';
  if (!avoids(quest)) return '<span class="badge badge-pending">Pendente</span>';
  return quest.avoidance?.failed
    ? '<span class="badge badge-failure">Falha hoje</span>'
    : '<span class="badge badge-done">Em controle</span>';
}

function primaryAction(quest, detail = false) {
  const id = escapeHtml(quest.id);
  if (quest.status === "concluida") return detail ? "" : '<button type="button" class="btn btn-complete" disabled>Feita</button>';
  if (isLifeDaily(quest)) {
    return '<button type="button" class="btn btn-complete" data-action="open-life">Abrir Life Design</button>';
  }
  if (avoids(quest)) {
    const state = quest.avoidance;
    if (!state) return '<button class="btn" disabled>Atualize o painel</button>';
    const label = state.failed ? "Desfazer falha" : "Registrar falha";
    return `<button class="btn ${state.failed ? "btn-progress" : "btn-failure"}" type="button"
      data-action="failure" data-id="${id}" data-day="${state.day_key}" data-failed="${!state.failed}">${label}</button>`;
  }
  const prefix = detail ? "detail-" : "";
  const progress = quest.tipo === "principal" && quest.goal_type && quest.goal_total
    ? `<button class="btn btn-progress" type="button" data-action="${prefix}progress" data-id="${id}">Progresso</button>` : "";
  return progress + `<button class="btn btn-complete" type="button" data-action="${prefix}complete" data-id="${id}">${detail ? "Concluir quest" : "Concluir"}</button>`;
}

function questHtml(quest) {
  const done = quest.status === "concluida", daily = quest.tipo === "diaria", principal = quest.tipo === "principal";
  const hasGoal = principal && Boolean(quest.goal_type) && Boolean(quest.goal_total);
  const syncedDailyName = linkedDailyQuestName(quest);
  const label = principal ? "Principal" : daily ? "Diaria" : "Side";
  const style = principal ? "badge-main" : daily ? "badge-daily" : "";
  const urgent = globalThis.WeeklyFocus?.evaluate(quest, currentManausDayKey())?.state === 'critical';
  return `<article class="quest-item ${done ? "done" : quest.avoidance?.failed ? "failed" : ""} ${urgent ? 'quest-item--urgent' : ''}" data-action="details" data-id="${quest.id}" role="button" tabindex="0" aria-label="Abrir detalhes de ${escapeHtml(quest.nome)}">
    <div class="quest-main">
    <div class="quest-title">${escapeHtml(quest.nome)}</div>
    <div class="quest-meta"><span class="badge ${style}">${avoids(quest) ? (done ? "Evitar amanhã" : "Evitar") : label}</span><span class="badge">${escapeHtml(practiceName(quest) || "Sem atributo")}</span>${statusBadge(quest)}${syncedDailyName ? `<span class="badge badge-daily">⟳ Diária: ${escapeHtml(syncedDailyName)}</span>` : ""}</div>${daily ? routineHtml(quest) : hasGoal ? goalHtml(quest) : ""}</div>
    <div class="quest-actions">${primaryAction(quest)}
      <button class="btn btn-edit" type="button" data-action="edit" data-id="${quest.id}" aria-label="Editar quest" title="Editar quest"><span class="quest-action-icon quest-action-icon--edit" aria-hidden="true"></span></button>
      <button class="btn btn-delete" type="button" data-action="delete" data-id="${quest.id}" aria-label="Remover quest" title="Cancelar quest"><span class="quest-action-icon quest-action-icon--cancel" aria-hidden="true"></span></button></div>
  </article>`;
}

function closeQuestDetails() {
  currentQuestDetail = null;
  const modal = $("#quest-detail-modal");
  if (modal.close) modal.close();
  else modal.removeAttribute("open");
}

function openQuestDetails(id) {
  const quest = loadedQuests.find((item) => String(item.id) === String(id));
  if (!quest) return toast("Quest não encontrada.");
  currentQuestDetail = quest;
  const done = quest.status === "concluida";
  const hasGoal = quest.tipo === "principal" && Boolean(quest.goal_type) && Boolean(quest.goal_total);
  const syncedDailyName = linkedDailyQuestName(quest);
  $("#detail-quest-name").textContent = quest.nome;
  $("#detail-quest-description").textContent = questDescription(quest);
  $("#detail-quest-meta").innerHTML = '<span class="badge">' + escapeHtml(questTypeLabel(quest)) + '</span><span class="badge">' + escapeHtml(practiceName(quest) || "Sem atributo") + '</span>' + statusBadge(quest) + (syncedDailyName ? '<span class="badge badge-daily">⟳ Diária: ' + escapeHtml(syncedDailyName) + '</span>' : "");
  $("#detail-quest-progress").innerHTML = quest.tipo === "diaria" ? routineHtml(quest, true)
    : hasGoal ? goalHtml(quest) + meterShortcuts(quest)
    : '<p class="quest-detail-empty">' + (done ? "Esta quest já foi concluída." : "Conclua esta quest quando a ação estiver finalizada.") + '</p>';
  $("#detail-quest-reward").innerHTML = '<span class="badge reward-price">' + escapeHtml(questRewardText(quest)) + '</span>' + (hasGoal ? '<span class="badge">MARCOS DE PROGRESSO: ATÉ +400 GOLD</span>' : "");
  $("#detail-quest-primary-actions").innerHTML = primaryAction(quest, true);
  if (avoids(quest)) {
    const info = done ? "Hoje já foi concluído. O modo Evitar começa amanhã."
      : quest.avoidance?.failed ? "Você pode desfazer a falha até meia-noite."
      : "Registre apenas a falha. Sem falha, o dia conta como sucesso à meia-noite em Manaus.";
    $("#detail-quest-description").textContent = [quest.descricao, info].filter(Boolean).join(" · ");
    if (quest.avoidance?.failed) $("#detail-quest-reward").textContent = "Sem recompensa hoje";
  }
  $("#btn-detail-edit").disabled = done && quest.tipo !== "diaria";
  $("#btn-detail-cancel").disabled = done;
  const modal = $("#quest-detail-modal");
  if (modal.showModal) modal.showModal();
  else modal.setAttribute("open", "");
}

async function cancelQuestFromDetails() {
  if (!currentQuestDetail) return;
  if (!confirm("Cancelar esta quest? Ela será removida da sua lista.")) return;
  const button = $("#btn-detail-cancel");
  busy(button, true, "Cancelando...");
  try {
    await db.deleteQuest(currentQuestDetail.id);
    closeQuestDetails();
    await loadQuests();
    toast("Quest cancelada.");
  } catch (error) {
    toast(error.message || "Não foi possível cancelar esta quest.");
  } finally {
    busy(button, false);
  }
}

function currentManausDayKey() {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
  } catch (_) {
    return new Date().toISOString().slice(0, 10);
  }
}

let panelDay = null;
async function syncDay() {
  const todayKey = currentManausDayKey();
  if (panelDay !== todayKey) {
    await db.resetDailies();
    panelDay = todayKey;
  }
}

async function loadQuests() {
  const userId = activeUserId;
  await syncDay();
  const todayKey = panelDay;
  let quests = await db.getQuests();
  const hasStaleMeter = quests.some((q) => q.goal_type === "medidor_diario" && q.status === "ativa" && q.goal_last_reset_on && q.goal_last_reset_on < todayKey);
  if (hasStaleMeter) {
    try {
      await db.resetDailies();
      quests = await db.getQuests();
    } catch (_) { /* silencioso */ }
  }

  if (userId !== activeUserId) return;
  const daily = quests
    .filter(q => q.tipo === "diaria")
    .sort((a, b) => Number(globalThis.WeeklyFocus?.evaluate(b, todayKey)?.state === 'critical') - Number(globalThis.WeeklyFocus?.evaluate(a, todayKey)?.state === 'critical') || dailySortGroup(a) - dailySortGroup(b));
  const active = quests
    .filter((q) => q.tipo !== "diaria" && q.status === "ativa")
    .sort((a, b) => Number(b.goal_type === "medidor_diario") - Number(a.goal_type === "medidor_diario"));
  loadedQuests = quests;
  const critical = daily.filter(q => globalThis.WeeklyFocus?.evaluate(q, todayKey)?.state === 'critical');
  renderWeeklyFocus(critical, todayKey);
  updateNotificationButton();
  updateProtocolMode(quests);
  populateLinkedDailySelect($("#q-linked-daily"), $("#q-linked-daily")?.value || "");
  populateLinkedDailySelect($("#q-side-daily"), $("#q-side-daily")?.value, true);
  const dailySummary = $("#daily-summary");
  if (dailySummary) {
    const manual = daily.filter(q => !avoids(q) || q.status === "concluida");
    const avoid = daily.length - manual.length;
    const failures = daily.filter(q => q.avoidance?.failed).length;
    dailySummary.textContent = daily.length ? [
      manual.length && `${manual.filter(q => q.status === "concluida").length}/${manual.length} concluídas hoje`,
      avoid && `${avoid - failures}/${avoid} em controle`, "Ciclo semanal começa domingo",
    ].filter(Boolean).join(" · ") : "Nenhuma diária cadastrada ainda.";
  }
  const dailyList = $("#daily-list");
  if (dailyList) dailyList.innerHTML = daily.length ? daily.map(questHtml).join("") : `<p class="state-text">Cadastre uma quest como diaria para ela aparecer aqui.</p>`;
  const questList = $("#quest-list");
  if (questList) questList.innerHTML = active.length ? active.map(questHtml).join("") : `<p class="state-text">Nenhuma quest ativa.</p>`;
}

let reminderTimer, checkedSlot, checkingSlot;
const shownSlots = new Set();

function updateNotificationButton() {
  const button = $("#weekly-notifications");
  if (!button || !globalThis.Notification) return;
  button.hidden = false;
  $("#weekly-permission").textContent = Notification.permission === "granted" ? "Ativo"
    : Notification.permission === "denied" ? "Bloqueado" : "Ativar";
}

function jumpToWeeklyFocus() {
  $("#weekly-alert").hidden = true;
  showTab("daily-quests");
  $("#daily-section").scrollIntoView({ block: "start" });
}

function renderWeeklyFocus(critical, today) {
  const summary = $("#weekly-focus-summary");
  if (!summary || !globalThis.WeeklyFocus) return;
  const late = WeeklyFocus.slotAt(new Date()) === 22;
  document.documentElement.toggleAttribute("data-last-hours", late);
  const days = 7 - new Date(today + "T12:00Z").getUTCDay();
  const label = days === 1 ? "Último dia da semana" : days === 2 ? "Hoje e amanhã" : days + " dias · hoje a sáb.";
  const title = critical.length ? (late ? "Últimas horas" : "Sem folga hoje") : "Sem urgências hoje";
  summary.hidden = !loadedQuests.some(q => q.tipo === "diaria" && !avoids(q));
  summary.classList.toggle("at-risk", critical.length > 0);
  summary.innerHTML = `<div><strong>${title}${critical.length ? ' · ' + critical.length : ''}</strong><span>${label}</span></div>`
    + critical.map(q => `<button type="button" data-focus-id="${escapeHtml(q.id)}">${escapeHtml(q.nome)} ↗</button>`).join("");
  const alert = $("#weekly-alert");
  if (!alert.hidden) {
    if (!critical.length) alert.hidden = true;
    else $("#weekly-jump span").textContent = critical.map(q => q.nome).join(" · ");
  }
}

async function notifyWeekly(title, body, tag) {
  if (globalThis.Notification?.permission !== "granted") return;
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => { window.focus(); jumpToWeeklyFocus(); notification.close(); };
  } catch {
    // Em navegadores móveis, o construtor Notification pode não estar disponível.
    await navigator.serviceWorker.register("./weekly-worker.js");
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(title, { body, tag });
  }
}

async function checkWeeklyReminders(fresh = false) {
  const owner = activeUserId;
  if (!owner || !globalThis.WeeklyFocus || document.documentElement.hasAttribute("data-starting")) return;
  const slot = WeeklyFocus.slotAt(new Date());
  const day = currentManausDayKey();
  if (!slot || day !== panelDay || (document.hidden && globalThis.Notification?.permission !== "granted")) return;
  const stamp = day + ":" + slot;
  const key = "weekly-focus:" + owner;
  const id = key + ":" + stamp;
  if (checkingSlot === id || (!fresh && checkedSlot === id)) return;
  checkingSlot = id;
  try {
    if (!fresh) await loadQuests();
    if (owner !== activeUserId || day !== currentManausDayKey() || slot !== WeeklyFocus.slotAt(new Date())) return;
    checkedSlot = id;
    const urgent = loadedQuests.filter(q => WeeklyFocus.evaluate(q, day)?.state === "critical");
    if (!urgent.length || shownSlots.has(id)) return;
    try { if (localStorage.getItem(key) === stamp) return; } catch (_) {}
    const title = slot === 22 ? "Últimas horas · Conclua até meia-noite" : "Sem folga · Priorize hoje";
    const body = urgent.map(q => q.nome).join(" · ");
    if (!document.hidden) {
      $("#weekly-jump strong").textContent = title;
      $("#weekly-jump span").textContent = body;
      $("#weekly-alert").hidden = false;
      clearTimeout(reminderTimer);
      reminderTimer = setTimeout(() => { $("#weekly-alert").hidden = true; }, slot === 22 ? 30000 : 15000);
    }
    shownSlots.add(id);
    try { localStorage.setItem(key, stamp); } catch (_) {}
    await notifyWeekly(title, body, key);
  } catch (error) {
    if (document.hidden && shownSlots.has(id)) {
      shownSlots.delete(id);
      try { if (localStorage.getItem(key) === stamp) localStorage.removeItem(key); } catch (_) {}
    }
    console.warn("Lembrete semanal indisponível", error);
  } finally {
    if (checkingSlot === id) checkingSlot = null;
  }
}

async function refresh() {
  try {
    await syncDay();
    await loadHero();
    await Promise.all([loadQuests(), loadShop()]);
  } catch (error) {
    toast(error.message || "Erro ao carregar dados.");
  }
}

async function recordFailure(button) {
  const { id, day, failed } = button.dataset;
  const mark = failed === "true";
  busy(button, true);
  try {
    await db.setDailyFailure(id, day, mark);
    if (currentQuestDetail) closeQuestDetails();
    await loadQuests();
    toast(mark ? "Falha registrada. Você pode desfazer até meia-noite." : "Falha desfeita. Em controle novamente.");
  } catch (error) {
    toast(error.message);
    if (currentQuestDetail) closeQuestDetails();
    await refresh();
  } finally {
    busy(button, false);
  }
}

function syncDailyMode(prefix) {
  $(`#${prefix}-mode-field`).hidden = $(`#${prefix}-tipo`).value !== "diaria";
  $(`#${prefix}-mode-field small`).hidden = $(`#${prefix}-mode`).value !== "avoid";
}

function syncWeeklyField() {
  syncDailyMode("q");
  const isDaily = $("#q-tipo").value === "diaria";
  const field = $("#q-semanal-field");
  if (!field) return;
  field.hidden = !isDaily;
  field.style.display = isDaily ? "grid" : "none";
}

function syncGoalFields() {
  $("#q-side-link").hidden = $("#q-tipo").value !== "side";
  const isPrincipal = $("#q-tipo").value === "principal";
  const section = $("#q-goal-section");
  if (!section) return;
  section.hidden = !isPrincipal;
  section.style.display = isPrincipal ? "grid" : "none";
  if (!isPrincipal) return;

  const goalType = $("#q-goal-type").value;
  const livroFields = $("#q-goal-livro-fields");
  const cursoFields = $("#q-goal-curso-fields");
  const treinoFields = $("#q-goal-treino-fields");
  const compraFields = $("#q-goal-compra-fields");
  const protocoloFields = $("#q-goal-protocolo-fields");
  const medidorFields = $("#q-goal-medidor-fields");

  livroFields.hidden = goalType !== "livro";
  livroFields.style.display = goalType === "livro" ? "grid" : "none";

  cursoFields.hidden = goalType !== "curso";
  cursoFields.style.display = goalType === "curso" ? "grid" : "none";

  treinoFields.hidden = goalType !== "treino";
  treinoFields.style.display = goalType === "treino" ? "grid" : "none";
  if (goalType === "treino" && !$("#q-goal-treino-mes").value) $("#q-goal-treino-mes").value = currentMonthInputValue();

  compraFields.hidden = goalType !== "compra";
  compraFields.style.display = goalType === "compra" ? "grid" : "none";

  protocoloFields.hidden = !isDayGoal(goalType);
  protocoloFields.style.display = isDayGoal(goalType) ? "grid" : "none";

  if (medidorFields) {
    medidorFields.hidden = goalType !== "medidor_diario";
    medidorFields.style.display = goalType === "medidor_diario" ? "grid" : "none";
  }

  if (goalType === "curso") {
    const unit = $("#q-goal-curso-unit").value;
    const totalLabel = $("#q-goal-curso-total-label");
    const totalInput = $("#q-goal-curso-total");
    if (unit === "porcentagem") {
      totalLabel.textContent = "Total (%)";
      totalInput.value = "100";
      totalInput.readOnly = true;
    } else if (unit === "aulas") {
      totalLabel.textContent = "Total de aulas";
      totalInput.placeholder = "Ex: 12";
      totalInput.step = "1";
      totalInput.readOnly = false;
      if (totalInput.value === "100") totalInput.value = "";
    } else if (unit === "horas") {
      totalLabel.textContent = "Total de horas";
      totalInput.placeholder = "Ex: 20";
      totalInput.step = "any";
      totalInput.readOnly = false;
      if (totalInput.value === "100") totalInput.value = "";
    }
  }
}

function syncEditWeeklyField() {
  syncDailyMode("edit-q");
  const isDaily = $("#edit-q-tipo").value === "diaria";
  const field = $("#edit-q-semanal-field");
  if (!field) return;
  field.hidden = !isDaily;
  field.style.display = isDaily ? "grid" : "none";
}

function syncEditGoalFields() {
  $("#edit-q-side-link").hidden = $("#edit-q-tipo").value !== "side";
  const isPrincipal = $("#edit-q-tipo").value === "principal";
  const section = $("#edit-q-goal-section");
  if (!section) return;
  section.hidden = !isPrincipal;
  section.style.display = isPrincipal ? "grid" : "none";
  if (!isPrincipal) return;

  const goalType = $("#edit-q-goal-type").value;
  const livroFields = $("#edit-q-goal-livro-fields");
  const cursoFields = $("#edit-q-goal-curso-fields");
  const treinoFields = $("#edit-q-goal-treino-fields");
  const compraFields = $("#edit-q-goal-compra-fields");
  const protocoloFields = $("#edit-q-goal-protocolo-fields");
  const medidorFields = $("#edit-q-goal-medidor-fields");

  livroFields.hidden = goalType !== "livro";
  livroFields.style.display = goalType === "livro" ? "grid" : "none";

  cursoFields.hidden = goalType !== "curso";
  cursoFields.style.display = goalType === "curso" ? "grid" : "none";

  treinoFields.hidden = goalType !== "treino";
  treinoFields.style.display = goalType === "treino" ? "grid" : "none";
  if (goalType === "treino" && !$("#edit-q-goal-treino-mes").value) $("#edit-q-goal-treino-mes").value = currentMonthInputValue();

  compraFields.hidden = goalType !== "compra";
  compraFields.style.display = goalType === "compra" ? "grid" : "none";

  protocoloFields.hidden = !isDayGoal(goalType);
  protocoloFields.style.display = isDayGoal(goalType) ? "grid" : "none";

  if (medidorFields) {
    medidorFields.hidden = goalType !== "medidor_diario";
    medidorFields.style.display = goalType === "medidor_diario" ? "grid" : "none";
  }

  if (goalType === "curso") {
    const unit = $("#edit-q-goal-curso-unit").value;
    const totalLabel = $("#edit-q-goal-curso-total-label");
    const totalInput = $("#edit-q-goal-curso-total");
    if (unit === "porcentagem") {
      totalLabel.textContent = "Total (%)";
      totalInput.value = "100";
      totalInput.readOnly = true;
    } else if (unit === "aulas") {
      totalLabel.textContent = "Total de aulas";
      totalInput.placeholder = "Ex: 12";
      totalInput.step = "1";
      totalInput.readOnly = false;
    } else if (unit === "horas") {
      totalLabel.textContent = "Total de horas";
      totalInput.placeholder = "Ex: 20";
      totalInput.step = "any";
      totalInput.readOnly = false;
    }
  }
}

function getGoalFromForm(prefix) {
  const typeSelect = $(`#${prefix}-tipo`);
  if (!typeSelect || typeSelect.value !== "principal") return null;
  const goalType = $(`#${prefix}-goal-type`).value;
  if (!goalType) return null;

  if (goalType === "livro") {
    const targetName = $(`#${prefix}-goal-livro-nome`).value.trim();
    const totalVal = $(`#${prefix}-goal-livro-total`).value;
    const total = Number(totalVal);
    const currentVal = $(`#${prefix}-goal-livro-current`).value;
    const current = currentVal !== "" ? Number(currentVal) : 0;

    if (!targetName) throw new Error("Informe o nome do livro.");
    if (!totalVal || isNaN(total) || total <= 0) throw new Error("Informe um total de páginas válido (maior que 0).");
    if (isNaN(current) || current < 0) throw new Error("O progresso de páginas não pode ser negativo.");
    if (current > total) throw new Error("O progresso inicial não pode ser maior que o total de páginas.");

    return { type: "livro", targetName, unit: "paginas", total, current };
  }

  if (goalType === "curso") {
    const targetName = $(`#${prefix}-goal-curso-nome`).value.trim();
    const unit = $(`#${prefix}-goal-curso-unit`).value || "aulas";
    const totalVal = $(`#${prefix}-goal-curso-total`).value;
    const total = unit === "porcentagem" ? 100 : Number(totalVal);
    const currentVal = $(`#${prefix}-goal-curso-current`).value;
    const current = currentVal !== "" ? Number(currentVal) : 0;

    if (!targetName) throw new Error("Informe o nome do curso.");
    if (unit !== "porcentagem" && (!totalVal || isNaN(total) || total <= 0)) {
      throw new Error("Informe um total válido maior que 0 para o curso.");
    }
    if (isNaN(current) || current < 0) throw new Error("O progresso não pode ser negativo.");
    if (current > total) throw new Error("O progresso inicial não pode ser maior que o total do curso.");

    return { type: "curso", targetName, unit, total, current };
  }

  if (goalType === "compra") {
    const targetName = $(`#${prefix}-goal-compra-nome`).value.trim();
    const totalVal = $(`#${prefix}-goal-compra-total`).value;
    const total = Number(totalVal);
    const currentVal = $(`#${prefix}-goal-compra-current`).value;
    const current = currentVal !== "" ? Number(currentVal) : 0;

    if (!targetName) throw new Error("Informe o nome do item que deseja comprar.");
    if (!totalVal || isNaN(total) || total <= 0) throw new Error("Informe o preço total do item (maior que 0).");
    if (isNaN(current) || current < 0) throw new Error("O valor já guardado não pode ser negativo.");
    if (current > total) throw new Error("O valor já guardado não pode ser maior que o preço total.");

    return { type: "compra", targetName, unit: "reais", total, current };
  }

  if (goalType === "treino") {
    const targetName = $(`#${prefix}-goal-treino-nome`).value.trim();
    const periodMonth = $(`#${prefix}-goal-treino-mes`).value;
    const totalVal = $(`#${prefix}-goal-treino-total`).value;
    const total = Number(totalVal);
    const currentVal = $(`#${prefix}-goal-treino-current`).value;
    const current = currentVal !== "" ? Number(currentVal) : 0;

    if (!targetName) throw new Error("Informe o nome do treino.");
    if (!/^\d{4}-\d{2}$/.test(periodMonth)) throw new Error("Informe o mês de referência da meta de treino.");
    if (!totalVal || !Number.isInteger(total) || total <= 0) throw new Error("Informe uma meta inteira de treinos maior que 0.");
    if (!Number.isInteger(current) || current < 0) throw new Error("A quantidade de treinos não pode ser negativa.");
    if (current > total) throw new Error("Os treinos já realizados não podem ser maiores que a meta.");

    return { type: "treino", targetName, unit: "treinos", total, current, periodMonth: `${periodMonth}-01` };
  }

  if (isDayGoal(goalType)) {
    const targetName = $(`#${prefix}-goal-protocolo-nome`).value.trim();
    const totalVal = $(`#${prefix}-goal-protocolo-total`).value;
    const total = Number(totalVal);
    const currentVal = $(`#${prefix}-goal-protocolo-current`).value;
    const current = currentVal !== "" ? Number(currentVal) : 0;

    if (!targetName) throw new Error("Informe o nome do protocolo ou desafio.");
    if (!totalVal || !Number.isInteger(total) || total <= 0) throw new Error("Informe uma meta inteira de dias maior que 0.");
    if (!Number.isInteger(current) || current < 0) throw new Error("A quantidade de dias não pode ser negativa.");
    if (current > total) throw new Error("Os dias já concluídos não podem ser maiores que a meta.");

    return { type: goalType, targetName, unit: "dias", total, current };
  }

  if (goalType === "medidor_diario") {
    const targetName = $(`#${prefix}-goal-medidor-nome`).value.trim();
    const unit = $(`#${prefix}-goal-medidor-unit`).value || "litros";
    const totalVal = $(`#${prefix}-goal-medidor-total`).value;
    const total = Number(totalVal);
    const currentVal = $(`#${prefix}-goal-medidor-current`).value;
    const current = currentVal !== "" ? Number(currentVal) : 0;
    const triggerVal = $(`#${prefix}-goal-medidor-trigger`).value;
    const triggerPct = triggerVal !== "" ? Number(triggerVal) : 80;

    if (!targetName) throw new Error("Informe o nome do medidor diário.");
    if (!totalVal || isNaN(total) || total <= 0) throw new Error("Informe uma meta diária maior que 0.");
    if (isNaN(current) || current < 0) throw new Error("O valor já registrado hoje não pode ser negativo.");
    if (current > total) throw new Error("O valor registrado não pode ser maior que a meta diária.");
    if (!Number.isInteger(triggerPct) || triggerPct < 1 || triggerPct > 100) {
      throw new Error("O percentual mínimo para bater a meta deve ser um inteiro entre 1 e 100.");
    }

    return { type: "medidor_diario", targetName, unit, total, current, triggerPct };
  }

  return null;
}

function openEditModal(id) {
  const quest = loadedQuests.find((q) => String(q.id) === String(id));
  if (!quest) return toast("Quest nao encontrada.");
  $("#edit-q-id").value = quest.id;
  $("#edit-q-nome").value = quest.nome;
  $("#edit-q-descricao").value = quest.descricao || "";
  $("#edit-q-tipo").value = quest.tipo;
  $("#edit-q-tipo").disabled = isLifeDaily(quest);
  $("#edit-q-mode").disabled = isLifeDaily(quest);
  $("#edit-q-mode").value = avoids(quest) ? "avoid" : "do";
  $("#edit-q-practice-atrib").value = quest.practice_attribute || "";
  $("#edit-q-semanal").value = String(quest.weekly_target || 7);

  const goalType = quest.goal_type || "";
  $("#edit-q-goal-type").value = goalType;
  $("#edit-q-goal-treino-nome").value = "";
  $("#edit-q-goal-treino-mes").value = currentMonthInputValue();
  $("#edit-q-goal-treino-total").value = "";
  $("#edit-q-goal-treino-current").value = "0";
  $("#edit-q-goal-medidor-nome").value = "";
  $("#edit-q-goal-medidor-unit").value = "litros";
  $("#edit-q-goal-medidor-total").value = "";
  $("#edit-q-goal-medidor-current").value = "0";
  $("#edit-q-goal-medidor-trigger").value = "80";
  if (goalType === "livro") {
    $("#edit-q-goal-livro-nome").value = quest.goal_target_name || quest.nome || "";
    $("#edit-q-goal-livro-total").value = quest.goal_total || "";
    $("#edit-q-goal-livro-current").value = quest.goal_current != null ? quest.goal_current : 0;
    $("#edit-q-goal-curso-nome").value = "";
    $("#edit-q-goal-curso-unit").value = "aulas";
    $("#edit-q-goal-curso-total").value = "";
    $("#edit-q-goal-curso-current").value = "0";
    $("#edit-q-goal-compra-nome").value = "";
    $("#edit-q-goal-compra-total").value = "";
    $("#edit-q-goal-compra-current").value = "0";
    $("#edit-q-goal-protocolo-nome").value = "";
    $("#edit-q-goal-protocolo-total").value = "";
    $("#edit-q-goal-protocolo-current").value = "0";
  } else if (goalType === "curso") {
    $("#edit-q-goal-curso-nome").value = quest.goal_target_name || quest.nome || "";
    $("#edit-q-goal-curso-unit").value = quest.goal_unit || "aulas";
    $("#edit-q-goal-curso-total").value = quest.goal_unit === "porcentagem" ? 100 : (quest.goal_total || "");
    $("#edit-q-goal-curso-current").value = quest.goal_current != null ? quest.goal_current : 0;
    $("#edit-q-goal-livro-nome").value = "";
    $("#edit-q-goal-livro-total").value = "";
    $("#edit-q-goal-livro-current").value = "0";
    $("#edit-q-goal-compra-nome").value = "";
    $("#edit-q-goal-compra-total").value = "";
    $("#edit-q-goal-compra-current").value = "0";
    $("#edit-q-goal-protocolo-nome").value = "";
    $("#edit-q-goal-protocolo-total").value = "";
    $("#edit-q-goal-protocolo-current").value = "0";
  } else if (goalType === "compra") {
    $("#edit-q-goal-compra-nome").value = quest.goal_target_name || quest.nome || "";
    $("#edit-q-goal-compra-total").value = quest.goal_total || "";
    $("#edit-q-goal-compra-current").value = quest.goal_current != null ? quest.goal_current : 0;
    $("#edit-q-goal-livro-nome").value = "";
    $("#edit-q-goal-livro-total").value = "";
    $("#edit-q-goal-livro-current").value = "0";
    $("#edit-q-goal-curso-nome").value = "";
    $("#edit-q-goal-curso-unit").value = "aulas";
    $("#edit-q-goal-curso-total").value = "";
    $("#edit-q-goal-curso-current").value = "0";
    $("#edit-q-goal-protocolo-nome").value = "";
    $("#edit-q-goal-protocolo-total").value = "";
    $("#edit-q-goal-protocolo-current").value = "0";
  } else if (goalType === "treino") {
    $("#edit-q-goal-treino-nome").value = quest.goal_target_name || quest.nome || "";
    $("#edit-q-goal-treino-mes").value = String(quest.goal_period_month || "").slice(0, 7) || currentMonthInputValue();
    $("#edit-q-goal-treino-total").value = quest.goal_total || "";
    $("#edit-q-goal-treino-current").value = quest.goal_current != null ? quest.goal_current : 0;
    $("#edit-q-goal-livro-nome").value = "";
    $("#edit-q-goal-livro-total").value = "";
    $("#edit-q-goal-livro-current").value = "0";
    $("#edit-q-goal-curso-nome").value = "";
    $("#edit-q-goal-curso-unit").value = "aulas";
    $("#edit-q-goal-curso-total").value = "";
    $("#edit-q-goal-curso-current").value = "0";
    $("#edit-q-goal-compra-nome").value = "";
    $("#edit-q-goal-compra-total").value = "";
    $("#edit-q-goal-compra-current").value = "0";
    $("#edit-q-goal-protocolo-nome").value = "";
    $("#edit-q-goal-protocolo-total").value = "";
    $("#edit-q-goal-protocolo-current").value = "0";
  } else if (isDayGoal(goalType)) {
    $("#edit-q-goal-protocolo-nome").value = quest.goal_target_name || quest.nome || "";
    $("#edit-q-goal-protocolo-total").value = quest.goal_total || "";
    $("#edit-q-goal-protocolo-current").value = quest.goal_current != null ? quest.goal_current : 0;
    $("#edit-q-goal-livro-nome").value = "";
    $("#edit-q-goal-livro-total").value = "";
    $("#edit-q-goal-livro-current").value = "0";
    $("#edit-q-goal-curso-nome").value = "";
    $("#edit-q-goal-curso-unit").value = "aulas";
    $("#edit-q-goal-curso-total").value = "";
    $("#edit-q-goal-curso-current").value = "0";
    $("#edit-q-goal-compra-nome").value = "";
    $("#edit-q-goal-compra-total").value = "";
    $("#edit-q-goal-compra-current").value = "0";
  } else if (goalType === "medidor_diario") {
    $("#edit-q-goal-medidor-nome").value = quest.goal_target_name || quest.nome || "";
    $("#edit-q-goal-medidor-unit").value = quest.goal_unit || "litros";
    $("#edit-q-goal-medidor-total").value = quest.goal_total || "";
    $("#edit-q-goal-medidor-current").value = quest.goal_current != null ? quest.goal_current : 0;
    $("#edit-q-goal-medidor-trigger").value = quest.goal_trigger_pct != null ? quest.goal_trigger_pct : 80;
    $("#edit-q-goal-livro-nome").value = "";
    $("#edit-q-goal-livro-total").value = "";
    $("#edit-q-goal-livro-current").value = "0";
    $("#edit-q-goal-curso-nome").value = "";
    $("#edit-q-goal-curso-unit").value = "aulas";
    $("#edit-q-goal-curso-total").value = "";
    $("#edit-q-goal-curso-current").value = "0";
    $("#edit-q-goal-compra-nome").value = "";
    $("#edit-q-goal-compra-total").value = "";
    $("#edit-q-goal-compra-current").value = "0";
    $("#edit-q-goal-protocolo-nome").value = "";
    $("#edit-q-goal-protocolo-total").value = "";
    $("#edit-q-goal-protocolo-current").value = "0";
  } else {
    $("#edit-q-goal-livro-nome").value = "";
    $("#edit-q-goal-livro-total").value = "";
    $("#edit-q-goal-livro-current").value = "0";
    $("#edit-q-goal-curso-nome").value = "";
    $("#edit-q-goal-curso-unit").value = "aulas";
    $("#edit-q-goal-curso-total").value = "";
    $("#edit-q-goal-curso-current").value = "0";
    $("#edit-q-goal-compra-nome").value = "";
    $("#edit-q-goal-compra-total").value = "";
    $("#edit-q-goal-compra-current").value = "0";
    $("#edit-q-goal-protocolo-nome").value = "";
    $("#edit-q-goal-protocolo-total").value = "";
    $("#edit-q-goal-protocolo-current").value = "0";
  }

  syncEditWeeklyField();
  syncEditGoalFields();
  populateLinkedDailySelect($("#edit-q-linked-daily"), quest.tipo === "principal" && quest.linked_daily_quest_id, false, quest.id);
  populateLinkedDailySelect($("#edit-q-side-daily"), quest.tipo === "side" && quest.linked_daily_quest_id, true, quest.id);
  const modal = $("#edit-quest-modal");
  if (modal.showModal) modal.showModal();
  else modal.setAttribute("open", "");
}

function closeEditModal() {
  const modal = $("#edit-quest-modal");
  if (modal.close) modal.close();
  else modal.removeAttribute("open");
}

async function saveQuestEdit(event) {
  event.preventDefault();
  const id = $("#edit-q-id").value;
  const name = $("#edit-q-nome").value.trim();
  const description = $("#edit-q-descricao").value.trim();
  const type = $("#edit-q-tipo").value;
  // save_quest ainda exige a classificação antiga. Preserve-a nas edições.
  const atrib = loadedQuests.find((q) => String(q.id) === id)?.atributo;
  const practiceAttribute = $("#edit-q-practice-atrib").value || null;
  const weeklyTarget = Number($("#edit-q-semanal").value);
  const linkedDailyQuestId = dailyLinkFromForm("edit-q", type);
  const button = event.submitter || $("#edit-quest-form button[type=submit]");
  if (!name) return toast("Digite o nome da quest.");

  let goal = null;
  try {
    goal = getGoalFromForm("edit-q");
  } catch (err) {
    return toast(err.message);
  }

  busy(button, true, "Salvando...");
  try {
    if (type === "diaria") {
      await db.saveDailyQuest(id, { name, description, weeklyTarget, attribute: atrib,
        practice: practiceAttribute, avoid: $("#edit-q-mode").value === "avoid" });
    } else {
      await db.updateQuest(id, { nome: name, tipo: type, atributo: atrib, weeklyTarget, goal, description, linkedDailyQuestId });
      if (!$("#edit-q-practice-atrib").disabled) await db.setQuestPracticeAttribute(id, practiceAttribute);
    }
    closeEditModal();
    await loadQuests();
    toast("Quest atualizada.");
  } catch (error) {
    toast(error.message || "Erro ao atualizar quest.");
  } finally {
    busy(button, false);
  }
}

function openProgressModal(id) {
  const quest = loadedQuests.find((q) => String(q.id) === String(id));
  if (!quest || quest.tipo !== "principal" || !quest.goal_type) return toast("Meta não encontrada.");
  currentProgressQuest = quest;
  $("#prog-q-id").value = quest.id;

  const total = Number(quest.goal_total || 0);
  const current = Number(quest.goal_current || 0);
  const unit = goalUnitFor(quest);
  const targetName = escapeHtml(quest.goal_target_name || quest.nome);
  let currentText;
  if (unit === "porcentagem") {
    currentText = `${current} / ${total}%`;
  } else if (unit === "reais") {
    currentText = `R$ ${formatReais(current)} / R$ ${formatReais(total)}`;
  } else {
    const unitLabel = goalUnitLabel(unit, total);
    currentText = `${current} / ${total} ${unitLabel}`;
  }
  const pct = progressPercent(current, total);

  $("#prog-quest-summary").innerHTML = `
    <div style="margin-bottom: 4px;">
      <span class="system-label" style="font-size: 11px;">Missão Principal</span>
      <div style="font-size: 15px; font-weight: 700; color: var(--text);">${escapeHtml(quest.nome)}</div>
    </div>
    <div>Meta: <strong>${targetName}</strong>${quest.goal_type === "treino" && formatGoalMonth(quest.goal_period_month) ? ` · ${escapeHtml(formatGoalMonth(quest.goal_period_month))}` : ""}</div>
    <div style="margin-top: 4px; color: var(--muted); font-size: 12px;">Progresso atual: <strong style="color: var(--cyan);">${escapeHtml(currentText)}</strong> (${pct}%)</div>
    ${meterShortcuts(quest)}
  `;

  const input = $("#prog-input-value");
  const label = $("#prog-input-label");
  const hint = $("#prog-hint");

  if (quest.goal_type === "livro") {
    label.textContent = "Quantas páginas você leu agora? (será somado)";
    const remaining = Math.max(0, total - current);
    hint.textContent = remaining > 0 ? `Máximo para atingir a meta: +${remaining} páginas.` : "Meta já atingida!";
    input.min = "0";
    input.max = String(remaining);
    input.step = "1";
    input.value = "";
    input.placeholder = remaining > 0 ? `Ex: ${Math.min(10, remaining)}` : "0";
  } else if (quest.goal_type === "treino") {
    label.textContent = "Quantos treinos você concluiu agora? (será somado)";
    const remaining = Math.max(0, total - current);
    hint.textContent = remaining > 0 ? `Máximo para atingir a meta: +${remaining} treinos.` : "Meta já atingida!";
    input.min = "0";
    input.max = String(remaining);
    input.step = "1";
    input.value = "";
    input.placeholder = remaining > 0 ? "Ex: 1" : "0";
  } else if (quest.goal_type === "compra") {
    label.textContent = "Quanto você guardou agora? (R$) — será somado ao total";
    const remaining = Math.max(0, Number((total - current).toFixed(2)));
    hint.textContent = remaining > 0 ? `Faltam R$ ${formatReais(remaining)} para atingir a meta.` : "Meta já atingida!";
    input.min = "0";
    input.max = String(remaining);
    input.step = "0.01";
    input.value = "";
    input.placeholder = remaining > 0 ? `Ex: ${Math.min(100, remaining).toFixed(2)}` : "0";
  } else if (quest.goal_type === "curso") {
    if (unit === "aulas") {
      label.textContent = "Quantas aulas concluídas agora? (será somado)";
      const remaining = Math.max(0, total - current);
      hint.textContent = remaining > 0 ? `Máximo para atingir a meta: +${remaining} aulas.` : "Meta já atingida!";
      input.min = "0";
      input.max = String(remaining);
      input.step = "1";
      input.value = "";
      input.placeholder = remaining > 0 ? "Ex: 1" : "0";
    } else if (unit === "horas") {
      label.textContent = "Quantas horas estudadas agora? (será somado)";
      const remaining = Math.max(0, Number((total - current).toFixed(2)));
      hint.textContent = remaining > 0 ? `Máximo para atingir a meta: +${remaining} horas.` : "Meta já atingida!";
      input.min = "0";
      input.max = String(remaining);
      input.step = "any";
      input.value = "";
      input.placeholder = remaining > 0 ? "Ex: 1.5" : "0";
    } else if (unit === "porcentagem") {
      label.textContent = "Novo percentual concluído do curso (%)";
      hint.textContent = `Informe a porcentagem atual do curso (Atual: ${current}% / Meta: 100%).`;
      input.min = "0";
      input.max = "100";
      input.step = "any";
      input.value = current || "";
      input.placeholder = `Ex: ${Math.min(100, current + 10)}`;
    }
  } else if (isDayGoal(quest.goal_type)) {
    label.textContent = "Quantos dias você concluiu agora? (será somado)";
    const remaining = Math.max(0, total - current);
    hint.textContent = remaining > 0 ? `Máximo para atingir a meta: +${remaining} dias.` : "Meta já atingida!";
    input.min = "0";
    input.max = String(remaining);
    input.step = "1";
    input.value = "";
    input.placeholder = remaining > 0 ? "Ex: 1" : "0";
  } else if (quest.goal_type === "medidor_diario") {
    const suffix = goalUnitSuffix(unit);
    const triggerPct = Math.max(1, Math.min(100, Number(quest.goal_trigger_pct || 80)));
    const triggerTarget = Number(((total * triggerPct) / 100).toFixed(2));
    const remaining = Math.max(0, Number((total - current).toFixed(2)));
    label.textContent = `Quanto você registrou agora? (${suffix}) — será somado ao total de hoje`;
    hint.textContent = remaining > 0
      ? `Meta diária dispara em ${triggerPct}% (${triggerTarget} ${suffix}). Máximo hoje: +${remaining} ${suffix}.`
      : "100% da meta diária já atingida hoje!";
    input.min = "0";
    input.max = String(remaining);
    input.step = "any";
    input.value = "";
    input.placeholder = unit === "ml" ? "Ex: 250" : unit === "unidades" ? "Ex: 1" : "Ex: 0.5";
  }

  updateProgressPreview();
  const modal = $("#progress-quest-modal");
  if (modal.showModal) modal.showModal();
  else modal.setAttribute("open", "");
}

function updateProgressPreview() {
  if (!currentProgressQuest) return;
  const quest = currentProgressQuest;
  const total = Number(quest.goal_total || 0);
  const current = Number(quest.goal_current || 0);
  const unit = goalUnitFor(quest);
  const rawVal = $("#prog-input-value").value;
  const inputNum = rawVal !== "" ? Number(rawVal) : 0;

  let newCurrent = current;
  if (unit === "porcentagem") {
    newCurrent = rawVal !== "" ? inputNum : current;
  } else {
    newCurrent = current + (rawVal !== "" ? inputNum : 0);
  }

  newCurrent = Math.max(0, Math.min(total, newCurrent));
  const pct = progressPercent(newCurrent, total);
  const isDailyMeter = quest.goal_type === "medidor_diario";
  const triggerPct = isDailyMeter ? Math.max(1, Math.min(100, Number(quest.goal_trigger_pct || 80))) : 100;
  const isComplete = isDailyMeter ? newCurrent * 100 >= total * triggerPct : newCurrent >= total;
  let text;
  if (unit === "porcentagem") {
    text = `${newCurrent}/${total}%`;
  } else if (unit === "reais") {
    text = `R$ ${formatReais(newCurrent)} / R$ ${formatReais(total)} · ${pct}%`;
  } else if (unit === "paginas") {
    text = `${newCurrent}/${total} PÁGINAS · ${pct}%`;
  } else if (unit === "aulas") {
    text = `${newCurrent}/${total} AULAS · ${pct}%`;
  } else if (unit === "treinos") {
    text = `${newCurrent}/${total} TREINOS · ${pct}%`;
  } else if (unit === "horas") {
    text = `${newCurrent}/${total} HORAS · ${pct}%`;
  } else if (unit === "litros" || unit === "ml" || unit === "unidades") {
    const suffix = goalUnitSuffix(unit);
    text = `${newCurrent}/${total} ${suffix} · ${pct}% (meta ${triggerPct}%)`;
  } else {
    text = `${newCurrent}/${total} · ${pct}%`;
  }

  const preview = $("#prog-preview-card");
  const thresholdMark = isDailyMeter && triggerPct < 100
    ? `<span class="goal-threshold-mark" style="left:${triggerPct}%"></span>`
    : "";
  preview.innerHTML = `
    <div class="goal-card${isDailyMeter ? " goal-card--daily-meter" : ""}${isComplete ? " goal-complete" : ""}">
      <div class="goal-top">
        <span class="goal-rank">Prévia: ${escapeHtml(quest.goal_target_name || quest.nome)}</span>
        <span>${escapeHtml(text)}</span>
      </div>
      <div class="goal-track" aria-label="Progresso da meta">${thresholdMark}<div class="goal-fill" style="width:${pct}%"></div></div>
    </div>
  `;
}

function closeProgressModal() {
  currentProgressQuest = null;
  const modal = $("#progress-quest-modal");
  if (modal.close) modal.close();
  else modal.removeAttribute("open");
}

async function saveQuestProgress(event) {
  event.preventDefault();
  if (!currentProgressQuest) return;
  const rawVal = $("#prog-input-value").value;
  const button = event.submitter || $("#progress-quest-form button[type=submit]");

  if (rawVal === "") return toast("Informe um valor para atualizar.");
  const inputVal = Number(rawVal);
  return persistProgress(currentProgressQuest, inputVal, button);
}

const savingProgress = new Set();

async function addMeterShortcut(button) {
  const { id, unit, amount } = button.dataset;
  const quest = loadedQuests.find(q => String(q.id) === id);
  if (!quest || quest.goal_type !== "medidor_diario" || quest.goal_unit !== unit) {
    return toast("Medidor alterado. Atualize o painel.");
  }
  return persistProgress(quest, Number(amount), button);
}

async function persistProgress(quest, amount, button) {
  if (savingProgress.has(quest.id)) return;
  const meter = quest.goal_type === "medidor_diario";
  if (!Number.isFinite(amount) || amount < 0 || (meter && !amount)) return toast("Informe um valor positivo válido.");
  const total = Number(quest.goal_total);
  const target = goalUnitFor(quest) === "porcentagem" ? amount : Number(quest.goal_current || 0) + amount;
  const shortcuts = button?.closest?.(".meter-shortcuts");
  if (!shortcuts && target > total) return toast(`O progresso não pode ultrapassar o total de ${total}.`);
  savingProgress.add(quest.id);
  shortcuts?.querySelectorAll("button").forEach(b => { b.disabled = true; });
  busy(button, true, shortcuts ? "…" : "Salvando...");
  let saved = false;
  try {
    const previousHero = currentHero;
    const result = meter
      ? await db.addDailyMeterProgress(quest.id, amount, quest.goal_unit)
      : await db.updateQuestProgress(quest.id, target);
    saved = true;
    if (currentProgressQuest?.id === quest.id) closeProgressModal();
    if (currentQuestDetail?.id === quest.id) closeQuestDetails();
    const newCurrent = Number(result.result?.goal_current ?? target);
    if (meter && !result.result?.daily_synced) {
      await loadQuests();
    } else {
      await Promise.all([loadQuests(), loadHero(), loadShop()]);
    }
    const goldAwarded = Number(result.result?.gold_awarded || 0);
    const dailySyncedName = result.result?.daily_synced ? result.result?.daily_synced_name : null;
    if (result.result?.daily_synced && showLevelUp(previousHero, currentHero, dailySyncedName)) return;
    if (meter) {
      const added = Number(result.result.added);
      if (!added) return toast("O medidor já atingiu 100% hoje.");
      const suffix = goalUnitSuffix(quest.goal_unit);
      const message = `+${added.toLocaleString("pt-BR")} ${suffix} · ${newCurrent.toLocaleString("pt-BR")}/${total.toLocaleString("pt-BR")} ${suffix}`;
      return toast(dailySyncedName ? `${message} · Diária “${dailySyncedName}” concluída!` : message);
    }
    if (goldAwarded > 0 && dailySyncedName) {
      toast(`Marco de progresso! +${goldAwarded} GOLD · Diária "${dailySyncedName}" concluída!`);
    } else if (goldAwarded > 0) {
      toast(`Marco de progresso atingido! +${goldAwarded} GOLD.`);
    } else if (newCurrent >= total && dailySyncedName) {
      toast(`Meta concluída! 🏆 Diária "${dailySyncedName}" concluída hoje!`);
    } else if (newCurrent >= total) {
      toast("Parabéns! Meta concluída com sucesso! 🏆");
    } else if (dailySyncedName) {
      toast(`Progresso atualizado! Diária "${dailySyncedName}" marcada hoje.`);
    } else {
      toast("Progresso atualizado com sucesso!");
    }
  } catch (error) {
    toast(saved ? "Progresso salvo. Atualize o painel para ver o total." : error.message || "Erro ao salvar progresso.");
  } finally {
    savingProgress.delete(quest.id);
    shortcuts?.querySelectorAll("button").forEach(b => { b.disabled = false; });
    busy(button, false);
  }
}

function processImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      return reject(new Error("Por favor, selecione um arquivo de imagem valido."));
    }
    const isGif = file.type === "image/gif";
    // O banco limita a URL inteira a 512 KiB, incluindo o prefixo e o Base64.
    if (isGif && 22 + 4 * Math.ceil(file.size / 3) > 524288) {
      return reject(new Error("GIF muito grande. Escolha um GIF de até 383 KB ou use um link direto."));
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target.result;
      if (isGif && !/^data:image\/gif;base64,R0lGOD[dl]h/.test(src)) {
        return reject(new Error("Arquivo GIF inválido."));
      }
      const img = new Image();
      img.onload = () => {
        if (isGif) return resolve(src);
        const canvas = document.createElement("canvas");
        const maxDim = 320;
        let w = img.width, h = img.height;
        if (w > h) {
          if (w > maxDim) { h = Math.round((h * maxDim) / w); w = maxDim; }
        } else {
          if (h > maxDim) { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error("Erro ao processar imagem."));
      img.src = src;
    };
    reader.onerror = () => reject(new Error("Erro ao ler arquivo."));
    reader.readAsDataURL(file);
  });
}

async function openAvatarModal() {
  avatarSelection++;
  const userId = activeUserId;
  pendingAvatarData = null;
  const originalButton = $("#btn-original-avatar");
  originalButton.hidden = true;
  originalButton.onclick = null;
  $("#avatar-status").textContent = "GIF animado de até 383 KB ou foto estática.";
  const currentSrc = $("#hero-avatar") ? $("#hero-avatar").src : "assets/avatar-placeholder.svg?v=20260921-1";
  $("#avatar-modal-preview").src = currentSrc;
  $("#avatar-url-input").value = "";
  $("#avatar-file-input").value = "";
  const modal = $("#avatar-modal");
  if (modal.showModal) modal.showModal();
  else modal.setAttribute("open", "");
  const original = await db.getOriginalAvatar().catch(() => null);
  if (!original || userId !== activeUserId || !modal.open) return;
  originalButton.hidden = false;
  originalButton.onclick = () => {
    avatarSelection++;
    $("#avatar-file-input").value = "";
    previewAvatar(original, "Foto original selecionada. Toque em Salvar Foto para restaurar.");
  };
}

function closeAvatarModal() {
  const modal = $("#avatar-modal");
  if (modal.close) modal.close();
  else modal.removeAttribute("open");
}

function previewAvatar(src, message) {
  pendingAvatarData = src;
  $("#avatar-modal-preview").src = src || $("#hero-avatar").src;
  $("#avatar-url-input").value = "";
  $("#avatar-status").textContent = message;
}

async function handleAvatarFileSelect(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const selection = ++avatarSelection;
  previewAvatar(null, "Carregando imagem...");
  try {
    const dataUrl = await processImageFile(file);
    if (selection !== avatarSelection) return;
    previewAvatar(dataUrl, "Prévia pronta. Toque em Salvar Foto para confirmar.");
  } catch (error) {
    if (selection === avatarSelection) $("#avatar-status").textContent = error.message;
  }
}

async function saveAvatar() {
  const urlVal = $("#avatar-url-input").value.trim();
  const finalAvatar = urlVal || pendingAvatarData;
  if (!finalAvatar) {
    $("#avatar-status").textContent = "Escolha uma imagem ou informe um link.";
    return;
  }
  if (urlVal && (!/^https?:\/\//i.test(urlVal) || !$("#avatar-url-input").checkValidity() || urlVal.length > 4096)) {
    $("#avatar-status").textContent = "Informe um link de imagem válido com http ou https.";
    return;
  }
  const button = $("#btn-save-avatar");
  busy(button, true, "Salvando...");
  try {
    await db.setAvatar(finalAvatar);
    renderAvatar(finalAvatar);
    closeAvatarModal();
    toast("Foto de perfil atualizada!");
  } catch (error) {
    $("#avatar-status").textContent = error.message || "Erro ao salvar foto.";
  } finally {
    busy(button, false);
  }
}

async function resetAvatarDefault() {
  const button = $("#btn-reset-avatar-default");
  busy(button, true, "Restaurando...");
  try {
    await db.setAvatar(null);
    renderAvatar(null);
    closeAvatarModal();
    toast("Foto padrão restaurada!");
  } catch (error) {
    toast(error.message || "Erro ao restaurar foto padrão.");
  } finally {
    busy(button, false);
  }
}

async function addQuest(event) {
  event.preventDefault();
  const name = $("#q-nome").value.trim();
  const description = $("#q-descricao").value.trim();
  const button = event.submitter || $("#quest-form button[type=submit]");
  const type = $("#q-tipo").value;
  const weeklyTarget = Number($("#q-semanal").value);
  if (!name) return toast("Digite o nome da quest.");

  let goal = null;
  try {
    goal = getGoalFromForm("q");
  } catch (err) {
    return toast(err.message);
  }

  const linkedDailyQuestId = dailyLinkFromForm("q", type);

  busy(button, true);
  try {
    const practiceField = $("#q-practice-atrib");
    // O campo legado de XP só aceita os quatro atributos originais.
    const legacyAttribute = practiceField.value === "masculinidade" ? "forca" : practiceField.value || "forca";
    if (type === "diaria") {
      await db.saveDailyQuest(null, { name, description, weeklyTarget, attribute: legacyAttribute,
        practice: practiceField.value, avoid: $("#q-mode").value === "avoid" });
    } else {
      const created = await db.addQuest(name, type, legacyAttribute, weeklyTarget, goal, description, linkedDailyQuestId);
      if (!practiceField.disabled && practiceField.value) await db.setQuestPracticeAttribute(created.id, practiceField.value);
    }
    $("#q-mode").value = "do";
    $("#q-nome").value = "";
    $("#q-descricao").value = "";
    $("#q-practice-atrib").value = "";
    $("#q-goal-type").value = "";
    if ($("#q-linked-daily")) $("#q-linked-daily").value = "";
    $("#q-side-daily").value = "";
    $("#q-goal-livro-nome").value = "";
    $("#q-goal-livro-total").value = "";
    $("#q-goal-livro-current").value = "0";
    $("#q-goal-curso-nome").value = "";
    $("#q-goal-curso-unit").value = "aulas";
    $("#q-goal-curso-total").value = "";
    $("#q-goal-curso-current").value = "0";
    $("#q-goal-treino-nome").value = "";
    $("#q-goal-treino-mes").value = currentMonthInputValue();
    $("#q-goal-treino-total").value = "";
    $("#q-goal-treino-current").value = "0";
    $("#q-goal-compra-nome").value = "";
    $("#q-goal-compra-total").value = "";
    $("#q-goal-compra-current").value = "0";
    if ($("#q-goal-medidor-nome")) $("#q-goal-medidor-nome").value = "";
    if ($("#q-goal-medidor-unit")) $("#q-goal-medidor-unit").value = "litros";
    if ($("#q-goal-medidor-total")) $("#q-goal-medidor-total").value = "";
    if ($("#q-goal-medidor-current")) $("#q-goal-medidor-current").value = "0";
    if ($("#q-goal-medidor-trigger")) $("#q-goal-medidor-trigger").value = "80";
    syncWeeklyField();
    syncGoalFields();
    await loadQuests();
    toast(type === "diaria" ? "Rotina diaria adicionada." : "Quest adicionada.");
  } catch (error) {
    toast(error.message);
  } finally {
    busy(button, false);
  }
}

function showLevelUp(before, after, questName) {
  const level = Number(after?.nivel);
  if (!(level > Number(before?.nivel)) || before.user_id !== after.user_id) return false;
  const modal = $("#level-up-modal");
  const gold = Math.max(0, Number(after.gold || 0) - Number(before.gold || 0));
  $("#level-up-number").textContent = level;
  $("#level-up-title").textContent = titleFor(level);
  const unlock = $("#level-up-unlock");
  if (unlock) {
    unlock.textContent = ({
      15: "Arena liberada! Acesse BOSS para começar.",
      16: "Sobrevivência liberada! Agora o Boss contra-ataca.",
      17: "Seus cinco atributos agora influenciam o combate.",
      18: "Morte e ressurreição ativas. Zerar a vida custa 20% do Gold e 25% do XP deste nível.",
      19: "Missões especiais liberadas! Veja os quatro desafios na arena.",
      20: "Loja de sobrevivência liberada! Escolha um item por dia.",
      21: "Transformações liberadas! O Boss muda de fase com 60% e 30% de vida."
    })[level] || "";
    unlock.hidden = !unlock.textContent;
  }
  $("#level-up-quest").textContent = questName
    ? `Você subiu de nível ao concluir “${questName}”!`
    : "Você subiu de nível!";
  $("#level-up-gold").textContent = gold ? `+${formatGold(gold)} GOLD` : "";
  $("#level-up-gold").hidden = !gold;
  if (!modal.open) modal.showModal();
  return true;
}

async function completeQuest(id, button, quest = loadedQuests.find(q => String(q.id) === String(id))) {
  const owner = activeUserId;
  busy(button, true);
  try {
    const isDaily = quest && quest.tipo === "diaria";
    const isSide = quest && quest.tipo === "side";
    const previousHero = currentHero;
    const prevGold = currentHero ? Number(currentHero.gold || 0) : 0;
    const result = await db.completeQuest(id);
    if (owner !== activeUserId) return;
    const leveledUp = showLevelUp(previousHero, result.hero, quest?.nome);
    await refresh();
    if (leveledUp || owner !== activeUserId) return;

    const newGold = Number(result.hero.gold || 0);
    const goldGained = Math.max(0, newGold - prevGold);
    const standardGold = isDaily ? 7 : isSide ? 3 : 0;
    
    if (isSide && quest.linked_daily_quest_id) {
      const daily = loadedQuests.find(q => q.id === quest.linked_daily_quest_id && q.tipo === "diaria");
      const message = daily?.status === "concluida" ? `Side Quest concluída • ${daily.nome} em dia` : "Side Quest concluída";
      toast(message + (goldGained > 0 ? ` • +${goldGained} GOLD` : ""));
    } else if (goldGained > standardGold && !globalThis.WeeklyBoss?.wonNow()) {
      toast(`⭐ Marco de rotina concluído! +10 EXP • +${goldGained} GOLD!`);
    } else {
      const expEarned = isDaily || isSide ? 10 : 30;
      const goldBonus = goldGained > 0 ? ` • +${goldGained} GOLD` : "";
      const message = isLifeDaily(quest) ? "Consulta ao Life Design registrada" : "Quest concluída";
      toast(`${message}: +${expEarned} EXP${goldBonus}`);
    }
  } catch (error) {
    if (owner !== activeUserId) return;
    if (isLifeDaily(quest)) {
      // Outra aba pode ter concluído a mesma diária enquanto as metas carregavam.
      await refresh();
      if (owner === activeUserId && !loadedQuests.some(q => q.id === id && q.status === "concluida")) {
        toast("Não foi possível registrar a consulta. Toque em LIFE para tentar novamente.");
      }
    } else toast(error.message);
  } finally {
    busy(button, false);
  }
}

async function deleteQuest(id, button) {
  if (!confirm("Remover esta quest?")) return;
  busy(button, true);
  try {
    await db.deleteQuest(id);
    await loadQuests();
    toast("Quest removida.");
  } catch (error) {
    toast(error.message);
  } finally {
    busy(button, false);
  }
}

async function resetDailies(button) {
  busy(button, true);
  try {
    await db.resetDailies();
    await loadQuests();
    toast("Rotinas sincronizadas.");
  } catch (error) {
    toast(error.message);
  } finally {
    busy(button, false);
  }
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(date);
}

async function loadHistory() {
  const userId = activeUserId;
  try {
    const rows = await db.getHistorico(50);
    if (userId !== activeUserId) return;
    $("#hist-list").innerHTML = rows.length
      ? rows
          .slice(0, 50)
          .map(
            (item) =>
              `<article class="history-item"><div class="history-title">${escapeHtml(
                item.acao
              )}</div><div class="history-meta"><span class="badge">+${item.exp_ganho} EXP</span><span class="badge">NV.${
                item.nivel_atual
              }</span><span class="badge">${escapeHtml(formatDate(item.created_at))}</span></div></article>`
          )
          .join("")
      : `<p class="state-text">Nenhum registro ainda.</p>`;
  } catch (error) {
    toast(error.message);
  }
}

async function exportData() {
  try {
    const data = await db.exportAll(),
      url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })),
      link = document.createElement("a");
    link.href = url;
    link.download = `rpg-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast("Backup exportado.");
  } catch (error) {
    toast(error.message);
  }
}

async function resetData() {
  if (!confirm("Apagar o progresso do herói, as missões e o histórico? Essa ação não pode ser desfeita.")) return;
  try {
    await db.resetAll();
    await refresh();
    toast("Dados resetados.");
  } catch (error) {
    toast(error.message);
  }
}

function showTab(name) {
  if (name === "boss" && !globalThis.WeeklyBoss?.canEnter()) name = "daily-quests";
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === name));
  document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.toggle("active", panel.id === `tab-${name}`));
  globalThis.WeeklyBoss?.tab(name);
}

function updateLifeDesignAccess() {
  const dockButton = $("#btn-dock-life-design");
  const dockLabel = $("#dock-life-design-label");

  if (dockButton) {
    dockButton.classList.remove("dock-module--locked");
    dockButton.classList.add("is-available");
    dockButton.removeAttribute("disabled");
    dockButton.setAttribute("aria-label", "Abrir Life Design");
  }
  if (dockLabel) dockLabel.textContent = "LIFE";
}

function bindSystemDock() {
  const dock = $("#system-dock");
  const homeButton = $("#btn-dock-home");
  const lifeDesignButton = $("#btn-dock-life-design");
  if (!dock || !homeButton || !lifeDesignButton) return;

  const updateDockVisibility = () => {
    const isMobile = window.matchMedia("(max-width: 619px)").matches;
    const currentY = Math.max(0, window.scrollY || 0);
    const movedDown = currentY > lastDockScrollY + 8;
    const movedUp = currentY < lastDockScrollY - 8;

    if (!isMobile || currentY <= 12 || movedUp) dock.classList.remove("is-hidden");
    else if (movedDown) dock.classList.add("is-hidden");

    lastDockScrollY = currentY;
  };

  homeButton.onclick = () => {
    showTab("daily-quests");
    dock.classList.remove("is-hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  lifeDesignButton.onclick = () => {
    showTab("life-design");
    loadLifeDesign({ visit: true });
    dock.classList.remove("is-hidden");
    $(".tabs").scrollIntoView({block: "start"});
    lastDockScrollY = window.scrollY;
  };

  let isScrollFramePending = false;
  window.addEventListener("scroll", () => {
    if (isScrollFramePending) return;
    isScrollFramePending = true;
    window.requestAnimationFrame(() => {
      updateDockVisibility();
      isScrollFramePending = false;
    });
  }, { passive: true });
  window.addEventListener("resize", updateDockVisibility, { passive: true });
  updateDockVisibility();
}

async function login(event) {
  event.preventDefault();
  const button = event.submitter || $("#auth-form button[type=submit]");
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  busy(button, true, button.dataset?.mode === "signup" ? "Criando..." : "Entrando...");
  try {
    if (button.dataset?.mode === "signup") {
      const data = await db.signUp(email, password);
      toast(data.session ? "Conta criada." : "Conta criada. Confirme o email para entrar.");
    } else {
      await db.signIn(email, password);
      toast("Login realizado.");
    }
  } catch (error) {
    toast(error.message);
  } finally {
    busy(button, false);
  }
}

async function boot(session) {
  const root = document.documentElement;
  if (activeUserId !== session?.user.id) {
    if ($("#weekly-alert")) $("#weekly-alert").hidden = true;
    savingSuggestionSetting = false;
    if ($("#reset-settings")) $("#reset-settings").open = false;
    for (const id of ["shop-categories", "gold-history-list", "custom-rewards-list"]) {
      $("#" + id)?.replaceChildren();
    }
    $("#custom-reward-form")?.reset();
    if ($("#config-log-section")) {
      $("#config-log-section").hidden = true;
      $("#btn-toggle-log").setAttribute("aria-expanded", "false");
      $("#hist-list").replaceChildren();
    }
    closeQuestSuggestion();
    globalThis.WeeklyBoss?.reset();
  }
  if (!session) {
    activeUserId = null;
    currentHero = null;
    renderAvatar(null);
    setAppVisible(false);
    root.removeAttribute("data-starting");
    return;
  }
  const userId = session.user.id;
  if (activeUserId === userId) {
    if (!root.hasAttribute("data-starting")) await refresh();
    return;
  }
  activeUserId = userId;
  loadPanelOptions(userId);
  root.setAttribute("data-starting", "");
  try {
    panelDay = null;
    await syncDay();
    if (activeUserId !== userId) return;
    // O primeiro quadro do painel já deve ter a cor das missões atuais.
    const [, , avatar] = await Promise.all([
      loadHero(), loadQuests(), db.getAvatar().catch(() => null),
    ]);
    if (activeUserId !== userId) return;
    renderAvatar(avatar);
    const accEmail = $("#account-email");
    if (accEmail) accEmail.textContent = session.user.email;
    setAppVisible(true);
    root.removeAttribute("data-starting");
    loadShop();
    checkWeeklyReminders(true);
    checkQuestSuggestion();
  } catch (error) {
    if (activeUserId === userId) {
      console.error(error);
      startupFailed();
    }
  }
}

const CYBER_THEME_ICONS = {
  light: '<svg class="cyber-theme-svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"><circle cx="8" cy="8" r="3.2" stroke-width="1.4"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/><line x1="8" y1="1" x2="8" y2="3.2" stroke-width="1.4" stroke-linecap="round"/><line x1="8" y1="12.8" x2="8" y2="15" stroke-width="1.4" stroke-linecap="round"/><line x1="1" y1="8" x2="3.2" y2="8" stroke-width="1.4" stroke-linecap="round"/><line x1="12.8" y1="8" x2="15" y2="8" stroke-width="1.4" stroke-linecap="round"/><line x1="3" y1="3" x2="4.5" y2="4.5" stroke-width="1.2" stroke-linecap="round"/><line x1="11.5" y1="11.5" x2="13" y2="13" stroke-width="1.2" stroke-linecap="round"/><line x1="3" y1="13" x2="4.5" y2="11.5" stroke-width="1.2" stroke-linecap="round"/><line x1="11.5" y1="4.5" x2="13" y2="3" stroke-width="1.2" stroke-linecap="round"/></svg>',
  dark: '<svg class="cyber-theme-svg" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"><path d="M13.2 9.5A5.8 5.8 0 1 1 6.5 2.8a4.8 4.8 0 0 0 6.7 6.7z" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6" cy="8" r="1.2" fill="currentColor"/><line x1="10.5" y1="2.5" x2="14" y2="2.5" stroke-width="1.2" stroke-linecap="round"/><line x1="12" y1="4.5" x2="14.5" y2="4.5" stroke-width="1" stroke-linecap="round"/></svg>'
};

function applyTheme(theme) {
  const isLight = theme === "light";
  document.documentElement.setAttribute("data-theme", isLight ? "light" : "dark");
  try {
    localStorage.setItem("rpg_theme", isLight ? "light" : "dark");
  } catch (_) {}

  const iconSvg = isLight ? CYBER_THEME_ICONS.dark : CYBER_THEME_ICONS.light;
  const label = isLight ? "ESCURO" : "CLARO";

  document.querySelectorAll(".theme-toggle-icon").forEach((el) => {
    el.innerHTML = iconSvg;
  });
  document.querySelectorAll(".theme-toggle-text").forEach((el) => {
    el.textContent = label;
  });
  $("#btn-toggle-theme-config").checked = isLight;
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  const next = current === "light" ? "dark" : "light";
  applyTheme(next);
  toast(`Modo ${next === "light" ? "Claro" : "Escuro"} ativado!`);
}

function initEnergy() {
  const toggle = $("#energy-enabled");
  const note = $("#energy-note");
  const description = note.textContent;
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  let enabled = true;
  try {
    enabled = localStorage.getItem("rpg_energy") !== "off";
  } catch (_) {}

  function render() {
    toggle.disabled = Boolean(reduced?.matches);
    toggle.checked = enabled && !toggle.disabled;
    note.textContent = toggle.disabled ? "Efeitos pausados pelo movimento reduzido do dispositivo." : description;
    document.documentElement.setAttribute("data-energy", toggle.checked ? "on" : "off");
  }

  toggle.onchange = () => {
    enabled = toggle.checked;
    render();
    try {
      localStorage.setItem("rpg_energy", enabled ? "on" : "off");
    } catch (_) {
      toast("Preferência aplicada só nesta sessão.");
    }
  };
  reduced?.addEventListener?.("change", render);
  render();
}

function initTheme() {
  initEnergy();
  let theme = "dark";
  try {
    theme = localStorage.getItem("rpg_theme") || "dark";
  } catch (_) {}
  applyTheme(theme);

  $("#btn-toggle-theme-config").onchange = event => applyTheme(event.currentTarget.checked ? "light" : "dark");
  const toggleButtons = document.querySelectorAll(".btn-theme-toggle");
  toggleButtons.forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      toggleTheme();
    };
  });
}

// Preferências visuais locais por jogador. As sugestões continuam salvas no perfil.
function loadPanelOptions(userId) {
  const gold = $("#show-hero-gold");
  const values = $("#show-practice-values");
  if (!gold || !values) return;
  const key = "rpg_panel_" + userId;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch (_) {}
  gold.checked = saved?.gold === true;
  values.checked = saved?.values === true;
  function apply() {
    $("#hero-balance").hidden = !gold.checked;
    $(".practice-attributes").classList.toggle("show-values", values.checked);
  }
  gold.onchange = values.onchange = () => {
    apply();
    try {
      localStorage.setItem(key, JSON.stringify({gold: gold.checked, values: values.checked}));
    } catch (_) {
      toast("Preferência aplicada só nesta sessão.");
    }
  };
  apply();
}

function bind() {
  initTheme();
  $("#q-mode").onchange = () => syncDailyMode("q");
  $("#edit-q-mode").onchange = () => syncDailyMode("edit-q");
  const checkDay = async () => {
    if (document.hidden || !activeUserId || !panelDay || panelDay === currentManausDayKey()) return;
    const before = currentHero;
    closeQuestSuggestion();
    if (currentQuestDetail) closeQuestDetails();
    await refresh();
    if (before && currentHero) showLevelUp(before, currentHero, "Fechamento das diárias");
    await checkQuestSuggestion();
  };
  document.addEventListener("visibilitychange", checkDay);
  setInterval(checkDay, 30000);
  bindSystemDock();
  globalThis.WeeklyBoss?.bind();
  $("#auth-form").onsubmit = login;
  $("#btn-signup").onclick = (event) => {
    event.preventDefault();
    login({ preventDefault() {}, submitter: event.currentTarget });
  };
  $("#btn-logout").onclick = async () => {
    await db.signOut();
    await boot(null);
  };
  $("#quest-form").onsubmit = addQuest;
  $("#hero-panel").onclick = openProfilePanel;
  $("#hero-panel").onkeydown = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openProfilePanel();
    }
  };
  $("#btn-close-profile").onclick = () => showTab("daily-quests");
  $("#q-tipo").onchange = () => {
    syncWeeklyField();
    syncGoalFields();
  };
  $("#q-goal-type").onchange = syncGoalFields;
  $("#q-goal-curso-unit").onchange = syncGoalFields;
  syncWeeklyField();
  syncGoalFields();

  $(".tabs").onclick = (event) => {
    const tab = event.target.closest("[data-tab]");
    if (tab) {
      showTab(tab.dataset.tab);
      if (tab.dataset.tab === "config" && window.matchMedia("(max-width: 619px)").matches) {
        $(".tabs").scrollIntoView({block: "start"});
      }
      if (tab.dataset.tab === "loja") loadShop();
      if (tab.dataset.tab === "life-design") loadLifeDesign({ visit: true });
    }
  };

  document.body.onclick = (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "complete") completeQuest(button.dataset.id, button);
    else if (button.dataset.action === "meter-add") addMeterShortcut(button);
    else if (button.dataset.action === "failure") recordFailure(button);
    else if (button.dataset.action === "details") openQuestDetails(button.dataset.id);
    else if (button.dataset.action === "edit") openEditModal(button.dataset.id);
    else if (button.dataset.action === "delete") deleteQuest(button.dataset.id, button);
    else if (button.dataset.action === "progress") openProgressModal(button.dataset.id);
    else if (button.dataset.action === "detail-complete") {
      closeQuestDetails();
      completeQuest(button.dataset.id, button);
    }
    else if (button.dataset.action === "detail-progress") {
      closeQuestDetails();
      openProgressModal(button.dataset.id);
    }
    else if (button.dataset.action === "redeem") redeemShopReward(button);
    else if (button.dataset.action === "delete-custom-reward") removeCustomReward(button);
    else if (button.dataset.action === "life-details") openLifeDetails(button.dataset.id);
    else if (button.dataset.action === "life-add") openLifeGoalModal(null, button.dataset.horizon);
    else if (button.dataset.action === "open-life") {
      if (currentQuestDetail) closeQuestDetails();
      $("#btn-dock-life-design").click();
    }
    else if (button.dataset.action === "life-retry") loadLifeDesign({ visit: true });
  };

  $("#custom-reward-form").onsubmit = createCustomReward;
  $("#gold-history-filter").onchange = loadShop;

  $("#edit-q-tipo").onchange = () => {
    syncEditWeeklyField();
    syncEditGoalFields();
  };
  $("#edit-q-goal-type").onchange = syncEditGoalFields;
  $("#edit-q-goal-curso-unit").onchange = syncEditGoalFields;
  $("#edit-quest-form").onsubmit = saveQuestEdit;
  $("#btn-close-edit-modal").onclick = closeEditModal;
  $("#btn-cancel-edit").onclick = closeEditModal;
  $("#edit-quest-modal").onclick = (event) => {
    if (event.target === $("#edit-quest-modal")) closeEditModal();
  };

  $("#progress-quest-form").onsubmit = saveQuestProgress;
  $("#prog-input-value").oninput = updateProgressPreview;
  $("#btn-close-progress-modal").onclick = closeProgressModal;
  $("#btn-cancel-progress").onclick = closeProgressModal;
  $("#progress-quest-modal").onclick = (event) => {
    if (event.target === $("#progress-quest-modal")) closeProgressModal();
  };

  $("#btn-accept-suggestion").onclick = acceptQuestSuggestion;
  $("#btn-dismiss-suggestion").onclick = dismissQuestSuggestion;
  $("#daily-signal-enabled").onchange = toggleDailySuggestion;
  $("#review-daily-signal").onclick = () => checkQuestSuggestion(true);
  document.addEventListener("close", showQueuedSuggestion, true);
  document.addEventListener("visibilitychange", showQueuedSuggestion);
  $("#btn-close-detail-modal").onclick = closeQuestDetails;
  $("#btn-detail-edit").onclick = () => {
    if (!currentQuestDetail) return;
    const id = currentQuestDetail.id;
    closeQuestDetails();
    openEditModal(id);
  };
  $("#btn-detail-cancel").onclick = cancelQuestFromDetails;
  $("#quest-detail-modal").onclick = (event) => {
    if (event.target === $("#quest-detail-modal")) closeQuestDetails();
  };

  function closeLifeGoalModal() {
    const modal = $("#life-goal-modal");
    if (modal && modal.close) modal.close(); else if (modal) modal.removeAttribute("open");
  }
  $("#btn-close-life-goal-modal").onclick = closeLifeGoalModal;
  $("#btn-cancel-life-goal").onclick = closeLifeGoalModal;
  $("#life-goal-modal").onclick = (event) => {
    if (event.target === $("#life-goal-modal")) closeLifeGoalModal();
  };
  $("#life-goal-form").onsubmit = handleLifeGoalSubmit;

  const lifeDetails = $("#life-details");
  $("#life-detail-close").onclick = () => lifeDetails.close();
  lifeDetails.onclick = event => {
    if (event.target === lifeDetails) lifeDetails.close();
  };
  $("#life-edit").onclick = () => openLifeGoalModal(lifeDetails.dataset.id);
  $("#life-delete").onclick = () => handleLifeGoalDelete(lifeDetails.dataset.id);
  $("#life-add-child").onclick = () => {
    const parent = loadedLifeGoals.find(g => g.id === lifeDetails.dataset.id);
    if (parent && nextHorizon[parent.horizon]) openLifeGoalModal(null, nextHorizon[parent.horizon], parent.id);
  };

  document.body.onkeydown = (event) => {
    const card = event.target.closest?.(".quest-item[data-action='details']");
    if (card && event.target === card && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openQuestDetails(card.dataset.id);
    }
  };

  $("#btn-edit-practice").onclick = openPracticeEditor;
  $("#btn-close-practice").onclick = () => $("#practice-modal").close();
  $("#btn-change-avatar").onclick = openAvatarModal;
  $("#btn-close-avatar-modal").onclick = closeAvatarModal;
  $("#btn-select-avatar-file").onclick = () => $("#avatar-file-input").click();
  $("#avatar-file-input").onchange = handleAvatarFileSelect;
  $("#avatar-url-input").oninput = () => {
    avatarSelection++;
    const url = $("#avatar-url-input").value.trim();
    pendingAvatarData = null;
    $("#avatar-file-input").value = "";
    $("#avatar-modal-preview").src = url || $("#hero-avatar").src;
    $("#avatar-status").textContent = url ? "Confira a prévia antes de salvar." : "";
  };
  $("#btn-save-avatar").onclick = saveAvatar;
  $("#btn-reset-avatar-default").onclick = resetAvatarDefault;
  $("#avatar-modal").onclick = (event) => {
    if (event.target === $("#avatar-modal")) closeAvatarModal();
  };

  $("#btn-export").onclick = exportData;
  $("#btn-reset-data").onclick = resetData;
  $("#btn-open-shop").onclick = () => {
    showTab("loja");
    $("#btn-back-config").focus({preventScroll: true});
    $(".tabs").scrollIntoView({block: "start"});
    loadShop();
  };
  $("#btn-back-config").onclick = () => {
    showTab("config");
    $("#btn-open-shop").focus();
  };
  $("#btn-toggle-log").onclick = event => {
    const logSection = $("#config-log-section");
    logSection.hidden = !logSection.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!logSection.hidden));
    if (!logSection.hidden) loadHistory();
  };
}

async function init() {
  bind();
  $("#weekly-focus-summary").onclick = event => {
    const id = event.target.closest("[data-focus-id]")?.dataset.focusId;
    if (id) openQuestDetails(id);
  };
  $("#weekly-dismiss").onclick = () => { $("#weekly-alert").hidden = true; };
  $("#weekly-jump").onclick = jumpToWeeklyFocus;
  navigator.serviceWorker?.addEventListener("message", event => {
    if (event.data === "weekly-focus" && activeUserId) jumpToWeeklyFocus();
  });
  $("#weekly-notifications").onclick = async () => {
    if (Notification.permission === "default") await Notification.requestPermission();
    updateNotificationButton();
    toast(Notification.permission === "granted" ? "Lembretes ativos com o RPG aberto." : "Permita notificações nas configurações do navegador.");
  };
  setInterval(() => checkWeeklyReminders(), 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkWeeklyReminders(); });
  const session = await db.getSession();
  db.onAuthChange((nextSession) => boot(nextSession));
  await boot(session);
}

init().catch((error) => {
  console.error(error);
  startupFailed();
});

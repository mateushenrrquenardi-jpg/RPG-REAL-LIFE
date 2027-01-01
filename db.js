/* global supabase */

/**
 * Camada de dados do Supabase.
 * A chave abaixo e publica por projeto: a protecao dos dados e feita pelas
 * politicas RLS configuradas no PostgreSQL, nunca por uma chave secreta no site.
 */
const db = (() => {
  const PROJECT_URL = "https://eddapoexxzlxicqkvxts.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_6LMr2SeR4m0zyTGwtpB2fw_ZEwvHu4Q";
  const client = supabase.createClient(PROJECT_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  const MAX_METADATA_AVATAR_LEN = 512;
  let avatarMetadataCleanupPromise = null;

  function isOversizedAvatarMetadata(value) {
    return typeof value === "string" && (value.startsWith("data:") || value.length > MAX_METADATA_AVATAR_LEN);
  }

  async function migrateOversizedAvatarMetadata(user) {
    const metaAvatar = user?.user_metadata?.custom_avatar;
    if (!isOversizedAvatarMetadata(metaAvatar)) return;
    if (!avatarMetadataCleanupPromise) {
      avatarMetadataCleanupPromise = (async () => {
        if (!safeStorageGet(`rpg_avatar_${user.id}`)) {
          safeStorageSet(`rpg_avatar_${user.id}`, metaAvatar);
        }
        const { error } = await client.auth.updateUser({ data: { custom_avatar: null } });
        if (!error) {
          await client.auth.refreshSession();
        }
      })().finally(() => {
        avatarMetadataCleanupPromise = null;
      });
    }
    await avatarMetadataCleanupPromise;
  }

  async function requireUser() {
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) throw new Error("Faca login para acessar seu RPG.");
    if (isOversizedAvatarMetadata(data.user.user_metadata?.custom_avatar)) {
      await migrateOversizedAvatarMetadata(data.user);
    }
    return data.user;
  }

  function throwOnError(error) {
    if (error) throw new Error(error.message);
  }

  function safeStorageGet(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function safeStorageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { /* armazenamento opcional */ }
  }

  function safeStorageRemove(key) {
    try { localStorage.removeItem(key); } catch (_) { /* armazenamento opcional */ }
  }

  function questRpcPayload(id, nome, tipo, atributo, weeklyTarget, goal, description = "", linkedDailyQuestId = null) {
    return {
      p_quest_id: id,
      p_nome: nome,
      p_tipo: tipo,
      p_atributo: atributo,
      p_weekly_target: Number(weeklyTarget || 7),
      p_goal_type: goal?.type || null,
      p_goal_target_name: goal?.targetName || null,
      p_goal_unit: goal?.unit || null,
      p_goal_total: goal?.total != null ? Number(goal.total) : null,
      p_goal_current: goal?.current != null ? Number(goal.current) : 0,
      p_goal_period_month: goal?.periodMonth || null,
      p_descricao: description.trim() || null,
      p_linked_daily_quest_id: ["principal", "side"].includes(tipo) && linkedDailyQuestId ? linkedDailyQuestId : null,
      p_goal_trigger_pct: goal?.triggerPct != null ? Number(goal.triggerPct) : 80,
    };
  }

  async function signUp(email, password) {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.href.split("#")[0] },
    });
    throwOnError(error);
    return data;
  }

  async function signIn(email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    throwOnError(error);
    return data;
  }

  async function signOut() {
    const { error } = await client.auth.signOut();
    throwOnError(error);
  }

  async function getSession() {
    const { data, error } = await client.auth.getSession();
    throwOnError(error);
    return data.session;
  }

  async function getHero() {
    await requireUser();
    const { data, error } = await client.from("profiles").select("*").single();
    throwOnError(error);
    return data;
  }

  async function getQuests() {
    await requireUser();
    const [{ data, error }, { data: routineState, error: stateError }, avoidance] = await Promise.all([
      client.from("quests").select("*").order("created_at", { ascending: true }),
      client.rpc("get_daily_routine_state"),
      client.rpc("get_avoidance_state"),
    ]);
    throwOnError(error);
    throwOnError(stateError);
    throwOnError(avoidance.error);
    const stateByQuest = new Map((routineState || []).map((state) => [state.quest_id, state]));
    const avoidByQuest = new Map(avoidance.data.map(state => [state.quest_id, state]));
    return data.map(quest => ({
      ...quest, routine: stateByQuest.get(quest.id) || null, avoidance: avoidByQuest.get(quest.id) || null,
    }));
  }

  async function saveDailyQuest(id, { name, description, weeklyTarget, attribute, practice, avoid }) {
    const { data, error } = await client.rpc("save_daily_quest", {
      p_quest_id: id, p_nome: name, p_descricao: description || null,
      p_weekly_target: weeklyTarget, p_atributo: attribute,
      p_practice_attribute: practice || null, p_avoid: avoid,
    });
    throwOnError(error);
    return data;
  }

  async function setDailyFailure(id, day, failed) {
    const { error } = await client.rpc("set_daily_failure", {
      p_quest_id: id, p_day: day, p_failed: failed,
    });
    throwOnError(error);
  }

  async function getHistorico(limit = null) {
    await requireUser();
    let query = client.from("history").select("*").order("created_at", { ascending: false });
    if (limit != null) query = query.limit(Math.max(1, Math.min(Number(limit), 250)));
    const { data, error } = await query;
    throwOnError(error);
    return data;
  }

  async function getGoldHistory(limit = null) {
    await requireUser();
    let query = client.from("gold_transactions").select("*").order("created_at", { ascending: false });
    if (limit != null) query = query.limit(Math.max(1, Math.min(Number(limit), 250)));
    const { data, error } = await query;
    throwOnError(error);
    return data || [];
  }

  async function getCustomRewards() {
    await requireUser();
    const { data, error } = await client.from("custom_rewards").select("*").order("created_at", { ascending: false });
    throwOnError(error);
    return data || [];
  }

  async function getHeroOverview() {
    const { data, error } = await client.rpc("get_hero_overview");
    throwOnError(error);
    return data;
  }

  async function getWeeklyBoss() {
    const { data, error } = await client.rpc("get_weekly_boss");
    throwOnError(error);
    return data;
  }

  async function bossAction(action, day) {
    const { error } = await client.rpc("boss_action", { action_: action, day_: day });
    throwOnError(error);
  }

  async function getPracticeAttributes() {
    const { data, error } = await client.rpc("get_practice_attributes");
    throwOnError(error);
    return data;
  }

  async function savePracticeSettings(before, values, gains) {
    const { data, error } = await client.rpc("save_practice_settings", {
      p_before: before, p_values: values, p_gains: gains,
    });
    throwOnError(error);
    return data;
  }

  async function setQuestPracticeAttribute(id, practiceAttribute) {
    const { data, error } = await client.rpc("set_quest_practice_attribute", {
      p_quest_id: id,
      p_practice_attribute: practiceAttribute || null,
    });
    throwOnError(error);
    return data;
  }

  async function addCustomReward({ name, description, realValue, goldPrice, rarity }) {
    const { data, error } = await client.rpc("save_custom_reward", {
      p_name: name, p_description: description || null, p_real_value: realValue, p_gold_price: goldPrice, p_rarity: rarity,
    });
    throwOnError(error);
    return data;
  }

  async function deleteCustomReward(id) {
    const { error } = await client.rpc("delete_own_custom_reward", { p_reward_id: id });
    throwOnError(error);
  }

  async function redeemReward({ name, category, goldPrice, description, realValue = null, rarity, customRewardId = null }) {
    const { data, error } = await client.rpc("redeem_gold_reward", { p_reward_name: name, p_category: category, p_gold_price: Number(goldPrice), p_description: description || null, p_real_value: realValue == null ? null : Number(realValue), p_rarity: rarity, p_custom_reward_id: customRewardId });
    throwOnError(error);
    return data;
  }

  async function addQuest(nome, tipo, atributo, weeklyTarget = 7, goal = null, description = "", linkedDailyQuestId = null) {
    const { data, error } = await client.rpc("save_quest", questRpcPayload(null, nome, tipo, atributo, weeklyTarget, goal, description, linkedDailyQuestId));
    throwOnError(error);
    return { success: true, id: data.id };
  }

  async function updateQuest(id, { nome, tipo, atributo, weeklyTarget = 7, goal = null, description = "", linkedDailyQuestId = null }) {
    const { data, error } = await client.rpc("save_quest", questRpcPayload(id, nome, tipo, atributo, weeklyTarget, goal, description, linkedDailyQuestId));
    throwOnError(error);
    return { success: true, quest: data };
  }

  async function addDailyMeterProgress(id, amount, unit) {
    const { data, error } = await client.rpc("add_daily_meter_progress", {
      p_quest_id: id, p_amount: amount, p_unit: unit,
    });
    throwOnError(error);
    return { success: true, result: data };
  }

  async function updateQuestProgress(id, currentProgress) {
    const { data, error } = await client.rpc("update_main_quest_progress", {
      p_quest_id: id,
      p_goal_current: Number(currentProgress),
    });
    throwOnError(error);
    return { success: true, result: data };
  }

  async function setDailySuggestionsEnabled(enabled) {
    const { data, error } = await client.rpc("set_daily_suggestions_enabled", { p_enabled: enabled });
    throwOnError(error);
    return data;
  }

  async function getDailyQuestSuggestion() {
    const { data, error } = await client.rpc("get_daily_quest_suggestion");
    throwOnError(error);
    return data;
  }

  async function acceptQuestSuggestion(id) {
    const { data, error } = await client.rpc("accept_quest_suggestion", { p_suggestion_id: id });
    throwOnError(error);
    return data;
  }

  async function dismissQuestSuggestion(id) {
    const { error } = await client.rpc("dismiss_quest_suggestion", { p_suggestion_id: id });
    throwOnError(error);
  }

  async function completeQuest(id) {
    const { data, error } = await client.rpc("complete_quest", { p_quest_id: id });
    throwOnError(error);
    return { success: true, hero: data };
  }

  async function deleteQuest(id) {
    const { error } = await client.rpc("delete_own_quest", { p_quest_id: id });
    throwOnError(error);
    return { success: true };
  }

  async function resetDailies() {
    const { data, error } = await client.rpc("reset_daily_quests");
    throwOnError(error);
    return { success: true, resetCount: data || 0 };
  }

  async function resetAll() {
    const { error } = await client.rpc("reset_rpg");
    throwOnError(error);
    return { success: true };
  }

  async function getCleanDate() {
    const user = await requireUser();
    const metaDate = user.user_metadata?.clean_date;
    if (metaDate) return metaDate;
    return safeStorageGet(`rpg_clean_date_${user.id}`) || null;
  }

  async function setCleanDate(dateStr) {
    const user = await requireUser();
    const previousDate = user.user_metadata?.clean_date || safeStorageGet(`rpg_clean_date_${user.id}`) || null;
    if (previousDate === dateStr) return { date: dateStr, changed: false };
    if (dateStr) {
      safeStorageSet(`rpg_clean_date_${user.id}`, dateStr);
    } else {
      safeStorageRemove(`rpg_clean_date_${user.id}`);
    }
    const { error } = await client.auth.updateUser({
      data: { clean_date: dateStr || null },
    });
    throwOnError(error);
    const { error: logError } = await client.rpc("record_clean_date_change", {
      p_clean_date: dateStr,
      p_previous_clean_date: previousDate,
    });
    throwOnError(logError);
    return { date: dateStr, changed: true };
  }

  async function getCleanDateLogs(limit = 20) {
    await requireUser();
    const { data, error } = await client.from("clean_date_logs").select("*").order("created_at", { ascending: false }).limit(Math.max(1, Math.min(Number(limit), 100)));
    throwOnError(error);
    return data || [];
  }

  async function getAvatar() {
    const user = await requireUser();
    const key = `rpg_avatar_${user.id}`;
    const cached = safeStorageGet(key);
    const { data, error } = await client.from("hero_avatars")
      .select("avatar").eq("user_id", user.id).maybeSingle();
    if (error || !data) {
      // Compatibilidade com fotos anteriores e leituras temporariamente indisponíveis.
      return cached ?? user.user_metadata?.custom_avatar ?? null;
    }
    if (data.avatar !== cached) safeStorageSet(key, data.avatar || "");
    return data.avatar;
  }

  async function getOriginalAvatar() {
    const user = await requireUser();
    const { data, error } = await client.from("hero_avatars")
      .select("original_avatar").eq("user_id", user.id).maybeSingle();
    throwOnError(error);
    return data?.original_avatar || null;
  }

  async function setAvatar(avatarUrlOrBase64) {
    const user = await requireUser();
    const { error } = await client.rpc("save_hero_avatar", { p_avatar: avatarUrlOrBase64 || null });
    throwOnError(error);
    safeStorageSet(`rpg_avatar_${user.id}`, avatarUrlOrBase64 || "");
    return avatarUrlOrBase64;
  }

  async function exportAll() {
    const failures = await client.from("daily_failures").select("quest_id,failed_on").order("failed_on");
    throwOnError(failures.error);
    const [hero, quests, historico, goldHistory, customRewards, cleanDate, avatar, practiceAttributes] = await Promise.all([
      getHero(),
      getQuests(),
      getHistorico(),
      getGoldHistory(),
      getCustomRewards(),
      getCleanDate().catch(() => null),
      getAvatar().catch(() => null),
      getPracticeAttributes().catch(() => null),
    ]);
    const cleanDateLogs = await getCleanDateLogs().catch(() => []);
    const weeklyBoss = hero.nivel >= 15 ? await getWeeklyBoss().catch(() => null) : null;
    return { hero, quests, historico, weekly_boss: weeklyBoss, daily_failures: failures.data, gold_history: goldHistory, custom_rewards: customRewards, clean_date: cleanDate, clean_date_logs: cleanDateLogs, avatar, practice_attributes: practiceAttributes, exportedAt: new Date().toISOString() };
  }

  async function getLifeGoals() {
    const user = await requireUser();
    const { data, error } = await client.rpc("get_life_goals");
    throwOnError(error);
    return data || [];
  }

  async function saveLifeGoal(goal) {
    await requireUser();
    const { data, error } = await client.rpc("save_life_goal", {
      p_goal_id: goal.id || null,
      p_nome: goal.nome,
      p_descricao: goal.descricao || null,
      p_horizon: goal.horizon,
      p_area: goal.area || null,
      p_parent_id: goal.parentId || null,
      p_status: goal.status || "ativo",
      p_linked_quest_id: goal.linkedQuestId || null,
      p_sort_order: goal.sortOrder ?? 0,
    });
    throwOnError(error);
    return data;
  }

  async function deleteLifeGoal(id) {
    await requireUser();
    const { error } = await client.rpc("delete_life_goal", { p_goal_id: id });
    throwOnError(error);
  }

  function onAuthChange(handler) {
    // init() já leu a sessão. Aguarde a liberação do lock do Auth antes das consultas.
    return client.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION") setTimeout(() => handler(session), 0);
    });
  }

  return {
    signUp, signIn, signOut, getSession, onAuthChange,
    getHero, getQuests, getHistorico, getGoldHistory, getCustomRewards, getHeroOverview, getPracticeAttributes, savePracticeSettings, setQuestPracticeAttribute, addCustomReward, deleteCustomReward, redeemReward, addQuest, updateQuest, updateQuestProgress, completeQuest,
    deleteQuest, saveDailyQuest, setDailyFailure, addDailyMeterProgress, resetDailies, resetAll, exportAll,
    getDailyQuestSuggestion, acceptQuestSuggestion, dismissQuestSuggestion, setDailySuggestionsEnabled,
    getCleanDate, setCleanDate, getCleanDateLogs, getAvatar, getOriginalAvatar, setAvatar, getWeeklyBoss, bossAction,
    getLifeGoals, saveLifeGoal, deleteLifeGoal,
  };
})();

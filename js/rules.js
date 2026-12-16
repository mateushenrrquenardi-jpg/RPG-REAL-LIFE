(function exposeRpgRules(root) {
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number(value) || 0));
  }

  function progressPercent(current, total) {
    const safeTotal = Number(total);
    return safeTotal > 0 ? Math.round((clamp(current, 0, safeTotal) / safeTotal) * 100) : 0;
  }

  function crossedMilestoneRewards(current, total, paidMilestones = []) {
    const paid = new Set(paidMilestones.map(Number));
    const percent = progressPercent(current, total);
    return [[25, 40], [50, 60], [75, 80], [100, 220]]
      .filter(([milestone]) => percent >= milestone && !paid.has(milestone))
      .map(([milestone, gold]) => ({ milestone, gold }));
  }

  function formatSuccessfulWeeks(weeks) {
    const count = Math.max(0, Number(weeks) || 0);
    return `${count} ${count === 1 ? "SEMANA DE SUCESSO" : "SEMANAS DE SUCESSO"}`;
  }

  function practiceValueAfterDays(value, completedDays = []) {
    return completedDays.reduce((current, completed) => clamp(current + (completed ? 0 : -1), 0, 100), clamp(value, 0, 100));
  }

  function practiceValueAfterCompletion(value) {
    return clamp(Number(value) + 5, 0, 100);
  }

  const rules = Object.freeze({ clamp, progressPercent, crossedMilestoneRewards, formatSuccessfulWeeks, practiceValueAfterDays, practiceValueAfterCompletion });
  root.RPG_RULES = rules;
  if (typeof module !== "undefined") module.exports = rules;
})(globalThis);

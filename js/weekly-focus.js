(function (root) {
  function evaluate(quest, dayKey) {
    if (!quest || quest.tipo !== 'diaria' || quest.avoid_next_on || !quest.routine) return null;
    const day = new Date(dayKey + 'T12:00:00Z').getUTCDay();
    if (!Number.isFinite(day)) return null;
    const target = Math.max(1, Math.min(7, Number(quest.weekly_target || 7)));
    const completed = Math.max(0, Number(quest.routine.weekly_completed || 0));
    const pending = Math.max(0, target - completed);
    const doneToday = quest.status === 'concluida';
    const available = 6 - day + (doneToday ? 0 : 1);
    const spare = available - pending;
    let state = pending === 0 ? 'met' : spare < 0 ? 'lost' : !doneToday && spare === 0 ? 'critical' : 'flexible';
    return { target, completed, pending, available, spare: Math.max(0, spare), state, doneToday };
  }
  root.WeeklyFocus = { evaluate };
  if (typeof module !== 'undefined') module.exports = root.WeeklyFocus;
})(typeof globalThis !== 'undefined' ? globalThis : this);

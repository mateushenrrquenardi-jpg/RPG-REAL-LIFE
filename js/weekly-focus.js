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
    // O banco reavalia 7/7 a cada virada de dia, mesmo após uma falha anterior.
    const state = pending === 0 ? 'met' : target === 7 ? (doneToday ? 'safe' : 'critical')
      : spare < 0 ? 'lost' : !doneToday && spare === 0 ? 'critical' : 'flexible';
    return { target, completed, pending, available, spare: Math.max(0, spare), state, doneToday };
  }
  function describe(focus, detail = false) {
    const {state, pending, spare, available, target, doneToday} = focus;
    if (state === 'met') return '✓ Meta semanal atingida';
    if (state === 'safe') return '✓ Sequência protegida hoje';
    if (state === 'lost') return 'Meta fora de alcance nesta semana · Novo ciclo domingo';
    if (state === 'critical') {
      const warning = target === 7 ? 'Hoje é obrigatório · Meta diária'
        : available === 1 ? 'Última chance hoje · Falta 1 dia'
        : `Hoje é obrigatório · Faltam ${pending} de ${available} dias`;
      if (!detail) return warning;
      return warning + (target === 7
        ? '. Sem concluir até meia-noite, a contagem da etapa recomeça amanhã. Seu nível é mantido.'
        : '. Se pular hoje, a contagem da etapa recomeça no domingo. Seu nível é mantido.');
    }
    if (doneToday && spare === 0) return '✓ Hoje em dia · Sem folgas até sábado';
    return `${spare} ${spare === 1 ? 'folga' : 'folgas'} · ${pending === 1 ? 'Falta 1 dia' : 'Faltam ' + pending + ' dias'} até sábado`;
  }
  function slotAt(now) {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone:'America/Manaus', hour:'2-digit', hourCycle:'h23' }).format(now));
    return [22, 19, 16, 13].find(slot => hour >= slot);
  }
  root.WeeklyFocus = { evaluate, describe, slotAt };
  if (typeof module !== 'undefined') module.exports = root.WeeklyFocus;
})(typeof globalThis !== 'undefined' ? globalThis : this);

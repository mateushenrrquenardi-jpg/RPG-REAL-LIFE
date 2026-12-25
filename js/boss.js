/* global BossArt, db, $, showTab, activeUserId, practiceNames, escapeHtml */
globalThis.WeeklyBoss = (() => {
  const enemies = {
    inteligencia: ["O Devorador de Mentes", "Cada minuto perdido no feed alimenta o olho. Recupere seu foco."],
    forca: ["O Senhor da Inércia", "Ele pesa nos seus ombros antes do primeiro movimento. Levante-se."],
    magia: ["O Silenciador", "Ele cobre sua voz com ruído. Abra espaço para a sua fé."],
    carisma: ["O Espectro da Indiferença", "Ele cresce no silêncio entre vocês. Escute e tome a iniciativa."],
    masculinidade: ["O Domador de Instintos", "Ele aposta que você vai ceder ao primeiro impulso. Mantenha sua palavra."],
  };
  const seen = new Set();
  let live, demo, unavailable, visible, sequence = 0, latestWin = false;
  let clock, damageTimer, alertTimer;
  let level = 0;
  const canEnter = () => level >= 15;
  const shortDate = day => day.slice(5).split("-").reverse().join("/");
  const status = b => b.escaped ? "escaped" : b.hp === 0 ? "won" : b.hero_hp === 0 ? "lost" : "active";
  const name = b => enemies[b.weakness][0];

  // A simulação só conhece dados em memória. Não recebe IDs, missões ou saldo da conta.
  function training(weakness = "inteligencia") {
    return { weakness, hp: 100, hits: [], escaped: false };
  }

  function simulate(b, action) {
    if (action === "reset") return training(b.weakness);
    if (action === "next") {
      const keys = Object.keys(enemies);
      return training(keys[(keys.indexOf(b.weakness)+1) % keys.length]);
    }
    if (status(b) !== "active") return b;
    if (action === "expire") return { ...b, escaped: true };
    const damage = Math.min(b.hp, action === "weak" ? 10 : action === "other" ? 3 :
      action === "feed" && b.weakness === "inteligencia" ? 15 : 0);
    if (!damage) return b;
    const title = { weak: "Fraqueza", other: "Outro atributo", feed: "Zero Feed" }[action];
    return { ...b, hp: b.hp-damage, hits: [{ title, damage }, ...b.hits] };
  }

  function updateClock() {
    if (demo || !live) return;
    const remaining = Math.max(0, Math.ceil((Date.parse(live.ends+"T00:00:00-04:00")-Date.now())/60000));
    const days = Math.floor(remaining/1440);
    const hours = Math.floor(remaining%1440/60);
    $("#boss-clock").textContent = (status(live) === "active" ? "Restam " : "Próximo em ") +
      (days ? days+"d "+hours+"h" : hours+"h "+remaining%60+"min");
  }

  function line(label, value, note="") {
    return `<div class="boss-row boss-line"><span>${escapeHtml(label)}${note ? "<br><small>"+escapeHtml(note)+"</small>" : ""}</span><strong>${escapeHtml(value)}</strong></div>`;
  }

  function render() {
    if (!visible || !canEnter()) return;
    const b = demo || live;
    $("#boss-error").hidden = !unavailable || !!demo;
    $("#boss-training").hidden = !demo;
    $("#boss-demo").textContent = demo ? "Sair da simulação" : "Simular batalha";
    $("#boss-demo").setAttribute("aria-pressed", String(!!demo));
    for (const id of ["arena","info","log"]) $("#boss-"+id).hidden = !b;
    $("#boss-gallery").hidden = !live || !!demo;
    $("#boss-defense").hidden = level < 16 || b?.hero_hp == null;
    if (!$("#boss-defense").hidden) {
      $("#boss-life").textContent = b.hero_hp+" / "+b.hero_max+" HP";
      $("#boss-attacks").innerHTML = b.attacks.map(a=>line(shortDate(a.day)+" · "+a.done+"/"+a.due+" diárias",
        a.damage+a.final ? "−"+(a.damage+a.final)+" HP" : "Sem dano",
        a.failures ? "Falhas em Evitar · "+a.failures : "")).join("");
    }
    if (!b) { BossArt.stop(); return; }

    const result = status(b), weak = practiceNames[b.weakness];
    const active = result === "active";
    $("#boss-arena").dataset.result = result;
    $("#boss-signal").textContent = demo ? "Simulação" : active ? "● Hostil · Classe S" : "Fim da batalha";
    $("#boss-clock").textContent = demo ? "Modo treino" : "";
    updateClock();
    $("#boss-name").textContent = name(b);
    $("#boss-lore").textContent = enemies[b.weakness][1];
    $("#boss-weakness").textContent = "Fraqueza · " + weak;
    const max = b.max_hp || 100;
    $("#boss-hp").textContent = b.hp + " / "+max+" HP";
    $(".boss-track i").style.width = (100*b.hp/max) + "%";
    $(".boss-track").setAttribute("aria-valuemax", max);
    $(".boss-track").setAttribute("aria-valuenow", b.hp);
    $("#boss-outcome").textContent = active ? "" : result === "won" ? "BOSS DERROTADO" :
      result === "lost" ? "HERÓI DERROTADO" : "BOSS FUGIU";
    $("#boss-deadline").textContent = demo ? "Sem efeito real" : "Dom. " + shortDate(b.ends) + " · 00h Manaus";
    $("#boss-gold").textContent = demo ? "Sem prêmio real" : active ? "Prêmio · 50 Gold" :
      result === "lost" ? "Recuperação no domingo" : "+50 Gold recebidos";
    $("#boss-rules").innerHTML = line("Missão de "+weak,"−10 HP") +
      (b.weakness === "inteligencia" ? line("Zero Feed · Evitar","−15 HP","Golpe especial no lugar do dano comum") : "") +
      line("Outros atributos","−3 HP") + line("Sem atributo","0 HP");
    $("#boss-hits").innerHTML = b.hits.map(h=>line(h.title, "−"+h.damage+" HP", h.day ? shortDate(h.day) : "Simulação")).join("") ||
      "<p>O primeiro golpe vai aparecer aqui.</p>";
    if (demo) {
      const buttons = [["weak","Fraqueza −10"],["other","Outro −3"]];
      if (b.weakness==="inteligencia") buttons.push(["feed","Zero Feed −15"]);
      buttons.push(["expire","Virar semana"],["reset","Reiniciar"],["next","Trocar Boss"]);
      $("#boss-controls").innerHTML = buttons.map(([action,label]) =>
        `<button class="btn btn-ghost" type="button" data-sim="${action}" ${!active && !["reset","next"].includes(action) ? "disabled" : ""}>${label}</button>`).join("");
    } else {
      $("#boss-trophies").innerHTML = b.gallery.map(row=>line(name(row),
        row.won ? "🏆 Vitória" : row.hero_hp === 0 ? "Derrota" : "Fugiu",
        row.won ? "Derrotado em "+shortDate(row.won)+" · +50 Gold" :
          "Semana de "+shortDate(row.week)+" · "+row.hp+" HP restantes"+
          (row.final ? " · Golpe final −"+row.final+" HP" : ""))).join("") ||
        "<p>Vença o primeiro Boss para conquistar seu troféu.</p>";
    }
    if (!$("#boss-alert").open) BossArt.play($("#boss-art"), b.weakness, !active);
  }

  function notify() {
    if (!canEnter() || !live || demo || !activeUserId || document.hidden || document.querySelector("dialog[open]")) return;
    const last = live.gallery[0];
    const victory = last?.won && !wasSeen(last,"won") ? last : null;
    const target = victory || live;
    const lost = status(live) === "lost";
    const kind = victory ? "won" : lost ? "lost" : "arrival";
    if (!victory && (!live.hp || wasSeen(live,kind) || visible)) return;
    const modal = $("#boss-alert");
    modal.classList.toggle("winner", !!victory);
    $("#boss-alert-signal").textContent = victory ? "Vitória · +50 Gold" : lost ? "Herói derrotado" : "Entidade hostil detectada";
    $("#boss-alert-title").textContent = name(target);
    $("#boss-alert-text").textContent = victory
      ? "Boss derrotado! Seu troféu está na galeria e os 50 Gold já entraram no saldo."
      : lost ? "Seu HP chegou a zero. Continue suas missões normalmente. No domingo, você volta com a vida cheia."
      : enemies[target.weakness][1] + " A fraqueza dele é " + practiceNames[target.weakness] + ".";
    $("#boss-enter").textContent = victory ? "Ver galeria" : "Ver batalha";
    modal.showModal();
    markSeen(target,kind);
    BossArt.play($("#boss-alert-art"),target.weakness);
  }

  const noticeKey = (b,kind) => ["rpg_boss",activeUserId,b.week,kind === "arrival" ? "arrival15" : kind].join("_");
  function wasSeen(b,kind) {
    const key = noticeKey(b,kind);
    try { return seen.has(key) || !!localStorage.getItem(key); } catch { return seen.has(key); }
  }
  function markSeen(b,kind) {
    const key = noticeKey(b,kind);
    seen.add(key);
    try { localStorage.setItem(key,"1"); } catch { /* Aba sem armazenamento. */ }
  }
  function scheduleAlert() {
    clearTimeout(alertTimer);
    alertTimer = setTimeout(notify, 250);
  }

  function dock() {
    const button = $("#btn-dock-boss");
    button.disabled = !canEnter();
    $("#dock-boss-label").textContent = button.disabled ? "NV. 15" : "BOSS";
    $("#hero-vitals").hidden = level < 16 || live?.hero_hp == null;
    if (!$("#hero-vitals").hidden) {
      $("#hero-hp-value").textContent = live.hero_hp+" / "+live.hero_max;
      $("#hero-hp-fill").style.width = (100*live.hero_hp/live.hero_max)+"%";
    }
    button.classList.toggle("is-hostile", !!live && status(live) === "active");
    button.classList.toggle("is-won", live?.hp === 0);
    button.setAttribute("aria-label", button.disabled ? "Boss bloqueado até o nível 15" :
      !live ? "Abrir Boss semanal" : live.hero_hp === 0 ? "Herói derrotado, abrir galeria" :
      live.hp ? "Boss ativo, "+live.hp+" de "+(live.max_hp || 100)+" HP" : "Boss derrotado, abrir galeria");
  }

  async function sync(userId, heroLevel = level) {
    if (!userId || userId !== activeUserId) return;
    if (!(heroLevel >= 15)) return reset();
    level = heroLevel;
    const token = ++sequence;
    let next;
    try { next = await db.getWeeklyBoss(); } catch { next = undefined; }
    if (token !== sequence || userId !== activeUserId) return;
    if (next === null) return reset();
    const previous = live;
    unavailable = !next;
    live = next;
    latestWin = !!(previous?.hp && next?.week === previous.week && next.hp===0);
    dock();
    if (next && previous?.week===next.week && next.hp<previous.hp && !demo) {
      const badge = $("#boss-damage");
      badge.textContent = "BOSS  −"+(previous.hp-next.hp)+" HP";
      badge.hidden = false;
      clearTimeout(damageTimer);
      damageTimer = setTimeout(()=>{ badge.hidden=true; },2200);
    }
    if (!demo) render();
    scheduleAlert();
  }

  function tab(id) {
    visible = canEnter() && id==="boss";
    demo = null;
    clearInterval(clock);
    $("#app-screen").classList.toggle("in-battle",visible);
    if (!visible) {
      if (!$("#boss-alert").open) BossArt.stop();
      return;
    }
    if (live) markSeen(live,status(live)==="lost" ? "lost" : "arrival");
    render();
    clock = setInterval(updateClock,30000);
    sync(activeUserId);
  }

  function reset() {
    sequence++;
    level = 0;
    live = demo = null;
    latestWin = unavailable = false;
    clearTimeout(alertTimer);
    clearTimeout(damageTimer);
    if ($("#boss-alert").open) $("#boss-alert").close();
    if (visible) showTab("daily-quests");
    $("#boss-damage").hidden = true;
    dock();
    for (const id of ["hits","trophies","controls","attacks"]) $("#boss-"+id).replaceChildren();
  }

  function bindTraining() {
    $("#boss-controls").onclick = event => {
      const action = event.target.dataset.sim;
      if (!canEnter() || !action || !demo) return;
      const before = demo.hp;
      demo = simulate(demo,action);
      render();
      if (demo.hp < before) {
        const arena = $("#boss-arena");
        arena.classList.remove("struck");
        void arena.offsetWidth;
        arena.classList.add("struck");
      }
    };
  }

  function bind() {
    const open = () => {
      if (!canEnter()) return;
      showTab("boss");
      $("#system-dock").classList.remove("is-hidden");
      window.scrollTo({ top:0, behavior:"instant" });
    };
    $("#btn-dock-boss").onclick = open;
    $("#boss-back").onclick = () => $("#btn-dock-home").click();
    $("#boss-retry").onclick = () => sync(activeUserId);
    $("#boss-demo").onclick = () => {
      if (!canEnter()) return;
      demo = demo ? null : training();
      render();
      if (!demo) scheduleAlert();
    };
    bindTraining();
    $("#boss-dismiss").onclick = () => $("#boss-alert").close();
    $("#boss-enter").onclick = () => {
      const victory = $("#boss-alert").classList.contains("winner");
      $("#boss-alert").close();
      open();
      if (victory) $("#boss-gallery").scrollIntoView({block:"center"});
    };
    $("#boss-alert").addEventListener("close", () => {
      BossArt.stop();
      if (visible) render();
    });
    document.addEventListener("close",scheduleAlert,true);
    document.addEventListener("visibilitychange",()=>{
      if (!document.hidden && activeUserId && canEnter()) sync(activeUserId);
    });
  }
  return { bind, sync, reset, tab, canEnter, training, simulate, wonNow:()=>latestWin };
})();

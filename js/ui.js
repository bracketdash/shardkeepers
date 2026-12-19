/*
 * Shardkeepers — the interface.
 *
 * Renders the engine state, turns clicks and keys into engine actions, runs
 * computer players on a timer, and keeps an undo history and a saved game.
 * All rules live in engine.js; this file only asks it questions.
 */
(function () {
  "use strict";
  const D = window.SK.data;
  const E = window.SK.engine;
  const AI = window.SK.ai;
  const SFX = window.SK.sound;
  const { COLORS, SHARDS } = D;

  const $ = (q, el) => (el || document).querySelector(q);
  const $$ = (q, el) => [...(el || document).querySelectorAll(q)];
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    },
    del(k) {
      try {
        localStorage.removeItem(k);
      } catch (e) {}
    },
  };

  const SPEEDS = [
    { name: "Relaxed", ms: 1100 },
    { name: "Quick", ms: 550 },
    { name: "Instant", ms: 60 },
  ];
  const CPU_NAMES = ["Wren", "Orsa", "Kit", "Bram"];
  const HISTORY_MAX = 60;

  let state = null;
  let history = [];
  let redoStack = [];
  const ui = {
    sel: [], // shard colors picked from the vault
    card: null, // { level, index } | { reserve } | { deck }
    putBack: null, // shards chosen to put back when over 10
    hint: null,
    timer: null,
    home: 0, // the human whose area is shown while computers play
    speed: store.get("sk_speed", 0),
    fresh: {}, // market slots that just changed, for a little animation
    victoryShown: false,
    modal: null,
  };
  const setup = store.get("sk_setup", null) || {
    n: 2,
    first: "random",
    seats: [
      { name: "You", kind: "human", difficulty: "normal" },
      { name: CPU_NAMES[0], kind: "cpu", difficulty: "normal" },
      { name: CPU_NAMES[1], kind: "cpu", difficulty: "normal" },
      { name: CPU_NAMES[2], kind: "cpu", difficulty: "normal" },
    ],
  };

  // ------------------------------------------------------------- helpers ---

  function shardChip(color, n, opts) {
    const o = opts || {};
    const info = SHARDS[color];
    const label = o.label || `${n != null ? n + " " : ""}${info.name}`;
    return `<span class="chip s-${color}${o.cls ? " " + o.cls : ""}" title="${esc(label)}" aria-label="${esc(label)}"><i aria-hidden="true">${info.glyph}</i>${n != null ? `<b>${n}</b>` : ""}</span>`;
  }
  function costHtml(cost) {
    return COLORS.filter((c) => cost[c])
      .map((c) => `<span class="cost s-${c}" title="${cost[c]} ${SHARDS[c].name}"><i aria-hidden="true">${SHARDS[c].glyph}</i>${cost[c]}</span>`)
      .join("");
  }
  function costText(cost) {
    return COLORS.filter((c) => cost[c])
      .map((c) => `${cost[c]} ${SHARDS[c].name}`)
      .join(", ");
  }
  const levelPips = (lv) => "◆".repeat(lv);
  const crestIcons = (n) => (n ? `<span class="crests" title="${plural(n, "Vanguard crest")}">${"⚑".repeat(n)}</span>` : "");

  /** Whose play area is shown at the bottom. */
  function viewer() {
    if (!state) return 0;
    const cur = state.players[state.current];
    if (state.phase !== "over" && cur.kind === "human") ui.home = state.current;
    if (state.players[ui.home].kind !== "human") {
      const h = state.players.findIndex((p) => p.kind === "human");
      ui.home = h < 0 ? 0 : h;
    }
    return ui.home;
  }
  function canAct() {
    return !!state && state.phase !== "over" && state.players[state.current].kind === "human";
  }
  function myTurn() {
    return canAct() && state.current === viewer();
  }

  function cardHtml(id, o) {
    const opts = o || {};
    const c = E.card(id);
    const cls = ["card", `c-${c.color}`, `lv${c.level}`];
    if (opts.cls) cls.push(opts.cls);
    const f = SHARDS[c.color];
    const label = `${c.name}, level ${c.level} ${f.name} recruit. ${c.points ? c.points + " points. " : ""}${c.crests ? plural(c.crests, "Vanguard crest") + ". " : ""}Costs ${costText(c.cost)}.${opts.note ? " " + opts.note : ""}`;
    const tag = opts.button ? "button" : "div";
    return `<${tag} class="${cls.join(" ")}" ${opts.attrs || ""} aria-label="${esc(label)}">
      <div class="card-top">
        <span class="card-points">${c.points || ""}</span>
        <span class="card-level" aria-hidden="true">${levelPips(c.level)}</span>
        <span class="card-bonus s-${c.color}" aria-hidden="true"><i>${f.glyph}</i></span>
      </div>
      <div class="card-art" aria-hidden="true"><span>${f.glyph}</span>${c.level === 3 ? '<em class="eon-mark" title="Brings the Eon Shard">⧗</em>' : ""}${crestIcons(c.crests)}</div>
      <div class="card-name">${esc(c.name)}</div>
      <div class="card-cost">${costHtml(c.cost)}</div>
    </${tag}>`;
  }
  function backHtml(level, o) {
    const opts = o || {};
    const tag = opts.button ? "button" : "div";
    return `<${tag} class="card back lv${level}${opts.cls ? " " + opts.cls : ""}" ${opts.attrs || ""} aria-label="${esc(opts.label || `Face-down level ${level} recruit`)}">
      <span class="back-mark" aria-hidden="true">◆</span><span class="back-level">${levelPips(level)}</span>${opts.count != null ? `<span class="back-count">${opts.count}</span>` : ""}
    </${tag}>`;
  }

  function toast(text, kind) {
    const t = document.createElement("div");
    t.className = `hg-toast toast${kind ? ` hg-toast--${kind === "turn" ? "gold" : kind}` : ""}`;
    t.textContent = text;
    $("#toasts").appendChild(t);
    setTimeout(() => t.classList.add("is-out"), 2600);
    setTimeout(() => t.remove(), 3100);
    while ($("#toasts").children.length > 3) $("#toasts").firstChild.remove();
  }
  function say(text) {
    $("#sr").textContent = text;
  }

  // ------------------------------------------------------------- screens ---

  // Three screens, as in every Hatch game: the title (main menu), setup, and the game.
  function showScreen(name) {
    ["title", "setup", "game"].forEach((n) => $(`#screen-${n}`).classList.toggle("hidden", n !== name));
    document.body.classList.toggle("in-game", name === "game");
    if (name !== "game") toggleLog(false);
    if (name === "title") renderTitle();
    if (name === "setup") renderSetup();
    document.documentElement.scrollTop = 0;
  }

  function goToMenu() {
    clearTimeout(ui.timer);
    closeModal();
    showScreen("title");
  }

  function renderTitle() {
    const saved = store.get("sk_save", null);
    const btn = $("#btn-continue");
    const can = !!(saved && saved.state && saved.state.phase !== "over");
    btn.classList.toggle("hidden", !can);
    if (can) {
      const s = saved.state;
      $("#continue-desc").textContent = `Round ${s.round} · ${s.players.map((p) => p.name).join(" vs ")}`;
    }
    // Only one gold button: Continue when there's a game to go back to, else New game.
    $("#btn-new").classList.toggle("hg-btn--primary", !can);
    const rec = store.get("sk_record", { played: 0, won: 0 });
    $("#record").innerHTML = rec.played
      ? `<span class="hg-record">Against the computer <b>${rec.won} won</b> of ${plural(rec.played, "game")}</span>`
      : `<span class="hg-record">No games against the computer yet. Your record will appear here.</span>`;
  }

  function saveSetup() {
    store.set("sk_setup", setup);
  }

  function renderSetup() {
    $$("#player-count button").forEach((b) => {
      const on = Number(b.dataset.n) === setup.n;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on);
    });
    const seats = setup.seats.slice(0, setup.n);
    $("#seats").innerHTML = seats
      .map(
        (s, i) => `<div class="hg-seat seat hg-p${i}">
        <input class="hg-input seat-name" data-i="${i}" value="${esc(s.name)}" maxlength="16" aria-label="Player ${i + 1} name" />
        <div class="hg-seg hg-seg--sm" role="radiogroup" aria-label="Player ${i + 1} is">
          <button data-i="${i}" data-kind="human" class="${s.kind === "human" ? "on" : ""}" role="radio" aria-checked="${s.kind === "human"}">Human</button>
          <button data-i="${i}" data-kind="cpu" class="${s.kind === "cpu" ? "on" : ""}" role="radio" aria-checked="${s.kind === "cpu"}">Computer</button>
        </div>
        <select class="hg-select hg-seat-level seat-diff${s.kind === "cpu" ? "" : " is-off"}" data-i="${i}" aria-label="Player ${i + 1} difficulty"${s.kind === "cpu" ? "" : ' tabindex="-1"'}>
          ${["easy", "normal", "hard"].map((d) => `<option value="${d}"${s.difficulty === d ? " selected" : ""}>${d[0].toUpperCase() + d.slice(1)}</option>`).join("")}
        </select>
      </div>`,
      )
      .join("");
    const firstSeg = $("#first-player");
    firstSeg.innerHTML =
      `<button data-first="random" role="radio">Random</button>` +
      seats.map((s, i) => `<button data-first="${i}" role="radio">${esc(s.name || `Player ${i + 1}`)}</button>`).join("");
    if (setup.first !== "random" && Number(setup.first) >= setup.n) setup.first = "random";
    $$("button", firstSeg).forEach((b) => {
      const on = b.dataset.first === String(setup.first);
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on);
    });
    const cpus = seats.filter((s) => s.kind === "cpu").length;
    $("#setup-summary").textContent = `${plural(setup.n, "player")}: ${setup.n - cpus} human, ${cpus} computer`;
  }

  function startGame(seed) {
    const players = setup.seats.slice(0, setup.n).map((s, i) => ({
      name: (s.name || "").trim() || (s.kind === "cpu" ? CPU_NAMES[i] : `Player ${i + 1}`),
      kind: s.kind,
      difficulty: s.difficulty,
    }));
    state = E.createGame({ players, seed, first: setup.first === "random" ? undefined : Number(setup.first) });
    history = [];
    redoStack = [];
    resetSelection();
    ui.home = Math.max(0, players.findIndex((p) => p.kind === "human"));
    ui.victoryShown = false;
    ui.fresh = {};
    closeModal();
    save();
    showScreen("game");
    render();
    SFX.play("turn");
    schedule();
  }

  function save() {
    if (!state) return;
    store.set("sk_save", { state, history: history.slice(-HISTORY_MAX) });
  }
  function resume() {
    const saved = store.get("sk_save", null);
    if (!saved || !saved.state) return false;
    state = saved.state;
    history = saved.history || [];
    redoStack = [];
    resetSelection();
    ui.victoryShown = state.phase === "over";
    showScreen("game");
    render();
    schedule();
    return true;
  }

  // -------------------------------------------------------------- actions ---

  function resetSelection() {
    ui.sel = [];
    ui.card = null;
    ui.putBack = null;
    ui.hint = null;
  }

  /** Apply an action. Human actions can be undone. Returns true if it worked. */
  function apply(action) {
    let next;
    try {
      next = E.dispatch(state, action);
    } catch (e) {
      toast(e.message, "bad");
      SFX.play("error");
      return false;
    }
    const human = state.players[state.current].kind === "human";
    if (human) {
      history.push(state);
      if (history.length > HISTORY_MAX) history.shift();
      redoStack = [];
    }
    const prev = state;
    state = next;
    resetSelection();
    react(prev, next, human);
    save();
    render();
    schedule();
    return true;
  }

  /** Sounds, toasts and highlights for what just happened. */
  function react(prev, next, human) {
    ui.fresh = {};
    const v = viewer();
    let sound = null;
    next.events.forEach((ev) => {
      if (ev.type === "take") sound = sound || "chip";
      if (ev.type === "recruit") {
        sound = "recruit";
        if (ev.from === "display") ui.fresh[`${ev.level}-${ev.index}`] = true;
      }
      if (ev.type === "reserve") {
        sound = sound || "reserve";
        if (!ev.deck) ui.fresh[`${ev.level}-${ev.index}`] = true;
      }
      if (ev.type === "realm" || ev.type === "banner" || ev.type === "eon") sound = "honor";
      if (ev.type === "final") {
        sound = "alert";
        toast(`${E.act(next.players[ev.p].name, "has", "have")} met all three goals! Final round.`, "gold");
      }
    });
    if (sound) SFX.play(sound);
    // Tell the human what the computer (or the other player) just did.
    const lastSeq = prev.logSeq || 0;
    next.log
      .filter((l) => l.seq > lastSeq && l.p !== v && !(human && l.p === prev.current))
      .filter((l) => ["take", "recruit", "reserve", "realm", "banner", "eon", "pass"].includes(l.kind))
      .forEach((l) => toast(l.text, l.kind === "realm" || l.kind === "banner" ? "gold" : ""));
    next.log
      .filter((l) => l.seq > lastSeq && l.p === v && ["realm", "banner", "eon"].includes(l.kind))
      .forEach((l) => toast(l.text, "gold"));
    const last = next.log[next.log.length - 1];
    if (last) say(last.text);
    if (next.phase !== "over" && next.current !== prev.current && next.players[next.current].kind === "human") {
      const humans = next.players.filter((p) => p.kind === "human").length;
      if (humans > 1) toast(`${E.owner(next.players[next.current].name)} turn`, "turn");
      SFX.play("turn");
    }
  }

  function schedule() {
    clearTimeout(ui.timer);
    if (!state) return;
    if (state.phase === "over") {
      if (!ui.victoryShown) {
        ui.victoryShown = true;
        ui.timer = setTimeout(showVictory, 500);
      }
      return;
    }
    const p = state.players[state.current];
    if (p.kind === "cpu") {
      const ms = state.phase === "play" ? SPEEDS[ui.speed].ms : Math.min(300, SPEEDS[ui.speed].ms);
      ui.timer = setTimeout(() => {
        if (!state || state.players[state.current].kind !== "cpu" || state.phase === "over") return;
        apply(AI.chooseAction(state));
      }, ms);
    } else syncModal();
  }

  function undo() {
    if (!history.length) return;
    clearTimeout(ui.timer);
    redoStack.push(state);
    state = history.pop();
    afterTimeTravel();
    toast("Undone");
  }
  function redo() {
    if (!redoStack.length) return;
    clearTimeout(ui.timer);
    history.push(state);
    state = redoStack.pop();
    afterTimeTravel();
  }
  function afterTimeTravel() {
    resetSelection();
    ui.fresh = {};
    ui.victoryShown = state.phase === "over";
    closeModal();
    save();
    render();
    schedule();
  }

  // ---- shards
  function toggleShard(color) {
    if (!myTurn() || state.phase !== "play") return;
    ui.card = null;
    ui.hint = null;
    const sel = ui.sel;
    const has = sel.includes(color);
    if (sel.length === 2 && sel[0] === sel[1]) {
      // Two of a kind picked: the same color clears it, another splits it into two different.
      ui.sel = color === sel[0] ? [] : [sel[0], color];
    } else if (has) {
      if (sel.length === 1 && state.bank[color] >= E.DOUBLE_MIN) ui.sel = [color, color];
      else ui.sel = sel.filter((c) => c !== color);
    } else if (sel.length >= 3) {
      toast("You can take at most 3 shards", "bad");
      SFX.play("error");
      return;
    } else if (state.bank[color] < 1) {
      toast(`No ${SHARDS[color].name} shards left`, "bad");
      SFX.play("error");
      return;
    } else ui.sel = sel.concat(color);
    SFX.play("select");
    render();
  }
  function takeSelected() {
    if (!ui.sel.length) return;
    apply({ type: "take", colors: ui.sel.slice() });
  }

  // ---- recruits
  function selectCard(ref) {
    if (!state || state.phase === "over") return;
    ui.sel = [];
    ui.hint = null;
    const same = ui.card && JSON.stringify(ui.card) === JSON.stringify(ref);
    ui.card = same ? null : ref;
    if (!same) SFX.play("select");
    render();
  }
  function selectedCardId() {
    const c = ui.card;
    if (!c) return null;
    if (c.reserve != null) {
      const r = state.players[state.current].reserved[c.reserve];
      return r ? r.id : null;
    }
    if (c.deck) return null;
    return state.display[c.level - 1][c.index];
  }
  function recruitSelected() {
    const c = ui.card;
    if (!c || c.deck) return;
    apply(c.reserve != null ? { type: "recruit", reserve: c.reserve } : { type: "recruit", level: c.level, index: c.index });
  }
  function reserveSelected() {
    const c = ui.card;
    if (!c || c.reserve != null) return;
    apply(c.deck ? { type: "reserve", level: c.deck, deck: true } : { type: "reserve", level: c.level, index: c.index });
  }

  function showHint() {
    if (!myTurn()) return;
    if (state.phase !== "play") return syncModal(true);
    const a = AI.chooseAction(state, { difficulty: "hard" });
    resetSelection();
    if (a.type === "take") ui.sel = a.colors.slice();
    else if (a.type === "recruit") ui.card = a.reserve != null ? { reserve: a.reserve } : { level: a.level, index: a.index };
    else if (a.type === "reserve") ui.card = a.deck ? { deck: a.level } : { level: a.level, index: a.index };
    ui.hint = a;
    SFX.play("select");
    render();
  }

  // ------------------------------------------------------------- render ----

  function render() {
    if (!state) return;
    viewer();
    renderTopbar();
    renderOpponents();
    renderHonors();
    renderRows();
    renderBank();
    renderAction();
    renderMe();
    renderLog();
  }

  function renderTopbar() {
    $("#btn-undo").disabled = !history.length;
    $("#btn-redo").disabled = !redoStack.length;
    $("#btn-hint").disabled = !myTurn();
    renderSoundButton();
    $("#topbar-status").innerHTML =
      state.phase === "over" ? "Game over" : `Round <b>${state.round}</b> · ${esc(E.owner(state.players[state.current].name))} turn`;
    $("#topbar-status").classList.toggle("hidden", state.phase !== "over" && !!state.finalRound);
    const flag = $("#final-flag");
    if (state.phase !== "over" && state.finalRound) {
      flag.classList.remove("hidden");
      // On a phone the notice keeps just "Final round"; the full line is in the log and the toast.
      flag.innerHTML = `Final round<span class="hg-phone-hide">: ${esc(E.act(state.players[state.triggeredBy].name, "has", "have"))} met all three goals</span>`;
      flag.title = `Final round: ${E.act(state.players[state.triggeredBy].name, "has", "have")} met all three goals`;
    } else flag.classList.add("hidden");
  }

  function goalsHtml(pi, compact) {
    const g = E.goals(state, pi);
    const b = E.bonuses(state.players[pi]);
    const ok = (x) => (x ? " met" : "");
    const colorDots = COLORS.map((c) => `<i class="dot s-${c}${b[c] ? " on" : ""}" title="${SHARDS[c].name}: ${b[c] ? "yes" : "not yet"}"></i>`).join("");
    if (compact)
      return `<div class="goals compact" aria-label="Goals: ${g.points} of ${E.WIN_POINTS} points, ${g.colors} of 5 colors, Eon Shard ${g.eon ? "yes" : "no"}">
        <span class="goal${ok(g.points >= E.WIN_POINTS)}">${g.points}<small>/${E.WIN_POINTS}</small></span>
        <span class="goal dots${ok(g.colors === 5)}">${colorDots}</span>
        <span class="goal eon${ok(g.eon)}" title="Eon Shard: ${g.eon ? "yes" : "not yet"}">⧗</span>
      </div>`;
    const pct = Math.min(100, (g.points / E.WIN_POINTS) * 100);
    return `<div class="goals" aria-label="Goals to win">
      <div class="goal-row${ok(g.points >= E.WIN_POINTS)}"><span class="goal-name">${E.WIN_POINTS} points</span><span class="bar"><span style="width:${pct}%"></span></span><b>${g.points}</b></div>
      <div class="goal-row${ok(g.colors === 5)}"><span class="goal-name">Every color</span><span class="dots">${colorDots}</span><b>${g.colors}/5</b></div>
      <div class="goal-row${ok(g.eon)}"><span class="goal-name">The Eon Shard</span><span class="eon-note muted">${g.eon ? "Yours" : "with a level 3 recruit"}</span><b>${g.eon ? "✓" : "⧗"}</b></div>
    </div>`;
  }

  function stockHtml(pi) {
    // Per color: recruits owned (permanent discount) + shards held.
    const p = state.players[pi];
    const b = E.bonuses(p);
    const cols = COLORS.map(
      (c) => `<div class="stock s-${c}" title="${SHARDS[c].name}: ${b[c]} from recruits, ${p.tokens[c]} shards">
        <span class="stock-bonus" aria-label="${b[c]} ${SHARDS[c].name} recruits">${b[c]}</span>
        <span class="stock-tokens" aria-label="${p.tokens[c]} ${SHARDS[c].name} shards"><i aria-hidden="true">${SHARDS[c].glyph}</i>${p.tokens[c]}</span>
      </div>`,
    ).join("");
    const extra = `<div class="stock s-seal" title="Guild Seals: wild, count as any color">
        <span class="stock-bonus muted" aria-hidden="true">✪</span>
        <span class="stock-tokens" aria-label="${p.tokens.seal} Guild Seals"><i aria-hidden="true">✪</i>${p.tokens.seal}</span>
      </div>`;
    return `<div class="stocks">${cols}${extra}</div>`;
  }

  function honorsOf(pi) {
    const p = state.players[pi];
    const bits = [];
    if (state.banner === pi) bits.push(`<span class="honor-chip banner" title="Vanguard Banner (+${E.BANNER_POINTS})">⚑</span>`);
    p.realms.forEach((ri) => bits.push(`<span class="honor-chip realm" title="${esc(E.realmDef(state.realms[ri]).name)} (+${E.REALM_POINTS})">⌂</span>`));
    if (p.eon) bits.push(`<span class="honor-chip eon" title="Eon Shard">⧗</span>`);
    return bits.join("");
  }

  function renderOpponents() {
    const v = viewer();
    const others = state.players.map((_, i) => i).filter((i) => i !== v);
    $("#opponents").innerHTML = others
      .map((i) => {
        const p = state.players[i];
        const active = state.current === i && state.phase !== "over";
        const thinking = active && p.kind === "cpu";
        const held = E.tokenCount(p);
        const res = p.reserved
          .map((r) => {
            const show = state.phase === "over" || !r.hidden;
            return show
              ? `<span class="mini-card c-${E.card(r.id).color}" title="Reserved: ${esc(E.card(r.id).name)} (${costText(E.card(r.id).cost)})">${E.card(r.id).points || ""}</span>`
              : `<span class="mini-card back" title="Reserved face down (level ${E.card(r.id).level})">◆</span>`;
          })
          .join("");
        return `<div class="opp p${i}${active ? " active" : ""}">
          <div class="opp-head">
            <span class="pname" title="${p.kind === "cpu" ? `Computer, ${p.difficulty}` : "Human"}">${esc(p.name)}</span>
            ${thinking ? '<span class="hg-spinner thinking" aria-label="thinking"></span>' : ""}
            <span class="opp-honors">${honorsOf(i)}</span>
            ${goalsHtml(i, true)}
          </div>
          <div class="opp-row">
            ${stockHtml(i)}
            <div class="opp-meta">
              <span class="tag">${p.kind === "cpu" ? `${p.difficulty} computer` : "Human"}</span>
              <span class="muted" title="Shards held (the limit is ${E.TOKEN_LIMIT}) and Vanguard crests">${held}/${E.TOKEN_LIMIT} · ⚑${E.crests(p)}</span>
              <span class="res" aria-label="${plural(p.reserved.length, "reserved recruit")}">${res}</span>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function renderHonors() {
    const bannerOwner = state.banner;
    const top = bannerOwner == null ? null : E.crests(state.players[bannerOwner]);
    const banner = `<div class="honor banner-tile${bannerOwner != null ? ` owned p${bannerOwner}` : ""}" title="The Vanguard Banner: the first player with ${E.BANNER_CRESTS} Vanguard crests raises it; anyone with more crests takes it away. Worth ${E.BANNER_POINTS} points.">
        <div class="honor-pts">${E.BANNER_POINTS}</div>
        <div class="honor-icon" aria-hidden="true">⚑</div>
        <div class="honor-name">Vanguard Banner</div>
        <div class="honor-need">${bannerOwner == null ? `${E.BANNER_CRESTS} crests` : `${top + 1} crests to take`}</div>
        <div class="honor-owner">${bannerOwner == null ? "Unclaimed" : esc(state.players[bannerOwner].name)}</div>
      </div>`;
    const realms = state.realms
      .map((r, i) => {
        const d = E.realmDef(r);
        const needs = COLORS.filter((c) => d.needs[c])
          .map((c) => `<span class="need s-${c}" title="${d.needs[c]} ${SHARDS[c].name} recruits"><i aria-hidden="true">${SHARDS[c].glyph}</i>${d.needs[c]}</span>`)
          .join("");
        return `<div class="honor realm-tile${r.owner != null ? ` owned p${r.owner}` : ""}" title="${esc(d.name)}: joins the first player whose recruits include ${Object.entries(d.needs).map(([c, n]) => `${n} ${SHARDS[c].name}`).join(", ")}. Worth ${E.REALM_POINTS} points.">
          <div class="honor-pts">${E.REALM_POINTS}</div>
          <div class="honor-icon" aria-hidden="true">⌂</div>
          <div class="honor-name">${esc(d.name)}</div>
          <div class="honor-need">${needs}</div>
          <div class="honor-owner">${r.owner == null ? "Unclaimed" : esc(state.players[r.owner].name)}</div>
        </div>`;
      })
      .join("");
    $("#honors").innerHTML = banner + realms;
  }

  function renderRows() {
    const me = state.players[state.current];
    const acting = myTurn() && state.phase === "play";
    const canReserve = acting && me.reserved.length < E.MAX_RESERVED;
    let html = "";
    for (let lv = 3; lv >= 1; lv--) {
      const deck = state.decks[lv - 1];
      const deckSel = ui.card && ui.card.deck === lv;
      html += `<div class="row lv${lv}"><div class="deck-slot">${
        deck.length
          ? backHtml(lv, {
              button: true,
              count: deck.length,
              cls: `deck${deckSel ? " selected" : ""}${canReserve ? " pickable" : ""}`,
              attrs: `data-deck="${lv}"`,
              label: `Level ${lv} deck, ${deck.length} left. ${canReserve ? "Click to reserve the top card unseen." : ""}`,
            })
          : `<div class="card empty" aria-label="Level ${lv} deck is empty"></div>`
      }</div>`;
      state.display[lv - 1].forEach((id, index) => {
        if (id == null) {
          html += `<div class="card empty" aria-label="Empty space"></div>`;
          return;
        }
        const sel = ui.card && ui.card.level === lv && ui.card.index === index;
        const cls = [];
        if (sel) cls.push("selected");
        if (ui.fresh[`${lv}-${index}`]) cls.push("fresh");
        let note = "";
        if (acting) {
          const miss = E.shortfall(me, id);
          if (!miss) {
            cls.push("afford");
            note = "You can recruit this now.";
          } else if (miss <= 2) {
            cls.push("near");
            note = `${plural(miss, "shard")} short.`;
          }
        }
        if (ui.hint && ui.card && sel) cls.push("hinted");
        html += cardHtml(id, { button: true, cls: cls.join(" "), attrs: `data-level="${lv}" data-index="${index}"`, note });
      });
      html += `</div>`;
    }
    $("#rows").innerHTML = html;
  }

  function renderBank() {
    const acting = myTurn() && state.phase === "play";
    const counts = {};
    ui.sel.forEach((c) => (counts[c] = (counts[c] || 0) + 1));
    const colored = COLORS.map((c) => {
      const n = state.bank[c];
      const picked = counts[c] || 0;
      return `<button class="vault s-${c}${picked ? " picked" : ""}${n ? "" : " empty"}" data-color="${c}" ${acting ? "" : "disabled"}
        aria-label="${SHARDS[c].name}: ${n} left${picked ? `, ${picked} picked` : ""}" aria-pressed="${!!picked}" title="${SHARDS[c].name} (key ${COLORS.indexOf(c) + 1})">
        <span class="gem" aria-hidden="true">${SHARDS[c].glyph}</span>
        <span class="vault-n">${n - picked}</span>
        ${picked ? `<span class="picked-n" aria-hidden="true">+${picked}</span>` : ""}
      </button>`;
    }).join("");
    const seal = `<div class="vault s-seal static" title="Guild Seals are wild: they pay for any color. You get one when you reserve a recruit." aria-label="Guild Seals: ${state.bank.seal} left">
        <span class="gem" aria-hidden="true">✪</span><span class="vault-n">${state.bank.seal}</span></div>`;
    const eon = `<div class="vault s-eon static" title="Eon Shards: you get one with your first level 3 recruit. You need it to win." aria-label="Eon Shards: ${state.bank.eon} left">
        <span class="gem" aria-hidden="true">⧗</span><span class="vault-n">${state.bank.eon}</span></div>`;
    $("#bank").innerHTML = colored + seal + eon;
    $("#bank-note").textContent = acting ? "· pick shards" : "";
  }

  function renderAction() {
    const box = $("#action");
    if (state.phase === "over") {
      const r = state.result;
      box.innerHTML = `<div class="action-title">Game over</div>
        <p>${r.winners.length > 1 ? `${r.winners.map((w) => esc(state.players[w].name)).join(" and ")} share the win` : esc(E.act(state.players[r.winners[0]].name, "wins", "win"))}.</p>
        <div class="action-buttons"><button class="hg-btn hg-btn--primary" data-act="results">Results</button><button class="hg-btn" data-act="rematch">Rematch</button></div>`;
      return;
    }
    const p = state.players[state.current];
    if (!canAct()) {
      box.innerHTML = `<div class="action-title"><span class="hg-spinner thinking"></span> ${esc(p.name)} is thinking…</div>
        <p class="hg-muted">Computer players take a moment so you can follow along. Change their speed in Settings.</p>`;
      return;
    }
    if (!myTurn()) {
      box.innerHTML = `<div class="action-title">${esc(E.owner(p.name))} turn</div>`;
      return;
    }
    if (state.phase !== "play") {
      box.innerHTML = `<div class="action-title">One more step</div>
        <p>${state.phase === "discard" ? "You're holding more than 10 shards. Choose which to put back." : "More than one realm wants to join you. Choose one."}</p>
        <div class="action-buttons"><button class="hg-btn hg-btn--primary" data-act="reopen">Choose</button></div>`;
      return;
    }
    const intro = `<div class="action-title"><span class="pcolor p${state.current}">${esc(p.name)}</span>, your turn</div>`;
    const hintNote = ui.hint ? `<p class="hint-note">${HG.icon("hint")} Suggested move. Change it or go ahead.</p>` : "";

    if (ui.sel.length) {
      const err = E.takeError(state, ui.sel);
      const after = E.tokenCount(p) + ui.sel.length;
      box.innerHTML = `${intro}${hintNote}
        <div class="pick-row">${ui.sel.map((c) => shardChip(c, null, { cls: "big" })).join("")}</div>
        <p class="${err ? "warn" : "muted"}">${err ? esc(err) + "." : after > E.TOKEN_LIMIT ? `You'll have ${after} shards, so you'll put ${after - E.TOKEN_LIMIT} back.` : "Take these shards."}</p>
        <div class="action-buttons">
          <button class="hg-btn hg-btn--primary" data-act="take" ${err ? "disabled" : ""}>Take ${plural(ui.sel.length, "shard")}</button>
          <button class="hg-btn hg-btn--ghost" data-act="clear">Clear</button>
        </div>`;
      return;
    }

    if (ui.card) {
      const c = ui.card;
      const reserveFull = p.reserved.length >= E.MAX_RESERVED;
      const sealNote = state.bank.seal > 0 ? " and take a Guild Seal ✪" : " (no Guild Seals are left)";
      if (c.deck) {
        box.innerHTML = `${intro}${hintNote}
          <div class="preview">${backHtml(c.deck, { count: state.decks[c.deck - 1].length })}</div>
          <p>Reserve the top recruit of the level ${c.deck} deck without looking${sealNote}. Only you will see it.</p>
          ${reserveFull ? `<p class="warn">You already have ${E.MAX_RESERVED} reserved recruits.</p>` : ""}
          <div class="action-buttons">
            <button class="hg-btn hg-btn--primary" data-act="reserve" ${reserveFull ? "disabled" : ""}>Reserve unseen</button>
            <button class="hg-btn hg-btn--ghost" data-act="clear">Cancel</button>
          </div>`;
        return;
      }
      const id = selectedCardId();
      if (id == null) {
        ui.card = null;
        return renderAction();
      }
      const card = E.card(id);
      const pay = E.payment(p, id);
      const miss = E.shortfall(p, id);
      const b = E.bonuses(p);
      const extras = [];
      extras.push(`Recruiting gives you a permanent ${shardChip(card.color, null)} discount${b[card.color] ? "" : ", and a new color toward your goal"}.`);
      if (card.level === 3 && !p.eon) extras.push("Your first level 3 recruit also brings the Eon Shard ⧗.");
      if (card.crests) extras.push(`${plural(card.crests, "Vanguard crest")} ⚑ toward the banner.`);
      const payHtml = pay
        ? Object.keys(pay).length
          ? `<p>You'd pay ${Object.entries(pay).map(([col, n]) => shardChip(col, n)).join(" ")}</p>`
          : `<p>Your recruits cover the whole cost: it's free!</p>`
        : `<p class="warn">You're ${plural(miss, "shard")} short. You still need ${Object.entries(E.missing(p, id)).map(([col, n]) => shardChip(col, n)).join(" ")}${p.tokens.seal ? ` (your ${plural(p.tokens.seal, "Guild Seal")} already count)` : ""}.</p>`;
      const fromReserve = c.reserve != null;
      box.innerHTML = `${intro}${hintNote}
        <div class="preview">${cardHtml(id)}</div>
        <p class="pick-name"><b>${esc(card.name)}</b> <span class="muted">· level ${card.level} · ${card.points ? plural(card.points, "point") : "no points"}</span></p>
        ${payHtml}
        <ul class="extras">${extras.map((x) => `<li>${x}</li>`).join("")}</ul>
        <div class="action-buttons">
          <button class="hg-btn hg-btn--primary" data-act="recruit" ${pay ? "" : "disabled"}>Recruit</button>
          ${fromReserve ? "" : `<button class="hg-btn" data-act="reserve" ${reserveFull ? "disabled" : ""} title="${reserveFull ? `You already have ${E.MAX_RESERVED} reserved` : `Hold it for later${sealNote}`}">Reserve${state.bank.seal > 0 ? " +✪" : ""}</button>`}
          <button class="hg-btn hg-btn--ghost" data-act="clear">Cancel</button>
        </div>`;
      return;
    }

    const moves = E.legalMoves(state);
    if (moves[0].type === "pass") {
      box.innerHTML = `${intro}<p>There's nothing you can do this turn: no shards to take, no space to reserve and nothing you can afford.</p>
        <div class="action-buttons"><button class="hg-btn hg-btn--primary" data-act="pass">Pass</button></div>`;
      return;
    }
    const affordable = moves.filter((m) => m.type === "recruit").length;
    box.innerHTML = `${intro}
      <ol class="how">
        <li><b>Take shards</b> from the vault: 3 different colors, or 2 of one color if 4 or more are left.</li>
        <li><b>Recruit</b> a hero by paying their cost. ${affordable ? `<span class="good">${plural(affordable, "recruit")} you can afford ${affordable === 1 ? "is" : "are"} glowing.</span>` : "Your recruits make later ones cheaper."}</li>
        <li><b>Reserve</b> a hero or a face-down card from a deck to recruit later, and take a wild Guild Seal.</li>
      </ol>
      <div class="action-buttons"><button class="hg-btn hg-btn--ghost" data-act="hint">${HG.icon("hint")}Suggest a move<kbd class="hg-kbd">H</kbd></button></div>`;
  }

  function renderMe() {
    const v = viewer();
    const p = state.players[v];
    const active = state.current === v && state.phase !== "over";
    const acting = myTurn() && state.phase === "play";
    const held = E.tokenCount(p);
    const reserves = [0, 1, 2]
      .map((i) => {
        const r = p.reserved[i];
        if (!r) return `<div class="card slot" aria-label="Empty reserve slot"><span>Reserve</span></div>`;
        const showFace = p.kind === "human" || state.phase === "over" || !r.hidden;
        if (!showFace) return backHtml(E.card(r.id).level);
        const cls = [];
        if (ui.card && ui.card.reserve === i && state.current === v) cls.push("selected");
        if (acting) {
          const miss = E.shortfall(p, r.id);
          if (!miss) cls.push("afford");
          else if (miss <= 2) cls.push("near");
        }
        if (r.hidden) cls.push("secret");
        return cardHtml(r.id, { button: acting, cls: cls.join(" "), attrs: acting ? `data-reserve="${i}"` : "", note: r.hidden ? "Reserved face down: only you can see it." : "" });
      })
      .join("");
    const honors = [];
    if (state.banner === v) honors.push(`<span class="honor-chip banner">⚑ Vanguard Banner +${E.BANNER_POINTS}</span>`);
    p.realms.forEach((ri) => honors.push(`<span class="honor-chip realm">⌂ ${esc(E.realmDef(state.realms[ri]).name)} +${E.REALM_POINTS}</span>`));
    $("#me").className = `me p${v}${active ? " active" : ""}`;
    $("#me").innerHTML = `
      <div class="me-head">
        <span class="pname">${esc(p.name)}</span>
        <span class="tag">${p.kind === "cpu" ? `Computer · ${p.difficulty}` : active ? "Your turn" : "Waiting"}</span>
        <span class="me-honors">${honors.join("")}</span>
        <span class="crest-count" title="Vanguard crests from your recruits">⚑ ${E.crests(p)} crest${E.crests(p) === 1 ? "" : "s"}</span>
      </div>
      <div class="me-body">
        ${goalsHtml(v, false)}
        <div class="me-stock">
          <div class="stock-legend muted"><span>Recruits</span><span>Shards <b class="${held > E.TOKEN_LIMIT - 2 ? "warn" : ""}">${held}/${E.TOKEN_LIMIT}</b></span></div>
          ${stockHtml(v)}
        </div>
        <div class="me-reserve">
          <div class="stock-legend muted"><span>Reserved (${p.reserved.length}/${E.MAX_RESERVED})</span></div>
          <div class="reserve-cards">${reserves}</div>
        </div>
      </div>`;
  }

  function renderLog() {
    const list = $("#log-list");
    list.innerHTML = state.log
      .slice(-150)
      .map((l) => `<li class="log-${l.kind} hg-p${l.p}"><span class="hg-dot" aria-hidden="true"></span><span>${esc(l.text)}</span></li>`)
      .join("");
    const body = list.parentElement;
    body.scrollTop = body.scrollHeight;
  }

  // -------------------------------------------------------------- modals ---

  /**
   * Open the one window. Every window has the same parts (design system:
   * head with the title and a close button, a body, and a foot of buttons).
   * o: { title, body, foot, size: "narrow" | "wide", cls, closable }
   */
  function openModal(kind, o) {
    ui.modal = kind;
    const card = $("#modal-card");
    const closable = o.closable !== false;
    card.className = `hg-modal${o.size ? ` hg-modal--${o.size}` : ""} modal-${kind} ${o.cls || ""}`;
    card.innerHTML =
      (o.title != null
        ? `<div class="hg-modal-head"><h2>${o.title}</h2>${closable ? `<button class="hg-icon-btn" data-act="close" aria-label="Close">${HG.icon("close")}</button>` : ""}</div>`
        : "") +
      `<div class="hg-modal-body">${o.body || ""}</div>` +
      (o.foot ? `<div class="hg-modal-foot">${o.foot}</div>` : "");
    $("#modal").classList.remove("hidden");
    const focus = $("[autofocus]", card) || $(".hg-btn--primary", card) || $("button", card);
    if (focus) focus.focus();
    return card;
  }
  /** Windows the player must answer (put back shards, choose a realm) can't be closed. */
  function modalClosable() {
    return ui.modal && ui.modal !== "discard" && ui.modal !== "realm";
  }
  function closeModal() {
    ui.modal = null;
    $("#modal").classList.add("hidden");
    $("#modal-card").innerHTML = "";
  }

  /** Discard and realm choices pop up on their own. */
  function syncModal(force) {
    if (!state || !myTurn()) return;
    if (state.phase === "discard" && (ui.modal !== "discard" || force)) openDiscard();
    else if (state.phase === "realm" && (ui.modal !== "realm" || force)) openRealm();
  }

  function openDiscard() {
    const p = state.players[state.current];
    const need = state.pending.discard;
    ui.putBack = ui.putBack || {};
    const kinds = [...COLORS, "seal"].filter((c) => p.tokens[c] > 0);
    const el = openModal("discard", {
      title: "Too many shards",
      closable: false,
      body: `<p>You can hold ${E.TOKEN_LIMIT} at the end of your turn${p.eon ? " (your Eon Shard counts, and it stays with you)" : ""}. Choose <b>${plural(need, "shard")}</b> to put back.</p>
      <div class="putback">${kinds
        .map(
          (c) => `<div class="pb-row" data-c="${c}">${shardChip(c, null)}<span class="pb-name">${SHARDS[c].name}</span>
          <span class="muted pb-have">have ${p.tokens[c]}</span>
          <div class="hg-stepper"><button class="minus" aria-label="Keep one more ${SHARDS[c].name}">${HG.icon("minus")}</button><span class="hg-stepper-val val">0</span><button class="plus" aria-label="Put back one more ${SHARDS[c].name}">${HG.icon("plus")}</button></div></div>`,
        )
        .join("")}</div>
      <p class="pb-summary"></p>`,
      foot: `<button class="hg-btn hg-btn--ghost" data-act="pb-auto">Choose for me</button>
        <button class="hg-btn hg-btn--primary" data-act="pb-ok">Put back</button>`,
    });
    const refresh = () => {
      const total = Object.values(ui.putBack).reduce((a, b) => a + b, 0);
      $$(".pb-row", el).forEach((row) => {
        const c = row.dataset.c;
        const n = ui.putBack[c] || 0;
        $(".val", row).textContent = n;
        $(".minus", row).disabled = n <= 0;
        $(".plus", row).disabled = n >= p.tokens[c] || total >= need;
      });
      $(".pb-summary", el).textContent = total < need ? `Choose ${need - total} more.` : "Ready.";
      $('[data-act="pb-ok"]', el).disabled = total !== need;
    };
    $$(".pb-row", el).forEach((row) => {
      const c = row.dataset.c;
      $(".minus", row).addEventListener("click", () => {
        ui.putBack[c] = Math.max(0, (ui.putBack[c] || 0) - 1);
        refresh();
      });
      $(".plus", row).addEventListener("click", () => {
        ui.putBack[c] = (ui.putBack[c] || 0) + 1;
        refresh();
      });
    });
    $('[data-act="pb-auto"]', el).addEventListener("click", () => {
      ui.putBack = Object.assign({}, AI.chooseDiscard(state).tokens);
      refresh();
    });
    $('[data-act="pb-ok"]', el).addEventListener("click", () => {
      const tokens = ui.putBack;
      closeModal();
      apply({ type: "discard", tokens });
    });
    refresh();
  }

  function openRealm() {
    const el = openModal("realm", {
      title: "A realm joins you",
      closable: false,
      body: `<p>You qualify for more than one realm, but only one can join you each turn. Which one?</p>
      <div class="realm-pick">${state.pending.realms
        .map((ri) => {
          const d = E.realmDef(state.realms[ri]);
          return `<button class="hg-btn hg-btn--lg hg-btn--block" data-realm="${ri}">⌂ ${esc(d.name)} <span class="hg-muted">+${E.REALM_POINTS}</span></button>`;
        })
        .join("")}</div>`,
    });
    $$("[data-realm]", el).forEach((b) =>
      b.addEventListener("click", () => {
        closeModal();
        apply({ type: "claim", realm: Number(b.dataset.realm) });
      }),
    );
  }

  function openRules() {
    openModal("rules", {
      title: "How to play",
      size: "wide",
      body: `<div class="hg-prose">
      <p class="lead">Recruit heroes from five factions, win over realms, and be the first to meet <b>all three goals</b>:</p>
      <ul class="goals-list">
        <li><b>${E.WIN_POINTS} points</b> from recruits, realms and the Vanguard Banner,</li>
        <li><b>a recruit of every color</b> (${COLORS.map((c) => shardChip(c, null)).join(" ")}),</li>
        <li><b>the Eon Shard</b> ⧗, which comes with your first level 3 recruit.</li>
      </ul>
      <h3>On your turn, do one thing</h3>
      <ul>
        <li><b>Take 3 shards</b> of different colors from the vault. (If fewer than 3 colors are left, take what you can.)</li>
        <li><b>Take 2 shards</b> of the same color, if at least ${E.DOUBLE_MIN} of it are left.</li>
        <li><b>Reserve</b> a face-up recruit, or the top card of a deck without looking, and take a wild <b>Guild Seal</b> ✪ if any are left. You can hold ${E.MAX_RESERVED} reserved recruits; only you can recruit them.</li>
        <li><b>Recruit</b> a face-up or reserved hero by paying their cost. Every recruit you own is a permanent discount of one shard of its color. Guild Seals pay for any color.</li>
      </ul>
      <h3>Limits and honors</h3>
      <ul>
        <li>You can hold <b>${E.TOKEN_LIMIT} shards</b> at the end of your turn, Guild Seals and the Eon Shard included. Put back the extras of your choice (never the Eon Shard).</li>
        <li><b>Realms</b> (${E.REALM_POINTS} points) join you at the end of your turn when your recruits (not shards) meet their needs. One per turn; if several qualify, you choose.</li>
        <li><b>The Vanguard Banner</b> (${E.BANNER_POINTS} points) goes to the first player with ${E.BANNER_CRESTS} Vanguard crests ⚑. Another player takes it by having <i>more</i> crests than its holder.</li>
      </ul>
      <h3>The end</h3>
      <p>When someone meets all three goals, the round is played out so everyone has had the same number of turns. Of the players who meet all three goals, the most points wins. A tie goes to the holder of the Vanguard Banner, then to whoever has fewer recruits; after that, the winners share it.</p>
      <h3>Keys</h3>
      <div class="hg-keys">
        <span><kbd class="hg-kbd">1</kbd>–<kbd class="hg-kbd">5</kbd></span><span>Pick shards (press twice for 2 of a kind)</span>
        <kbd class="hg-kbd">Enter</kbd><span>Take the shards, or recruit the selected hero</span>
        <kbd class="hg-kbd">R</kbd><span>Reserve the selected hero or deck</span>
        <kbd class="hg-kbd">H</kbd><span>Suggest a move</span>
        <span><kbd class="hg-kbd">Ctrl</kbd>+<kbd class="hg-kbd">Z</kbd> / <kbd class="hg-kbd">Y</kbd></span><span>Undo / redo</span>
        <kbd class="hg-kbd">Esc</kbd><span>Close a window, clear your selection, or open the menu</span>
        <kbd class="hg-kbd">L</kbd><span>Game log</span>
        <kbd class="hg-kbd">M</kbd><span>Sound on or off</span>
        <kbd class="hg-kbd">?</kbd><span>How to play</span>
      </div></div>`,
      foot: `<button class="hg-btn hg-btn--primary" data-act="close">Got it</button>`,
    });
  }

  function showVictory() {
    if (!state || state.phase !== "over") return;
    const r = state.result;
    const v = viewer();
    const humans = state.players.filter((p) => p.kind === "human").length;
    const cpus = state.players.length - humans;
    if (humans === 1 && cpus > 0 && !state.recorded) {
      const rec = store.get("sk_record", { played: 0, won: 0 });
      rec.played++;
      if (r.winners.includes(v)) rec.won++;
      store.set("sk_record", rec);
      state.recorded = true;
      save();
    }
    const won = r.winners.includes(v) && state.players[v].kind === "human";
    SFX.play(won || humans !== 1 ? "win" : "lose");
    const names = r.winners.map((w) => esc(state.players[w].name)).join(" and ");
    const rows = r.standings
      .map((row, place) => {
        const p = state.players[row.p];
        const g = E.goals(state, row.p);
        return `<tr class="${r.winners.includes(row.p) ? "hg-winner" : ""}">
          <td>${r.winners.includes(row.p) ? "👑" : place + 1}</td>
          <td><span class="hg-pc hg-p${row.p}">${esc(p.name)}</span></td>
          <td><b>${row.points}</b></td>
          <td>${g.colors}/5</td>
          <td>${g.eon ? "⧗" : "–"}</td>
          <td>${p.cards.length}</td>
          <td>${p.realms.length}</td>
          <td>${row.banner ? "⚑" : ""}</td>
        </tr>`;
      })
      .join("");
    const pc = r.winners.length === 1 ? ` hg-p${r.winners[0]}` : "";
    openModal("victory", {
      title: "Results",
      size: "wide",
      body: `<div class="hg-results-hero${pc}">
        <div class="hg-results-icon" aria-hidden="true">${HG.icon(r.reason === "stuck" ? "hourglass" : "crown")}</div>
        <h2 id="victory-title" class="hg-results-title">${r.winners.length > 1 ? `${names} share the victory` : esc(E.act(state.players[r.winners[0]].name, "wins", "win"))}!</h2>
        <p class="hg-results-sub">${r.reason === "stuck" ? "Nobody could move any more, so the game ended on points." : `After ${plural(state.round, "round")}.`}${r.why ? ` They ${esc(r.why)}.` : ""}</p>
      </div>
      <div class="hg-table-wrap"><table class="hg-table standings">
        <thead><tr><th></th><th>Player</th><th data-short="Pts">Points</th><th data-short="Clr">Colors</th><th>Eon</th><th data-short="Rec">Recruits</th><th data-short="Rlm">Realms</th><th data-short="Flag">Banner</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`,
      foot: `<button class="hg-btn hg-btn--ghost" data-act="menu">Main menu</button>
        <button class="hg-btn hg-btn--ghost" data-act="view-board">View board</button>
        <span class="hg-spacer"></span>
        <button class="hg-btn" data-act="new-game">New game</button>
        <button class="hg-btn hg-btn--primary" data-act="rematch">Rematch</button>`,
    });
    if (won) confetti();
  }

  // The in-game Menu, in the order every Hatch game uses.
  function openMenu() {
    const over = state && state.phase === "over";
    openModal("menu", {
      title: "Menu",
      size: "narrow",
      body: `<div class="hg-menu-list">
        <button class="hg-btn hg-btn--primary hg-btn--lg" data-act="close" autofocus>${HG.icon("play")}Resume</button>
        ${over ? `<button class="hg-btn hg-btn--lg" data-act="results">${HG.icon("trophy")}Results</button>` : ""}
        <button class="hg-btn" data-act="rules">${HG.icon("book")}How to play</button>
        <button class="hg-btn" data-act="log">${HG.icon("log")}Game log</button>
        <button class="hg-btn" data-act="settings">${HG.icon("settings")}Settings</button>
        <button class="hg-btn" data-act="restart">${HG.icon("refresh")}Restart game</button>
        <button class="hg-btn hg-btn--ghost" data-act="menu">${HG.icon("exit")}Main menu${over ? "" : ' <span class="hg-menu-note">(your game is saved)</span>'}</button>
      </div>`,
    });
  }

  function openSettings() {
    const back = ui.modal === "menu";
    openModal("settings", {
      title: "Settings",
      body: `<div class="hg-set-row">
          <div class="hg-set-text"><b>Sound</b><span>Effects for every move. Key: M.</span></div>
          <label class="hg-switch"><input type="checkbox" data-set="sound"${SFX.muted ? "" : " checked"} aria-label="Sound" /><span></span></label>
        </div>
        <div class="hg-set-row">
          <div class="hg-set-text"><b>Computer speed</b><span>How long computer players wait before each move.</span></div>
          <div class="hg-seg" role="radiogroup" aria-label="Computer speed">${SPEEDS.map(
            (sp, i) => `<button data-set="speed" data-val="${i}" role="radio" class="${ui.speed === i ? "on" : ""}" aria-checked="${ui.speed === i}">${sp.name}</button>`,
          ).join("")}</div>
        </div>
        <div class="hg-set-row">
          <div class="hg-set-text"><b>Your record</b><span>Clear your games won against the computer.</span></div>
          <button class="hg-btn hg-btn--ghost" data-act="reset-record">Reset</button>
        </div>`,
      foot: `<button class="hg-btn hg-btn--primary" data-act="${back ? "menu-back" : "close"}">Done</button>`,
    });
  }

  let pendingConfirm = null;
  function confirmBox(title, text, okLabel, onOk, danger) {
    pendingConfirm = onOk;
    openModal("confirm", {
      title: esc(title),
      size: "narrow",
      body: `<p>${text}</p>`,
      foot: `<button class="hg-btn hg-btn--ghost" data-act="close">Cancel</button>
        <button class="hg-btn ${danger ? "hg-btn--danger" : "hg-btn--primary"}" data-act="confirm-ok" autofocus>${esc(okLabel)}</button>`,
    });
  }

  function confetti() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = document.createElement("div");
    box.className = "hg-confetti";
    for (let i = 0; i < 60; i++) {
      const b = document.createElement("i");
      b.style.left = Math.random() * 100 + "%";
      b.style.background = `hsl(${[205, 24, 275, 352, 48][i % 5]} 90% 60%)`;
      b.style.animationDelay = Math.random() * 0.8 + "s";
      b.style.animationDuration = 2 + Math.random() * 1.5 + "s";
      b.style.transform = `rotate(${Math.random() * 360}deg)`;
      box.appendChild(b);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 4500);
  }

  // -------------------------------------------------------------- events ---

  function onClick(e) {
    const t = e.target;
    const act = t.closest("[data-act]");
    if (act) {
      const a = act.dataset.act;
      if (a === "take") return takeSelected();
      if (a === "clear") {
        resetSelection();
        return render();
      }
      if (a === "recruit") return recruitSelected();
      if (a === "reserve") return reserveSelected();
      if (a === "pass") return apply({ type: "pass" });
      if (a === "hint") return showHint();
      if (a === "reopen") return syncModal(true);
      if (a === "results") return showVictory();
      if (a === "close" || a === "view-board") return closeModal();
      if (a === "menu") return goToMenu();
      if (a === "menu-back") return openMenu();
      if (a === "rules") return openRules();
      if (a === "settings") return openSettings();
      if (a === "log") {
        closeModal();
        return toggleLog(true);
      }
      if (a === "restart")
        return confirmBox("Restart the game?", "Start again from the first turn, with the same players.", "Restart", () => {
          closeModal();
          startGame();
        });
      if (a === "confirm-ok") {
        const cb = pendingConfirm;
        pendingConfirm = null;
        closeModal();
        if (cb) cb();
        return;
      }
      if (a === "reset-record") {
        store.del("sk_record");
        toast("Your record is cleared");
        return;
      }
      if (a === "new-game") {
        clearTimeout(ui.timer);
        closeModal();
        return showScreen("setup");
      }
      if (a === "rematch") {
        closeModal();
        return startGame();
      }
    }
    const set = t.closest("button[data-set]");
    if (set && set.dataset.set === "speed") {
      ui.speed = Number(set.dataset.val);
      store.set("sk_speed", ui.speed);
      $$('[data-set="speed"]').forEach((b) => {
        const on = b === set;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", on);
      });
      return;
    }
    if (!state || $("#screen-game").classList.contains("hidden")) return;
    const vault = t.closest(".vault[data-color]");
    if (vault && !vault.disabled) return toggleShard(vault.dataset.color);
    const deck = t.closest("[data-deck]");
    if (deck) {
      if (!myTurn()) return;
      return selectCard({ deck: Number(deck.dataset.deck) });
    }
    const slot = t.closest("[data-level][data-index]");
    if (slot && !myTurn()) return;
    if (slot) return selectCard({ level: Number(slot.dataset.level), index: Number(slot.dataset.index) });
    const res = t.closest("[data-reserve]");
    if (res) return selectCard({ reserve: Number(res.dataset.reserve) });
  }

  function onDblClick(e) {
    const slot = e.target.closest("[data-level][data-index], [data-reserve]");
    if (!slot || !myTurn() || state.phase !== "play") return;
    const ref = slot.dataset.reserve != null ? { reserve: Number(slot.dataset.reserve) } : { level: Number(slot.dataset.level), index: Number(slot.dataset.index) };
    ui.card = ref;
    const id = selectedCardId();
    if (id != null && E.canAfford(state.players[state.current], id)) recruitSelected();
  }

  function onKey(e) {
    if (e.target.matches && e.target.matches("input, select, textarea")) return;
    const k = e.key;
    if (k === "Escape") {
      // Close the top window, then the log, then clear the selection, then open the menu.
      if (ui.modal) return modalClosable() ? closeModal() : undefined;
      // The log only covers the table below 1100px; on a wide screen it sits beside it.
      if ($("#log").classList.contains("is-open") && window.innerWidth < 1280) return toggleLog(false); // where it covers the table
      if (ui.sel.length || ui.card) {
        resetSelection();
        return render();
      }
      if (state && !$("#screen-game").classList.contains("hidden")) openMenu();
      return;
    }
    if (ui.modal) return;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "y") {
      e.preventDefault();
      return redo();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "?") return openRules();
    if (!state || $("#screen-game").classList.contains("hidden")) return;
    if (k === "l" || k === "L") return toggleLog();
    if (k === "m" || k === "M") return toggleSound();
    if (k === "h" || k === "H") return showHint();
    if (/^[1-5]$/.test(k)) return toggleShard(COLORS[Number(k) - 1]);
    if (k === "Enter") {
      if (!myTurn()) return;
      if (ui.sel.length) {
        e.preventDefault();
        return takeSelected();
      }
      if (ui.card && !ui.card.deck) {
        e.preventDefault();
        return recruitSelected();
      }
    }
    if ((k === "r" || k === "R") && ui.card && myTurn()) return reserveSelected();
  }

  function toggleLog(open) {
    const el = $("#log");
    const on = open == null ? !el.classList.contains("is-open") : open;
    el.classList.toggle("is-open", on);
    document.body.classList.toggle("hg-drawer-open", on);
    $("#btn-log").setAttribute("aria-expanded", on);
    if (on && state) renderLog();
  }
  function renderSoundButton() {
    const b = $("#btn-sound");
    HG.setIcon(b, SFX.muted ? "sound-off" : "sound-on");
    b.setAttribute("aria-pressed", !SFX.muted);
  }
  function toggleSound() {
    SFX.toggle();
    renderSoundButton();
    const box = $('[data-set="sound"]');
    if (box) box.checked = !SFX.muted;
    toast(SFX.muted ? "Sound off" : "Sound on");
  }

  function bind() {
    document.addEventListener("click", onClick);
    document.addEventListener("dblclick", onDblClick);
    document.addEventListener("keydown", onKey);
    $("#modal").addEventListener("click", (e) => {
      if (e.target.id === "modal" && modalClosable()) closeModal();
    });
    $("#modal").addEventListener("change", (e) => {
      if (e.target.matches('[data-set="sound"]') && e.target.checked === SFX.muted) toggleSound();
    });
    $("#btn-undo").addEventListener("click", undo);
    $("#btn-redo").addEventListener("click", redo);
    $("#btn-hint").addEventListener("click", showHint);
    $("#btn-sound").addEventListener("click", toggleSound);
    $("#btn-log").addEventListener("click", () => toggleLog());
    $("#btn-log-close").addEventListener("click", () => toggleLog(false));
    $("#btn-rules").addEventListener("click", openRules);
    $("#btn-settings").addEventListener("click", openSettings);
    $("#btn-menu").addEventListener("click", openMenu);
    $("#btn-how").addEventListener("click", openRules);
    $("#btn-title-settings").addEventListener("click", openSettings);
    $("#btn-new").addEventListener("click", () => showScreen("setup"));
    $("#btn-setup-back").addEventListener("click", () => showScreen("title"));
    $("#btn-start").addEventListener("click", () => startGame());
    $("#btn-continue").addEventListener("click", resume);

    $("#player-count").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-n]");
      if (!b) return;
      setup.n = Number(b.dataset.n);
      saveSetup();
      renderSetup();
    });
    $("#first-player").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-first]");
      if (!b) return;
      setup.first = b.dataset.first === "random" ? "random" : Number(b.dataset.first);
      saveSetup();
      renderSetup();
    });
    $("#seats").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-kind]");
      if (!b) return;
      const s = setup.seats[Number(b.dataset.i)];
      s.kind = b.dataset.kind;
      if (s.kind === "cpu" && (!s.name || /^(you|player \d)$/i.test(s.name))) s.name = CPU_NAMES[Number(b.dataset.i)];
      if (s.kind === "human" && CPU_NAMES.includes(s.name)) s.name = Number(b.dataset.i) === 0 ? "You" : `Player ${Number(b.dataset.i) + 1}`;
      saveSetup();
      renderSetup();
    });
    $("#seats").addEventListener("input", (e) => {
      if (!e.target.matches(".seat-name")) return;
      setup.seats[Number(e.target.dataset.i)].name = e.target.value;
      saveSetup();
      const fb = $(`#first-player [data-first="${e.target.dataset.i}"]`);
      if (fb) fb.textContent = e.target.value || `Player ${Number(e.target.dataset.i) + 1}`;
    });
    $("#seats").addEventListener("change", (e) => {
      if (!e.target.matches(".seat-diff")) return;
      setup.seats[Number(e.target.dataset.i)].difficulty = e.target.value;
      saveSetup();
    });
  }

  // ----------------------------------------------------------------- boot ---

  bind();
  renderSoundButton();
  showScreen("title");

  // Test and debugging hooks.
  window.SK.app = {
    get state() {
      return state;
    },
    get ui() {
      return ui;
    },
    apply,
    undo,
    redo,
    startGame,
    resume,
    /** Load any engine state (tests and debugging). */
    load(s) {
      clearTimeout(ui.timer);
      state = s;
      history = [];
      redoStack = [];
      resetSelection();
      ui.victoryShown = s.phase === "over";
      closeModal();
      save();
      showScreen("game");
      render();
      schedule();
    },
    canAct,
    viewer,
    engine: E,
    ai: AI,
  };
})();

/*
 * Interface tests: loads index.html in jsdom and plays through the real DOM.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { E, D, give, recruits, cards, place } = require("./helpers");

const ROOT = path.join(__dirname, "..");
const SCRIPTS = ["hg/hatch-games.js", "js/data.js", "js/engine.js", "js/ai.js", "js/sound.js", "js/ui.js"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(storage) {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/<script src=[^>]+><\/script>/g, "");
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.localStorage.setItem("sk_speed", "2"); // instant computer turns
  window.localStorage.setItem("sk_muted", "1");
  Object.entries(storage || {}).forEach(([k, v]) => window.localStorage.setItem(k, v));
  SCRIPTS.forEach((f) => window.eval(fs.readFileSync(path.join(ROOT, f), "utf8")));
  return window;
}
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(15);
  }
  return false;
}
const key = (window, k, opts) => window.document.dispatchEvent(new window.KeyboardEvent("keydown", Object.assign({ key: k }, opts)));
const visible = (el) => el && !el.closest(".hidden");

/** A two-player game, human (P1) to move, with optional tweaks to the state. */
function loaded(window, tweak, opts) {
  const o = opts || {};
  const s = E.createGame({
    seed: o.seed || 7,
    first: 0,
    players: [
      { name: "Me", kind: "human" },
      { name: o.p2 || "Bot", kind: o.p2kind || "cpu", difficulty: "normal" },
    ],
  });
  if (tweak) tweak(s);
  window.SK.app.load(s);
  return window.SK.app;
}

/** One human decision through the DOM, guided by the hint button. */
function humanStep(window) {
  const $ = (q) => window.document.querySelector(q);
  const app = window.SK.app;
  if (!$("#modal").classList.contains("hidden")) {
    if ($('[data-act="pb-auto"]')) {
      $('[data-act="pb-auto"]').click();
      $('[data-act="pb-ok"]').click();
      return true;
    }
    if ($("[data-realm]")) {
      $("[data-realm]").click();
      return true;
    }
    return false;
  }
  if (!app.canAct()) return false;
  if (app.state.phase !== "play") {
    $('[data-act="reopen"]').click();
    return true;
  }
  $("#btn-hint").click();
  const hint = app.ui.hint;
  assert.ok(hint, "a move is suggested");
  const btn = $(`#action [data-act="${hint.type}"]`);
  assert.ok(btn && !btn.disabled, `the ${hint.type} button is ready`);
  btn.click();
  return true;
}

test("title → setup → a whole game through the DOM → results → play again", { timeout: 180000 }, async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  assert.ok(visible($("#screen-title")), "starts on the title screen");
  assert.ok(!visible($("#screen-setup")));
  assert.ok($("#btn-continue").classList.contains("hidden"), "nothing to continue yet");
  assert.ok($("#btn-new").classList.contains("hg-btn--primary"), "New game is the gold button");
  assert.match($("#record").textContent, /No games/);
  $("#btn-new").click();
  assert.ok(visible($("#screen-setup")), "New game opens the setup screen");
  assert.equal(window.document.querySelectorAll(".seat").length, 2);

  // Three players: switch the third seat to the computer on Easy.
  $('#player-count [data-n="3"]').click();
  assert.equal(window.document.querySelectorAll(".seat").length, 3);
  const diff = $('.seat-diff[data-i="2"]');
  diff.value = "easy";
  diff.dispatchEvent(new window.Event("change", { bubbles: true }));
  $('#first-player [data-first="0"]').click();
  $("#btn-start").click();

  const app = window.SK.app;
  assert.ok(visible($("#screen-game")));
  assert.equal(app.state.players.length, 3);
  assert.equal(app.state.players[2].difficulty, "easy");
  assert.equal(app.state.current, 0, "you chose to go first");
  assert.equal(window.document.querySelectorAll("#rows .card").length, 15, "3 decks + 12 recruits");
  assert.equal(window.document.querySelectorAll("#honors .honor").length, 4, "banner + 3 realms");
  assert.equal(window.document.querySelectorAll("#opponents .opp").length, 2);
  assert.equal(window.document.querySelectorAll("#bank .vault").length, 7);

  let steps = 0;
  while (app.state.phase !== "over" && steps < 400) {
    if (humanStep(window)) steps++;
    else await sleep(10);
    await sleep(1);
  }
  assert.equal(app.state.phase, "over", "the game finishes");
  assert.ok(await until(() => !$("#modal").classList.contains("hidden") && $("#victory-title")), "results appear");
  assert.match($("#victory-title").textContent, /\bwins?\b|share/);
  assert.equal(window.document.querySelectorAll(".standings tbody tr").length, 3);
  const rec = JSON.parse(window.localStorage.getItem("sk_record"));
  assert.equal(rec.played, 1);

  // See the table, then play again from the action panel.
  $('[data-act="view-board"]').click();
  assert.ok($("#modal").classList.contains("hidden"));
  assert.match($("#action").textContent, /Game over/);
  $('#action [data-act="rematch"]').click();
  assert.equal(app.state.phase, "play");
  assert.equal(app.state.round, 1);
});

test("picking shards: 3 different, 2 of a kind, limits and keys", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window);
  const vault = (c) => $(`.vault[data-color="${c}"]`);

  vault("tide").click();
  vault("tide").click(); // twice: 2 of a kind
  assert.deepEqual([...app.ui.sel], ["tide", "tide"]);
  assert.match($("#action").textContent, /Take 2 shards/);
  vault("ember").click(); // splits into two different
  assert.deepEqual([...app.ui.sel], ["tide", "ember"]);
  assert.match($("#action").textContent, /3 different/, "2 different isn't allowed while 3 colors are left");
  assert.ok($('#action [data-act="take"]').disabled);
  vault("light").click();
  vault("heart").click(); // a fourth is refused
  assert.deepEqual([...app.ui.sel], ["tide", "ember", "light"]);
  assert.match($("#toasts").textContent, /at most 3/);
  key(window, "Escape");
  assert.deepEqual([...app.ui.sel], []);

  // Keys 1-5 pick in vault order; Enter takes.
  key(window, "1");
  key(window, "3");
  key(window, "5");
  assert.deepEqual([...app.ui.sel], ["tide", "shadow", "light"]);
  key(window, "Enter");
  const p = app.state.players[0];
  assert.deepEqual([p.tokens.tide, p.tokens.shadow, p.tokens.light], [1, 1, 1]);
  assert.equal(app.state.current, 1);
});

test("a pile of 3 can't give 2 of a kind", () => {
  const window = boot();
  const app = loaded(window, (s) => (s.bank.heart = 3));
  const v = () => window.document.querySelector('.vault[data-color="heart"]');
  v().click();
  v().click(); // deselects instead of doubling
  assert.deepEqual([...app.ui.sel], []);
});

test("recruit and reserve from the action panel", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, (s) => give(s, 0, E.card(s.display[0][2]).cost));
  const target = app.state.display[0][2];
  // The affordable card glows; clicking it shows what you'd pay.
  const el = $('[data-level="1"][data-index="2"]');
  assert.ok(el.classList.contains("afford"));
  el.click();
  assert.match($("#action").textContent, /You'd pay/);
  assert.match($("#action").textContent, new RegExp(E.card(target).name));
  $('#action [data-act="recruit"]').click();
  assert.ok(app.state.players[0].cards.includes(target));

  // Something you can't afford: Recruit is disabled and says what's missing.
  const w2 = boot();
  const app2 = loaded(w2);
  w2.document.querySelector('[data-level="3"][data-index="0"]').click();
  assert.ok(w2.document.querySelector('#action [data-act="recruit"]').disabled);
  assert.match(w2.document.querySelector("#action").textContent, /short\. You still need/);
  w2.document.querySelector('#action [data-act="reserve"]').click();
  assert.equal(app2.state.players[0].reserved.length, 1);
  assert.equal(app2.state.players[0].tokens.seal, 1);
  assert.equal(w2.document.querySelectorAll("#me .reserve-cards .card:not(.slot)").length, 1);
});

test("a face-down reserve is hidden from the other player and shown to its owner", async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, null, { p2: "Friend", p2kind: "human" });
  $('#rows [data-deck="3"]').click();
  assert.match($("#action").textContent, /without looking/);
  $('#action [data-act="reserve"]').click();
  const id = app.state.players[0].reserved[0].id;
  // Now it's Friend's turn: Me is an opponent, and the card is face down.
  assert.equal(app.viewer(), 1);
  assert.ok($("#opponents .mini-card.back"), "face down for Friend");
  assert.doesNotMatch($("#opponents").innerHTML, new RegExp(E.card(id).name));
  $('.vault[data-color="tide"]').click();
  $('.vault[data-color="ember"]').click();
  $('.vault[data-color="shadow"]').click();
  $('#action [data-act="take"]').click();
  // Back to Me: my own area shows it face up, marked secret.
  assert.equal(app.viewer(), 0);
  assert.ok($("#me .card.secret"));
  assert.match($("#me").innerHTML, new RegExp(E.card(id).name));
});

test("too many shards: the put-back window", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, (s) => give(s, 0, { tide: 2, ember: 2, shadow: 2, heart: 2, light: 1 }));
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.equal(app.state.phase, "discard");
  assert.ok(!$("#modal").classList.contains("hidden"));
  assert.match($("#modal-card").textContent, /Choose 2 shards/);
  const ok = $('[data-act="pb-ok"]');
  assert.ok(ok.disabled);
  // Esc doesn't dodge it.
  key(window, "Escape");
  assert.ok(!$("#modal").classList.contains("hidden"));
  $('.pb-row[data-c="tide"] .plus').click();
  $('.pb-row[data-c="tide"] .plus').click();
  assert.ok($('.pb-row[data-c="tide"] .plus').disabled, "can't put back more than needed");
  assert.ok(!ok.disabled);
  ok.click();
  assert.equal(app.state.players[0].tokens.tide, 1, "had 3, put back 2");
  assert.equal(E.tokenCount(app.state.players[0]), 10);
  assert.equal(app.state.current, 1);
});

test("two realms at once: choose one", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, (s) => {
    s.realms = [
      { tile: 0, side: 0, owner: null },
      { tile: 1, side: 1, owner: null },
    ];
    const want = { tide: 4, ember: 3, light: 4 };
    for (const [c, n] of Object.entries(want)) recruits(s, 0, cards({ color: c, level: 1 }).filter((id) => s.decks[0].includes(id)).slice(0, n));
  });
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.equal(app.state.phase, "realm");
  const btns = window.document.querySelectorAll("[data-realm]");
  assert.equal(btns.length, 2);
  btns[1].click();
  assert.equal(app.state.realms[1].owner, 0);
  assert.equal(app.state.realms[0].owner, null);
  assert.match($("#honors").textContent, /Lantern Bazaar.*Me/s);
});

test("undo, redo and the saved game", async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window, null, { p2: "Friend", p2kind: "human" });
  assert.ok($("#btn-undo").disabled);
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.equal(app.state.current, 1);
  key(window, "z", { ctrlKey: true });
  assert.equal(app.state.current, 0);
  assert.equal(app.state.players[0].tokens.tide, 0);
  key(window, "y", { ctrlKey: true });
  assert.equal(app.state.players[0].tokens.tide, 1);

  // A new page with the same storage offers to continue.
  const saved = window.localStorage.getItem("sk_save");
  const w2 = boot({ sk_save: saved });
  assert.ok(!w2.document.querySelector("#btn-continue").classList.contains("hidden"));
  assert.match(w2.document.querySelector("#continue-desc").textContent, /Round 1 · Me vs Friend/);
  assert.ok(!w2.document.querySelector("#btn-new").classList.contains("hg-btn--primary"), "only Continue is gold");
  w2.document.querySelector("#btn-continue").click();
  assert.equal(w2.SK.app.state.players[0].tokens.tide, 1);
  assert.equal(w2.SK.app.state.current, 1);
});

test("computer turns run on their own and say what they did", async () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window);
  key(window, "1");
  key(window, "2");
  key(window, "3");
  key(window, "Enter");
  assert.match($("#action").textContent, /thinking/);
  assert.ok(await until(() => app.state.current === 0), "the computer moved");
  assert.ok($("#toasts").textContent.includes("Bot"), "a toast describes the move");
  assert.match($("#log-list").textContent, /Bot (takes|reserves|recruits)/);
});

test("help, log and hint", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const app = loaded(window);
  key(window, "?");
  assert.match($("#modal-card").textContent, /How to play/);
  assert.match($("#modal-card").textContent, /16 points/);
  key(window, "Escape");
  assert.ok($("#modal").classList.contains("hidden"));
  key(window, "l");
  assert.ok($("#log").classList.contains("is-open"));
  key(window, "l");
  assert.ok(!$("#log").classList.contains("is-open"));
  key(window, "h");
  assert.ok(app.ui.hint);
  assert.match($("#action").textContent, /Suggested move/);
});

test("the final round is announced in the top bar", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  loaded(window, (s) => {
    s.finalRound = true;
    s.triggeredBy = 1;
  });
  assert.ok(!$("#final-flag").classList.contains("hidden"));
  assert.match($("#final-flag").textContent, /Final round: Bot/);
});

test("the design system's frame: top bar, menu, settings and keys", () => {
  const window = boot();
  const $ = (q) => window.document.querySelector(q);
  const $$ = (q) => [...window.document.querySelectorAll(q)];
  assert.equal(window.HG.version, "1.0.0", "hg/hatch-games.js is loaded");
  assert.ok($("#hg-sprite"), "the icon sprite is in the page");
  assert.ok($('#btn-menu svg use[href="#hg-i-menu"]'), "buttons get their icons");

  // Title menu order: Continue, New game, How to play, Settings.
  assert.deepEqual(
    $$(".hg-menu > button").map((b) => b.id),
    ["btn-continue", "btn-new", "btn-how", "btn-title-settings"],
  );

  loaded(window);
  // Top bar: Menu and the name at left; game buttons, then Sound, Log, How to play, Settings at right.
  assert.deepEqual(
    $$(".hg-topbar-start > *").map((el) => el.id || el.className),
    ["btn-menu", "hg-brand"],
  );
  assert.deepEqual(
    $$(".hg-topbar-end > *").map((el) => el.id || el.className),
    ["btn-undo", "btn-redo", "btn-hint", "hg-topbar-sep", "btn-sound", "btn-log", "btn-rules", "btn-settings"],
  );
  assert.match($("#topbar-status").textContent, /Round 1 · Me's turn/);

  // Esc with nothing selected opens the Menu, in the shared order.
  key(window, "Escape");
  assert.ok(!$("#modal").classList.contains("hidden"));
  assert.deepEqual(
    $$("#modal .hg-menu-list > button").map((b) => b.textContent.trim().split(" (")[0]),
    ["Resume", "How to play", "Game log", "Settings", "Restart game", "Main menu"],
  );
  $('#modal [data-act="settings"]').click();
  assert.match($("#modal-card").textContent, /Computer speed/);
  $('[data-set="speed"][data-val="1"]').click();
  assert.equal(window.localStorage.getItem("sk_speed"), "1");
  $('#modal [data-act="menu-back"]').click();
  assert.match($("#modal-card").textContent, /Resume/, "Done goes back to the Menu it came from");
  key(window, "Escape");
  assert.ok($("#modal").classList.contains("hidden"));

  // Sound: the top bar button and the switch in Settings stay in step.
  $("#btn-sound").click();
  assert.equal($("#btn-sound").getAttribute("aria-pressed"), "true", "the test starts muted, so a click turns it on");
  assert.ok($('#btn-sound use[href="#hg-i-sound-on"]'));

  // Restart asks first.
  key(window, "Escape");
  $('#modal [data-act="restart"]').click();
  assert.match($("#modal-card").textContent, /Restart the game\?/);
  $('#modal [data-act="confirm-ok"]').click();
  assert.ok($("#modal").classList.contains("hidden"));

  // Main menu from the Menu goes back to the title, with Continue offered.
  key(window, "Escape");
  $('#modal [data-act="menu"]').click();
  assert.ok(visible($("#screen-title")));
  assert.ok(!$("#btn-continue").classList.contains("hidden"));
});

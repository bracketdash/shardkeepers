/* Shardkeepers — small synthesized sound effects (Web Audio, no asset files). */
(function (root) {
  "use strict";
  let ctx = null;
  let muted = false;
  try {
    muted = localStorage.getItem("sk_muted") === "1";
  } catch (e) {}

  function ac() {
    if (!ctx) {
      const C = root.AudioContext || root.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone(freq, dur, opts) {
    const a = ac();
    if (!a) return;
    const o = opts || {};
    const t0 = a.currentTime + (o.delay || 0);
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.15, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, opts) {
    const a = ac();
    if (!a) return;
    const o = opts || {};
    const t0 = a.currentTime + (o.delay || 0);
    const len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = o.filter || "highpass";
    f.frequency.setValueAtTime(o.freq || 2500, t0);
    const g = a.createGain();
    g.gain.setValueAtTime(o.vol || 0.12, t0);
    src.connect(f).connect(g).connect(a.destination);
    src.start(t0);
  }

  const SOUNDS = {
    select: () => tone(880, 0.08, { type: "triangle", vol: 0.08 }),
    chip: () => {
      [1320, 1760, 1480].forEach((f, i) => tone(f, 0.09, { type: "triangle", vol: 0.07, delay: i * 0.05 }));
    },
    card: () => noise(0.09, { vol: 0.12 }),
    recruit: () => {
      noise(0.08, { vol: 0.1 });
      tone(523, 0.18, { type: "triangle", vol: 0.1, delay: 0.04 });
      tone(784, 0.25, { type: "triangle", vol: 0.1, delay: 0.12 });
    },
    reserve: () => {
      noise(0.08, { vol: 0.1 });
      tone(440, 0.2, { type: "triangle", vol: 0.08, to: 660, delay: 0.05 });
    },
    honor: () => {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { delay: i * 0.08, vol: 0.1, type: "triangle" }));
    },
    turn: () => {
      tone(392, 0.14, { type: "triangle", vol: 0.1 });
      tone(523, 0.22, { type: "triangle", vol: 0.1, delay: 0.12 });
    },
    error: () => tone(180, 0.18, { type: "square", vol: 0.05 }),
    alert: () => {
      tone(988, 0.12, { type: "square", vol: 0.06 });
      tone(988, 0.12, { type: "square", vol: 0.06, delay: 0.16 });
    },
    win: () => {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.4, { delay: i * 0.13, vol: 0.11, type: "triangle" }));
    },
    lose: () => {
      [392, 330, 262].forEach((f, i) => tone(f, 0.5, { delay: i * 0.2, vol: 0.1, type: "triangle" }));
    },
  };

  root.SK = root.SK || {};
  root.SK.sound = {
    play(name) {
      if (muted || !SOUNDS[name]) return;
      try {
        SOUNDS[name]();
      } catch (e) {}
    },
    get muted() {
      return muted;
    },
    toggle() {
      muted = !muted;
      try {
        localStorage.setItem("sk_muted", muted ? "1" : "0");
      } catch (e) {}
      return muted;
    },
  };
})(typeof self !== "undefined" ? self : this);

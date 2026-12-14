/* Ses: tamamen WebAudio sentezi. Harici dosya yok.
   Init edilmeden yapılan her çağrı sessizce hiçbir şey yapmaz. */
(function () {
  'use strict';

  let ctx = null, master = null, comp = null, noiseBuf = null, panOK = false;
  const lastT = Object.create(null);           // ad -> son çalma zamanı (hız sınırı)
  const RATE_LIMIT = 0.04;                      // aynı ses için 40 ms
  const MAX_DIST = 1200;                        // px — bu mesafede sessiz
  const amb = { built: false, windGain: null, windFilter: null, crickGain: null };

  /* ---------------- yardımcılar ---------------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /** Üstel zarf: t'de sessiz → t+a'da tepe → t+dur'da sönük */
  function env(g, t, a, peak, dur) {
    const p = Math.max(0.0002, peak);
    const at = Math.min(a, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(p, t + at);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function osc(out, type, f0, f1, t, dur, vol, a) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, a === undefined ? 0.005 : a, vol, dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  function noise(out, t, dur, vol, ftype, f0, f1, q, a) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = ftype || 'lowpass';
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q === undefined ? 1 : q;
    const g = ctx.createGain();
    env(g, t, a === undefined ? 0.004 : a, vol, dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random() * 1.4, dur + 0.06);
    return s;
  }

  /* ---------------- ses tarifleri ----------------
     Her biri (out, t, opts) alır; out = konum/hacim uygulanmış giriş düğümü. */
  const SFX = {
    // İki tonlu, titrekli muhafız düdüğü (~2.3 / 2.8 kHz), iki üfleme
    whistle(out, t) {
      const g = ctx.createGain();
      g.connect(out);
      const v = 0.13;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + 0.02);
      g.gain.setValueAtTime(v, t + 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      g.gain.setValueAtTime(0.0001, t + 0.31);
      g.gain.exponentialRampToValueAtTime(v, t + 0.34);
      g.gain.setValueAtTime(v, t + 0.86);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.96);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 23; lg.gain.value = 75;
      lfo.connect(lg);
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
      o1.type = 'sine'; o2.type = 'sine';
      o1.frequency.setValueAtTime(2300, t); o2.frequency.setValueAtTime(2800, t);
      lg.connect(o1.frequency); lg.connect(o2.frequency);
      g2.gain.value = 0.65;
      o1.connect(g); o2.connect(g2); g2.connect(g);
      const end = t + 1.0;
      lfo.start(t); o1.start(t); o2.start(t);
      lfo.stop(end); o1.stop(end); o2.stop(end);
      noise(out, t, 0.95, 0.025, 'bandpass', 2600, 2500, 2.5, 0.02);
    },
    // Kılıç savurma: süpüren bant geçiren gürültü
    swing(out, t) {
      noise(out, t, 0.17, 0.42, 'bandpass', 650, 3200, 1.3, 0.02);
      noise(out, t + 0.02, 0.12, 0.12, 'highpass', 3000, 5000, 0.7, 0.01);
    },
    // Tok darbe + tık
    hit(out, t) {
      osc(out, 'sine', 170, 55, t, 0.14, 0.7, 0.002);
      osc(out, 'triangle', 420, 180, t, 0.06, 0.25, 0.001);
      noise(out, t, 0.04, 0.45, 'highpass', 2500, 1800, 0.8, 0.001);
      noise(out, t, 0.12, 0.3, 'lowpass', 900, 200, 1, 0.002);
    },
    hurt(out, t) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1300; f.connect(out);
      osc(f, 'sawtooth', 330, 140, t, 0.24, 0.28, 0.004);
      osc(f, 'square', 165, 90, t, 0.2, 0.08, 0.004);
      noise(out, t, 0.1, 0.35, 'lowpass', 700, 150, 1, 0.002);
    },
    // Ateş topu: gürültü hışırtısı + yükselen ton
    fireball(out, t) {
      noise(out, t, 0.5, 0.38, 'lowpass', 380, 2600, 1.2, 0.03);
      noise(out, t, 0.35, 0.12, 'bandpass', 1200, 4000, 2, 0.01);
      osc(out, 'triangle', 170, 560, t, 0.38, 0.16, 0.02);
    },
    // Çatırtı: kısa yüksek geçiren gürültü patlamaları
    ignite(out, t) {
      for (let i = 0; i < 7; i++) {
        const tt = t + Math.random() * 0.38;
        noise(out, tt, 0.018 + Math.random() * 0.03, 0.18 + Math.random() * 0.2, 'highpass', 1800 + Math.random() * 2500, 0, 0.8, 0.001);
      }
      noise(out, t, 0.45, 0.12, 'lowpass', 500, 1400, 0.8, 0.05);
    },
    // Patlama: alçak geçiren gürültü + sub sinüs
    explode(out, t) {
      noise(out, t, 1.3, 0.95, 'lowpass', 2000, 110, 0.9, 0.003);
      noise(out, t, 0.25, 0.4, 'highpass', 1200, 400, 0.7, 0.001);
      osc(out, 'sine', 95, 28, t, 0.9, 0.9, 0.004);
      osc(out, 'triangle', 60, 30, t + 0.02, 0.6, 0.35, 0.01);
    },
    dash(out, t) {
      noise(out, t, 0.22, 0.34, 'bandpass', 380, 1700, 1.1, 0.03);
    },
    throw(out, t) {
      noise(out, t, 0.32, 0.4, 'bandpass', 300, 2300, 1.4, 0.02);
      osc(out, 'triangle', 140, 70, t, 0.25, 0.12, 0.01);
    },
    // Altın: iki hızlı tiz nota
    coin(out, t) {
      osc(out, 'square', 1320, 1320, t, 0.07, 0.07, 0.002);
      osc(out, 'triangle', 1320, 1320, t, 0.09, 0.12, 0.002);
      osc(out, 'square', 1760, 1760, t + 0.07, 0.16, 0.06, 0.002);
      osc(out, 'triangle', 1760, 1760, t + 0.07, 0.2, 0.12, 0.002);
    },
    // Görev: çan arpeji
    quest(out, t) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < notes.length; i++) {
        const tt = t + i * 0.1, f = notes[i];
        osc(out, 'sine', f, f, tt, 1.3, 0.16, 0.004);
        osc(out, 'sine', f * 2.76, f * 2.76, tt, 0.5, 0.04, 0.002);
        osc(out, 'triangle', f * 2, f * 2, tt, 0.35, 0.03, 0.002);
      }
    },
    // Telekinezi: LFO ile titreşen sinüs
    telekinesis(out, t) {
      const g = ctx.createGain();
      env(g, t, 0.06, 0.13, 0.7);
      g.connect(out);
      const o = ctx.createOscillator(), o2 = ctx.createOscillator();
      o.type = 'sine'; o2.type = 'sine';
      o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(320, t + 0.6);
      o2.frequency.setValueAtTime(317, t); o2.frequency.exponentialRampToValueAtTime(480, t + 0.6);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 9; lg.gain.value = 22;
      lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
      const g2 = ctx.createGain(); g2.gain.value = 0.5;
      o.connect(g); o2.connect(g2); g2.connect(g);
      const end = t + 0.75;
      o.start(t); o2.start(t); lfo.start(t);
      o.stop(end); o2.stop(end); lfo.stop(end);
    },
    // At: kısa kişneme + nal tıkırtısı
    horse(out, t) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.6; f.connect(out);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(620, t);
      o.frequency.linearRampToValueAtTime(1150, t + 0.16);
      o.frequency.linearRampToValueAtTime(900, t + 0.42);
      o.frequency.exponentialRampToValueAtTime(420, t + 0.7);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 17; lg.gain.value = 70;
      lfo.connect(lg); lg.connect(o.frequency);
      env(g, t, 0.04, 0.16, 0.72);
      o.connect(g); g.connect(f);
      o.start(t); lfo.start(t); o.stop(t + 0.78); lfo.stop(t + 0.78);
      for (let i = 0; i < 3; i++) noise(out, t + 0.05 + i * 0.11, 0.05, 0.3, 'lowpass', 900, 300, 2, 0.001);
    },
    death(out, t) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(1600, t); f.frequency.exponentialRampToValueAtTime(200, t + 1.4); f.connect(out);
      osc(f, 'sawtooth', 240, 55, t, 1.5, 0.3, 0.01);
      osc(f, 'sawtooth', 243, 56, t, 1.5, 0.2, 0.01);
      osc(out, 'sine', 110, 40, t, 1.6, 0.35, 0.02);
      noise(out, t, 0.5, 0.25, 'lowpass', 600, 120, 1, 0.003);
    },
    ui(out, t) {
      osc(out, 'triangle', 920, 640, t, 0.06, 0.16, 0.001);
      noise(out, t, 0.02, 0.06, 'highpass', 4000, 0, 0.7, 0.001);
    },
    // Rezonanslı çan (dikilitaş)
    stone(out, t) {
      const base = 196;
      const parts = [[1, 0.3, 2.8], [2.01, 0.14, 2.0], [3.03, 0.09, 1.5], [4.17, 0.05, 1.0], [5.4, 0.03, 0.7]];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        osc(out, 'sine', base * p[0], base * p[0] * 0.997, t, p[2], p[1], 0.003);
      }
      noise(out, t, 0.25, 0.12, 'bandpass', 1400, 600, 4, 0.002);
      osc(out, 'sine', 98, 96, t, 2.2, 0.15, 0.05);
    },
  };

  /* ---------------- ortam sesi ---------------- */
  function buildAmbience() {
    // Rüzgâr: döngülü gürültü → yavaş LFO'lu alçak geçiren
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.9;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value = 0.09; lfoG.gain.value = 260;
    lfo.connect(lfoG); lfoG.connect(lp.frequency);
    const wg = ctx.createGain(); wg.gain.value = 0;
    src.connect(lp); lp.connect(wg); wg.connect(sfxBus);
    src.start(); lfo.start();

    // Cırcır böcekleri: tiz sinüs × hızlı AM × yavaş kapı
    const cg = ctx.createGain(); cg.gain.value = 0;
    cg.connect(sfxBus);
    const am = ctx.createGain(); am.gain.value = 0.5;
    const amL = ctx.createOscillator(), amLg = ctx.createGain();
    amL.type = 'square'; amL.frequency.value = 31; amLg.gain.value = 0.5;
    amL.connect(amLg); amLg.connect(am.gain);
    const voices = [[4350, 2.3], [4780, 1.65]];
    for (let i = 0; i < voices.length; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = voices[i][0];
      const gate = ctx.createGain(); gate.gain.value = 0.5;
      const gl = ctx.createOscillator(), glg = ctx.createGain();
      gl.type = 'square'; gl.frequency.value = voices[i][1]; glg.gain.value = 0.5;
      gl.connect(glg); glg.connect(gate.gain);
      o.connect(gate); gate.connect(am);
      o.start(); gl.start();
    }
    am.connect(cg);
    amL.start();

    amb.windGain = wg; amb.windFilter = lp; amb.crickGain = cg; amb.built = true;
  }

  /* =====================================================================
     Prosedürel müzik (P4.12/2)
     Zincir: katman (gündüz/gece/çatışma) → gövde süzgeci → durumGain (duraklatma/ölüm) → musicBus (kullanıcı) → master.
     Efektler sfxBus → master. Üç sabit katman; notalar kendini durdurur (onended) → düğüm birikmez.
     Zamanlayıcı yok: setAmbience (~0,5 sn) ölçüyü LOOKAHEAD kadar önden planlar.
     Telli çalgı: Karplus-Strong ile önceden üretilmiş tel tamponları (nota başına bir BufferSource).
     ===================================================================== */
  const LOOKAHEAD = 1.6;
  const VOL = { master: 0.6, music: 0.5, sfx: 1 };
  let sfxBus = null, musicBus = null, musicState = null;
  const MODES = {
    day: { root: 62, scale: [0, 2, 3, 5, 7, 9, 10], bpm: 80, dens: 0.8, rest: [1, 2], drone: 0.035, bright: 0.55, cut: 3200 },     // D dorian
    night: { root: 57, scale: [0, 2, 3, 5, 7, 8, 10], bpm: 58, dens: 0.6, rest: [2, 3], drone: 0.045, bright: 0.35, cut: 2000 },  // A aeolian
    combat: { root: 50, scale: [0, 1, 3, 5, 7, 8, 10], bpm: 112, dens: 0.9, rest: [0, 1], drone: 0, bright: 0.7, cut: 3600 },    // D phrygian
  };
  const RHY = [[2, 2, 2, 2], [3, 1, 2, 2], [2, 1, 1, 4], [1, 1, 2, 4], [4, 2, 2], [3, 3, 2], [2, 2, 4], [6, 2]];   // sekizlik, toplam 8
  const M = {
    built: false, layers: {}, mode: 'off', want: 'day', combatOn: 0, combatOff: 99, night: false,
    lastT: 0, active: 0, peak: 0, started: 0, bars: 0, buffers: Object.create(null), stateK: 1,
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pickA = (a) => a[(Math.random() * a.length) | 0];
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /* ---- müzik üretimi (saf: AudioContext gerektirmez, smoke sınar) ---- */
  function degToMidi(cfg, d) {
    const n = cfg.scale.length, o = Math.floor(d / n), i = ((d % n) + n) % n;
    return cfg.root + o * 12 + cfg.scale[i];
  }
  function newMotif() {
    const r = pickA(RHY), deg = [];
    let d = pickA([0, 2, 4]);
    for (let i = 0; i < r.length; i++) {
      deg.push(d);
      const u = Math.random();
      d += u < 0.7 ? pickA([-1, 1]) : u < 0.9 ? pickA([-2, 2]) : pickA([-4, 3, 4]);
      d = Math.max(-2, Math.min(9, d));
    }
    return { r, deg };
  }
  function vary(m) {
    const k = Math.random();
    if (k < 0.3) { const t = pickA([-1, 1, 2]); return { r: m.r, deg: m.deg.map((x) => x + t) }; }
    if (k < 0.55) { const p = m.deg[0]; return { r: m.r, deg: m.deg.map((x) => p - (x - p)) }; }      // ters çevir
    if (k < 0.75) return { r: m.r.slice().reverse(), deg: m.deg };
    const nm = newMotif(); return { r: nm.r, deg: m.deg.slice(0, nm.r.length).concat(nm.deg).slice(0, nm.r.length) };
  }
  function cadence(m) { const end = Math.random() < 0.7 ? 0 : 4; return { r: [2, 6], deg: [m.deg[m.deg.length - 1], end] }; }
  /** Katman durumu: 4 ölçülük cümle + 0–3 ölçü sessizlik; %40 yeni motif. */
  function layerState(name) { return { name, motif: newMotif(), plan: [], phrases: 0, sig: [], riff: null }; }
  function planPhrase(L) {
    const cfg = MODES[L.name];
    if (L.phrases === 0 || Math.random() < 0.4) L.motif = newMotif();
    const a = L.motif, b = vary(a), c = vary(Math.random() < 0.5 ? a : b);
    const bars = [a, b, c, cadence(c)];
    const rest = Math.round(rnd(cfg.rest[0], cfg.rest[1]));
    for (let i = 0; i < rest; i++) bars.push(null);
    L.phrases++;
    const sig = bars.map((x) => (x ? x.deg.join('.') + '/' + x.r.join('') : '-')).join('|');
    L.sig.push(sig); if (L.sig.length > 12) L.sig.shift();
    if (L.name === 'combat' && (!L.riff || Math.random() < 0.35)) L.riff = [0, 0, 1, 0, 4, 0, 1, -1].map((x) => (Math.random() < 0.3 ? pickA([0, 2, 3, 4, -2]) : x));
    L.plan = bars;
  }
  /** Bir ölçünün olayları: [{at (vuruş), kind, midi, dur (vuruş), vol}] */
  function genBar(L) {
    if (!L.plan.length) planPhrase(L);
    const cfg = MODES[L.name], bar = L.plan.shift(), ev = [];
    const barNo = L.phrases * 8 + (8 - L.plan.length);
    if (bar) {
      let at = 0;
      for (let i = 0; i < bar.r.length; i++) {
        const len = bar.r[i] / 2;
        if (Math.random() < cfg.dens || i === 0) ev.push({ at: at + rnd(-0.02, 0.02), kind: 'pluck', midi: degToMidi(cfg, bar.deg[i]), dur: len, vol: rnd(0.75, 1) * (i === 0 ? 1 : 0.85) });
        at += len;
      }
    }
    if (L.name === 'combat') {
      for (let i = 0; i < 8; i++) ev.push({ at: i / 2, kind: 'pluck', midi: degToMidi(cfg, L.riff[i]) - 12, dur: 0.5, vol: i % 4 === 0 ? 0.7 : 0.45 });
      const pat = Math.random() < 0.7 ? [0, 1.5, 2, 3] : [0, 1, 2, 2.5, 3.5];
      for (const b of pat) ev.push({ at: b, kind: 'drum', midi: 0, dur: 0.3, vol: b === 0 || b === 2 ? 1 : 0.6 });
    } else if (barNo % 4 === 0 && (bar || Math.random() < 0.5)) {
      ev.push({ at: 0, kind: 'drone', midi: cfg.root - 24, dur: 16, vol: 1 });
    } else if (bar && Math.random() < 0.5) {
      ev.push({ at: 0, kind: 'pluck', midi: cfg.root - 12 + pickA([0, 0, 7]), dur: 2, vol: 0.5 });
    }
    return { ev, rest: !bar, beats: 4 };
  }
  /** Çatışma sinyali: oyuncuya 700 px içinde onu kovalayan/saldıran düşman. */
  const HOT = { chase: 1, attack: 1, aggro: 1, special: 1, charging: 1, recover: 1, hunt: 1 };
  function hostileNear(game) {
    const p = game && game.player;
    if (!p || p.dead) return false;
    const b = p.mount || p;
    for (const e of game.entities) {
      if (e.dead || e.kind !== 'actor' || e === p || !HOT[e.state]) continue;
      if (e.team === 'player' || e.team === 'town' || e.team === 'neutral' && !e.sp) continue;
      const dx = e.x - b.x, dy = e.y - b.y;
      if (dx * dx + dy * dy < 700 * 700) return true;
    }
    return false;
  }
  /** Durum seçimi (histerezis): çatışmaya 1 sn sürekli sinyalle gir, 8 sn sessizlikle çık; gece 0,5 üstü gir / 0,4 altı çık. */
  function pickMode(S, sig, dark, dt) {
    if (sig) { S.combatOn += dt; S.combatOff = 0; } else { S.combatOff += dt; if (S.combatOff > 1.5) S.combatOn = 0; }
    if (S.want === 'combat') { if (S.combatOff >= 8) S.want = null; }
    else if (S.combatOn >= 1) S.want = 'combat';
    if (dark > 0.5) S.night = true; else if (dark < 0.4) S.night = false;
    if (S.want !== 'combat') S.want = S.night ? 'night' : 'day';
    return S.want;
  }

  /* ---- ses üretimi ---- */
  function pluckBuf(midi, bright) {
    const key = midi + ':' + bright;
    if (M.buffers[key]) return M.buffers[key];
    const sr = ctx.sampleRate, f = mtof(midi), N = Math.max(2, Math.round(sr / f)), len = Math.floor(sr * (midi < 50 ? 2.2 : 1.7));
    const buf = ctx.createBuffer(1, len, sr), y = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < N; i++) { const w = Math.random() * 2 - 1; lp += (w - lp) * bright; y[i] = lp * 0.9; }   // parlaklık: başlangıç gürültüsünü süz
    const decay = 0.996 + Math.min(0.0035, midi * 0.00004);
    for (let i = N; i < len; i++) y[i] = decay * 0.5 * (y[i - N] + y[i - N - 1 < 0 ? 0 : i - N - 1]);
    const fade = Math.floor(sr * 0.08);
    for (let i = 0; i < fade; i++) y[len - 1 - i] *= i / fade;
    M.buffers[key] = buf;
    return buf;
  }
  function track(src) { M.active++; M.started++; if (M.active > M.peak) M.peak = M.active; src.onended = () => { M.active--; try { src.disconnect(); } catch (e) { /* */ } }; }
  function playEvent(L, e, t, spb) {
    const out = M.layers[L.name].input, cfg = MODES[L.name];
    if (e.kind === 'pluck') {
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = pluckBuf(e.midi, cfg.bright);
      s.playbackRate.value = 1 + rnd(-0.0015, 0.0015);
      g.gain.value = 0.22 * e.vol;
      s.connect(g); g.connect(out); track(s); s.start(t);
      s.onended = ((h) => () => { h(); try { g.disconnect(); } catch (x) { /* */ } })(s.onended);
    } else if (e.kind === 'drone') {
      const dur = e.dur * spb, g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 360; lp.Q.value = 0.4;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(cfg.drone, t + 3); g.gain.setValueAtTime(cfg.drone, t + dur - 3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      lp.connect(g); g.connect(out);
      const oscs = [-5, 5, 702].map((c) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(e.midi); o.detune.value = c; const og = ctx.createGain(); og.gain.value = c > 700 ? 0.4 : 1; o.connect(og); og.connect(lp); track(o); o.start(t); o.stop(t + dur + 0.05); return o; });
      oscs[0].onended = ((h) => () => { h(); try { lp.disconnect(); g.disconnect(); } catch (x) { /* */ } })(oscs[0].onended);
    } else if (e.kind === 'drum') {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.18);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3 * e.vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g); g.connect(out); track(o); o.start(t); o.stop(t + 0.36);
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
      n.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
      ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.05 * e.vol, t + 0.004); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      n.connect(f); f.connect(ng); ng.connect(out); track(n); n.start(t, Math.random(), 0.12);
    }
  }
  function buildMusic() {
    musicBus = ctx.createGain(); musicBus.gain.value = VOL.music; musicBus.connect(master);
    musicState = ctx.createGain(); musicState.gain.value = 0; musicState.connect(musicBus);
    // hafif oda yankısı: tek gecikme + geri besleme (sabit düğümler)
    const dl = ctx.createDelay(1), fb = ctx.createGain(), dlp = ctx.createBiquadFilter(), wet = ctx.createGain();
    dl.delayTime.value = 0.27; fb.gain.value = 0.28; dlp.type = 'lowpass'; dlp.frequency.value = 1800; wet.gain.value = 0.22;
    dl.connect(dlp); dlp.connect(fb); fb.connect(dl); dlp.connect(wet); wet.connect(musicState);
    for (const name in MODES) {
      const input = ctx.createGain(), body = ctx.createBiquadFilter(), warm = ctx.createBiquadFilter(), g = ctx.createGain();
      body.type = 'lowpass'; body.frequency.value = MODES[name].cut; body.Q.value = 0.7;
      warm.type = 'peaking'; warm.frequency.value = 240; warm.gain.value = 3; warm.Q.value = 1;
      g.gain.value = 0;
      input.connect(body); body.connect(warm); warm.connect(g); g.connect(musicState); g.connect(dl);
      M.layers[name] = { input, gain: g, L: layerState(name), nextT: 0 };
    }
    M.built = true;
  }
  /** setAmbience'tan çağrılır: durum seç, katmanları yumuşakça karıştır, önden planla. */
  function musicTick(game, st) {
    if (!M.built) buildMusic();
    const now = ctx.currentTime, dt = M.lastT ? Math.min(2, now - M.lastT) : 0.5;
    M.lastT = now;
    const playing = st === 'play' || st === 'dialog';
    const dark = game && game.time && LV.Lighting ? LV.Lighting.darkness(game) || 0 : 0;
    const want = pickMode(M, playing && hostileNear(game), dark, playing ? dt : 0);
    const k = st === 'title' ? 0 : st === 'dead' ? 0 : playing ? 1 : 0.35;      // duraklatma/menü: kıs; ölüm/başlık: sustur
    M.stateK = k;
    // otomasyon olayı yalnız hedef değişince eklenir (final D7): her 0,5 sn'de yeniden eklemek, işlenmeyen (sessiz) katmanlarda
    // olay listesini uzun oturumda büyütüyor ve kazanç okumasını bayat bırakıyordu (ölçüm: gündüz katmanı 0,169'da donuyordu). Eğri aynı.
    if (M.kSet !== k) { M.kSet = k; musicState.gain.setTargetAtTime(k, now, st === 'dead' ? 0.8 : 0.5); }
    if (M.mode !== want) M.mode = want;
    for (const name in M.layers) {
      const Ly = M.layers[name], on = name === want && k > 0, tgt = on ? 1 : 0;
      if (Ly.tgt !== tgt) { Ly.tgt = tgt; Ly.gain.gain.setTargetAtTime(tgt, now, on ? 1.2 : 1.6); }      // ~4–5 sn çapraz geçiş
      if (!on) { Ly.nextT = 0; continue; }
      if (Ly.nextT < now) Ly.nextT = now + 0.1;                           // sekme gizliyse geri birikmiş ölçü çalma
      const spb = 60 / MODES[name].bpm;
      while (Ly.nextT < now + LOOKAHEAD) {
        const bar = genBar(Ly.L);
        for (const e of bar.ev) playEvent(Ly.L, e, Ly.nextT + Math.max(0, e.at) * spb, spb);
        Ly.nextT += bar.beats * spb; M.bars++;
      }
    }
  }

  const Audio = {
    /** Kullanıcı hareketiyle çağrılır; AudioContext kurar/sürdürür. Tekrar çağrılabilir. */
    init() {
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return false;
          ctx = new AC();
          comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5;
          comp.attack.value = 0.004; comp.release.value = 0.2;
          master = ctx.createGain(); master.gain.value = VOL.master;
          master.connect(comp); comp.connect(ctx.destination);
          sfxBus = ctx.createGain(); sfxBus.gain.value = VOL.sfx; sfxBus.connect(master);
          const len = Math.floor(ctx.sampleRate * 2);
          noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
          const d = noiseBuf.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
          panOK = typeof ctx.createStereoPanner === 'function';
        }
        if (ctx.state === 'suspended' && ctx.resume) {
          const pr = ctx.resume();
          if (pr && pr.catch) pr.catch(function () {});
        }
        return true;
      } catch (err) {
        ctx = null;
        return false;
      }
    },

    /** Ses çalınabilir durumda mı? */
    ready() { return !!(ctx && ctx.state === 'running'); },

    /** Genel ses (müzik + efekt). */
    setVolume(v) { VOL.master = clamp(+v || 0, 0, 1); if (master) master.gain.setTargetAtTime(VOL.master, ctx.currentTime, 0.05); },
    /** Yalnız müzik; genel ve efekt sesinden bağımsız (3. parti ayarlar menüsü kullanır). */
    setMusicVolume(v) { VOL.music = clamp(+v || 0, 0, 1); if (musicBus) musicBus.gain.setTargetAtTime(VOL.music, ctx.currentTime, 0.08); },
    /** Yalnız efekt + ortam sesi. */
    setSfxVolume(v) { VOL.sfx = clamp(+v || 0, 0, 1); if (sfxBus) sfxBus.gain.setTargetAtTime(VOL.sfx, ctx.currentTime, 0.05); },
    volumes() { return { master: VOL.master, music: VOL.music, sfx: VOL.sfx }; },
    /** Test/ölçüm: müzik durumu ve düğüm sayıları. */
    musicStats() {
      const g = {};
      for (const n in M.layers) g[n] = +M.layers[n].gain.gain.value.toFixed(3);
      return { built: M.built, mode: M.mode, stateK: M.stateK, active: M.active, peak: M.peak, started: M.started, bars: M.bars, layers: Object.keys(M.layers).length, gains: g,
        bus: musicBus ? +musicBus.gain.value.toFixed(3) : null, sfx: sfxBus ? +sfxBus.gain.value.toFixed(3) : null, state: musicState ? +musicState.gain.value.toFixed(3) : null, buffers: Object.keys(M.buffers).length };
    },
    Music: { MODES, layerState, planPhrase, genBar, pickMode, hostileNear, degToMidi, newState: () => ({ want: 'day', combatOn: 0, combatOff: 99, night: false }) },

    /** name: SFX adı. opts: {x,y} (uzaklık zayıflatma + pan), {volume} */
    play(name, opts) {
      if (!ctx || ctx.state !== 'running') return;
      const fn = SFX[name];
      if (!fn) return;
      try {
        const now = ctx.currentTime;
        const lt = lastT[name];
        if (lt !== undefined && now - lt < RATE_LIMIT) return;
        let vol = 1, pan = 0;
        if (opts && typeof opts.x === 'number' && typeof opts.y === 'number') {
          const g = LV.game, p = g && g.player;
          if (p) {
            const b = p.mount || p;
            const dx = opts.x - b.x, dy = opts.y - b.y;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d >= MAX_DIST) return;
            const k = 1 - d / MAX_DIST;
            vol = k * Math.sqrt(k);
            pan = clamp(dx / 700, -1, 1) * 0.65;
          }
        }
        if (opts && typeof opts.volume === 'number') vol *= opts.volume;
        if (vol < 0.01) return;
        lastT[name] = now;
        const out = ctx.createGain();
        out.gain.value = vol;
        if (panOK && Math.abs(pan) > 0.02) {
          const pn = ctx.createStereoPanner();
          pn.pan.value = pan;
          out.connect(pn); pn.connect(sfxBus);
        } else {
          out.connect(sfxBus);
        }
        fn(out, now + 0.005, opts);
      } catch (err) { /* ses asla oyunu çökertmemeli */ }
    },

    /** Ortam: hafif rüzgâr + gece cırcır böcekleri. Seyrek çağrılır (UI ~0.5 sn'de bir). */
    setAmbience(game) {
      if (!ctx || ctx.state !== 'running') return;
      try {
        if (!amb.built) buildAmbience();
        const st = game ? game.state : 'title';
        const playing = st === 'play' || st === 'dialog';
        let dark = 0;
        if (game && game.time && LV.Lighting && LV.Lighting.darkness) dark = LV.Lighting.darkness(game) || 0;
        let region = '';
        if (playing && game.world && game.world.regionAt && game.player) {
          const b = game.player.mount || game.player;
          region = game.world.regionAt(b.x, b.y) || '';
        }
        let wind = st === 'title' ? 0.05 : playing ? 0.035 : 0.015;
        if (region.indexOf('Vadi') >= 0 || region.indexOf('Harabe') >= 0) wind *= 1.7;
        const cr = playing ? 0.03 * clamp((dark - 0.3) / 0.4, 0, 1) : 0;
        const now = ctx.currentTime;
        amb.windGain.gain.setTargetAtTime(wind, now, 1.2);
        amb.crickGain.gain.setTargetAtTime(cr, now, 1.5);
      } catch (err) { /* yoksay */ }
      try { musicTick(game, game ? game.state : 'title'); } catch (err) { /* müzik asla oyunu çökertmemeli */ }
    },
  };

  LV.Audio = Audio;
})();

/* Elementler: Ateş Kıvılcımı (ateş topu), karo tabanlı yangın + rüzgâr, patlamalar, telekinezi,
   etkileşimli dünya nesneleri (Kaya, Yağ Fıçısı, Barikat, Kuru Çalı, Saman Balyası).
   Sözleşme: CONTRACT.md -> LV.Elements */
(function () {
  'use strict';
  const U = LV.U, TAU = U.TAU, CFG = LV.CFG;
  const TS = CFG.TILE;

  /* =====================================================================
     Yardımcılar
     ===================================================================== */
  function sfx(name, x, y) {
    const A = LV.Audio;
    if (!A || typeof A.play !== 'function') return;
    try { A.play(name, x === undefined ? undefined : { x, y }); } catch (err) { console.error('[Elements ses]', err); }
  }
  function emit(game, name, data) { if (game && game.events) game.events.emit(name, data); }
  function isLiving(e) { return e.kind === 'actor' || e.kind === 'mount'; }
  function onScreen(game, x, y, m) {
    const c = game.camera;
    if (!c || !c.w) return true;
    return x > c.x - m && x < c.x + c.w + m && y > c.y - m && y < c.y + c.h + m;
  }
  function shake(game, a) { const c = game.camera; if (c) c.shake = Math.max(c.shake || 0, a); }
  function hitstop(game, t) { game.hitstop = Math.min(0.12, Math.max(game.hitstop || 0, t)); }
  function hash(n) {
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function damage(game, e, amt, kind, src, kx, ky) {
    const C = LV.Combat;
    if (!C || typeof C.applyDamage !== 'function') return false;
    return C.applyDamage(game, e, amt, { source: src === e ? null : (src || null), kind, kx: kx || 0, ky: ky || 0 });
  }
  function hasMana(p, cost) { return typeof p.mana !== 'number' || p.mana >= cost; }
  function useMana(p, cost) { if (typeof p.mana === 'number') p.mana = Math.max(0, p.mana - cost); }
  /** Yetenek çarpanı (LV.Progression → e.mods[k]); yoksa d */
  function md(e, k, d) { const m = e && e.mods; return m && m[k] !== undefined ? m[k] : d; }

  // Tahsissiz parçacık: tek seçenek nesnesi (Particles.spawn alanları kopyalar)
  const PO = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0.6, size: 3, size1: 0, color: '#fff', drag: 2, gravity: 0, glow: false, shape: 0 };
  function part(game, x, y, z, vx, vy, vz, life, size, size1, color, drag, gravity, glow, shape) {
    if (!game.particles) return;
    PO.x = x; PO.y = y; PO.z = z; PO.vx = vx; PO.vy = vy; PO.vz = vz;
    PO.life = life; PO.size = size; PO.size1 = size1; PO.color = color;
    PO.drag = drag; PO.gravity = gravity; PO.glow = glow; PO.shape = shape;
    LV.Particles.spawn(game, PO);
  }

  // İç içe ızgara sorguları için derinlikli tampon yığını (patlama -> ölüm -> patlama zincirleri güvenli)
  const BUFS = []; let bufDepth = 0;
  function query(game, x, y, r) {
    if (!BUFS[bufDepth]) BUFS[bufDepth] = [];
    const b = BUFS[bufDepth++];
    if (game.grid) game.grid.query(x, y, r, b); else b.length = 0;
    return b;
  }
  function release() { bufDepth--; BUFS[bufDepth].length = 0; }

  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }

  const EMBER_COLS = ['#ffd27a', '#ff9b3a', '#ff6a1a', '#ffb347'];
  const SMOKE_COLS = ['rgba(46,40,37,0.42)', 'rgba(60,54,50,0.38)', 'rgba(34,30,28,0.45)'];
  const FIRE_RGB = [255, 140, 52], FB_RGB = [255, 160, 70], TK_RGB = [120, 200, 255], BLAST_RGB = [255, 190, 110];
  const NX8 = [1, -1, 0, 0, 1, 1, -1, -1], NY8 = [0, 0, 1, -1, 1, -1, 1, -1];

  /* =====================================================================
     Durum
     ===================================================================== */
  const MAX_PROJ = 24, MAX_RINGS = 16, MAX_SCORCH = 80, MAX_EMBER = 256;
  const st = {
    game: null, world: null, W: 0, H: 0,
    fireT: null, fireDur: null, firePos: null, fireSrc: null, cells: null, count: 0,
    spreadAcc: 0, contactAcc: 0, visCells: 0, time: 0, wet: 0,
    emberIdx: new Int32Array(MAX_EMBER), emberT: new Float32Array(MAX_EMBER), emberCur: 0,
    windA: Math.random() * TAU, windTarget: 0, windS: 0.6, windSTarget: 0.6, windTimer: 0, windX: 0, windY: 0,
    proj: [], rings: [], scorch: [], scorchCur: 0, pending: [],
    carry: null, grabTimer: 0, msgCd: 0, fireCd: 0, humT: 0,
    burningEnts: [], lightPool: [], lightN: 0,
    buckets: new Float32Array(1024 * 3),
    spr: null,
  };
  for (let i = 0; i < MAX_PROJ; i++) st.proj.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, dist: 0, maxDist: 0, life: 0, power: 1, src: null, ang: 0 });
  for (let i = 0; i < MAX_RINGS; i++) st.rings.push({ alive: false, x: 0, y: 0, R: 0, t: 0, max: 0.5, big: false });

  function ensure(game) {
    if (!game || !game.world) return false;
    if (st.world !== game.world) setupWorld(game);
    if (!st.spr) buildSprites();
    return true;
  }

  function setupWorld(game) {
    const w = game.world;
    st.game = game; st.world = w;
    st.W = w.w | 0; st.H = w.h | 0;
    const N = st.W * st.H;
    st.fireT = new Float32Array(N);
    st.fireDur = new Float32Array(N);
    st.firePos = new Int32Array(N).fill(-1);
    st.fireSrc = new Uint8Array(N);
    st.cells = new Int32Array(CFG.FIRE.maxCells);
    st.count = 0;
    st.emberT.fill(0);
    st.scorch.length = 0; st.scorchCur = 0;
    st.pending.length = 0;
    st.carry = null;
    st.windTarget = st.windA;
  }

  /* ---------------- dünya sarmalayıcıları (savunmacı) ---------------- */
  function tileFlammable(tx, ty) {
    const w = st.world;
    if (tx < 0 || ty < 0 || tx >= st.W || ty >= st.H) return false;
    if (typeof w.isFlammable === 'function') return !!w.isFlammable(tx, ty);
    return !!(w.T && w.tileAt && w.tileAt(tx, ty) === w.T.DRYGRASS);
  }
  function tileBlocks(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= st.W || ty >= st.H) return true;
    const w = st.world;
    return typeof w.blocksProjectile === 'function' ? !!w.blocksProjectile(tx, ty) : false;
  }
  function tileWater(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= st.W || ty >= st.H) return false;
    const w = st.world;
    return typeof w.isWater === 'function' ? !!w.isWater(tx, ty) : false;
  }
  function burnTile(tx, ty) {
    const w = st.world;
    if (typeof w.burnTile === 'function') w.burnTile(tx, ty);
    else if (typeof w.setTile === 'function' && w.T && w.T.ASH !== undefined) w.setTile(tx, ty, w.T.ASH);
  }

  /* =====================================================================
     Önceden çizilmiş sprite'lar (init'te bir kez)
     ===================================================================== */
  const FW = 24, FH = 42;
  function drawFlameFrame(g, f, lean) {
    const ph = (f / 8) * TAU;
    const cx = FW / 2, base = FH - 3;
    const tipX = cx + lean * 6 + Math.sin(ph) * 2.6;
    const tipY = 3 + (1 + Math.sin(ph * 2 + 0.7)) * 3;
    const wob = Math.sin(ph + 1.3) * 2.2;
    let gr = g.createLinearGradient(0, base, 0, tipY);
    gr.addColorStop(0, 'rgba(255,214,96,0.95)');
    gr.addColorStop(0.35, 'rgba(255,128,30,0.9)');
    gr.addColorStop(0.72, 'rgba(205,48,16,0.55)');
    gr.addColorStop(1, 'rgba(120,20,10,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(cx - 8, base - 2);
    g.bezierCurveTo(cx - 11.5, base - 14 + wob, cx - 5 + lean * 3, tipY + 15, tipX, tipY);
    g.bezierCurveTo(cx + 5 + lean * 3, tipY + 15, cx + 11.5, base - 14 - wob, cx + 8, base - 2);
    g.quadraticCurveTo(cx, base + 3, cx - 8, base - 2);
    g.fill();
    // iç çekirdek
    const tip2X = cx + lean * 3.5 + Math.sin(ph + 0.9) * 1.6, tip2Y = tipY + 12 + Math.cos(ph) * 2;
    gr = g.createLinearGradient(0, base, 0, tip2Y);
    gr.addColorStop(0, 'rgba(255,255,226,0.95)');
    gr.addColorStop(0.55, 'rgba(255,224,130,0.75)');
    gr.addColorStop(1, 'rgba(255,170,60,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(cx - 4.5, base - 2);
    g.bezierCurveTo(cx - 6, base - 10, cx - 2 + lean * 2, tip2Y + 8, tip2X, tip2Y);
    g.bezierCurveTo(cx + 2 + lean * 2, tip2Y + 8, cx + 6, base - 10, cx + 4.5, base - 2);
    g.quadraticCurveTo(cx, base + 1, cx - 4.5, base - 2);
    g.fill();
  }

  function radial(size, stops) {
    const c = makeCanvas(size, size), g = c.getContext('2d');
    const r = size / 2;
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    for (let i = 0; i < stops.length; i += 2) gr.addColorStop(stops[i], stops[i + 1]);
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function makeScorch(seed) {
    const S = 72, c = makeCanvas(S, S), g = c.getContext('2d');
    const rng = U.rng(seed);
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, 'rgba(14,10,7,0.78)');
    gr.addColorStop(0.5, 'rgba(24,17,11,0.5)');
    gr.addColorStop(1, 'rgba(30,22,14,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 14; i++) {
      const a = rng() * TAU, d = rng() * S * 0.36, r = 2 + rng() * 7;
      g.fillStyle = 'rgba(12,8,6,' + (0.15 + rng() * 0.3).toFixed(2) + ')';
      g.beginPath(); g.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, r, 0, TAU); g.fill();
    }
    for (let i = 0; i < 22; i++) {
      const a = rng() * TAU, d = rng() * S * 0.34;
      g.fillStyle = rng() < 0.5 ? 'rgba(150,140,130,0.35)' : 'rgba(90,84,78,0.4)';
      g.fillRect(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1.5, 1.5);
    }
    return c;
  }

  function buildSprites() {
    const spr = { flames: [[], [], []] };
    for (let l = 0; l < 3; l++) {
      for (let f = 0; f < 8; f++) {
        const c = makeCanvas(FW, FH);
        drawFlameFrame(c.getContext('2d'), f, l - 1);
        spr.flames[l].push(c);
      }
    }
    spr.glow = radial(64, [0, 'rgba(255,170,70,0.6)', 0.4, 'rgba(255,110,30,0.24)', 1, 'rgba(255,80,20,0)']);
    spr.fireball = radial(32, [0, 'rgba(255,255,236,1)', 0.25, 'rgba(255,222,120,0.95)', 0.55, 'rgba(255,120,30,0.55)', 1, 'rgba(255,60,10,0)']);
    spr.tk = radial(48, [0, 'rgba(210,245,255,0.85)', 0.4, 'rgba(110,180,255,0.35)', 1, 'rgba(150,80,255,0)']);
    spr.flash = radial(96, [0, 'rgba(255,250,220,0.95)', 0.3, 'rgba(255,190,90,0.6)', 0.7, 'rgba(255,90,20,0.18)', 1, 'rgba(255,60,10,0)']);
    spr.scorch = [makeScorch(11), makeScorch(29), makeScorch(47)];
    st.spr = spr;
  }

  /* --- nesne sprite'ları: temel + kömürleşmiş + beyaz (hasar parlaması) varyantları --- */
  function variants(c) {
    const ch = makeCanvas(c.width, c.height), g = ch.getContext('2d');
    g.drawImage(c, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(24,13,7,0.9)';
    g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 10; i++) {
      g.fillStyle = i & 1 ? 'rgba(255,110,30,0.75)' : 'rgba(255,170,60,0.6)';
      g.fillRect(Math.random() * c.width, Math.random() * c.height, 1.5, 1.5);
    }
    const wh = makeCanvas(c.width, c.height), g2 = wh.getContext('2d');
    g2.drawImage(c, 0, 0);
    g2.globalCompositeOperation = 'source-atop';
    g2.fillStyle = '#ffffff';
    g2.fillRect(0, 0, c.width, c.height);
    return { img: c, char: ch, white: wh, w: c.width, h: c.height };
  }

  function rockSprite(r, seed) {
    const S = Math.ceil(r * 2 + 14), c = makeCanvas(S, S), g = c.getContext('2d');
    const rng = U.rng(seed);
    const cx = S / 2, cy = S / 2 - 1, sq = 0.84;
    const n = 9 + ((rng() * 4) | 0);
    const px = [], py = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (rng() - 0.5) * 0.4;
      const rr = r * (0.84 + rng() * 0.22);
      px.push(Math.cos(a) * rr); py.push(Math.sin(a) * rr * sq);
    }
    const path = (ox, oy, s) => {
      g.beginPath();
      g.moveTo(cx + px[0] * s + ox, cy + py[0] * s + oy);
      for (let i = 1; i < n; i++) g.lineTo(cx + px[i] * s + ox, cy + py[i] * s + oy);
      g.closePath();
    };
    const warm = rng() < 0.4;
    const light = warm ? '#aaa092' : '#a9abb2', dark = warm ? '#6c6358' : '#6b6e77', side = warm ? '#4a433b' : '#45474e';
    // yan yüz (yükseklik hissi)
    path(0, 4, 1); g.fillStyle = side; g.fill();
    // üst yüz
    const gr = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    gr.addColorStop(0, light); gr.addColorStop(1, dark);
    path(0, 0, 1); g.fillStyle = gr; g.fill();
    // fasetler
    g.save(); path(0, 0, 1); g.clip();
    for (let k = 0; k < 3; k++) {
      const i = (rng() * n) | 0, j = (i + 1) % n;
      g.fillStyle = 'rgba(30,30,40,' + (0.12 + rng() * 0.12).toFixed(2) + ')';
      g.beginPath();
      g.moveTo(cx + (rng() - 0.5) * r * 0.4, cy + (rng() - 0.5) * r * 0.3);
      g.lineTo(cx + px[i], cy + py[i]); g.lineTo(cx + px[j], cy + py[j]);
      g.closePath(); g.fill();
    }
    // yosun (kuzey-batı yüzünde)
    for (let k = 0; k < 6; k++) {
      const mx = cx - r * 0.35 + (rng() - 0.5) * r * 0.9, my = cy - r * 0.4 + (rng() - 0.5) * r * 0.5;
      g.fillStyle = 'rgba(78,116,48,' + (0.4 + rng() * 0.3).toFixed(2) + ')';
      g.beginPath(); g.arc(mx, my, r * (0.12 + rng() * 0.16), 0, TAU); g.fill();
      g.fillStyle = 'rgba(132,168,82,0.5)';
      g.fillRect(mx - 1, my - 1, 1.6, 1.6);
    }
    // çatlak
    g.strokeStyle = 'rgba(28,28,32,0.5)'; g.lineWidth = 1;
    g.beginPath();
    let qx = cx + (rng() - 0.5) * r * 0.6, qy = cy + (rng() - 0.5) * r * 0.4;
    g.moveTo(qx, qy);
    for (let k = 0; k < 3; k++) { qx += (rng() - 0.3) * r * 0.4; qy += (rng() - 0.5) * r * 0.35; g.lineTo(qx, qy); }
    g.stroke();
    g.restore();
    // vurgu kenarı (sol üst)
    g.strokeStyle = 'rgba(255,255,255,0.38)'; g.lineWidth = 1.4;
    g.beginPath();
    let started = false;
    for (let i = 0; i <= n; i++) {
      const k = i % n, a = Math.atan2(py[k], px[k]);
      if (a < -0.2 && a > -2.9) {
        if (!started) { g.moveTo(cx + px[k] * 0.96, cy + py[k] * 0.96); started = true; } else g.lineTo(cx + px[k] * 0.96, cy + py[k] * 0.96);
      }
    }
    g.stroke();
    path(0, 0, 1); g.strokeStyle = 'rgba(18,18,22,0.55)'; g.lineWidth = 1; g.stroke();
    return variants(c);
  }

  function barrelSprite() {
    const c = makeCanvas(30, 40), g = c.getContext('2d');
    const cx = 15, top = 7, bottom = 35, hw = 11;
    // gövde
    const gr = g.createLinearGradient(cx - hw - 2, 0, cx + hw + 2, 0);
    gr.addColorStop(0, '#4a100c'); gr.addColorStop(0.28, '#b3301e'); gr.addColorStop(0.5, '#d8492c');
    gr.addColorStop(0.78, '#9a2516'); gr.addColorStop(1, '#3f0d09');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(cx - hw + 1, top + 3);
    g.quadraticCurveTo(cx - hw - 2.5, (top + bottom) / 2, cx - hw + 1, bottom - 2);
    g.ellipse(cx, bottom - 2, hw - 1, 3.4, 0, Math.PI, 0, true);
    g.quadraticCurveTo(cx + hw + 2.5, (top + bottom) / 2, cx + hw - 1, top + 3);
    g.closePath();
    g.fill();
    // çıtalar
    g.strokeStyle = 'rgba(50,8,4,0.45)'; g.lineWidth = 1;
    for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(cx + k * 6, top + 5); g.lineTo(cx + k * 6.6, bottom - 3); g.stroke(); }
    // demir çemberler
    const hoop = (y, w) => {
      g.fillStyle = '#2a2420'; g.fillRect(cx - w, y - 1.6, w * 2, 3.2);
      g.fillStyle = 'rgba(150,140,128,0.55)'; g.fillRect(cx - w + 1, y - 1.6, w * 2 - 2, 0.9);
    };
    hoop(top + 9, hw + 1.6); hoop(bottom - 9, hw + 1.6);
    // tehlike işareti (alev)
    const my = (top + bottom) / 2 + 0.5;
    g.fillStyle = '#f2c230';
    g.beginPath(); g.moveTo(cx, my - 5); g.lineTo(cx + 4.5, my + 3); g.lineTo(cx - 4.5, my + 3); g.closePath(); g.fill();
    g.fillStyle = '#3a1606';
    g.beginPath(); g.moveTo(cx, my - 2.2); g.quadraticCurveTo(cx + 2.2, my + 1, cx, my + 2.2); g.quadraticCurveTo(cx - 2.2, my + 1, cx, my - 2.2); g.fill();
    // kapak
    g.fillStyle = '#7e2216';
    g.beginPath(); g.ellipse(cx, top + 3, hw - 1, 3.8, 0, 0, TAU); g.fill();
    g.strokeStyle = '#2a2420'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#1c1512'; g.beginPath(); g.arc(cx + 4, top + 3, 1.6, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,190,160,0.4)'; g.lineWidth = 1;
    g.beginPath(); g.ellipse(cx, top + 3, hw - 3, 2.2, 0, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
    // parlama şeridi
    g.fillStyle = 'rgba(255,200,170,0.22)'; g.fillRect(cx - 5, top + 6, 2, bottom - top - 10);
    // yağ damlası
    g.fillStyle = 'rgba(25,10,5,0.6)'; g.beginPath(); g.ellipse(cx + 6, top + 13, 1.2, 2.6, 0, 0, TAU); g.fill();
    return variants(c);
  }

  function stake(g, x0, y0, x1, y1, w) {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l * w / 2, ny = dx / l * w / 2;
    const tx = x0 + dx * 0.8, ty = y0 + dy * 0.8;
    g.fillStyle = '#6e4a27';
    g.beginPath(); g.moveTo(x0 + nx, y0 + ny); g.lineTo(tx + nx, ty + ny); g.lineTo(tx - nx, ty - ny); g.lineTo(x0 - nx, y0 - ny); g.closePath(); g.fill();
    g.fillStyle = 'rgba(160,120,70,0.5)';
    g.beginPath(); g.moveTo(x0 + nx * 0.4, y0 + ny * 0.4); g.lineTo(tx + nx * 0.4, ty + ny * 0.4); g.lineTo(tx, ty); g.lineTo(x0, y0); g.closePath(); g.fill();
    // sivri uç (yontulmuş, açık renk)
    g.fillStyle = '#d6c091';
    g.beginPath(); g.moveTo(tx + nx, ty + ny); g.lineTo(x1, y1); g.lineTo(tx - nx, ty - ny); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,18,8,0.6)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(x0 + nx, y0 + ny); g.lineTo(tx + nx, ty + ny); g.lineTo(x1, y1); g.lineTo(tx - nx, ty - ny); g.lineTo(x0 - nx, y0 - ny); g.stroke();
  }

  function barricadeSprite() {
    const W = 64, H = 46, c = makeCanvas(W, H), g = c.getContext('2d');
    const cy = 27;
    // arka kazıklar
    for (let i = 0; i < 5; i++) { const px = 10 + i * 11; stake(g, px + 6, cy + 13, px - 6, cy - 21, 4.2); }
    // ana kütük
    const gr = g.createLinearGradient(0, cy - 4, 0, cy + 4);
    gr.addColorStop(0, '#9a7042'); gr.addColorStop(0.5, '#73502a'); gr.addColorStop(1, '#4a3118');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(5, cy - 4); g.lineTo(59, cy - 4); g.quadraticCurveTo(62, cy, 59, cy + 4); g.lineTo(5, cy + 4); g.quadraticCurveTo(2, cy, 5, cy - 4);
    g.fill();
    g.strokeStyle = 'rgba(40,24,10,0.55)'; g.lineWidth = 0.8;
    for (let x = 8; x < 58; x += 7) { g.beginPath(); g.moveTo(x, cy - 3); g.lineTo(x + 3, cy + 3); g.stroke(); }
    g.fillStyle = '#c7a46a'; g.beginPath(); g.ellipse(5, cy, 2, 3.6, 0, 0, TAU); g.fill();
    g.fillStyle = '#c7a46a'; g.beginPath(); g.ellipse(59, cy, 2, 3.6, 0, 0, TAU); g.fill();
    // ön kazıklar
    for (let i = 0; i < 5; i++) { const px = 10 + i * 11; stake(g, px - 6, cy + 13, px + 6, cy - 21, 4.2); }
    // ip bağları
    g.fillStyle = '#cdb47e';
    for (let i = 0; i < 5; i++) { const px = 10 + i * 11; g.fillRect(px - 2.5, cy - 2.5, 5, 2); g.fillRect(px - 2.5, cy + 0.8, 5, 1.4); }
    return variants(c);
  }

  function bushSprite(seed) {
    const W = 36, H = 32, c = makeCanvas(W, H), g = c.getContext('2d');
    const rng = U.rng(seed);
    const cx = W / 2, cy = H / 2 + 2;
    const cols = ['#9c8a4a', '#b59f58', '#8a7a3e', '#c4ae68', '#7d6b36', '#a6904c'];
    // dallar
    g.strokeStyle = '#5e472b'; g.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (rng() - 0.5) * 2.8, l = 8 + rng() * 8;
      g.beginPath(); g.moveTo(cx, cy + 6); g.lineTo(cx + Math.cos(a) * l, cy + 4 + Math.sin(a) * l * 0.8); g.stroke();
    }
    // kuru yaprak kümeleri
    for (let i = 0; i < 11; i++) {
      const a = rng() * TAU, d = rng() * 8;
      const x = cx + Math.cos(a) * d * 1.2, y = cy + Math.sin(a) * d * 0.75 - 2, r = 3.5 + rng() * 3.5;
      g.fillStyle = 'rgba(60,45,20,0.35)'; g.beginPath(); g.arc(x + 0.8, y + 1.4, r, 0, TAU); g.fill();
      g.fillStyle = cols[(rng() * cols.length) | 0]; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    // vurgular ve sivri kuru saplar
    for (let i = 0; i < 12; i++) { g.fillStyle = rng() < 0.5 ? '#e0cc8a' : '#d4bd74'; g.fillRect(cx + (rng() - 0.5) * 20, cy + (rng() - 0.5) * 14 - 3, 1.4, 1.4); }
    g.strokeStyle = '#a58c52'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const x = cx + (rng() - 0.5) * 18, y = cy + (rng() - 0.5) * 8 - 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rng() - 0.5) * 6, y - 6 - rng() * 6); g.stroke();
    }
    return variants(c);
  }

  function haySprite() {
    const W = 36, H = 34, c = makeCanvas(W, H), g = c.getContext('2d');
    const rng = U.rng(77);
    // yan yüz
    g.fillStyle = '#9b7428'; g.fillRect(3, 17, 30, 12);
    g.fillStyle = 'rgba(60,40,10,0.35)'; g.fillRect(3, 25, 30, 4);
    // üst yüz
    const gr = g.createLinearGradient(0, 5, 0, 19);
    gr.addColorStop(0, '#ebc95e'); gr.addColorStop(1, '#c99a38');
    g.fillStyle = gr; g.fillRect(3, 5, 30, 13);
    // saman çizgileri
    for (let i = 0; i < 70; i++) {
      const x = 4 + rng() * 28, y = 5 + rng() * 23, l = 2 + rng() * 4;
      g.strokeStyle = rng() < 0.5 ? 'rgba(120,85,25,0.5)' : 'rgba(255,236,150,0.6)';
      g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (rng() - 0.5) * 1.5); g.stroke();
    }
    // sicim bantları
    g.fillStyle = '#6b4a1e';
    g.fillRect(11, 5, 2, 24); g.fillRect(23, 5, 2, 24);
    g.fillStyle = 'rgba(190,150,90,0.5)'; g.fillRect(11, 5, 0.8, 24); g.fillRect(23, 5, 0.8, 24);
    // dışarı taşan samanlar
    g.strokeStyle = '#e2bf5a'; g.lineWidth = 0.9;
    for (let i = 0; i < 10; i++) {
      const side = rng() < 0.5, x = side ? 3 : 33, y = 7 + rng() * 20;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (side ? -3 : 3) * (0.5 + rng()), y + (rng() - 0.5) * 3); g.stroke();
    }
    g.strokeStyle = 'rgba(70,45,10,0.5)'; g.lineWidth = 1; g.strokeRect(3.5, 5.5, 29, 23);
    return variants(c);
  }

  const SPRITES = { barrel: null, barricade: null, bush: [], hay: null };

  /* =====================================================================
     Nesne sınıfları
     ===================================================================== */
  function shadow(ctx, x, y, rx, ry, a) {
    ctx.globalAlpha = a;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }

  class Prop extends LV.Entity {
    constructor(x, y, o) {
      super(x, y, o);
      this.isElemProp = true;
      this.burnDuration = o.burnDuration || 0;
      this.burnTotal = 0;
      this.burnSource = null;
      this.zv = 0;
      this.rot = 0;
      this.spinV = 0;
      this._thrower = null;
      this._hitId = 0; this._hitT = -9;
      this._spreadAcc = 0;
      this._pending = false;
      this.baseFriction = this.friction;
    }

    update(dt, game) {
      this.tickTimers(dt);
      if (this.lifted || this.static || this.dead) return;
      // dikey yay (fırlatma / patlama sıçraması)
      if (this.z > 0 || this.zv !== 0) {
        this.zv -= 900 * dt;
        this.z += this.zv * dt;
        if (this.z <= 0) {
          this.z = 0;
          const impact = -this.zv;
          if (impact > 140) {
            this.zv = impact * 0.28;
            if (onScreen(game, this.x, this.y, 60)) {
              for (let i = 0; i < 5; i++) {
                const a = Math.random() * TAU, s = 30 + Math.random() * 50;
                part(game, this.x, this.y + this.r * 0.4, 2, Math.cos(a) * s, Math.sin(a) * s * 0.6, 20, 0.5, 3, 7, 'rgba(150,130,100,0.45)', 3, 0, false, 0);
              }
            }
            if (this.type === 'rock') sfx('stone', this.x, this.y);
          } else this.zv = 0;
          if (tileWater((this.x / TS) | 0, (this.y / TS) | 0)) { this.sink(game); return; }
        }
      }
      this.collideMode = this.z > 3 ? 'fly' : 'walk';
      this.friction = this.z > 0 ? 0.3 : this.baseFriction;
      const res = LV.Physics.integrate(game, this, dt, 0.35);
      if (res.hitWall && res.impactSpeed > 160) this.onWallHit(game, res);
      this.spinV *= Math.exp(-(this.z > 0 ? 0.4 : 4) * dt);
      this.rot += this.spinV * dt;
    }

    onWallHit(game, res) {
      if (this.thrown <= 0) return;
      if (this.explosive && res.impactSpeed > 250) { this.detonate(game, this._thrower); return; }
      if (onScreen(game, this.x, this.y, 60)) {
        for (let i = 0; i < 7; i++) {
          const a = Math.atan2(res.ny, res.nx) + (Math.random() - 0.5) * 2.2, s = 40 + Math.random() * 90;
          part(game, this.x - res.nx * this.r, this.y - res.ny * this.r, 6, Math.cos(a) * s, Math.sin(a) * s, 30, 0.6, 3, 8, 'rgba(160,140,110,0.5)', 3, 0, false, 0);
        }
      }
      sfx('stone', this.x, this.y);
      if (this._thrower === game.player) shake(game, 3);
    }

    onCollide(game, other, rel) {
      if (this.thrown > 0 && rel > 200 && !this.dead) thrownHit(game, this, other, rel);
    }

    sink(game) {
      this.dead = true; this.solid = false; this.remove = true;
      if (onScreen(game, this.x, this.y, 80)) {
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * TAU, s = 20 + Math.random() * 60;
          part(game, this.x, this.y, 2, Math.cos(a) * s, Math.sin(a) * s * 0.6, 80 + Math.random() * 90, 0.7, 2.2, 0.5, i & 1 ? '#a8d8ff' : '#e4f4ff', 2, 380, false, 0);
        }
      }
    }

    /** Yanıp bitti: kül izi bırakıp yok olur (fıçı patlamayı override eder). */
    burnOut(game) {
      this.dead = true; this.solid = false; this.remove = true; this.burning = 0;
      addScorch(this.x, this.y + 2, this.r * 1.35);
      igniteTilesInRadius(game, this.x, this.y, this.r + 12, this.burnSource === game.player ? 1 : 0, 0.7);
      if (onScreen(game, this.x, this.y, 80)) {
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * TAU, s = 15 + Math.random() * 40;
          part(game, this.x, this.y, 8, Math.cos(a) * s, Math.sin(a) * s, 30 + Math.random() * 40, 1.4, 5, 12, SMOKE_COLS[i % 3], 1, 0, false, 0);
          part(game, this.x, this.y, 6, Math.cos(a) * s * 2, Math.sin(a) * s * 2, 60 + Math.random() * 60, 0.9, 1.8, 0, EMBER_COLS[i & 3], 1.5, 120, true, 0);
        }
      }
    }

    /** Ortak çizim: gölge + (döndürülmüş) sprite + kömürleşme/parlama katmanları. */
    drawSprite(ctx, game, V, anchorY, jitter) {
      const z = this.z;
      const sh = U.clamp(1 - z / 70, 0.45, 1);
      shadow(ctx, this.x, this.y + this.r * 0.45, this.r * 1.1 * sh, this.r * 0.55 * sh, 0.3 * sh);
      if (this.lifted) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55 + 0.2 * Math.sin(st.time * 6);
        const R = this.r * 2.4;
        ctx.drawImage(st.spr.tk, this.x - R, this.y - z - R, R * 2, R * 2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      let x = this.x, y = this.y - z;
      if (jitter) { x += (Math.random() - 0.5) * jitter; y += (Math.random() - 0.5) * jitter; }
      const rotated = Math.abs(this.rot) > 0.001;
      if (rotated) { ctx.save(); ctx.translate(x, y); ctx.rotate(this.rot); x = 0; y = 0; }
      const dx = x - V.w / 2, dy = y - anchorY;
      ctx.drawImage(V.img, dx, dy);
      if (this.burnTotal > 0 && (this.burning > 0 || this.dead)) {
        const prog = U.clamp(1 - this.burning / this.burnTotal, 0, 1);
        ctx.globalAlpha = Math.min(1, prog * 1.15);
        ctx.drawImage(V.char, dx, dy);
        ctx.globalAlpha = 1;
      }
      if (this.hurtTimer > 0) {
        ctx.globalAlpha = 0.65;
        ctx.drawImage(V.white, dx, dy);
        ctx.globalAlpha = 1;
      }
      if (rotated) ctx.restore();
      if (this.lifted) {
        ctx.strokeStyle = 'rgba(150,235,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(this.x, this.y - z, this.r + 3, this.r * 0.88 + 3, 0, 0, TAU); ctx.stroke();
      }
    }
  }

  class Rock extends Prop {
    constructor(x, y, r) {
      const rr = U.clamp(r || 15, 8, 30);
      super(x, y, { r: rr, mass: 4, type: 'rock', kind: 'prop', team: 'neutral', name: 'Kaya', liftable: true, friction: 6 });
      this.spr = rockSprite(rr, (x * 7 + y * 13) | 0);
    }
    draw(ctx, game) { this.drawSprite(ctx, game, this.spr, this.spr.h / 2 - 1, 0); }
  }

  class Barrel extends Prop {
    constructor(x, y) {
      super(x, y, { r: 12, mass: 2, hp: 30, type: 'barrel', kind: 'prop', team: 'neutral', name: 'Yağ Fıçısı',
        liftable: true, explosive: true, flammable: true, friction: 5, burnDuration: 1.2 });
      this.exploded = false;
    }
    onDeath(game, info) { this.detonate(game, (info && info.source) || this.burnSource || null); }
    burnOut(game) { this.detonate(game, this.burnSource); }
    detonate(game, src) {
      if (this.exploded) return;
      this.exploded = true;
      this.dead = true; this.solid = false; this.remove = true; this.burning = 0;
      if (st.carry === this) { st.carry = null; this.lifted = false; }
      Elements.explode(game, this.x, this.y, 105, 60, src || null);
    }
    draw(ctx, game) {
      if (!SPRITES.barrel) SPRITES.barrel = barrelSprite();
      const V = SPRITES.barrel;
      this.drawSprite(ctx, game, V, V.h - 6 - this.r * 0.55, this.burning > 0 ? 1.6 : 0);
      if (this.burning > 0) {
        // fitil kıvılcımı
        const fl = 0.6 + 0.4 * Math.sin(st.time * 40);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fl;
        ctx.drawImage(st.spr.fireball, this.x + 1, this.y - this.z - 33, 12, 12);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  class Barricade extends Prop {
    constructor(x, y, angle) {
      super(x, y, { r: 20, mass: 10, hp: 60, type: 'barricade', kind: 'prop', team: 'neutral', name: 'Barikat',
        static: true, flammable: true, burnDuration: 6, angle: angle || 0 });
    }
    onDeath(game, info) {
      if (this.burning > 0) { this.burnOut(game); return; }
      this.remove = true;
      if (onScreen(game, this.x, this.y, 80)) {
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * TAU, s = 60 + Math.random() * 160;
          part(game, this.x + (Math.random() - 0.5) * 30, this.y, 8, Math.cos(a) * s, Math.sin(a) * s, 100 + Math.random() * 140,
            0.8 + Math.random() * 0.4, 2.6, 1.2, i % 3 === 0 ? '#d6c091' : i & 1 ? '#6e4a27' : '#8a6238', 2, 560, false, 1);
        }
      }
      sfx('hit', this.x, this.y);
    }
    draw(ctx, game) {
      if (!SPRITES.barricade) SPRITES.barricade = barricadeSprite();
      const V = SPRITES.barricade;
      // gölge: döndürülmüş uzun elips
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(this.x + 2, this.y + 6, 30, 8, this.angle, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);
      const dx = -V.w / 2, dy = -27;
      ctx.drawImage(V.img, dx, dy);
      if (this.burnTotal > 0 && this.burning > 0) {
        ctx.globalAlpha = U.clamp(1 - this.burning / this.burnTotal, 0, 1);
        ctx.drawImage(V.char, dx, dy);
      } else if (this.hp < this.maxHp * 0.5) {
        ctx.globalAlpha = 0.25;
        ctx.drawImage(V.char, dx, dy);
      }
      if (this.hurtTimer > 0) { ctx.globalAlpha = 0.6; ctx.drawImage(V.white, dx, dy); }
      ctx.restore();
    }
  }

  class Bush extends Prop {
    constructor(x, y) {
      super(x, y, { r: 13, mass: 1, type: 'bush', kind: 'prop', team: 'neutral', name: 'Kuru Çalı',
        solid: false, static: true, flammable: true, burnDuration: 3 });
      this.variant = (Math.abs((x * 3 + y * 5) | 0)) % 3;
      this.sortBias = -6;
      this.phase = Math.random() * TAU;
    }
    draw(ctx, game) {
      if (!SPRITES.bush.length) for (let i = 0; i < 3; i++) SPRITES.bush.push(bushSprite(101 + i * 37));
      const V = SPRITES.bush[this.variant];
      shadow(ctx, this.x, this.y + 5, this.r * 1.05, this.r * 0.45, 0.25);
      // rüzgârda hafif salınım (eğme dönüşümü)
      const sk = Math.sin(st.time * 1.7 + this.phase) * 0.06 + st.windX * 0.05;
      ctx.save();
      ctx.transform(1, 0, sk, 1, -sk * (this.y + 8), 0);
      const dx = this.x - V.w / 2, dy = this.y - V.h + 8;
      ctx.drawImage(V.img, dx, dy);
      if (this.burnTotal > 0 && this.burning > 0) {
        ctx.globalAlpha = U.clamp(1.2 * (1 - this.burning / this.burnTotal), 0, 1);
        ctx.drawImage(V.char, dx, dy);
      }
      ctx.restore();
    }
  }

  class Hay extends Prop {
    constructor(x, y) {
      super(x, y, { r: 14, mass: 3, type: 'hay', kind: 'prop', team: 'neutral', name: 'Saman Balyası',
        static: true, flammable: true, burnDuration: 7 });
    }
    draw(ctx, game) {
      if (!SPRITES.hay) SPRITES.hay = haySprite();
      const V = SPRITES.hay;
      shadow(ctx, this.x + 2, this.y + 9, this.r * 1.25, this.r * 0.5, 0.3);
      const dx = this.x - V.w / 2, dy = this.y - (V.h - 6 - this.r * 0.55);
      ctx.drawImage(V.img, dx, dy);
      if (this.burnTotal > 0 && this.burning > 0) {
        ctx.globalAlpha = U.clamp(1 - this.burning / this.burnTotal, 0, 1);
        ctx.drawImage(V.char, dx, dy);
        ctx.globalAlpha = 1;
      }
    }
  }

  /* =====================================================================
     Fırlatılan nesne çarpması
     ===================================================================== */
  function thrownHit(game, obj, other, rel) {
    const th = obj._thrower;
    if (other === th || (th && other === th.mount) || other.kind === 'pickup') return;
    if (obj.explosive && rel > 250) { obj.detonate(game, th); return; }
    if (other.dead || !(other.hp > 0)) return;
    if (other.id === obj._hitId && st.time - obj._hitT < 0.3) return;
    obj._hitId = other.id; obj._hitT = st.time;
    const dx = other.x - obj.x, dy = other.y - obj.y, d = Math.hypot(dx, dy) || 1;
    const nx = dx / d, ny = dy / d;
    const dmg = rel * 0.05 * Math.sqrt(obj.mass || 1) * md(th, 'impact', 1);
    const k = Math.min(700, rel * (obj.mass || 1) * 0.25) * (other.mass || 1);
    damage(game, other, dmg, 'impact', th, nx * k, ny * k);
    sfx('hit', other.x, other.y);
    if (onScreen(game, other.x, other.y, 60)) {
      for (let i = 0; i < 8; i++) {
        const a = Math.atan2(ny, nx) + Math.PI + (Math.random() - 0.5) * 2.4, s = 50 + Math.random() * 110;
        part(game, other.x - nx * other.r, other.y - ny * other.r, 6, Math.cos(a) * s, Math.sin(a) * s, 30, 0.5, 2.6, 7, 'rgba(170,150,120,0.45)', 3, 0, false, 0);
      }
    }
    if (th === game.player) { shake(game, 5); hitstop(game, 0.05); }
  }

  /* =====================================================================
     Yangın: karo hücreleri
     ===================================================================== */
  function igniteTile(game, tx, ty, srcFlag) {
    if (tx < 0 || ty < 0 || tx >= st.W || ty >= st.H) return false;
    const idx = ty * st.W + tx;
    if (st.fireT[idx] > 0) return false;
    if (st.count >= st.cells.length) return false;
    if (!tileFlammable(tx, ty)) return false;
    const F = CFG.FIRE;
    const d = F.burnTimeMin + Math.random() * (F.burnTimeMax - F.burnTimeMin);
    st.fireT[idx] = d; st.fireDur[idx] = d; st.fireSrc[idx] = srcFlag ? 1 : 0;
    st.firePos[idx] = st.count;
    st.cells[st.count++] = idx;
    return true;
  }

  function removeCellAt(i) {
    const idx = st.cells[i];
    const last = st.cells[--st.count];
    st.cells[i] = last; st.firePos[last] = i;
    st.firePos[idx] = -1; st.fireT[idx] = 0;
  }

  function igniteTilesInRadius(game, x, y, R, srcFlag, prob) {
    let any = false;
    const tx0 = Math.floor((x - R) / TS), tx1 = Math.floor((x + R) / TS);
    const ty0 = Math.floor((y - R) / TS), ty1 = Math.floor((y + R) / TS);
    const RR = (R + TS * 0.35) * (R + TS * 0.35);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const cx = tx * TS + TS / 2 - x, cy = ty * TS + TS / 2 - y;
        if (cx * cx + cy * cy > RR) continue;
        if (prob < 1 && Math.random() > prob) continue;
        if (igniteTile(game, tx, ty, srcFlag)) any = true;
      }
    }
    return any;
  }

  function cellIntensity(idx) {
    const t = st.fireT[idx], dur = st.fireDur[idx];
    const age = dur - t;
    const a = age < 0.5 ? age / 0.5 : 1;
    const b = t < 1.4 ? t / 1.4 : 1;
    return Math.max(0.15, a * b);
  }

  function spreadOnce(game) {
    const n = st.count, W = st.W, H = st.H;
    const wx = st.windX, wy = st.windY;
    for (let i = 0; i < n; i++) {
      const idx = st.cells[i];
      const t = st.fireT[idx];
      if (t <= 0.3 || st.fireDur[idx] - t < 0.35) continue;
      const tx = idx % W, ty = (idx / W) | 0;
      const src = st.fireSrc[idx];
      for (let k = 0; k < 8; k++) {
        const dx = NX8[k], dy = NY8[k];
        const diag = k >= 4;
        const dot = (dx * wx + dy * wy) * (diag ? 0.7071 : 1);
        let p = 0.085 * (diag ? 0.7 : 1) * (1 + 1.25 * dot);
        if (p < 0.012) p = 0.012;
        p *= 1 - 0.75 * st.wet;   // yağmur yayılımı bastırır (P4.12)
        if (Math.random() >= p) continue;
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (st.fireT[ny * W + nx] > 0) continue;
        igniteTile(game, nx, ny, src);
      }
    }
  }

  function addEmber(idx) {
    st.emberIdx[st.emberCur] = idx;
    st.emberT[st.emberCur] = 2.5;
    st.emberCur = (st.emberCur + 1) % MAX_EMBER;
  }

  function updateFire(game, dt) {
    const F = CFG.FIRE;
    // embers
    for (let i = 0; i < MAX_EMBER; i++) if (st.emberT[i] > 0) st.emberT[i] -= dt;
    st.wet = LV.Weather ? LV.Weather.wet(game) : 0;
    if (st.count === 0) return;
    const burnK = 1 + 1.4 * st.wet;   // yağmurda karo ateşi daha çabuk söner

    const c = game.camera, W = st.W;
    const vx0 = c ? Math.floor(c.x / TS) - 1 : 0, vy0 = c ? Math.floor(c.y / TS) - 1 : 0;
    const vx1 = c ? Math.ceil((c.x + c.w) / TS) + 1 : st.W, vy1 = c ? Math.ceil((c.y + c.h) / TS) + 2 : st.H;
    const scale = Math.min(1, 90 / Math.max(1, st.visCells));
    const smokeP = dt * 1.3 * scale, sparkP = dt * 0.75 * scale;
    for (let i = st.count - 1; i >= 0; i--) {
      const idx = st.cells[i];
      const t = st.fireT[idx] - dt * burnK;
      const tx = idx % W, ty = (idx / W) | 0;
      if (t <= 0) {
        removeCellAt(i);
        burnTile(tx, ty);
        addEmber(idx);
        continue;
      }
      st.fireT[idx] = t;
      if (tx < vx0 || tx > vx1 || ty < vy0 || ty > vy1 || !game.particles) continue;
      const I = cellIntensity(idx);
      const cx = tx * TS + 16, cy = ty * TS + 16;
      if (Math.random() < smokeP * I) {
        part(game, cx + (Math.random() - 0.5) * 20, cy + (Math.random() - 0.5) * 16, 14 + Math.random() * 10,
          st.windX * 22 + (Math.random() - 0.5) * 12, st.windY * 14 + (Math.random() - 0.5) * 6, 26 + Math.random() * 24,
          1.6 + Math.random() * 0.9, 5, 15, SMOKE_COLS[(Math.random() * 3) | 0], 0.4, 0, false, 0);
      }
      if (Math.random() < sparkP * I) {
        part(game, cx + (Math.random() - 0.5) * 18, cy + (Math.random() - 0.5) * 12, 8,
          st.windX * 30 + (Math.random() - 0.5) * 30, st.windY * 20 + (Math.random() - 0.5) * 20, 50 + Math.random() * 70,
          0.7 + Math.random() * 0.4, 1.6, 0.3, EMBER_COLS[(Math.random() * 4) | 0], 1, 30, true, 0);
      }
    }
    st.spreadAcc += dt;
    let guard = 0;
    while (st.spreadAcc >= F.spreadInterval && guard++ < 3) { st.spreadAcc -= F.spreadInterval; spreadOnce(game); }
    if (st.spreadAcc > F.spreadInterval) st.spreadAcc = 0;
  }

  function updateWind(dt) {
    st.windTimer -= dt;
    if (st.windTimer <= 0) {
      st.windTimer = 8 + Math.random() * 10;
      st.windTarget = st.windA + (Math.random() - 0.5) * 2.2;
      st.windSTarget = 0.35 + Math.random() * 0.65;
    }
    st.windA = U.lerpAngle(st.windA, st.windTarget, Math.min(1, dt * 0.25));
    st.windS = U.lerp(st.windS, st.windSTarget, Math.min(1, dt * 0.3));
    st.windX = Math.cos(st.windA) * st.windS;
    st.windY = Math.sin(st.windA) * st.windS;
  }

  /* =====================================================================
     Varlık tutuşması / yanma
     ===================================================================== */
  function setBurning(game, e, t, src) {
    if (!e || e.remove) return;
    const was = e.burning > 0;
    e.burning = Math.max(e.burning || 0, t);
    e.burnSource = src || null;
    if (!was && typeof e.onIgnite === 'function') {
      try { e.onIgnite(game); } catch (err) { console.error('[Elements onIgnite]', err); }
    }
  }

  function igniteEntity(game, e, source, emitEvent) {
    if (!e || e.dead || e.remove) return false;
    if (e.isElemProp) {
      if (!e.flammable || e.burning > 0) return false;
      e.burning = e.burnDuration || 3;
      e.burnTotal = e.burning;
      e.burnSource = source || null;
      e._spreadAcc = 0;
      sfx('ignite', e.x, e.y);
      if (emitEvent !== false) emit(game, 'ignite', { x: e.x, y: e.y, source: source || null, target: e });
      return true;
    }
    if (isLiving(e)) { setBurning(game, e, CFG.FIREBALL.burnTime, source); return true; }
    if (e.flammable) {
      setBurning(game, e, 3, source);
      if (emitEvent !== false) emit(game, 'ignite', { x: e.x, y: e.y, source: source || null, target: e });
      return true;
    }
    return false;
  }

  function fireContact(game, e) {
    if (e.mount) return;                   // binekteki sürücü: bineği yanar
    if (e.dead && !e.isElemProp) return;
    const W = st.W;
    const tx = (e.x / TS) | 0, ty = (e.y / TS) | 0;
    if (tx < 0 || ty < 0 || tx >= W || ty >= st.H) return;
    if (e.isElemProp) {
      if (!e.flammable || e.burning > 0 || e.dead) return;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = tx + dx, y = ty + dy;
          if (x < 0 || y < 0 || x >= W || y >= st.H) continue;
          const idx = y * W + x;
          if (st.fireT[idx] <= 0) continue;
          if ((dx === 0 && dy === 0) || Math.random() < 0.3) {
            igniteEntity(game, e, st.fireSrc[idx] ? game.player : null, true);
            return;
          }
        }
      }
      return;
    }
    const idx = ty * W + tx;
    if (st.fireT[idx] <= 0 || (e.z || 0) > 12) return;
    const src = st.fireSrc[idx] ? game.player : null;
    if (e.hp > 0 && isLiving(e)) {
      damage(game, e, CFG.FIRE.dps * 0.3, 'fire', src, 0, 0);
      setBurning(game, e, 2, src);
      e._fireContact = st.time;
    }
  }

  function spreadFromProp(game, e) {
    const src = e.burnSource || null;
    const buf = query(game, e.x, e.y, 40);
    try {
      for (let i = 0; i < buf.length; i++) {
        const o = buf[i];
        if (o === e || o.remove || o.dead || o.lifted) continue;
        if (o.isElemProp) {
          if (o.flammable && !(o.burning > 0) && Math.random() < 0.55) igniteEntity(game, o, src, true);
        } else if (isLiving(o) && o.hp > 0 && !o.mount) {
          const d = Math.hypot(o.x - e.x, o.y - e.y);
          if (d < e.r + o.r + 6) setBurning(game, o, 2, src);
        }
      }
    } finally { release(); }
    igniteTilesInRadius(game, e.x, e.y, 40, src === game.player ? 1 : 0, 0.5);
  }

  function burnFx(game, e, I) {
    if (!game.particles || !onScreen(game, e.x, e.y, 60)) return;
    const y = e.y - (e.z || 0);
    if (Math.random() < 0.35 * I) {
      part(game, e.x + (Math.random() - 0.5) * e.r, y - 4, 16 + Math.random() * 8, st.windX * 20, st.windY * 12, 30 + Math.random() * 20,
        1.5, 4, 12, SMOKE_COLS[(Math.random() * 3) | 0], 0.5, 0, false, 0);
    }
    if (Math.random() < 0.3 * I) {
      part(game, e.x + (Math.random() - 0.5) * e.r * 1.2, y, 10, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 20, 60 + Math.random() * 60,
        0.7, 1.6, 0.3, EMBER_COLS[(Math.random() * 4) | 0], 1, 30, true, 0);
    }
  }

  function burnTick(game, e, dt) {
    if (e.isElemProp) {
      e.burning -= dt;
      e._spreadAcc += dt;
      burnFx(game, e, 1);
      if (e._spreadAcc >= 0.5) { e._spreadAcc = 0; spreadFromProp(game, e); }
      if (e.burning <= 0 && !e.remove) { e.burning = 0; e.burnOut(game); }
      return;
    }
    const tx = (e.x / TS) | 0, ty = (e.y / TS) | 0;
    if (tileWater(tx, ty)) {
      e.burning = 0; e.burnSource = null;
      if (game.particles && onScreen(game, e.x, e.y, 60)) {
        for (let i = 0; i < 6; i++) part(game, e.x + (Math.random() - 0.5) * 14, e.y, 10, (Math.random() - 0.5) * 30, 0, 40 + Math.random() * 30, 0.9, 4, 10, 'rgba(225,230,235,0.45)', 1, 0, false, 0);
      }
      return;
    }
    e.burning -= dt * (e.dead ? 2 : 1) * (1 + 1.5 * (st.wet || 0));   // yağmurda canlıların yanması kısalır; tutuşma (ve Kül Zırhı kırılması) değişmez
    if (!e.dead && e.hp > 0) {
      e._burnAcc = (e._burnAcc || 0) + dt;
      if (e._burnAcc >= 0.5) {
        e._burnAcc -= 0.5;
        if (st.time - (e._fireContact || -9) > 0.35) damage(game, e, CFG.FIRE.dps * 0.5, 'fire', e.burnSource || null, 0, 0);
        if (Math.random() < 0.45) igniteTile(game, tx, ty, e.burnSource === game.player ? 1 : 0);
      }
    }
    burnFx(game, e, Math.min(1, e.burning));
    if (e.burning <= 0) { e.burning = 0; e.burnSource = null; }
  }

  function updateEntities(game, dt) {
    st.contactAcc += dt;
    const contact = st.contactAcc >= 0.3;
    if (contact) st.contactAcc -= 0.3;
    const hasFire = st.count > 0;
    const list = game.entities, out = st.burningEnts;
    out.length = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.remove) continue;
      if (contact && hasFire && !e.lifted && e.kind !== 'pickup') fireContact(game, e);
      if (e.burning > 0) {
        burnTick(game, e, dt);
        if (!e.remove && e.burning > 0) out.push(e);
      }
    }
  }

  /* =====================================================================
     Efekt halkaları, yanık izleri, zincir patlamalar
     ===================================================================== */
  function addRing(x, y, R, max, big) {
    let r = null;
    for (let i = 0; i < MAX_RINGS; i++) if (!st.rings[i].alive) { r = st.rings[i]; break; }
    if (!r) r = st.rings[0];
    r.alive = true; r.x = x; r.y = y; r.R = R; r.t = 0; r.max = max; r.big = big;
  }

  function addScorch(x, y, r) {
    const s = { x, y, r, v: (Math.random() * 3) | 0, a: 0.75 + Math.random() * 0.2 };
    if (st.scorch.length < MAX_SCORCH) st.scorch.push(s);
    else { st.scorch[st.scorchCur] = s; st.scorchCur = (st.scorchCur + 1) % MAX_SCORCH; }
  }

  function schedule(e, t, src) {
    if (e._pending || e.exploded) return;
    e._pending = true;
    st.pending.push({ e, t, src });
  }

  function updatePending(game, dt) {
    for (let i = st.pending.length - 1; i >= 0; i--) {
      const p = st.pending[i];
      p.t -= dt;
      if (p.t > 0) continue;
      st.pending.splice(i, 1);
      if (p.e && !p.e.exploded && typeof p.e.detonate === 'function') p.e.detonate(game, p.src);
      else if (p.e) p.e._pending = false;
    }
  }

  function updateFx(dt) {
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = st.rings[i];
      if (!r.alive) continue;
      r.t += dt;
      if (r.t >= r.max) r.alive = false;
    }
  }

  /* =====================================================================
     Ateş topu
     ===================================================================== */
  function fireballHitTest(game, p) {
    const buf = query(game, p.x, p.y, CFG.FIREBALL.radius);
    let hit = null;
    try {
      const src = p.src;
      for (let i = 0; i < buf.length; i++) {
        const e = buf[i];
        if (e === src || (src && e === src.mount) || e.remove || e.dead || e.lifted) continue;
        if (e.kind === 'pickup' || (e.z || 0) > 40) continue;
        if (!(e.solid || e.flammable || e.hp > 0)) continue;
        if (src && e.rider === src) continue;
        hit = e; break;
      }
    } finally { release(); }
    return hit;
  }

  function fireballBurst(game, p, hit) {
    p.alive = false;
    const FB = CFG.FIREBALL, src = p.src, power = p.power || 1;
    const x = p.x, y = p.y;
    const R = 40 * (power > 1 ? 1.15 : 1);
    const srcFlag = src && src === game.player ? 1 : 0;
    let ignited = false;
    const dirx = Math.cos(p.ang), diry = Math.sin(p.ang);

    if (hit) {
      if (hit.explosive && typeof hit.detonate === 'function') {
        hit.detonate(game, src);
      } else {
        if (hit.hp > 0) damage(game, hit, FB.damage * power, 'fire', src, dirx * 160, diry * 160);
        if (isLiving(hit)) setBurning(game, hit, FB.burnTime * (p.burnMul || 1), src);
        else if (hit.flammable && igniteEntity(game, hit, src, true)) ignited = true;
      }
    }
    // sıçrama alanı
    const buf = query(game, x, y, R);
    try {
      for (let i = 0; i < buf.length; i++) {
        const e = buf[i];
        if (e === hit || e === src || (src && e === src.mount) || e.remove || e.dead || e.lifted || e.kind === 'pickup') continue;
        const d = Math.hypot(e.x - x, e.y - y);
        if (d > R + e.r * 0.5) continue;
        if (e.explosive && typeof e.detonate === 'function') { schedule(e, 0.06, src); continue; }
        if (e.isElemProp) { if (e.flammable && igniteEntity(game, e, src, true)) ignited = true; continue; }
        if (isLiving(e) && e.hp > 0 && !e.mount) {
          const f = U.clamp(1 - d / (R + e.r), 0.2, 1);
          damage(game, e, FB.damage * power * 0.5 * f, 'fire', src, 0, 0);
          setBurning(game, e, FB.burnTime * 0.6 * (p.burnMul || 1), src);
        }
      }
    } finally { release(); }
    // karolar
    if (igniteTilesInRadius(game, x, y, R, srcFlag, 1)) ignited = true;

    // görsel
    addRing(x, y, R * 1.3, 0.28, false);
    if (game.particles && onScreen(game, x, y, 80)) {
      const water = tileWater((x / TS) | 0, (y / TS) | 0);
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * TAU, s = 60 + Math.random() * 170;
        part(game, x, y, 10, Math.cos(a) * s, Math.sin(a) * s, 40 + Math.random() * 120, 0.4 + Math.random() * 0.4, 2.4, 0, EMBER_COLS[i & 3], 2.5, 220, true, 0);
      }
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * TAU, s = 20 + Math.random() * 40;
        part(game, x, y, 12, Math.cos(a) * s, Math.sin(a) * s, 25 + Math.random() * 20, 1.2 + Math.random() * 0.6, 6, 14,
          water ? 'rgba(230,235,240,0.5)' : SMOKE_COLS[i % 3], 1, 0, false, 0);
      }
    }
    if (src === game.player || onScreen(game, x, y, 0)) shake(game, 2.5);
    sfx('ignite', x, y);
    if (ignited) emit(game, 'ignite', { x, y, source: src || null });
  }

  function updateProjectiles(game, dt) {
    for (let i = 0; i < MAX_PROJ; i++) {
      const p = st.proj[i];
      if (!p.alive) continue;
      p.life -= dt;
      const sp = Math.hypot(p.vx, p.vy);
      const steps = Math.max(1, Math.ceil((sp * dt) / 6));
      const sdt = dt / steps;
      for (let s = 0; s < steps && p.alive; s++) {
        const nx = p.x + p.vx * sdt, ny = p.y + p.vy * sdt;
        if (tileBlocks(Math.floor(nx / TS), Math.floor(ny / TS))) { fireballBurst(game, p, null); break; }
        p.x = nx; p.y = ny;
        p.dist += sp * sdt;
        const hit = fireballHitTest(game, p);
        if (hit) { fireballBurst(game, p, hit); break; }
        if (p.dist >= p.maxDist || p.life <= 0) { fireballBurst(game, p, null); break; }
      }
      if (!p.alive || !game.particles || !onScreen(game, p.x, p.y, 60)) continue;
      // parlayan kıvılcım izi
      for (let k = 0; k < 2; k++) {
        part(game, p.x + (Math.random() - 0.5) * 6, p.y + (Math.random() - 0.5) * 6, 10 + (Math.random() - 0.5) * 4,
          -p.vx * 0.08 + (Math.random() - 0.5) * 40, -p.vy * 0.08 + (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 30,
          0.25 + Math.random() * 0.25, 3 * (p.power || 1), 0, EMBER_COLS[(Math.random() * 4) | 0], 3, 0, true, 0);
      }
      if (Math.random() < 0.35) {
        part(game, p.x, p.y, 12, 0, 0, 20, 0.6, 3, 7, 'rgba(60,50,45,0.35)', 1, 0, false, 0);
      }
    }
  }

  /* =====================================================================
     Telekinezi
     ===================================================================== */
  function msg(game, p, text, color) {
    if (st.msgCd > 0 || !game.particles) return;
    st.msgCd = 0.9;
    LV.Particles.text(game, p.x, p.y - (p.r || 11) - 14, text, color, 13);
  }

  function tryGrab(game, p, feedback) {
    const TK = CFG.TK, m = LV.Input.mouse;
    const range = TK.grabRange * md(p, 'grabRange', 1), cost = TK.grabCost * md(p, 'tkMana', 1);
    const buf = query(game, p.x, p.y, range);
    let best = null, bestScore = Infinity;
    try {
      for (let i = 0; i < buf.length; i++) {
        const e = buf[i];
        if (!e.liftable || e.dead || e.remove || e.lifted || e === p) continue;
        const dp = Math.hypot(e.x - p.x, e.y - p.y);
        if (dp > range + e.r) continue;
        const dm = Math.hypot(e.x - m.wx, e.y - m.wy);
        if (dm > 110 + e.r) continue;
        const score = dm + dp * 0.15;
        if (score < bestScore) { bestScore = score; best = e; }
      }
    } finally { release(); }
    if (!best) { if (feedback) msg(game, p, 'Kaldırılacak bir şey yok', '#9fc9ff'); return false; }
    if (!hasMana(p, cost)) { if (feedback) msg(game, p, 'Mana yetersiz', '#7fb2ff'); return false; }
    useMana(p, cost);
    st.carry = best;
    best.lifted = true; best.solid = false; best.thrown = 0; best.zv = 0;
    best._thrower = p;
    best.collideMode = 'fly';
    sfx('telekinesis', best.x, best.y);
    if (game.particles) {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * TAU, s = 40 + Math.random() * 80;
        part(game, best.x, best.y, 4, Math.cos(a) * s, Math.sin(a) * s * 0.6, 40 + Math.random() * 40, 0.6, 2.2, 0, i & 1 ? '#8fe6ff' : '#c49bff', 3, 0, true, 0);
      }
    }
    return true;
  }

  function dropCarry(game) {
    const e = st.carry;
    st.carry = null;
    if (!e) return;
    e.lifted = false;
    if (!e.dead && !e.remove) e.solid = true;
    e.zv = 0; e.thrown = 0;
    e.vx *= 0.5; e.vy *= 0.5;
  }

  function throwCarry(game) {
    const e = st.carry, p = game.player;
    st.carry = null;
    if (!e) return;
    const m = LV.Input.mouse;
    let a = Math.atan2(m.wy - p.y, m.wx - p.x);
    if (!isFinite(a)) a = p.facing || 0;
    const sp = CFG.TK.throwSpeed * md(p, 'throwSpeed', 1) / Math.sqrt(Math.max(0.5, e.mass || 1) / 2);
    let vx = Math.cos(a) * sp + e.vx * 0.4, vy = Math.sin(a) * sp + e.vy * 0.4;
    const v = Math.hypot(vx, vy);
    if (v < sp * 0.75) { const k = (sp * 0.75) / (v || 1); vx *= k; vy *= k; }
    e.vx = vx; e.vy = vy;
    e.thrown = 1.2;
    e.lifted = false;
    e.solid = true;
    e.zv = 120;
    e._thrower = p;
    e.spinV = e.type === 'rock' ? (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 6) : 0;
    e.collideMode = 'fly';
    sfx('throw', e.x, e.y);
    shake(game, 2);
    if (game.particles) {
      for (let i = 0; i < 10; i++) {
        const b = a + Math.PI + (Math.random() - 0.5) * 1.2, s = 60 + Math.random() * 120;
        part(game, e.x, e.y, e.z, Math.cos(b) * s, Math.sin(b) * s, 0, 0.4, 2, 0, i & 1 ? '#8fe6ff' : '#c49bff', 3, 0, true, 0);
      }
    }
  }

  function updateCarry(game, dt) {
    const e = st.carry;
    if (!e) return;
    const p = game.player, TK = CFG.TK;
    if (e.remove || e.dead || !p || p.dead || p.mount) { dropCarry(game); return; }
    if (typeof p.mana === 'number') {
      p.mana -= TK.manaPerSec * md(p, 'tkMana', 1) * dt;
      if (p.mana <= 0) { p.mana = 0; dropCarry(game); st.msgCd = 0; msg(game, p, 'Mana tükendi', '#7fb2ff'); return; }
    }
    const m = LV.Input.mouse;
    const a = Math.atan2(m.wy - p.y, m.wx - p.x);
    const dm = Math.hypot(m.wx - p.x, m.wy - p.y);
    const minD = (p.r || 11) + e.r + 8;
    const hd = U.clamp(dm, minD, TK.holdDist * md(p, 'holdDist', 1));
    const tx = p.x + Math.cos(a) * hd, ty = p.y + Math.sin(a) * hd;
    const k = 70, c = 13;
    e.vx += ((tx - e.x) * k - e.vx * c) * dt;
    e.vy += ((ty - e.y) * k - e.vy * c) * dt;
    const v = Math.hypot(e.vx, e.vy);
    if (v > 900) { e.vx *= 900 / v; e.vy *= 900 / v; }
    LV.Physics.move(game, e, dt, 0.2);
    e.z = U.damp(e.z, 22 + Math.sin(st.time * 3.2 + e.id) * 3, 5, dt);
    if (e.type === 'rock') e.rot += dt * 0.6;
    if (Math.hypot(e.x - p.x, e.y - p.y) > TK.grabRange * md(p, 'grabRange', 1) * 1.5) { dropCarry(game); return; }
    st.humT -= dt;
    if (st.humT <= 0) { st.humT = 1.1; sfx('telekinesis', e.x, e.y); }
    if (game.particles && Math.random() < dt * 14) {
      const b = Math.random() * TAU, rr = e.r + 6;
      part(game, e.x + Math.cos(b) * rr, e.y + Math.sin(b) * rr * 0.6, e.z, -Math.sin(b) * 40, Math.cos(b) * 24, 10, 0.5, 1.8, 0, Math.random() < 0.5 ? '#8fe6ff' : '#c49bff', 2, 0, true, 0);
    }
  }

  function handleInput(game, dt) {
    st.fireCd -= dt;
    st.msgCd -= dt;
    const I = LV.Input, p = game.player;
    const can = game.state === 'play' && p && !p.dead && !p.mount;
    if (!can) { if (st.carry) dropCarry(game); return; }
    if (I.firePressed() && !p.blocking) {   // blok sırasında büyü yok (P2.1)
      const a = Math.atan2(I.mouse.wy - p.y, I.mouse.wx - p.x);
      Elements.castFireball(game, p, isFinite(a) ? a : (p.facing || 0));
    }
    if (st.carry) {
      if (!I.tkDown() || I.tkReleased() || I.mouse.pressed) throwCarry(game);
    } else if (I.tkDown() && !p.blocking) {
      st.grabTimer -= dt;
      const pressed = I.tkPressed();
      if (pressed || st.grabTimer <= 0) { st.grabTimer = 0.2; tryGrab(game, p, pressed); }
    }
  }

  /* =====================================================================
     Çizim yardımcıları
     ===================================================================== */
  function drawTongues(ctx, x, baseY, n, I, seed, spread, spreadY, sizeK) {
    const spr = st.spr;
    const lean = st.windX > 0.35 ? 2 : st.windX < -0.35 ? 0 : 1;
    const frames = spr.flames[lean];
    for (let k = 0; k < n; k++) {
      const hk = hash(seed * 3 + k * 977);
      const ox = (hk - 0.5) * spread;
      const oy = (hash(seed * 7 + k * 131) - 0.5) * spreadY;
      const fr = ((st.time * 12 + hk * 8) | 0) & 7;
      const s = I * (0.7 + hk * 0.55) * sizeK;
      const w = FW * s, h = FH * s * (0.9 + 0.2 * Math.sin(st.time * 9 + hk * 20));
      ctx.drawImage(frames[fr], x + ox - w / 2, baseY + oy - h, w, h);
    }
  }

  function camBounds(game) {
    const c = game.camera;
    return c;
  }

  function pushLight(out, x, y, radius, rgb, intensity) {
    let L = st.lightPool[st.lightN];
    if (!L) { L = { x: 0, y: 0, radius: 0, color: rgb, intensity: 0 }; st.lightPool[st.lightN] = L; }
    st.lightN++;
    L.x = x; L.y = y; L.radius = radius; L.color = rgb; L.intensity = U.clamp(intensity, 0, 1);
    out.push(L);
  }

  /* =====================================================================
     Elements API
     ===================================================================== */
  const Elements = {
    Rock, Barrel, Barricade, Bush, Hay, Prop,

    init(game) {
      st.world = null;
      ensure(game);
      st.time = 0;
      for (let i = 0; i < MAX_PROJ; i++) { st.proj[i].alive = false; st.proj[i].src = null; }
      for (let i = 0; i < MAX_RINGS; i++) st.rings[i].alive = false;
      st.burningEnts.length = 0;
      if (game && game.events) {
        // yeniden doğuşta oyuncunun üstündeki ateşi söndür, taşınan nesneyi bırak
        game.events.on('respawn', () => {
          const p = game.player;
          if (p) { p.burning = 0; p.burnSource = null; }
          if (st.carry) dropCarry(game);
        });
      }
    },

    populate(game, spawns) {
      if (!ensure(game)) return;
      const s = spawns || {};
      const arr = (a) => (Array.isArray(a) ? a : []);
      for (const r of arr(s.rocks)) if (r) game.add(new Rock(r.x, r.y, r.r));
      for (const b of arr(s.barrels)) if (b) game.add(new Barrel(b.x, b.y));
      for (const b of arr(s.barricades)) if (b) game.add(new Barricade(b.x, b.y, b.angle || 0));
      for (const b of arr(s.bushes)) if (b) game.add(new Bush(b.x, b.y));
      for (const h of arr(s.hay)) if (h) game.add(new Hay(h.x, h.y));
    },

    update(game, dt) {
      if (!ensure(game)) return;
      st.time += dt;
      updateWind(dt);
      handleInput(game, dt);
      updateCarry(game, dt);
      updateProjectiles(game, dt);
      updateFire(game, dt);
      updateEntities(game, dt);
      updatePending(game, dt);
      updateFx(dt);
    },

    /** Zemin katmanı: yanık izleri, kömürleşen karolar, kor parıltısı. */
    drawGround(ctx, game) {
      if (!ensure(game)) return;
      const c = camBounds(game), spr = st.spr;
      const x0 = c.x - 80, y0 = c.y - 80, x1 = c.x + c.w + 80, y1 = c.y + c.h + 80;
      ctx.save();
      // yanık izleri
      for (let i = 0; i < st.scorch.length; i++) {
        const s = st.scorch[i];
        if (s.x + s.r < x0 || s.x - s.r > x1 || s.y + s.r < y0 || s.y - s.r > y1) continue;
        ctx.globalAlpha = s.a;
        ctx.drawImage(spr.scorch[s.v], s.x - s.r, s.y - s.r * 0.8, s.r * 2, s.r * 1.6);
      }
      // yanan karolar: kömürleşme
      const W = st.W;
      const tx0 = Math.floor(c.x / TS) - 1, ty0 = Math.floor(c.y / TS) - 1;
      const tx1 = Math.ceil((c.x + c.w) / TS) + 1, ty1 = Math.ceil((c.y + c.h) / TS) + 2;
      let vis = 0;
      if (st.count > 0) {
        ctx.fillStyle = '#1c1008';
        for (let i = 0; i < st.count; i++) {
          const idx = st.cells[i];
          const tx = idx % W, ty = (idx / W) | 0;
          if (tx < tx0 || tx > tx1 || ty < ty0 || ty > ty1) continue;
          vis++;
          const k = 1 - st.fireT[idx] / st.fireDur[idx];
          ctx.globalAlpha = 0.15 + 0.5 * k;
          ctx.fillRect(tx * TS, ty * TS, TS, TS);
        }
        // zemin parıltısı (additive)
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < st.count; i++) {
          const idx = st.cells[i];
          const tx = idx % W, ty = (idx / W) | 0;
          if (tx < tx0 || tx > tx1 || ty < ty0 || ty > ty1) continue;
          const I = cellIntensity(idx);
          ctx.globalAlpha = 0.5 * I * (0.85 + 0.15 * Math.sin(st.time * 11 + idx));
          ctx.drawImage(spr.glow, tx * TS - 14, ty * TS - 14, 60, 60);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      st.visCells = vis;
      // korlar (yanıp bitmiş karolar)
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ff6a1a';
      for (let i = 0; i < MAX_EMBER; i++) {
        const t = st.emberT[i];
        if (t <= 0) continue;
        const idx = st.emberIdx[i];
        const tx = idx % W, ty = (idx / W) | 0;
        if (tx < tx0 || tx > tx1 || ty < ty0 || ty > ty1) continue;
        const base = (t / 2.5);
        for (let k = 0; k < 4; k++) {
          const h = hash(idx * 5 + k);
          const al = base * (0.45 + 0.55 * Math.sin(st.time * 7 + h * 30));
          if (al <= 0.02) continue;   // negatif alfa canvas'ta yok sayılır, atla
          ctx.globalAlpha = al;
          ctx.fillRect(tx * TS + 4 + h * 24, ty * TS + 4 + hash(idx * 9 + k) * 24, 2, 2);
        }
      }
      ctx.restore();
    },

    /** Varlıkların üstü: alevler, ateş topları, telekinezi ışını, patlama halkaları. */
    draw(ctx, game) {
      if (!ensure(game)) return;
      const c = camBounds(game), spr = st.spr;
      const W = st.W;
      ctx.save();
      // karo alevleri
      if (st.count > 0) {
        const tx0 = Math.floor(c.x / TS) - 1, ty0 = Math.floor(c.y / TS) - 1;
        const tx1 = Math.ceil((c.x + c.w) / TS) + 1, ty1 = Math.ceil((c.y + c.h) / TS) + 2;
        for (let i = 0; i < st.count; i++) {
          const idx = st.cells[i];
          const tx = idx % W, ty = (idx / W) | 0;
          if (tx < tx0 || tx > tx1 || ty < ty0 || ty > ty1) continue;
          const I = cellIntensity(idx);
          drawTongues(ctx, tx * TS + 16, ty * TS + 22, I > 0.55 ? 3 : 2, I, idx, 22, 16, 1);
        }
      }
      // yanan varlıklar
      const B = st.burningEnts;
      for (let i = 0; i < B.length; i++) {
        const e = B[i];
        if (e.remove || !(e.burning > 0)) continue;
        if (e.x < c.x - 60 || e.x > c.x + c.w + 60 || e.y < c.y - 60 || e.y > c.y + c.h + 80) continue;
        let I;
        if (e.isElemProp) {
          const age = e.burnTotal - e.burning;
          I = Math.min(1, 0.35 + age / 0.5);
          if (e.type !== 'barrel' && e.burning < 0.9) I *= Math.max(0.2, e.burning / 0.9);
        } else I = 0.55 + 0.45 * Math.min(1, e.burning);
        const n = e.type === 'barrel' ? 2 : e.r > 13 ? 4 : 3;
        const sizeK = e.isElemProp ? 0.7 + e.r / 30 : 0.8;
        drawTongues(ctx, e.x, e.y - (e.z || 0) + e.r * 0.35, n, I, e.id * 13, e.r * 1.4, e.r * 0.5, sizeK);
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < B.length; i++) {
        const e = B[i];
        if (e.remove || !(e.burning > 0)) continue;
        if (e.x < c.x - 60 || e.x > c.x + c.w + 60 || e.y < c.y - 60 || e.y > c.y + c.h + 80) continue;
        ctx.globalAlpha = 0.4 * (0.85 + 0.15 * Math.sin(st.time * 13 + e.id));
        ctx.drawImage(spr.glow, e.x - 30, e.y - (e.z || 0) - 36, 60, 60);
      }
      // ateş topları
      for (let i = 0; i < MAX_PROJ; i++) {
        const p = st.proj[i];
        if (!p.alive || p.x < c.x - 40 || p.x > c.x + c.w + 40 || p.y < c.y - 40 || p.y > c.y + c.h + 40) continue;
        const pw = p.power || 1;
        const s = 26 * (0.8 + 0.25 * pw) * (1 + 0.12 * Math.sin(st.time * 30 + i));
        const y = p.y - 10;
        const ux = Math.cos(p.ang), uy = Math.sin(p.ang);
        for (let k = 3; k >= 1; k--) {
          const ts = s * (1 - k * 0.18);
          ctx.globalAlpha = 0.5 - k * 0.12;
          ctx.drawImage(spr.fireball, p.x - ux * k * 7 - ts / 2, y - uy * k * 7 - ts / 2, ts, ts);
        }
        ctx.globalAlpha = 1;
        ctx.drawImage(spr.fireball, p.x - s / 2, y - s / 2, s, s);
        ctx.globalAlpha = 0.35;
        ctx.drawImage(spr.glow, p.x - s * 1.3, y - s * 1.3, s * 2.6, s * 2.6);
      }
      // patlama halkaları + parlama
      for (let i = 0; i < MAX_RINGS; i++) {
        const r = st.rings[i];
        if (!r.alive || r.x < c.x - r.R * 2 || r.x > c.x + c.w + r.R * 2 || r.y < c.y - r.R * 2 || r.y > c.y + c.h + r.R * 2) continue;
        const k = r.t / r.max;
        const inv = 1 - k;
        ctx.globalAlpha = inv * inv * (r.big ? 1 : 0.7);
        const fs = r.R * (r.big ? 2.6 : 1.8) * (0.6 + 0.4 * k);
        ctx.drawImage(spr.flash, r.x - fs / 2, r.y - fs / 2 - (r.big ? 8 : 4), fs, fs);
        if (r.big) {
          const ease = 1 - inv * inv * inv;
          ctx.globalAlpha = 0.8 * inv;
          ctx.strokeStyle = '#ffd296';
          ctx.lineWidth = Math.max(1, 11 * inv);
          ctx.beginPath(); ctx.ellipse(r.x, r.y, r.R * (0.25 + 0.85 * ease), r.R * (0.25 + 0.85 * ease) * 0.75, 0, 0, TAU); ctx.stroke();
        }
      }
      // telekinezi ışını
      const e = st.carry, p = game.player;
      if (e && p && !e.remove) {
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        const x0 = p.x + Math.cos(a) * 9, y0 = p.y - (p.z || 0) - 12;
        const x1 = e.x, y1 = e.y - e.z;
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        ctx.lineCap = 'round';
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = sIdx === 0 ? '#5ad8ff' : '#b06eff';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          for (let i = 0; i <= 18; i++) {
            const u = i / 18, env = Math.sin(u * Math.PI);
            const off = Math.sin(u * 11 + st.time * 14 + sIdx * Math.PI) * 6 * env;
            const px = x0 + dx * u + nx * off, py = y0 + dy * u + ny * off;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#e8fbff';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) {
          const u = i / 12, off = Math.sin(u * 17 - st.time * 20) * 1.6 * Math.sin(u * Math.PI);
          const px = x0 + dx * u + nx * off, py = y0 + dy * u + ny * off;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.globalAlpha = 0.6;
        ctx.drawImage(spr.tk, x0 - 12, y0 - 12, 24, 24);
        // nesne etrafında dönen parçacıklar
        ctx.globalAlpha = 0.95;
        for (let k = 0; k < 7; k++) {
          const b = st.time * 3.2 + (k / 7) * TAU;
          const rr = e.r + 7 + Math.sin(st.time * 5 + k) * 2;
          ctx.fillStyle = k & 1 ? '#9ff0ff' : '#cfa6ff';
          ctx.fillRect(x1 + Math.cos(b) * rr - 1.2, y1 + Math.sin(b) * rr * 0.62 - 1.2, 2.4, 2.4);
        }
      }
      ctx.restore();
    },

    /** Lighting için ışık kaynakları: yangın kümeleri, yanan varlıklar, ateş topları, patlamalar, TK. */
    collectLights(game, out) {
      if (!out || !ensure(game)) return;
      st.lightN = 0;
      const c = game.camera;
      if (!c) return;
      const m = 160;
      const x0 = c.x - m, y0 = c.y - m, x1 = c.x + c.w + m, y1 = c.y + c.h + m;
      // yangın: 4x4 karoluk kovalarda küme ışıkları
      if (st.count > 0) {
        const BS = TS * 4;
        const bx0 = Math.floor(x0 / BS), by0 = Math.floor(y0 / BS);
        const bw = Math.floor(x1 / BS) - bx0 + 1, bh = Math.floor(y1 / BS) - by0 + 1;
        const nb = bw * bh;
        if (nb * 3 <= st.buckets.length) {
          const Bk = st.buckets;
          Bk.fill(0, 0, nb * 3);
          const W = st.W;
          for (let i = 0; i < st.count; i++) {
            const idx = st.cells[i];
            const px = (idx % W) * TS + 16, py = ((idx / W) | 0) * TS + 16;
            if (px < x0 || px > x1 || py < y0 || py > y1) continue;
            const b = (Math.floor(px / BS) - bx0) + (Math.floor(py / BS) - by0) * bw;
            if (b < 0 || b >= nb) continue;
            const I = cellIntensity(idx);
            Bk[b * 3] += px * I; Bk[b * 3 + 1] += py * I; Bk[b * 3 + 2] += I;
          }
          let lights = 0;
          for (let b = 0; b < nb && lights < 40; b++) {
            const w = Bk[b * 3 + 2];
            if (w <= 0.05) continue;
            lights++;
            const fl = 0.85 + 0.15 * Math.sin(st.time * 12 + b * 1.7);
            pushLight(out, Bk[b * 3] / w, Bk[b * 3 + 1] / w, 100 + Math.min(16, w) * 9, FIRE_RGB, Math.min(1, 0.45 + w * 0.07) * fl);
          }
        }
      }
      const B = st.burningEnts;
      for (let i = 0; i < B.length; i++) {
        const e = B[i];
        if (e.remove || !(e.burning > 0) || e.x < x0 || e.x > x1 || e.y < y0 || e.y > y1) continue;
        pushLight(out, e.x, e.y - (e.z || 0), 110 + e.r * 2, FIRE_RGB, 0.75 + 0.2 * Math.sin(st.time * 14 + e.id));
      }
      for (let i = 0; i < MAX_PROJ; i++) {
        const p = st.proj[i];
        if (!p.alive || p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
        pushLight(out, p.x, p.y, 120 * (p.power || 1), FB_RGB, 0.9);
      }
      for (let i = 0; i < MAX_RINGS; i++) {
        const r = st.rings[i];
        if (!r.alive || r.x < x0 || r.x > x1 || r.y < y0 || r.y > y1) continue;
        const k = 1 - r.t / r.max;
        pushLight(out, r.x, r.y, r.R * (r.big ? 3.2 : 2.2), BLAST_RGB, k);
      }
      if (st.carry && !st.carry.remove) {
        pushLight(out, st.carry.x, st.carry.y - st.carry.z, 90, TK_RGB, 0.6 + 0.15 * Math.sin(st.time * 6));
      }
    },

    isCarrying(game) { return !!st.carry; },

    castFireball(game, caster, angle) {
      if (!ensure(game) || !caster || caster.dead) return false;
      const FB = CFG.FIREBALL;
      const isP = caster === game.player;
      if (isP && st.fireCd > 0) return false;
      const cost = FB.cost * md(caster, 'fireCost', 1);
      if (!hasMana(caster, cost)) { if (isP) msg(game, caster, 'Mana yetersiz', '#7fb2ff'); return false; }
      angle = isFinite(angle) ? angle : (caster.facing || caster.angle || 0);
      let maxDist = 560;
      if (isP) {
        const m = LV.Input.mouse;
        maxDist = U.clamp(Math.hypot(m.wx - caster.x, m.wy - caster.y), 24, 560);
        st.fireCd = 0.25;
      }
      let p = null;
      for (let i = 0; i < MAX_PROJ; i++) if (!st.proj[i].alive) { p = st.proj[i]; break; }
      if (!p) return false;
      useMana(caster, cost);
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const r0 = (caster.r || 11) + 4;
      p.alive = true;
      p.x = caster.x + ca * r0; p.y = caster.y + sa * r0;
      p.vx = ca * FB.speed; p.vy = sa * FB.speed;
      p.dist = r0; p.maxDist = Math.max(maxDist, r0 + 1);
      p.life = FB.life; p.power = (caster.fireballPower || 1) * md(caster, 'firePower', 1); p.src = caster; p.ang = angle;
      p.burnMul = md(caster, 'burnTime', 1);
      sfx('fireball', p.x, p.y);
      if (game.particles) {
        for (let i = 0; i < 8; i++) {
          const b = angle + (Math.random() - 0.5) * 1.4, s = 60 + Math.random() * 120;
          part(game, p.x, p.y, 10, Math.cos(b) * s, Math.sin(b) * s, (Math.random() - 0.5) * 40, 0.3, 2.2, 0, EMBER_COLS[i & 3], 4, 0, true, 0);
        }
      }
      return true;
    },

    /** (x,y) noktasındaki yanıcı karoyu ve oradaki yanıcı nesneyi tutuşturur. */
    ignite(game, x, y, source) {
      if (!ensure(game)) return false;
      const src = source || null;
      let ok = igniteTile(game, Math.floor(x / TS), Math.floor(y / TS), src && src === game.player ? 1 : 0);
      const buf = query(game, x, y, 6);
      try {
        for (let i = 0; i < buf.length; i++) {
          const e = buf[i];
          if (e.remove || e.dead || !e.flammable || !e.isElemProp) continue;
          if (igniteEntity(game, e, src, false)) ok = true;
        }
      } finally { release(); }
      if (ok) emit(game, 'ignite', { x, y, source: src });
      return ok;
    },

    /** Patlama: mesafeyle azalan hasar + itki, tutuşturma, zincirleme fıçılar. */
    explode(game, x, y, radius, dmg, source) {
      if (!ensure(game)) return;
      radius = radius > 0 ? radius : 100;
      dmg = dmg > 0 ? dmg : 50;
      const src = source || null;
      const buf = query(game, x, y, radius);
      try {
        for (let i = 0; i < buf.length; i++) {
          const e = buf[i];
          if (e.remove || e.kind === 'pickup') continue;
          const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy);
          const f = U.clamp(1 - Math.max(0, d - e.r * 0.5) / radius, 0, 1);
          if (f <= 0) continue;
          const nx = d > 0.01 ? dx / d : 1, ny = d > 0.01 ? dy / d : 0;
          if (e.explosive && !e.dead && typeof e.detonate === 'function') { schedule(e, 0.12, src); continue; }
          if (e.lifted) continue;
          const imp = 640 * f * Math.sqrt(e.mass || 1);
          if (e.hp > 0 && !e.dead) damage(game, e, dmg * (0.35 + 0.65 * f), 'blast', src, nx * imp, ny * imp);
          else if (!e.static && !e.dead) LV.Physics.impulse(e, nx * imp, ny * imp);
          if (e.remove || e.dead) continue;
          if (e.isElemProp && !e.static) e.zv = Math.max(e.zv, 200 * f);
          if (f > 0.25) {
            if (e.isElemProp) { if (e.flammable) igniteEntity(game, e, src, false); }
            else if (isLiving(e) && f > 0.45 && !e.mount) setBurning(game, e, 1.5, src);
          }
        }
      } finally { release(); }
      const ignited = igniteTilesInRadius(game, x, y, radius * 0.6, src && src === game.player ? 1 : 0, 0.85);

      // görsel
      addRing(x, y, radius, 0.55, true);
      addScorch(x, y + 2, radius * 0.5);
      if (game.particles && onScreen(game, x, y, radius + 60)) {
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * TAU, s = 120 + Math.random() * 280;
          part(game, x, y, 6, Math.cos(a) * s, Math.sin(a) * s, 60 + Math.random() * 180, 0.5 + Math.random() * 0.5, 2.8, 0, EMBER_COLS[i & 3], 2.2, 260, true, 0);
        }
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * TAU, s = 40 + Math.random() * 90;
          part(game, x, y, 8, Math.cos(a) * s, Math.sin(a) * s, 20 + Math.random() * 40, 0.25 + Math.random() * 0.15, 16, 0, '#ffb060', 3, 0, true, 0);
        }
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * TAU, s = 30 + Math.random() * 90;
          part(game, x + Math.cos(a) * 10, y + Math.sin(a) * 8, 10 + Math.random() * 20, Math.cos(a) * s, Math.sin(a) * s * 0.7, 20 + Math.random() * 30,
            1.6 + Math.random() * 1.0, 14, 30, SMOKE_COLS[i % 3], 1.2, 0, false, 0);
        }
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * TAU, s = 150 + Math.random() * 170;
          part(game, x, y, 6, Math.cos(a) * s, Math.sin(a) * s, 160 + Math.random() * 160, 1.1, 2.4, 1.4, i % 3 === 0 ? '#2a2a2a' : i & 1 ? '#5a3a1e' : '#3a2a1a', 1, 700, false, 1);
        }
      }
      const p = game.player;
      const dp = p ? Math.hypot(p.x - x, p.y - y) : 0;
      shake(game, 14 * U.clamp(1 - dp / 1000, 0.2, 1));
      if (dp < 700) hitstop(game, 0.07);
      sfx('explode', x, y);
      emit(game, 'explode', { x, y, radius, source: src });
      if (ignited) emit(game, 'ignite', { x, y, source: src });
    },

    stats(game) {
      let n = 0;
      for (let i = 0; i < MAX_PROJ; i++) if (st.proj[i].alive) n++;
      return { fireCells: st.count, projectiles: n, carrying: !!st.carry };
    },

    /** Ek: mevcut rüzgâr (UI/ses isteğe bağlı kullanabilir). */
    wind() { return { x: st.windX, y: st.windY, strength: st.windS, angle: st.windA }; },
  };

  LV.Elements = Elements;
})();

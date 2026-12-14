/* Görevler: Demirci Borin'in haydut görevi, Sessiz Yolcu'nun Yıldız Taşı görevi,
   kadim dikilitaşlar (Obelisk) ve Yıldız Taşı (StarStone) varlıkları, dallı diyaloglar. */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const SHARPEN_COST = 50, SHARPEN_MAX = 5, REST_COST = 15;
  /** Borin'in dükkânı / Kızıl Han dinlenmesi LV.Inventory'de; yoksa eski davranış */
  function openBorinShop(game) {
    if (LV.Inventory && LV.Inventory.openTrade) LV.Inventory.openTrade('borin');
  }
  /** Ticaret seçeneği: dükkân saatleri dışında kapalı (P2.2); görev ve bileme her saat açık. */
  function shopOpt(game) {
    if (!LV.Inventory) return [];
    if (LV.Inventory.shopOpen && !LV.Inventory.shopOpen(game, 'borin')) {
      return [{ label: '[Ticaret] Ocak sönük (06:00–21:00)', action: () => say(game, 'blacksmith', 'Gece yarısı demir mi dövülür, evlat? Ocak soğudu, ben de soğudum. Sabah altıda gel; görev işin varsa şimdi de dinlerim.', [{ label: 'Peki, usta.' }]) }];
    }
    return [{ label: '[Ticaret] Neyin var, usta?', action: () => openBorinShop(game) }];
  }

  const NPC = {
    blacksmith: { name: 'Demirci Borin', role: "Oakhaven'ın Demircisi" },
    traveler: { name: 'Sessiz Yolcu', role: 'Gizemli Gezgin · Kızıl Han' },
  };

  /* ================= yardımcılar ================= */
  function audio(name, opts) { if (LV.Audio && LV.Audio.play) LV.Audio.play(name, opts); }
  function toast(game, text, kind) { if (game && game.events) game.events.emit('toast', { text: text, kind: kind || 'info' }); }
  function getQ(game, id) {
    const Q = game && game.quests;
    if (!Q) return null;
    for (let i = 0; i < Q.list.length; i++) if (Q.list[i].id === id) return Q.list[i];
    return null;
  }
  function qState(game, id) { const q = getQ(game, id); return q ? q.state : 'available'; }
  /** Görev tecrübe ödülleri ('xp' olayı → LV.Progression) */
  const QUEST_XP = { bandits: 150, starstone: 200 };
  const OBELISK_XP = 15, STONE_XP = 60;
  function emitXp(game, amount, x, y, reason) { if (game && game.events) game.events.emit('xp', { amount, x, y, reason }); }
  function emitQuest(game, q) { if (game.events) game.events.emit('quest', { id: q.id, state: q.state }); }
  function setTarget(q, x, y) {
    if (!q.target) q.target = { x: x, y: y };
    else { q.target.x = x; q.target.y = y; }
  }
  function onScreen(game, x, y, m) {
    const c = game.camera;
    return !!c && x > c.x - m && x < c.x + c.w + m && y > c.y - m && y < c.y + c.h + m;
  }
  function body(game) { const p = game.player; return p ? (p.mount || p) : null; }
  function baseSword() { return (LV.CFG && LV.CFG.PLAYER && LV.CFG.PLAYER.swordDamage) || 18; }
  function zoneCenter(world, key) {
    const z = world && world.zones && world.zones[key];
    return z ? { x: z.x + z.w / 2, y: z.y + z.h / 2 } : null;
  }
  function npcPos(game, id) {
    const Q = game.quests;
    let e = Q && Q.npcs[id];
    if (!e || e.remove) {
      e = null;
      const L = game.entities;
      for (let i = 0; i < L.length; i++) if (L[i].type === 'npc' && L[i].npcId === id && !L[i].remove) { e = L[i]; break; }
      if (Q) Q.npcs[id] = e;
    }
    if (e) return e;
    const s = game.world && game.world.spawns && game.world.spawns[id];
    return s || null;
  }
  function allObelisks(game) {
    const obs = game.quests ? game.quests.obelisks : null;
    if (!obs || !obs.length) return false;
    for (let i = 0; i < obs.length; i++) if (!obs[i].active) return false;
    return true;
  }
  function activeObeliskCount(game) {
    const obs = game.quests ? game.quests.obelisks : null;
    let n = 0;
    if (obs) for (let i = 0; i < obs.length; i++) if (obs[i].active) n++;
    return n;
  }

  // Sıcak döngülerde tahsis yapmamak için tek parçacık şablonu
  const PO = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 2, size1: 0, color: '#fff', drag: 1, gravity: 0, glow: true, shape: 0 };
  function spark(game, x, y, z, vx, vy, vz, life, size, color, drag) {
    if (!LV.Particles || !game.particles) return;
    PO.x = x; PO.y = y; PO.z = z; PO.vx = vx; PO.vy = vy; PO.vz = vz;
    PO.life = life; PO.size = size; PO.size1 = 0; PO.color = color; PO.drag = drag; PO.gravity = 0; PO.glow = true; PO.shape = 0;
    LV.Particles.spawn(game, PO);
  }

  /* ================= önbellekli sprite'lar ================= */
  let SPR = null;
  function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // Küçük rün glifleri (oyma)
  function glyph(g, x, y, k) {
    g.beginPath();
    switch (k % 7) {
      case 0: g.moveTo(x, y - 3.5); g.lineTo(x, y + 3.5); g.moveTo(x, y - 1.5); g.lineTo(x + 2.5, y - 3.5); g.moveTo(x, y + 0.5); g.lineTo(x + 2.5, y - 1.5); break;
      case 1: g.moveTo(x, y - 3.5); g.lineTo(x + 2.6, y); g.lineTo(x, y + 3.5); g.lineTo(x - 2.6, y); g.closePath(); break;
      case 2: g.moveTo(x - 2.6, y + 3); g.lineTo(x, y - 3.5); g.lineTo(x + 2.6, y + 3); g.moveTo(x, y - 3.5); g.lineTo(x, y + 3.5); break;
      case 3: g.moveTo(x - 2.4, y - 3); g.lineTo(x + 2.4, y + 3); g.moveTo(x + 2.4, y - 3); g.lineTo(x - 2.4, y + 3); g.moveTo(x - 2.6, y); g.lineTo(x + 2.6, y); break;
      case 4: g.arc(x, y, 2.6, 0, TAU); g.moveTo(x + 0.6, y); g.arc(x, y, 0.6, 0, TAU); break;
      case 5: g.moveTo(x, y + 3.5); g.lineTo(x, y - 3.5); g.moveTo(x - 2.4, y - 1); g.lineTo(x, y - 3.5); g.lineTo(x + 2.4, y - 1); break;
      default: g.moveTo(x - 2.4, y - 3.5); g.lineTo(x - 2.4, y + 3.5); g.lineTo(x + 2.4, y - 3.5); g.lineTo(x + 2.4, y + 3.5); break;
    }
    g.stroke();
  }

  function halo(r, g0, g1) {
    const c = mk(128, 128), g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, `rgba(${r},${g0},${g1},1)`);
    gr.addColorStop(0.25, `rgba(${r},${g0},${g1},0.55)`);
    gr.addColorStop(0.6, `rgba(${r},${g0},${g1},0.14)`);
    gr.addColorStop(1, `rgba(${r},${g0},${g1},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return c;
  }

  // Dikilitaş: 48×124, taban (24,110)
  const OB = { W: 48, H: 124, OX: 24, OY: 110 };
  function buildObelisk() {
    const c = mk(OB.W, OB.H), g = c.getContext('2d');
    const cx = OB.OX, by = OB.OY;
    const rnd = LV.U.rng(7781);
    // Kaide (iki basamak)
    g.fillStyle = '#3a3540'; g.fillRect(4, by - 10, 40, 12);
    g.fillStyle = '#655e6c'; g.fillRect(4, by - 18, 40, 8);
    g.fillStyle = '#7b7482'; g.fillRect(4, by - 18, 40, 1.5);
    g.fillStyle = '#433d4a'; g.fillRect(9, by - 24, 30, 7);
    g.fillStyle = '#726a7a'; g.fillRect(9, by - 29, 30, 5);
    g.fillStyle = '#8a8292'; g.fillRect(9, by - 29, 30, 1.2);
    // Gövde (önde aydınlık yüz, sağda gölgeli yan yüz), sivrilen
    const yb = by - 28, yt = 22;
    const L = cx - 10, M = cx + 4, R = cx + 10, Lt = cx - 6.5, Mt = cx + 2.5, Rt = cx + 6.5;
    const fg = g.createLinearGradient(L, 0, M, 0);
    fg.addColorStop(0, '#948d9e'); fg.addColorStop(1, '#6f6879');
    g.fillStyle = fg;
    g.beginPath(); g.moveTo(L, yb); g.lineTo(M, yb); g.lineTo(Mt, yt); g.lineTo(Lt, yt); g.closePath(); g.fill();
    g.fillStyle = '#4b4554';
    g.beginPath(); g.moveTo(M, yb); g.lineTo(R, yb); g.lineTo(Rt, yt); g.lineTo(Mt, yt); g.closePath(); g.fill();
    // Piramidal tepe
    g.fillStyle = '#a49daf';
    g.beginPath(); g.moveTo(Lt - 0.5, yt); g.lineTo(Mt, yt); g.lineTo(cx + 1, 5); g.closePath(); g.fill();
    g.fillStyle = '#5b5466';
    g.beginPath(); g.moveTo(Mt, yt); g.lineTo(Rt + 0.5, yt); g.lineTo(cx + 1, 5); g.closePath(); g.fill();
    // kenar çizgileri
    g.strokeStyle = 'rgba(30,26,36,0.7)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(L, yb); g.lineTo(Lt, yt); g.lineTo(cx + 1, 5); g.lineTo(Rt, yt); g.lineTo(R, yb); g.stroke();
    g.strokeStyle = 'rgba(200,192,210,0.35)';
    g.beginPath(); g.moveTo(L + 0.8, yb); g.lineTo(Lt + 0.8, yt); g.stroke();
    // Çatlaklar + yosun + leke
    g.strokeStyle = 'rgba(25,22,30,0.55)'; g.lineWidth = 0.8;
    for (let i = 0; i < 3; i++) {
      let x = rnd.range(L + 3, M - 3), y = rnd.range(yt + 10, yb - 10);
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 3; k++) { x += rnd.range(-2.5, 2.5); y += rnd.range(2, 5); g.lineTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(40,36,46,0.35)' : 'rgba(170,165,180,0.25)';
      g.fillRect(rnd.range(L, R), rnd.range(yt, yb), 1, 1);
    }
    for (let i = 0; i < 9; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(78,112,58,0.75)' : 'rgba(58,88,44,0.7)';
      g.beginPath(); g.arc(rnd.range(5, 43), rnd.range(by - 20, by - 2), rnd.range(1.2, 3), 0, TAU); g.fill();
    }
    for (let i = 0; i < 4; i++) {
      g.fillStyle = 'rgba(70,104,52,0.6)';
      g.beginPath(); g.arc(rnd.range(L + 1, M), rnd.range(yb - 14, yb - 1), rnd.range(1, 2.2), 0, TAU); g.fill();
    }
    // Oyma rünler (koyu iz + açık kenar)
    const pts = runePts();
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.lineWidth = 1.3; g.strokeStyle = 'rgba(205,198,215,0.35)';
    for (let i = 0; i < pts.length; i++) glyph(g, pts[i][0] + 0.6, pts[i][1] + 0.6, pts[i][2]);
    g.strokeStyle = '#2c2832';
    for (let i = 0; i < pts.length; i++) glyph(g, pts[i][0], pts[i][1], pts[i][2]);
    // kaide rünleri
    g.lineWidth = 1;
    for (let i = 0; i < 4; i++) glyph(g, 13 + i * 7.3, by - 4, i * 2 + 3);
    return c;
  }
  function runePts() {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const y = 31 + i * 8.4;
      const t = (y - 22) / (OB.OY - 28 - 22);
      const left = (OB.OX - 6.5) + ((OB.OX - 10) - (OB.OX - 6.5)) * t;
      const mid = (OB.OX + 2.5) + ((OB.OX + 4) - (OB.OX + 2.5)) * t;
      out.push([(left + mid) / 2, y, i * 3 + 1]);
    }
    return out;
  }
  function buildObeliskRunes(color, glowColor) {
    const c = mk(OB.W, OB.H), g = c.getContext('2d');
    const pts = runePts();
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.shadowColor = glowColor; g.shadowBlur = 6;
    g.strokeStyle = color; g.lineWidth = 1.5;
    for (let i = 0; i < pts.length; i++) glyph(g, pts[i][0], pts[i][1], pts[i][2]);
    g.lineWidth = 1.1;
    for (let i = 0; i < 4; i++) glyph(g, 13 + i * 7.3, OB.OY - 4, i * 2 + 3);
    // tepe noktası parıltısı
    g.fillStyle = color;
    g.beginPath(); g.arc(OB.OX + 1, 8, 1.6, 0, TAU); g.fill();
    return c;
  }

  // Yıldız Taşı: kaide 180×96 (merkez 90,46), kristal 104×116 (merkez 52,58)
  const SS = { DW: 180, DH: 96, DX: 90, DY: 46, CW: 104, CH: 116, CX: 52, CY: 58 };
  function buildDais(lit) {
    const c = mk(SS.DW, SS.DH), g = c.getContext('2d');
    const cx = SS.DX, cy = SS.DY;
    const rnd = LV.U.rng(lit ? 99 : 98);
    if (!lit) {
      // dış basamak: ön yüz (kalınlık) + üst
      g.fillStyle = '#2f2b34';
      g.beginPath(); g.ellipse(cx, cy + 9, 84, 37, 0, 0, TAU); g.fill();
      g.fillStyle = '#5a5361';
      g.beginPath(); g.ellipse(cx, cy, 84, 37, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(150,142,160,0.45)'; g.lineWidth = 1;
      g.beginPath(); g.ellipse(cx, cy, 83, 36, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      // taş blok bölmeleri
      g.strokeStyle = 'rgba(28,25,32,0.55)';
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 62, cy + Math.sin(a) * 27);
        g.lineTo(cx + Math.cos(a) * 84, cy + Math.sin(a) * 37);
        g.stroke();
      }
      // iç basamak
      g.fillStyle = '#39343f';
      g.beginPath(); g.ellipse(cx, cy + 4, 60, 26, 0, 0, TAU); g.fill();
      g.fillStyle = '#6a6372';
      g.beginPath(); g.ellipse(cx, cy - 1, 60, 26, 0, 0, TAU); g.fill();
      g.fillStyle = '#4c4654';
      g.beginPath(); g.ellipse(cx, cy - 1, 40, 17, 0, 0, TAU); g.fill();
      // yosun, leke
      for (let i = 0; i < 40; i++) {
        const a = rnd() * TAU, rr = rnd.range(0.5, 1);
        g.fillStyle = rnd() < 0.6 ? 'rgba(74,108,54,0.6)' : 'rgba(30,27,34,0.4)';
        g.beginPath(); g.arc(cx + Math.cos(a) * 82 * rr, cy + Math.sin(a) * 36 * rr, rnd.range(1, 3.2), 0, TAU); g.fill();
      }
      g.strokeStyle = '#26222b'; g.lineWidth = 1.2;
    } else {
      g.shadowColor = '#5ef0ff'; g.shadowBlur = 7;
      g.strokeStyle = '#a8f8ff'; g.lineWidth = 1.5;
      // parlayan iç halka
      g.beginPath(); g.ellipse(cx, cy - 1, 50, 21.5, 0, 0, TAU); g.stroke();
      g.lineWidth = 1;
      g.beginPath(); g.ellipse(cx, cy - 1, 41, 17.5, 0, 0, TAU); g.stroke();
    }
    g.lineCap = 'round'; g.lineJoin = 'round';
    // halka rünleri
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      glyph(g, cx + Math.cos(a) * 72, cy + 3 + Math.sin(a) * 31, i + 2);
    }
    return c;
  }
  function buildCrystal(awake) {
    const c = mk(SS.CW, SS.CH), g = c.getContext('2d');
    const cx = SS.CX, cy = SS.CY;
    const n = 6, R = 46, r = 17, sy = 1.08;
    const pal = awake
      ? { lit: ['#f2feff', '#c4f6ff', '#8fe6ff'], dark: ['#7fd8f5', '#4fb6e6', '#2f86c4'], edge: 'rgba(230,255,255,0.9)', core: 'rgba(255,255,255,0.95)', coreOut: 'rgba(90,220,255,0)' }
      : { lit: ['#a9a4c4', '#8e88ad', '#777196'], dark: ['#66607f', '#524c6b', '#403a57'], edge: 'rgba(200,195,225,0.55)', core: 'rgba(190,160,255,0.45)', coreOut: 'rgba(120,90,200,0)' };
    // dış hale (yalnızca uyanıkken önbellekte)
    if (awake) {
      const hg = g.createRadialGradient(cx, cy, 0, cx, cy, 54);
      hg.addColorStop(0, 'rgba(160,245,255,0.55)'); hg.addColorStop(1, 'rgba(80,210,255,0)');
      g.fillStyle = hg; g.fillRect(0, 0, SS.CW, SS.CH);
    }
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i / n) * TAU;
      const al = a - Math.PI / n, ar = a + Math.PI / n;
      const tx = cx + Math.cos(a) * R, ty = cy + Math.sin(a) * R * sy;
      const lx = cx + Math.cos(al) * r, ly = cy + Math.sin(al) * r * sy;
      const rx = cx + Math.cos(ar) * r, ry = cy + Math.sin(ar) * r * sy;
      // ışık sol üstten: açıya göre ton seç
      const shade = (Math.cos(a + Math.PI * 0.75) + 1) / 2;   // 1 = aydınlık
      const li = shade > 0.66 ? 0 : shade > 0.33 ? 1 : 2;
      g.fillStyle = pal.lit[li];
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(lx, ly); g.lineTo(tx, ty); g.closePath(); g.fill();
      g.fillStyle = pal.dark[li];
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(tx, ty); g.lineTo(rx, ry); g.closePath(); g.fill();
      g.strokeStyle = pal.edge; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(tx, ty); g.stroke();
    }
    // dış hat
    g.strokeStyle = awake ? 'rgba(20,80,120,0.6)' : 'rgba(22,18,32,0.75)'; g.lineWidth = 1.2;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i / n) * TAU, ar = a + Math.PI / n;
      const tx = cx + Math.cos(a) * R, ty = cy + Math.sin(a) * R * sy;
      const rx = cx + Math.cos(ar) * r, ry = cy + Math.sin(ar) * r * sy;
      if (i === 0) g.moveTo(tx, ty); else g.lineTo(tx, ty);
      g.lineTo(rx, ry);
    }
    g.closePath(); g.stroke();
    // çekirdek
    const cg = g.createRadialGradient(cx, cy, 0, cx, cy, 20);
    cg.addColorStop(0, pal.core); cg.addColorStop(1, pal.coreOut);
    g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, 20, 0, TAU); g.fill();
    // parlama çizgileri
    g.strokeStyle = awake ? 'rgba(255,255,255,0.9)' : 'rgba(235,230,255,0.45)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(cx - 6, cy - 26); g.lineTo(cx - 2, cy - 12); g.stroke();
    g.beginPath(); g.moveTo(cx - 20, cy - 6); g.lineTo(cx - 10, cy - 3); g.stroke();
    return c;
  }

  function sprites() {
    if (SPR) return SPR;
    SPR = {
      obelisk: buildObelisk(),
      runesCyan: buildObeliskRunes('#b8fbff', '#3fe0ff'),
      runesViolet: buildObeliskRunes('#c9a4ff', '#8a55ff'),
      haloCyan: halo(110, 235, 255),
      haloViolet: halo(150, 100, 255),
      haloGold: halo(255, 215, 130),
      dais: buildDais(false),
      daisLit: buildDais(true),
      crystalDim: buildCrystal(false),
      crystalAwake: buildCrystal(true),
    };
    return SPR;
  }

  /* ================= varlıklar ================= */
  class Obelisk extends LV.Entity {
    constructor(x, y, idx) {
      super(x, y, { r: 14, type: 'obelisk', kind: 'prop', team: 'neutral', name: 'Kadim Dikilitaş', hp: 0, solid: true, static: true, mass: 999 });
      this.idx = idx;
      this.active = false;
      this.wake = 0;                 // uyanış animasyonu 1 → 0
      this.phase = Math.random() * TAU;
      this.pt = 0;
      this.light = { radius: 70, color: [150, 95, 230], intensity: 0.2, flicker: 0.08 };
      this.interactLabel = 'İncele: Kadim Dikilitaş';
    }
    update(dt, game) {
      this.tickTimers(dt);
      this.vx = 0; this.vy = 0;
      this.phase += dt;
      if (this.wake > 0) this.wake = Math.max(0, this.wake - dt / 1.8);
      const L = this.light;
      if (this.active) {
        this.interactLabel = null;
        L.intensity = Math.min(1, 0.7 + 0.1 * Math.sin(this.phase * 2.2) + this.wake * 0.3);
        L.radius = 150 + this.wake * 140;
        this.pt -= dt;
        if (this.pt <= 0) {
          this.pt = 0.11;
          if (onScreen(game, this.x, this.y, 80)) {
            spark(game, this.x + (Math.random() - 0.5) * 22, this.y + 2, 6 + Math.random() * 60,
              (Math.random() - 0.5) * 8, 0, 26 + Math.random() * 30, 1.4 + Math.random() * 0.8,
              1.4 + Math.random() * 1.6, Math.random() < 0.7 ? '#8ff3ff' : '#e8ffff', 0.6);
          }
        }
      } else {
        this.interactLabel = qState(game, 'starstone') === 'active' ? 'Uyandır: Dikilitaş' : 'İncele: Kadim Dikilitaş';
        L.intensity = 0.16 + 0.07 * Math.sin(this.phase * 1.3);
      }
    }
    onInteract(game) {
      if (this.active) return;
      if (qState(game, 'starstone') !== 'active') {
        toast(game, 'Taş sessiz... Belki biri bu taşların sırrını biliyordur.', 'info');
        audio('ui');
        return;
      }
      this.active = true;
      this.wake = 1;
      this.light.color = [90, 230, 255];
      emitXp(game, OBELISK_XP, this.x, this.y, 'obelisk');
      audio('stone', { x: this.x, y: this.y });
      if (LV.Particles && game.particles) {
        LV.Particles.burst(game, this.x, this.y - 4, 26, { color: '#9ff6ff', glow: true, speed: 170, life: 0.9, size: 2.6, drag: 2.5 });
        for (let i = 0; i < 18; i++) {
          spark(game, this.x + (Math.random() - 0.5) * 16, this.y, Math.random() * 90, (Math.random() - 0.5) * 30, 0,
            60 + Math.random() * 80, 1 + Math.random() * 0.8, 2 + Math.random() * 2, '#c8fdff', 1);
        }
      }
      const n = activeObeliskCount(game), tot = game.quests.obelisks.length;
      if (LV.Particles && game.particles) LV.Particles.text(game, this.x, this.y - 112, n + '/' + tot, '#9ff6ff', 18);
      if (LV.Combat && LV.Combat.shake) LV.Combat.shake(game, 4);
      if (n >= tot) toast(game, 'Beş dikilitaş da uyandı! Yıldız Taşı seni çağırıyor...', 'quest');
      else toast(game, `Dikilitaş uyandı (${n}/${tot})`, 'quest');
      refresh(game);
    }
    draw(ctx) {
      const S = sprites();
      const x = this.x, y = this.y;
      const pulse = 0.5 + 0.5 * Math.sin(this.phase * 2.4);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(x + 5, y + 3, 24, 8, 0, 0, TAU); ctx.fill();
      ctx.save();
      if (this.active) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.32 + 0.12 * pulse + this.wake * 0.4;
        ctx.drawImage(S.haloCyan, x - 46, y - 22, 92, 44);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(S.obelisk, x - OB.OX, y - OB.OY);
      ctx.globalCompositeOperation = 'lighter';
      if (this.active) {
        ctx.globalAlpha = 0.6 + 0.4 * pulse;
        ctx.drawImage(S.runesCyan, x - OB.OX, y - OB.OY);
        ctx.globalAlpha = 0.28 + 0.14 * pulse + this.wake * 0.5;
        ctx.drawImage(S.haloCyan, x - 34, y - OB.OY - 26, 70, 70);
        if (this.wake > 0) {
          ctx.globalAlpha = this.wake * 0.85;
          ctx.drawImage(S.haloCyan, x - 16 - this.wake * 10, y - 520, 34 + this.wake * 20, 540);
        }
      } else {
        ctx.globalAlpha = 0.16 + 0.16 * pulse;
        ctx.drawImage(S.runesViolet, x - OB.OX, y - OB.OY);
        ctx.globalAlpha = 0.06 + 0.05 * pulse;
        ctx.drawImage(S.haloViolet, x - 30, y - OB.OY - 18, 60, 60);
      }
      ctx.restore();
    }
  }

  class StarStone extends LV.Entity {
    constructor(x, y) {
      super(x, y, { r: 24, type: 'starStone', kind: 'prop', team: 'neutral', name: 'Yıldız Taşı', hp: 0, solid: true, static: true, mass: 999 });
      this.awake = false;
      this.awakenT = -1;             // >=0 iken uyanış animasyonu (sn)
      this.phase = 0;
      this.pt = 0;
      this.light = { radius: 110, color: [150, 120, 235], intensity: 0.3, flicker: 0.06 };
      this.interactLabel = 'İncele: Yıldız Taşı';
      this.sortBias = -28;           // geniş kaide: kuzeyden yaklaşanların ayakları üstte kalsın
    }
    update(dt, game) {
      this.tickTimers(dt);
      this.vx = 0; this.vy = 0;
      this.phase += dt;
      const L = this.light;
      if (!this.awake) {
        const ready = qState(game, 'starstone') === 'active' && allObelisks(game);
        this.interactLabel = ready ? 'Dokun: Yıldız Taşı' : 'İncele: Yıldız Taşı';
        L.intensity = ready ? 0.5 + 0.18 * Math.sin(this.phase * 3) : 0.26 + 0.06 * Math.sin(this.phase);
        L.radius = ready ? 160 : 110;
        if (ready) {
          this.pt -= dt;
          if (this.pt <= 0) {
            this.pt = 0.08;
            if (onScreen(game, this.x, this.y, 100)) {
              const a = Math.random() * TAU, rr = 70 + Math.random() * 30;
              spark(game, this.x + Math.cos(a) * rr, this.y + Math.sin(a) * rr * 0.45, 4, -Math.cos(a) * 60, -Math.sin(a) * 27, 18, 1.1, 1.8, '#a6f6ff', 0.3);
            }
          }
        }
        return;
      }
      this.interactLabel = null;
      L.color[0] = 120; L.color[1] = 235; L.color[2] = 255;
      if (this.awakenT >= 0) {
        this.awakenT += dt;
        const t = this.awakenT;
        const k = t < 0.35 ? t / 0.35 : Math.max(0, 1 - (t - 0.35) / 2.15);
        L.radius = 300 + 950 * k;
        L.intensity = Math.min(1, 0.85 + 0.15 * k);
        // spiral parçacıklar
        if (t < 2.5) {
          const spin = this.phase * 7;
          const rr = 18 + (t / 2.5) * 170;
          for (let i = 0; i < 5; i++) {
            const a = spin + (i / 5) * TAU;
            const ca = Math.cos(a), sa = Math.sin(a);
            spark(game, this.x + ca * rr, this.y + sa * rr * 0.5, 30 + Math.sin(a * 2) * 20,
              -sa * 140 + ca * 60, (ca * 140 + sa * 60) * 0.5, 40 + Math.random() * 50, 0.9 + Math.random() * 0.6,
              2 + Math.random() * 2.2, i % 2 ? '#c9fbff' : (i === 4 ? '#ffe7a6' : '#6fe4ff'), 1.2);
          }
        }
        if (t >= 2.5) this.awakenT = -1;
      } else {
        L.radius = 300 + 20 * Math.sin(this.phase * 1.7);
        L.intensity = 0.85 + 0.08 * Math.sin(this.phase * 2.3);
        this.pt -= dt;
        if (this.pt <= 0) {
          this.pt = 0.07;
          if (onScreen(game, this.x, this.y, 120)) {
            spark(game, this.x + (Math.random() - 0.5) * 60, this.y + (Math.random() - 0.5) * 20, 20 + Math.random() * 70,
              (Math.random() - 0.5) * 10, 0, 22 + Math.random() * 30, 1.6 + Math.random(), 1.5 + Math.random() * 1.8,
              Math.random() < 0.75 ? '#9ff3ff' : '#fff2c4', 0.5);
          }
        }
      }
    }
    onInteract(game) {
      if (this.awake) return;
      const st = qState(game, 'starstone');
      if (st === 'active' && allObelisks(game)) { this.awaken(game); return; }
      audio('ui');
      if (st === 'active') {
        const tot = game.quests.obelisks.length;
        toast(game, `Kristal soğuk... Önce dikilitaşları uyandır (${activeObeliskCount(game)}/${tot}).`, 'info');
      } else {
        toast(game, 'Yıldız biçimli dev bir kristal. Parmak uçların karıncalanıyor... ama taş sessiz.', 'info');
      }
    }
    awaken(game) {
      this.awake = true;
      this.awakenT = 0;
      game.quests.awakened = true;
      audio('stone', { x: this.x, y: this.y });
      audio('explode', { x: this.x, y: this.y, volume: 0.45 });
      if (LV.Combat && LV.Combat.shake) LV.Combat.shake(game, 14);
      if (LV.Particles && game.particles) {
        LV.Particles.burst(game, this.x, this.y - 40, 70, { color: '#b8fbff', glow: true, speed: 420, life: 1.1, size: 3, drag: 2.2 });
        LV.Particles.burst(game, this.x, this.y - 40, 30, { color: '#ffe7a6', glow: true, speed: 260, life: 1.3, size: 2.4, drag: 1.8 });
      }
      toast(game, 'Yıldız Taşı uyandı! Kadim güç vadiye yayılıyor...', 'quest');
      emitXp(game, STONE_XP, this.x, this.y, 'starstone');
      refresh(game);
    }
    draw(ctx) {
      const S = sprites();
      const x = this.x, y = this.y;
      const aw = this.awake;
      const bob = Math.sin(this.phase * 1.4) * (aw ? 5 : 2);
      const cy = y - 64 + bob;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(x + 6, y + 6, 86, 34, 0, 0, TAU); ctx.fill();
      ctx.drawImage(S.dais, x - SS.DX, y - SS.DY);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.5 + 0.5 * Math.sin(this.phase * 2.2);
      const ready = !aw && this.interactLabel === 'Dokun: Yıldız Taşı';
      if (aw || ready) {
        ctx.globalAlpha = aw ? 0.55 + 0.35 * pulse : 0.2 + 0.3 * pulse;
        ctx.drawImage(S.daisLit, x - SS.DX, y - SS.DY);
        ctx.globalAlpha = aw ? 0.35 + 0.1 * pulse : 0.15;
        ctx.drawImage(S.haloCyan, x - 90, y - 40, 180, 80);
      }
      // kristal gölgesi yerine yere düşen ışık
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = aw ? 'rgba(20,60,80,0.25)' : 'rgba(0,0,0,0.22)';
      ctx.beginPath(); ctx.ellipse(x, y - 2, 26 - bob * 0.6, 9, 0, 0, TAU); ctx.fill();
      ctx.drawImage(aw ? S.crystalAwake : S.crystalDim, x - SS.CX, cy - SS.CY);
      ctx.globalCompositeOperation = 'lighter';
      if (aw) {
        ctx.globalAlpha = 0.4 + 0.25 * pulse;
        ctx.drawImage(S.haloCyan, x - 80, cy - 80, 160, 160);
        // yörüngede dönen kıvılcımlar
        ctx.fillStyle = '#dffcff';
        for (let i = 0; i < 4; i++) {
          const a = this.phase * 1.6 + i * (TAU / 4);
          const ox = Math.cos(a) * 62, oy = Math.sin(a) * 20;
          ctx.globalAlpha = oy > 0 ? 0.95 : 0.45;
          ctx.beginPath(); ctx.arc(x + ox, cy + oy + 8, oy > 0 ? 2.6 : 1.8, 0, TAU); ctx.fill();
        }
        if (this.awakenT >= 0) {
          const t = this.awakenT;
          const k = t < 0.35 ? t / 0.35 : Math.max(0, 1 - (t - 0.35) / 2.15);
          const R = 80 + 520 * k;
          ctx.globalAlpha = 0.85 * k;
          ctx.drawImage(S.haloCyan, x - R, cy - R, R * 2, R * 2);
          ctx.globalAlpha = 0.6 * k;
          ctx.drawImage(S.haloGold, x - R * 0.5, cy - R * 0.5, R, R);
          ctx.globalAlpha = k;
          ctx.drawImage(S.haloCyan, x - 22, cy - 900, 44, 960);
        }
      } else {
        ctx.globalAlpha = ready ? 0.25 + 0.3 * pulse : 0.08 + 0.06 * pulse;
        ctx.drawImage(ready ? S.haloCyan : S.haloViolet, x - 60, cy - 60, 120, 120);
      }
      ctx.restore();
    }
  }

  /* ================= görev mantığı ================= */
  function makeList() {
    return [
      {
        id: 'bandits', title: 'Kuzeydeki Haydut Belası', giver: 'blacksmith', giverName: 'Demirci Borin', state: 'available',
        desc: "Haydutlar Borin'in demir sevkiyatını çaldı. Kuzeydeki kampı temizle.",
        objectives: [
          { text: 'Haydut kampını temizle', done: false, progress: 0, total: 0 },
          { text: "Demirci Borin'e dön", done: false },
        ],
        target: null,
      },
      {
        id: 'starstone', title: "Yıldız Taşı'nın Uyanışı", giver: 'traveler', giverName: 'Sessiz Yolcu', state: 'available',
        desc: "Harabelerdeki beş dikilitaşı uyandır, sonra Yıldız Taşı'na dokun.",
        objectives: [
          { text: 'Kadim dikilitaşları uyandır', done: false, progress: 0, total: 5 },
          { text: "Yıldız Taşı'na dokun", done: false },
          { text: "Sessiz Yolcu'ya dön", done: false },
        ],
        target: null,
      },
    ];
  }

  function becomeReady(game, q, text) {
    q.state = 'ready';
    emitQuest(game, q);
    audio('quest');
    toast(game, text, 'quest');
  }

  /** İlerleme + hedef konumlarını yeniler (update her 0.2 sn'de ve olaylarda çağırır). */
  function refresh(game) {
    const Q = game.quests;
    if (!Q) return;
    const b = body(game);
    const px = b ? b.x : 0, py = b ? b.y : 0;

    // --- haydutlar
    const bq = getQ(game, 'bandits');
    if (bq) {
      let alive = 0, nb = null, nd = Infinity, re = 0, nr = null, nrd = Infinity;
      const L = game.entities;
      for (let i = 0; i < L.length; i++) {
        const e = L[i];
        if (e.team !== 'bandit' || e.dead || e.remove) continue;
        const d = (e.x - px) * (e.x - px) + (e.y - py) * (e.y - py);
        if (e.respawned) {   // yeniden doğanlar yalnızca "işgal edilmiş kamp" durumunda sayılır
          if (e.group === 'camp') { re++; if (d < nrd) { nrd = d; nr = e; } }
          continue;
        }
        alive++;
        if (d < nd) { nd = d; nb = e; }
      }
      // görev, asıl kamp temizlenip yeniden dolduktan sonra alındıysa: kamptaki yeni yüzler hedef olur
      Q.reoccupied = bq.state === 'active' && alive === 0 && re > 0;
      let total;
      if (Q.reoccupied) {
        if (re > (Q.reTotal || 0)) Q.reTotal = re;
        total = Q.reTotal; alive = re; nb = nr;
      } else {
        Q.reTotal = 0;
        if (alive > Q.banditTotal) Q.banditTotal = alive;
        total = Q.banditTotal;
      }
      const o0 = bq.objectives[0];
      o0.total = total; o0.progress = total - alive; o0.done = alive === 0;
      if (bq.state === 'active') {
        if (alive === 0) {
          becomeReady(game, bq, "Haydut kampı temizlendi! Demirci Borin'e dön.");
        } else {
          const camp = zoneCenter(game.world, 'camp');
          if (camp && alive > 2) setTarget(bq, camp.x, camp.y);
          else if (nb) setTarget(bq, nb.x, nb.y);
        }
      }
      if (bq.state === 'ready') {
        const n = npcPos(game, 'blacksmith');
        if (n) setTarget(bq, n.x, n.y); else bq.target = null;
      }
    }

    // --- yıldız taşı
    const sq = getQ(game, 'starstone');
    if (sq) {
      const obs = Q.obelisks;
      let act = 0, best = null, bd = Infinity;
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i];
        if (o.active) { act++; continue; }
        const d = (o.x - px) * (o.x - px) + (o.y - py) * (o.y - py);
        if (d < bd) { bd = d; best = o; }
      }
      const need = obs.length || 5;
      const o0 = sq.objectives[0];
      o0.progress = act; o0.total = need; o0.done = act >= need;
      sq.objectives[1].done = !!Q.awakened;
      if (sq.state === 'active') {
        if (Q.awakened) {
          becomeReady(game, sq, "Kadim güç uyandı. Sessiz Yolcu'ya dön.");
        } else if (!o0.done && best) setTarget(sq, best.x, best.y);
        else if (Q.stone) setTarget(sq, Q.stone.x, Q.stone.y);
      }
      if (sq.state === 'ready') {
        const n = npcPos(game, 'traveler');
        if (n) setTarget(sq, n.x, n.y); else sq.target = null;
      }
    }
    if (LV.Story) LV.Story.refresh(game);
    if (LV.Side) LV.Side.refresh(game);
  }

  function complete(game, id) {
    const q = getQ(game, id);
    if (!q || q.state !== 'ready') return false;
    const p = game.player;
    q.state = 'done';
    q.target = null;
    for (let i = 0; i < q.objectives.length; i++) q.objectives[i].done = true;
    if (p) {
      if (id === 'bandits') {
        p.gold = (p.gold || 0) + 150;
        // düz ekleme: bileme sırası ödülü büyütmesin (taban hasarın yarısı = +9)
        p.swordDamage = (p.swordDamage || baseSword()) + baseSword() * 0.5;
      } else if (id === 'starstone') {
        p.gold = (p.gold || 0) + 120;
        p.maxMana = (p.maxMana || 100) + 40;
        p.mana = p.maxMana;
        p.fireballPower = 1.6;
      }
    }
    audio('quest');
    audio('coin');
    toast(game, 'Görev Tamamlandı: ' + q.title, 'quest');
    const xp = QUEST_XP[id] || 0;
    if (id === 'bandits') toast(game, `+150 altın · +${xp} tecrübe · Kılıç hasarı +${Math.round(baseSword() * 0.5)}`, 'good');
    else toast(game, `+120 altın · +${xp} tecrübe · Azami mana +40 · Ateş Kıvılcımı güçlendi`, 'good');
    emitQuest(game, q);
    if (xp && game.events) game.events.emit('xp', { amount: xp, reason: 'quest:' + id });
    if (LV.Wanted && LV.Wanted.questRep) LV.Wanted.questRep(game, id);   // görev başına bir kez (P2.3)
    return true;
  }

  /* ================= diyaloglar ================= */
  function say(game, npcId, text, options) {
    const ui = LV.UI;
    if (!ui || !ui.showDialog) return false;
    const n = NPC[npcId] || { name: '???', role: '' };
    ui.showDialog({ speaker: n.name, role: n.role, text: text, options: options && options.length ? options : [{ label: 'Devam' }] });
    return true;
  }
  function pick(arr, Q, key) {
    // sırayla döner, art arda aynı satır gelmez
    const i = (Q.lineIdx[key] = ((Q.lineIdx[key] || 0) + 1) % arr.length);
    return arr[i];
  }

  /* ---- Demirci Borin ---- */
  const BORIN_AFTER = [
    "Kamp dağıldığından beri demir yine akıyor. Örsüm şarkı söylüyor, evlat. Sen de arada bir uğra.",
    "Muhafız Kaptanı bana “o yabancı kim?” diye sordu. “Kılıcını ben biledim” dedim. Sustu.",
    "Kuzeyde gece o eski taşlar parlıyormuş. Ben inanmam böyle şeylere... ama kömürüm de biraz fazla parlak yanıyor bu aralar.",
    "Kılıç dediğin bakım ister. Kanı sil, yağla, kınında uyut. Bir de bana getir ara sıra — 50 altından başlar, jilet gibi yaparım.",
  ];

  /** Her bileme bir öncekinden pahalı; 5. bilemeden sonra çelik daha fazla incelmez (sonsuz hasar artışını önler). */
  function sharpenCost(game) { return SHARPEN_COST + 20 * ((game.quests && game.quests.sharpened) || 0); }
  function sharpenTag(game) { return (game.quests.sharpened || 0) >= SHARPEN_MAX ? '(çelik sınırında)' : `(${sharpenCost(game)} altın)`; }
  function borinSharpen(game) {
    const p = game.player;
    if (!p) return;
    if ((game.quests.sharpened || 0) >= SHARPEN_MAX) {
      say(game, 'blacksmith', "Çeliği daha fazla inceltirsem ilk kalkanda kırılır, evlat. Daha sert vurmak istiyorsan daha ağır bir demir al.", [
        { label: '[Ticaret] Neyin var?', action: () => openBorinShop(game) },
        { label: 'Anladım.' },
      ]);
      return;
    }
    const cost = sharpenCost(game);
    if ((p.gold || 0) < cost) {
      toast(game, `Yeterli altının yok (${cost} altın gerekli).`, 'bad');
      say(game, 'blacksmith', `Bedava iş yapmam, evlat. Örs soğuk, kömür pahalı. ${cost} altınla gel, o zaman konuşuruz.`, [{ label: 'Anlaşıldı.' }]);
      return;
    }
    p.gold -= cost;
    p.swordDamage = (p.swordDamage || baseSword()) + 3;
    game.quests.sharpened++;
    audio('hit'); audio('coin');
    toast(game, `Kılıç bilendi! Kılıç hasarı: ${Math.round(p.swordDamage * ((p.mods && p.mods.sword) || 1))}`, 'good');   // heybe paneliyle aynı (çarpanlı) değer
    const lines = [
      "(Bileği taşının çığlığı demirhaneyi doldurur, kıvılcımlar yağmur gibi saçılır.) İşte. Şimdi bir kılıca benzedi.",
      "(Borin namluyu ışığa tutar, gözünü kısar.) Hıh. Fena değil. Kendimi aştım yine.",
      "(Çekiç üç kez iner, su tıslar.) Al bakalım. Dikkat et, elini kesme — kılıç artık seni de tanımıyor.",
    ];
    say(game, 'blacksmith', pick(lines, game.quests, 'sharp'), [
      { label: `Bir kez daha bile ${sharpenTag(game)}`, action: () => borinSharpen(game) },
      { label: 'Yeterli, sağ ol usta.' },
    ]);
  }

  function borinAccept(game) {
    Quests.accept(game, 'bandits');
    const q = getQ(game, 'bandits');
    if (q && q.state === 'ready') {
      say(game, 'blacksmith', "Ne? Kamp zaten boş mu diyorsun? (Gözlerini kısarak seni süzer.) Demek söylentiler doğru... Gel öyleyse, hesabını görelim.", [
        { label: '[Ödülü al] Evet, kamp dağıldı.', action: () => borinTurnIn(game) },
      ]);
      return;
    }
    if (game.quests.reoccupied) {
      say(game, 'blacksmith', "Kampı bir kez dağıttığını duydum, evet. Ama it sürüsü boş yuvayı sever: kuzeyden yine duman tütüyor, yeni yüzler gelmiş. Başladığın işi bitir. Kamp boşalmadan kesene tek akçe girmez.", [
        { label: 'Bu sefer kimse geri dönmeyecek.' },
      ]);
      return;
    }
    say(game, 'blacksmith', "Ha! Sonunda yüreği olan biri. Kamp kuzeyde — Gümüşsu Nehri'ni geçince, kuru otlukların ortasında. Dikkat et, kuru ot bir kıvılcımla alev alır... gerçi bu senin işine de yarayabilir. Haritana işaret koydum.", [
      { label: 'Demirin geri gelecek, usta.' },
    ]);
  }
  function borinNotNow(game) {
    say(game, 'blacksmith', "Hıh. Bekleyeceğim. Demirim kaçmıyor ya... Ah, doğru. Kaçtı.", [{ label: '(Ayrıl)' }]);
  }
  function borinLore(game) {
    say(game, 'blacksmith', "Tacın küle döndüğü günden beri bu vadide yasa denen şey kâğıt üstünde kaldı. Eskiler “Kül ve Taç” der: taç yandı, yasa rüzgâra karıştı. Kral uzakta, muhafızlar ancak kasabanın taş yollarını korur. Haydutlar bunu bilir. Bir de... kampın ötesindeki o kadim taşlar geceleri parlıyormuş. Saçmalık! ...Herhalde.", [
      { label: '[Kabul et] Kampı ben temizlerim.', action: () => borinAccept(game) },
      { label: '[Şimdi değil] Düşüneceğim.', action: () => borinNotNow(game) },
    ]);
  }
  function borinPitch(game, again) {
    const text = again
      ? "Yine sen. Hâlâ o haydut meselesi kafamı kemiriyor. Kuzeydeki kamp... birinin oraya gidip o itlere ders vermesi lazım."
      : "Dert mi? Kuzeydeki haydutlar, işte dert! Üç gün önce Gümüşsu köprüsünün ötesinde demir sevkiyatımı soydular. Arabacı canını zor kurtardı. Muhafızlar mı? Kasaba surlarından öteye adım atmazlar. Biri o kampı dağıtmalı — ve şu kılıca bakılırsa, o biri sen olabilirsin.";
    say(game, 'blacksmith', text, [
      { label: '[Kabul et] Kampı ben temizlerim.', action: () => borinAccept(game) },
      { label: '[Efsaneyi sor] Bu vadide yasa neden bu kadar zayıf?', action: () => borinLore(game) },
      ...(again ? shopOpt(game) : []),
      { label: '[Şimdi değil] Şimdi olmaz, Borin.', action: () => borinNotNow(game) },
    ]);
  }
  function borinIntro(game) {
    say(game, 'blacksmith', "Hıh... Bir yabancı. Örsümün gölgesine kadar sokulduğuna göre ya cesursun ya da aptal. Ben Borin, Oakhaven'ın demircisiyim. Yüzüme öyle bakma — kül her yerimde, dert de öyle.", [
      { label: 'Derdin ne, usta? Yüzün kül gibi.', action: () => borinPitch(game, false) },
      { label: `Kılıcımı bileyebilir misin? ${sharpenTag(game)}`, action: () => borinSharpen(game) },
      ...shopOpt(game),
      { label: 'Hiç. Sadece geçiyordum.', action: () => say(game, 'blacksmith', 'Geç o zaman. Ama ateşimin önünü kapatma.', [{ label: '(Ayrıl)' }]) },
    ]);
  }
  function borinReminder(game) {
    const q = getQ(game, 'bandits'), o = q.objectives[0];
    say(game, 'blacksmith', `Daha buradasın? Haydutlar kuzeyde, Gümüşsu'nun ötesinde. Haritana bak, evlat. (Temizlenen: ${o.progress}/${o.total})  Demirimi almadan dönersen, giderim kendim alırım — ve çekicim hiç nazik değildir.`, [
      { label: `Kılıcımı bile ${sharpenTag(game)}`, action: () => borinSharpen(game) },
      ...shopOpt(game),
      { label: 'Yoldayım.' },
    ]);
  }
  function borinTurnIn(game) {
    complete(game, 'bandits');
    say(game, 'blacksmith', "HA! Biliyordum! Al şu keseyi — 150 altın, hakkın helal. Şimdi ver şu kılıcı... (Örsün üzerinde kıvılcımlar dans eder, çekiç gök gürültüsü gibi iner.) İşte! Artık bir buçuk kat daha keskin. Bir haydut kafasını tereyağı gibi keser.", [
      { label: 'Sağ ol, Borin.' },
    ]);
  }
  function talkBorin(game) {
    const Q = game.quests, q = getQ(game, 'bandits');
    if (!q) return;
    if (q.state === 'ready') {
      say(game, 'blacksmith', "Gözlerinden okunuyor... Kamp dağıldı, değil mi? Söyle bana, o itler bir daha yolumu kesecek mi?", [
        { label: '[Ödülü al] Kamp dağıldı, usta. Yolun açık.', action: () => borinTurnIn(game) },
      ]);
    } else if (q.state === 'active') borinReminder(game);
    else if (q.state === 'done') {
      say(game, 'blacksmith', pick(BORIN_AFTER, Q, 'borin'), [
        { label: `Kılıcımı bile ${sharpenTag(game)}`, action: () => borinSharpen(game) },
        ...shopOpt(game),
        { label: 'Kendine iyi bak, usta.' },
      ]);
    } else if (!Q.met.blacksmith) { Q.met.blacksmith = true; borinIntro(game); }
    else borinPitch(game, true);
  }

  /* ---- Sessiz Yolcu ---- */
  const TRAVELER_AFTER = [
    "Kül toprağı besler, yolcu. Taç yandı ama kökleri hâlâ bu vadinin altında. Bir gün biri onları sulayacak.",
    "Han'ın ateşi bu gece mavi yanıyor. Fark ettin mi? Yıldız seni hatırlıyor.",
    "Yasa bir taçta değil, onu taşıyanın adımlarındadır. Adımlarına dikkat et.",
    "Ben gidiyorum, sen kalıyorsun. Hep böyle olur. Yollar birini bırakır, birini alır.",
  ];

  function travelerRest(game) {
    const p = game.player;
    if (!p) return;
    // P1.3: dinlenme artık Hancı Mera'da (oda / ocak başı); Yolcu ona yönlendirir
    if (LV.Inventory && LV.Inventory.innMenu) { LV.Inventory.innMenu(game); return; }
    if ((p.gold || 0) < REST_COST) {
      toast(game, `Yeterli altının yok (${REST_COST} altın gerekli).`, 'bad');
      say(game, 'traveler', "Hancı merhametli değildir, yolcu; ben de cebimde yıldız taşımam. Biraz altın bul, sonra ateşin başına dön.", [{ label: 'Peki.' }]);
      return;
    }
    p.gold -= REST_COST;
    p.hp = p.maxHp || p.hp;
    if (p.maxMana) p.mana = p.maxMana;
    if (p.maxStamina) p.stamina = p.maxStamina;
    if (game.time && typeof game.time.hours === 'number') {
      game.time.hours += 2;
      if (game.time.hours >= 24) { game.time.hours -= 24; game.time.day = (game.time.day || 1) + 1; }
    }
    audio('coin');
    toast(game, "Han'da dinlendin. Can ve mana yenilendi.", 'good');
    say(game, 'traveler', "Ocağın yanında kısa bir uyku... Rüyanda yıldızlar düşüyor, biri avucuna konuyor. Uyandığında elin hâlâ sıcak.", [{ label: '(Uyan)' }]);
  }
  function travelerAccept(game) {
    Quests.accept(game, 'starstone');
    say(game, 'traveler', "Taşlar adını duydu. Kuzeye git, Fısıldayan Vadi'nin ötesine, harabelerin kalbine. Her dikilitaşa elini koy; uyanırlarsa camgöbeği yanarlar. Beşi de uyandığında Yıldız Taşı'na dokun. Ve korkma — ışık yakmaz, yalnızca hatırlatır.", [
      { label: 'Taşları uyandıracağım.' },
    ]);
  }
  function travelerNotNow(game) {
    say(game, 'traveler', "Taşlar bekler. Taşlar hep bekler... Ama vadi bekleyemeyebilir.", [{ label: '(Ayrıl)' }]);
  }
  function travelerLore(game) {
    say(game, 'traveler', "Kül ve Taç... Bir zamanlar Vadi'nin Yasası bir tacın içine dokunmuştu; gökten düşen bir yıldızın kalbinden dövülmüş bir taç. Onu taşıyan, yasanın ta kendisiydi. Sonra yangın geldi. Taç küle döndü, yasa rüzgâra karıştı. Ama yıldızın kalbi hâlâ harabelerde atıyor, yolcu. Onu uyandıran... belki yasayı da hatırlar.", [
      { label: '[Kabul et] Kalbi ben uyandıracağım.', action: () => travelerAccept(game) },
      { label: '[Şimdi değil] Henüz hazır değilim.', action: () => travelerNotNow(game) },
    ]);
  }
  function travelerPitch(game) {
    say(game, 'traveler', "Kuzeyde, harabelerin kalbinde Yıldız Taşı uyur. Çevresinde beş dikilitaş nöbet tutar — yorgun, dilsiz, unutulmuş. Onları tek tek uyandır. Sonra yıldızın kalbine dokun. O zaman vadi yeniden nefes alacak... ve belki sen de.", [
      { label: '[Kabul et] Taşları uyandıracağım.', action: () => travelerAccept(game) },
      { label: '[Efsaneyi sor] “Kül ve Taç” nedir?', action: () => travelerLore(game) },
      { label: '[Şimdi değil] Henüz hazır değilim.', action: () => travelerNotNow(game) },
    ]);
  }
  function travelerWho(game) {
    say(game, 'traveler', "Bir zamanlar bir adım vardı; yol onu benden aldı. Bana Sessiz Yolcu derler, çünkü çok konuşanları yol yutar. Ben, tacın kayıp yasasını arayanlardanım. Ve sen... sen aranan bir şeye benziyorsun.", [
      { label: 'Benden ne istiyorsun?', action: () => travelerPitch(game) },
      { label: '[Efsaneyi sor] “Kül ve Taç” nedir?', action: () => travelerLore(game) },
      { label: 'Hoşça kal.' },
    ]);
  }
  function travelerIntro(game) {
    say(game, 'traveler', "(Kapüşonun gölgesinde iki göz, ocağın közleri gibi parlıyor.) Otur, yolcu. Rüzgâr adını fısıldadı — daha sen kapıdan girmeden.", [
      { label: 'Kimsin sen?', action: () => travelerWho(game) },
      { label: 'Ne istiyorsun benden?', action: () => travelerPitch(game) },
      { label: `Han'da dinlenmek istiyorum`, action: () => travelerRest(game) },
      { label: 'Hoşça kal.' },
    ]);
  }
  function travelerTurnIn(game) {
    complete(game, 'starstone');
    say(game, 'traveler', "(Yolcu avucunu göğsüne koyar; elinde bir an yıldız ışığı titreşir, sonra sana geçer.) Ateşin artık daha parlak yanacak, iraden daha derin. Al şu 120 altını da — yol uzun. Unutma: taç küle döndü... ama kül, toprağı besler.", [
      { label: 'Teşekkür ederim, Yolcu.' },
    ]);
  }
  function talkTraveler(game) {
    const Q = game.quests, q = getQ(game, 'starstone');
    if (!q) return;
    if (q.state === 'ready') {
      say(game, 'traveler', "Gördüm. Gökyüzü bir anlığına gündüze döndü, Han'ın pencereleri titredi, şarap kadehlerde dalgalandı. Yıldızın kalbi yeniden atıyor... ve bir parçası seni seçti.", [
        { label: '[Gücü kabul et] Hazırım.', action: () => travelerTurnIn(game) },
      ]);
    } else if (q.state === 'active') {
      const o = q.objectives[0];
      const text = o.done
        ? "Beşi de uyandı... Hissediyorum, taşların nabzı ayaklarımın altında. Şimdi yıldızın kalbine dokun, yolcu."
        : `Taşlar seni bekliyor. Uyananlar: ${o.progress}/${o.total}. Kuzeyin rüzgârı sert; kalbin ondan sert olsun.`;
      say(game, 'traveler', text, [
        { label: `Han'da dinlenmek istiyorum`, action: () => travelerRest(game) },
        { label: '[Efsaneyi sor] Bana yine anlat.', action: () => say(game, 'traveler', "Taç yandı, yasa dağıldı, yıldız uyudu. Sen onu uyandırınca, belki dağılan da toplanır. Efsaneler böyle biter, yolcu — ya da böyle başlar.", [{ label: 'Gidiyorum.' }]) },
        { label: 'Yola devam.' },
      ]);
    } else if (q.state === 'done') {
      say(game, 'traveler', pick(TRAVELER_AFTER, Q, 'trav'), [
        { label: `Han'da dinlenmek istiyorum`, action: () => travelerRest(game) },
        { label: 'Hoşça kal, Yolcu.' },
      ]);
    } else if (!Q.met.traveler) { Q.met.traveler = true; travelerIntro(game); }
    else {
      say(game, 'traveler', "Döndün. Rüzgâr dönenleri sever.", [
        { label: 'Görevini yeniden anlat.', action: () => travelerPitch(game) },
        { label: `Han'da dinlenmek istiyorum`, action: () => travelerRest(game) },
        { label: 'Hoşça kal.' },
      ]);
    }
  }

  /* ================= kayıt bölümü (LV.Save) ================= */
  function saveQuests(game) {
    const Q = game.quests;
    return {
      list: Q.list.map((q) => ({ id: q.id, state: q.state, obj: q.objectives.map((o) => (o.done ? 1 : 0)) })),
      met: Object.assign({}, Q.met),
      banditTotal: Q.banditTotal,
      sharpened: Q.sharpened || 0,
      awakened: !!Q.awakened,
      obelisks: Q.obelisks.map((o) => (o.active ? 1 : 0)),
    };
  }

  function loadQuests(game, d) {
    const Q = game.quests;
    if (!Q || !d) return;
    for (const s of Array.isArray(d.list) ? d.list : []) {
      const q = getQ(game, s.id);
      if (!q) continue;                                   // kaldırılmış görev: yok say
      q.state = s.state;
      (s.obj || []).forEach((v, i) => { if (q.objectives[i]) q.objectives[i].done = !!v; });
    }
    Object.assign(Q.met, d.met || {});
    if (d.banditTotal > Q.banditTotal) Q.banditTotal = d.banditTotal;
    Q.sharpened = d.sharpened || 0;
    (Array.isArray(d.obelisks) ? d.obelisks : []).forEach((v, i) => {
      const o = Q.obelisks[i];
      if (o && v) { o.active = true; o.wake = 0; o.light.color = [90, 230, 255]; }
    });
    if (d.awakened) {
      Q.awakened = true;
      if (Q.stone) { Q.stone.awake = true; Q.stone.awakenT = -1; Q.stone.interactLabel = null; }
    }
    refresh(game);
  }

  /* ================= API ================= */
  const Quests = {
    XP: { quest: QUEST_XP, obelisk: OBELISK_XP, stone: STONE_XP },
    Obelisk: Obelisk,
    StarStone: StarStone,

    init(game) {
      game.quests = {
        list: makeList(),
        obelisks: [], stone: null, awakened: false,
        npcs: { blacksmith: null, traveler: null },
        met: { blacksmith: false, traveler: false },
        banditTotal: 0, sharpened: 0, lineIdx: {}, timer: 0,
      };
      if (LV.Save && LV.Save.register) LV.Save.register('quests', { save: saveQuests, load: loadQuests }, 40);
      if (LV.Puzzles) LV.Puzzles.init(game);           // harabe bulmacaları (P2.4) görev modülüyle açılır
      if (LV.Story) LV.Story.init(game);               // "Kül ve Taç" ana hikâyesi (P3.9): görevleri listeye ekler
      if (LV.Side) LV.Side.init(game);                 // yan görevler (P3.10)
      if (LV.Explore) LV.Explore.init(game);           // keşif: notlar, yerler (P3.11)
      if (LV.Weather) LV.Weather.init(game);           // hava durumu (P4.12)
    },

    populate(game, spawns) {
      if (!game.quests) Quests.init(game);
      const Q = game.quests;
      spawns = spawns || {};
      const world = game.world;
      const T = LV.CFG.TILE;
      const center = spawns.starStone || zoneCenter(world, 'ruins') || { x: (world ? world.w : 160) * T * 0.5, y: (world ? world.h : 200) * T * 0.2 };
      let list = Array.isArray(spawns.obelisks) && spawns.obelisks.length ? spawns.obelisks : null;
      if (!list) {
        list = [];
        for (let i = 0; i < 5; i++) {
          const a = -Math.PI / 2 + (i / 5) * TAU;
          list.push({ x: center.x + Math.cos(a) * 200, y: center.y + Math.sin(a) * 170 });
        }
      }
      for (let i = 0; i < list.length; i++) {
        const o = new Obelisk(list[i].x, list[i].y, i);
        game.add(o);
        Q.obelisks.push(o);
      }
      const st = new StarStone(center.x, center.y);
      game.add(st);
      Q.stone = st;
      const L = game.entities;
      let bandits = 0;
      for (let i = 0; i < L.length; i++) {
        const e = L[i];
        if (e.type === 'npc' && e.npcId && Q.npcs[e.npcId] === null) Q.npcs[e.npcId] = e;
        if (e.team === 'bandit' && !e.dead) bandits++;
      }
      Q.banditTotal = bandits;
      if (LV.Puzzles) LV.Puzzles.populate(game);
      if (LV.Story) LV.Story.populate(game);
      if (LV.Side) LV.Side.populate(game);
      if (LV.Explore) LV.Explore.populate(game);
      refresh(game);
    },

    update(game, dt) {
      const Q = game.quests;
      if (!Q) return;
      Q.timer -= dt;
      if (Q.timer <= 0) { Q.timer = 0.2; refresh(game); }
    },

    talk(game, npcId) {
      if (!game || !game.quests) return;
      if (!LV.UI || !LV.UI.showDialog) {
        // UI yoksa: doğrudan kabul / teslim
        const q = game.quests.list.find((x) => x.giver === npcId);
        if (q && q.state === 'available') Quests.accept(game, q.id);
        else if (q && q.state === 'ready') complete(game, q.id);
        return;
      }
      audio('ui');
      const base = npcId === 'blacksmith' ? () => talkBorin(game) : npcId === 'traveler' ? () => talkTraveler(game) : null;
      if (!base) return;
      // "(Başka bir konu)" önce yan görev adımına (P3.10), yoksa normal diyaloğa döner — hikâye diyaloğu devralsa da Kadeh adımı kaybolmaz (final D6)
      const fb = () => { if (!(LV.Side && LV.Side.talk(game, npcId, base))) base(); };
      if (LV.Story && LV.Story.talk(game, npcId, fb)) return;   // hikâye adımı varsa diyaloğu devralır
      fb();
    },

    accept(game, questId) {
      const q = getQ(game, questId);
      if (!q || q.state !== 'available') return false;
      q.state = 'active';
      if (q.giver && game.quests.met) game.quests.met[q.giver] = true;
      emitQuest(game, q);
      audio('quest');
      toast(game, 'Yeni Görev: ' + q.title, 'quest');
      refresh(game);
      return true;
    },

    complete: complete,

    /** Aktif ('active' | 'ready') görevlerin yeni dizisi */
    active(game) {
      const out = [];
      const Q = game && game.quests;
      if (!Q) return out;
      for (let i = 0; i < Q.list.length; i++) {
        const s = Q.list[i].state;
        if (s === 'active' || s === 'ready') out.push(Q.list[i]);
      }
      return out;
    },

    get(game, id) { return getQ(game, id); },

    /** NPC başı işareti: '!' (görev var), '?' (teslim hazır), null */
    markerFor(game, npcId) {
      const Q = game && game.quests;
      if (!Q) return null;
      for (let i = 0; i < Q.list.length; i++) {
        const q = Q.list[i];
        if (q.giver !== npcId) continue;
        if (q.state === 'available') return '!';
        if (q.state === 'ready') return '?';
      }
      return null;
    },
  };

  LV.Quests = Quests;
})();

/* Savaş: kılıç saldırısı, hasar uygulama, hit-stop, kamera sarsıntısı, altın düşürme (Coin).
   Sözleşme: CONTRACT.md -> LV.Combat */
(function () {
  'use strict';
  const U = LV.U, TAU = U.TAU;
  const EMPTY = Object.freeze({});

  /* ---------------- yardımcılar ---------------- */
  function sfx(name, x, y) {
    const A = LV.Audio;
    if (!A || typeof A.play !== 'function') return;
    try { A.play(name, x === undefined ? undefined : { x, y }); } catch (err) { console.error('[Combat ses]', err); }
  }
  function emit(game, name, data) { if (game && game.events) game.events.emit(name, data); }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function isLiving(e) { return e.kind === 'actor' || e.kind === 'mount'; }
  function onScreen(game, x, y, m) {
    const c = game.camera;
    if (!c) return true;
    return x > c.x - m && x < c.x + c.w + m && y > c.y - m && y < c.y + c.h + m;
  }
  function callHook(e, name, game, info) {
    const fn = e[name];
    if (typeof fn !== 'function') return;
    try { fn.call(e, game, info); } catch (err) { console.error('[Combat ' + name + ']', err); }
  }

  // Tahsissiz parçacık üretimi: tek bir seçenek nesnesi tekrar kullanılır (Particles.spawn alanları kopyalar)
  const PO = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0.6, size: 3, size1: 0, color: '#fff', drag: 2, gravity: 0, glow: false, shape: 0 };
  function part(game, x, y, z, vx, vy, vz, life, size, size1, color, drag, gravity, glow, shape) {
    if (!game.particles) return;
    PO.x = x; PO.y = y; PO.z = z; PO.vx = vx; PO.vy = vy; PO.vz = vz;
    PO.life = life; PO.size = size; PO.size1 = size1; PO.color = color;
    PO.drag = drag; PO.gravity = gravity; PO.glow = glow; PO.shape = shape;
    LV.Particles.spawn(game, PO);
  }

  // İç içe ızgara sorguları için derinlikli tampon yığını
  const BUFS = []; let bufDepth = 0;
  function acquire() { if (!BUFS[bufDepth]) BUFS[bufDepth] = []; return BUFS[bufDepth++]; }
  function release() { bufDepth--; BUFS[bufDepth].length = 0; }

  const MAT_WOOD = { barricade: 1, barrel: 1, cart: 1, hay: 1, bush: 1 };
  const MAT_STONE = { rock: 1, obelisk: 1, starStone: 1 };
  const GOLD = { bandit: [8, 20], banditLeader: [60, 60], villager: [2, 6], guard: [5, 10] };
  const BLOOD = ['#5e0909', '#7a0f0f', '#8f1616'];
  const SPLINTER = ['#8a6238', '#b48a52', '#6b4a28'];

  /* ---------------- Kılıç yayı efektleri ---------------- */
  const SLASH_MAX = 16, SWEEP = 0.1;
  const slashes = [];
  for (let i = 0; i < SLASH_MAX; i++) slashes.push({ alive: false, owner: null, x: 0, y: 0, ang: 0, arc: 2, range: 58, dir: 1, t: 0, dur: 0.24 });

  function addSlash(owner, ang, arc, range) {
    let s = null;
    for (let i = 0; i < SLASH_MAX; i++) if (!slashes[i].alive) { s = slashes[i]; break; }
    if (!s) { // en yaşlıyı kullan
      s = slashes[0];
      for (let i = 1; i < SLASH_MAX; i++) if (slashes[i].t > s.t) s = slashes[i];
    }
    owner._swingDir = owner._swingDir === 1 ? -1 : 1;
    s.alive = true; s.owner = owner; s.x = owner.x; s.y = owner.y - (owner.z || 0);
    s.ang = ang; s.arc = arc; s.range = range; s.dir = owner._swingDir; s.t = 0; s.dur = 0.24;
  }

  // Hilal çiziminde kullanılan nokta tamponları (tahsissiz)
  const SN = 14;
  const OX = new Float32Array(SN + 1), OY = new Float32Array(SN + 1), IX = new Float32Array(SN + 1), IY = new Float32Array(SN + 1);

  function drawSlash(ctx, s) {
    const k = s.t / s.dur;
    const sp = Math.min(1, s.t / SWEEP);
    const ease = 1 - (1 - sp) * (1 - sp) * (1 - sp);
    const arc = s.arc * 1.08;
    const start = s.ang - s.dir * arc / 2;
    const headOff = arc * ease;
    const fadeK = U.clamp((k - 0.42) / 0.58, 0, 1);
    const tailOff = Math.max(0, headOff - arc * 0.85) + (headOff - Math.max(0, headOff - arc * 0.85)) * fadeK;
    const span = headOff - tailOff;
    if (span <= 0.01) return;
    const R = s.range * 0.95, maxTh = s.range * 0.34;
    const cx = s.x, cy = s.y - 4;
    for (let i = 0; i <= SN; i++) {
      const u = i / SN;
      const a = start + s.dir * (tailOff + span * u);
      const ca = Math.cos(a), sa = Math.sin(a);
      const th = 1 + maxTh * Math.pow(u, 1.4) * (1 - fadeK * 0.5);
      OX[i] = cx + ca * R; OY[i] = cy + sa * R * 0.92;
      IX[i] = cx + ca * (R - th); IY[i] = cy + sa * (R - th) * 0.92;
    }
    const alpha = 1 - fadeK;
    // gövde: gümüş-beyaz hilal
    ctx.globalAlpha = 0.5 * alpha;
    ctx.fillStyle = '#dfe8f6';
    ctx.beginPath();
    ctx.moveTo(OX[0], OY[0]);
    for (let i = 1; i <= SN; i++) ctx.lineTo(OX[i], OY[i]);
    for (let i = SN; i >= 0; i--) ctx.lineTo(IX[i], IY[i]);
    ctx.closePath();
    ctx.fill();
    // parlak kesici kenar
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.85 * alpha;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const from = (SN * 0.35) | 0;
    ctx.moveTo(OX[from], OY[from]);
    for (let i = from + 1; i <= SN; i++) ctx.lineTo(OX[i], OY[i]);
    ctx.stroke();
    // uçta küçük parıltı
    if (k < 0.5) {
      ctx.globalAlpha = 0.7 * (1 - k * 2);
      ctx.fillStyle = '#eaf4ff';
      ctx.beginPath(); ctx.arc(OX[SN], OY[SN], 3.2, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ---------------- İsabet efektleri ---------------- */
  function hitFx(game, e, x, y, nx, ny) {
    if (!onScreen(game, x, y, 80)) return;
    const mat = MAT_STONE[e.type] ? 2 : MAT_WOOD[e.type] ? 1 : isLiving(e) ? 0 : 2;
    const base = Math.atan2(ny, nx);
    const sparks = mat === 2 ? 8 : mat === 1 ? 2 : 3;
    for (let i = 0; i < sparks; i++) {
      const a = base + Math.PI + (Math.random() - 0.5) * 2.4;
      const s = 150 + Math.random() * 170;
      part(game, x, y, 0, Math.cos(a) * s, Math.sin(a) * s, 0, 0.16 + Math.random() * 0.14, 1.8, 0.2, i & 1 ? '#fff1c2' : '#ffe08a', 6, 0, true, 0);
    }
    if (mat === 1) {
      for (let i = 0; i < 6; i++) {
        const a = base + (Math.random() - 0.5) * 1.8;
        const s = 80 + Math.random() * 140;
        part(game, x, y + 6, 6, Math.cos(a) * s, Math.sin(a) * s, 80 + Math.random() * 90, 0.55 + Math.random() * 0.3, 2.2, 1, SPLINTER[i % 3], 2, 520, false, 1);
      }
    } else if (mat === 2) {
      for (let i = 0; i < 4; i++) {
        const a = base + (Math.random() - 0.5) * 2;
        const s = 50 + Math.random() * 90;
        part(game, x, y + 6, 4, Math.cos(a) * s, Math.sin(a) * s, 60 + Math.random() * 80, 0.5, 1.8, 0.8, '#8d8a86', 2, 480, false, 1);
      }
    }
  }

  function bloodFx(game, t, kx, ky) {
    if (!onScreen(game, t.x, t.y, 80)) return;
    const l = Math.hypot(kx, ky);
    const base = l > 0.01 ? Math.atan2(ky, kx) : Math.random() * TAU;
    const n = 3 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const a = base + (Math.random() - 0.5) * 1.6;
      const s = 40 + Math.random() * 90;
      part(game, t.x, t.y, 10 + Math.random() * 6, Math.cos(a) * s, Math.sin(a) * s, 40 + Math.random() * 70,
        0.45 + Math.random() * 0.35, 2.2, 1, BLOOD[i % 3], 2.5, 420, false, 0);
    }
  }

  /* ---------------- Altın (Coin) ---------------- */
  class Coin extends LV.Entity {
    constructor(x, y, value) {
      super(x, y, { r: 5, mass: 0.2, type: 'coin', kind: 'pickup', solid: false, collideMode: 'fly', friction: 2.4, team: 'neutral', name: 'Altın' });
      this.value = Math.max(1, value | 0);
      this.age = 0;
      const a = Math.random() * TAU, s = 45 + Math.random() * 95;
      this.vx = Math.cos(a) * s; this.vy = Math.sin(a) * s;
      this.z = 6; this.vz = 150 + Math.random() * 120;
      this.spin = Math.random() * TAU;
      this.spinRate = 6 + Math.random() * 5;
      this.sparkle = Math.random() * 1.6;
      this.sortBias = -3;
    }

    update(dt, game) {
      this.age += dt;
      this.tickTimers(dt);
      if (this.age > 60) { this.remove = true; return; }
      // dikey zıplama
      if (this.z > 0 || this.vz !== 0) {
        this.vz -= 640 * dt;
        this.z += this.vz * dt;
        if (this.z <= 0) {
          this.z = 0;
          if (this.vz < -70) this.vz = -this.vz * 0.42; else this.vz = 0;
        }
      }
      this.spin += dt * this.spinRate * (this.z > 0 ? 1.7 : 1);

      // oyuncuya mıknatıslanma
      const p = game.player;
      if (p && !p.dead && this.age > 0.4) {
        const body = p.mount || p;
        const dx = body.x - this.x, dy = body.y - this.y;
        const d = Math.hypot(dx, dy);
        if (d < Math.max(16, (body.r || 11) + 5)) { this.collect(game, p); return; }
        if (d < 110) {
          const pull = 180 + (1 - d / 110) * 520;
          this.vx = U.damp(this.vx, (dx / d) * pull, 12, dt);
          this.vy = U.damp(this.vy, (dy / d) * pull, 12, dt);
          LV.Physics.move(game, this, dt, 0);
          return;
        }
      }
      LV.Physics.integrate(game, this, dt, 0.4);
    }

    collect(game, p) {
      this.remove = true;
      p.gold = (p.gold || 0) + this.value;
      sfx('coin', this.x, this.y);
      if (game.particles) {
        LV.Particles.text(game, this.x, this.y - 8, '+' + this.value, '#ffd75e', 14);
        for (let i = 0; i < 5; i++) {
          const a = Math.random() * TAU, s = 40 + Math.random() * 60;
          part(game, this.x, this.y, 6, Math.cos(a) * s, Math.sin(a) * s, 40, 0.35, 1.8, 0, '#ffe58a', 4, 0, true, 0);
        }
      }
      emit(game, 'gold', { amount: this.value });
    }

    draw(ctx, game) {
      if (this.age > 55 && (((this.age * 8) | 0) & 1)) return; // kaybolmadan önce yanıp söner
      const x = this.x, z = this.z;
      // gölge
      const sh = 1 - Math.min(z, 40) / 70;
      ctx.globalAlpha = 0.3 * sh;
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(x, this.y + 2, 4.2 * sh, 2 * sh, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      const y = this.y - z - 3;
      const c = Math.cos(this.spin);
      const w = Math.max(0.9, Math.abs(c) * 4.6);
      ctx.fillStyle = '#7d5010';
      ctx.beginPath(); ctx.ellipse(x, y + 0.6, w + 0.9, 5.1, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = c > 0 ? '#ffd24a' : '#e6ad2e';
      ctx.beginPath(); ctx.ellipse(x, y, w, 4.5, 0, 0, TAU); ctx.fill();
      if (w > 2) {
        ctx.fillStyle = '#b37a18';
        ctx.fillRect(x - w * 0.25, y - 1.5, w * 0.5, 3);
        ctx.fillStyle = '#fff6c8';
        ctx.beginPath(); ctx.ellipse(x - w * 0.35, y - 1.6, w * 0.28, 1.3, 0, 0, TAU); ctx.fill();
      }
      // parıltı (dört köşeli yıldız)
      const ph = (game.t * 0.9 + this.sparkle) % 1.6;
      if (ph < 0.28) {
        const s = Math.sin((ph / 0.28) * Math.PI) * 4;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#fffbe0';
        ctx.fillRect(x + 1.5 - s, y - 2.5, s * 2, 1);
        ctx.fillRect(x + 1, y - 2 - s, 1, s * 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  /* ---------------- Hazırlık göstergeleri (P2.1) ----------------
     Yalnızca oyuncuya yönelen saldırılar için. Yerde ince çerçeve + içten dolan soluk alan:
     danger 0 = sarı (bloklanır/savuşturulur), 1 = turuncu (ağır: bloğu kırar ya da çok yorar), 2 = kızıl (bloklanamaz: kaç). */
  const TG_MAX = 20, TG_COL = ['255,208,96', '255,150,58', '255,64,44'];
  const tgs = [];
  for (let i = 0; i < TG_MAX; i++) tgs.push({ alive: false, owner: null, shape: 'arc', x: 0, y: 0, ang: 0, range: 50, arc: 1.6, w: 26, t: 0, total: 1, danger: 0, follow: true, track: false });

  function drawTelegraph(ctx, g, game) {
    const p = U.clamp(1 - g.t / g.total, 0, 1), col = TG_COL[g.danger] || TG_COL[0];
    // kızıl: kalın, titreşen çerçeve (gündüz toprakta da okunur); sarı/turuncu: ince, sade
    const red = g.danger === 2, pulse = red ? 0.7 + 0.3 * Math.sin(game.t * 22) : 1;
    ctx.lineWidth = red ? 2.8 : 1.5;
    ctx.strokeStyle = 'rgba(' + col + ',' + ((red ? 0.9 : 0.6) * pulse).toFixed(3) + ')';
    ctx.fillStyle = 'rgba(' + col + ',' + ((red ? 0.14 : 0.1) + (red ? 0.22 : 0.16) * p).toFixed(3) + ')';
    if (g.shape === 'circle') {
      ctx.beginPath(); ctx.arc(g.x, g.y, g.range, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(g.x, g.y, g.range * p, 0, TAU); ctx.fill();
    } else if (g.shape === 'line') {
      ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.ang);
      ctx.strokeRect(0, -g.w / 2, g.range, g.w);
      ctx.fillRect(0, -g.w / 2, g.range * p, g.w);
      ctx.restore();
    } else {
      const a0 = g.ang - g.arc / 2, a1 = g.ang + g.arc / 2;
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.arc(g.x, g.y, g.range, a0, a1); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(g.x, g.y); ctx.arc(g.x, g.y, Math.max(2, g.range * p), a0, a1); ctx.closePath(); ctx.fill();
    }
  }

  /* ---------------- Saldırı jetonları (P2.1) ----------------
     Oyuncuya aynı anda en çok MELEE yakın dövüşçü ve RANGED okçu hazırlık yapar; okunur kalabalık dövüş.
     Jeton sahibi ölünce / silinince / sersemleyince / süresi dolunca / oyuncu ölünce otomatik bırakılır. */
  const TOKEN_CAP = { melee: 2, ranged: 2 };
  const tokens = [];   // {e, kind, t}
  function tokenValid(h, game) {
    const e = h.e, p = game.player;
    return h.t > 0 && e && !e.dead && !e.remove && !(e.stun > 0.12) && p && !p.dead;
  }

  /* ---------------- Oklar (P2.1) ----------------
     Havuzlu mermiler; her adım ≤8 px ilerler (sürtünmesiz tünelleme yok). Duvar/ağaç (world.blocksProjectile) ve katı nesnelere saplanır. */
  const AR_MAX = 24, AR_STEP = 8;
  const arrows = [];
  for (let i = 0; i < AR_MAX; i++) arrows.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, owner: null, dmg: 0, t: 0, stuck: 0 });

  function arrowTarget(e) {
    if (e.kind === 'mount') return e.rider || null;     // atlıyı vurur; boş binek geçirir
    return e;
  }
  function stepArrow(game, a, dt) {
    const sp = Math.hypot(a.vx, a.vy) || 1, dist = sp * dt;
    const n = Math.max(1, Math.ceil(dist / AR_STEP)), sx = a.vx * dt / n, sy = a.vy * dt / n;
    const w = game.world, ts = LV.CFG.TILE;
    for (let s = 0; s < n; s++) {
      a.x += sx; a.y += sy;
      if (w && w.blocksProjectile(Math.floor(a.x / ts), Math.floor(a.y / ts))) { a.stuck = 1.4; a.vx *= 0.001; a.vy *= 0.001; return; }
      if (!game.grid) continue;
      const buf = acquire();
      let done = false;
      try {
        game.grid.query(a.x, a.y, 26, buf);
        for (let i = 0; i < buf.length && !done; i++) {
          const e = buf[i];
          if (e === a.owner || e.remove || e.dead || e.lifted || e.kind === 'pickup' || (e.z || 0) > 30) continue;
          const d2 = (e.x - a.x) * (e.x - a.x) + (e.y - a.y) * (e.y - a.y), rr = e.r + 2;
          if (d2 > rr * rr) continue;
          if (e.kind === 'prop') { if (e.solid) { a.stuck = 1.2; a.vx *= 0.001; a.vy *= 0.001; done = true; } continue; }
          const tgt = arrowTarget(e);
          if (!tgt || tgt === a.owner || tgt.dead || Combat.isFriendly(a.owner, tgt)) continue;
          const own = a.owner;
          Combat.applyDamage(game, tgt, a.dmg, { source: own, kind: 'arrow', kx: a.vx / sp * 150, ky: a.vy / sp * 150, arrow: a });
          if (a.owner !== own) { done = true; break; }          // savuşturuldu: ok geri döndü, uçmaya devam
          a.alive = false; done = true;
        }
      } finally { release(); }
      if (done) return;
    }
  }
  function drawArrow(ctx, a) {
    const ang = Math.atan2(a.vy, a.vx), c = Math.cos(ang), s = Math.sin(ang);
    if (a.stuck > 0) ctx.globalAlpha = Math.min(1, a.stuck / 0.4);
    const tx = a.x - c * 15, ty = a.y - s * 15;
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(tx, ty - 6); ctx.lineTo(a.x, a.y - 6); ctx.stroke();
    ctx.fillStyle = '#cfd3da'; ctx.beginPath(); ctx.arc(a.x, a.y - 6, 1.6, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#e8e0d0'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(tx + s * 2.5, ty - 6 - c * 2.5); ctx.lineTo(tx + c * 4, ty - 6 + s * 4); ctx.lineTo(tx - s * 2.5, ty - 6 + c * 2.5); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /* ---------------- Blok / savuşturma efekti ---------------- */
  function guardFx(game, x, y, ang, kind) {
    if (!onScreen(game, x, y, 80)) return;
    const n = kind === 'parry' ? 9 : kind === 'break' ? 6 : 4;
    const col = kind === 'parry' ? '#fff3b0' : kind === 'break' ? '#ff9a6a' : '#e8eef8';
    for (let i = 0; i < n; i++) {
      const a = ang + Math.PI + (Math.random() - 0.5) * 2.2, s = 120 + Math.random() * 160;
      part(game, x, y, 8, Math.cos(a) * s, Math.sin(a) * s, 0, 0.18 + Math.random() * 0.12, 2, 0.2, col, 6, 0, true, 0);
    }
    if (kind === 'parry') part(game, x, y, 8, 0, 0, 0, 0.22, 6, 26, 'rgba(255,236,160,0.55)', 0, 0, true, 0);
  }

  /* ---------------- Combat API ---------------- */
  const Combat = {
    Coin,

    init(game) {
      for (let i = 0; i < SLASH_MAX; i++) { slashes[i].alive = false; slashes[i].owner = null; }
      for (let i = 0; i < TG_MAX; i++) { tgs[i].alive = false; tgs[i].owner = null; }
      for (let i = 0; i < AR_MAX; i++) { arrows[i].alive = false; arrows[i].owner = null; }
      tokens.length = 0;
    },

    update(game, dt) {
      for (let i = 0; i < SLASH_MAX; i++) {
        const s = slashes[i];
        if (!s.alive) continue;
        s.t += dt;
        const o = s.owner;
        if (o && !o.remove) { s.x = o.x; s.y = o.y - (o.z || 0); }
        if (s.t >= s.dur) { s.alive = false; s.owner = null; }
      }
      for (let i = 0; i < TG_MAX; i++) {
        const g = tgs[i];
        if (!g.alive) continue;
        const o = g.owner;
        g.t -= dt;
        if (g.t <= 0 || !o || o.dead || o.remove || o.stun > 0.12) { g.alive = false; g.owner = null; continue; }
        if (g.follow) { g.x = o.x; g.y = o.y; }
        if (g.track) g.ang = o.angle;
      }
      for (let i = tokens.length - 1; i >= 0; i--) {
        const h = tokens[i];
        h.t -= dt;
        if (!tokenValid(h, game)) tokens.splice(i, 1);
      }
      for (let i = 0; i < AR_MAX; i++) {
        const a = arrows[i];
        if (!a.alive) continue;
        if (a.stuck > 0) { a.stuck -= dt; if (a.stuck <= 0) { a.alive = false; a.owner = null; } continue; }
        a.t += dt;
        if (a.t > 1.5) { a.alive = false; a.owner = null; continue; }
        stepArrow(game, a, dt);
      }
    },

    /** Hazırlık göstergesi başlat (yalnızca oyuncuya yönelen saldırılar). o: {shape, range, arc, w, t, danger, ang, x, y, follow, track} */
    telegraph(game, owner, o) {
      let g = null;
      for (let i = 0; i < TG_MAX; i++) if (!tgs[i].alive) { g = tgs[i]; break; }
      if (!g) return null;
      g.alive = true; g.owner = owner; g.shape = o.shape || 'arc';
      g.x = o.x !== undefined ? o.x : owner.x; g.y = o.y !== undefined ? o.y : owner.y;
      g.ang = o.ang !== undefined ? o.ang : owner.angle || 0;
      g.range = o.range || 50; g.arc = o.arc || 1.6; g.w = o.w || 26;
      g.total = g.t = Math.max(0.05, o.t || 0.3); g.danger = o.danger | 0;
      g.follow = o.follow !== false; g.track = !!o.track;
      return g;
    },
    clearTelegraph(owner) { for (let i = 0; i < TG_MAX; i++) if (tgs[i].alive && tgs[i].owner === owner) { tgs[i].alive = false; tgs[i].owner = null; } },
    telegraphs() { let n = 0; for (let i = 0; i < TG_MAX; i++) if (tgs[i].alive) n++; return n; },
    telegraphOf(owner) { for (let i = 0; i < TG_MAX; i++) if (tgs[i].alive && tgs[i].owner === owner) return tgs[i]; return null; },

    /** Saldırı jetonu al/yenile. kind 'melee'|'ranged'; force: sınırı yok say (lider). */
    token(game, e, kind, ttl, force) {
      kind = kind || 'melee';
      let n = 0;
      for (let i = 0; i < tokens.length; i++) {
        const h = tokens[i];
        if (h.e === e) { h.t = Math.max(h.t, ttl || 1.2); return true; }
        if (h.kind === kind && tokenValid(h, game)) n++;
      }
      if (!force && n >= (TOKEN_CAP[kind] || 2)) return false;
      tokens.push({ e, kind, t: ttl || 1.2 });
      return true;
    },
    releaseToken(e) { for (let i = tokens.length - 1; i >= 0; i--) if (tokens[i].e === e) tokens.splice(i, 1); },
    tokens(kind) { let n = 0; for (const h of tokens) if (!kind || h.kind === kind) n++; return n; },
    hasToken(e) { for (const h of tokens) if (h.e === e) return true; return false; },

    /** Ok fırlat. o: {speed, dmg}. Havuz doluysa false. */
    fireArrow(game, owner, angle, o) {
      let a = null;
      for (let i = 0; i < AR_MAX; i++) if (!arrows[i].alive) { a = arrows[i]; break; }
      if (!a) return false;
      const sp = (o && o.speed) || 470;
      a.alive = true; a.owner = owner; a.dmg = (o && o.dmg) || 7; a.t = 0; a.stuck = 0;
      a.x = owner.x + Math.cos(angle) * (owner.r + 6); a.y = owner.y + Math.sin(angle) * (owner.r + 6);
      a.vx = Math.cos(angle) * sp; a.vy = Math.sin(angle) * sp;
      sfx('throw', owner.x, owner.y);
      return true;
    },
    /** Savuşturulan oku geri çevir: yeni sahibi savuşturan, hasar ×1,5. */
    reflectArrow(a, by) {
      if (!a || !a.alive) return;
      a.owner = by; a.vx = -a.vx * 1.1; a.vy = -a.vy * 1.1; a.dmg *= 1.5; a.t = 0;
    },
    arrows() { let n = 0; for (let i = 0; i < AR_MAX; i++) if (arrows[i].alive && arrows[i].stuck <= 0) n++; return n; },
    arrowList() { return arrows; },
    guardFx,

    draw(ctx, game) {
      ctx.save();
      for (let i = 0; i < TG_MAX; i++) {
        const g = tgs[i];
        if (g.alive && onScreen(game, g.x, g.y, g.range + 40)) drawTelegraph(ctx, g, game);
      }
      for (let i = 0; i < AR_MAX; i++) if (arrows[i].alive && onScreen(game, arrows[i].x, arrows[i].y, 30)) drawArrow(ctx, arrows[i]);
      for (let i = 0; i < SLASH_MAX; i++) {
        const s = slashes[i];
        if (!s.alive || !onScreen(game, s.x, s.y, s.range + 40)) continue;
        drawSlash(ctx, s);
      }
      ctx.restore();
    },

    isFriendly(a, b) {
      if (!a || !b) return false;
      if (a === b) return true;
      const ta = a.team, tb = b.team;
      if (!ta || !tb || ta === 'neutral' || tb === 'neutral') return false;
      if (ta === tb) return true;
      return (ta === 'guard' && tb === 'town') || (ta === 'town' && tb === 'guard');
    },

    hitstop(game, t) {
      if (!game) return;
      game.hitstop = Math.min(0.12, Math.max(game.hitstop || 0, t));
    },

    shake(game, amount) {
      if (!game || !game.camera) return;
      game.camera.shake = Math.max(game.camera.shake || 0, amount);
    },

    /** Kılıç savuruşu: yay içindeki uygun hedeflere hasar/itki. Dönüş: vurulan varlık sayısı. */
    swordAttack(game, attacker, angle, opts) {
      if (!game || !attacker || attacker.dead) return 0;
      const P = LV.CFG.PLAYER, o = opts || EMPTY;
      const baseDmg = num(o.damage, num(attacker.swordDamage, P.swordDamage));
      const range = num(o.range, num(attacker.swordRange, P.swordRange));
      const arc = num(o.arc, num(attacker.swordArc, P.swordArc));
      const knock = num(o.knock, num(attacker.swordKnock, P.swordKnock));
      angle = num(angle, attacker.angle || 0);
      const isPlayer = attacker === game.player;

      addSlash(attacker, angle, arc, range);
      sfx('swing', attacker.x, attacker.y);
      if (!game.grid) return 0;

      const ax = attacker.x, ay = attacker.y;
      const mount = attacker.mount || null;
      let hits = 0, kills = 0, hitPlayer = false;
      const buf = acquire();
      try {
        game.grid.query(ax, ay, range + 40, buf);
        for (let i = 0; i < buf.length; i++) {
          const e = buf[i];
          if (e === attacker || e === mount || e.remove || e.dead || e.lifted) continue;
          if (e.kind === 'pickup' || e.rider === attacker) continue;
          if (Combat.isFriendly(attacker, e)) continue;
          if ((e.z || 0) > 30) continue;
          const dx = e.x - ax, dy = e.y - ay;
          const d = Math.hypot(dx, dy);
          if (d - e.r > range) continue;
          const a = Math.atan2(dy, dx);
          const tol = d > 1 ? Math.atan2(e.r, d) * 0.6 : Math.PI;
          if (Math.abs(U.angleDiff(angle, a)) > arc / 2 + tol && d > (attacker.r || 11) + e.r + 2) continue;
          const nx = d > 0.001 ? dx / d : Math.cos(angle), ny = d > 0.001 ? dy / d : Math.sin(angle);
          const ix = e.x - nx * e.r * 0.7, iy = e.y - ny * e.r * 0.7 - (e.z || 0) - 6;
          if (e.hp > 0) {
            const crit = Math.random() < 0.1;
            let dmg = baseDmg * (0.85 + Math.random() * 0.3);
            if (crit) dmg *= 1.6;
            const kk = knock * (crit ? 1.25 : 1);
            const ok = Combat.applyDamage(game, e, dmg, { source: attacker, kind: o.kind || 'slash', kx: nx * kk, ky: ny * kk, crit,
              heavy: !!o.heavy, guardBreak: !!o.guardBreak, unblockable: !!o.unblockable });
            if (ok) {
              hits++;
              if (e.dead) kills++;
              if (e === game.player) hitPlayer = true;
              hitFx(game, e, ix, iy, nx, ny);
            }
          } else if (!e.static && e.kind === 'prop') {
            LV.Physics.impulse(e, nx * knock * 0.8, ny * knock * 0.8);
            hits++;
            hitFx(game, e, ix, iy, nx, ny);
          }
        }
      } finally { release(); }

      if (hits > 0) {
        sfx('hit', ax + Math.cos(angle) * range * 0.6, ay + Math.sin(angle) * range * 0.6);
        if (isPlayer || hitPlayer) {
          Combat.hitstop(game, kills > 0 ? 0.08 : 0.045);
          Combat.shake(game, kills > 0 ? 6 : Math.min(5, 3 + (hits - 1)));
        }
      }
      return hits;
    },

    /** Hasar uygular. invuln/hp yoksa false. */
    applyDamage(game, target, amount, info) {
      if (!game || !target || target.dead || target.remove) return false;
      if (!(target.hp > 0)) return false;
      if (target.invuln > 0) return false;
      amount = +amount;
      if (!(amount > 0)) return false;
      const inf = info || EMPTY;
      const kind = inf.kind || 'slash';
      const source = inf.source || null;
      const isPlayer = target === game.player;
      const living = isLiving(target);
      const kx = num(inf.kx, 0), ky = num(inf.ky, 0);
      // direnç (yetenek / ileride zırh): target.mods.resist[kind] 0..1
      const rs = target.mods && target.mods.resist;
      if (rs && rs[kind] > 0) amount *= 1 - Math.min(0.9, rs[kind]);
      // savunma (P2.1): blok / savuşturma / kalkan. defend → çarpan; ≤0 = tamamen karşılandı (efekti defend çizer)
      let guarded = false;
      if (typeof target.defend === 'function') {
        let mul = 1;
        try { mul = target.defend(game, amount, inf); } catch (err) { console.error('[Combat defend]', err); }
        if (!(mul > 0)) return false;
        if (mul < 1) { amount *= mul; guarded = true; }
      }

      target.hp -= amount;
      target.hurtTimer = Math.max(target.hurtTimer || 0, 0.14);
      if ((kx || ky) && !target.lifted && LV.Physics) LV.Physics.impulse(target, guarded ? kx * 0.4 : kx, guarded ? ky * 0.4 : ky);
      if (living && kind !== 'fire' && !guarded) {
        const st = isPlayer ? 0.1 : Math.min(0.35, 0.1 + Math.hypot(kx, ky) / 2400);
        target.stun = Math.max(target.stun || 0, st);
      }

      // hasar sayısı
      if (game.particles) {
        const shown = Math.max(1, Math.round(amount));
        let col = '#ffffff', size = 15;
        if (isPlayer) { col = '#ff4b3e'; size = 16; }
        else if (inf.crit) { col = '#ffd84a'; size = 19; }
        else if (kind === 'fire') { col = '#ffa64a'; size = 13; }
        else if (kind === 'blast') { col = '#ffe7b8'; size = 17; }
        LV.Particles.text(game, target.x, target.y - (target.z || 0) - target.r, inf.crit ? shown + '!' : String(shown), col, size);
        if (living && kind !== 'fire' && !guarded) bloodFx(game, target, kx, ky);
      }

      if (isPlayer) {
        if (kind !== 'fire') {
          target.invuln = Math.max(target.invuln || 0, 0.35);
          Combat.shake(game, 4 + Math.min(5, amount * 0.12));
          Combat.hitstop(game, 0.035);
        } else {
          Combat.shake(game, 1.5);
        }
        sfx('hurt', target.x, target.y);
      }

      if (living) emit(game, 'damage', { target, amount, source, kind });
      callHook(target, 'onHurt', game, inf);

      if (target.hp <= 0 && !target.dead) {
        target.hp = 0;
        target.dead = true;
        target.solid = false;
        callHook(target, 'onDeath', game, inf);
        if (living) {
          emit(game, 'kill', { target, source, kind });
          sfx('death', target.x, target.y);
          if (!isPlayer) {
            let g = GOLD[target.type];
            if (!g && target.isLeader) g = GOLD.banditLeader;
            if (g && !target.reinforcement) {   // takviye muhafızlar altın düşürmez (sonsuz altın kasma)
              const pm = game.player && game.player.mods;   // Tüccar Mührü vb. (LV.Inventory → mods.goldFind)
              const gm = typeof target.goldMul === 'number' ? target.goldMul : 1;   // yeniden doğan haydutlar daha az (LV.Wildlife)
              Combat.dropGold(game, target.x, target.y, Math.round(U.rndi(g[0], g[1]) * gm * ((pm && pm.goldFind) || 1)));
            }
          }
        }
      }
      return true;
    },

    /** Saçılan, oyuncuya mıknatıslanan altın paraları. */
    dropGold(game, x, y, amount) {
      amount = Math.floor(+amount || 0);
      if (!game || amount <= 0) return;
      const n = Math.min(7, Math.max(1, Math.ceil(amount / 5)));
      const each = Math.max(1, Math.floor(amount / n));
      let left = amount;
      for (let i = 0; i < n && left > 0; i++) {
        const v = i === n - 1 ? left : Math.min(each, left);
        left -= v;
        game.add(new Coin(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6, v));
      }
    },
  };

  LV.Combat = Combat;
})();

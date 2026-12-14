/* Vadi'nin Yasası — Varlıklar (LV.Entities)
   Oyuncu, binekler (at / yük arabası), köylüler, muhafızlar, haydutlar ve görev NPC'leri.
   Tüm çizimler prosedürel; her varlık kendi yerel (dönmüş) koordinatında çizilir: +x = bakış yönü. */
(function () {
  'use strict';
  const CFG = LV.CFG, U = LV.U, TAU = Math.PI * 2;
  const qbuf = [];   // ızgara sorgu tamponu (yeniden kullanılır)

  /* ================================================================ güvenli modül erişimi */
  function isNight(game) {
    return !!(game && game.time && LV.Lighting && LV.Lighting.isNight && LV.Lighting.isNight(game));
  }
  function darkness(game) {
    if (!game || !game.time || !LV.Lighting || !LV.Lighting.darkness) return 0;
    const d = +LV.Lighting.darkness(game);
    return d > 0 ? d : 0;
  }
  function sfx(name, x, y) {
    if (!LV.Audio || !LV.Audio.play) return;
    if (x === undefined) LV.Audio.play(name); else LV.Audio.play(name, { x, y });
  }
  function emit(game, name, data) { if (game && game.events) game.events.emit(name, data); }
  /** Yetenek çarpanı (LV.Progression → e.mods[k]); yoksa d */
  function md(e, k, d) { const m = e && e.mods; return m && m[k] !== undefined ? m[k] : d; }
  function swordAttack(game, who, ang, opts) {
    return (LV.Combat && LV.Combat.swordAttack) ? (LV.Combat.swordAttack(game, who, ang, opts) || 0) : 0;
  }
  function applyDamage(game, target, amount, info) {
    return (LV.Combat && LV.Combat.applyDamage) ? LV.Combat.applyDamage(game, target, amount, info) : false;
  }
  function shake(game, amount) {
    if (LV.Combat && LV.Combat.shake) LV.Combat.shake(game, amount);
    else if (game && game.camera) game.camera.shake = Math.max(game.camera.shake || 0, amount);
  }
  function isCarrying(game) { return !!(LV.Elements && LV.Elements.isCarrying && LV.Elements.isCarrying(game)); }
  function wantedLevel(game) { return (game && game.wanted && game.wanted.level) || 0; }

  function solidPx(game, x, y) {
    const w = game.world, ts = CFG.TILE;
    return !w || w.isSolid(Math.floor(x / ts), Math.floor(y / ts));
  }
  function freeSpot(game, x, y, r) {
    const k = r * 0.8;
    return !solidPx(game, x, y) && !solidPx(game, x - k, y - k) && !solidPx(game, x + k, y - k) &&
      !solidPx(game, x - k, y + k) && !solidPx(game, x + k, y + k);
  }
  /* Toz bulutu parçacıkları (sıcak döngüde değil; olay anlarında) */
  function dust(game, x, y, n, spd, color) {
    if (!game.particles) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = spd * (0.3 + Math.random() * 0.7);
      LV.Particles.spawn(game, {
        x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 5,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6,
        life: 0.35 + Math.random() * 0.35, size: 2 + Math.random() * 1.5, size1: 5 + Math.random() * 3,
        color: color || '#a89270', drag: 4,
      });
    }
  }

  /* ================================================================ ortak AI: hedefe yönel */
  const STEER_OFFS = [0, 0.5236, -0.5236, 1.0472, -1.0472, 1.5708, -1.5708];
  /**
   * steerTo: hedefe doğru yumuşak hızlanma; önündeki ~28px katıysa ±30/60/90° alternatifleri dener.
   * stun>0 iken kontrol yok (yalnızca integrate). Varınca true döner.
   */
  function steerTo(game, e, tx, ty, speed, dt, accel) {
    if (e.stun > 0) { LV.Physics.integrate(game, e, dt, 0.2); return false; }
    const rate = accel || 10;
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
    let tvx = 0, tvy = 0;
    const arrived = d < 7;
    if (!arrived && speed > 0) {
      const base = Math.atan2(dy, dx);
      const look = Math.min(28, d + e.r * 0.5);
      const side = e._steerSide || 1;
      let a = base;
      for (let i = 0; i < STEER_OFFS.length; i++) {
        const o = STEER_OFFS[i] * side, ca = base + o;
        const c = Math.cos(ca), s = Math.sin(ca);
        if (!solidPx(game, e.x + c * look, e.y + s * look) && !solidPx(game, e.x + c * look * 0.5, e.y + s * look * 0.5)) {
          a = ca;
          if (i > 0) e._steerSide = o > 0 ? 1 : -1;
          break;
        }
      }
      const sp = speed * U.clamp(d / 30, 0.35, 1);
      tvx = Math.cos(a) * sp; tvy = Math.sin(a) * sp;
    }
    e.vx = U.damp(e.vx, tvx, rate, dt);
    e.vy = U.damp(e.vy, tvy, rate, dt);
    if (Math.abs(e.vx) < 0.3) e.vx = 0;
    if (Math.abs(e.vy) < 0.3) e.vy = 0;
    LV.Physics.move(game, e, dt, 0);
    if (e.vx * e.vx + e.vy * e.vy > 100) e.angle = U.lerpAngle(e.angle, Math.atan2(e.vy, e.vx), Math.min(1, dt * 10));
    return arrived;
  }

  /* ================================================================ çizim yardımcıları */
  const OUTLINE = 'rgba(18,12,6,0.55)';
  function ell(ctx, x, y, rx, ry, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill();
  }
  function ellO(ctx, x, y, rx, ry, color) {
    ell(ctx, x, y, rx, ry, color); ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1; ctx.stroke();
  }
  function circ(ctx, x, y, r, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  function circO(ctx, x, y, r, color) {
    circ(ctx, x, y, r, color); ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1; ctx.stroke();
  }
  function seg(ctx, x0, y0, x1, y1, color, w) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  function darker(hex, t) { return U.mixHex(hex, '#000000', t); }

  function drawFeet(ctx, phase, amt, color) {
    const s = Math.sin(phase) * 5 * amt;
    ell(ctx, s + 1, -4.2, 3.4, 2.3, color);
    ell(ctx, -s + 1, 4.2, 3.4, 2.3, color);
  }
  function drawSword(ctx, hx, hy, ang, len, blade) {
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
    seg(ctx, -4.5, 0, 0, 0, '#4a2e1a', 2.4);
    circ(ctx, -5, 0, 1.6, '#c9a14a');
    ctx.fillStyle = '#c9a14a'; ctx.fillRect(-0.6, -3.8, 2.2, 7.6);
    ctx.fillStyle = blade || '#dfe4ea';
    ctx.beginPath(); ctx.moveTo(1.6, -1.8); ctx.lineTo(len - 4, -1.3); ctx.lineTo(len, 0); ctx.lineTo(len - 4, 1.3); ctx.lineTo(1.6, 1.8);
    ctx.closePath(); ctx.fill();
    seg(ctx, 2.5, 0, len - 5, 0, 'rgba(110,120,132,0.9)', 0.7);
    ctx.restore();
  }
  function axeHead(ctx, len) {
    ctx.fillStyle = '#7f868e';
    ctx.beginPath(); ctx.moveTo(len - 7, 1); ctx.lineTo(len - 7, 3.5);
    ctx.quadraticCurveTo(len - 4, 11, len + 3, 9.5); ctx.quadraticCurveTo(len - 0.5, 5, len - 1, 1);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#dfe4e9'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(len - 4.5, 9.2); ctx.quadraticCurveTo(len - 1, 10.6, len + 3, 9.5); ctx.stroke();
  }
  function drawAxe(ctx, hx, hy, ang, len, double) {
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
    seg(ctx, -3, 0, len + 1, 0, '#5a3b22', 2.4);
    axeHead(ctx, len);
    if (double) { ctx.scale(1, -1); axeHead(ctx, len); }
    ctx.restore();
  }
  /* Arkaya savrulan pelerin (yerel koordinat) */
  function drawCloak(ctx, len, sway, color, edge, width) {
    const w = width || 8.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(2, -w);
    ctx.quadraticCurveTo(-5, -w - 2.5, -10 - len, -w * 0.72 + sway);
    ctx.lineTo(-12 - len, w * 0.72 + sway);
    ctx.quadraticCurveTo(-5, w + 2.5, 2, w);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2; ctx.stroke();
  }
  /* Genel ceset çizimi */
  function drawCorpse(ctx, e, body, head, s, legs) {
    ctx.save();
    ctx.globalAlpha = e.corpseAlpha();
    ctx.translate(e.x, e.y);
    const k = Math.min(1, e.deadT / 3);
    ell(ctx, 1, 2, (9 + 8 * k) * s, (5 + 5 * k) * s, 'rgba(85,8,8,0.42)');
    ctx.rotate(e.deathAngle);
    // P4.12/3 devrilme (yalnız çizim, 0,45 sn): dik duruştan yere yatar, küçük sekme ile oturur
    const f = Math.min(1, e.deadT / DEATH_FALL), ease = 1 - (1 - f) * (1 - f) * (1 - f);
    if (f < 1) { ctx.translate(-7 * (1 - ease), 0); ctx.scale(0.5 + 0.5 * ease, 1); }
    else if (e.deadT < DEATH_FALL + 0.18) { const b = Math.sin((e.deadT - DEATH_FALL) / 0.18 * Math.PI) * 0.06; ctx.scale(1 + b, 1 - b); }
    ctx.scale(s, s);
    ctx.lineCap = 'round';
    seg(ctx, -8, -3, -16, -6, legs || '#2e2219', 3.4);
    seg(ctx, -8, 3, -16, 4, legs || '#2e2219', 3.4);
    seg(ctx, 1, -5, 5, -11, body, 3);
    seg(ctx, 1, 5, 4, 11, body, 3);
    ellO(ctx, 0, 0, 10, 6, body);
    circO(ctx, 11, 0, 5, head);
    ctx.restore();
  }

  /* P4.12/3 vurulma tepkisi: yalnız çizim dönüşümü (konum/hız/çarpışma/zamanlama değişmez).
     Combat hedefe hurtTimer 0,14 yazar; 'damage' olayı darbe yönünü verir. Ölüyken uygulanmaz. */
  const HIT_T = 0.14, DEATH_FALL = 0.45;
  const TRAMPLE_MIN = 140;   // bineğin kendi yaklaşma hızı bunun üstündeyse ezilme (at, araba, erzak arabası ortak)
  function installHitFx(game, classes) {
    if (game && game.events && !game.events._hitFxOn) {
      game.events._hitFxOn = true;   // olay nesnesi başına bir dinleyici (yeni dünya yeni nesne kurarsa yeniden bağlanır)
      game.events.on('damage', (d) => {
        const t = d && d.target, s = d && d.source;
        if (t && !t.dead) t._hitA = s && s !== t ? Math.atan2(t.y - s.y, t.x - s.x) : (t._hitA || 0);
      });
    }
    for (const C of classes) {
      if (!C || !C.prototype || Object.prototype.hasOwnProperty.call(C.prototype, '_hitWrapped')) continue;
      const own = Object.prototype.hasOwnProperty.call(C.prototype, 'draw') ? C.prototype.draw : null;
      if (!own) continue;
      C.prototype._hitWrapped = true;
      C.prototype.draw = function (ctx, g) {
        const h = this.hurtTimer;
        if (!(h > 0) || this.dead || this.mount) return own.call(this, ctx, g);
        const k = Math.min(1, h / HIT_T), a = this._hitA || 0, push = 2.6 * k, sq = 0.1 * k;
        ctx.save();
        ctx.translate(this.x + Math.cos(a) * push, this.y + Math.sin(a) * push);
        ctx.scale(1 + sq, 1 - sq);
        ctx.translate(-this.x, -this.y);
        own.call(this, ctx, g);
        ctx.restore();
      };
    }
  }

  /* ================================================================ NPC taban sınıfı */
  const BURN_LINES = ['Yanıyorum!', 'Aaah! Ateş!', 'Su! Su!'];

  class NPC extends LV.Entity {
    constructor(x, y, o) {
      super(x, y, o);
      this.walkPhase = Math.random() * TAU;
      this.moveAmt = 0;
      this.deadT = 0;
      this.corpseLife = o.corpseLife || 10;
      this.home = { x, y };
      this.tgt = { x, y };
      this.waitT = 0;
      this.stuckT = 0;
      this.sayCD = 0;
      this.fleeX = x; this.fleeY = y; this.fleeT = 0;
      this.deathAngle = Math.random() * TAU;
    }
    animate(dt) {
      const sp = Math.hypot(this.vx, this.vy);
      this.walkPhase += sp * dt * 0.085;
      this.moveAmt = U.damp(this.moveAmt, U.clamp(sp / 70, 0, 1), 10, dt);
      return sp;
    }
    commonTimers(dt) {
      this.tickTimers(dt);
      if (this.sayCD > 0) this.sayCD -= dt;
    }
    updateCorpse(dt, game) {
      this.deadT += dt;
      this.light = null; this.interactLabel = null; this.solid = false;
      LV.Physics.integrate(game, this, dt, 0.1);
      if (this.deadT > this.corpseLife) this.remove = true;
    }
    corpseAlpha() { const f = this.corpseLife - this.deadT; return f < 1.5 ? Math.max(0, f / 1.5) : 1; }
    onDeath(game, info) {
      const s = info && info.source;
      this.deathAngle = s ? Math.atan2(this.y - s.y, this.x - s.x) : Math.random() * TAU;
      this.bubble = null; this.light = null;
    }
    /** Hareket ilerlemesi yoksa takılma süresi biriktirir. */
    stuckCheck(dt) {
      if (Math.abs(this.vx) + Math.abs(this.vy) < 10) this.stuckT += dt; else this.stuckT = 0;
      return this.stuckT > 1.4;
    }
    /** Yanarken panikle rastgele koşma. İşlendiyse true. */
    burnPanic(dt, game) {
      if (this.burning <= 0) return false;
      this.fleeT -= dt;
      if (this.fleeT <= 0) {
        this.fleeT = U.rnd(0.35, 0.7);
        const a = Math.random() * TAU;
        this.fleeX = this.x + Math.cos(a) * 120; this.fleeY = this.y + Math.sin(a) * 120;
      }
      if (this.sayCD <= 0) { this.say(U.choice(BURN_LINES), 1.2, '#ffb070'); this.sayCD = 2.6; }
      steerTo(game, this, this.fleeX, this.fleeY, 165, dt, 8);
      return true;
    }
    /** Yerinde dur (sürtünmeyle) */
    idle(dt, game) {
      this.vx = U.damp(this.vx, 0, 10, dt); this.vy = U.damp(this.vy, 0, 10, dt);
      if (this.vx !== 0 || this.vy !== 0) LV.Physics.move(game, this, dt, 0);
    }
  }

  /* ================================================================ OYUNCU */
  const P = CFG.PLAYER;
  /* Savunma (P2.1). Sağ tık basılı = blok (önden 130°). Bloğun ilk PARRY sn'si savuşturma penceresi;
     pencere yalnızca son kaldırıştan PARRY_CD sn sonra açılır (art arda tıklama ödüllenmez), başarılı savuşturma sıfırlar. */
  const BLOCK = { arc: 2.27, mul: 0.25, stCost: 1.1, raiseCost: 5, parry: 0.18, parryCD: 0.65, walk: 0.45,
    breakT: 0.9, breakMul: 0.6, riposte: 1.8, riposteT: 1.4, parryStun: 1.1, leaderStun: 0.6 };
  /** Savunma çarpanları tavanlı (yetenek × donanım birikmesi sınırlı) */
  function guardMod(e, k) {
    const v = md(e, k, 1);
    return k === 'parryWin' ? U.clamp(v, 0.6, 1.5) : k === 'blockCost' ? U.clamp(v, 0.5, 1.3) : U.clamp(v, 1, 1.5);
  }
  class Player extends LV.Entity {
    constructor(x, y) {
      super(x, y, { r: P.r, mass: 1, friction: 10, type: 'player', kind: 'actor', team: 'player', name: 'Gezgin', hp: P.hp });
      this.maxStamina = P.stamina; this.stamina = P.stamina;
      this.maxMana = P.mana; this.mana = P.mana;
      this.gold = 0;
      this.mount = null;
      this.swordDamage = P.swordDamage;
      this.fireballPower = 1;
      this.facing = 0;
      this.attackCD = 0; this.attackT = 0; this.attackDur = 0.24; this.combo = 0; this.comboT = 0;
      this.swingDir = 1; this.attackQueued = 0; this.heavy = false;
      this.dashT = 0; this.dashCD = 0; this.dashDX = 1; this.dashDY = 0;
      this.staminaDelay = 0;
      this.walkPhase = 0; this.moveAmt = 0;
      this.deadT = 0; this.deathAngle = 0;
      this.ghosts = [];
      for (let i = 0; i < 5; i++) this.ghosts.push({ x: 0, y: 0, a: 0, t: 0 });
      this.ghostI = 0; this.ghostTimer = 0;
      this.blocking = false; this.blockT = 0; this.parryT = 0; this.parryCD = 0; this.guardBreakT = 0; this.riposteT = 0;
      this.lantern = { radius: 62, color: [255, 196, 120], intensity: 0, flicker: 0.35 };
      this._dismount = { x: 0, y: 0, r: 0, dead: false, remove: false, interactLabel: 'İn' };
      this.sortBias = 0;
    }

    isBusy() { return this.dashT > 0 || !!this.mount || this.attackT > 0 || this.dead; }

    update(dt, game) {
      const I = LV.Input;
      this.tickTimers(dt);
      if (this.attackCD > 0) this.attackCD -= dt;
      if (this.attackT > 0) this.attackT -= dt;
      if (this.comboT > 0) this.comboT -= dt;
      if (this.dashCD > 0) this.dashCD -= dt;
      for (let i = 0; i < this.ghosts.length; i++) if (this.ghosts[i].t > 0) this.ghosts[i].t -= dt;

      // kemer feneri (gece hafif parlar)
      const dk = darkness(game);
      if (dk > 0.25) { this.lantern.intensity = 0.2 + 0.3 * dk; this.light = this.lantern; } else this.light = null;

      if (this.dead) {
        if (this.mount) this.dismount(game, true);
        this.deadT += dt;
        LV.Physics.integrate(game, this, dt, 0.1);
        game.interactTarget = null;
        return;
      }

      // dayanıklılık (gecikmeli) ve mana (sürekli) yenilenmesi
      if (this.staminaDelay > 0) this.staminaDelay -= dt;
      else this.stamina = Math.min(this.maxStamina, this.stamina + P.staminaRegen * md(this, 'staminaRegen', 1) * dt);
      this.mana = Math.min(this.maxMana, this.mana + P.manaRegen * md(this, 'manaRegen', 1) * dt);

      // fareye bakış
      const m = I.mouse, fx = m.wx - this.x, fy = m.wy - this.y;
      if (fx * fx + fy * fy > 9) this.facing = Math.atan2(fy, fx);

      if (this.parryCD > 0) this.parryCD -= dt;
      if (this.parryT > 0) this.parryT -= dt;
      if (this.guardBreakT > 0) this.guardBreakT -= dt;
      if (this.riposteT > 0) this.riposteT -= dt;
      if (this.mount) { this.blocking = false; this.parryT = 0; this.updateMounted(dt, game); return; }
      this.angle = this.facing;

      const ax = I.axis();
      const carrying = isCarrying(game);
      this.updateGuard(dt, game, I, carrying);

      // --- hareket
      if (this.dashT > 0) {
        this.dashT -= dt;
        const k = 0.55 + 0.45 * U.clamp(this.dashT / P.dashTime, 0, 1);
        this.vx = this.dashDX * P.dashSpeed * k; this.vy = this.dashDY * P.dashSpeed * k;
        this.ghostTimer -= dt;
        if (this.ghostTimer <= 0) {
          this.ghostTimer = 0.03;
          const g = this.ghosts[this.ghostI]; this.ghostI = (this.ghostI + 1) % this.ghosts.length;
          g.x = this.x; g.y = this.y; g.a = this.facing; g.t = 0.24;
        }
        LV.Physics.move(game, this, dt, 0);
        if (this.dashT <= 0) { this.vx *= 0.35; this.vy *= 0.35; }
      } else if (this.stun > 0) {
        LV.Physics.integrate(game, this, dt, 0.2);
      } else {
        let sp = P.speed * md(this, 'moveSpeed', 1);
        if (this.attackT > 0) sp *= 0.55;
        if (carrying) sp *= 0.8;
        if (this.blocking) sp *= BLOCK.walk;
        const moving = ax.x !== 0 || ax.y !== 0;
        this.vx = U.damp(this.vx, ax.x * sp, moving ? 12 : 14, dt);
        this.vy = U.damp(this.vy, ax.y * sp, moving ? 12 : 14, dt);
        if (Math.abs(this.vx) < 0.5) this.vx = 0;
        if (Math.abs(this.vy) < 0.5) this.vy = 0;
        if (this.vx !== 0 || this.vy !== 0) LV.Physics.move(game, this, dt, 0);
      }
      const spd = Math.hypot(this.vx, this.vy);
      this.walkPhase += Math.min(spd, 260) * dt * 0.075;
      this.moveAmt = U.damp(this.moveAmt, U.clamp(spd / P.speed, 0, 1), 10, dt);

      // --- atılma (dash)
      const dashCost = P.dashCost * md(this, 'dashSt', 1);
      if (I.dashPressed() && this.dashCD <= 0 && this.dashT <= 0 && this.stun <= 0 && this.stamina >= dashCost) {
        let dx = ax.x, dy = ax.y;
        if (dx === 0 && dy === 0) { dx = Math.cos(this.facing); dy = Math.sin(this.facing); }
        const l = Math.hypot(dx, dy) || 1;
        this.dashDX = dx / l; this.dashDY = dy / l;
        this.dashT = P.dashTime; this.dashCD = P.dashTime + P.dashCooldown;
        this.stamina -= dashCost; this.staminaDelay = 0.6;
        this.invuln = Math.max(this.invuln, P.dashTime + 0.05);
        this.attackT = 0; this.ghostTimer = 0;
        this.blocking = false; this.parryT = 0;   // bloktan atılma serbest (kaçış), pencere kapanır
        sfx('dash');
        dust(game, this.x, this.y + 6, 7, 70);
      }

      // --- kılıç (telekinezi taşırken yok)
      if (carrying || this.blocking) this.attackQueued = 0;
      else if (m.pressed) this.attackQueued = 0.18;
      if (this.attackQueued > 0) this.attackQueued -= dt;
      if (this.attackQueued > 0 && this.attackCD <= 0 && this.dashT <= 0 && this.stun <= 0 && this.stamina >= P.attackStamina * md(this, 'attackSt', 1)) {
        this.attackQueued = 0;
        this.doAttack(game);
      }

      // --- etkileşim
      const tgt = this.findInteract(game);
      game.interactTarget = tgt;
      if (tgt && I.interactPressed() && tgt.onInteract) tgt.onInteract(game, this);
    }

    /** Blok durumu: sağ tık basılı, telekinezi taşımıyor, atılma/sersemleme/savunma kırığı yok. */
    updateGuard(dt, game, I, carrying) {
      const want = I.mouse.rdown && !carrying && this.dashT <= 0 && this.stun <= 0 && this.guardBreakT <= 0;
      if (want && !this.blocking && this.attackT <= 0) {
        this.blocking = true; this.blockT = 0;
        if (this.parryCD <= 0) this.parryT = BLOCK.parry * guardMod(this, 'parryWin');
        this.parryCD = BLOCK.parryCD;
        this.stamina = Math.max(0, this.stamina - BLOCK.raiseCost * guardMod(this, 'blockCost'));
        this.staminaDelay = Math.max(this.staminaDelay, 0.4);
      } else if (!want && this.blocking) { this.blocking = false; this.parryT = 0; }
      if (this.blocking) this.blockT += dt;
    }

    /** Combat.applyDamage kancası: 1 = etkilenmez, 0 = tamamen karşılandı, (0,1) = blokla azaldı. */
    defend(game, amount, inf) {
      if (!this.blocking || this.dead || this.mount) return 1;
      const kind = inf.kind || 'slash';
      if (inf.unblockable || kind === 'fire' || kind === 'blast' || kind === 'trample') return 1;
      let ax, ay;
      if (inf.kx || inf.ky) { ax = -inf.kx; ay = -inf.ky; }
      else if (inf.source) { ax = inf.source.x - this.x; ay = inf.source.y - this.y; }
      else return 1;
      const ang = Math.atan2(ay, ax);
      if (Math.abs(U.angleDiff(this.facing, ang)) > BLOCK.arc / 2) return 1;   // yandan/arkadan
      const C = LV.Combat, src = inf.source;
      const hx = this.x + Math.cos(ang) * 13, hy = this.y + Math.sin(ang) * 13;
      if (this.parryT > 0 && !inf.guardBreak) {
        this.parryT = 0; this.parryCD = 0; this.riposteT = BLOCK.riposteT;
        C.guardFx(game, hx, hy, ang, 'parry');
        C.hitstop(game, 0.07); C.shake(game, 3);
        sfx('hit', hx, hy);
        if (game.particles) LV.Particles.text(game, this.x, this.y - 24, 'Savuşturma!', '#ffe08a', 15);
        if (inf.arrow) C.reflectArrow(inf.arrow, this);
        else if (src && src !== this && !src.dead && src.hp > 0) {
          src.stun = Math.max(src.stun || 0, src.leader ? BLOCK.leaderStun : BLOCK.parryStun);
          src.staggered = src.stun;
          LV.Physics.impulse(src, Math.cos(ang) * 160 * (src.mass || 1), Math.sin(ang) * 160 * (src.mass || 1));   // saldıranı geri it
        }
        emit(game, 'parry', { source: src || null, arrow: !!inf.arrow });
        return 0;
      }
      const cost = amount * BLOCK.stCost * guardMod(this, 'blockCost') * (inf.heavy ? 1.5 : 1);
      if (inf.guardBreak || this.stamina < cost) {
        this.stamina = Math.max(0, this.stamina - cost);
        this.blocking = false; this.parryT = 0; this.guardBreakT = BLOCK.breakT;
        this.stun = Math.max(this.stun, 0.45); this.staminaDelay = 1;
        C.guardFx(game, hx, hy, ang, 'break'); C.shake(game, 5);
        if (game.particles) LV.Particles.text(game, this.x, this.y - 24, 'Savunma kırıldı!', '#ff9a6a', 14);
        emit(game, 'guardbreak', { source: src || null });
        return BLOCK.breakMul;
      }
      this.stamina -= cost; this.staminaDelay = 0.7;
      C.guardFx(game, hx, hy, ang, 'block');
      sfx('hit', hx, hy);
      return BLOCK.mul;
    }

    doAttack(game) {
      this.combo = this.comboT > 0 ? (this.combo + 1) % 3 : 0;
      const riposte = this.riposteT > 0;
      this.riposteT = 0;
      const heavy = this.combo === 2;
      const a = this.facing;
      const rk = riposte ? BLOCK.riposte * guardMod(this, 'riposte') : 1;
      // yetenek çarpanları (LV.Progression → this.mods); yoksa temel değerler
      swordAttack(game, this, a, {
        damage: this.swordDamage * md(this, 'sword', 1) * (heavy ? md(this, 'heavy', 1.4) : 1) * rk,
        range: P.swordRange * md(this, 'range', 1) * (heavy ? 1.1 : 1),
        arc: P.swordArc * md(this, 'arc', 1) * (heavy ? md(this, 'heavyArc', 1.15) : 1),
        knock: P.swordKnock * md(this, 'knock', 1) * (heavy ? 1.3 : 1),
        heavy: heavy || riposte,
      });
      if (riposte && game.particles) LV.Particles.text(game, this.x, this.y - 26, 'Karşı darbe!', '#ffd84a', 14);
      this.heavy = heavy;
      this.attackCD = P.attackCooldown * (heavy ? 1.45 : 1) * md(this, 'attackCd', 1);
      this.attackT = this.attackDur = heavy ? 0.32 : 0.22;
      this.comboT = this.attackCD + 0.45;
      this.swingDir = this.combo % 2 === 0 ? 1 : -1;
      this.stamina -= P.attackStamina * md(this, 'attackSt', 1); this.staminaDelay = 0.6;
      const L = heavy ? 230 : 120;
      LV.Physics.impulse(this, Math.cos(a) * L, Math.sin(a) * L);
      if (wantedLevel(game) > 0) panicNear(game, this.x, this.y, 250, this);
    }

    findInteract(game) {
      if (!game.grid) return null;
      const range = P.interactRange;
      game.grid.query(this.x, this.y, this.r + range + 40, qbuf);
      let best = null, bd = Infinity;
      for (let i = 0; i < qbuf.length; i++) {
        const e = qbuf[i];
        if (e === this || !e.interactLabel || e.dead || e.remove || e.rider) continue;
        const d = Math.hypot(e.x - this.x, e.y - this.y) - this.r - e.r;
        if (d <= range && d < bd) { bd = d; best = e; }
      }
      return best;
    }

    /* ---------- binek */
    mountUp(game, mt) {
      if (this.mount || this.dead || !mt || mt.rider) return;
      const owned = !!mt.owned;
      this.mount = mt; mt.rider = this;
      mt.interactLabel = null;
      this.solid = false; this.sortBias = 2;
      this.dashT = 0; this.attackT = 0; this.attackQueued = 0; this.blocking = false; this.parryT = 0;
      this.vx = mt.vx; this.vy = mt.vy;
      emit(game, 'mount', { mount: mt, rider: this, owned });
      if (owned) { mt.owned = false; mt.stolen = true; }
      sfx('horse', mt.x, mt.y);
    }
    updateMounted(dt, game) {
      const mt = this.mount;
      if (!mt || mt.remove || mt.rider !== this) { this.dismount(game, true); return; }
      this.x = mt.x; this.y = mt.y; this.vx = mt.vx; this.vy = mt.vy;
      this.angle = mt.angle;
      this.attackQueued = 0;
      const d = this._dismount;
      d.x = mt.x; d.y = mt.y; d.r = mt.r;
      d.interactLabel = 'İn: ' + (mt.type === 'cart' ? (mt.name || 'Yük Arabası') : 'At');
      game.interactTarget = d;
      if (LV.Input.interactPressed()) this.dismount(game, false);
    }
    dismount(game, silent) {
      const mt = this.mount;
      if (!mt) return;
      this.mount = null;
      if (mt.rider === this) mt.rider = null;
      if (mt.releaseRider) mt.releaseRider();
      // yandaki boş bir noktaya in
      const h = mt.angle, dist = mt.r + this.r + 5;
      const tries = [Math.PI / 2, -Math.PI / 2, Math.PI, 0, Math.PI * 0.75, -Math.PI * 0.75];
      let px = mt.x, py = mt.y;
      for (let i = 0; i < tries.length; i++) {
        const a = h + tries[i];
        const cx = mt.x + Math.cos(a) * dist, cy = mt.y + Math.sin(a) * dist;
        if (freeSpot(game, cx, cy, this.r)) { px = cx; py = cy; break; }
      }
      this.x = px; this.y = py;
      this.vx = mt.vx * 0.3; this.vy = mt.vy * 0.3;
      this.solid = true; this.sortBias = 0;
      if (game.interactTarget === this._dismount) game.interactTarget = null;
      emit(game, 'dismount', { mount: mt, rider: this });
      if (!silent) dust(game, px, py + 6, 5, 50);
    }

    respawn(game, x, y) {
      if (this.mount) this.dismount(game, true);
      this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.z = 0;
      this.dead = false; this.remove = false; this.solid = true; this.sortBias = 0;
      this.hp = this.maxHp; this.stamina = this.maxStamina; this.mana = this.maxMana;
      this.burning = 0; this.stun = 0; this.hurtTimer = 0; this.invuln = 1.5;
      this.lifted = false; this.thrown = 0;
      this.dashT = 0; this.dashCD = 0; this.attackT = 0; this.attackCD = 0; this.attackQueued = 0; this.combo = 0; this.comboT = 0;
      this.blocking = false; this.parryT = 0; this.parryCD = 0; this.guardBreakT = 0; this.riposteT = 0;
      this.staminaDelay = 0; this.deadT = 0; this.bubble = null;
      for (let i = 0; i < this.ghosts.length; i++) this.ghosts[i].t = 0;
      if (game) game.interactTarget = null;
    }

    onDeath(game, info) {
      const s = info && info.source;
      this.deathAngle = s ? Math.atan2(this.y - s.y, this.x - s.x) : this.facing + Math.PI;
      sfx('death');
    }

    /* ---------- çizim */
    draw(ctx, game) {
      if (this.mount && !this.dead) { this.drawRiding(ctx, game); return; }
      // atılma art-görüntüleri
      for (let i = 0; i < this.ghosts.length; i++) {
        const g = this.ghosts[i];
        if (g.t <= 0) continue;
        ctx.save();
        ctx.globalAlpha = g.t * 2;
        ctx.translate(g.x, g.y); ctx.rotate(g.a);
        drawCloak(ctx, 8, 0, 'rgba(140,200,255,0.45)', 'rgba(200,235,255,0.5)');
        ell(ctx, 0, 0, 6.5, 9, 'rgba(160,210,255,0.5)');
        circ(ctx, 0.5, 0, 6, 'rgba(190,225,255,0.55)');
        ctx.restore();
      }
      if (this.dead) { this.drawDead(ctx, game); return; }

      this.drawShadow(ctx, 0.95);
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(this.facing);
      ctx.lineCap = 'round';
      const ph = this.walkPhase, amt = this.moveAmt;
      const sp = Math.hypot(this.vx, this.vy);
      const cloak = this.tint('#2d4a2b'), body = this.tint('#5b3f27'), hood = this.tint('#34502f');

      drawFeet(ctx, ph, amt, '#3a2a1c');
      // pelerin: hıza göre uzar ve dalgalanır
      const len = 3 + U.clamp(sp / P.speed, 0, 1.6) * 5;
      drawCloak(ctx, len, Math.sin(ph * 0.5 + game.t * 3) * 1.6 * amt, cloak, '#1b2e1a');
      // gövde
      ellO(ctx, 0, 0, 6.5, 9, body);
      seg(ctx, -3, -7, 3, 7, '#3b2817', 1.6);   // çapraz kayış
      // kemerde fener
      const dk = darkness(game);
      ctx.fillStyle = '#2a2016'; ctx.fillRect(-3.5, -10.5, 4, 4);
      circ(ctx, -1.5, -8.5, 1.4, dk > 0.25 ? '#ffd27a' : '#8a6a3a');
      if (dk > 0.25) {
        ctx.globalAlpha = 0.25 + 0.15 * Math.sin(game.t * 9);
        circ(ctx, -1.5, -8.5, 4.5, '#ffb050');
        ctx.globalAlpha = 1;
      }
      // sol el (kalkan eli)
      const sw = Math.sin(ph) * 3 * amt;
      circO(ctx, 4 - sw, -8.2, 2.4, '#4a3524');
      // kılıç kolu
      let sa, hx, hy;
      if (this.attackT > 0) {
        const p = 1 - this.attackT / this.attackDur;
        const e = 1 - Math.pow(1 - U.clamp(p, 0, 1), 3);
        const span = this.heavy ? 1.75 : 1.3;
        sa = this.swingDir * (-span + 2 * span * e);
        hx = Math.cos(sa) * 9; hy = Math.sin(sa) * 9;
        // hafif savuruş izi
        ctx.strokeStyle = this.heavy ? 'rgba(255,220,150,0.35)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = this.heavy ? 7 : 5;
        ctx.beginPath();
        const a0 = this.swingDir * -span;
        if (this.swingDir > 0) ctx.arc(0, 0, 25, a0, sa); else ctx.arc(0, 0, 25, sa, a0);
        ctx.stroke();
      } else if (this.blocking) {
        // blok: kılıç göğsün önünde çapraz; savuşturma penceresinde ağız parlar
        sa = -1.25; hx = 8; hy = 7;
      } else {
        sa = 0.55 + sw * 0.04; hx = 3 + sw; hy = 8.4;
      }
      drawSword(ctx, hx, hy, sa, 23, this.parryT > 0 ? '#fff6cf' : undefined);
      circO(ctx, hx, hy, 2.4, '#4a3524');
      if (this.blocking) circO(ctx, 8, -6, 2.4, '#4a3524');   // ikinci el namluyu destekler
      // kapüşon + yüz
      ctx.fillStyle = hood;
      ctx.beginPath(); ctx.moveTo(-9.5, 0); ctx.lineTo(-3, -4.5); ctx.lineTo(-3, 4.5); ctx.closePath(); ctx.fill();
      circO(ctx, 0.5, 0, 6, hood);
      ell(ctx, 3.6, 0, 2.2, 3.4, '#e2b48c');
      ell(ctx, 4.6, 0, 1, 2.6, '#2a1c12');   // kapüşon gölgesi altında yüz
      ctx.restore();
    }

    drawRiding(ctx, game) {
      const mt = this.mount, a = mt.angle, so = mt.seatOffset || 0;
      const spN = U.clamp(Math.hypot(mt.vx, mt.vy) / ((mt.C && mt.C.maxSpeed) || 400), 0, 1.3);
      const bob = Math.abs(Math.sin(mt.gait || 0)) * 1.6 * spN;
      ctx.save();
      ctx.translate(mt.x + Math.cos(a) * so, mt.y + Math.sin(a) * so - 3 - bob);
      ctx.rotate(a);
      ctx.lineCap = 'round';
      // bacaklar bineğin iki yanında
      ell(ctx, 2.5, -9.5, 3.4, 2.2, '#3a2a1c');
      ell(ctx, 2.5, 9.5, 3.4, 2.2, '#3a2a1c');
      const fl = Math.sin(game.t * 16) * 1.8 * spN;
      drawCloak(ctx, 3 + spN * 8, fl, this.tint('#2d4a2b'), '#1b2e1a', 7);
      // kınındaki kılıç
      seg(ctx, -2, 7, -14, 10, '#3b2817', 2.4);
      ellO(ctx, 0, 0, 6, 8.5, this.tint('#5b3f27'));
      // dizgin tutan eller
      circO(ctx, 7, -4, 2.2, '#4a3524');
      circO(ctx, 7, 4, 2.2, '#4a3524');
      const reinX = mt.type === 'cart' ? 34 : 22;
      ctx.strokeStyle = 'rgba(40,24,12,0.9)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(7, -4); ctx.lineTo(reinX - so, -2); ctx.moveTo(7, 4); ctx.lineTo(reinX - so, 2); ctx.stroke();
      const hood = this.tint('#34502f');
      ctx.fillStyle = hood;
      ctx.beginPath(); ctx.moveTo(-9.5, 0); ctx.lineTo(-3, -4.5); ctx.lineTo(-3, 4.5); ctx.closePath(); ctx.fill();
      circO(ctx, 0.5, 0, 6, hood);
      ell(ctx, 3.6, 0, 2.2, 3.4, '#e2b48c');
      ell(ctx, 4.6, 0, 1, 2.6, '#2a1c12');
      ctx.restore();
    }

    drawDead(ctx, game) {
      ctx.save();
      ctx.translate(this.x, this.y);
      const k = Math.min(1, this.deadT / 2.5);
      ell(ctx, 1, 2, 9 + 9 * k, 5 + 6 * k, 'rgba(85,8,8,0.45)');
      ctx.rotate(this.deathAngle);
      ctx.lineCap = 'round';
      ctx.fillStyle = '#2d4a2b';
      ctx.beginPath(); ctx.ellipse(-3, 0, 14, 10, 0, 0, TAU); ctx.fill();
      seg(ctx, -9, -3, -17, -5, '#3a2a1c', 3.4);
      seg(ctx, -9, 3, -17, 5, '#3a2a1c', 3.4);
      ellO(ctx, 0, 0, 9, 6, '#5b3f27');
      seg(ctx, 2, -5, 7, -11, '#5b3f27', 3);
      seg(ctx, 2, 5, 6, 11, '#5b3f27', 3);
      circO(ctx, 10, 0, 5.5, '#34502f');
      drawSword(ctx, 4, 16, 0.3, 22, '#b9bec4');
      ctx.restore();
    }
  }

  /* ================================================================ BİNEKLER */
  const HORSE_COATS = [
    { coat: '#6b4226', mane: '#1f1712', leg: '#2a1d14' },   // doru
    { coat: '#9a5a2e', mane: '#5a2e14', leg: '#4a2a16' },   // al
    { coat: '#2a2522', mane: '#0f0d0c', leg: '#141110' },   // yağız
    { coat: '#bdb6aa', mane: '#ece6da', leg: '#6d665c' },   // kır
    { coat: '#b48a55', mane: '#3a2a1a', leg: '#3a2a1a' },   // kula
  ];
  const GALLOP = [0, 0.35, Math.PI, Math.PI + 0.35];
  const LEG_POS = [[10, -4.5], [10, 4.5], [-11, -4.5], [-11, 4.5]];

  /** At gövdesi (yerel koordinat, +x ileri). look: renkler; e.tint: hasar parlaması. */
  function drawHorseShape(ctx, e, look, gait, spN, headTurn, graze, t, saddle) {
    ctx.lineCap = 'round';
    // bacaklar (gövde altından dışarı uzanır)
    const amp = 6.5 * U.clamp(spN * 1.6, 0, 1);
    for (let i = 0; i < 4; i++) {
      const lp = LEG_POS[i];
      const off = Math.sin(gait + GALLOP[i]) * amp;
      const hx = lp[0] + off, hy = lp[1] * 1.45;
      seg(ctx, lp[0] * 0.8, lp[1], hx, hy, look.leg, 3.2);
      circ(ctx, hx, hy, 1.9, '#151010');
    }
    // kuyruk: sivrilen, dalgalanan kıl demeti
    const tw = Math.sin(t * 5 + e.id) * 2.6 + Math.sin(gait) * 2 * spN;
    const tl = -29 - spN * 5;
    ctx.fillStyle = look.mane;
    ctx.beginPath(); ctx.moveTo(-14, -2.6);
    ctx.quadraticCurveTo(-21, tw * 0.6 - 3.4, tl, tw * 1.4);
    ctx.quadraticCurveTo(-21, tw * 0.6 + 3.4, -14, 2.6);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(-16, 0); ctx.quadraticCurveTo(-21, tw * 0.6, tl + 3, tw * 1.3); ctx.stroke();
    // gövde: göğüs + karın + sağrı (at silüeti)
    const coat = e.tint(look.coat);
    ellO(ctx, 0, 0, 15.5, 7.4, coat);
    ellO(ctx, -8.5, 0, 8.6, 8.4, coat);
    ellO(ctx, 7.5, 0, 8, 7.9, coat);
    ell(ctx, 0, 0, 15, 7.1, coat);                        // iç çizgileri ört
    ell(ctx, -8.5, 0, 8.1, 7.9, coat);
    ell(ctx, 7.5, 0, 7.5, 7.4, coat);
    ell(ctx, -1, 0, 15, 2.8, 'rgba(255,255,255,0.11)');  // sırt parlaklığı
    ell(ctx, -12, 0, 3.2, 5.2, 'rgba(0,0,0,0.07)');       // sağrı gölgesi
    // eyer
    if (saddle) {
      ctx.fillStyle = '#7d1e1e'; ctx.fillRect(-7, -8.5, 11, 17);
      ctx.strokeStyle = '#c9a14a'; ctx.lineWidth = 0.9; ctx.strokeRect(-7, -8.5, 11, 17);
      ellO(ctx, -1.5, 0, 6, 6, '#5b3a22');
      ell(ctx, -1.5, 0, 3.2, 3.6, '#6e4a2c');
      seg(ctx, -1.5, -8.5, -1.5, -10.5, '#2a2016', 1.6);
      seg(ctx, -1.5, 8.5, -1.5, 10.5, '#2a2016', 1.6);
    }
    // boyun + baş
    ctx.save();
    ctx.translate(13, 0);
    ctx.rotate(headTurn);
    const reach = graze ? 3 + Math.sin(t * 2.2 + e.id) * 1.2 : 0;
    const bobH = Math.sin(gait * 2) * 0.8 * spN;
    ellO(ctx, 5 + reach * 0.5, 0, 8.5, 4.6, e.tint(look.coat));
    ellO(ctx, 13 + reach + bobH, 0, 7, 4, e.tint(look.coat));
    ell(ctx, 18.5 + reach + bobH, 0, 2.8, 3, darker(look.coat, 0.35));   // burun
    circ(ctx, 12.5 + reach + bobH, -3.4, 0.9, '#0c0a08');
    circ(ctx, 12.5 + reach + bobH, 3.4, 0.9, '#0c0a08');
    ctx.fillStyle = darker(look.coat, 0.25);           // kulaklar
    ctx.beginPath();
    ctx.moveTo(9 + reach, -2.6); ctx.lineTo(6 + reach, -4.4); ctx.lineTo(9.5 + reach, -1); ctx.closePath();
    ctx.moveTo(9 + reach, 2.6); ctx.lineTo(6 + reach, 4.4); ctx.lineTo(9.5 + reach, 1); ctx.closePath();
    ctx.fill();
    // yele: boyun sırtı boyunca, hızda rüzgârla bir yana savrulur
    const flow = (spN * 1.6 + Math.sin(t * 3 + e.id) * 0.3) * (headTurn >= 0 ? -1 : 1);
    ctx.fillStyle = look.mane;
    ctx.beginPath(); ctx.moveTo(-4, -1.6);
    ctx.quadraticCurveTo(3, -2.2 + flow, 10 + reach * 0.5, -0.9);
    ctx.lineTo(10 + reach * 0.5, 0.9);
    ctx.quadraticCurveTo(3, 2.2 + flow, -4, 1.6);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) { const mx = -2 + k * 3; ctx.moveTo(mx, 0); ctx.lineTo(mx - 1.6, flow * 0.8 + (k % 2 ? 1.6 : -1.6)); }
    ctx.stroke();
    seg(ctx, 9.5 + reach, 0, 12.5 + reach, 0, look.mane, 1.8);   // perçem
    ctx.restore();
  }

  class Mount extends LV.Entity {
    constructor(x, y, o, C) {
      super(x, y, { r: C.r, mass: o.mass, friction: 2.4, type: o.type, kind: 'mount', team: 'neutral', hp: 0, name: o.name, angle: o.angle || 0 });
      this.C = C;
      this.owned = !!o.owned;
      this.stolen = false;
      this.rider = null;
      this.home = { x, y };
      this.homeAngle = this.angle;
      this.stable = { x, y, a: this.angle };   // değişmez ahır yeri (home inişte değişir); zindan çalınanı buraya döndürür (final denetim)
      this.steer = 0; this.turn = 0;
      this.spurT = 0; this.spurCD = 0;
      this.gait = Math.random() * TAU;
      this.spN = 0;
      this.grazing = true;
      this.wanderT = U.rnd(1, 5);
      this.wtx = x; this.wty = y;
      this.boltT = 0;
      this.fxT = 0;
      this.bumpCD = 0;
      this.vlat = 0;
      this._tramp = Object.create(null);
      this.seatOffset = 0;
      this.interactLabel = this.baseLabel();
    }
    baseLabel() { return 'Bin'; }
    releaseRider() {
      this.interactLabel = this.baseLabel();
      this.home.x = this.x; this.home.y = this.y;   // indiği yerde otlasın
      this.homeAngle = this.angle;
      this.grazing = true; this.wanderT = U.rnd(2, 4);
    }
    onInteract(game) {
      const p = game.player;
      if (!p || p.dead || p.mount || this.rider || this.dead) return;
      this.clearHeading(game);
      p.mountUp(game, this);
    }
    /** Binerken atı en uzun açık koridora çevir (ahır/padok içinden çıkışa yönelir).
        Yalnızca burnun önündeki birkaç pikseli değil, ~180px'lik yolu yanal pay bırakarak tarar. */
    clearHeading(game) {
      const MAX = 180, STEP = 12, side = this.r * 0.8;
      const run = (a) => {
        const c = Math.cos(a), s = Math.sin(a), px = -s * side, py = c * side;
        for (let d = STEP; d <= MAX; d += STEP) {
          const x = this.x + c * d, y = this.y + s * d;
          if (solidPx(game, x, y) || solidPx(game, x + px, y + py) || solidPx(game, x - px, y - py)) return d - STEP;
        }
        return MAX;
      };
      const cur = run(this.angle);
      if (cur >= MAX) return;
      let best = this.angle, bestRun = cur;
      // ±22.5° adımlarla dışa doğru: eşit uzunlukta mevcut yöne yakın olan kazanır
      for (let k = 1; k <= 8; k++) {
        for (let sg = 1; sg >= -1; sg -= 2) {
          if (k === 8 && sg < 0) continue;
          const a = this.angle + sg * k * (TAU / 16);
          const r = run(a);
          if (r > bestRun + 6) { best = a; bestRun = r; }
        }
      }
      if (bestRun > cur) this.angle = Math.atan2(Math.sin(best), Math.cos(best));
    }

    update(dt, game) {
      this.tickTimers(dt);
      if (this.spurT > 0) this.spurT -= dt;
      if (this.spurCD > 0) this.spurCD -= dt;
      if (this.bumpCD > 0) this.bumpCD -= dt;
      if (this.rider && (this.rider.dead || this.rider.mount !== this)) { this.rider = null; this.releaseRider(); }
      if (this.dead) { this.interactLabel = null; LV.Physics.integrate(game, this, dt, 0.2); return; }

      const r = this.rider;
      if (r && r === game.player) this.drive(dt, game, r);
      else this.wander(dt, game);

      const sp = Math.hypot(this.vx, this.vy);
      this.spN = sp / this.C.maxSpeed;
      this.gait += dt * (sp < 8 ? 0 : 3 + sp * 0.042);
      this.effects(dt, game, sp);
      if (this.rider) { this.rider.x = this.x; this.rider.y = this.y; this.rider.vx = this.vx; this.rider.vy = this.vy; }
    }

    drive(dt, game, rider) {
      const I = LV.Input, C = this.C;
      const thr = (I.down('KeyW') || I.down('ArrowUp')) ? 1 : 0;
      const brk = (I.down('KeyS') || I.down('ArrowDown')) ? 1 : 0;
      const st = ((I.down('KeyD') || I.down('ArrowRight')) ? 1 : 0) - ((I.down('KeyA') || I.down('ArrowLeft')) ? 1 : 0);

      // mahmuz (Shift): kısa hız patlaması
      const spurCost = md(rider, 'spurCost', 18);
      if (I.dashPressed() && this.spurCD <= 0 && rider.stamina >= spurCost) {
        this.spurT = md(rider, 'spurTime', 1); this.spurCD = 0.5 + this.spurT;
        rider.stamina -= spurCost; rider.staminaDelay = 0.8;
        sfx('horse', this.x, this.y);
        dust(game, this.x - Math.cos(this.angle) * 16, this.y - Math.sin(this.angle) * 16 + 6, 8, 90);
      }
      const spur = this.spurT > 0;
      const maxF = C.maxSpeed * md(rider, 'mountSpeed', 1) * (spur ? 1.3 : 1), acc = C.accel * md(rider, 'mountAccel', 1) * (spur ? 1.8 : 1);

      // 1) direksiyon (dönüş hızı hızla ölçeklenir, geri giderken ters)
      let fx = Math.cos(this.angle), fy = Math.sin(this.angle);
      let vf = this.vx * fx + this.vy * fy;
      this.steer = U.damp(this.steer, st, 9, dt);
      const aV = Math.abs(vf);
      const scale = U.clamp(aV / 110, 0, 1) * (1 - 0.4 * U.clamp(aV / C.maxSpeed, 0, 1));
      const minTurn = this.type === 'horse' ? 0.35 : 0.1;
      this.turn = this.steer * C.turnRate * Math.max(minTurn, scale) * (vf < -2 ? -1 : 1);
      this.angle += this.turn * dt;
      if (this.angle > Math.PI) this.angle -= TAU; else if (this.angle < -Math.PI) this.angle += TAU;

      // 2) dünya hızını yeni yöne izdüşür → ileri / yanal
      fx = Math.cos(this.angle); fy = Math.sin(this.angle);
      vf = this.vx * fx + this.vy * fy;
      let vl = -this.vx * fy + this.vy * fx;

      // 3) gaz / fren / geri vites
      if (thr) {
        if (vf < 0) vf = Math.min(0, vf + C.brake * dt);
        else vf += acc * dt * (1 - 0.6 * U.clamp(vf / maxF, 0, 1));
        if (vf > maxF) vf = U.damp(vf, maxF, 3, dt);
      }
      if (brk) {
        if (vf > 4) vf = Math.max(0, vf - C.brake * dt);
        else vf = Math.max(-C.reverse, vf - C.accel * 0.45 * dt);
      }
      vf *= Math.exp(-C.drag * ((thr || brk) ? 0.22 : 1) * dt);
      // tutunma: yanal kayma güçlü sönümlenir, yüksek hızda hafif kayma kalır
      const grip = U.lerp(12, 3.2, U.clamp(aV / C.maxSpeed, 0, 1));
      vl *= Math.exp(-grip * dt);
      this.vlat = vl;

      this.vx = fx * vf - fy * vl;
      this.vy = fy * vf + fx * vl;
      if (Math.abs(this.vx) < 0.4 && Math.abs(this.vy) < 0.4 && !thr && !brk) { this.vx = 0; this.vy = 0; }

      const res = LV.Physics.move(game, this, dt, 0.3);
      if (res.hitWall && res.impactSpeed > 150 && this.bumpCD <= 0) {
        this.bumpCD = 0.35;
        shake(game, Math.min(9, res.impactSpeed / 45));
        sfx('hit', this.x, this.y);
        dust(game, this.x + Math.cos(this.angle) * this.r, this.y + Math.sin(this.angle) * this.r, 6, 80);
      }
    }

    /** Otlarken yüz: 8 yönden en uzun açık hat (≤240 px; at gövdesi kalınlığında). Mevcut yön en uzunun %85'i kadar açıksa korunur. */
    openAngle(game, pref) {
      const N = LV.Nav;
      if (!N) return pref;
      const r = Math.min(this.r, 14);
      const reach = (a) => { const c = Math.cos(a), s = Math.sin(a); let k = 0; for (; k < 12; k++) { const d = this.r + 20 * (k + 1); if (!N.clearLine(this.x, this.y, this.x + c * d, this.y + s * d, r)) break; } return k; };
      let best = pref, bk = -1;
      for (let i = 0; i < 8; i++) { const a = pref + i * Math.PI / 4, k = reach(a); if (k > bk) { bk = k; best = a; } }
      if (reach(pref) >= bk * 0.85) return pref;
      return Math.atan2(Math.sin(best), Math.cos(best));
    }

    /** Sürücüsüz: sahipliyse evinin 60px çevresinde, sahipsizse çayırda otlar/dolaşır. */
    wander(dt, game) {
      const sp = Math.hypot(this.vx, this.vy);
      if (this.stun > 0 || (sp > 55 && this.boltT <= 0)) { LV.Physics.integrate(game, this, dt, 0.3); return; }
      if (this.boltT > 0) {
        this.boltT -= dt;
        steerTo(game, this, this.wtx, this.wty, this.type === 'cart' ? 120 : 200, dt, 3);
        return;
      }
      if (this.type === 'cart') {   // park edilmiş araba yerinde durur (yük atı sadece başını oynatır)
        this.vx = U.damp(this.vx, 0, 4, dt); this.vy = U.damp(this.vy, 0, 4, dt);
        if (this.vx !== 0 || this.vy !== 0) LV.Physics.move(game, this, dt, 0.3);
        return;
      }
      this.wanderT -= dt;
      const N = LV.Nav;
      if (this.grazing) {
        this.vx = U.damp(this.vx, 0, 4, dt); this.vy = U.damp(this.vy, 0, 4, dt);
        if (this.vx !== 0 || this.vy !== 0) LV.Physics.move(game, this, dt, 0.3);
        // otlarken yavaşça duruşuna döner; duruş çite/duvara bakıyorsa en açık yön seçilir
        if (this.faceT === undefined || (this.faceT -= dt) <= 0) { this.faceT = 1; this.homeAngle = this.openAngle(game, this.homeAngle); this.facingOpen = this.openAngle(game, this.angle) === this.angle; }
        // önü kapalıysa (çite/duvara dönük) açık yöne çabuk döner; açıksa ağır ağır duruşuna
        this.angle = U.lerpAngle(this.angle, this.homeAngle, Math.min(1, dt * (this.facingOpen ? 0.9 : 2.5)));
        if (this.wanderT <= 0) {
          const R = this.owned ? 60 : 150;
          for (let i = 0; i < 8; i++) {
            const a = Math.random() * TAU, d = 20 + Math.random() * R;
            const tx = this.home.x + Math.cos(a) * d, ty = this.home.y + Math.sin(a) * d;
            // hedef: serbest nokta VE oraya at gövdesi kalınlığında düz, yürünür hat (çitin öbür yanı seçilmez)
            // VE hedefin 50 px ötesi de açık (varınca yüzü çite/duvara dönük kalmaz)
            const L = Math.hypot(tx - this.x, ty - this.y) || 1, ex = tx + (tx - this.x) / L * 50, ey = ty + (ty - this.y) / L * 50;
            if (freeSpot(game, tx, ty, this.r) && (!N || N.clearLine(this.x, this.y, ex, ey, Math.min(this.r, 14)))) {
              this.wtx = tx; this.wty = ty; this.grazing = false; this.progT = 0; this.lastD = Infinity; break;
            }
          }
          this.wanderT = this.grazing ? U.rnd(2, 4) : 8;
        }
      } else {
        const arrived = steerTo(game, this, this.wtx, this.wty, this.owned ? 26 : 36, dt, 2.5);
        // ilerleme yoksa (başka at/araba yolu tıkadı) 1,5 sn'de vazgeç, otla
        const d = Math.hypot(this.wtx - this.x, this.wty - this.y);
        if (d < this.lastD - 4) { this.lastD = d; this.progT = 0; } else this.progT = (this.progT || 0) + dt;
        if (arrived || this.wanderT <= 0 || this.progT > 1.5) { this.grazing = true; this.wanderT = U.rnd(3, 8); this.faceT = 0; }
      }
    }

    /** Hızla çarptığı canlılara ezilme hasarı (hedef başına 0.6 sn bekleme).
        Eşik bineğin KENDİ yaklaşma hızına bakar: yavaş/duran bineğe yürüyen NPC ezilmiş sayılmaz.
        Physics.separate itmeyi onCollide'dan önce uyguladığı için itme öncesi hız geri hesaplanır. */
    onCollide(game, other, relSpeed) {
      const p = game.player;
      if (!p || this.rider !== p || relSpeed <= 140) return;
      if (!other || other === p || other.kind !== 'actor' || other.dead || !(other.hp > 0)) return;
      let ux = other.x - this.x, uy = other.y - this.y;
      const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      const ia = this.static ? 0 : 1 / (this.mass || 1), ib = other.static ? 0 : 1 / (other.mass || 1);
      const j = 1.15 * relSpeed / (ia + ib || 1);
      const own = (this.vx + j * ux * ia) * ux + (this.vy + j * uy * ia) * uy;
      if (own <= TRAMPLE_MIN) return;
      const last = this._tramp[other.id];
      if (last !== undefined && game.t - last < 0.6) return;
      this._tramp[other.id] = game.t;
      let nx = other.x - this.x, ny = other.y - this.y;
      const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      applyDamage(game, other, relSpeed * 0.06 * md(p, 'trample', 1), { source: p, kind: 'trample', kx: nx * relSpeed * 1.1, ky: ny * relSpeed * 1.1 });
      shake(game, Math.min(6, relSpeed / 70));
    }

    effects(dt, game, sp) {
      this.fxT -= dt;
      if (this.fxT > 0 || !game.particles) return;
      this.fxT = 0.06;
      if (sp > 190) {
        const a = this.angle;
        LV.Particles.spawn(game, {
          x: this.x - Math.cos(a) * 14 + (Math.random() - 0.5) * 10, y: this.y - Math.sin(a) * 14 + 6,
          vx: -Math.cos(a) * 30 + (Math.random() - 0.5) * 30, vy: -Math.sin(a) * 30 - 10,
          life: 0.6, size: 2.5, size1: 7, color: '#a08a68', drag: 3,
        });
      }
    }
  }

  class Horse extends Mount {
    constructor(x, y, o = {}) {
      super(x, y, { type: 'horse', name: 'At', mass: 5, angle: o.angle, owned: o.owned }, CFG.HORSE);
      this.look = o.look || HORSE_COATS[(Math.random() * HORSE_COATS.length) | 0];
      this.saddle = this.owned || Math.random() < 0.3;
      this.seatOffset = -2;
    }
    baseLabel() { return this.owned ? 'Çal: Sahipli At' : 'Bin: At'; }

    draw(ctx, game) {
      const a = this.angle;
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.beginPath(); ctx.ellipse(this.x + 2, this.y + 5, 26, 11, a, 0, TAU); ctx.fill();
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(a);
      const headTurn = this.rider ? this.steer * 0.35 : (this.grazing ? Math.sin(game.t * 0.7 + this.id) * 0.3 : 0);
      drawHorseShape(ctx, this, this.look, this.gait, this.spN, headTurn, this.grazing && !this.rider, game.t, this.saddle);
      ctx.restore();
    }
  }

  const CART_LOADS = ['crates', 'hay', 'barrels'];
  class Cart extends Mount {
    constructor(x, y, o = {}) {
      super(x, y, { type: 'cart', name: 'Yük Arabası', mass: 9, angle: o.angle, owned: o.owned }, CFG.CART);
      this.look = Math.random() < 0.5 ? HORSE_COATS[0] : HORSE_COATS[3];
      this.load = o.load || U.choice(CART_LOADS);
      this.wheelRot = 0;
      this.trackT = 0;
      this.seatOffset = -14;
    }
    baseLabel() { return this.owned ? 'Çal: Yük Arabası' : 'Bin: Yük Arabası'; }

    update(dt, game) {
      super.update(dt, game);
      const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
      const vf = this.vx * fx + this.vy * fy;
      this.wheelRot += vf * dt * 0.25;
      // dönerken / kayarken tekerlek izi
      this.trackT -= dt;
      if (this.trackT <= 0 && game.particles && Math.abs(vf) > 50 && (Math.abs(this.turn) > 0.25 || Math.abs(this.vlat) > 25)) {
        this.trackT = 0.06;
        for (let s = -1; s <= 1; s += 2) {
          LV.Particles.spawn(game, {
            x: this.x - fx * 24 - fy * 14 * s, y: this.y - fy * 24 + fx * 14 * s,
            life: 2.6, size: 1.7, size1: 1.4, color: '#3b2a1a', drag: 0,
          });
        }
      }
    }

    draw(ctx, game) {
      const a = this.angle;
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.beginPath(); ctx.ellipse(this.x - Math.cos(a) * 4 + 2, this.y - Math.sin(a) * 4 + 6, 40, 15, a, 0, TAU); ctx.fill();
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(a);
      ctx.lineCap = 'round';
      // tekerlekler
      for (let s = -1; s <= 1; s += 2) {
        ctx.fillStyle = '#2a1d12'; ctx.fillRect(-30, s * 14 - 2.2, 13, 4.4);
        ctx.fillStyle = '#5a3d22';
        for (let k = 0; k < 3; k++) {
          const ox = ((this.wheelRot + k * 4.3) % 13 + 13) % 13;
          ctx.fillRect(-30 + ox, s * 14 - 2.2, 1.3, 4.4);
        }
        circ(ctx, -23.5, s * 14, 1.4, '#8a8f96');
      }
      // çeken iri yük atı (kuyruğu arabanın altında kalsın diye önce çizilir)
      ctx.save();
      ctx.translate(15, 0);
      ctx.scale(1.05, 1.12);
      drawHorseShape(ctx, this, this.look, this.gait, this.spN, this.rider ? this.steer * 0.25 : 0, !this.rider && Math.hypot(this.vx, this.vy) < 5, game.t, false);
      ctx.strokeStyle = '#2e1e10'; ctx.lineWidth = 1.8;          // koşum boyunduruğu
      ctx.beginPath(); ctx.ellipse(13, 0, 2.6, 7, 0, 0, TAU); ctx.stroke();
      seg(ctx, -6, -7.2, 12, -6.4, 'rgba(46,30,16,0.8)', 1);
      seg(ctx, -6, 7.2, 12, 6.4, 'rgba(46,30,16,0.8)', 1);
      ctx.restore();
      // oklar (çeki kolları)
      seg(ctx, -11, -6, 9, -8.5, '#6b4a2a', 2.2);
      seg(ctx, -11, 6, 9, 8.5, '#6b4a2a', 2.2);
      // kasa
      ctx.fillStyle = this.tint('#7a5530'); ctx.fillRect(-37, -12, 26, 24);
      ctx.strokeStyle = '#3e2a17'; ctx.lineWidth = 1.6; ctx.strokeRect(-37, -12, 26, 24);
      ctx.strokeStyle = 'rgba(40,26,14,0.55)'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let k = 1; k < 4; k++) { ctx.moveTo(-37, -12 + k * 6); ctx.lineTo(-11, -12 + k * 6); }
      ctx.stroke();
      // yük
      if (this.load === 'hay') {
        ell(ctx, -24, 0, 12, 10, '#c9a64a');
        ell(ctx, -26, -3, 8, 6, '#dcbc5e');
        ctx.strokeStyle = 'rgba(120,90,30,0.7)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(-33, -4); ctx.lineTo(-17, 3); ctx.moveTo(-31, 5); ctx.lineTo(-18, -6); ctx.stroke();
      } else if (this.load === 'barrels') {
        for (let k = 0; k < 4; k++) {
          const bx = -30.5 + (k % 2) * 13, by = -5.5 + ((k / 2) | 0) * 11;
          circO(ctx, bx, by, 5, '#6e4524'); ctx.strokeStyle = '#2a1d12'; ctx.lineWidth = 0.9;
          ctx.beginPath(); ctx.arc(bx, by, 3.4, 0, TAU); ctx.stroke();
        }
      } else {
        const C2 = ['#a07444', '#8a6038', '#b08050'];
        for (let k = 0; k < 3; k++) {
          const bx = -35 + k * 7.5, by = k === 1 ? -9 : -2, s = k === 1 ? 9 : 10;
          ctx.fillStyle = C2[k]; ctx.fillRect(bx, by, s, s);
          ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 0.9; ctx.strokeRect(bx, by, s, s);
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + s, by + s); ctx.moveTo(bx + s, by); ctx.lineTo(bx, by + s); ctx.stroke();
        }
      }
      // sürücü koltuğu
      ctx.fillStyle = '#5a3d22'; ctx.fillRect(-15, -9, 5, 18);
      ctx.strokeStyle = '#3e2a17'; ctx.lineWidth = 1; ctx.strokeRect(-15, -9, 5, 18);
      ctx.restore();
    }
  }

  /* ================================================================ KÖYLÜ */
  const SKIN = ['#f2cfae', '#e5b48c', '#cf9a6b', '#a9744a', '#7f5535'];
  const TUNIC = ['#a8432f', '#3f6ea8', '#5c8a3c', '#c48f2e', '#7a52a3', '#2f807a', '#b56a2a', '#8f3352', '#c9ad84', '#4d5f8f', '#6f7d3a'];
  const HAIR = ['#2a1c12', '#553621', '#7f532a', '#c7a05a', '#9e4326', '#d9d3c6', '#17120f'];
  const HATC = ['#d8b860', '#6b4a2a', '#3f5a3a', '#8a2f2f', '#e6dcc4', '#2f4a6b'];
  const NAMES = ['Elif', 'Hasan', 'Mert', 'Nermin', 'Osman', 'Selin', 'Tamer', 'Yusuf', 'Zehra', 'Kadir', 'Leyla', 'Rüstem', 'Ayşe', 'Bekir', 'Gül'];
  const PANIC_LINES = ['İmdat!', 'İmdat!', 'İmdat! Muhafızlar!', 'Yardım edin!', 'Kaçın!'];
  const DAY_LINES = ['Günaydın, yolcu.', 'Kızıl Han\'ın birası tazeymiş.', 'Kuzeyde haydutlar varmış...', 'Borin yine örsün başında.',
    'Vadideki taşlar geceleri parlıyormuş.', 'Ekin bu yıl kurak...', 'Muhafızlara bulaşma, evlat.'];
  const NIGHT_LINES = ['İyi geceler.', 'Gece vakti dışarıda ne işin var?', 'Fenerini kaybetme...'];
  const WANTED_LINES = ['Uzak dur benden!', 'Haydut! Muhafızlar!', 'Bana dokunma!'];
  // itibar (P2.3): kötü şöhret / kahramanlık
  const COLD_LINES = ['Sen o adamsın... Yolumdan çekil.', 'Çocuklar, içeri girin.', 'Muhafızlar seni neden hâlâ salıyor?', 'Gözüm üzerinde.'];
  const HERO_LINES = ['Kampı temizleyen sen miydin? Sağ ol.', 'Yolun açık olsun, yiğit.', 'Borin senden övgüyle söz ediyordu.'];
  function repOf(game) { return (game && game.justice && game.justice.rep) || 0; }

  /* ================================================================ KASABA DÜZENİ (P2.2)
     Meslek populate sırasıyla sabit (kayıt gerekmez); yer listeleri dünyadan bir kez, deterministik çıkarılır. */
  const JOBS = ['farmer', 'farmer', 'smith', 'groom', 'depot', 'chapel', 'server', 'market', 'farmer', 'groom', 'market', 'server'];
  const JOB_NAME = { farmer: 'Çiftçi', smith: 'Demirci çırağı', groom: 'Seyis', depot: 'Depocu', chapel: 'Şapel hizmetlisi', server: 'Han garsonu', market: 'Pazarcı' };
  const SLEEP_LINES = ['Zzz...', 'Hrr... zzz...'];
  const WORK_LINES = {
    farmer: ['Bu toprak su istiyor.', 'Ekin kuruyor, yağmur gelmez mi?'], smith: ['Borin usta bağırmadan şu çiviyi bitireyim.', 'Örsün sesi kulağımda çınlıyor.'],
    groom: ['Sakin ol, kır at. Sakin.', 'Bu nalı Borin\'e götürmem lazım.'], depot: ['Çuvallar yine eksik çıktı.', 'Haydutlar yüzünden kervan gelmedi.'],
    chapel: ['Mumlar bugün de erken bitti.', 'Taç yanalı beri dua eden az.'], server: ['Masa üç, bir maşrapa daha!', 'Mera hanım beni öldürecek.'],
    market: ['Taze elma! Kuzey bağlarından!', 'Fiyat mı? Konuşuruz.'],
  };
  function townPlaces(game) {
    const w = game.world;
    if (w._places) return w._places;
    const N = LV.Nav, TS = CFG.TILE, rnd = U.rng((w.seed ^ 0x2f7a11) >>> 0);
    const statics = game.entities.filter((e) => e.static || e.type === 'npc' || e.type === 'innkeeper' || e.type === 'chest');
    const okPt = (x, y) => N.walkable(x, y) && freeSpot(game, x, y, 10) && statics.every((e) => U.dist2(e.x, e.y, x, y) > 34 * 34);
    const ctr = (tx, ty) => ({ x: (tx + 0.5) * TS, y: (ty + 0.5) * TS });
    const pick = (cands, n, pad) => {
      const out = [];
      for (let k = 0; k < n * 60 && out.length < n && cands.length; k++) {
        const p = cands[(rnd() * cands.length) | 0];
        if (okPt(p.x, p.y) && out.every((q) => U.dist2(q.x, q.y, p.x, p.y) > pad * pad)) out.push(p);
      }
      return out;
    };
    const tilesOf = (b) => { const c = []; for (let ty = b.ty + 1; ty < b.ty + b.th - 1; ty++) for (let tx = b.tx + 1; tx < b.tx + b.tw - 1; tx++) c.push(ctr(tx, ty)); return c; };
    const kind = (k) => w.buildings.filter((b) => b.kind === k);
    const OUT = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
    const P = { homes: [], work: {}, tavern: [], square: [] };
    for (const b of kind('house')) {
      const bed = pick(tilesOf(b), 1, 0)[0], o = OUT[b.doorSide] || [0, 1];
      const out = { x: b.door.x + o[0] * 30, y: b.door.y + o[1] * 30 };
      if (bed && N.walkable(out.x, out.y)) P.homes.push({ b, bed, out, n: 0 });
    }
    const fields = [];
    for (let ty = 0; ty < w.h; ty++) for (let tx = 0; tx < w.w; tx++) if (w.tiles[ty * w.w + tx] === w.T.FIELD) fields.push(ctr(tx, ty));
    const square = [];
    for (let ty = 150; ty <= 166; ty++) for (let tx = 70; tx <= 90; tx++) square.push(ctr(tx, ty));
    const paddock = [];
    for (let ty = 163; ty <= 174; ty++) for (let tx = 48; tx <= 62; tx++) paddock.push(ctr(tx, ty));
    const inn = kind('inn')[0];
    P.work.farmer = pick(fields, 8, 70);
    P.work.smith = kind('smithy').length ? pick(tilesOf(kind('smithy')[0]), 3, 40) : [];
    P.work.groom = pick(paddock, 4, 60).concat(kind('stable').length ? pick(tilesOf(kind('stable')[0]), 2, 50) : []);
    P.work.depot = kind('depot').length ? pick(tilesOf(kind('depot')[0]), 3, 40) : [];
    P.work.chapel = kind('chapel').length ? pick(tilesOf(kind('chapel')[0]), 3, 50) : [];
    P.work.server = inn ? pick(tilesOf(inn), 4, 60) : [];
    P.square = pick(square, 6, 70);
    P.work.market = P.square.slice(0, 4);
    P.tavern = inn ? pick(tilesOf(inn), 8, 44) : [];
    for (const k in P.work) if (!P.work[k].length) P.work[k] = P.square.slice();
    w._places = P;
    return P;
  }
  /** h saat [a, b) aralığında mı? (gece yarısını aşabilir) */
  function inHours(h, a, b) { a = (a + 24) % 24; b = (b + 24) % 24; return a <= b ? h >= a && h < b : h >= a || h < b; }

  function makeVillagerLook() {
    const tunic = U.choice(TUNIC);
    const dress = Math.random() < 0.45;
    return {
      skin: U.choice(SKIN), tunic, tunicDark: darker(tunic, 0.28), hair: U.choice(HAIR),
      hat: U.choice([0, 0, 1, 1, 2, 3, 4]), hatColor: U.choice(HATC),
      dress, apron: Math.random() < 0.3 ? '#e4d9c0' : null, shoe: U.choice(['#3a2a1c', '#4a3524', '#2a201a']),
      longHair: dress && Math.random() < 0.7, basket: Math.random() < 0.22,
    };
  }

  class Villager extends NPC {
    constructor(x, y, o = {}) {
      super(x, y, { r: 10, mass: 0.9, friction: 9, type: 'villager', kind: 'actor', team: 'town', hp: 30, name: o.name || U.choice(NAMES), corpseLife: 8 });
      this.path = (o.path && o.path.length) ? o.path : null;
      this.pIdx = 0; this.pDir = 1;
      if (this.path) {
        let bd = Infinity;
        for (let i = 0; i < this.path.length; i++) {
          const d = U.dist2(x, y, this.path[i].x, this.path[i].y);
          if (d < bd) { bd = d; this.pIdx = i; }
        }
      }
      this.look = o.look || makeVillagerLook();
      this.homebody = Math.random() < 0.5;
      this.speed = U.rnd(46, 62);
      this.chatCD = U.rnd(3, 10);
      this.panicT = 0;
      this.threatX = x; this.threatY = y;
    }

    onInteract(game) { if (LV.Side && LV.Side.talkVillager) LV.Side.talkVillager(game, this); }   // P3.10 yan görev kancası

    update(dt, game) {
      this.commonTimers(dt);
      if (this.dead) { this.interactLabel = null; this.updateCorpse(dt, game); return; }
      this.interactLabel = LV.Side && LV.Side.villagerLabel ? LV.Side.villagerLabel(game, this) : null;   // yalnız görev konusu varken
      // uzak köylü (P2.2): 5 Hz, fiziksiz, yalnız doğrulanmış yol parçaları üzerinde
      const NV = LV.Nav;
      if (this.jobIdx !== undefined && !this.job && NV) this.setupJob(game, this.jobIdx);
      if (this.job && NV && this.panicT <= 0 && !(this.burning > 0) && !(this.stun > 0) && NV.isFar(game, this)) {
        this.lodAcc = (this.lodAcc || 0) + dt;
        if (this.lodAcc < 0.2) return;
        const ldt = this.lodAcc; this.lodAcc = 0; this.lodTicks = (this.lodTicks || 0) + 1;
        this.brain(ldt, game, true);
        return;
      }
      this.lodAcc = 0;
      this.animate(dt);
      if (this.stun > 0) { LV.Physics.integrate(game, this, dt, 0.2); return; }
      if (this.burnPanic(dt, game)) { this.asleep = false; return; }
      if (this.panicT > 0) { this.asleep = false; this.panicT -= dt; this.flee(dt, game); return; }

      const night = isNight(game);
      if (this.job) { this.fullTicks = (this.fullTicks || 0) + 1; this.brain(dt, game, false); if (!this.asleep) this.chatter(dt, game, night); return; }
      if (night && this.homebody && this.path) {
        // gece: evinin kapısında (rotanın ilk noktası) bekler
        const h = this.path[0];
        if (U.dist2(this.x, this.y, h.x, h.y) > 100) {
          steerTo(game, this, h.x, h.y, this.speed * 0.8, dt, 8);
          if (this.stuckCheck(dt)) { this.stuckT = 0; this.x += U.rnd(-4, 4); this.y += U.rnd(-4, 4); }
        } else this.idle(dt, game);
      } else this.walkPath(dt, game, night ? 0.72 : 1);
      this.chatter(dt, game, night);
    }

    /* ---- günlük düzen (P2.2): uyku → işe yürüme → iş → akşam (han ya da ev önü) → uyku */
    setupJob(game, idx) {
      const P = townPlaces(game);
      this.job = JOBS[idx % JOBS.length];
      this.jit = ((idx * 0.37) % 1) * 0.8;                 // kişiye özel saat kayması
      this.tavern = idx % 2 === 0;
      const spots = P.work[this.job] || P.square;
      this.spotI = idx % Math.max(1, spots.length);
      // ev: işine yakın, en çok 2 kişi
      const c = spots[0] || { x: this.x, y: this.y };
      let best = null, bs = Infinity;
      for (const h of P.homes) { const s = Math.hypot(h.out.x - c.x, h.out.y - c.y) + h.n * 900; if (s < bs) { bs = s; best = h; } }
      this.homeP = best; if (best) best.n++;
      this.name = this.name + ' (' + JOB_NAME[this.job] + ')';
    }
    /** Saate göre etkinlik ve hedef: {act, key, x, y} */
    plan(game, h) {
      const P = townPlaces(game), j = this.jit, hm = this.homeP;
      const spots = P.work[this.job] || P.square;
      let act;
      if (this.job === 'server') act = inHours(h, 1.5 + j, 8.5 + j) ? 'sleep' : inHours(h, 10, 23.5 + j * 0.5) ? 'work' : 'evening';
      else act = inHours(h, 21.5 + j, 5.5 + j) ? 'sleep' : inHours(h, 5.5 + j, 17 + j) ? 'work' : 'evening';
      let p;
      if (act === 'sleep') p = hm ? hm.bed : this.home;
      else if (act === 'work') p = spots[this.spotI % spots.length];
      else p = this.tavern && P.tavern.length ? P.tavern[(this.id || 0) % P.tavern.length] : (hm ? hm.out : P.square[(this.id || 0) % P.square.length]);
      return { act, key: act + ':' + (act === 'work' ? this.spotI : 0), x: p.x, y: p.y };
    }
    brain(dt, game, far) {
      const NV = LV.Nav, h = game.time ? game.time.hours : 12;
      const pl = this.plan(game, h);
      // ilk güncelleme ya da büyük saat sıçraması (handa uyku, kayıt yükleme): görünmüyorsa doğrudan yerine
      const jump = this.lastH !== undefined && Math.min(Math.abs(h - this.lastH), 24 - Math.abs(h - this.lastH)) > 1.5;
      if ((!this.placed || jump) && NV.isFar(game, this, 700) && NV.walkable(pl.x, pl.y)) {
        this.x = pl.x; this.y = pl.y; this.vx = this.vy = 0; NV.reset(this);
        this.planKey = pl.key; this.arrived = true; this.waitT = U.rnd(2, 6);
      }
      this.placed = true; this.lastH = h;
      if (pl.key !== this.planKey) { this.planKey = pl.key; this.arrived = false; this.asleep = false; }
      // panik/yanma/sersemlik yerinden ettiyse yerine dön (final denetim: kaçtığı sokakta saatlerce uyuyor, tanık sayılmıyordu)
      if (this.arrived && U.dist2(this.x, this.y, pl.x, pl.y) > 64 * 64) { this.arrived = false; this.asleep = false; }
      if (this.arrived) {
        this.asleep = pl.act === 'sleep';
        if (!far) this.idle(dt, game);
        if (this.asleep) { if (!far && !this.bubble && Math.random() < dt * 0.12) this.say(U.choice(SLEEP_LINES), 2, '#cfd8e8'); return; }
        this.waitT -= dt;
        if (this.waitT <= 0) {
          if (pl.act === 'work') { this.spotI++; if (!far && !this.bubble && Math.random() < 0.25) this.say(U.choice(WORK_LINES[this.job]), 2.4, '#f3e6c8'); }
          else this.waitT = U.rnd(4, 9);
          if (pl.act === 'work') this.planKey = null;      // sıradaki iş noktası
        }
        return;
      }
      const night = isNight(game), sp = this.speed * (night ? 0.8 : 1);
      const r = far ? NV.farStep(game, this, pl.x, pl.y, sp, dt) : NV.navTo(game, this, pl.x, pl.y, sp, dt, { arrive: 12 });
      if (r === 1) { this.arrived = true; this.waitT = pl.act === 'work' ? U.rnd(6, 14) : U.rnd(3, 8); }
      else if (r === -1 && pl.act === 'work') { this.spotI++; this.planKey = null; }   // ulaşılamayan iş noktası: sıradakine
    }

    walkPath(dt, game, mul) {
      if (this.waitT > 0) { this.waitT -= dt; this.idle(dt, game); return; }
      let tx, ty;
      if (this.path) {
        if (this.pIdx >= this.path.length) this.pIdx = 0;
        const pt = this.path[this.pIdx]; tx = pt.x; ty = pt.y;
      } else { tx = this.tgt.x; ty = this.tgt.y; }
      const arrived = steerTo(game, this, tx, ty, this.speed * mul, dt, 8);
      const stuck = this.stuckCheck(dt);
      if (arrived || stuck) {
        this.stuckT = 0;
        this.waitT = Math.random() < 0.4 ? U.rnd(0.8, 3) : U.rnd(0.05, 0.35);
        if (this.path) {
          if (this.path.length > 1) {
            if (this.pIdx + this.pDir >= this.path.length || this.pIdx + this.pDir < 0) this.pDir = -this.pDir;
            this.pIdx += this.pDir;
          }
        } else {
          for (let i = 0; i < 5; i++) {
            const a = Math.random() * TAU, d = Math.random() * 90;
            const nx = this.home.x + Math.cos(a) * d, ny = this.home.y + Math.sin(a) * d;
            if (freeSpot(game, nx, ny, this.r)) { this.tgt.x = nx; this.tgt.y = ny; break; }
          }
        }
      }
    }

    flee(dt, game) {
      this.fleeT -= dt;
      if (this.fleeT <= 0 || this.stuckCheck(dt)) {
        this.fleeT = U.rnd(0.35, 0.6); this.stuckT = 0;
        const a = Math.atan2(this.y - this.threatY, this.x - this.threatX) + U.rnd(-0.7, 0.7);
        this.fleeX = this.x + Math.cos(a) * 140; this.fleeY = this.y + Math.sin(a) * 140;
      }
      steerTo(game, this, this.fleeX, this.fleeY, 150, dt, 9);
    }

    panic(game, tx, ty) {
      if (this.dead) return;
      const was = this.panicT > 0;
      this.panicT = U.rnd(5, 7);
      this.threatX = tx; this.threatY = ty;
      this.fleeT = 0; this.waitT = 0;
      if (!was || this.sayCD <= 0) { this.say(U.choice(PANIC_LINES), 1.6, '#ffb3a3'); this.sayCD = 3; }
    }

    onHurt(game, info) {
      const s = info && info.source;
      this.panic(game, s ? s.x : this.x - 1, s ? s.y : this.y);
    }

    chatter(dt, game, night) {
      this.chatCD -= dt;
      if (this.chatCD > 0) return;
      const p = game.player;
      // oyuncu yakında değilse kısa aralıklarla yeniden bak
      if (!p || p.dead || this.bubble || U.dist2(this.x, this.y, p.x, p.y) > 75 * 75) { this.chatCD = 1.2; return; }
      this.chatCD = U.rnd(12, 22);
      const rep = repOf(game);
      const lines = wantedLevel(game) > 0 ? WANTED_LINES : rep <= -30 ? COLD_LINES : (rep >= 30 && Math.random() < 0.5) ? HERO_LINES : (night ? NIGHT_LINES : DAY_LINES);
      this.say(U.choice(lines), 2.6, '#f3e6c8');
    }

    draw(ctx, game) {
      const L = this.look;
      if (this.dead) { drawCorpse(ctx, this, L.tunic, L.hat === 1 ? '#d8b860' : L.hair, 1, L.shoe); return; }
      this.drawShadow(ctx, 0.95);
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(this.angle);
      ctx.lineCap = 'round';
      const ph = this.walkPhase, amt = this.moveAmt;
      const panic = this.panicT > 0 || this.burning > 0;
      drawFeet(ctx, ph, amt, L.shoe);
      if (L.longHair) ell(ctx, -4, 0, 4.5, 4, L.hair);
      if (L.dress) ellO(ctx, -1, 0, 7.6, 10.4, this.tint(L.tunicDark));
      ellO(ctx, 0, 0, 6, 8.5, this.tint(L.tunic));
      if (L.apron) { ctx.fillStyle = L.apron; ctx.fillRect(1.5, -4.8, 4.3, 9.6); }
      seg(ctx, -1.5, -6.5, -1.5, 6.5, 'rgba(0,0,0,0.18)', 1.2);  // kemer
      // eller
      if (panic) {
        const j = Math.sin(game.t * 30) * 1.2;
        circO(ctx, 8 + j, -6, 2.1, L.skin); circO(ctx, 8 - j, 6, 2.1, L.skin);
      } else {
        const sw = Math.sin(ph) * 3.2 * amt;
        circO(ctx, 1 + sw, -8.3, 2.1, L.skin);
        circO(ctx, 1 - sw, 8.3, 2.1, L.skin);
        if (L.basket) {
          ellO(ctx, 2 - sw, 11.5, 4, 3.2, '#9a7440');
          circ(ctx, 1 - sw, 11, 1.2, '#b8322a'); circ(ctx, 3.2 - sw, 12, 1.2, '#c9402e'); circ(ctx, 2 - sw, 10.4, 1.1, '#7fa83a');
        }
      }
      // baş
      if (L.hat === 2) {
        ctx.fillStyle = this.tint(L.tunicDark);
        ctx.beginPath(); ctx.moveTo(-8.5, 0); ctx.lineTo(-2.5, -4.3); ctx.lineTo(-2.5, 4.3); ctx.closePath(); ctx.fill();
        circO(ctx, 0.5, 0, 5.6, this.tint(L.tunicDark));
        ell(ctx, 3.4, 0, 1.9, 3, L.skin);
      } else {
        circO(ctx, 0.5, 0, 5, L.hair);
        if (L.hat !== 1) ell(ctx, 3.6, 0, 1.8, 2.9, L.skin);
        if (L.hat === 1) {
          circO(ctx, 0.5, 0, 8.5, '#d8b860');
          circ(ctx, 0.5, 0, 4.8, '#c9a650');
          ctx.strokeStyle = '#7a4a26'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0.5, 0, 5, 0, TAU); ctx.stroke();
        } else if (L.hat === 3) {
          ctx.fillStyle = L.hatColor;
          ctx.beginPath(); ctx.arc(0.5, 0, 5.3, Math.PI * 0.5, Math.PI * 1.5); ctx.closePath(); ctx.fill();
          seg(ctx, -4.5, 1, -7.5, 2.5, L.hatColor, 1.6);
        } else if (L.hat === 4) {
          circO(ctx, 0, 0, 5.3, L.hatColor);
          ell(ctx, 3.8, 0, 2.2, 4.4, darker(L.hatColor, 0.3));
        }
      }
      ctx.restore();
    }
  }

  /* ================================================================ MUHAFIZ */
  const GSTANCE = { raise: 0.3, glint: 0.3, hold: 0.6, total: 1.2, chance: 0.35, captain: 0.6 };
  class Guard extends NPC {
    constructor(x, y, o = {}) {
      super(x, y, { r: 12, mass: 1.6, friction: 9, type: 'guard', kind: 'actor', team: 'guard', hp: 80, name: 'Kraliyet Muhafızı', corpseLife: 12 });
      this.patrol = (o.patrol && o.patrol.length) ? o.patrol : [{ x, y }];
      this.pIdx = 0; this.pDir = 1;
      this.state = 'patrol';
      this.canSee = false;
      this.reinforcement = !!o.reinforcement;
      this.leaving = false; this.leaveT = 0;
      this.captain = !!o.captain;
      this.weapon = o.weapon || (Math.random() < 0.6 ? 'spear' : 'sword');
      this.alertPos = { x, y }; this.searchPos = { x, y }; this.lastSeen = { x, y };
      this.searchT = 0; this.lostT = 0; this.windT = 0; this.attackCD = 0; this.strikeT = 0;
      this.baseLook = Math.random() * TAU;
      this.retIdx = 0;
      this.lamp = { radius: 125, color: [255, 184, 96], intensity: 0.75, flicker: 0.35 };
      this.dayPatrol = this.patrol; this.nightPatrol = (o.nightPatrol && o.nightPatrol.length) ? o.nightPatrol : null;
      // savunma duruşu (P2.2): kaldırma → parıltı (savuşturur) → blok. Karar muhafızın kendi ritminde, oyuncu girdisine anlık tepki yok.
      this.stanceT = 0; this.stanceCD = 1.5;
    }

    get stancePhase() {
      if (this.stanceT <= 0) return null;
      const e = GSTANCE.total - this.stanceT;
      return e < GSTANCE.raise ? 'raise' : e < GSTANCE.raise + GSTANCE.glint ? 'glint' : 'hold';
    }
    /** Combat kancası: duruşta önden gelen kılıcı tutar; parıltıda savuşturur; ağır vuruş duruşu kırar. */
    defend(game, amount, inf) {
      const ph = this.stancePhase;
      if (!ph || ph === 'raise' || this.dead || (inf.kind || 'slash') !== 'slash') return 1;
      const s = inf.source;
      let ax, ay;
      if (inf.kx || inf.ky) { ax = -inf.kx; ay = -inf.ky; } else if (s) { ax = s.x - this.x; ay = s.y - this.y; } else return 1;
      const ang = Math.atan2(ay, ax);
      if (Math.abs(U.angleDiff(this.angle, ang)) > 1.13) return 1;
      const C = LV.Combat, hx = this.x + Math.cos(ang) * 12, hy = this.y + Math.sin(ang) * 12;
      if (inf.heavy || inf.guardBreak) {
        this.stanceT = 0; this.stanceCD = 3; this.stun = Math.max(this.stun, 0.5);
        if (C) C.guardFx(game, hx, hy, ang, 'break');
        return 0.7;
      }
      if (ph === 'glint' && s && s === game.player && !s.mount) {
        s.stun = Math.max(s.stun || 0, 0.6); s.attackCD = Math.max(s.attackCD || 0, 0.5); s.riposteT = 0;
        LV.Physics.impulse(s, Math.cos(ang) * 140, Math.sin(ang) * 140);
        if (C) { C.guardFx(game, hx, hy, ang, 'parry'); C.hitstop(game, 0.06); C.shake(game, 3); }
        if (game.particles) LV.Particles.text(game, s.x, s.y - 24, 'Savuşturuldu!', '#9fd0ff', 14);
        sfx('hit', hx, hy);
        emit(game, 'guardparry', { guard: this });
        this.stanceT = GSTANCE.hold * 0.5;                      // savuşturdu: kısa süre daha tutar
        return 0;
      }
      if (C) C.guardFx(game, hx, hy, ang, 'block');
      sfx('hit', hx, hy);
      return 0.3;
    }
    beginStance() { this.stanceT = GSTANCE.total; this.state = 'chase'; this.windT = 0; if (LV.Combat) { LV.Combat.releaseToken(this); LV.Combat.clearTelegraph(this); } }

    update(dt, game) {
      this.commonTimers(dt);
      if (this.attackCD > 0) this.attackCD -= dt;
      if (this.strikeT > 0) this.strikeT -= dt;
      if (this.stanceCD > 0) this.stanceCD -= dt;
      if (this.stanceT > 0) { this.stanceT -= dt; if (this.stanceT <= 0) this.stanceCD = 2.5; }
      if (this.dead) { this.interactLabel = null; this.updateCorpse(dt, game); return; }
      this.interactLabel = LV.Wanted && LV.Wanted.guardLabel ? LV.Wanted.guardLabel(game, this) : null;   // teslim ol / ceza (P2.3)
      const NV = LV.Nav, level0 = wantedLevel(game);
      // gece / gündüz devriyesi (P2.2)
      const want = this.nightPatrol && isNight(game) ? this.nightPatrol : this.dayPatrol;
      if (want !== this.patrol && this.state === 'patrol') { this.patrol = want; this.pIdx = 0; this.pDir = 1; }
      // uzak devriye: 5 Hz fiziksiz (aranma yokken; görüş/takip Wanted'da değişmez)
      if (NV && level0 <= 0 && this.state === 'patrol' && !this.leaving && !(this.stun > 0) && !(this.burning > 0) && NV.isFar(game, this)) {
        this.lodAcc = (this.lodAcc || 0) + dt;
        if (this.lodAcc < 0.2) return;
        const ldt = this.lodAcc; this.lodAcc = 0;
        this.light = isNight(game) ? this.lamp : null;
        this.patrolStep(ldt, game, true);
        return;
      }
      this.lodAcc = 0;
      this.light = isNight(game) ? this.lamp : null;
      this.animate(dt);
      if (this.stun > 0) {
        this.windT = 0; this.stanceT = 0; if (this.state === 'attack') this.state = 'chase';
        LV.Physics.integrate(game, this, dt, 0.2); return;
      }
      if (this.burnPanic(dt, game)) return;

      const W = game.wanted, level = wantedLevel(game), p = game.player;
      const pDead = !p || p.dead;
      const st = this.state;
      if ((level <= 0 || pDead) && (st === 'chase' || st === 'attack' || st === 'search' || st === 'alert')) { this.beginReturn(); this.stanceT = 0; }
      if (this.leaving) { this.updateLeave(dt, game); return; }
      if (this.canSee && level > 0 && !pDead && this.state !== 'attack') this.state = 'chase';

      const speed = 150 + level * 12;
      const go = (x, y, sp) => (NV ? NV.navTo(game, this, x, y, sp, dt, { arrive: 8 }) === 1 : steerTo(game, this, x, y, sp, dt, 9));
      switch (this.state) {
        case 'chase': {
          const tb = p.mount || p;
          if (this.canSee) { this.lastSeen.x = tb.x; this.lastSeen.y = tb.y; this.lostT = 0; } else this.lostT += dt;
          const d = U.dist(this.x, this.y, tb.x, tb.y);
          const reach = 48 + (tb === p ? 0 : tb.r - 10);
          if (this.stanceT > 0) {                                   // duruşta: yerinde, oyuncuya dönük, saldırmaz
            this.idle(dt, game);
            this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * 8));
            break;
          }
          if (this.canSee && d <= reach + 30 && this.attackCD > 0.25 && this.stanceCD <= 0 && tb === p) {
            this.stanceCD = 1.4;                                    // karar penceresi (oyuncu girdisinden bağımsız)
            if (Math.random() < (this.captain ? GSTANCE.captain : GSTANCE.chance)) { this.beginStance(); break; }
          }
          if (this.canSee && d <= reach) {
            this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * 12));
            const C = LV.Combat;
            if (this.attackCD <= 0 && (!C || C.token(game, this, 'melee', 1.4))) {
              this.state = 'attack'; this.windT = 0.35;
              const spear = this.weapon === 'spear';
              if (C) C.telegraph(game, this, { shape: 'arc', range: spear ? 62 : 54, arc: spear ? 1.1 : 1.7, t: 0.35, danger: 0, track: true });
            } else this.idle(dt, game);
            break;
          }
          if (this.lostT > 1.4) {
            const ls = (W && W.lastSeen) || this.lastSeen;
            this.state = 'search'; this.searchPos.x = ls.x; this.searchPos.y = ls.y;
            this.searchT = U.rnd(4, 6); this.tgt.x = ls.x; this.tgt.y = ls.y; this.waitT = 0;
            break;
          }
          let tx = this.lastSeen.x, ty = this.lastSeen.y;
          if (!this.canSee && W && W.lastSeen) { tx = W.lastSeen.x; ty = W.lastSeen.y; }
          go(tx, ty, speed);                                         // engelleri dolaşarak takip
          break;
        }
        case 'attack': {
          const tb = p.mount || p;
          this.idle(dt, game);
          this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * 12));
          this.windT -= dt;
          if (this.windT <= 0) {
            const spear = this.weapon === 'spear';
            swordAttack(game, this, this.angle, { damage: 10, range: spear ? 62 : 54, arc: spear ? 1.1 : 1.7, knock: 320 });
            LV.Physics.impulse(this, Math.cos(this.angle) * 90 * this.mass, Math.sin(this.angle) * 90 * this.mass);
            this.attackCD = 1.1; this.strikeT = 0.22; this.state = 'chase';
            if (LV.Combat) { LV.Combat.releaseToken(this); LV.Combat.clearTelegraph(this); }
          }
          break;
        }
        case 'alert': {
          const arrived = go(this.alertPos.x, this.alertPos.y, speed * 0.9);
          if (arrived || this.stuckCheck(dt)) {
            this.stuckT = 0;
            this.state = 'search'; this.searchPos.x = this.alertPos.x; this.searchPos.y = this.alertPos.y;
            this.searchT = U.rnd(3.5, 5); this.tgt.x = this.x; this.tgt.y = this.y; this.waitT = 0.6;
          }
          break;
        }
        case 'search': {
          this.searchT -= dt;
          if (this.waitT > 0) {
            this.waitT -= dt; this.idle(dt, game);
            this.angle += Math.sin(game.t * 2.4 + this.id) * dt * 2.6;   // etrafa bakın
          } else {
            const arrived = steerTo(game, this, this.tgt.x, this.tgt.y, 85, dt, 8);
            if (arrived || this.stuckCheck(dt)) {
              this.stuckT = 0; this.waitT = U.rnd(0.6, 1.3);
              for (let i = 0; i < 5; i++) {
                const a = Math.random() * TAU, dd = 30 + Math.random() * 80;
                const nx = this.searchPos.x + Math.cos(a) * dd, ny = this.searchPos.y + Math.sin(a) * dd;
                if (freeSpot(game, nx, ny, this.r)) { this.tgt.x = nx; this.tgt.y = ny; break; }
              }
            }
          }
          if (this.searchT <= 0) this.beginReturn();
          break;
        }
        case 'return': {
          const pt = this.patrol[this.retIdx] || this.patrol[0];
          const arrived = go(pt.x, pt.y, 85);
          if (arrived || (this.stuckCheck(dt) && U.dist2(this.x, this.y, pt.x, pt.y) < 60 * 60)) {
            this.state = 'patrol'; this.pIdx = this.retIdx; this.waitT = U.rnd(0.5, 1.5); this.baseLook = this.angle; this.stuckT = 0;
          }
          break;
        }
        default: this.patrolStep(dt, game, false);
      }
    }

    /** Devriye: noktalar arası A* (yakında fizikli navTo, uzakta fiziksiz farStep). */
    patrolStep(dt, game, far) {
      const NV = LV.Nav, night = isNight(game);
      if (this.waitT > 0) {
        this.waitT -= dt;
        if (!far) { this.idle(dt, game); this.angle = this.baseLook + Math.sin(game.t * 1.1 + this.id) * 0.9; }
        return;
      }
      if (this.pIdx >= this.patrol.length) this.pIdx = 0;
      const pt = this.patrol[this.pIdx], sp = night ? 56 : 66;
      let r;
      if (!NV) r = steerTo(game, this, pt.x, pt.y, sp, dt, 8) ? 1 : 0;
      else r = far ? NV.farStep(game, this, pt.x, pt.y, sp, dt) : NV.navTo(game, this, pt.x, pt.y, sp, dt, { arrive: 8 });
      if (r !== 0) {                                               // vardı ya da nokta ulaşılamaz: sıradaki
        this.stuckT = 0;
        this.waitT = this.patrol.length === 1 ? U.rnd(3, 6) : U.rnd(1.2, 3);
        this.baseLook = this.angle;
        if (this.patrol.length > 1) {
          if (this.pIdx + this.pDir >= this.patrol.length || this.pIdx + this.pDir < 0) this.pDir = -this.pDir;
          this.pIdx += this.pDir;
        }
      }
    }

    beginReturn() {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < this.patrol.length; i++) {
        const d = U.dist2(this.x, this.y, this.patrol[i].x, this.patrol[i].y);
        if (d < bd) { bd = d; bi = i; }
      }
      this.retIdx = bi; this.state = 'return'; this.windT = 0; this.stuckT = 0;
    }
    updateLeave(dt, game) {
      this.leaveT += dt;
      const pt = this.patrol[0];
      const arrived = steerTo(game, this, pt.x, pt.y, 90, dt, 8);
      if (arrived || this.leaveT > 25) this.remove = true;
    }

    /** Wanted çağırır: verilen noktaya koş. */
    alert(game, x, y) {
      if (this.dead || this.leaving) return;
      if (this.state === 'attack' || (this.state === 'chase' && this.canSee)) return;
      this.state = 'alert';
      this.alertPos.x = x; this.alertPos.y = y;
      this.stuckT = 0;
      if (this.sayCD <= 0 && !this.bubble) { this.say('?', 1, '#ffd75e'); this.sayCD = 2; }
    }
    resetAI() {
      this.canSee = false; this.windT = 0; this.lostT = 0;
      if (this.state !== 'patrol') this.beginReturn();
    }
    dismiss() { this.leaving = true; this.leaveT = 0; this.canSee = false; this.state = 'return'; }
    onInteract(game) { if (LV.Wanted && LV.Wanted.talk) LV.Wanted.talk(game, this); }

    onHurt(game, info) {
      const g = game || LV.game, src = info && info.source;
      if (!g || this.dead || !src || src !== g.player || this.leaving) return;
      this.state = 'chase'; this.canSee = true; this.lostT = 0;
      this.lastSeen.x = src.x; this.lastSeen.y = src.y;
      this.angle = Math.atan2(src.y - this.y, src.x - this.x);
      if (this.sayCD <= 0) { this.say(U.choice(['Seni alçak!', 'Kraliyete saldırı!', 'Teslim ol!']), 1.5, '#ff9a8a'); this.sayCD = 2.5; }
    }

    draw(ctx, game) {
      if (this.dead) { drawCorpse(ctx, this, '#9e1b1b', '#b9c0c8', 1.05, '#4a4f56'); return; }
      this.drawShadow(ctx, 0.95);
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(this.angle);
      ctx.lineCap = 'round';
      const ph = this.walkPhase, amt = this.moveAmt;
      drawFeet(ctx, ph, amt, '#4a4f56');
      if (this.captain) drawCloak(ctx, 4 + amt * 3, Math.sin(ph) * amt, this.tint('#5e1010'), '#3a0a0a', 8.5);
      const spear = this.weapon === 'spear';
      if (!spear) {   // kalkan (sol)
        circO(ctx, 3, -10.5, 6.6, this.tint('#7a1616'));
        ctx.strokeStyle = '#c9a14a'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(3, -10.5, 6, 0, TAU); ctx.stroke();
        circ(ctx, 3, -10.5, 1.8, '#d8b04e');
      }
      // zincir zırh + tabard
      ellO(ctx, 0, 0, 7, 9.6, this.tint('#7b8087'));
      ctx.fillStyle = this.tint('#a11d1d'); ctx.fillRect(-6, -4.6, 12, 9.2);
      ctx.strokeStyle = '#d8b04e'; ctx.lineWidth = 0.8; ctx.strokeRect(-6, -4.6, 12, 9.2);
      ctx.fillStyle = '#e2b84a';   // altın taç
      ctx.beginPath();
      ctx.moveTo(-2.6, 1.8); ctx.lineTo(-2.6, -1.6); ctx.lineTo(-1.3, 0); ctx.lineTo(0, -2.2);
      ctx.lineTo(1.3, 0); ctx.lineTo(2.6, -1.6); ctx.lineTo(2.6, 1.8); ctx.closePath(); ctx.fill();
      circO(ctx, 0, -8.2, 3.8, '#a7adb5');   // omuzluklar
      circO(ctx, 0, 8.2, 3.8, '#a7adb5');
      // silah
      const wind = this.windT > 0 && this.state === 'attack';
      const flash = wind && ((game.t * 20) | 0) % 2 === 0;
      const sph = this.stancePhase;
      if (sph) {
        // savunma duruşu: silah göğsün önünde çapraz; kaldırırken yükselir; parıltıda ağız beyaz-mavi parlar (savuşturur: vurma!)
        const k = sph === 'raise' ? U.clamp((GSTANCE.total - this.stanceT) / GSTANCE.raise, 0, 1) : 1;
        const glint = sph === 'glint';
        if (spear) {
          const x = 4 + 6 * k;
          seg(ctx, x, -14 * k - 2, x, 14 * k + 2, '#6b4a2a', 2.4);
          ctx.fillStyle = glint ? '#e8f4ff' : '#c9ced4';
          ctx.beginPath(); ctx.moveTo(x - 2.2, -14 * k - 2); ctx.lineTo(x, -14 * k - 10); ctx.lineTo(x + 2.2, -14 * k - 2); ctx.closePath(); ctx.fill();
          circO(ctx, x, -6, 2.3, '#5a5f66'); circO(ctx, x, 6, 2.3, '#5a5f66');
        } else {
          drawSword(ctx, 8, 7, -1.25 * k + 0.5 * (1 - k), 21, glint ? '#e8f4ff' : '#d5dae0');
          circO(ctx, 8, 7, 2.3, '#5a5f66'); circO(ctx, 8, -5, 2.3, '#5a5f66');
        }
        if (glint) {
          ctx.globalAlpha = 0.45 + 0.35 * Math.sin(game.t * 30);
          circ(ctx, 11, 0, 4.5, '#bfe2ff');
          ctx.globalAlpha = 1;
        }
      } else if (spear) {
        const thrust = wind ? -6 * (1 - this.windT / 0.35) : (this.strikeT > 0 ? 12 * (this.strikeT / 0.22) : 0);
        const tip = 32 + thrust;
        seg(ctx, -12 + thrust, 8.5, tip - 4, 8.5, '#6b4a2a', 2.2);
        ctx.fillStyle = flash ? '#ffffff' : '#c9ced4';
        ctx.beginPath(); ctx.moveTo(tip - 5, 6.3); ctx.lineTo(tip + 4, 8.5); ctx.lineTo(tip - 5, 10.7); ctx.closePath(); ctx.fill();
        if (this.light) {   // mızrak ucunda fener
          seg(ctx, tip - 10, 8.5, tip - 10, 12, '#2a2016', 0.9);
          ctx.fillStyle = '#3a2a16'; ctx.fillRect(tip - 12, 11.5, 4, 4.5);
          circ(ctx, tip - 10, 13.7, 1.5, '#ffd27a');
          ctx.globalAlpha = 0.3 + 0.12 * Math.sin(game.t * 8 + this.id);
          circ(ctx, tip - 10, 13.7, 5.5, '#ffb050');
          ctx.globalAlpha = 1;
        }
        circO(ctx, 4 + thrust * 0.6, 8.5, 2.3, '#5a5f66');
        if (flash) { ctx.fillStyle = 'rgba(255,240,200,0.8)'; ctx.beginPath(); ctx.arc(tip + 4, 8.5, 3, 0, TAU); ctx.fill(); }
      } else {
        let sa = 0.5, hx = 3, hy = 8.6;
        if (wind) { sa = -1.1; hx = -2; hy = 9; }
        else if (this.strikeT > 0) { const k = 1 - this.strikeT / 0.22; sa = -1.1 + 2.4 * k; hx = Math.cos(sa) * 9; hy = Math.sin(sa) * 9; }
        drawSword(ctx, hx, hy, sa, 21, flash ? '#ffffff' : '#d5dae0');
        circO(ctx, hx, hy, 2.3, '#5a5f66');
        if (this.light) {
          ctx.fillStyle = '#3a2a16'; ctx.fillRect(-4, -12.5, 4, 4.5);
          circ(ctx, -2, -10.2, 1.5, '#ffd27a');
        }
      }
      // miğfer
      if (this.captain) ell(ctx, -4, 0, 5, 1.8, '#b51c1c');
      circO(ctx, 0.5, 0, 5.8, this.tint('#b9c0c8'));
      ell(ctx, -0.5, -1.5, 3, 2, 'rgba(255,255,255,0.28)');
      seg(ctx, -5, 0, 6, 0, '#8a929b', 1.5);
      seg(ctx, 5.4, -2.6, 5.4, 2.6, '#2a2e33', 1.3);
      ctx.restore();
    }
  }

  /* ================================================================ HAYDUT */
  const BANDIT_IDLE = ['Bugün kimi soysak?', 'Ateşe odun at!', 'Kara Doruk sinirli bugün...', 'Şu kasaba yolu bereketli.', 'Hah! Şansıma bak.'];
  const BANDIT_AGGRO = ['Hey! Yakalayın!', 'Bir yabancı!', 'Baltalara!', 'Kesesi dolu görünüyor!'];

  /* Haydut türleri (P2.1). variant: null (baltalı) | 'archer' (okçu) | 'shield' (kalkanlı). Lider: Kara Doruk.
     Kamp sırası deterministik (populate indeksi) → kayıt anahtarları değişmez. */
  const BV = {
    archer: { hp: 34, dmg: 6, r: 10.5, mass: 1, name: 'Haydut Okçu', xp: 30, run: 128 },
    shield: { hp: 62, dmg: 7, r: 12, mass: 1.6, name: 'Kalkanlı Haydut', xp: 35, run: 112 },
  };
  const ARCHER = { keepMin: 135, keepMax: 330, aim: 0.85, cd: 2.6, speed: 470, turn: 6, snap: 0.35 };
  const LEADER = { slamR: 96, slamT: 1.0, slamDmg: 24, chargeT: 0.75, chargeLen: 300, chargeSpd: 620, chargeDmg: 18, cd: 7.5 };
  function cmb() { return LV.Combat || null; }

  class Bandit extends NPC {
    constructor(x, y, o = {}) {
      const leader = !!o.leader;
      const V = leader ? null : BV[o.variant] || null;
      super(x, y, {
        r: leader ? 15 : V ? V.r : 11, mass: leader ? 2.4 : V ? V.mass : 1.1, friction: 9,
        type: leader ? 'banditLeader' : 'bandit', kind: 'actor', team: 'bandit',
        hp: leader ? 240 : V ? V.hp : 45, name: leader ? 'Kara Doruk' : V ? V.name : 'Haydut', corpseLife: 14,
      });
      this.leader = leader;
      this.variant = V ? o.variant : null;
      this.dmg = leader ? 16 : V ? V.dmg : 9;
      if (V) this.xpValue = V.xp;
      this.state = 'idle';
      this.aggroT = Math.random() * 0.25;
      this.windT = 0; this.windMax = 0.3; this.attackCD = 0; this.strikeT = 0;
      this.power = false; this.swings = 0;
      this.shieldBreakT = 0; this.rally = 0; this.clangCD = 0;
      this._losT = 0; this._los = false;
      this.spec = null; this.specialCD = 2.5; this.cried = false; this.enraged = false; this.chargeHit = false; this.chargeT = 0;
      this.chatCD = U.rnd(4, 14);
      this.hood = leader ? '#2a2422' : this.variant === 'archer' ? '#3d4a2a' : U.choice(['#3b2f25', '#4a3a28', '#2f2a22', '#4b2e22']);
      this.mask = !leader && Math.random() < 0.5;
      this.leather = U.choice(['#6a4a2e', '#5e4128', '#73502f']);
    }

    runSpeed() { return (this.leader ? 122 : this.variant ? BV[this.variant].run : 138) * (this.rally > 0 ? 1.25 : 1); }

    /** Saldırıyı bitir/iptal et: jeton ve gösterge bırakılır. */
    endAttack() { const C = cmb(); if (C) { C.releaseToken(this); C.clearTelegraph(this); } this.windT = 0; }

    update(dt, game) {
      this.commonTimers(dt);
      if (this.attackCD > 0) this.attackCD -= dt;
      if (this.strikeT > 0) this.strikeT -= dt;
      if (this.shieldBreakT > 0) this.shieldBreakT -= dt;
      if (this.rally > 0) this.rally -= dt;
      if (this.clangCD > 0) this.clangCD -= dt;
      if (this.staggered > 0) this.staggered -= dt;
      if (this.openT > 0) this.openT -= dt;
      if (this.dead) { this.updateCorpse(dt, game); return; }
      this.animate(dt);
      if (this.stun > 0) {
        this.windT = 0; this.spec = null;
        if (this.state === 'attack' || this.state === 'special' || this.state === 'charging') this.state = 'aggro';
        LV.Physics.integrate(game, this, dt, 0.2); return;
      }
      if (this.burnPanic(dt, game)) { if (this.windT > 0 || this.state === 'attack') { this.endAttack(); this.state = 'aggro'; } return; }

      const p = game.player, alive = p && !p.dead;
      const tb = alive ? (p.mount || p) : null;
      if ((this.state === 'idle' || this.state === 'return') && alive) {
        this.aggroT -= dt;
        if (this.aggroT <= 0) {
          this.aggroT = 0.25;
          if (U.dist2(this.x, this.y, tb.x, tb.y) < 320 * 320 && LV.Physics.los(game, this.x, this.y, tb.x, tb.y)) this.aggro(game, true);
        }
      }
      if (alive) { this._losT -= dt; if (this._losT <= 0) { this._losT = 0.2; this._los = LV.Physics.los(game, this.x, this.y, tb.x, tb.y); } }

      // yaralı haydut bir kez geri çekilir — hazırlıktayken de (jeton ve gösterge bırakılır; lider çekilmez)
      if (alive && !this.leader && !this.retreated && this.hp < this.maxHp * 0.3 && (this.state === 'aggro' || this.state === 'attack')) {
        this.endAttack(); this.retreated = true; this.state = 'retreat'; this.actT = 2.5;
        if (this.sayCD <= 0) { this.say(U.choice(['Geri çekiliyorum!', 'Kapatın beni!']), 1.4, '#ffcf9a'); this.sayCD = 3; }
      }
      switch (this.state) {
        case 'aggro': {
          if (!alive) { this.endAttack(); this.state = 'return'; break; }
          if (U.dist2(this.x, this.y, this.home.x, this.home.y) > 900 * 900) {
            this.endAttack(); this.state = 'return';
            if (this.sayCD <= 0) { this.say(this.leader ? 'Kaç bakalım, korkak!' : 'Tch... kaçtı.', 1.6, '#ffcf9a'); this.sayCD = 3; }
            break;
          }
          const d = U.dist(this.x, this.y, tb.x, tb.y);
          if (this.variant === 'archer') { this.archerAggro(dt, game, tb, d); break; }
          if (this.leader && this.leaderSpecial(dt, game, tb, d)) break;
          const reach = (this.leader ? 54 : 44) + (tb === p ? 0 : (tb.r - 10) * 0.6);
          const C = cmb();
          if (d <= reach) {
            this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * 10));
            if (this.attackCD <= 0 && (!C || C.token(game, this, 'melee', 1.6, this.leader))) this.beginMelee(game);
            else this.support(dt, game, tb, reach);
          } else if (!this.leader && C && d <= reach + 60 && !C.hasToken(this) && C.tokens('melee') >= 2) this.support(dt, game, tb, reach);
          else this.chase(dt, game, tb, reach);
          break;
        }
        case 'retreat': {
          this.actT -= dt;
          const L = this.leaderNear(game);
          const hx = L ? L.x + (this.x > L.x ? 30 : -30) : this.home.x, hy = L ? L.y + 24 : this.home.y;
          if (LV.Nav) LV.Nav.navTo(game, this, hx, hy, this.runSpeed(), dt, { arrive: 20 }); else steerTo(game, this, hx, hy, this.runSpeed(), dt, 9);
          if (this.actT <= 0 || !alive) this.state = alive ? 'aggro' : 'return';
          break;
        }
        case 'attack': {
          if (!alive) { this.endAttack(); this.state = 'return'; break; }
          this.idle(dt, game);
          const turn = this.variant === 'archer' ? ARCHER.turn : (this.power ? 4 : 10);
          this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * turn));
          this.windT -= dt;
          if (this.windT <= 0) {
            if (this.variant === 'archer') this.loose(game);
            else this.strike(game);
          }
          break;
        }
        case 'special': this.updateSpecial(dt, game, tb); break;
        case 'charging': this.updateCharge(dt, game, tb); break;
        case 'recover': {
          this.idle(dt, game); this.actT -= dt;
          if (this.actT <= 0) this.state = alive ? 'aggro' : 'return';
          break;
        }
        case 'return': {
          const arrived = steerTo(game, this, this.home.x, this.home.y, 110, dt, 8);
          if (this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 4 * dt);
          if (arrived || (this.stuckCheck(dt) && U.dist2(this.x, this.y, this.home.x, this.home.y) < 100 * 100)) { this.state = 'idle'; this.waitT = 1; this.stuckT = 0; }
          break;
        }
        default: { // idle — kampta oyalan
          if (this.waitT > 0) { this.waitT -= dt; this.idle(dt, game); }
          else {
            const arrived = steerTo(game, this, this.tgt.x, this.tgt.y, 45, dt, 7);
            if (arrived || this.stuckCheck(dt)) {
              this.stuckT = 0; this.waitT = U.rnd(2, 5);
              for (let i = 0; i < 5; i++) {
                const a = Math.random() * TAU, dd = Math.random() * 180;
                const nx = this.home.x + Math.cos(a) * dd, ny = this.home.y + Math.sin(a) * dd;
                if (freeSpot(game, nx, ny, this.r)) { this.tgt.x = nx; this.tgt.y = ny; break; }
              }
            }
          }
          this.chatCD -= dt;
          if (this.chatCD <= 0) { this.chatCD = U.rnd(10, 22); if (!this.bubble) this.say(U.choice(BANDIT_IDLE), 2.4, '#e8d6b8'); }
        }
      }
    }

    /* ---- yakın dövüş: hazırlık (gösterge) → vuruş */
    beginMelee(game) {
      const bash = this.variant === 'shield' && this.swings % 2 === 1;
      this.power = this.leader && this.swings % 3 === 2;
      this.bash = bash;
      this.windMax = this.leader ? (this.power ? 0.7 : 0.45) * (this.enraged ? 0.85 : 1) : bash ? 0.45 : 0.32;
      this.windT = this.windMax;
      this.state = 'attack';
      const C = cmb();
      if (C) C.telegraph(game, this, { shape: 'arc', range: this.power ? 80 : bash ? 48 : this.leader ? 62 : 52, arc: this.power ? 3.4 : bash ? 1.3 : 1.8,
        t: this.windMax, danger: this.power ? 1 : 0, track: true });
      if (this.power) this.say('Haaaa!', 0.9, '#ff7a5a');
    }
    strike(game) {
      const pw = this.power, bash = this.bash;
      swordAttack(game, this, this.angle, bash
        ? { damage: 6, range: 48, arc: 1.3, knock: 540, kind: 'impact' }
        : { damage: pw ? 22 : this.dmg, range: pw ? 80 : (this.leader ? 62 : 52), arc: pw ? 3.4 : 1.8, knock: pw ? 620 : 360, heavy: pw });
      if (pw) shake(game, 6);
      LV.Physics.impulse(this, Math.cos(this.angle) * 80 * this.mass, Math.sin(this.angle) * 80 * this.mass);
      this.swings++;
      this.attackCD = (this.leader ? (pw ? 1.6 : 1.3) : this.variant === 'shield' ? 1.6 : 1.2) * (this.rally > 0 || this.enraged ? 0.8 : 1);
      this.strikeT = 0.24; this.state = 'aggro';
      if (this.variant === 'shield') this.openT = 0.6;          // vuruştan sonra kalkan açık: karşılık penceresi
      this.endAttack();
    }

    /* ---- takip (P2.2): A* ile engelleri dolaşır (görüş hattı açıksa navTo zaten düz gider) */
    chase(dt, game, tb, reach) {
      if (LV.Nav) LV.Nav.navTo(game, this, tb.x, tb.y, this.runSpeed(), dt, { arrive: reach * 0.8 });
      else steerTo(game, this, tb.x, tb.y, this.runSpeed(), dt, 9);
    }
    leaderNear(game) {
      const list = game.entities;
      for (let i = 0; i < list.length; i++) { const e = list[i]; if (e.leader && !e.dead && e !== this && U.dist2(e.x, e.y, this.x, this.y) < 600 * 600) return e; }
      return null;
    }
    /** Jetonsuz destek: kalkanlı okçuyu korur, diğerleri yandan kuşatır. Jeton almaz/bırakmaz. */
    support(dt, game, tb, reach) {
      let tx, ty, sp = this.runSpeed() * 0.65;
      const ar = this.variant === 'shield' ? this.archerAlly(game, tb) : null;
      if (ar) { tx = ar.x + (tb.x - ar.x) * 0.38; ty = ar.y + (tb.y - ar.y) * 0.38; sp = this.runSpeed(); }   // okçu ile oyuncu arasına gir
      else {
        const base = Math.atan2(this.y - tb.y, this.x - tb.x), side = (this.id & 1) ? 1 : -1;
        const a = base + side * 0.9, R = reach + 26;
        tx = tb.x + Math.cos(a) * R; ty = tb.y + Math.sin(a) * R;
      }
      if (!LV.Nav || LV.Nav.walkable(tx, ty)) steerTo(game, this, tx, ty, sp, dt, 9); else this.idle(dt, game);
      this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * 8));
    }
    archerAlly(game, tb) {
      const list = game.entities;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.variant !== 'archer' || e.dead || e.state === 'idle' || e.state === 'return') continue;
        if (U.dist2(e.x, e.y, this.x, this.y) < 320 * 320 && U.dist2(e.x, e.y, tb.x, tb.y) < 300 * 300) return e;
      }
      return null;
    }
    /** Okçu atış noktası: oyuncu çevresinde 10 aday; görüş hattı + yürünür + diğer okçulardan ≥70 px; en yakın olan. */
    archerSpot(game, tb) {
      const NV = LV.Nav;
      if (!NV) return null;
      const list = game.entities, others = [];
      for (let i = 0; i < list.length; i++) { const e = list[i]; if (e !== this && e.variant === 'archer' && !e.dead) others.push(e._spot || e); }
      let best = null, bs = Infinity;
      const R = (ARCHER.keepMin + ARCHER.keepMax) / 2, a0 = Math.atan2(this.y - tb.y, this.x - tb.x);
      for (let k = 0; k < 10; k++) {
        const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.55, x = tb.x + Math.cos(a) * R, y = tb.y + Math.sin(a) * R;
        if (!NV.walkable(x, y) || !LV.Physics.los(game, x, y, tb.x, tb.y)) continue;
        if (others.some((o) => U.dist2(o.x, o.y, x, y) < 70 * 70)) continue;
        const s = Math.hypot(x - this.x, y - this.y);
        if (s < bs) { bs = s; best = { x, y }; }
      }
      return best;
    }

    /* ---- okçu: mesafe koru, görüş hattı varken nişan al (çizgi gösterge), duvar/ağaç arkasına atış yok */
    archerAggro(dt, game, tb, d) {
      const dx = tb.x - this.x, dy = tb.y - this.y;
      // sonsuz oyalama yok: toplam 3 sn geri kaçtıktan sonra hançerle durup dövüşür; oyuncu uzaklaşınca kaçış hakkı dolar
      if (d < ARCHER.keepMin) this.kiteT = (this.kiteT || 0) + dt;
      else if (d > ARCHER.keepMin + 60) this.kiteT = Math.max(0, (this.kiteT || 0) - dt * 0.5);
      if (d < ARCHER.keepMin && this.kiteT > 3) {
        this.angle = U.lerpAngle(this.angle, Math.atan2(dy, dx), Math.min(1, dt * 10));
        const C = cmb();
        if (!(this.dagger > 0) && d <= 42 && this.attackCD <= 0 && (!C || C.token(game, this, 'melee', 1.2))) {
          if (C) C.telegraph(game, this, { shape: 'arc', range: 40, arc: 1.4, t: 0.35, danger: 0, track: true });
          this.dagger = 0.35;
        }
        if (this.dagger > 0) {
          this.dagger -= dt; this.idle(dt, game);
          if (this.dagger <= 0) { swordAttack(game, this, this.angle, { damage: 5, range: 40, arc: 1.4, knock: 260 }); this.attackCD = 1.3; this.strikeT = 0.2; this.endAttack(); }
        } else if (d > 40) steerTo(game, this, tb.x, tb.y, this.runSpeed() * 0.8, dt, 9);
        else this.idle(dt, game);
        return;
      }
      if (d < ARCHER.keepMin || !this._los || d > ARCHER.keepMax) {
        // atış noktası ara (saniyede bir), A* ile oraya yürü
        this.spotT = (this.spotT || 0) - dt;
        if (this.spotT <= 0) { this.spotT = 1; this._spot = this.archerSpot(game, tb); }
        const s = this._spot, back = d < ARCHER.keepMin ? 0.75 : 1;      // geri geri giderken yavaş
        if (s && LV.Nav) LV.Nav.navTo(game, this, s.x, s.y, this.runSpeed() * back, dt, { arrive: 14 });
        else if (d < ARCHER.keepMin) steerTo(game, this, this.x - dx / (d || 1) * 120, this.y - dy / (d || 1) * 120, this.runSpeed() * back, dt, 9);
        else this.chase(dt, game, tb, ARCHER.keepMax * 0.8);
        if (d < 48 && this.stuckCheck(dt) && this.attackCD <= 0) {   // köşeye sıkıştı: hançer
          this.stuckT = 0; swordAttack(game, this, Math.atan2(dy, dx), { damage: 5, range: 40, arc: 1.4, knock: 260 }); this.attackCD = 1.2; this.strikeT = 0.2;
        }
      } else {
        this._spot = null;
        this.idle(dt, game);
        this.angle = U.lerpAngle(this.angle, Math.atan2(dy, dx), Math.min(1, dt * 6));
        const C = cmb();
        if (this.attackCD <= 0 && C && C.token(game, this, 'ranged', ARCHER.aim + 0.4)) {
          this.state = 'attack'; this.windMax = this.windT = ARCHER.aim;
          C.telegraph(game, this, { shape: 'line', range: Math.min(d + 40, 380), w: 8, t: ARCHER.aim, danger: 0, track: true });
        }
      }
    }
    loose(game) {
      const C = cmb(), p = game.player, tb = p && (p.mount || p);
      const clear = tb && LV.Physics.los(game, this.x, this.y, tb.x, tb.y);
      if (C && clear) {
        // bırakış: nişan çizgisi hedefe yakınsa oyuncunun ŞU ANKİ konumuna (öngörüsüz → yana kaçan kurtulur)
        const ta = Math.atan2(tb.y - this.y, tb.x - this.x);
        const a = Math.abs(U.angleDiff(this.angle, ta)) < ARCHER.snap ? ta : this.angle;
        C.fireArrow(game, this, a, { speed: ARCHER.speed, dmg: this.respawned ? 5 : this.dmg });
        this.attackCD = ARCHER.cd + Math.random() * 0.5;
      }
      else this.attackCD = 0.5;                       // hedef saklandı: atış yok
      this.strikeT = 0.18; this.state = 'aggro';
      this.endAttack();
    }

    /* ---- Kara Doruk: Kül Yarması (kızıl daire, bloklanamaz), Hücum (turuncu çizgi, bloğu kırar), Savaş Narası (bir kez) */
    leaderSpecial(dt, game, tb, d) {
      if (this.windT > 0) return false;
      this.specialCD -= dt;
      const C = cmb();
      if (!C) return false;
      if (!this.cried && this.hp < this.maxHp * 0.5) {
        this.cried = true; this.spec = 'cry'; this.state = 'special'; this.actT = this.specT = 0.9;
        this.say('Kül ve kan! Bana!', 1.6, '#ff7a5a');
        C.releaseToken(this);
        return true;
      }
      if (this.specialCD > 0 || this.attackCD > 0.3) return false;
      if (d < LEADER.slamR + 10) {
        this.spec = 'slam'; this.state = 'special'; this.actT = this.specT = LEADER.slamT * (this.enraged ? 0.85 : 1);
        C.telegraph(game, this, { shape: 'circle', range: LEADER.slamR, t: this.specT, danger: 2 });
        this.say('Toprak yarılsın!', 1.1, '#ff7a5a');
        C.token(game, this, 'melee', this.specT + 0.3, true);
        return true;
      }
      if (d > 150 && d < 380 && this._los) {
        this.spec = 'charge'; this.state = 'special'; this.actT = this.specT = LEADER.chargeT;
        this.angle = Math.atan2(tb.y - this.y, tb.x - this.x);
        C.telegraph(game, this, { shape: 'line', range: LEADER.chargeLen, w: 34, t: this.specT, danger: 1, track: true });
        this.say('Ezerim seni!', 1.1, '#ff7a5a');
        C.token(game, this, 'melee', this.specT + 0.6, true);
        return true;
      }
      return false;
    }
    updateSpecial(dt, game, tb) {
      this.idle(dt, game);
      this.actT -= dt;
      // hücum nişanı ilk %60'ta oyuncuyu izler, sonra kilitlenir (yana kaçan kurtulur)
      if (this.spec === 'charge' && tb && this.actT > this.specT * 0.4) this.angle = U.lerpAngle(this.angle, Math.atan2(tb.y - this.y, tb.x - this.x), Math.min(1, dt * 6));
      if (this.spec === 'slam' && game.particles && Math.random() < dt * 20) {
        const a = Math.random() * TAU;
        LV.Particles.spawn(game, { x: this.x + Math.cos(a) * LEADER.slamR * 0.9, y: this.y + Math.sin(a) * LEADER.slamR * 0.9, vx: 0, vy: -20, life: 0.4, size: 2, size1: 0, color: '#ff8a4a', glow: true, drag: 2 });
      }
      if (this.actT > 0) return;
      const C = cmb();
      if (this.spec === 'slam') {
        const list = game.entities, R = LEADER.slamR;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (e === this || e.dead || e.remove || !(e.hp > 0) || (C && C.isFriendly(this, e))) continue;
          const dx = e.x - this.x, dy = e.y - this.y, dd = Math.hypot(dx, dy);
          if (dd - e.r > R) continue;
          const tgt = e.kind === 'mount' ? e.rider : e;
          if (!tgt) continue;
          applyDamage(game, tgt, LEADER.slamDmg, { source: this, kind: 'impact', kx: dx / (dd || 1) * 650, ky: dy / (dd || 1) * 650, unblockable: true });
        }
        shake(game, 8); dust(game, this.x, this.y + 4, 18, 220, '#6a5a48');
        sfx('explode', this.x, this.y);
        this.state = 'recover'; this.actT = 1.1;                 // cezalandırma penceresi
        this.specialCD = LEADER.cd * (this.enraged ? 0.8 : 1);
      } else if (this.spec === 'charge') {
        this.state = 'charging'; this.chargeT = LEADER.chargeLen / LEADER.chargeSpd; this.chargeHit = false;
        this.vx = Math.cos(this.angle) * LEADER.chargeSpd; this.vy = Math.sin(this.angle) * LEADER.chargeSpd;
        dust(game, this.x, this.y + 6, 8, 90);
      } else if (this.spec === 'cry') {
        this.enraged = true;
        const list = game.entities;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b.team === 'bandit' && !b.dead && U.dist2(b.x, b.y, this.x, this.y) < 420 * 420) { b.rally = 6; if (b !== this && b.aggro) b.aggro(game, false); }
        }
        if (game.particles) for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; LV.Particles.spawn(game, { x: this.x, y: this.y, vx: Math.cos(a) * 160, vy: Math.sin(a) * 160, life: 0.5, size: 3, size1: 0, color: '#ff7a3a', glow: true, drag: 3 }); }
        shake(game, 4);
        this.state = 'aggro'; this.specialCD = 2.5;
      }
      if (this.state !== 'charging') { this.spec = null; if (C) C.clearTelegraph(this); }
    }
    updateCharge(dt, game, tb) {
      this.chargeT -= dt;
      const r = LV.Physics.move(game, this, dt, 0);
      const p = game.player;
      if (tb && p && !p.dead && !this.chargeHit && U.dist2(this.x, this.y, tb.x, tb.y) < (this.r + tb.r + 6) ** 2) {
        this.chargeHit = true;
        const a = Math.atan2(tb.y - this.y, tb.x - this.x);
        applyDamage(game, p, LEADER.chargeDmg, { source: this, kind: 'impact', kx: Math.cos(a) * 600, ky: Math.sin(a) * 600, guardBreak: true });
        shake(game, 5);
      }
      if ((r && r.hitWall) || this.chargeT <= 0) {
        this.vx *= 0.2; this.vy *= 0.2;
        if (r && r.hitWall) { this.stun = Math.max(this.stun, 1.0); shake(game, 4); this.say('Hrrgh!', 0.9, '#ffcf9a'); }   // duvara gömüldü: açık
        this.state = 'recover'; this.actT = 0.8; this.spec = null;
        this.specialCD = LEADER.cd * (this.enraged ? 0.8 : 1);
        const C = cmb(); if (C) { C.clearTelegraph(this); C.releaseToken(this); }
      }
    }

    /* ---- kalkan: önden gelen kılıç/oku tutar; ağır vuruş ya da karşı darbe kalkanı düşürür; ateş, darbe, patlama geçer */
    defend(game, amount, inf) {
      if (this.variant !== 'shield' || this.dead || this.stun > 0.12 || this.shieldBreakT > 0) return 1;
      if (this.windT > 0 || this.openT > 0) return 1;              // kendi saldırısında kalkan açık
      const kind = inf.kind || 'slash';
      if (kind !== 'slash' && kind !== 'arrow') return 1;
      let ax, ay;
      if (inf.kx || inf.ky) { ax = -inf.kx; ay = -inf.ky; } else if (inf.source) { ax = inf.source.x - this.x; ay = inf.source.y - this.y; } else return 1;
      const ang = Math.atan2(ay, ax);
      if (Math.abs(U.angleDiff(this.angle, ang)) > 1.25) return 1;     // yandan / arkadan
      const C = cmb(), hx = this.x + Math.cos(ang) * 12, hy = this.y + Math.sin(ang) * 12;
      if (this.state !== 'aggro' && this.state !== 'attack') this.aggro(game, true);
      if (inf.heavy || inf.guardBreak) {
        this.shieldBreakT = 1.6; this.stun = Math.max(this.stun, 0.55);
        if (C) C.guardFx(game, hx, hy, ang, 'break');
        if (game.particles) LV.Particles.text(game, this.x, this.y - 22, 'Kalkan düştü!', '#ffcf7a', 13);
        return 0.5;
      }
      if (C) C.guardFx(game, hx, hy, ang, 'block');
      sfx('stone', hx, hy);
      if (this.clangCD <= 0) { this.say('Tang!', 0.5, '#dfe4ea'); this.clangCD = 2.5; }
      const s = inf.source;
      if (s && s === game.player && !s.mount) LV.Physics.impulse(s, Math.cos(ang) * 110, Math.sin(ang) * 110);   // saldıranı geri it
      return 0;
    }

    aggro(game, shout) {
      if (this.dead || this.state === 'aggro' || this.state === 'attack' || this.state === 'special' || this.state === 'charging' || this.state === 'recover' || this.state === 'retreat') return;
      this.state = 'aggro';
      if (shout && this.sayCD <= 0) {
        this.say(this.leader ? 'Öldürün onu!' : this.variant === 'archer' ? 'Okları hazırlayın!' : U.choice(BANDIT_AGGRO), 1.6, '#ff9a6a');
        this.sayCD = 3;
      }
      // sürü: yakındaki haydutlar da saldırır
      const list = game.entities;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b !== this && b.team === 'bandit' && !b.dead && b.aggro && U.dist2(b.x, b.y, this.x, this.y) < 380 * 380) b.aggro(game, false);
      }
    }

    onHurt(game, info) {
      const g = game || LV.game;
      if (!g || this.dead) return;
      // Kara Doruk'un duruşu: özel saldırı/güçlü savuruş hazırlığında vuruşla kesilmez, diğer anlarda kısa sendeler.
      // Savuşturma sendelemesi (staggered) korunur: lideri açmanın yolu savuşturmaktır.
      if (this.leader && !(this.staggered > 0)) {
        const armored = this.state === 'special' || this.state === 'charging' || (this.state === 'attack' && this.power);
        this.stun = armored || !(info && info.heavy) ? 0 : Math.min(this.stun, 0.3);   // yalnız ağır vuruş / karşı darbe sendeletir
      }
      this.aggro(g, true);
    }
    onDeath(game, info) { super.onDeath(game, info); this.endAttack(); }

    draw(ctx, game) {
      const s = this.leader ? 1.32 : 1;
      if (this.dead) { drawCorpse(ctx, this, this.leader ? '#8e1c1c' : this.leather, this.hood, s, '#2e2219'); return; }
      this.drawShadow(ctx, 0.95);
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(this.angle);
      ctx.scale(s, s);
      ctx.lineCap = 'round';
      const ph = this.walkPhase, amt = this.moveAmt;
      drawFeet(ctx, ph, amt, '#2e2219');
      if (this.leader) {
        // yırtık kızıl pelerin (öfkede korlar)
        const sway = Math.sin(ph * 0.5 + game.t * 2) * 1.5;
        ctx.fillStyle = this.tint(this.enraged ? '#a8261a' : '#8e1c1c');
        ctx.beginPath();
        ctx.moveTo(2, -9.5); ctx.quadraticCurveTo(-6, -13, -15, -8 + sway);
        ctx.lineTo(-17, -4 + sway); ctx.lineTo(-14.5, -1 + sway); ctx.lineTo(-18, 2 + sway); ctx.lineTo(-15, 5 + sway); ctx.lineTo(-16, 8.5 + sway);
        ctx.quadraticCurveTo(-6, 13, 2, 9.5); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = this.enraged ? '#ff7a3a' : '#4a0c0c'; ctx.lineWidth = 1; ctx.stroke();
      } else {
        drawCloak(ctx, 1 + amt * 2, Math.sin(ph) * amt, this.tint(this.hood), 'rgba(0,0,0,0.4)', 7.5);
      }
      if (this.variant === 'archer') {   // sırtta sadak
        ctx.fillStyle = '#4a3020'; ctx.fillRect(-9, -2, 6, 5);
        seg(ctx, -8, -1, -12, -3, '#e8e0d0', 1); seg(ctx, -8, 2, -12, 1, '#e8e0d0', 1);
      }
      ellO(ctx, 0, 0, 6.5, 9, this.tint(this.leader ? '#3a2f2a' : this.leather));
      seg(ctx, -4, -7, 4, 7, '#3a2616', 1.6);
      if (this.leader) { circO(ctx, 0, -8, 3.6, '#4a4440'); circO(ctx, 0, 8, 3.6, '#4a4440'); }
      const wind = this.state === 'attack' && this.windT > 0;
      if (this.variant === 'archer') this.drawBow(ctx, wind);
      else {
        // balta
        const flash = wind && ((game.t * 18) | 0) % 2 === 0;
        let sa = 0.7, hx = 3, hy = 8.5;
        if (wind) {
          const k = 1 - this.windT / this.windMax;
          sa = 0.7 - (this.power ? 2.4 : 1.6) * k; hx = Math.cos(sa) * 8; hy = Math.sin(sa) * 8 + 2;
        } else if (this.strikeT > 0) {
          const k = 1 - this.strikeT / 0.24;
          const from = this.power ? -1.7 : -0.9;
          sa = from + (this.power ? 3.6 : 2.2) * k; hx = Math.cos(sa) * 9; hy = Math.sin(sa) * 9;
        }
        drawAxe(ctx, hx, hy, sa, this.leader ? 22 : 17, this.leader);
        circO(ctx, hx, hy, 2.2, '#3a2a1c');
        if (flash) { ctx.fillStyle = 'rgba(255,120,80,0.75)'; ctx.beginPath(); ctx.arc(hx + Math.cos(sa) * 18, hy + Math.sin(sa) * 18, 4, 0, TAU); ctx.fill(); }
        if (this.variant === 'shield') this.drawShield(ctx, wind && this.bash);
        else circO(ctx, 4 - Math.sin(ph) * 3 * amt, -8.2, 2.2, '#3a2a1c');
      }
      // baş
      if (this.leader) {
        circO(ctx, 0.5, 0, 6, this.tint('#3a3633'));
        ctx.strokeStyle = '#d8cdb2'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(-1, -5); ctx.quadraticCurveTo(1, -10, 6, -10.5);
        ctx.moveTo(-1, 5); ctx.quadraticCurveTo(1, 10, 6, 10.5); ctx.stroke();
        seg(ctx, 5.5, -2, 5.5, 2, '#ff5a2a', 1.2);   // miğfer yarığında kor gözler
      } else {
        ctx.fillStyle = this.tint(this.hood);
        ctx.beginPath(); ctx.moveTo(-8.5, 0); ctx.lineTo(-2.5, -4.3); ctx.lineTo(-2.5, 4.3); ctx.closePath(); ctx.fill();
        circO(ctx, 0.5, 0, 5.6, this.tint(this.hood));
        ell(ctx, 3.5, 0, 1.9, 3, '#c99670');
        if (this.mask) { ctx.fillStyle = '#7a1a1a'; ctx.fillRect(3.4, -3, 2, 6); }
      }
      ctx.restore();
    }
    drawBow(ctx, wind) {
      const k = wind ? 1 - this.windT / this.windMax : 0;
      ctx.strokeStyle = '#6b4424'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(6, 0, 10, -1.25, 1.25); ctx.stroke();
      const pull = 6 + Math.cos(1.25) * 10 - k * 8;
      ctx.strokeStyle = '#d8d0c0'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(6 + Math.cos(-1.25) * 10, Math.sin(-1.25) * 10); ctx.lineTo(pull, 0); ctx.lineTo(6 + Math.cos(1.25) * 10, Math.sin(1.25) * 10); ctx.stroke();
      if (wind) { seg(ctx, pull, 0, pull + 17, 0, '#6b4a2a', 1.4); circ(ctx, pull + 17, 0, 1.4, '#cfd3da'); }
      circO(ctx, 15, 0, 2.2, '#3a2a1c');
      circO(ctx, pull, 0, 2.2, '#3a2a1c');
    }
    drawShield(ctx, bashing) {
      const down = this.shieldBreakT > 0;
      const x = down ? -2 : bashing ? 11 : 8, y = down ? -10 : -5;
      ctx.save(); ctx.translate(x, y); ctx.rotate(down ? 0.9 : 0);
      ellO(ctx, 0, 0, 3.4, 8, this.tint('#6e4a2a'));
      ctx.strokeStyle = '#9aa0aa'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(0, 0, 3.4, 8, 0, 0, TAU); ctx.stroke();
      circ(ctx, 1, 0, 1.6, '#b9bec4');
      ctx.restore();
    }
  }

  /* ================================================================ GÖREV NPC'LERİ */
  class QuestNPC extends NPC {
    constructor(x, y, npcId) {
      const smith = npcId === 'blacksmith';
      super(x, y, {
        r: smith ? 14 : 11, mass: 3, friction: 12, type: 'npc', kind: 'actor', team: 'town', hp: 0, static: true,
        name: smith ? 'Demirci Borin' : 'Sessiz Yolcu',   // diyalog/görev adıyla aynı (final D6)
      });
      this.npcId = npcId;
      this.smith = smith;
      this.interactLabel = 'Konuş: ' + this.name;
      this.baseAngle = smith ? 0 : Math.PI / 2;
      this.angle = this.baseAngle;
      this.hammerT = U.rnd(0, 2.4);
      this.talking = false;
      this.anvilX = x + 25; this.anvilY = y + 2;
      if (!smith) this.light = { radius: 95, color: [150, 120, 255], intensity: 0.5, flicker: 0.25 };
    }
    onInteract(game) {
      if (LV.Quests && LV.Quests.talk) LV.Quests.talk(game, this.npcId);
    }
    update(dt, game) {
      this.commonTimers(dt);
      this.vx = 0; this.vy = 0;
      const p = game.player;
      let face = this.baseAngle;
      this.talking = false;
      if (p && !p.dead && U.dist2(this.x, this.y, p.x, p.y) < 130 * 130) { face = Math.atan2(p.y - this.y, p.x - this.x); this.talking = true; }
      this.angle = U.lerpAngle(this.angle, face, Math.min(1, dt * 6));
      // gece Borin ocağın başında uyuklar (yerinden ayrılmaz: görev ve diyalog her saat erişilebilir)
      if (this.smith && !this.talking && LV.Inventory && LV.Inventory.shopOpen && !LV.Inventory.shopOpen(game, 'borin') && !this.bubble && Math.random() < dt * 0.1) this.say('Zzz...', 2, '#cfd8e8');
      if (this.smith) {
        const prev = this.hammerT;
        this.hammerT += dt;
        if (this.hammerT >= 2.4) this.hammerT -= 2.4;
        // çekiç örse iner → kıvılcım
        if (!this.talking && prev < 2.15 && this.hammerT >= 2.15 && game.particles && p && U.dist2(this.x, this.y, p.x, p.y) < 700 * 700) {
          for (let i = 0; i < 9; i++) {
            const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, s = 60 + Math.random() * 130;
            LV.Particles.spawn(game, {
              x: this.anvilX + 2, y: this.anvilY - 2, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.7, vz: 40 + Math.random() * 60,
              gravity: 260, life: 0.35 + Math.random() * 0.3, size: 1.5, size1: 0.4,
              color: Math.random() < 0.5 ? '#ffd27a' : '#ff8a2a', glow: true, drag: 2,
            });
          }
        }
      }
    }
    // Görev işaretleri ('!' / '?') UI.drawWorld tarafından ışıktan sonra çizilir.
    draw(ctx, game) {
      if (this.smith) this.drawSmith(ctx, game); else this.drawTraveler(ctx, game);
    }
    drawSmith(ctx, game) {
      // örs
      const ax = this.anvilX, ay = this.anvilY;
      ctx.save();
      ctx.translate(ax, ay);
      ell(ctx, 1, 5, 12, 5, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = '#2a2a2e'; ctx.fillRect(-5, -2, 10, 9);
      ctx.fillStyle = '#4a4d55';
      ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(5, -5); ctx.lineTo(13, -1); ctx.lineTo(5, 2); ctx.lineTo(-8, 2); ctx.closePath(); ctx.fill();
      seg(ctx, -7, -4.5, 6, -4.5, '#7d828c', 1);
      const glow = 0.6 + 0.4 * Math.sin(game.t * 3);
      ctx.fillStyle = U.rgba(255, 120 + 60 * glow, 40, 0.95); ctx.fillRect(-3, -3.6, 6, 2.4);
      ctx.restore();

      this.drawShadow(ctx, 1);
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);
      ctx.scale(1.15, 1.15);
      ctx.lineCap = 'round';
      drawFeet(ctx, 0, 0, '#2e2219');
      ellO(ctx, 0, 0, 7.5, 10.5, '#8c3a2a');           // kırmızı gömlek
      ctx.fillStyle = '#5a3a22'; ctx.fillRect(-1, -6.5, 9, 13);   // deri önlük
      ctx.strokeStyle = '#3a2414'; ctx.lineWidth = 0.9; ctx.strokeRect(-1, -6.5, 9, 13);
      ellO(ctx, 2.5, -10, 3.6, 3.1, '#d9a27a');        // iri kollar
      // çekiç: 2.4 sn döngü — kaldır, indir
      const t = this.hammerT;
      let lift = 0;
      if (!this.talking) {
        if (t > 1.6 && t < 2.15) lift = (t - 1.6) / 0.55;
        else if (t >= 2.15 && t < 2.3) lift = 1 - (t - 2.15) / 0.15;
      }
      const hx = 6 - lift * 4, hy = 9.5, ha = 0.25 - lift * 1.2;
      ellO(ctx, hx - 2, hy, 3.6, 3.1, '#d9a27a');
      ctx.save();
      ctx.translate(hx, hy); ctx.rotate(ha); ctx.scale(1 + lift * 0.25, 1 + lift * 0.25);
      seg(ctx, 0, 0, 13, 0, '#5a3b22', 2.2);
      ctx.fillStyle = '#3c3f46'; ctx.fillRect(11, -3.5, 5, 7);
      ctx.restore();
      // kel baş + kızıl sakal
      circO(ctx, 0.5, 0, 5.6, '#d9a27a');
      ell(ctx, -0.8, -1.2, 2.6, 1.8, 'rgba(255,255,255,0.25)');
      ellO(ctx, 4.6, 0, 3.4, 5, '#8a4a22');
      seg(ctx, 7, 0, 9.5, 0, '#8a4a22', 1.8);
      ctx.restore();
    }
    drawTraveler(ctx, game) {
      const t = game.t;
      // rün halkası
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(140,110,255,0.16)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, 2, 22, 13, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = t * 0.6 + i * TAU / 6;
        const rx = Math.cos(a) * 22, ry = 2 + Math.sin(a) * 13;
        const al = 0.3 + 0.25 * Math.sin(t * 2 + i * 1.7);
        ctx.strokeStyle = U.rgba(175, 145, 255, al); ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rx, ry - 3); ctx.lineTo(rx, ry + 3);
        if (i % 2) { ctx.moveTo(rx, ry - 1); ctx.lineTo(rx + 2.5, ry - 3); } else { ctx.moveTo(rx - 2, ry + 1); ctx.lineTo(rx + 2, ry - 1.5); }
        ctx.stroke();
      }
      ctx.restore();

      this.drawShadow(ctx, 1);
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);
      ctx.lineCap = 'round';
      drawFeet(ctx, 0, 0, '#1a1622');
      ellO(ctx, -1.5, 0, 8.6, 10.6, '#2c2148');        // mor pelerin
      ell(ctx, 1, 0, 5, 8, '#1d2a4a');                  // lacivert iç
      ctx.fillStyle = 'rgba(230,200,120,0.7)';           // pelerindeki yıldız kırıntıları
      ctx.fillRect(-5, -6, 1, 1); ctx.fillRect(-3, 5, 1, 1); ctx.fillRect(-7, 2, 1, 1);
      // asa ve kristal
      seg(ctx, 5, 9, 9, 10.5, '#4a3826', 2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 + 0.15 * Math.sin(t * 2.6);
      circ(ctx, 9, 10.5, 6, '#7a5cff');
      ctx.globalAlpha = 1;
      circ(ctx, 9, 10.5, 2.4, '#d6caff');
      ctx.restore();
      // kapüşon, gölgeli yüz, parlayan gözler
      ctx.fillStyle = '#2a1f44';
      ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-3, -5); ctx.lineTo(-3, 5); ctx.closePath(); ctx.fill();
      circO(ctx, 0.5, 0, 6.5, '#2a1f44');
      ell(ctx, 3.8, 0, 2.3, 3.4, '#0b0910');
      circ(ctx, 4.8, -1.3, 0.7, '#c9b8ff');
      circ(ctx, 4.8, 1.3, 0.7, '#c9b8ff');
      ctx.restore();
    }
  }

  /* ================================================================ panik yayılımı */
  function panicNear(game, x, y, r, threat) {
    const list = game.entities, r2 = r * r;
    const tx = threat && threat.x !== undefined ? threat.x : x, ty = threat && threat.y !== undefined ? threat.y : y;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.type !== 'villager' || e.dead || e.remove) continue;
      if (U.dist2(e.x, e.y, x, y) <= r2) e.panic(game, tx, ty);
    }
  }

  function bindEvents(game) {
    if (game.__entitiesBound || !game.events) return;
    game.__entitiesBound = true;
    const ev = game.events;
    ev.on('damage', (d) => {
      if (!d || !d.target) return;
      const t = d.target;
      panicNear(game, t.x, t.y, 250, d.source || t);
    });
    ev.on('explode', (d) => {
      if (!d || d.x === undefined) return;
      panicNear(game, d.x, d.y, 300, d);
      // sürücüsüz atlar patlamadan ürküp kaçar
      const list = game.entities;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (m.kind !== 'mount' || m.rider || m.dead || m.remove || U.dist2(m.x, m.y, d.x, d.y) > 260 * 260) continue;
        const a = Math.atan2(m.y - d.y, m.x - d.x);
        m.wtx = m.x + Math.cos(a) * 220; m.wty = m.y + Math.sin(a) * 220;
        m.boltT = 1.6; m.grazing = false;
        if (m.type === 'horse') sfx('horse', m.x, m.y);
      }
    });
    ev.on('ignite', (d) => { if (d && d.x !== undefined) panicNear(game, d.x, d.y, 220, d); });
  }

  /* ================================================================ populate */
  function arr(a) { return Array.isArray(a) ? a : []; }

  function populate(game, spawns) {
    const S = spawns || {};
    const W = game.world, ts = CFG.TILE;
    const ps = S.player || { x: (W ? W.w : 160) * ts * 0.5, y: (W ? W.h : 200) * ts * 0.8 };
    const player = new Player(ps.x, ps.y);
    game.add(player);
    game.player = player;
    game.interactTarget = null;

    // gece rotaları (P2.2): uzun cadde devriyeleri gece han önü ve meydanı sıkı tutar
    const TS = CFG.TILE;
    const snap = (tx, ty) => {
      for (let r = 0; r <= 3; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const x = (tx + i + 0.5) * TS, y = (ty + j + 0.5) * TS;
        if (freeSpot(game, x, y, 12)) return { x, y };
      }
      return null;
    };
    const loop = (pts) => pts.map(([x, y]) => snap(x, y)).filter(Boolean);
    const NIGHT = { 4: loop([[62, 149], [72, 149], [72, 156], [62, 156]]), 5: loop([[78, 140], [78, 151], [88, 151], [88, 140]]) };
    arr(S.guards).forEach((g, i) => game.add(new Guard(g.x, g.y, { patrol: g.patrol, captain: i === 0, nightPatrol: NIGHT[i] && NIGHT[i].length >= 2 ? NIGHT[i] : null })));
    const vil = [];
    arr(S.villagers).forEach((v) => vil.push(game.add(new Villager(v.x, v.y, { path: v.path }))));
    vil.forEach((v, i) => { v.jobIdx = i; });   // meslek ilk güncellemede kurulur (hancı/sandık yerleşimi sonrası)
    arr(S.horses).forEach((h, i) => game.add(new Horse(h.x, h.y, { angle: h.angle || 0, owned: !!h.owned, look: HORSE_COATS[i % HORSE_COATS.length] })));
    arr(S.carts).forEach((c, i) => game.add(new Cart(c.x, c.y, { angle: c.angle || 0, owned: !!c.owned, load: CART_LOADS[i % CART_LOADS.length] })));
    // kamp dizilimi (P2.1, indeksle deterministik): 4 baltalı, 2 okçu, 1 kalkanlı — başlangıç görevi ölçülü kalsın
    const CAMP_VARIANT = { 2: 'archer', 5: 'archer', 4: 'shield' };
    arr(S.bandits).forEach((b, i) => game.add(new Bandit(b.x, b.y, { variant: CAMP_VARIANT[i] })));
    if (S.banditLeader) game.add(new Bandit(S.banditLeader.x, S.banditLeader.y, { leader: true }));
    if (S.blacksmith) game.add(new QuestNPC(S.blacksmith.x, S.blacksmith.y, 'blacksmith'));
    if (S.traveler) game.add(new QuestNPC(S.traveler.x, S.traveler.y, 'traveler'));

    bindEvents(game);
    return player;
  }

  LV.Player = Player;
  LV.Horse = Horse;
  LV.Cart = Cart;
  LV.Villager = Villager;
  LV.Guard = Guard;
  LV.Bandit = Bandit;
  LV.QuestNPC = QuestNPC;
  LV.Entities = {
    populate, steerTo, panicNear,
    Player, Horse, Cart, Villager, Guard, Bandit, QuestNPC, NPC, Mount,
    HORSE_COATS, installHitFx, HIT_T, DEATH_FALL, TRAMPLE_MIN,
  };
})();

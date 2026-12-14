/* Yaşayan dünya (LV.Wildlife): vahşi hayvanlar (kurt, yaban domuzu, geyik) ve haydutların yeniden doğması.
   - Bölgeler dünyadan deterministik çıkarılır (ağaçlık → kurt ini, çayır → geyik sürüsü, çalılık → domuz).
   - Doğma yalnızca oyuncunun görüş alanı dışında ve uzakta olur; sayılar bölge hedefleriyle sınırlıdır.
   - Zaman oyun saatiyle ölçülür (gün×24 + saat); handa uyumak da süreyi ilerletir.
   - Temizlenen kamp bir süre sonra yeniden dolar; Kara Doruk (lider) asla dönmez, görevler sıfırlanmaz
     (yeniden doğan haydutlar e.respawned=true → görev sayacına girmez).
   - Aynı gün içinde öldürülen her yeniden doğan düşman daha az tecrübe/altın verir (kasma sınırı).
   - Kayıt: 'wildlife' bölümü (order 37). Eski kayıtlarda yoksa başlangıç nüfusu kalır. */
(function () {
  'use strict';
  const U = LV.U, CFG = LV.CFG, TS = CFG.TILE, TAU = Math.PI * 2;
  const E = LV.Entities, NPC = E.NPC, steerTo = E.steerTo;

  /* ---------------- denge ---------------- */
  const SPECIES = {
    wolf: { name: 'Kurt', team: 'wild', r: 11, mass: 1.1, hp: 42, walk: 62, run: 178, dmg: 8, reach: 30, cd: 1.05, wind: 0.22,
      xp: 10, corpse: 22, refill: 14, loot: [['kurt_postu', 0.85, 'pelt']] },
    boar: { name: 'Yaban Domuzu', team: 'wild', r: 13, mass: 2.4, hp: 78, walk: 46, run: 300, dmg: 15, xp: 14, corpse: 22, refill: 12,
      loot: [['domuz_disi', 0.7], ['av_eti', 0.8]] },
    deer: { name: 'Geyik', team: 'neutral', r: 12, mass: 1.3, hp: 28, walk: 54, run: 220, xp: 5, corpse: 22, refill: 9,
      loot: [['av_eti', 1], ['geyik_boynuzu', 0.55, 'stag']] },
  };
  const CAMP_REFILL_H = 36;          // oyun saati (≈9 dk): temizlenen kampın yeniden dolması
  const CAMP_SIZE = 4;               // yeniden dolan kamp: 3 haydut + 1 çavuş (lider yok)
  const AMBUSH_EVERY_H = 20;         // yol kesici grubu en erken bu kadar saatte bir
  const AMBUSH_STALE_H = 30;         // hiç karşılaşılmayan grup sessizce dağılır
  const RESPAWN_XP = { bandit: 12, sgt: 26 }, RESPAWN_GOLD = 0.6;
  const DIMINISH = 0.05, DIMINISH_MIN = 0.3;   // günün n. öldürmesi: ×max(0.3, 1 − 0.05(n−1))
  const SLEEP_R = 1900;              // bu uzaklıktan ötesi uyur (AI yok)
  const MAX_ACTORS = 26;             // yönetilen hayvan + haydut tavanı

  let G = null;
  const st = { terr: [], animals: [], bandits: [], roads: [], acc: 0, worldH: 0, lastClock: null, campClearedAt: null, nextAmbushAt: 0, roadSpawnAt: 0,
    killsDay: 0, kills: 0, peltWarned: false, campC: null };

  function emit(n, d) { if (G && G.events) G.events.emit(n, d); }
  function toast(text, kind) { emit('toast', { text, kind: kind || 'info' }); }
  function clock(game) { const t = (game || G).time || { day: 1, hours: 8 }; return ((t.day || 1) - 1) * 24 + (t.hours || 0); }
  function isNight(game) { const h = game.time ? game.time.hours : 12; return h < 5.5 || h > 20.5; }
  function body(game) { const p = game.player; return p ? (p.mount || p) : null; }
  function alive(e) { return e && !e.dead && !e.remove; }

  /** Oyuncu görmüyor mu? Kamera dikdörtgeni + pay dışında ve yeterince uzakta. */
  function hidden(game, x, y, margin, minDist) {
    const c = game.camera, m = margin == null ? 160 : margin;
    if (c && c.w > 0 && x > c.x - m && x < c.x + c.w + m && y > c.y - m && y < c.y + c.h + m) return false;
    const b = body(game);
    const d = minDist == null ? 620 : minDist;
    return !b || U.dist2(x, y, b.x, b.y) > d * d;
  }
  function solidAround(w, tx, ty) {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (w.isSolid(tx + i, ty + j) || w.isWater(tx + i, ty + j)) return true;
    return false;
  }
  function walkable(game, x, y) {
    const w = game.world, tx = (x / TS) | 0, ty = (y / TS) | 0;
    if (tx < 3 || ty < 3 || tx >= w.w - 3 || ty >= w.h - 3 || solidAround(w, tx, ty)) return false;
    for (const b of w.buildings || []) if (U.pointInRect(x, y, b)) return false;
    return !(w.zones && w.zones.town && U.pointInRect(x, y, w.zones.town));
  }
  function randomIn(game, cx, cy, r, tries) {
    for (let i = 0; i < (tries || 12); i++) {
      const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * r;
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      if (walkable(game, x, y)) return { x, y };
    }
    return null;
  }

  /* =====================================================================
     Bölgeler (deterministik): ağaç/çimen yoğunluğuna göre puanlanır.
     ===================================================================== */
  function buildTerritories(game) {
    const w = game.world, T = w.T, tiles = w.tiles, W = w.w, H = w.h;
    const camp = w._campC || { x: 122 * TS, y: 26 * TS }, ruin = w._ruinC || { x: 30 * TS, y: 30 * TS };
    const town = w.zones && w.zones.town;
    st.campC = camp;
    const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : tiles[y * W + x]);
    const cands = [];
    for (let ty = 8; ty < H - 6; ty += 4) for (let tx = 8; tx < W - 8; tx += 4) {
      const px = tx * TS + 16, py = ty * TS + 16;
      if (U.dist2(px, py, camp.x, camp.y) < (22 * TS) ** 2 || U.dist2(px, py, ruin.x, ruin.y) < (17 * TS) ** 2) continue;
      if (town && px > town.x - 8 * TS && px < town.x + town.w + 8 * TS && py > town.y - 8 * TS && py < town.y + town.h + 8 * TS) continue;
      if (Math.abs(ty - w.riverYc[tx]) < w.riverHw[tx] + 6) continue;
      if (!walkable(game, px, py)) continue;
      let tree = 0, grass = 0, n = 0;
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        const t = at(tx + i, ty + j); n++;
        if (t === T.TREE) tree++; else if (t === T.GRASS || t === T.DRYGRASS) grass++;
      }
      cands.push({ x: px, y: py, tree: tree / n, grass: grass / n, north: ty < 95 });
    }
    const out = [];
    const pick = (sp, count, score, sep, r, sizes, filter) => {
      const list = cands.filter(filter).map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s);
      let k = 0;
      for (const { c } of list) {
        if (k >= count) break;
        if (out.some((o) => U.dist2(o.x, o.y, c.x, c.y) < (o.sp === sp ? sep : 16 * TS) ** 2)) continue;
        out.push({ sp, x: c.x, y: c.y, r, size: sizes[k], nextAt: 0, id: out.length });
        k++;
      }
    };
    // kurt inleri: kuzeyde sık ağaçlık; geyik: açık çayır; domuz: ağaç kenarı çalılık
    pick('wolf', 2, (c) => c.tree * 2 - Math.abs(c.grass - 0.5), 34 * TS, 400, [3, 3], (c) => c.north);
    pick('deer', 3, (c) => c.grass - c.tree * 0.6, 30 * TS, 320, [3, 2, 3], (c) => c.tree < 0.25);
    pick('boar', 3, (c) => c.grass * 0.7 + Math.min(c.tree, 0.3), 30 * TS, 230, [2, 1, 1], () => true);
    return out;
  }

  /* =====================================================================
     Hayvan
     ===================================================================== */
  class Animal extends NPC {
    constructor(sp, x, y, terr) {
      const S = SPECIES[sp];
      super(x, y, { r: S.r, mass: S.mass, friction: 8, type: sp, kind: 'actor', team: S.team, hp: S.hp, name: S.name, corpseLife: S.corpse });
      this.sp = sp; this.S = S; this.terr = terr;
      this.state = 'wander'; this.senseT = Math.random() * 0.3; this.attackCD = 0; this.windT = 0; this.actT = 0;
      this.prey = null; this.threat = null; this.headDown = 0; this.chargeHit = false;
      this.stag = sp === 'deer' && Math.random() < 0.45;
      this.wild = true;
      this.xpValue = S.xp;
      this.coat = sp === 'wolf' ? U.choice(['#6f6a66', '#7d766e', '#5e5955']) : sp === 'boar' ? U.choice(['#4a3626', '#53402e', '#3f3024']) : U.choice(['#a8743f', '#b07c45', '#9c6b39']);
      this.waitT = U.rnd(0.5, 3);
      this.slot = (Math.random() * 3) | 0;
      this._hpMark = this.hp; this._fireDmg = 0;
      // sabit renk türevleri (her karede mixHex yok)
      const k = this.coat;
      this.cDark = U.mixHex(k, '#000000', 0.3); this.cDarker = U.mixHex(k, '#000000', 0.4); this.cSoft = U.mixHex(k, '#000000', 0.2);
      this.cLight = U.mixHex(k, '#e8e0d0', 0.25); this.cDead = U.mixHex(k, '#000000', 0.25);
    }

    /* ---- yardımcılar */
    pickWander(game) {
      const t = this.terr, rr = this.sp === 'wolf' && isNight(game) ? t.r * 1.4 : t.r;
      const p = randomIn(game, t.x, t.y, rr, 6);
      if (p) { this.tgt.x = p.x; this.tgt.y = p.y; }
    }
    fleeFrom(game, tx, ty, dt, sp) {
      const dx = this.x - tx, dy = this.y - ty, d = Math.hypot(dx, dy) || 1;
      let fx = this.x + dx / d * 220, fy = this.y + dy / d * 220;
      if (this.stuckCheck(dt)) { this.stuckT = 0; this._fs = -(this._fs || 1); }
      if (this._fs) { const a = Math.atan2(dy, dx) + this._fs * 1.2; fx = this.x + Math.cos(a) * 220; fy = this.y + Math.sin(a) * 220; }
      steerTo(game, this, fx, fy, sp, dt, 6);
    }
    pack(game, fn) {
      for (const a of st.animals) if (a !== this && alive(a) && a.terr === this.terr) fn(a);
    }
    bite(game, target, dmg, knock, kind, guardBreak) {
      const p = game.player, tb = body(game);
      const victim = target === tb ? p : target;
      const a = Math.atan2(target.y - this.y, target.x - this.x);
      LV.Combat.applyDamage(game, victim, dmg, { source: this, kind: kind || 'slash', kx: Math.cos(a) * knock, ky: Math.sin(a) * knock, guardBreak: !!guardBreak });
      LV.Physics.impulse(this, Math.cos(a) * 70 * this.mass, Math.sin(a) * 70 * this.mass);
      if (LV.Audio && LV.Audio.play) LV.Audio.play('hit', { x: this.x, y: this.y });
    }

    update(dt, game) {
      this.commonTimers(dt);
      if (this.attackCD > 0) this.attackCD -= dt;
      if (this.dead) { this.updateCorpse(dt, game); return; }
      this._hpMark = this.hp;
      const b = body(game);
      // uzak ve görünmezse uyu (performans)
      if (b && U.dist2(this.x, this.y, b.x, b.y) > SLEEP_R * SLEEP_R && this.state !== 'aggro' && this.state !== 'charge') {
        this.vx = 0; this.vy = 0; return;
      }
      this.animate(dt);
      this.headDown = U.damp(this.headDown, this.state === 'wander' && this.waitT > 0 && this.sp !== 'wolf' ? 1 : 0, 4, dt);
      if (this.stun > 0) { this.windT = 0; LV.Physics.integrate(game, this, dt, 0.2); return; }
      if (this.burning > 0) {   // yanan hayvan rastgele kaçar (konuşmaz)
        this.fleeT -= dt;
        if (this.fleeT <= 0) { this.fleeT = U.rnd(0.35, 0.7); const a = Math.random() * TAU; this.fleeX = this.x + Math.cos(a) * 140; this.fleeY = this.y + Math.sin(a) * 140; }
        steerTo(game, this, this.fleeX, this.fleeY, this.S.run * 0.9, dt, 8);
        return;
      }
      this.senseT -= dt;
      const sense = this.senseT <= 0;
      if (sense) this.senseT = 0.25;
      if (this.sp === 'wolf') this.wolf(dt, game, b, sense);
      else if (this.sp === 'boar') this.boar(dt, game, b, sense);
      else this.deer(dt, game, b, sense);
    }

    wander(dt, game) {
      if (this.waitT > 0) { this.waitT -= dt; this.idle(dt, game); return; }
      const arrived = steerTo(game, this, this.tgt.x, this.tgt.y, this.S.walk, dt, 6);
      if (arrived || this.stuckCheck(dt)) { this.stuckT = 0; this.waitT = U.rnd(1.5, 5); this.pickWander(game); }
    }
    returnHome(dt, game) {
      const t = this.terr;
      steerTo(game, this, t.x, t.y, this.S.walk * 1.6, dt, 6);
      if (this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 3 * dt);
      if (U.dist2(this.x, this.y, t.x, t.y) < (t.r * 0.6) ** 2 || this.stuckCheck(dt)) { this.state = 'wander'; this.stuckT = 0; this.pickWander(game); }
    }

    /* ---- kurt: sürü, gece daha cesur, canı azalınca kaçar, geyik avlar */
    wolf(dt, game, b, sense) {
      const p = game.player, pAlive = p && !p.dead, night = isNight(game);
      const homeD2 = U.dist2(this.x, this.y, this.terr.x, this.terr.y);
      if (sense && pAlive && (this.state === 'wander' || this.state === 'hunt')) {
        const r = night ? 300 : 190;
        const d2 = U.dist2(this.x, this.y, b.x, b.y);   // çok yakında koku yeter; uzakta görmesi gerekir
        if (d2 < 120 * 120 || (d2 < r * r && LV.Physics.los(game, this.x, this.y, b.x, b.y))) this.aggro(game, true);
        else if (this.state === 'wander' && Math.random() < 0.08) {
          // av: yakındaki geyik
          let best = null, bd = 280 * 280;
          for (const a of st.animals) if (a.sp === 'deer' && alive(a)) { const d = U.dist2(this.x, this.y, a.x, a.y); if (d < bd) { bd = d; best = a; } }
          if (best) { this.prey = best; this.state = 'hunt'; this.actT = 9; this.pack(game, (o) => { if (o.state === 'wander') { o.prey = best; o.state = 'hunt'; o.actT = 9; } }); }
        }
      }
      if ((this.state === 'aggro' || this.state === 'hunt') && this.hp < this.maxHp * 0.3) {
        this.state = 'flee'; this.actT = 4; this.say('Kaay!', 0.8, '#e8dcc8');
      }
      switch (this.state) {
        case 'aggro': {
          if (!pAlive || homeD2 > 950 * 950 || U.dist2(this.x, this.y, b.x, b.y) > 700 * 700) { this.state = 'return'; break; }
          this.engage(dt, game, b, this.S.dmg * (night ? 1.25 : 1));
          break;
        }
        case 'hunt': {
          this.actT -= dt;
          if (!alive(this.prey) || this.actT <= 0 || homeD2 > 950 * 950) { this.prey = null; this.state = 'return'; break; }
          this.engage(dt, game, this.prey, this.S.dmg);
          break;
        }
        case 'flee': {
          this.actT -= dt;
          if (pAlive) this.fleeFrom(game, b.x, b.y, dt, this.S.run); else this.idle(dt, game);
          if (this.actT <= 0) this.state = 'return';
          break;
        }
        case 'return': this.returnHome(dt, game); break;
        default: this.wander(dt, game);
          if (night && Math.random() < dt * 0.012 && !this.bubble && b && U.dist2(this.x, this.y, b.x, b.y) < 900 * 900) this.say('Auuuuu...', 2.2, '#cfd8e8');
      }
    }
    /** yaklaş → kısa hazırlık → ısır */
    engage(dt, game, tgt, dmg) {
      const d = U.dist(this.x, this.y, tgt.x, tgt.y), reach = this.S.reach + (tgt.r || 11);
      if (this.windT > 0) {
        this.idle(dt, game);
        this.angle = U.lerpAngle(this.angle, Math.atan2(tgt.y - this.y, tgt.x - this.x), Math.min(1, dt * 12));
        this.windT -= dt;
        if (this.windT <= 0) {
          if (d <= reach + 8) this.bite(game, tgt, dmg, 260);
          this.attackCD = this.S.cd * U.rnd(0.85, 1.2);
          LV.Combat.releaseToken(this);
        }
        return;
      }
      if (d <= reach) {
        this.angle = U.lerpAngle(this.angle, Math.atan2(tgt.y - this.y, tgt.x - this.x), Math.min(1, dt * 10));
        const onPlayer = tgt === body(game);
        // oyuncuya: saldırı jetonu + kısa sarı gösterge (sürü aynı anda en çok 2 ısırık hazırlar)
        if (this.attackCD <= 0 && (!onPlayer || LV.Combat.token(game, this, 'melee', this.S.wind + 0.5))) {
          this.windT = this.S.wind;
          if (onPlayer) LV.Combat.telegraph(game, this, { shape: 'arc', range: reach, arc: 1.2, t: this.S.wind, danger: 0, track: true });
        } else this.idle(dt, game);
      } else {
        // kurtlar hedefin çevresine yayılır (yan yana yığılmasın)
        const k = (this.terr.id || 0) * 1.7 + (this.slot % 3) * 2.1;   // id'siz bölge (görev kurtları) NaN üretmesin
        const ox = d > 90 ? Math.cos(k) * 30 : 0, oy = d > 90 ? Math.sin(k) * 30 : 0;
        // düz görüş varsa doğrudan; ağaç/kaya arkasındaki hedefe Nav ile dolanır (eskiden yalnız yönelme vardı ve
        // ağacın öbür yanındaki oyuncuya takılıp ısıramıyordu — final denetimi D3)
        const NV = LV.Nav;
        if (NV && NV.navTo) NV.navTo(game, this, tgt.x + ox, tgt.y + oy, this.S.run, dt, { arrive: 6 });
        else steerTo(game, this, tgt.x + ox, tgt.y + oy, this.S.run, dt, 9);
      }
    }
    aggro(game, call) {
      if (this.dead || this.state === 'aggro' || this.state === 'charge' || this.state === 'flee' || this.state === 'warn' || this.state === 'recover') return;
      if (this.sp === 'deer') return;
      this.state = this.sp === 'boar' ? 'warn' : 'aggro';
      this.actT = 0.65; this.prey = null;
      if (this.sp === 'boar') this.chargeTele = false;
      if (call && this.sayCD <= 0) { this.say(this.sp === 'wolf' ? 'Hrrr!' : 'Hınk!', 1, '#ffb07a'); this.sayCD = 3; }
      if (this.sp === 'wolf' && call) this.pack(game, (o) => o.aggro(game, false));
    }
    onHurt(game, info) {
      const g = game || LV.game;
      if (info && info.kind === 'fire') this._fireDmg += Math.max(0, this._hpMark - this.hp);
      this._hpMark = this.hp;
      if (!g || this.dead) return;
      const s = info && info.source;
      if (this.sp === 'deer') { this.state = 'flee'; this.actT = 5; this.threat = s || body(g); this.alarm(g); return; }
      if (this.sp === 'wolf' && this.state === 'hunt') this.state = 'wander';
      if (s === g.player || (s && s === body(g))) this.aggro(g, true);
    }

    /* ---- domuz: bölgesini korur, uyarır, hücum eder, kaçmaz */
    boar(dt, game, b, sense) {
      const p = game.player, pAlive = p && !p.dead;
      if (sense && pAlive && this.state === 'wander') {
        const d2 = U.dist2(this.x, this.y, b.x, b.y);
        if (d2 < 125 * 125 || (d2 < 200 * 200 && U.dist2(b.x, b.y, this.terr.x, this.terr.y) < (this.terr.r * 0.5) ** 2)) this.aggro(game, true);
      }
      switch (this.state) {
        case 'warn': {   // toynakla toprağı eşele, sonra hücum
          this.idle(dt, game);
          if (pAlive) this.angle = U.lerpAngle(this.angle, Math.atan2(b.y - this.y, b.x - this.x), Math.min(1, dt * 8));
          this.actT -= dt;
          if (game.particles && Math.random() < dt * 14) LV.Particles.spawn(game, { x: this.x - Math.cos(this.angle) * 10, y: this.y - Math.sin(this.angle) * 10, vx: U.rnd(-30, 30), vy: U.rnd(-30, 10), life: 0.4, size: 2, size1: 5, color: '#8a7450', drag: 4 });
          // hücum çizgisi: turuncu (bloklanırsa savunmayı kırar → yana kaç)
          if (pAlive && !this.chargeTele && this.actT <= 0.5) {
            this.chargeTele = true;
            LV.Combat.telegraph(game, this, { shape: 'line', range: Math.min(260, this.S.run * 0.75), w: 30, t: this.actT, danger: 1, track: true });
          }
          if (this.actT <= 0) {
            this.chargeTele = false;
            if (!pAlive) { this.state = 'return'; break; }
            this.state = 'charge'; this.actT = 0.75; this.chargeHit = false; this.chargeTele = false;
            this.cdx = Math.cos(this.angle); this.cdy = Math.sin(this.angle);
          }
          break;
        }
        case 'charge': {
          this.actT -= dt;
          this.vx = U.damp(this.vx, this.cdx * this.S.run, 14, dt); this.vy = U.damp(this.vy, this.cdy * this.S.run, 14, dt);
          const r = LV.Physics.move(game, this, dt, 0);
          if (pAlive && !this.chargeHit && U.dist2(this.x, this.y, b.x, b.y) < (this.r + (b.r || 11) + 6) ** 2) {
            this.chargeHit = true;
            this.bite(game, b, this.S.dmg, 560, 'impact', true);
            if (LV.Combat.shake) LV.Combat.shake(game, 5);
          }
          if (this.actT <= 0 || (r && r.hitWall)) {
            this.state = 'recover'; this.actT = U.rnd(1.1, 1.6);
            if (r && r.hitWall) this.stun = Math.max(this.stun, 0.6);
          }
          break;
        }
        case 'recover': {
          this.idle(dt, game); this.actT -= dt;
          if (this.actT <= 0) {
            const far = !pAlive || U.dist2(this.x, this.y, this.terr.x, this.terr.y) > (this.terr.r + 320) ** 2 || U.dist2(this.x, this.y, b.x, b.y) > 420 * 420;
            if (far) this.state = 'return'; else { this.state = 'warn'; this.actT = 0.5; }
          }
          break;
        }
        case 'return': this.returnHome(dt, game); break;
        default: this.wander(dt, game);
      }
    }

    /* ---- geyik: ürkek, sürüce kaçar; atlıyken daha uzaktan fark eder */
    deer(dt, game, b, sense) {
      const p = game.player, pAlive = p && !p.dead;
      if (sense && this.state !== 'flee') {
        const r = p && p.mount ? 290 : 215;
        if (pAlive && U.dist2(this.x, this.y, b.x, b.y) < r * r) { this.threat = b; this.state = 'flee'; this.actT = U.rnd(3, 5); this.alarm(game); }
        else for (const a of st.animals) if (a.sp === 'wolf' && alive(a) && U.dist2(this.x, this.y, a.x, a.y) < 240 * 240) { this.threat = a; this.state = 'flee'; this.actT = 4; this.alarm(game); break; }
      }
      if (this.state === 'flee') {
        this.actT -= dt;
        const t = alive(this.threat) ? this.threat : b;
        if (t) this.fleeFrom(game, t.x, t.y, dt, this.S.run); else this.idle(dt, game);
        if (this.actT <= 0) { this._fs = 0; this.state = U.dist2(this.x, this.y, this.terr.x, this.terr.y) > (this.terr.r * 1.5) ** 2 ? 'return' : 'wander'; }
        return;
      }
      if (this.state === 'return') { this.returnHome(dt, game); return; }
      this.wander(dt, game);
    }
    alarm(game) {
      this.pack(game, (o) => { if (o.sp === 'deer' && o.state !== 'flee') { o.state = 'flee'; o.actT = U.rnd(3, 5); o.threat = this.threat; } });
    }

    onDeath(game, info) {
      NPC.prototype.onDeath.call(this, game, info);
      onManagedDeath(this, info, game);
      const g = game || G, s = info && info.source;
      if (!g || !s || s !== g.player) return;
      // ganimet: ateşle öldürülen kurdun postu yanar
      // son vuruş ateşse ya da canının yarısı yanarak gittiyse post yanar (Kor Dişi'nin kısa alevi postu bozmaz)
      const burnt = info.kind === 'fire' || this._fireDmg >= this.maxHp * 0.5;
      for (const [id, ch, req] of this.S.loot) {
        if (req === 'stag' && !this.stag) continue;
        if (req === 'pelt' && burnt) {
          if (!st.peltWarned) { st.peltWarned = true; toast('Post yandı. Kurdun postunu istiyorsan kılıçla avla.', 'info'); }
          continue;
        }
        if (Math.random() < ch && LV.Inventory && LV.Inventory.dropLoot) LV.Inventory.dropLoot(g, this.x + U.rnd(-6, 6), this.y + U.rnd(-6, 6), id);
      }
    }

    /* ---- çizim (yerel: +x bakış yönü) */
    draw(ctx, game) {
      const sp = this.sp, s = sp === 'boar' ? 1.2 : sp === 'deer' ? 1.25 : 1.12;
      if (this.dead) {
        ctx.save();
        ctx.globalAlpha = this.corpseAlpha();
        ctx.translate(this.x, this.y);
        ctx.fillStyle = 'rgba(85,8,8,0.38)'; ctx.beginPath(); ctx.ellipse(1, 3, 15, 8, 0, 0, TAU); ctx.fill();
        ctx.rotate(this.deathAngle); ctx.scale(s, s * 0.85);
        this.drawBody(ctx, game, true);
        ctx.restore();
        return;
      }
      this.drawShadow(ctx, sp === 'boar' ? 1.15 : 1);
      ctx.save();
      ctx.translate(this.x, this.y - this.z);
      ctx.rotate(this.angle);
      ctx.scale(s, s);
      this.drawBody(ctx, game, false);
      ctx.restore();
    }
    drawBody(ctx, game, dead) {
      const sp = this.sp, ph = this.walkPhase, amt = dead ? 0 : this.moveAmt, c = dead ? this.cDead : this.tint(this.coat);
      const legs = (lx, ly, len, col) => {
        ctx.fillStyle = col;
        for (let i = 0; i < 4; i++) {
          const fx = i < 2 ? lx : -lx, side = i % 2 ? 1 : -1, sw = Math.sin(ph + (i === 0 || i === 3 ? 0 : Math.PI)) * 4 * amt;
          ctx.beginPath(); ctx.ellipse(fx + sw, side * ly, len, 1.8, 0, 0, TAU); ctx.fill();
        }
      };
      ctx.lineCap = 'round';
      if (sp === 'wolf') {
        legs(6, 4.6, 3, this.cDark);
        const wag = Math.sin(game.t * 6 + this.walkPhase) * (dead ? 0 : 2.5);
        ctx.strokeStyle = c; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-14, wag * 0.5, -18, wag); ctx.stroke();
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, 11, 5.6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = this.cDark; ctx.beginPath(); ctx.ellipse(-1, 0, 8, 2.2, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = c; ctx.beginPath(); ctx.arc(10, 0, 4.4, 0, TAU); ctx.fill();
        ctx.fillStyle = this.cLight; ctx.beginPath(); ctx.ellipse(14.5, 0, 3.6, 2.2, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#1c1814'; ctx.beginPath(); ctx.arc(17.8, 0, 1.1, 0, TAU); ctx.fill();
        ctx.fillStyle = this.cSoft;
        ctx.beginPath(); ctx.moveTo(8, -3); ctx.lineTo(6.5, -7); ctx.lineTo(10.5, -4); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(6.5, 7); ctx.lineTo(10.5, 4); ctx.closePath(); ctx.fill();
        if (!dead && isNight(game)) { ctx.fillStyle = '#ffd25a'; ctx.fillRect(12, -2.4, 1.4, 1.2); ctx.fillRect(12, 1.2, 1.4, 1.2); }
        if (!dead && this.windT > 0) { ctx.fillStyle = 'rgba(255,90,60,0.8)'; ctx.beginPath(); ctx.arc(19, 0, 2.2, 0, TAU); ctx.fill(); }
      } else if (sp === 'boar') {
        legs(6.5, 5.6, 2.6, '#241a12');
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, 13, 8, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = this.cDarker; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(9, 0); ctx.stroke();
        ctx.fillStyle = this.cSoft;
        ctx.beginPath(); ctx.moveTo(9, -6); ctx.quadraticCurveTo(19, -4, 20, 0); ctx.quadraticCurveTo(19, 4, 9, 6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#8c6a5c'; ctx.beginPath(); ctx.ellipse(20, 0, 2, 3, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#efe6cf'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(17, -2.6); ctx.quadraticCurveTo(20, -5, 18.5, -7); ctx.moveTo(17, 2.6); ctx.quadraticCurveTo(20, 5, 18.5, 7); ctx.stroke();
        ctx.fillStyle = '#1c1410'; ctx.beginPath(); ctx.moveTo(8, -6); ctx.lineTo(6, -9); ctx.lineTo(10, -6.5); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(8, 6); ctx.lineTo(6, 9); ctx.lineTo(10, 6.5); ctx.closePath(); ctx.fill();
        if (!dead && (this.state === 'warn' || this.state === 'charge')) { ctx.fillStyle = 'rgba(255,80,50,0.85)'; ctx.fillRect(13, -3.6, 1.6, 1.6); ctx.fillRect(13, 2, 1.6, 1.6); }
      } else {
        legs(7, 4, 3.6, this.cDarker);
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, 12, 5.4, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#f2ead8'; ctx.beginPath(); ctx.ellipse(-11, 0, 2.8, 3.2, 0, 0, TAU); ctx.fill();
        const hd = this.headDown * 3;
        ctx.strokeStyle = c; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(13 - hd * 0.5, 0); ctx.stroke();
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(15 - hd * 0.5, 0, 3.8, 2.6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2a1e14'; ctx.beginPath(); ctx.arc(18.6 - hd * 0.5, 0, 1, 0, TAU); ctx.fill();
        ctx.fillStyle = this.cSoft;
        ctx.beginPath(); ctx.ellipse(13 - hd * 0.5, -3.6, 2.6, 1.2, -0.5, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(13 - hd * 0.5, 3.6, 2.6, 1.2, 0.5, 0, TAU); ctx.fill();
        if (this.stag) {
          ctx.strokeStyle = '#d6bc8e'; ctx.lineWidth = 1.2; const hx = 14 - hd * 0.5;
          ctx.beginPath();
          ctx.moveTo(hx, -1.5); ctx.lineTo(hx - 4, -7); ctx.lineTo(hx - 8, -9); ctx.moveTo(hx - 4, -7); ctx.lineTo(hx - 2, -11);
          ctx.moveTo(hx, 1.5); ctx.lineTo(hx - 4, 7); ctx.lineTo(hx - 8, 9); ctx.moveTo(hx - 4, 7); ctx.lineTo(hx - 2, 11);
          ctx.stroke();
        }
      }
    }
  }

  /* =====================================================================
     Yönetilen ölümler: günlük azalan ödül, bölge yeniden dolma zamanı
     ===================================================================== */
  function onManagedDeath(e, info, game) {
    const g = game || G;
    if (!g) return;
    if (e.wild && e.terr) e.terr.nextAt = Math.max(e.terr.nextAt, st.worldH + e.S.refill);
    const s = info && info.source;
    if (s !== g.player) { if (e.goldMul !== undefined) e.goldMul = 0; return; }   // başkasının öldürdüğü: bedava altın yok
    // değer ağırlıklı sayaç: ucuz geyik çarpanı tüketmez; oynanış süresiyle (40 sn'de 1) erir
    const f = Math.max(DIMINISH_MIN, 1 - DIMINISH * st.kills);
    st.kills += (e.baseXp || 10) / 12;
    // Progression 'kill' olayında xpValue'yu okur; onDeath ondan önce çağrılır (Combat.applyDamage)
    e.xpValue = Math.max(1, Math.round((e.baseXp || e.xpValue || 0) * f));
    if (e.goldMul !== undefined) e.goldMul = (e.baseGold || 0) * f;
  }

  /* =====================================================================
     Haydutlar: kamp yeniden dolar, yol kesiciler
     ===================================================================== */
  function spawnBandit(game, x, y, group, sgt, variant) {
    // tür (P2.1): çavuş kalkanlıdır; eski kayıtta tür yoksa çavuş → kalkanlı, diğerleri baltalı
    const e = game.add(new LV.Bandit(x, y, { variant: variant || (sgt ? 'shield' : null) }));
    e.respawned = true; e.group = group;
    e.baseXp = sgt ? RESPAWN_XP.sgt : RESPAWN_XP.bandit; e.xpValue = e.baseXp;
    e.baseGold = sgt ? 1.4 : RESPAWN_GOLD; e.goldMul = e.baseGold;
    if (sgt) { e.sgt = true; e.name = 'Haydut Çavuşu'; e.maxHp = e.hp = 80; e.dmg = 12; e.r = 12.5; e.hood = '#5a1e1a'; e.mask = true; }
    const base = e.onDeath;
    e.onDeath = function (g, info) { base.call(this, g, info); onManagedDeath(this, info, g); };
    st.bandits.push(e);
    return e;
  }
  function campAlive(game) {
    const c = st.campC, R2 = (16 * TS) ** 2;
    let n = 0;
    for (const e of game.entities) if (e.team === 'bandit' && alive(e) && U.dist2(e.x, e.y, c.x, c.y) < R2) n++;
    return n;
  }
  function refillCamp(game) {
    const c = st.campC, z = game.world.zones && game.world.zones.camp;
    // kampın tamamı görüş dışında olmalı
    if (!hidden(game, c.x, c.y, 16 * TS + 120, 900)) return false;
    if (z && !hidden(game, z.x + z.w / 2, z.y + z.h / 2, z.w / 2 + 120, 900)) return false;
    let made = 0;
    for (let i = 0; i < CAMP_SIZE * 4 && made < CAMP_SIZE; i++) {
      const p = randomIn(game, c.x, c.y, 6 * TS, 1);
      if (!p) continue;
      spawnBandit(game, p.x, p.y, 'camp', made === 0, made === 1 ? 'archer' : null);
      made++;
    }
    if (made) toast('Kuzeydoğudan duman yükseliyor: haydut kampına yeni yüzler gelmiş.', 'info');
    return made > 0;
  }
  function trySpawnAmbush(game) {
    const b = body(game);
    if (!b || !st.roads.length) return false;
    const w = game.world;
    if (w.zones.town && U.pointInRect(b.x, b.y, w.zones.town)) return false;   // kasabada pusu kurulmaz
    for (let i = 0; i < 24; i++) {
      const r = st.roads[(Math.random() * st.roads.length) | 0];
      const d2 = U.dist2(r.x, r.y, b.x, b.y);
      if (d2 < 700 * 700 || d2 > 1400 * 1400 || !hidden(game, r.x, r.y, 200, 700)) continue;
      if (U.dist2(r.x, r.y, st.campC.x, st.campC.y) < (24 * TS) ** 2) continue;
      const n = 2 + (Math.random() < 0.5 ? 1 : 0);
      let made = 0;
      for (let k = 0; k < n * 3 && made < n; k++) {
        const p = randomIn(game, r.x, r.y, 70, 1);
        if (p) { spawnBandit(game, p.x, p.y, 'road', false, made === 2 ? 'archer' : null); made++; }
      }
      if (made) { st.roadSpawnAt = st.worldH; return true; }
    }
    return false;
  }
  function buildRoads(game) {
    const w = game.world, T = w.T, out = [];
    for (let ty = 6; ty < w.h - 6; ty += 3) for (let tx = 6; tx < w.w - 6; tx += 3) {
      const t = w.tiles[ty * w.w + tx];
      if (t !== T.ROAD && t !== T.DIRT) continue;
      const px = tx * TS + 16, py = ty * TS + 16;
      if (w.zones.town && U.pointInRect(px, py, { x: w.zones.town.x - 6 * TS, y: w.zones.town.y - 6 * TS, w: w.zones.town.w + 12 * TS, h: w.zones.town.h + 12 * TS })) continue;
      if (walkable(game, px, py)) out.push({ x: px, y: py });
    }
    return out;
  }

  /* =====================================================================
     Hayvan nüfusu
     ===================================================================== */
  function spawnAnimal(game, t, x, y) {
    const a = game.add(new Animal(t.sp, x, y, t));
    a.baseXp = a.S.xp;
    st.animals.push(a);
    a.pickWander(game);
    return a;
  }
  function terrAlive(t) { let n = 0; for (const a of st.animals) if (a.terr === t && alive(a)) n++; return n; }
  function managedCount() {
    let n = 0;
    for (const a of st.animals) if (alive(a)) n++;
    for (const b of st.bandits) if (alive(b)) n++;
    return n;
  }
  function replenish(game) {
    const now = st.worldH;
    for (const t of st.terr) {
      if (managedCount() >= MAX_ACTORS) return;
      if (now < t.nextAt || terrAlive(t) >= t.size) continue;
      // görüş dışında bir nokta bul; bulamazsan bekle
      for (let i = 0; i < 8; i++) {
        const p = randomIn(game, t.x, t.y, t.r, 1);
        if (p && hidden(game, p.x, p.y, 160, 620)) { spawnAnimal(game, t, p.x, p.y); t.nextAt = now + 1.5; break; }
      }
    }
  }
  function prune() {
    st.animals = st.animals.filter((a) => !a.remove);
    st.bandits = st.bandits.filter((b) => !b.remove);
  }

  /* =====================================================================
     Kayıt
     ===================================================================== */
  function saveSection() {
    prune();
    const R = (v) => Math.round(v);
    return {
      campClearedAt: st.campClearedAt, nextAmbushAt: st.nextAmbushAt, roadSpawnAt: st.roadSpawnAt, worldH: +st.worldH.toFixed(2), kills: +st.kills.toFixed(2),
      terr: st.terr.map((t) => +t.nextAt.toFixed(2)),
      animals: st.animals.filter(alive).map((a) => ({ s: a.sp, t: a.terr.id, x: R(a.x), y: R(a.y), hp: R(a.hp), m: a.stag ? 1 : 0 })),
      bandits: st.bandits.filter(alive).map((b) => ({ g: b.group, x: R(b.home.x), y: R(b.home.y), hp: R(b.hp), sgt: b.sgt ? 1 : 0, v: b.variant === 'archer' ? 'a' : b.variant === 'shield' ? 's' : 0 })),
    };
  }
  function loadSection(game, d) {
    if (!d) return;
    for (const a of st.animals) a.remove = true;
    for (const b of st.bandits) b.remove = true;
    st.animals = []; st.bandits = [];
    st.campClearedAt = typeof d.campClearedAt === 'number' ? d.campClearedAt : null;
    st.nextAmbushAt = +d.nextAmbushAt || 0; st.roadSpawnAt = +d.roadSpawnAt || 0;
    st.worldH = +d.worldH || 0; st.lastClock = null; st.kills = Math.max(0, +d.kills || 0);
    (Array.isArray(d.terr) ? d.terr : []).forEach((v, i) => { if (st.terr[i]) st.terr[i].nextAt = +v || 0; });
    // bozuk/elle düzenlenmiş kayıt: sonlu ve harita içi olmayan konum atlanır (NaN konumlu hayvan/haydut üretmesin)
    const okXY = (r) => r && Number.isFinite(r.x) && Number.isFinite(r.y) && r.x >= 0 && r.y >= 0 && r.x < game.world.w * TS && r.y < game.world.h * TS;
    for (const r of Array.isArray(d.animals) ? d.animals : []) {
      const t = st.terr[r.t];
      if (!okXY(r) || !t || !SPECIES[r.s] || t.sp !== r.s || terrAlive(t) >= t.size) continue;
      const a = spawnAnimal(game, t, r.x, r.y);
      a.hp = U.clamp(r.hp || a.maxHp, 1, a.maxHp); a.stag = r.s === 'deer' && !!r.m;
    }
    for (const r of (Array.isArray(d.bandits) ? d.bandits : []).slice(0, Math.max(0, MAX_ACTORS - st.animals.length))) {
      if (!okXY(r)) continue;
      const b = spawnBandit(game, r.x, r.y, r.g === 'road' ? 'road' : 'camp', !!r.sgt, r.v === 'a' ? 'archer' : r.v === 's' ? 'shield' : null);
      b.hp = U.clamp(r.hp || b.maxHp, 1, b.maxHp);
    }
  }

  /* =====================================================================
     API
     ===================================================================== */
  const Wildlife = {
    SPECIES, CAMP_REFILL_H,
    Animal,

    /** main boot: Inventory.init'ten sonra, Save.init'ten önce. */
    init(game) {
      G = game;
      st.terr = buildTerritories(game);
      st.roads = buildRoads(game);
      st.animals = []; st.bandits = [];
      st.campClearedAt = null; st.kills = 0; st.worldH = 0; st.lastClock = null;
      st.nextAmbushAt = 10;
      for (const t of st.terr) for (let i = 0; i < t.size; i++) {
        const p = randomIn(game, t.x, t.y, t.r * 0.8, 20);
        if (p) spawnAnimal(game, t, p.x, p.y);
      }
      if (LV.Save && LV.Save.register) LV.Save.register('wildlife', { save: saveSection, load: loadSection }, 37);
    },

    /** main.step (Inventory.update'ten sonra): saniyede bir dünya yöneticisi. */
    update(game, dt) {
      st.acc += dt;
      if (st.acc < 1) return;
      const el = st.acc; st.acc = 0;
      prune();
      // dünya saati: takvim sıçramaları (handa uyku) en çok 3 saat sayılır → uyuyarak yeniden doğma/sayaç sıfırlama yok
      const c = clock(game);
      if (st.lastClock === null) st.lastClock = c;
      st.worldH += U.clamp(c - st.lastClock, 0, 3); st.lastClock = c;
      const now = st.worldH;
      st.kills = Math.max(0, st.kills - el / 40);
      if (!game.player || game.player.dead) return;

      replenish(game);

      // kamp: tamamen boşaldığı an sayaç başlar; yeniden dolunca sıfırlanır
      if (campAlive(game) === 0) {
        if (st.campClearedAt === null) st.campClearedAt = now;
        else if (now - st.campClearedAt >= CAMP_REFILL_H && managedCount() + CAMP_SIZE <= MAX_ACTORS && refillCamp(game)) st.campClearedAt = null;
      } else st.campClearedAt = null;

      // yol kesiciler: aynı anda tek grup
      const road = st.bandits.filter((b) => b.group === 'road' && alive(b));
      if (!road.length) {
        if (now >= st.nextAmbushAt && !(game.wanted && game.wanted.level > 0) && managedCount() + 3 <= MAX_ACTORS && trySpawnAmbush(game)) st.nextAmbushAt = now + AMBUSH_EVERY_H;
      } else if (now - st.roadSpawnAt > AMBUSH_STALE_H && road.every((b) => b.state !== 'aggro' && b.state !== 'attack' && hidden(game, b.x, b.y, 200, 900))) {
        for (const b of road) b.remove = true;        // kimse rastlamadı: grup dağıldı
        st.nextAmbushAt = now + AMBUSH_EVERY_H * 0.5;
      }
    },

    animals: () => st.animals.filter(alive),
    bandits: () => st.bandits.filter(alive),
    territories: () => st.terr,
    state: () => ({ campClearedAt: st.campClearedAt, nextAmbushAt: st.nextAmbushAt, kills: st.kills, clock: st.worldH }),
    hidden: (x, y) => hidden(G, x, y),
    clock: () => st.worldH,
    /** test/hata ayıklama: yöneticiyi hemen çalıştır */
    tick: (game) => { st.acc = Math.max(st.acc, 1); Wildlife.update(game || G, 0); },
  };

  LV.Wildlife = Wildlife;
})();

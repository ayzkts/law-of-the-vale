/* Vadi'nin Yasası — Harabe bulmacaları (LV.Puzzles, P2.4)
   Üç oda (world.spawns.puzzles): Kor Kapısı (ateş), Batık Kapı (telekinezi + ağırlık plakası), Yıldız Mahzeni (ikisi, üç aşama).
   Mevcut sistemler: mangallar Elements.Prop (yanıcı; ateş topu / alev tutuşturur), bloklar Elements.Rock (TK ile taşınır),
   perde/sarmaşık Elements.Barricade (yanıp kül olur). Kapılar karo değişimi; durum 'puzzles' kayıt bölümünde.
   main.js'e dokunmamak için: Quests.init/populate çağırır, mantık görünmez bir denetleyici varlığın update'inde koşar. */
(function () {
  'use strict';
  const CFG = LV.CFG, U = LV.U, TS = CFG.TILE, TAU = Math.PI * 2;
  const EL = LV.Elements;
  const ORDER = [1, 2, 3];
  const XP = { kor: 60, batik: 60, mahzen: 100 };     // görevlerle orantılı (haydut 150, yıldız taşı 200)
  const NAME = { kor: 'Kor Kapısı', batik: 'Batık Kapı', mahzen: 'Yıldız Mahzeni' };
  const LATCH_T = 0.6, WRONG_T = 1.6, AWAY_D = 480, AWAY_T = 15;
  const LORE = {
    kor: 'Bekçiler gitti, ocak bekledi. Kül bile hatırlar neyin yandığını.',
    batik: 'Taş taşa yaslanır, kapı öyle açılır. Bu duvarı insan eli değil, ağırlık kurdu.',
    mahzen: 'Önce tek yıldız, sonra iki, sonra üç. Taç böyle dövüldü: acele etmeden, ateşle.',
  };
  const LOOK = {
    kor: 'Soğuk kömür, dipte eski kül. Duvardaki is, burada uzun zaman ateş yandığını söylüyor.',
    mahzen: 'Kenarına yıldız oyulmuş bir mangal. Kömürü kuru, hâlâ yanmaya hazır.',
    plate: 'Taş plaka üstüne basınca belli belirsiz esniyor ama inmiyor. Kenarlarında sürtünme izleri var.',
  };

  let G = null;
  const R = { ctl: null, kor: [], mahzen: [], plates: { batik: [], mahzen: [] }, blocks: [], curtain: null, vines: null };
  const latch = { batik: 0, mahzen: 0 };
  let wrongT = 0, slowAcc = 0;

  function fresh() { return { kor: { lit: [0, 0], curtain: 0, solved: 0 }, batik: { solved: 0 }, mahzen: { vines: 0, plate: 0, lit: [0, 0, 0], seq: [], solved: 0 }, rewarded: {} }; }
  function S(game) { return game.puzzles || (game.puzzles = fresh()); }
  function site(game) { return game.world && game.world.spawns && game.world.spawns.puzzles; }
  function emit(game, n, d) { if (game.events) game.events.emit(n, d); }
  function toast(game, text, kind) { emit(game, 'toast', { text, kind: kind || 'info' }); }
  function sfx(n, x, y) { if (LV.Audio && LV.Audio.play) LV.Audio.play(n, { x, y }); }
  function shake(game, a) { const c = game.camera; if (c) c.shake = Math.max(c.shake || 0, a); }
  function ptext(game, x, y, t, c) { if (game.particles && LV.Particles.text) LV.Particles.text(game, x, y, t, c || '#e9dcb8', 12); }
  function inspect(text) { if (LV.UI && LV.UI.showDialog) LV.UI.showDialog({ speaker: 'Harabe', role: '', text, options: [{ label: '(Bırak)' }] }); }
  function setTiles(game, list, t) { const w = game.world; for (const [x, y] of list) if (w.tileAt(x, y) !== t) w.setTile(x, y, t); }

  /* ---------------------------------------------------------------- varlıklar */
  const FIRE_LIGHT = { radius: 120, color: [255, 160, 70], intensity: 0.85, flicker: 0.5 };

  class Brazier extends EL.Prop {
    constructor(x, y, pid, idx, n) {
      super(x, y, { r: 12, mass: 50, type: 'brazier', kind: 'prop', team: 'neutral', name: 'Taş Mangal', static: true, flammable: true, burnDuration: 999 });
      this.pid = pid; this.idx = idx; this.n = n || 0; this.lit = false; this.fl = Math.random() * 9; this.puff = 0;
      this.interactLabel = 'İncele: Taş Mangal';
    }
    update(dt, game) {
      super.update(dt, game);
      if (this.burning > 0) { this.burning = 0; this.burnTotal = 0; Puzzles.light(game, this); }   // tutuşma = yakma girişimi
      this.fl += dt; if (this.puff > 0) this.puff -= dt;
      this.light = this.lit ? FIRE_LIGHT : null;
    }
    onInteract() { inspect(LOOK[this.pid]); }
    draw(ctx) {
      const x = this.x, y = this.y;
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 9, 15, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#5b574f'; ctx.fillRect(x - 9, y - 2, 4, 10); ctx.fillRect(x + 5, y - 2, 4, 10);
      ctx.fillStyle = '#7d776c'; ctx.beginPath(); ctx.ellipse(x, y - 4, 14, 7, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4a463f'; ctx.beginPath(); ctx.ellipse(x, y - 6, 11, 4.5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = this.lit ? '#ff9b3d' : '#2a2622'; ctx.beginPath(); ctx.ellipse(x, y - 6, 8, 3, 0, 0, TAU); ctx.fill();
      if (this.lit) {
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const h = 16 + 6 * Math.sin(this.fl * 9 + i * 2), w = 7 - i * 1.6;
          ctx.fillStyle = ['rgba(255,110,30,0.55)', 'rgba(255,170,60,0.6)', 'rgba(255,235,160,0.7)'][i];
          ctx.beginPath(); ctx.ellipse(x + Math.sin(this.fl * 5 + i) * 1.5, y - 8 - h * 0.45, w, h * 0.5, 0, 0, TAU); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (this.puff > 0) {
        ctx.fillStyle = 'rgba(160,150,140,' + (this.puff * 0.5).toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(x, y - 14 - (1 - this.puff) * 10, 6 + (1 - this.puff) * 6, 0, TAU); ctx.fill();
      }
    }
  }

  class Plate extends LV.Entity {
    constructor(x, y, pid, idx) {
      super(x, y, { r: 15, mass: 999, type: 'plate', kind: 'prop', team: 'neutral', name: 'Taş Plaka', solid: false, static: true });
      this.pid = pid; this.idx = idx; this.pressed = false; this.dip = 0; this.sortBias = -90;
      this.interactLabel = 'İncele: Taş Plaka';
    }
    update() {}
    onInteract() { inspect(LOOK.plate); }
    draw(ctx) {
      const x = this.x, y = this.y, d = this.pressed ? 3 : this.dip * 1.5;
      ctx.fillStyle = '#3d3a34'; ctx.fillRect(x - 15, y - 13, 30, 27);
      ctx.fillStyle = this.pressed ? '#6c6a63' : '#8b867b'; ctx.fillRect(x - 13, y - 12 + d, 26, 23 - d);
      star(ctx, x, y + d * 0.5, 7, this.pressed ? 'rgba(140,230,255,0.95)' : 'rgba(60,55,48,0.8)');
    }
  }

  class PBlock extends EL.Rock {
    constructor(x, y) { super(x, y, 16); this.type = 'pblock'; this.name = 'Oyma Taş Blok'; this.origin = { x, y }; this.awayT = 0; this.waitHome = false; }
    sink(game) { Puzzles.returnBlock(game, this); }
    draw(ctx, game) {
      if (this.waitHome) return;
      super.draw(ctx, game);
      star(ctx, this.x, this.y - (this.z || 0) - 2, 6, 'rgba(210,225,240,0.55)');
    }
  }

  /** Kök perdesi / sarmaşık: Barikat gibi yanar (kılıçla kesilmez, taşınmaz). */
  class Overgrowth extends EL.Barricade {
    constructor(x, y, kind) {
      super(x, y, 0);
      this.type = kind; this.name = kind === 'vines' ? 'Kuru Sarmaşık' : 'Kuru Kök Perdesi';
      this.r = 24; this.hp = 0; this.maxHp = 0; this.burnDuration = 3.5;
      this.seed = (x * 7 + y * 3) | 0;
    }
    draw(ctx) {
      const x = this.x, y = this.y, b = this.burnTotal > 0 && this.burning > 0 ? U.clamp(1 - this.burning / this.burnTotal, 0, 1) : 0;
      ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const h = U.hash2 ? U.hash2(i, this.seed, 7) : ((i * 0.618) % 1);
        const x0 = x - 12 + h * 24, y0 = y - 32 + ((i * 0.37) % 1) * 20, x1 = x - 14 + ((h * 3.7) % 1) * 28, y1 = y + 26;
        ctx.strokeStyle = b > 0.5 ? '#2b2520' : (i & 1 ? (this.type === 'vines' ? '#6f6a3a' : '#7a5a36') : '#9a7a4a');
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x + (h - 0.5) * 30, y, x1, y1); ctx.stroke();
      }
      if (this.type === 'vines') for (let i = 0; i < 7; i++) {
        ctx.fillStyle = b > 0.4 ? '#3a3226' : '#8a8a45';
        ctx.beginPath(); ctx.ellipse(x - 12 + ((i * 0.41) % 1) * 24, y - 22 + ((i * 0.73) % 1) * 40, 3.5, 2, i, 0, TAU); ctx.fill();
      }
    }
  }

  /** Çevresel ipucu çizimleri (zemin/duvar oymaları). */
  class Mark extends LV.Entity {
    constructor(kind, x, y, o) {
      super(x, y, { r: 1, type: 'mark', kind: 'prop', team: 'neutral', name: '', solid: false, static: true });
      this.mk = kind; this.o = o || {}; this.sortBias = kind === 'groove' || kind === 'dots' ? -95 : 4; this.t = Math.random() * 5;
    }
    update(dt) { this.t += dt; }
    draw(ctx, game) {
      const s = S(game), x = this.x, y = this.y, o = this.o;
      if (this.mk === 'groove') {                    // bloktan plakaya sürüklenme izleri
        ctx.strokeStyle = 'rgba(55,48,38,0.38)'; ctx.lineWidth = 1.6;
        for (const off of [-7, 7]) {
          const nx = -(o.ty - y), ny = o.tx - x, l = Math.hypot(nx, ny) || 1;
          ctx.beginPath(); ctx.setLineDash([9, 7]);
          ctx.moveTo(x + nx / l * off, y + ny / l * off); ctx.lineTo(o.tx + nx / l * off, o.ty + ny / l * off); ctx.stroke();
        }
        ctx.setLineDash([]);
      } else if (this.mk === 'dots') {               // mangal başında yıldız sayısı (sıra ipucu)
        const glow = game.quests && game.quests.awakened ? 0.55 + 0.3 * Math.sin(this.t * 2) : 0;
        for (let i = 0; i < o.n; i++) star(ctx, x + (i - (o.n - 1) / 2) * 11, y, 4.5, glow ? `rgba(130,230,255,${glow.toFixed(2)})` : 'rgba(45,42,38,0.75)');
      } else if (this.mk === 'flames') {             // Kor kapısındaki iki alev oyması: yanan mangal kadar parlar
        for (let i = 0; i < 2; i++) flame(ctx, x, y - 26 + i * 22, s.kor.lit[i] ? 1 : 0.15, this.t);
      } else if (this.mk === 'stars') {              // Batık kapı: iki yıldız yuvası, basılı plaka kadar parlar
        const pl = R.plates.batik;
        for (let i = 0; i < 2; i++) star(ctx, x - 14 + i * 28, y - 10, 6, pl[i] && pl[i].pressed || s.batik.solved ? 'rgba(140,230,255,0.95)' : 'rgba(40,38,34,0.85)');
      } else if (this.mk === 'crack' && !s.mahzen.solved) {   // çatlaktan sızan ışık
        const a = 0.25 + 0.15 * Math.sin(this.t * 1.7) + (s.mahzen.seq.length * 0.12);
        ctx.strokeStyle = `rgba(150,225,255,${a.toFixed(2)})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 2, y - 62); ctx.lineTo(x + 4, y - 46); ctx.lineTo(x - 3, y - 30); ctx.lineTo(x + 3, y - 14); ctx.lineTo(x - 1, y - 2); ctx.stroke();
      }
    }
  }

  class Controller extends LV.Entity {
    constructor() { super(-9999, -9999, { r: 1, type: 'puzzlectl', kind: 'prop', team: 'neutral', name: '', solid: false, static: true }); }
    update(dt, game) { Puzzles.tick(game, dt); }
    draw() {}
  }

  function star(ctx, x, y, r, col) {
    ctx.fillStyle = col; ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i & 1 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
  }
  function flame(ctx, x, y, a, t) {
    ctx.fillStyle = `rgba(255,${a > 0.5 ? 150 : 90},50,${(a * (0.8 + 0.2 * Math.sin(t * 6))).toFixed(2)})`;
    ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.quadraticCurveTo(x + 7, y, x, y + 6); ctx.quadraticCurveTo(x - 7, y, x, y - 9); ctx.fill();
  }

  /* ---------------------------------------------------------------- yardımcılar */
  function weightOn(game, pl) {
    const L = game.entities;
    for (let i = 0; i < L.length; i++) {
      const e = L[i];
      if (e.remove || e.dead || e.lifted || !e.liftable || (e.mass || 0) < 3 || (e.z || 0) > 4 || e.waitHome) continue;
      if (U.dist2(e.x, e.y, pl.x, pl.y) < 18 * 18) return e;
    }
    return null;
  }
  /** Yuva: plakanın üstünde bırakılan ya da alçaktan geçen ağır taş yuvaya oturur (TK bırakınca fırlatır; ince ayar gerekmesin). */
  function capture(game, pl) {
    const L = game.entities;
    for (let i = 0; i < L.length; i++) {
      const e = L[i];
      if (e.remove || e.dead || e.lifted || !e.liftable || (e.mass || 0) < 3 || e.waitHome || (e.z || 0) > 36) continue;
      const d2 = U.dist2(e.x, e.y, pl.x, pl.y);
      if (d2 < 30 * 30 && d2 > 0.25) {
        e.x = pl.x; e.y = pl.y; e.vx = 0; e.vy = 0; e.z = 0; e.zv = 0; e.thrown = 0; e.spinV = 0;
        sfx('stone', pl.x, pl.y); shake(game, 2);
        return;
      }
    }
  }
  function inMask(game, x, y) {
    const w = game.world, m = w.puzzleMask, tx = Math.floor(x / TS), ty = Math.floor(y / TS);
    return !!(m && tx >= 0 && ty >= 0 && tx < w.w && ty < w.h && m[ty * w.w + tx] && w.tileAt(tx, ty) !== w.T.GRASS);   // oda içi (çevre çimen hariç)
  }
  /** Blok için boş yer: köken ve çevresi; duvar/su/oda içi/oyuncu/katı varlık üstü değil. */
  function freeSpot(game, b) {
    const o = b.origin, p = game.player, w = game.world;
    for (let ring = 0; ring < 4; ring++) {
      const n = ring ? 8 : 1;
      for (let k = 0; k < n; k++) {
        const a = k / n * TAU, x = o.x + Math.cos(a) * ring * 38, y = o.y + Math.sin(a) * ring * 38;
        const tx = Math.floor(x / TS), ty = Math.floor(y / TS);
        if (w.isSolid(tx, ty) || inMask(game, x, y)) continue;
        if (LV.Nav && LV.Nav.walkable && !LV.Nav.walkable(x, y)) continue;
        const body = p && (p.mount || p);
        if (body && U.dist(x, y, body.x, body.y) < b.r + body.r + 10) continue;
        let hit = false;
        for (const e of game.entities) { if (e === b || !e.solid || e.remove || e.dead) continue; if (U.dist(x, y, e.x, e.y) < b.r + e.r + 2) { hit = true; break; } }
        if (!hit) return { x, y };
      }
    }
    return null;
  }

  /* ---------------------------------------------------------------- API */
  const Puzzles = {
    Brazier, Plate, PBlock, Overgrowth, ORDER, XP,

    init(game) {
      G = game; game.puzzles = fresh(); wrongT = 0; latch.batik = latch.mahzen = 0;
      if (LV.Save && LV.Save.register) LV.Save.register('puzzles', { save: (g) => JSON.parse(JSON.stringify(S(g))), load: (g, d) => Puzzles.apply(g, d) }, 36);
    },

    populate(game) {
      const sp = site(game);
      if (!sp || !EL) return;
      R.kor = []; R.mahzen = []; R.plates.batik = []; R.plates.mahzen = []; R.blocks = [];
      R.ctl = game.add(new Controller());
      R.curtain = game.add(new Overgrowth(sp.kor.curtain.x, sp.kor.curtain.y, 'roots'));
      sp.kor.braziers.forEach((b, i) => R.kor.push(game.add(new Brazier(b.x, b.y, 'kor', i, 0))));
      game.add(new Mark('flames', sp.kor.glyph.x, sp.kor.glyph.y));
      sp.batik.plates.forEach((p, i) => R.plates.batik.push(game.add(new Plate(p.x, p.y, 'batik', i))));
      sp.batik.blocks.forEach((b, i) => {
        R.blocks.push(game.add(new PBlock(b.x, b.y)));
        game.add(new Mark('groove', b.x, b.y, { tx: sp.batik.plates[i].x, ty: sp.batik.plates[i].y }));
      });
      game.add(new Mark('stars', sp.batik.glyph.x, sp.batik.glyph.y));
      R.vines = game.add(new Overgrowth(sp.mahzen.vines.x, sp.mahzen.vines.y, 'vines'));
      R.plates.mahzen.push(game.add(new Plate(sp.mahzen.plate.x, sp.mahzen.plate.y, 'mahzen', 0)));
      R.blocks.push(game.add(new PBlock(sp.mahzen.block.x, sp.mahzen.block.y)));
      game.add(new Mark('groove', sp.mahzen.block.x, sp.mahzen.block.y, { tx: sp.mahzen.vines.x - 20, ty: sp.mahzen.vines.y + 6 }));
      sp.mahzen.braziers.forEach((b, i) => {
        R.mahzen.push(game.add(new Brazier(b.x, b.y, 'mahzen', i, b.n)));
        game.add(new Mark('dots', b.x - 30, b.y + 6, { n: b.n }));
      });
      game.add(new Mark('crack', sp.mahzen.crackPx.x, sp.mahzen.crackPx.y));
    },

    solved(game, id) { const s = (game || G) && S(game || G); return !!(s && s[id] && s[id].solved); },

    /** Mangal tutuştu (ateş topu / alev / patlama). */
    light(game, b) {
      const s = S(game);
      if (b.lit) return;
      if (b.pid === 'kor') {
        b.lit = true; s.kor.lit[b.idx] = 1; sfx('ignite', b.x, b.y);
        if (s.kor.lit[0] && s.kor.lit[1] && !s.kor.solved) Puzzles.solve(game, 'kor');
        return;
      }
      const m = s.mahzen;
      if (!m.plate || m.solved || wrongT > 0) { b.puff = 1; return; }   // parmaklık kapalıyken / sıfırlanırken tutmaz
      b.lit = true; m.lit[b.idx] = 1; m.seq.push(b.n); sfx('ignite', b.x, b.y);
      const k = m.seq.length - 1;
      if (m.seq[k] !== ORDER[k]) { wrongT = WRONG_T; sfx('hit', b.x, b.y); }
      else if (m.seq.length === ORDER.length) Puzzles.solve(game, 'mahzen');
    },

    solve(game, id) {
      const s = S(game), sp = site(game), T = game.world.T;
      if (s[id].solved) return;
      s[id].solved = 1;
      if (id === 'kor') setTiles(game, sp.kor.gate, T.RUINFLOOR);
      else if (id === 'batik') setTiles(game, sp.batik.gate, T.RUINFLOOR);
      else setTiles(game, sp.mahzen.crack, T.RUINFLOOR);
      shake(game, 5); sfx('stone', game.player.x, game.player.y);
      emit(game, 'puzzle', { id });
      Puzzles.reward(game, id);
    },

    /** Keşif ödülü: tecrübe + yazıt; bulmaca başına bir kez (kayıtta tutulur). Hazine sandıkta (Inventory, tek açılış). */
    reward(game, id) {
      const s = S(game);
      if (s.rewarded[id]) return false;
      s.rewarded[id] = 1;
      emit(game, 'xp', { amount: XP[id], reason: 'puzzle:' + id });
      toast(game, 'Keşif: ' + NAME[id] + ' · +' + XP[id] + ' tecrübe', 'quest');
      if (LV.UI && LV.UI.showDialog && game.state === 'play') LV.UI.showDialog({ speaker: 'Taşa kazınmış yazı', role: NAME[id], text: LORE[id], options: [{ label: '(Devam)' }] });
      return true;
    },

    /** Blok: kökenine (ya da yakınına) döner; oyuncu/katı varlık üstüne ve oda içine konmaz. Yer yoksa bekler. */
    returnBlock(game, b) {
      if (b.lifted) return false;
      const spot = freeSpot(game, b);
      if (!spot) { b.waitHome = true; b.solid = false; b.z = 0; b.zv = 0; b.vx = b.vy = 0; return false; }
      b.x = spot.x; b.y = spot.y; b.vx = b.vy = 0; b.z = 0; b.zv = 0; b.thrown = 0;
      b.dead = false; b.remove = false; b.solid = true; b.waitHome = false; b.awayT = 0;
      ptext(game, b.x, b.y - 26, '✦', '#9fe6ff');
      return true;
    },

    tick(game, dt) {
      const s = S(game), sp = site(game), p = game.player;
      if (!sp || !p) return;
      // yavaş: bloklar (1 Hz) + perde durumları
      slowAcc += dt;
      if (slowAcc >= 1) {
        slowAcc = 0;
        for (const b of R.blocks) {
          if (b.lifted) { b.awayT = 0; continue; }
          if (b.waitHome) { Puzzles.returnBlock(game, b); continue; }
          const far = U.dist(b.x, b.y, b.origin.x, b.origin.y) > AWAY_D;
          const stuck = game.world.isSolid(Math.floor(b.x / TS), Math.floor(b.y / TS));
          b.awayT = far || stuck ? b.awayT + 1 : 0;
          if (b.awayT >= AWAY_T || stuck) Puzzles.returnBlock(game, b);
        }
      }
      if (!s.kor.curtain && R.curtain && (R.curtain.dead || R.curtain.remove)) s.kor.curtain = 1;
      if (!s.mahzen.vines && R.vines && (R.vines.dead || R.vines.remove)) s.mahzen.vines = 1;
      // yanlış sıra: kısa süre sonra hepsi söner (kalıcı kilit yok)
      if (wrongT > 0 && (wrongT -= dt) <= 0) {
        const m = s.mahzen; m.seq = []; m.lit = [0, 0, 0];
        for (const b of R.mahzen) { b.lit = false; b.puff = 1; }
        sfx('hit', R.mahzen[1].x, R.mahzen[1].y);
      }
      // plakalar (oyuncu yakınken)
      const body = p.mount || p;
      const near = (pl) => U.dist2(pl.x, pl.y, body.x, body.y) < 900 * 900;
      for (const pl of R.plates.batik.concat(R.plates.mahzen)) {
        if (!near(pl)) continue;
        capture(game, pl);
        pl.pressed = !!weightOn(game, pl);
        const onIt = U.dist2(pl.x, pl.y, body.x, body.y) < 18 * 18;
        if (onIt && !pl.pressed && pl.dip <= 0) { sfx('stone', pl.x, pl.y); ptext(game, pl.x, pl.y - 20, '...', '#bdb3a0'); }
        pl.dip = onIt && !pl.pressed ? 1 : 0;
      }
      if (!s.batik.solved) {
        const both = R.plates.batik.length === 2 && R.plates.batik.every((pl) => pl.pressed);
        latch.batik = both ? latch.batik + dt : 0;
        if (latch.batik >= LATCH_T) Puzzles.solve(game, 'batik');
      }
      const m = s.mahzen;
      if (!m.plate && m.vines) {
        const pl = R.plates.mahzen[0];
        latch.mahzen = pl && pl.pressed ? latch.mahzen + dt : 0;
        if (latch.mahzen >= LATCH_T) {
          m.plate = 1; setTiles(game, sp.mahzen.grate, game.world.T.RUINFLOOR);
          shake(game, 3); sfx('stone', pl.x, pl.y); emit(game, 'puzzle', { id: 'mahzen', stage: 2 });
        }
      }
    },

    /** Kayıttan durum uygula (taze ya da mevcut dünyaya): karolar her iki yöne eşitlenir. */
    apply(game, d) {
      const s = fresh(), sp = site(game);
      if (d && typeof d === 'object') {
        const b01 = (v) => (v ? 1 : 0);
        if (d.kor) { s.kor.lit = [b01(d.kor.lit && d.kor.lit[0]), b01(d.kor.lit && d.kor.lit[1])]; s.kor.curtain = b01(d.kor.curtain); s.kor.solved = b01(d.kor.solved); }
        if (d.batik) s.batik.solved = b01(d.batik.solved);
        if (d.mahzen) {
          const m = d.mahzen;
          s.mahzen.vines = b01(m.vines); s.mahzen.plate = b01(m.plate) && s.mahzen.vines; s.mahzen.solved = b01(m.solved);
          const seq = Array.isArray(m.seq) ? m.seq.slice(0, 3).map(Number) : [];
          const ok = seq.every((v, i) => v === ORDER[i]);
          s.mahzen.seq = s.mahzen.solved ? ORDER.slice() : (ok && s.mahzen.plate ? seq : []);
        }
        if (d.rewarded) for (const k in d.rewarded) if (XP[k]) s.rewarded[k] = 1;
      }
      if (s.kor.solved) s.kor.lit = [1, 1];
      if (s.mahzen.solved) { s.mahzen.vines = 1; s.mahzen.plate = 1; }
      s.mahzen.lit = R.mahzen.map((b) => (s.mahzen.seq.indexOf(b.n) >= 0 ? 1 : 0));
      game.puzzles = s; wrongT = 0; latch.batik = latch.mahzen = 0;
      if (!sp) return;
      const T = game.world.T;
      R.kor.forEach((b, i) => { b.lit = !!s.kor.lit[i]; });
      R.mahzen.forEach((b, i) => { b.lit = !!s.mahzen.lit[i]; });
      const syncGrowth = (key, gone, kind, at) => {
        const e = R[key];
        if (gone) { if (e && !e.remove) { e.dead = true; e.solid = false; e.remove = true; } }
        else if (!e || e.remove || e.dead) R[key] = game.add(new Overgrowth(at.x, at.y, kind));
      };
      syncGrowth('curtain', s.kor.curtain, 'roots', sp.kor.curtain);
      syncGrowth('vines', s.mahzen.vines, 'vines', sp.mahzen.vines);
      setTiles(game, sp.kor.gate, s.kor.solved ? T.RUINFLOOR : T.RUINWALL);
      setTiles(game, sp.batik.gate, s.batik.solved ? T.RUINFLOOR : T.RUINWALL);
      setTiles(game, sp.mahzen.grate, s.mahzen.plate ? T.RUINFLOOR : T.FENCE);
      setTiles(game, sp.mahzen.crack, s.mahzen.solved ? T.RUINFLOOR : T.RUINWALL);
    },

    /** Test / UI. */
    refs: () => R,
    state: S,
  };

  LV.Puzzles = Puzzles;
})();

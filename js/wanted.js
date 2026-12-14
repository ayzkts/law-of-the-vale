/* Vadi'nin Yasası — Kraliyet Aranma Seviyesi (LV.Wanted)
   Isı (heat) modeli, muhafız görüşü + düdük, soğuma, seviye ≥3'te kasaba kapılarından takviye. */
(function () {
  'use strict';
  const CFG = LV.CFG, U = LV.U;
  const WC = CFG.WANTED;
  const HALF_FOV = (130 * Math.PI / 180) / 2;
  const HEAR = 110;
  const DEFAULT_HEAT = { assault: 35, murder: 100, theft: 70, arson: 50 };
  const GUARDS = [];         // her adım yeniden doldurulur (tahsis yok)
  let gates = null, gatesWorld = null;

  /* ---------------- adalet (P2.3): kalıcı ceza borcu + kasaba itibarı ---------------- */
  const JUSTICE = {
    fine: { assault: 40, theft: 80, arson: 60, murder: 150 }, guardMurder: 250,
    rep: { assault: -5, theft: -10, arson: -8, murder: -25 },
    assaultWin: 30,                    // aynı hedefe saldırı bu süre içinde tek ceza
    minFine: 20,                       // borçsuz aranmada seviye başına asgari ceza
    bribeRate: 0.6, bribeFailHeat: 30, bribeLock: 300, bribeMaxLevel: 2,
    resistLock: 30, payRep: 5, jailOnly: 4,   // payRep 2→5 (D5): ödemek zindana ve rüşvete karşı seçilir kalsın
    jailMin: 6, jailMax: 48, jailPer: 25,
    demandT: 12, demandCD: 90, demandRange: 160, demandLeave: 420,
    questRep: { bandits: 15, starstone: 10 },
  };
  function freshJustice() { return { bounty: 0, rep: 0, crimes: 0, jailed: 0, repQ: {}, bribeLock: 0, resistLock: 0, demandCD: 0, demand: null }; }
  function J(game) { return game.justice || (game.justice = freshJustice()); }
  function clampRep(v) { return Math.max(-100, Math.min(100, Math.round(v))); }
  function fineCost(game) { const j = J(game), lvl = (game.wanted && game.wanted.level) || 0; return Math.max(j.bounty, JUSTICE.minFine * lvl); }
  function bribeCost(game) { return Math.ceil(fineCost(game) * JUSTICE.bribeRate); }
  function jailHours(game) { return Math.round(Math.max(JUSTICE.jailMin, Math.min(JUSTICE.jailMax, JUSTICE.jailMin + fineCost(game) / JUSTICE.jailPer))); }
  function audio(name) { if (LV.Audio && LV.Audio.play) LV.Audio.play(name); }

  function emit(game, name, data) { if (game && game.events) game.events.emit(name, data); }
  function toast(game, text, kind) { emit(game, 'toast', { text, kind: kind || 'info' }); }
  function isNight(game) { return !!(game.time && LV.Lighting && LV.Lighting.isNight && LV.Lighting.isNight(game)); }
  function inTown(game, x, y) {
    const z = game.world && game.world.zones && game.world.zones.town;
    return z ? U.pointInRect(x, y, z) : false;
  }
  function maxCooldown(level) { return WC.cooldownBase + WC.cooldownPerLevel * level; }
  function playerBody(game) { const p = game.player; return p ? (p.mount || p) : null; }

  /** Muhafız / köylü ~range içinde görüş hattıyla görüyorsa tanığı döndürür. */
  function witness(game, x, y, range) {
    const r2 = (range || 350) * (range || 350), list = game.entities;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead || e.remove || e.asleep || (e.type !== 'guard' && e.type !== 'villager')) continue;   // uyuyan köylü tanık değil
      if (U.dist2(e.x, e.y, x, y) > r2) continue;
      if (LV.Physics.los(game, e.x, e.y, x, y)) return e;
    }
    return null;
  }

  function guardSees(game, g, px, py, range) {
    const dx = px - g.x, dy = py - g.y, d2 = dx * dx + dy * dy;
    if (d2 < HEAR * HEAR) return true;                 // duyma mesafesi
    if (d2 > range * range) return false;
    if (Math.abs(U.angleDiff(g.angle, Math.atan2(dy, dx))) > HALF_FOV) return false;
    return LV.Physics.los(game, g.x, g.y, px, py);
  }

  function alertGuards(game, x, y, radius, except) {
    const r2 = radius * radius;
    for (let i = 0; i < GUARDS.length; i++) {
      const g = GUARDS[i];
      if (g === except || g.canSee || g.leaving || !g.alert) continue;
      if (U.dist2(g.x, g.y, x, y) <= r2) g.alert(game, x, y);
    }
  }

  function collectGuards(game) {
    GUARDS.length = 0;
    const list = game.entities;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.type === 'guard' && !e.dead && !e.remove) GUARDS.push(e);
    }
  }

  function setLastSeen(W, x, y) {
    if (!W.lastSeen) W.lastSeen = { x, y };
    else { W.lastSeen.x = x; W.lastSeen.y = y; }
  }

  /* ---------------------------------------------------------------- kasaba kapıları */
  function spiralFree(w, tx, ty, maxR) {
    for (let r = 0; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = tx + dx, y = ty + dy;
        if (!w.isSolid(x, y) && !w.isSolid(x + 1, y) && !w.isSolid(x - 1, y) && !w.isSolid(x, y + 1) && !w.isSolid(x, y - 1)) return { tx: x, ty: y };
      }
    }
    return null;
  }

  function getGates(game) {
    const w = game.world;
    if (gates && gatesWorld === w) return gates;
    gatesWorld = w; gates = [];
    if (!w) return gates;
    const ts = CFG.TILE, half = ts / 2;
    const z = w.zones && w.zones.town;
    if (!z) {
      const gs = (w.spawns && w.spawns.guards) || [];
      for (let i = 0; i < gs.length; i++) gates.push({ x: gs[i].x, y: gs[i].y });
      return gates;
    }
    const T = w.T || {};
    const roads = [T.ROAD, T.COBBLE, T.DIRT, T.BRIDGE].filter((v) => v !== undefined);
    const tx0 = Math.floor(z.x / ts) + 1, tx1 = Math.floor((z.x + z.w) / ts) - 2;
    const ty0 = Math.floor(z.y / ts) + 1, ty1 = Math.floor((z.y + z.h) / ts) - 2;
    const cand = [];
    const test = (tx, ty) => {
      if (roads.indexOf(w.tileAt(tx, ty)) >= 0 && !w.isSolid(tx, ty)) cand.push({ x: tx * ts + half, y: ty * ts + half });
    };
    for (let tx = tx0; tx <= tx1; tx++) { test(tx, ty0); test(tx, ty1); }
    for (let ty = ty0 + 1; ty < ty1; ty++) { test(tx0, ty); test(tx1, ty); }
    for (let i = 0; i < cand.length; i++) {
      const c = cand[i];
      let ok = true;
      for (let k = 0; k < gates.length; k++) if (U.dist2(c.x, c.y, gates[k].x, gates[k].y) < 220 * 220) { ok = false; break; }
      if (ok) gates.push(c);
    }
    if (!gates.length) {
      const mids = [[z.x + z.w / 2, z.y + 40], [z.x + z.w / 2, z.y + z.h - 40], [z.x + 40, z.y + z.h / 2], [z.x + z.w - 40, z.y + z.h / 2]];
      for (let i = 0; i < mids.length; i++) {
        const f = spiralFree(w, Math.floor(mids[i][0] / ts), Math.floor(mids[i][1] / ts), 8);
        if (f) gates.push({ x: f.tx * ts + half, y: f.ty * ts + half });
      }
    }
    return gates;
  }

  function spawnReinforcement(game) {
    if (!LV.Guard) return false;
    const pts = getGates(game);
    const body = playerBody(game);
    if (!pts.length || !body) return false;
    const cam = game.camera, m = 60;
    let best = null, bd = Infinity, far = null, fd = -1;
    for (let i = 0; i < pts.length; i++) {
      const g = pts[i];
      const d2 = U.dist2(g.x, g.y, body.x, body.y);
      if (d2 > fd) { fd = d2; far = g; }
      const onScreen = cam && g.x > cam.x - m && g.x < cam.x + cam.w + m && g.y > cam.y - m && g.y < cam.y + cam.h + m;
      if (onScreen || d2 < 420 * 420) continue;
      if (d2 < bd) { bd = d2; best = g; }   // görünmeyen en yakın kapı
    }
    const pt = best || far;
    if (!pt) return false;
    const g = new LV.Guard(pt.x, pt.y, { patrol: [{ x: pt.x, y: pt.y }], reinforcement: true });
    g.state = 'chase';
    if (game.wanted.lastSeen) { g.lastSeen.x = game.wanted.lastSeen.x; g.lastSeen.y = game.wanted.lastSeen.y; }
    else { g.lastSeen.x = body.x; g.lastSeen.y = body.y; }
    game.add(g);
    return true;
  }

  /* ---------------------------------------------------------------- seviye değişimi */
  function raiseTo(game, level) {
    const W = game.wanted, prev = W.level;
    if (level <= prev) return;
    W.level = level;
    W.cooldownMax = maxCooldown(level);
    emit(game, 'wanted', { level, prev });
    if (prev === 0) toast(game, 'Kraliyet Muhafızları seni arıyor!', 'bad');
    else toast(game, 'Aranma seviyen yükseldi: ' + level, 'bad');
  }

  function dropLevel(game) {
    const W = game.wanted, prev = W.level;
    if (prev <= 0) return;
    W.heat = (prev - 1) * 100;
    W.level = prev - 1;
    W.cooldown = 0;
    W.cooldownMax = maxCooldown(W.level);
    emit(game, 'wanted', { level: W.level, prev });
    if (W.level === 0) {
      // (bildirim ui.js'de: ödeme/zindan sonrası susar — çift bildirim kaldırıldı, final D6)
      W.lastSeen = null; W.reinfToast = false;
      for (let i = 0; i < GUARDS.length; i++) {
        const g = GUARDS[i];
        g.canSee = false;
        if (g.reinforcement) { if (g.dismiss) g.dismiss(game); }
        else if (g.state !== 'patrol' && g.resetAI) g.resetAI();
      }
    } else toast(game, 'Aranma seviyen düştü', 'info');
  }

  /** Suçsuz ısı (ödeme reddi / başarısız rüşvet): ceza borcu eklemez. */
  function provoke(game, heat) {
    const W = game.wanted, body = playerBody(game);
    W.heat = Math.min(WC.maxLevel * 100, Math.max(W.heat, W.level * 100 - 99) + heat);
    W.cooldown = 0;
    raiseTo(game, Math.min(WC.maxLevel, Math.ceil(W.heat / 100)));
    if (body) { setLastSeen(W, body.x, body.y); collectGuards(game); alertGuards(game, body.x, body.y, 650, null); }
  }

  /** Borcu kapat + aranmayı sıfırla (ödeme, rüşvet, zindan). */
  function settle(game, how) {
    const j = J(game);
    j.bounty = 0; j.demand = null; j.resistLock = 0; j.demandCD = JUSTICE.demandCD; j.settledT = game.t;
    Wanted.reset(game);
    emit(game, 'justice', { how, rep: j.rep });
  }

  /** Kasabada borçlu oyuncuyu gören muhafız ödeme ister; süre dolar ya da reddedilirse seviye 1. */
  function updateDemand(game, j, body, dt) {
    const d = j.demand;
    if (d) {
      const g = d.guard;
      if (!g || g.dead || g.remove || U.dist(g.x, g.y, body.x, body.y) > JUSTICE.demandLeave) { j.demand = null; j.demandCD = JUSTICE.demandCD; return; }
      d.t -= dt;
      if (d.t <= 0) refuse(game, g);
      return;
    }
    if (j.demandCD > 0 || !inTown(game, body.x, body.y)) return;
    for (let i = 0; i < GUARDS.length; i++) {
      const g = GUARDS[i];
      if (g.leaving || g.reinforcement || !guardSees(game, g, body.x, body.y, JUSTICE.demandRange)) continue;
      j.demand = { guard: g, t: JUSTICE.demandT };
      if (g.say) g.say('Dur! Kraliyete ' + j.bounty + ' altın borcun var.', 3, '#ffd75e');
      toast(game, 'Bir muhafız ödenmemiş cezan için seni çağırıyor. Yanına gidip konuş.', 'bad');
      return;
    }
  }
  function refuse(game, g) {
    const j = J(game);
    j.demand = null; j.demandCD = JUSTICE.demandCD;
    if (g && g.say) g.say('Demek öyle. Yakalayın şunu!', 1.8, '#ff9a8a');
    provoke(game, 100);
  }

  /* ---------------------------------------------------------------- API */
  const Wanted = {
    init(game) {
      game.wanted = {
        level: 0, cooldown: 0, cooldownMax: maxCooldown(0), seen: false, lastSeen: null, heat: 0,
        whistleCD: 0, spawnT: 3, reinforcements: 0, lastArson: -999, reinfToast: false,
      };
      game.justice = freshJustice();
      if (LV.Save && LV.Save.register) LV.Save.register('justice', {
        save: (g) => { const j = J(g); return { bounty: j.bounty, rep: j.rep, crimes: j.crimes, jailed: j.jailed, repQ: Object.assign({}, j.repQ), bribeLock: Math.max(0, j.bribeLock) }; },
        load: (g, d) => {
          const j = J(g);
          if (!d) return;
          j.bounty = Math.max(0, Math.floor(+d.bounty || 0)); j.rep = clampRep(+d.rep || 0);
          j.crimes = d.crimes | 0; j.jailed = d.jailed | 0; j.bribeLock = Math.max(0, +d.bribeLock || 0);
          j.repQ = (d.repQ && typeof d.repQ === 'object') ? Object.assign({}, d.repQ) : {};
        },
      }, 45);
      if (game.__wantedBound || !game.events) return;
      game.__wantedBound = true;
      const ev = game.events;

      ev.on('damage', (d) => {
        const p = game.player;
        if (!d || !d.target || !p || d.source !== p) return;
        const t = d.target;
        if (t === p || (t.team !== 'town' && t.team !== 'guard')) return;
        // aynı hedefe ardışık vuruşlar tek saldırı (yanma hasarı için daha uzun pencere)
        const win = d.kind === 'fire' ? 4 : 0.8;
        const last = t._wantedHitT;
        t._wantedHitT = game.t;
        if (last !== undefined && game.t - last < win) return;
        Wanted.addCrime(game, 'assault', t.x, t.y, t.team === 'guard' ? 60 : 35, undefined, t);
      });

      ev.on('kill', (d) => {
        const p = game.player;
        if (!d || !d.target || !p || d.source !== p) return;
        const t = d.target;
        if (t === p || (t.team !== 'town' && t.team !== 'guard')) return;
        Wanted.addCrime(game, 'murder', t.x, t.y, t.team === 'guard' ? 160 : 100, undefined, t);
      });

      ev.on('mount', (d) => {
        const p = game.player;
        if (!d || !d.owned || !d.mount || d.rider !== p) return;
        const m = d.mount;
        const w = witness(game, m.x, m.y, 350);
        if (w) {
          if (w.say) w.say(w.type === 'guard' ? 'Hırsız!' : (m.type === 'cart' ? 'Arabayı çalıyorlar!' : 'Atı çalıyorlar!'), 1.6, '#ff8a7a');
          Wanted.addCrime(game, 'theft', m.x, m.y, 70, true, m);
        } else {
          emit(game, 'crime', { type: 'theft', x: m.x, y: m.y, witnessed: false });
          toast(game, 'Kimse görmedi... binek artık senin.', 'info');
        }
      });

      ev.on('ignite', (d) => {
        const p = game.player;
        if (!d || !p || d.source !== p || d.x === undefined) return;
        if (!inTown(game, d.x, d.y)) return;
        const W = game.wanted;
        if (game.t - W.lastArson < 10) return;
        W.lastArson = game.t;
        Wanted.addCrime(game, 'arson', d.x, d.y, 50);
      });
    },

    /** Suç işle: ısı ekle, seviye yükselt, olay yay. heat / witnessed / target isteğe bağlı. */
    addCrime(game, type, x, y, heat, witnessed, target) {
      const W = game.wanted;
      if (!W) return;
      if (heat === undefined || heat === null) heat = DEFAULT_HEAT[type] || 30;
      if (witnessed === undefined) witnessed = !!witness(game, x, y, 350);
      emit(game, 'crime', { type, x, y, witnessed });
      if (!(heat > 0)) return;
      Wanted.fine(game, type, target);
      W.heat = Math.min(WC.maxLevel * 100, W.heat + heat);
      W.cooldown = 0;
      raiseTo(game, Math.min(WC.maxLevel, Math.ceil(W.heat / 100)));
      const body = playerBody(game);
      const lx = body ? body.x : x, ly = body ? body.y : y;
      setLastSeen(W, lx, ly);
      collectGuards(game);
      alertGuards(game, lx, ly, 650, null);
    },

    update(game, dt) {
      const W = game.wanted;
      if (!W) return;
      const p = game.player;
      if (W.whistleCD > 0) W.whistleCD -= dt;
      collectGuards(game);
      W.cooldownMax = maxCooldown(W.level);

      let seen = false, reinf = 0;
      const body = playerBody(game);
      if (W.level > 0 && p && !p.dead && body) {
        const range = WC.sightRange * (isNight(game) ? 0.65 : 1);
        let spotter = null;
        for (let i = 0; i < GUARDS.length; i++) {
          const g = GUARDS[i];
          if (g.reinforcement && !g.leaving) reinf++;
          if (g.leaving) { g.canSee = false; continue; }
          const s = guardSees(game, g, body.x, body.y, range);
          if (s && !g.canSee) {
            if (g.say) g.say('!', 1.4, '#ff4a3a');
            if (!spotter) spotter = g;
          }
          g.canSee = s;
          if (s) seen = true;
        }
        if (spotter) {
          if (W.whistleCD <= 0) {
            W.whistleCD = 5;
            if (LV.Audio && LV.Audio.play) LV.Audio.play('whistle', { x: spotter.x, y: spotter.y });
          }
          alertGuards(game, body.x, body.y, 700, spotter);
        }
      } else {
        for (let i = 0; i < GUARDS.length; i++) {
          const g = GUARDS[i];
          g.canSee = false;
          if (g.reinforcement && !g.leaving) reinf++;
        }
      }
      W.seen = seen;
      W.reinforcements = reinf;

      // adalet zamanlayıcıları + kasabada ödeme talebi
      const j = J(game);
      if (j.bribeLock > 0) j.bribeLock -= dt;
      if (j.resistLock > 0) j.resistLock -= dt;
      if (j.demandCD > 0) j.demandCD -= dt;
      if (W.level === 0 && j.bounty > 0 && p && !p.dead && body) updateDemand(game, j, body, dt);
      else if (j.demand) j.demand = null;

      // soğuma
      if (seen) {
        W.cooldown = 0;
        setLastSeen(W, body.x, body.y);
      } else if (W.level > 0 && p && !p.dead && body) {
        const rate = inTown(game, body.x, body.y) ? WC.townSlowFactor : 1;
        W.cooldown += dt * rate;
        if (W.cooldown >= W.cooldownMax) dropLevel(game);
      }

      // takviye (seviye ≥3)
      if (W.level >= 3 && p && !p.dead) {
        W.spawnT -= dt;
        if (W.spawnT <= 0) {
          W.spawnT = 12;
          const cap = Math.min(8, 2 * (W.level - 2));
          if (W.reinforcements < cap && spawnReinforcement(game)) {
            W.reinforcements++;
            if (!W.reinfToast) { W.reinfToast = true; toast(game, 'Kasaba kapılarından takviye muhafızlar geliyor!', 'bad'); }
          }
        }
      } else if (W.spawnT < 3) W.spawnT = 3;
    },

    reset(game) {
      const W = game.wanted;
      if (!W) return;
      const prev = W.level;
      W.level = 0; W.heat = 0; W.cooldown = 0; W.cooldownMax = maxCooldown(0);
      W.seen = false; W.lastSeen = null; W.whistleCD = 0; W.spawnT = 3; W.reinforcements = 0; W.reinfToast = false;
      const list = game.entities;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.type !== 'guard') continue;
        e.canSee = false;
        if (e.reinforcement) e.remove = true;
        else if (!e.dead && e.resetAI) e.resetAI();
      }
      GUARDS.length = 0;
      if (prev !== 0) emit(game, 'wanted', { level: 0, prev });
    },

    /* ---------------- adalet API (P2.3) ---------------- */
    /** Suça ceza borcu + itibar kaybı yaz. Aynı olay iki kez yazılmaz: hedef başına cinayet/hırsızlık bir kez,
        saldırı JUSTICE.assaultWin içinde bir kez, öldüren vuruşun saldırısı cinayete dahil. */
    fine(game, type, target) {
      const j = J(game);
      let f = JUSTICE.fine[type];
      if (!f) return 0;
      if (target) {
        if (type === 'assault' && target.hp <= 0) return 0;
        const k = target._fined || (target._fined = {});
        if (type === 'assault') { if (k.assault !== undefined && game.t - k.assault < JUSTICE.assaultWin) return 0; k.assault = game.t; }
        else { if (k[type]) return 0; k[type] = true; }
        if (type === 'murder' && target.team === 'guard') f = JUSTICE.guardMurder;
      }
      j.bounty += f; j.crimes++;
      j.rep = clampRep(j.rep + (JUSTICE.rep[type] || 0));
      emit(game, 'bounty', { type, amount: f, bounty: j.bounty, rep: j.rep });
      return f;
    },

    /** Muhafızın etkileşim etiketi (Guard.update her adım sorar). */
    guardLabel(game, g) {
      const W = game.wanted, j = J(game);
      if (!W || g.dead || g.leaving || g.reinforcement && W.level <= 0) return null;
      if (W.level > 0) return j.resistLock > 0 ? null : 'Teslim ol';
      if (j.bounty > 0) return 'Konuş: Ödenmemiş ceza';
      const side = LV.Side && LV.Side.guardLabel ? LV.Side.guardLabel(game, g) : null;   // P3.10: Dönmeyen Nöbetçi
      const story = LV.Story && LV.Story.guardLabel ? LV.Story.guardLabel(game, g) : null;   // P3.9: yüzbaşı ile taç konuşması
      return side && LV.Side.guardUrgent(game, g) ? side : (story || side);
    },

    /** Teslim ol / ödeme diyaloğu. Ödeme gücü yoksa yalnız zindan; seviye ≥4'te yalnız zindan. */
    talk(game, g) {
      const W = game.wanted, j = J(game), p = game.player, ui = LV.UI;
      if (!W || !p || !ui || !ui.showDialog) return false;
      const lvl = W.level, cost = fineCost(game), gold = p.gold || 0;
      if (lvl <= 0 && j.bounty <= 0) {
        const story = () => !!(LV.Story && LV.Story.captainTalk && LV.Story.captainTalk(game, g));
        const hasStory = !!(LV.Story && LV.Story.guardLabel && LV.Story.guardLabel(game, g));
        if (hasStory && !(LV.Side && LV.Side.guardUrgent && LV.Side.guardUrgent(game, g))) return story();   // teklif bekler, hikâye önce
        if (LV.Side && LV.Side.guardTalk && LV.Side.guardTalk(game, g, hasStory ? story : null)) return true;   // rapor: yan görev önce, "(Başka bir konu)" hikâyeye
        return story();
      }
      const opts = [];
      if (lvl < JUSTICE.jailOnly) {
        opts.push(gold >= cost ? { label: `Cezayı öde (${cost} altın)`, action: () => Wanted.pay(game, g) }
          : { label: `Cezayı öde (${cost} altın) — kesen yetmiyor`, action: () => Wanted.talk(game, g) });
        if (lvl > 0 && lvl <= JUSTICE.bribeMaxLevel && !g.captain && j.bribeLock <= 0) {
          const b = bribeCost(game);
          opts.push(gold >= b ? { label: `Avucuna ${b} altın sıkıştır`, action: () => Wanted.bribe(game, g) }
            : { label: `Avucuna ${b} altın sıkıştır — kesen yetmiyor`, action: () => Wanted.talk(game, g) });
        }
      }
      opts.push({ label: `Zindana gir (~${jailHours(game)} saat)`, action: () => Wanted.jail(game, g) });
      if (lvl > 0) opts.push({ label: 'Direnmek', action: () => Wanted.resist(game, g) });
      else opts.push(j.demand ? { label: 'Ödemeyi reddet', action: () => refuse(game, g) } : { label: '(Ayrıl)' });
      let text;
      if (lvl >= JUSTICE.jailOnly) text = 'Kan döktün. Altınla kapanacak iş değil bu. Silahını bırak; gerisine yargıç karar verir.';
      else if (lvl > 0) text = j.rep <= -30 ? 'Yine mi sen? Kraliyetin sabrı da kesen gibi dipte. Öde ya da zincire vurulursun.'
        : 'Silahını indir. Cezanı ödersen bu iş burada kapanır; ödemezsen zindanda kapanır.';
      else text = j.rep <= -30 ? 'Defterde adın kalın harflerle yazılı. ' + j.bounty + ' altın, şimdi.' : 'Kayıtlarda ödenmemiş ' + j.bounty + ' altın cezan var. Kraliyet unutmaz.';
      if (j.demand) j.demand.t = Math.max(j.demand.t, 4);     // diyalog süresince talep düşmez
      ui.showDialog({ speaker: g.captain ? 'Muhafız Yüzbaşısı' : 'Kraliyet Muhafızı', role: 'Kraliyet Muhafızları', text, options: opts });
      return true;
    },

    pay(game, g) {
      const W = game.wanted, j = J(game), p = game.player;
      if (!p || (W.level <= 0 && j.bounty <= 0) || W.level >= JUSTICE.jailOnly) return false;
      const cost = fineCost(game);
      if ((p.gold || 0) < cost) return false;
      p.gold -= cost;
      if (j.bounty > 0) j.rep = clampRep(j.rep + JUSTICE.payRep);
      audio('coin');
      settle(game, 'pay');
      if (g && g.say) g.say('Kayıtların temiz. Bir daha görmeyeyim.', 2, '#d8e6ff');
      toast(game, cost + ' altın ceza ödedin. Kraliyet defterinde adın temizlendi.', 'good');
      return true;
    },

    /** Rüşvet: seviye 1–2, yüzbaşı hariç. Başarısızlıkta altın gider, ısı artar, 300 sn yeniden denenemez. */
    bribe(game, g) {
      const W = game.wanted, j = J(game), p = game.player;
      if (!p || W.level <= 0 || W.level > JUSTICE.bribeMaxLevel || (g && g.captain) || j.bribeLock > 0) return false;
      const b = bribeCost(game);
      if ((p.gold || 0) < b) return false;
      p.gold -= b;
      audio('coin');
      j.bribeLock = JUSTICE.bribeLock;                     // başarıda da kilit: art arda ucuz kaçış yok
      const chance = Math.max(0.2, Math.min(0.85, 0.55 + j.rep / 200));
      if (Math.random() < chance) {
        settle(game, 'bribe');
        if (g && g.say) g.say('Ben bir şey görmedim.', 2, '#d8e6ff');
        toast(game, 'Muhafız altını cebine indirdi. Bu seferlik görmezden geldi.', 'good');
        return true;
      }
      j.resistLock = JUSTICE.resistLock;
      if (g) { if (g.say) g.say('Rüşvet mi? Kraliyet muhafızına!', 1.8, '#ff9a8a'); g.state = 'chase'; g.canSee = true; g.lostT = 0; }
      provoke(game, JUSTICE.bribeFailHeat);
      toast(game, 'Rüşvet geri tepti: altının gitti, muhafızlar daha da hırslandı.', 'bad');
      return false;
    },

    /** Zindan: borç kadar saat geçer, borç ve aranma silinir, çalınan binekler sahibine döner. */
    jail(game, g) {
      const W = game.wanted, j = J(game), p = game.player, T = game.time;
      if (!p || p.dead || (W.level <= 0 && j.bounty <= 0)) return false;
      const hrs = jailHours(game);
      if (p.mount && p.dismount) p.dismount(game, true);
      const list = game.entities;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.stolen || e.rider || e.dead || !e.home) continue;
        // ahırına: home inişte indiği yere kayar (releaseRider) → değişmez `stable` (final denetim: binek indiği yerde kalıyordu)
        const s = e.stable || e.home;
        e.owned = true; e.stolen = false; e.x = s.x; e.y = s.y; e.vx = 0; e.vy = 0; e.home.x = s.x; e.home.y = s.y;
        if (s.a !== undefined) { e.angle = s.a; e.homeAngle = s.a; } else if (e.homeAngle !== undefined) e.angle = e.homeAngle;
        if (e.baseLabel) e.interactLabel = e.baseLabel();
      }
      settle(game, 'jail');
      j.jailed++;
      if (T) { T.hours += hrs; while (T.hours >= 24) { T.hours -= 24; T.day = (T.day || 1) + 1; } }
      // serbest bırakma: yüzbaşının nöbet yeri
      let cap = null;
      for (let i = 0; i < list.length; i++) if (list[i].type === 'guard' && list[i].captain && !list[i].dead) { cap = list[i]; break; }
      const base = cap ? ((cap.dayPatrol || cap.patrol || [])[0] || cap) : (g || p);
      const ts = CFG.TILE, f = game.world ? spiralFree(game.world, Math.floor(base.x / ts), Math.floor(base.y / ts) + 2, 8) : null;
      p.x = f ? f.tx * ts + ts / 2 : base.x; p.y = f ? f.ty * ts + ts / 2 : base.y;
      p.vx = 0; p.vy = 0; p.stun = 0; p.burning = 0;
      p.hp = Math.max(p.hp, p.maxHp * 0.35); p.stamina = p.maxStamina;   // 0,6→0,35 (D5): altınsız tam iyileşme yolu olmasın
      toast(game, `${hrs} saat zindanda kaldın. Borcun silindi.`, 'info');
      if (LV.Save && LV.Save.save) LV.Save.save('auto');
      if (LV.UI && LV.UI.showDialog) LV.UI.showDialog({ speaker: 'Zindancı', role: 'Kraliyet Zindanı',
        text: 'Kapı açık. Taş duvarlar sana bir şey öğrettiyse ne âlâ; öğretmediyse yine görüşürüz.', options: [{ label: '(Çık)' }] });
      return true;
    },

    resist(game, g) {
      const j = J(game);
      j.resistLock = JUSTICE.resistLock;                   // diyalog duraklatmasıyla bedava kaçış yok
      if (g) { if (g.say) g.say('Kılıç konuşsun o hâlde!', 1.6, '#ff9a8a'); if (game.wanted.level > 0) { g.state = 'chase'; g.canSee = true; g.lostT = 0; } }
    },

    /** Görev itibarı: görev başına bir kez. */
    questRep(game, id) {
      const j = J(game), r = JUSTICE.questRep[id];
      if (!r || j.repQ[id]) return 0;
      j.repQ[id] = true;
      j.rep = clampRep(j.rep + r);
      toast(game, 'Kasabada itibarın arttı (+' + r + ')', 'good');
      return r;
    },

    /** Fiyat çarpanı: itibar +100 → alış ×0.9 / satış ×1.1; −100 → tersi. */
    priceMul(game, sell) {
      const r = (game && game.justice) ? game.justice.rep : 0;
      if (Math.abs(r) < 20) return 1;                      // "Tanınmıyor" bandı fiyatı etkilemez
      return sell ? 1 + r / 1000 : 1 - r / 1000;
    },
    repName(rep) { return rep >= 60 ? 'Kahraman' : rep >= 20 ? 'Saygın' : rep > -20 ? 'Tanınmıyor' : rep > -60 ? 'Şüpheli' : 'Kanun kaçağı'; },
    justice: J,
    JUSTICE,

    /* yardımcılar (UI / test için) */
    witness,
    gates: getGates,
  };

  LV.Wanted = Wanted;
})();

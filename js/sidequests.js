/* Yan görevler (LV.Side, P3.10). Görevler game.quests.list içinde yaşar (HUD, minimap, kayıt aynı yol); göreve özgü durum game.side'da.
   Quests.init/populate/refresh/talk, Villager.update/onInteract ve Inventory.innMenu bu modülü çağırır; main.js değişmedi.
   1. parti: side_saman (Kül Kokan Saman, Seyis Hıdır) · side_kadeh (Kadehteki Arma, Hancı Mera).
   Ödüller `paid` ile bir kez; görev veren ölür ya da ulaşılamazsa görev kilitlenmez (ödül karar anında verilir). */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const U = LV.U;
  const XP = { side_saman: 90, side_kadeh: 70, side_sefer: 100, side_nobet: 100 };
  const SEFER = { gold: 80, toll: 45, ambushR: 380, dropR: 150, lostR: 1600, lostT: 20, leaveR: 1300 };
  const NOBET = { gold: 50, repTrue: 5, repMid: 2, midRep: 20, wrapT: 3, hp: 100, follow: 62, lostR: 650, stuckT: 4, nearK: 1.45, midK: 2.25, farK: 2.6 };
  const INN = { room: 18, hearth: 7 };                 // Kadehteki Arma: kalıcı han indirimi (25 → 18, 10 → 7)
  const KADEH_PRICE = 60;
  const RIT = { go: 21, start: 22, end: 1.5, wake: 6, near: 240 };   // Ilgın'ın gecesi (saat)
  const WHO = {
    seyis: { name: 'Seyis Hıdır', role: 'Oakhaven Ahırı' },
    ilgin: { name: 'Ilgın', role: 'Şapel çırağı' },
    depot: { name: 'Ambarcı Sevim', role: 'Oakhaven Ambarı' },
    tilki: { name: 'Tilki', role: 'Yol kesici' },
    coban: { name: 'Çoban Yaşar', role: 'Kuzey Ağılı' },
    captain: { name: 'Yüzbaşı Varol', role: 'Kraliyet Muhafızları · Oakhaven' },
    guard: { name: 'Kraliyet Muhafızı', role: 'Kraliyet Muhafızları' },
    deniz: { name: 'Muhafız Deniz', role: 'Kuzey devriyesi' },
    mera: { name: 'Hancı Mera', role: 'Kızıl Han' },
    blacksmith: { name: 'Demirci Borin', role: "Oakhaven'ın Demircisi" },
    clue: { name: 'İz', role: 'Ahır' },
  };

  /* ---------------------------------------------------------------- yardımcılar */
  function S(game) { return game && game.side; }
  function fresh() {
    return { saman: { clues: {}, seen: 0, choice: null, horse: null }, kadeh: { cup: 0, borin: 0, choice: null },
      sefer: { road: 0, ambush: 0, choice: null, delivered: 0 }, nobet: { clues: {}, found: 0, escort: 0, home: 0, told: 0, choice: null },
      inn: 0, paid: {}, told: {} };
  }
  function Q(game, id) { return LV.Quests && LV.Quests.get ? LV.Quests.get(game, id) : null; }
  function st(game, id) { const q = Q(game, id); return q ? q.state : null; }
  function emit(game, n, d) { if (game && game.events) game.events.emit(n, d); }
  function toast(game, text, kind) { emit(game, 'toast', { text, kind: kind || 'quest' }); }
  function audio(n, o) { if (LV.Audio && LV.Audio.play) LV.Audio.play(n, o); }
  function say(who, text, options) {
    if (!LV.UI || !LV.UI.showDialog) return false;
    const w = WHO[who] || { name: '???', role: '' };
    LV.UI.showDialog({ speaker: w.name, role: w.role, text, options: options && options.length ? options : [{ label: 'Devam' }] });
    return true;
  }
  function back(fb) { return fb ? [{ label: '(Başka bir konu)', action: fb }] : []; }
  function setTarget(q, x, y) { if (!q.target) q.target = { x, y }; else { q.target.x = x; q.target.y = y; } }
  function alive(e) { return e && !e.dead && !e.remove; }
  function hours(game) { return game.time ? game.time.hours : 12; }
  function inH(h, a, b) { return a <= b ? h >= a && h < b : h >= a || h < b; }
  const T = () => LV.CFG.TILE;
  function freeNear(x, y) {
    const N = LV.Nav;
    if (!N || !N.walkable || N.walkable(x, y)) return { x, y };
    for (let r = 16; r <= 160; r += 12) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (N.walkable(px, py)) return { x: px, y: py };
    }
    return { x, y };
  }
  /** Ana hikâyenin sonu: null (bitmedi) | 'kral' | 'vadi' | 'borin' — diyalog çeşitlemesi için. */
  function ending(game) { const s = game.story; return s && s.ended ? s.choice : null; }
  function knowsTolun(game) { const q = Q(game, 'story_muhur'); return !!q && q.state === 'done'; }
  function rep(game, d) {
    const j = game.justice;
    if (!j || !d) return;
    j.rep = U.clamp(j.rep + d, -100, 100);
    toast(game, `İtibar ${d > 0 ? '+' : ''}${d} (${j.rep})`, d > 0 ? 'good' : 'info');
  }
  function invCount(game, id) { return (game.inventory && game.inventory.items[id]) || 0; }

  /** Görev bitişi: ödül paid ile bir kez. */
  function finish(game, id, extra) {
    const q = Q(game, id), s = S(game);
    if (!q || q.state === 'done') return false;
    q.state = 'done'; q.target = null;
    for (const o of q.objectives) o.done = true;
    emit(game, 'quest', { id, state: 'done' });
    audio('quest');
    toast(game, 'Görev Tamamlandı: ' + q.title);
    if (!s.paid[id]) {
      s.paid[id] = 1;
      emit(game, 'xp', { amount: XP[id], reason: 'quest:' + id });
      toast(game, `+${XP[id]} tecrübe` + (extra ? ' · ' + extra : ''), 'good');
    }
    return true;
  }
  function ready(game, id) {
    const q = Q(game, id);
    if (!q || q.state !== 'active') return;
    q.state = 'ready';
    emit(game, 'quest', { id, state: 'ready' });
    audio('quest');
  }

  /* ---------------------------------------------------------------- yerler */
  function bld(game, kind) { return game.world.buildings.find((b) => b.kind === kind) || null; }
  function places(game) {
    if (R.places) return R.places;
    const TS = T(), st0 = bld(game, 'stable'), ch = bld(game, 'chapel');
    const P2 = (tx, ty) => ({ x: (tx + 0.5) * TS, y: (ty + 0.5) * TS });
    const sx = st0 ? st0.tx : 34, sy = st0 ? st0.ty : 163;
    R.places = {
      ring: freeNear(P2(sx + 11, sy + 13).x, P2(sx + 11, sy + 13).y),        // ahırın güneydoğusu, padok dışı
      saman: freeNear(P2(sx + 5, sy + 12).x, P2(sx + 5, sy + 12).y),         // saman yığınlarının yanı
      yun: freeNear(P2(sx + 13, sy + 10).x, P2(sx + 13, sy + 10).y),         // padok çitinin dibi
      chapel: ch ? freeNear(ch.door.x, ch.door.y + 40) : freeNear(P2(115, 140).x, P2(115, 140).y),
    };
    return R.places;
  }

  /* ---------------------------------------------------------------- görev tanımları */
  function defs() {
    return [
      { id: 'side_saman', title: 'Kül Kokan Saman', giver: 'seyis', giverName: WHO.seyis.name, state: 'available', side: true,
        desc: 'Üç gecedir ahırın samanlığı tütüyor. Gündüz izlere bak, gece ahırı gözetle; kim olduğunu bul ve ne yapacağına karar ver.',
        objectives: [{ text: 'Ahırdaki izleri incele', done: false, progress: 0, total: 3 }, { text: 'Gece ahırı gözetle (22:00–01:30)', done: false },
          { text: 'Ne yapacağına karar ver', done: false }, { text: "Seyis Hıdır'a dön", done: false }], target: null },
      { id: 'side_kadeh', title: 'Kadehteki Arma', giver: 'innkeeper', giverName: WHO.mera.name, state: 'locked', side: true,
        desc: "Gümüş kadehin kenarındaki arma Hancı Mera'nın büyükannesinin hikâyesine çıkıyor. Hikâyenin öbür yarısı Borin'de.",
        objectives: [{ text: "Hancı Mera'ya armayı göster", done: false }, { text: "Borin'e dedesinin anlattığını sor", done: false }, { text: "Hancı Mera'ya dön", done: false }], target: null },
      { id: 'side_sefer', title: 'Gümüşsu Seferi', giver: 'depot', giverName: WHO.depot.name, state: 'available', side: true,
        desc: "Kuzey Ağılı'ndaki çobanların kışlık erzakı ambarda bekliyor. Doğu köprüsünün başını yol kesiciler tutmuş.",
        objectives: [{ text: 'Ambarın önündeki erzak arabasına bin', done: false }, { text: 'Köprü yolunu aç (barikatı yak, kayaları kaldır)', done: false, progress: 0, total: 4 },
          { text: "Arabayı Kuzey Ağılı'na götür", done: false }, { text: "Ambarcı Sevim'e dön", done: false }], target: null },
      { id: 'side_nobet', title: 'Dönmeyen Nöbetçi', giver: 'captain', giverName: WHO.captain.name, state: 'available', side: true,
        desc: "Muhafız Deniz iki gecedir kuzey devriyesinden dönmedi. Fısıldayan Vadi'de, kurtların tarafında izini sür.",
        objectives: [{ text: "Fısıldayan Vadi'de izleri sür", done: false, progress: 0, total: 3 }, { text: "Deniz'i bul", done: false },
          { text: "Deniz'i kasabaya getir", done: false }, { text: "Yüzbaşı Varol'a rapor ver", done: false }], target: null },
    ];
  }

  /* ---------------------------------------------------------------- varlıklar */
  const R = { clues: {}, ilgin: null, places: null };
  const CLUE = {
    saman: { label: 'İncele: Kararmış saman', text: 'Samanın bir köşesi kararmış ama yanmamış, sönmüş. Burnuna lamba yağı kokusu geliyor. Biri burada bir şey yakmış, sonra bastırıp söndürmüş.' },
    yun: { label: 'İncele: Çitteki lif', text: 'Çitin kıymığına gri bir yün lifi takılmış. Kalın, kaba dokuma. Kasabada böyle yünü pek giyen yok; şapeldekiler giyer.' },
    halka: { label: 'İncele: Kül halkası', text: 'Kapının önünde külle çizilmiş bir halka, ortasında erimiş bir mum dibi. Halkanın kenarında beş küçük nokta var, dikilitaşlar gibi dizilmiş.' },
  };
  class Clue extends LV.Entity {
    constructor(x, y, id) {
      super(x, y, { r: 8, type: 'sideClue', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' });
      this.clue = id; this.t = Math.random() * 6; this.sortBias = -50;
    }
    // final D6: Seyis görevi vermeden ölürse ahırdaki ipucu görevi başlatır (yoksa görev kalıcı olarak açılamıyordu; teslim zaten Seyis'siz çalışır)
    open(game) { const s = S(game), q = st(game, 'side_saman'); return s && (q === 'active' || (q === 'available' && !alive(seyis(game)))) && !s.saman.clues[this.clue]; }
    update(dt, game) { this.t += dt; this.interactLabel = this.open(game) ? CLUE[this.clue].label : null; }
    onInteract(game) {
      if (!this.open(game)) return;
      if (st(game, 'side_saman') === 'available') LV.Quests.accept(game, 'side_saman');
      const s = S(game);
      s.saman.clues[this.clue] = 1;
      audio('ui');
      refresh(game);
      const n = Object.keys(s.saman.clues).length;
      say('clue', CLUE[this.clue].text + (n >= 3 ? '\n\nBirisi buraya geceleri geliyor. Gece ahırı gözetlemen gerek.' : ''), [{ label: '(Devam)' }]);
    }
    draw(ctx, game) {
      const on = this.open(game), x = this.x, y = this.y;
      ctx.save();
      if (this.clue === 'halka') {
        ctx.strokeStyle = 'rgba(60,56,52,0.85)'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.ellipse(x, y, 16, 9, 0, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(70,64,58,0.9)';
        for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i / 5) * TAU; ctx.fillRect(x + Math.cos(a) * 16 - 1.5, y + Math.sin(a) * 9 - 1.5, 3, 3); }
        ctx.fillStyle = '#e9dfc4'; ctx.fillRect(x - 2, y - 3, 4, 4);
      } else if (this.clue === 'saman') {
        ctx.fillStyle = 'rgba(40,30,22,0.75)'; ctx.beginPath(); ctx.ellipse(x, y, 14, 7, 0.3, 0, TAU); ctx.fill();
      } else {
        ctx.strokeStyle = '#a8a39c'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 5, y - 12); ctx.quadraticCurveTo(x + 4, y - 8, x - 1, y - 2); ctx.stroke();
      }
      if (on) { ctx.globalAlpha = 0.35 + 0.25 * Math.sin(this.t * 4); ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y - 4, 18, 0, TAU); ctx.stroke(); }
      ctx.restore();
    }
  }

  /** Ilgın: şapel çırağı. Gündüz şapel kapısında, gece (görev çözülmediyse) ahırın önünde mum yakar. Kaçırılan gece ertesi gece tekrarlanır. */
  class Ilgin extends LV.Villager {
    constructor(x, y) {
      super(x, y, { name: 'Ilgın (Şapel çırağı)' });
      this.sideIlgin = true; this.ritual = false; this.speed = 54;
      this.look.tunic = '#8a857d'; this.look.tunicDark = '#6a655e'; this.look.dress = true; this.look.longHair = true; this.look.hat = 0; this.look.basket = false;
      this.candle = { radius: 70, color: [255, 190, 110], intensity: 0.6, flicker: 0.5 };
    }
    plan(game) {
      const s = S(game), h = hours(game), P = places(game);
      const night = s && !s.saman.choice && inH(h, RIT.go, RIT.end);
      if (night) return { x: P.ring.x + 18, y: P.ring.y + 6, act: inH(h, RIT.start, RIT.end) ? 'ritual' : 'go' };
      return { x: P.chapel.x, y: P.chapel.y, act: inH(h, RIT.end, RIT.wake) ? 'sleep' : 'day' };
    }
    update(dt, game) {
      this.commonTimers(dt);
      if (this.dead) { this.interactLabel = null; this.light = null; this.updateCorpse(dt, game); return; }
      this.interactLabel = ilginLabel(game, this);
      if (this.stun > 0) { LV.Physics.integrate(game, this, dt, 0.2); return; }
      if (this.burnPanic(dt, game)) { this.ritual = false; this.light = null; return; }
      if (this.panicT > 0) { this.panicT -= dt; this.ritual = false; this.light = null; this.flee(dt, game); return; }
      const p = this.plan(game), NV = LV.Nav, d2 = U.dist2(this.x, this.y, p.x, p.y);
      let arrived = d2 < 20 * 20;
      if (!arrived && NV && NV.isFar(game, this, 900)) { this.x = p.x; this.y = p.y; this.vx = this.vy = 0; NV.reset(this); arrived = true; }   // görünmüyorsa yerine
      else if (!arrived && NV) {
        const r = NV.navTo(game, this, p.x, p.y, this.speed, dt, { arrive: 14 });
        arrived = r === 1;
        // yol bulunamaz ya da 8 sn ilerleyemezse hedefe konur: gece etkinliği hiçbir zaman kilitlenmez
        this.stuckSide = r === -1 ? 99 : (Math.abs(this.vx) + Math.abs(this.vy) < 8 ? (this.stuckSide || 0) + dt : 0);
        if (this.stuckSide > 8) { this.x = p.x; this.y = p.y; this.vx = this.vy = 0; NV.reset(this); this.stuckSide = 0; arrived = true; }
      }
      if (arrived) this.idle(dt, game);
      this.animate(dt);
      this.asleep = arrived && p.act === 'sleep';
      this.ritual = arrived && p.act === 'ritual';
      this.light = this.ritual ? this.candle : null;
    }
    draw(ctx, game) {
      super.draw(ctx, game);
      if (this.ritual && !this.dead) {
        ctx.save(); ctx.fillStyle = '#f3ead2'; ctx.fillRect(this.x - 14, this.y - 6, 3, 7);
        ctx.fillStyle = 'rgba(255,200,110,' + (0.7 + 0.3 * Math.sin(game.t * 13)).toFixed(2) + ')';
        ctx.beginPath(); ctx.ellipse(this.x - 12.5, this.y - 9, 1.8, 3, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
    }
  }

  /* ---------------------------------------------------------------- görev veren köylüler */
  function seyis(game) { for (const e of game.entities) if (e.type === 'villager' && e.jobIdx === 3 && !e.remove) return e; return null; }
  function depot(game) { for (const e of game.entities) if (e.type === 'villager' && e.jobIdx === 4 && !e.remove) return e; return null; }
  function awake(e) { return alive(e) && !e.asleep && !(e.panicT > 0); }
  /** Villager.update her adım sorar: yalnız görev konusu varken etiket döner (diğer köylüler etiketsiz kalır). */
  function villagerLabel(game, v) {
    const s = S(game);
    if (!s || !awake(v)) return null;
    if (v.jobIdx === 3) {
      if (v.job && !v._sideNamed) { v._sideNamed = true; v.name = 'Hıdır (Seyis)'; }
      const q = st(game, 'side_saman');
      if (q === 'available') return 'Konuş: Seyis Hıdır (!)';
      if (q === 'active' || q === 'ready') return 'Konuş: Seyis Hıdır';
      if (q === 'done' && !s.told.seyis) return 'Konuş: Seyis Hıdır';
    }
    if (v.jobIdx === 4) {
      if (v.job && !v._sideNamed) { v._sideNamed = true; v.name = 'Sevim (Ambarcı)'; }
      if (st(game, 'side_saman') === 'active' && s.saman.clues.saman && !s.told.depot) return 'Konuş: Ambarcı Sevim (lamba yağı)';
      const q = st(game, 'side_sefer');
      if (q === 'available') return 'Konuş: Ambarcı Sevim (!)';
      if (q === 'active' || q === 'ready') return 'Konuş: Ambarcı Sevim';
      if (q === 'done' && !s.told.sevim) return 'Konuş: Ambarcı Sevim';
    }
    return null;
  }
  function ilginLabel(game, e) {
    const s = S(game);
    if (!s || e.asleep) return null;
    if (st(game, 'side_saman') === 'active' && s.saman.seen && !s.saman.choice) return 'Konuş: Ilgın';
    if (s.saman.choice && !s.told.ilgin) return 'Konuş: Ilgın';
    if (e.ritual && !s.saman.choice) return 'Konuş: Ilgın';
    return null;
  }

  /* ---------------------------------------------------------------- Kül Kokan Saman: diyaloglar */
  function samanAccept(game) {
    if (st(game, 'side_saman') !== 'available') return;
    LV.Quests.accept(game, 'side_saman');
    say('seyis', 'Gündüz izlere bak. Gece ben bekleyemem; atlar sabah beşte yem ister, ben de dokuzda yatarım. Bulursan, kim olursa olsun, önce bana söyle.', [{ label: 'Söylerim.' }]);
  }
  function talkSeyis(game, v) {
    const s = S(game), q = st(game, 'side_saman');
    if (q === 'available') {
      say('seyis', "(Seyis bir atın boynunu okşuyor, gözü ahırın kapısında.) Üç gecedir samanlık tütüyor. Alev değil, duman. Sabah geliyorum, bir köşe kararmış, atlar terlemiş. Muhafıza söyledim, 'saman kendiliğinden tutuşur' dedi. Kendiliğinden tutuşan saman kül halkası çizmez ama.", [
        { label: '[Kabul et] Bakarım.', action: () => samanAccept(game) },
        { label: 'Kül halkası mı?', action: () => say('seyis', 'Kapının önünde. Biri parmağıyla çizmiş gibi, yusyuvarlak. Ben dua bilmem ama o şekil bir duaya benziyor.', [
          { label: '[Kabul et] Kimin çizdiğini bulurum.', action: () => samanAccept(game) }, { label: 'Şimdi olmaz.' }]) },
        { label: 'Şimdi olmaz.' },
      ]);
      return;
    }
    if (q === 'active') {
      const n = Object.keys(s.saman.clues).length;
      say('seyis', n < 3 ? `İzler ahırın çevresinde. Samanlığa, çite, kapının önüne bak. (${n}/3)` : 'Gündüz kimse gelmiyor, ben buradayım. Gece gel, saat on bir gibi. Ben o saatte horluyorum.', [{ label: 'Peki.' }]);
      return;
    }
    if (q === 'ready') { samanTurnIn(game); return; }
    if (q === 'done' && !s.told.seyis) {
      s.told.seyis = 1;
      const line = s.saman.horse ? 'Kır at nasıl? Yemini vaktinde ver, terini sil. Huysuzlanırsa kulağının arkasını kaşı, sever.' : 'Samanlık o geceden beri tütmedi. Atlar da rahat. Ne yaptınsa, iş görmüş.';
      say('seyis', line, [{ label: '(Ayrıl)' }]);
    }
  }
  /** Seyis'in hediyesi: ahırdaki sahipli bir at oyuncunun olur (owned=false → binmek suç değil; Save `r.o` ile saklar). */
  function giveHorse(game) {
    const s = S(game), P = places(game);
    let best = null, bd = Infinity;
    for (const e of game.entities) {
      if (e.type !== 'horse' || !alive(e) || !e.owned || e.rider) continue;
      const d = U.dist2(e.x, e.y, P.ring.x, P.ring.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) { const p = game.player; if (p) p.gold = (p.gold || 0) + 60; return '+60 altın (ahırda at kalmamış)'; }
    best.owned = false; best.stolen = false; best.sideGift = true;
    s.saman.horse = best.saveKey || 'horse?';
    return 'Kır at artık senin';
  }
  function samanTurnIn(game) {
    const s = S(game), c = s.saman.choice;
    if (st(game, 'side_saman') !== 'ready') return;
    let extra = '', text;
    if (c === 'teslim' || c === 'ikna') extra = s.paid.horse ? '' : (s.paid.horse = 1, giveHorse(game));
    // ahırda verilecek at kalmadıysa (çalındı/öldü) altın verilir; replik de ona göre (final denetim)
    const horse = !!s.saman.horse;
    if (c === 'teslim') text = "Şapel çırağı mı? Vay. Cezasını yazmışlar, iyi. Ama içim rahat değil, bilmiyorum neden. " + (horse ? 'Al, şu kır at artık senin; ahırda en iyi o koşar. Boş gezen at huysuzlanır.' : 'Sana bir at verecektim ama ahırda hayvan kalmamış. Al şu keseyi, kendine bir binek bulursun.');
    else if (c === 'ikna') text = 'Bir daha olmayacak mı? Kimdi, sormayacağım. Yüzünden belli, iyi biriymiş. ' + (horse ? 'Al, şu kır at senin. Boş gezen at huysuzlanır, sık bin.' : 'At verecektim, ahır bomboş. Şu kese de iş görür.');
    else if (c === 'sir') text = 'Kaza mı? ...Peki. Sen öyle diyorsan. Bu gece samanlık tütmezse inanırım.';
    else text = 'Şapel çırağını gömmüşler. Yangınlar da kesildi. Ne düşüneceğimi bilmiyorum. Sağ ol, yine de baktın.';
    finish(game, 'side_saman', extra);
    s.told.seyis = 1;
    say('seyis', text, [{ label: '(Ayrıl)' }]);
  }
  function talkDepot(game) {
    const s = S(game);
    s.told.depot = 1;
    say('depot', 'Lamba yağı mı? Geçen hafta şapele iki testi sattım. Ne yapacaklar bilmem, mum dökerler herhalde. Benim yağım çuval yakmaz, yakarsa da ben yakmam; ambarın içi saman dolu.', [{ label: 'Anladım.' }]);
  }
  const ILGIN_END = {
    vadi: 'Taş yeniden yanıyor diyorlar. Belki artık buna gerek yok. Ama alışkanlık işte, bırakamıyorum.',
    kral: "Meydanda Kral'ın sancakları var artık. Bu duayı okuyana iyi gözle bakmazlar.",
    borin: 'Tacı eritmişler. Geriye anacak bir şey kalmadı, bu halkadan başka.',
  };
  function ilginChoose(game, c) {
    const s = S(game), q = st(game, 'side_saman');
    if (s.saman.choice || q !== 'active') return false;
    if (c === 'ikna' && !knowsTolun(game)) return false;
    s.saman.choice = c;
    const p = game.player;
    let text;
    if (c === 'teslim') {
      text = 'Peki. Haklısın, atlar ne yaptı ki. Cezamı öderim. (Ertesi sabah ' + (alive(captain(game)) ? 'Yüzbaşı Varol' : 'muhafızlar') + ', Ilgın adına yirmi altın ceza yazar.)';
      rep(game, 5);
    } else if (c === 'sir') {
      text = "Sağ ol. Bunu unutmam. Al, şapelin mana özleri; bana yasak, sana değil. Bir de şu otuz altın... borcum kalsın istemem.";
      if (!s.paid.ilgin) { s.paid.ilgin = 1; if (LV.Inventory) LV.Inventory.add('mana_ozu', 2); if (p) p.gold = (p.gold || 0) + 30; toast(game, '+2 Mana Özü · +30 altın', 'good'); }
    } else {
      text = ending(game) === 'vadi' ? 'Taşın ışığında mı? ...Evet. Annem orayı bilmezdi, ben bilirim artık. Bir dahaki Kül Gecesi oraya çıkarım. Atlar rahat uyusun.'
        : 'Taşın başında... Annem orayı bilmezdi. Ben bilirim artık. Bir dahaki Kül Gecesi oraya çıkarım. Atlar rahat uyusun.';
    }
    const q0 = Q(game, 'side_saman');
    q0.objectives[2].done = true;
    s.told.ilgin = 1;
    if (alive(seyis(game))) ready(game, 'side_saman');
    else { q0.state = 'ready'; samanTurnInSilent(game); }     // Seyis yoksa ödül hemen (kilit yok)
    refresh(game);
    say('ilgin', text, [{ label: '(Ayrıl)' }]);
    return true;
  }
  function samanTurnInSilent(game) {
    const s = S(game), c = s.saman.choice;
    let extra = '';
    if ((c === 'teslim' || c === 'ikna') && !s.paid.horse) { s.paid.horse = 1; extra = giveHorse(game); }
    finish(game, 'side_saman', extra);
  }
  function talkIlgin(game, e) {
    const s = S(game), q = st(game, 'side_saman'), end = ending(game);
    if (s.saman.choice) {
      if (!s.told.ilgin) s.told.ilgin = 1;
      const L = { teslim: 'Cezamı ödedim. Kızmıyorum sana. Biraz kızıyorum. Geçer.', sir: 'Mumu artık şapelin arkasında yakıyorum. Kimse görmüyor. Sen de görmedin, değil mi?', ikna: 'Taşa çıkacağım, söz. Yolu bana sen gösterdin sayılır.' };
      say('ilgin', L[s.saman.choice] || 'Mumlar bugün de erken bitti.', [{ label: '(Ayrıl)' }]);
      return;
    }
    if (q !== 'active' || !s.saman.seen) {
      say('ilgin', e.ritual ? '(Kız mumu eliyle kapatır.) Dua ediyorum, o kadar. Git hadi, ışığı kaçırıyorsun.' : 'Şapelde mumlar çabuk bitiyor. Yağ da pahalı. Sen bir şey mi istiyorsun?', [{ label: '(Ayrıl)' }]);
      return;
    }
    const why = () => {
      const t = "Büyükannem Tolun Bey'in salonunda öldü, Kül Gecesi'nde. Annem her yıl o gece kapının önüne kül halkası çizerdi; beş nokta dikilitaşlar için, ortadaki mum yıldız için. Annem de gitti. Şapelde mum yakmama izin vermiyorlar, 'eski yasanın duası' diyorlar. Ahır kasabanın en karanlık köşesi, kimse görmez sanmıştım." + (end ? ' ' + ILGIN_END[end] : '');
      const o = [
        { label: alive(captain(game)) ? '[Teslim et] Seyis de Yüzbaşı da bilmeli.' : '[Teslim et] Seyis de muhafızlar da bilmeli.', action: () => ilginChoose(game, 'teslim') },
        { label: "[Sır] Seyis'e kaza derim. Bir daha burada yakma.", action: () => ilginChoose(game, 'sir') },
      ];
      if (knowsTolun(game)) o.push({ label: end === 'vadi' ? '[İkna] Duanı ışıklı taşın başında et.' : "[İkna] Duanı Yıldız Taşı'nın başında et; orası onun yeri.", action: () => ilginChoose(game, 'ikna') });
      o.push({ label: 'Biraz düşüneyim.' });
      say('ilgin', t, o);
    };
    say('ilgin', '(Kız irkilir, mumu eliyle kapatır.) Ben... bir şey yakmıyorum. Yani yakıyorum ama yalnız mumu. Saman bir kere tutuştu, hemen söndürdüm. Yemin ederim.', [
      { label: 'Burada ne yapıyorsun?', action: why },
      { label: 'Biraz düşüneyim.' },
    ]);
  }

  /* ---------------------------------------------------------------- Kadehteki Arma */
  function kadehEligible(game) {
    const I = game.inventory;
    return !!I && (invCount(game, 'gumus_kadeh') > 0 || !!(I.chests && (I.chests.nehir || I.chests.mahzen)));
  }
  const MERA_END = {
    vadi: 'Taş yeniden yanıyor ya. Belki artık kimse kimseyi suçlamaz.',
    kral: 'Sancaklar dikildi, kayıtlar yazılacak. Yanlış yazılacaklar, onu da biliyorum.',
    borin: 'Tacı eritmişler. İyi etmişler belki; o masayı da keşke biri eritseydi.',
    none: 'Taç kimin eline geçerse geçsin, o geceyi bir masanın başlattığını bilsin isterdim.',
  };
  function kadehAccept(game, cup) {
    const s = S(game);
    if (st(game, 'side_kadeh') !== 'available') return;
    LV.Quests.accept(game, 'side_kadeh');
    s.kadeh.cup = cup ? 1 : 0;
    Q(game, 'side_kadeh').objectives[0].done = true;
    say('mera', "Yarısını. Öbür yarısının Borin'in dedesinde olduğunu söylerdi; ikisi o gece aynı ocağın başındaymış. O inatçı keçiye sor. Bana dört maşrapa borcu var, onu da hatırlat.", [{ label: "Borin'e sorarım." }]);
  }
  function kadehChoose(game, c) {
    const s = S(game), p = game.player;
    if (st(game, 'side_kadeh') !== 'active' || !s.kadeh.borin || s.kadeh.choice) return false;
    const has = invCount(game, 'gumus_kadeh') > 0;
    if ((c === 'hediye' || c === 'sat') && !has) return false;
    if (c === 'soyle' && has) return false;
    s.kadeh.choice = c;
    let text, extra = '';
    if (c === 'hediye') {
      LV.Inventory.take('gumus_kadeh', 1); s.inn = 1; extra = `Han: oda ${INN.room}, ocak başı ${INN.hearth} altın`;
      text = '(Mera kadehi ocağın üstündeki rafa koyar.) Orada dursun. Bundan sonra sana oda on sekiz, ocak başı yedi. Pazarlık yok, şarap var.';
    } else if (c === 'sat') {
      LV.Inventory.take('gumus_kadeh', 1); if (p) p.gold = (p.gold || 0) + KADEH_PRICE; audio('coin'); extra = `+${KADEH_PRICE} altın`;
      text = 'Altmış. Hak ettiğinden fazla, ama büyükannem için. (Keseyi tezgâha bırakır.)';
    } else if (c === 'sakla') {
      text = 'Senin bulduğun, senin kadehin. Yalnız arada kenarındaki armaya bak; kimin elinden geçtiğini unutma.';
    } else {
      s.inn = 1; extra = `Han: oda ${INN.room}, ocak başı ${INN.hearth} altın`;
      text = 'Tüccar mı? Hangisi olduğunu bulurum; Kızıl Han\'a uğramayan tüccar yok. Parasını ben veririm. Sen de bundan sonra odayı on sekize tutarsın, ocak başını yediye. Teşekkür niyetine.';
    }
    finish(game, 'side_kadeh', extra);
    say('mera', text, [{ label: '(Ayrıl)' }]);
    return true;
  }
  function meraFinal(game, fb) {
    const s = S(game), end = ending(game) || 'none', has = invCount(game, 'gumus_kadeh') > 0;
    const t = "(Mera tezgâhı silmeyi bırakır.) Büyükannem ölmeden bir gece anlattı. Elçinin muhafızıyla Tolun'un yeminlilerinden biri kılıç çekmiş; ikisi birden ocağın önündeki uzun masaya devrilmiş. Masa ocağı devirmiş, ocak perdeyi tutuşturmuş. Kimse meşale atmamış. Bir masa devrilmiş, o kadar. Altmış yıldır muhafızlar kuzeyliyi, kuzeyliler Kral'ı suçlar. Büyükannem ikisinin de yanıldığını bilip sustu. " + MERA_END[end];
    const o = has ? [
      { label: '[Hediye et] Kadeh senin, Mera.', action: () => kadehChoose(game, 'hediye') },
      { label: `[Sat] Kadehi sana satayım (${KADEH_PRICE} altın).`, action: () => kadehChoose(game, 'sat') },
      { label: '[Sakla] Kadeh bende kalsın.', action: () => kadehChoose(game, 'sakla') },
    ] : [
      { label: '[Söyle] Kadeh bir tüccarın tezgâhına gitti.', action: () => kadehChoose(game, 'soyle') },
    ];
    say('mera', t, o.concat(back(fb)));
  }
  /** Han menüsünden önce: Mera'nın konusu varsa diyaloğu devralır, "(Başka bir konu)" menüye döner. */
  function innTalk(game, fb) {
    const s = S(game), q = st(game, 'side_kadeh');
    if (!s || !LV.UI || !LV.UI.showDialog) return false;
    if (q === 'available') {
      const has = invCount(game, 'gumus_kadeh') > 0;
      const t = has ? '(Mera heybenden sarkan kadehi görür, elinden alır, kenarını başparmağıyla siler.) İki kanat, arasında yıldız. Bunu nereden buldun? Bu Tolun Bey\'in hanesinin arması. Büyükannem o salonda sakiydi, Kül Gecesi\'nde. Bize hep yarım anlattı, gerisini yutardı.'
        : 'Bir şey soracağım. Yolda kenarında arma olan bir gümüş kadeh gördün mü hiç? Tüccarlar konuşuyor, kuzeyden biri böyle bir kadeh satmış.';
      const o = has ? [{ label: '[Dinle] Büyükannen ne anlatırdı?', action: () => kadehAccept(game, true) }]
        : [{ label: '[Anlat] Gördüm. İki kanat, arasında bir yıldız. Sattım ama.', action: () => kadehAccept(game, false) }];
      o.push({ label: 'Sonra konuşuruz.' });
      o.push(...back(fb));
      say('mera', t, o);
      return true;
    }
    if (q === 'active' && s.kadeh.borin && !s.kadeh.choice) { meraFinal(game, fb); return true; }
    return false;
  }
  function borinKadeh(game) {
    const s = S(game);
    s.kadeh.borin = 1;
    const q = Q(game, 'side_kadeh'); q.objectives[1].done = true;
    refresh(game);
    say('blacksmith', "Mera mı gönderdi? Dört maşrapayı hatırlattı mı? Hatırlatmıştır. (Borin çekici bırakır.) Dedem anlatırdı: o gece salonda bir kız sakilik ediyormuş, elinde testi. Kavga başlayınca ocağın başındaymış. Dedem ateşin nasıl başladığını görmedi ama kızın gördüğünü söylerdi. 'O kız gördü, ömrü boyunca da sustu' derdi. Mera'nın büyükannesi demek. Hıh. Küçük dünya.", [{ label: "Mera'ya söylerim." }]);
  }

  /* ================================================================ 2. parti: yerler */
  function P2(tx, ty) { const TS = T(); return { x: (tx + 0.5) * TS, y: (ty + 0.5) * TS }; }
  function places2(game) {
    if (R.places2) return R.places2;
    const TS = T(), w = game.world, dep = bld(game, 'depot'), br = (w.bridges && w.bridges[1]) || { x0: 112, x1: 115, y0: 96, y1: 106 };
    const cart = dep ? freeNear(dep.door.x, dep.door.y - 80) : freeNear(P2(116, 168).x, P2(116, 168).y);
    const by = (br.y0 + 0.5) * TS, block = [];
    for (let i = 0; i < 4; i++) block.push({ x: (br.x0 + 0.5 + i) * TS, y: by, rock: i === 0 || i === 3 });
    const amb = P2(br.x0 + 3.5, br.y0 - 12), drop = freeNear(P2(br.x0 + 9.5, br.y0 - 24).x, P2(br.x0 + 9.5, br.y0 - 24).y);
    // Dönmeyen Nöbetçi: Deniz'in ini vadinin ortasında SABİT (60,40); izler batı köprüsünden ine doğru.
    // Final denetim: eskiden Wildlife bölgelerini okuyordu ama populate Wildlife.init'ten önce koştuğu için hep bu yedeğe düşüyordu (P3'ten beri böyle
    // oynandı/test edildi); Side.reset sonradan çağrılınca gerçek ine (9,89) kayabiliyordu → açık sabit, oturumdan bağımsız. Eskort kurtları bu inden gelir.
    const den = { x: 60 * TS, y: 40 * TS, r: 400 };
    const bs = (w.bridges || []).map((b) => ({ x: (b.x0 + 2) * TS, y: (b.y0 - 2) * TS }));
    const from = bs.length ? bs.reduce((a, b) => (U.dist2(b.x, b.y, den.x, den.y) < U.dist2(a.x, a.y, den.x, den.y) ? b : a)) : P2(54, 92);
    const site = freeNear(den.x + (from.x - den.x) * 0.35, den.y + (from.y - den.y) * 0.35);
    const lerp = (k) => freeNear(from.x + (site.x - from.x) * k, from.y + (site.y - from.y) * k);
    const gate = freeNear(P2(80, 123).x, P2(80, 123).y);
    R.places2 = { cart, block, amb, drop, den, site, from, gate, nclue: { mizrak: lerp(0.3), kan: lerp(0.6), fener: lerp(0.86) } };
    return R.places2;
  }
  function inTown(game, x, y) { const z = game.world.zones && game.world.zones.town; return !!z && x > z.x && x < z.x + z.w && y > z.y && y < z.y + z.h; }
  function body(game) { const p = game.player; return p ? (p.mount || p) : null; }
  /** Ödülsüz düşman: XP, altın, ganimet yok; görev sayacına girmez (tekrar doğsa da kasılamaz). */
  function tagNoReward(e) { e.respawned = true; e.group = 'side'; e.xpValue = 0; e.goldMul = 0; e.noLoot = true; e.baseXp = 0; return e; }

  /* ================================================================ Gümüşsu Seferi */
  class SupplyCart extends LV.Cart {
    constructor(x, y) { super(x, y, { angle: -Math.PI / 2, owned: false, load: 'barrels' }); this.name = 'Erzak Arabası'; this.sideCart = true; this.interactLabel = this.baseLabel(); }
    baseLabel() { return 'Bin: Erzak Arabası'; }
    // Ezilme kuralı Mount.onCollide'da ortak (bineğin kendi yaklaşma hızı > TRAMPLE_MIN); ayrı istisna gerekmez.
  }
  /** Çoban Ağılı: erzak buraya boşaltılır. */
  class Drop extends LV.Entity {
    constructor(x, y) { super(x, y, { r: 16, type: 'sideDrop', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' }); this.sortBias = -20; }
    update(dt, game) {
      const s = S(game), c = R.cart;
      this.interactLabel = s && st(game, 'side_sefer') === 'active' && s.sefer.ambush && alive(c) && U.dist2(c.x, c.y, this.x, this.y) < SEFER.dropR * SEFER.dropR ? 'Boşalt: Erzak (Kuzey Ağılı)' : null;
    }
    onInteract(game) { if (this.interactLabel) deliver(game); }
    draw(ctx) {
      const x = this.x, y = this.y;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 8, 30, 9, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#6b4a2e'; ctx.fillRect(x - 30, y - 14, 3, 22); ctx.fillRect(x + 27, y - 14, 3, 22);
      ctx.fillStyle = '#8a6238'; ctx.fillRect(x - 30, y - 10, 60, 3); ctx.fillRect(x - 30, y - 2, 60, 3);
      ctx.fillStyle = '#d6c7a1'; ctx.fillRect(x - 6, y - 24, 12, 8); ctx.fillStyle = '#5a3d22'; ctx.font = '7px serif'; ctx.fillText('AĞIL', x - 9, y - 18);
      ctx.restore();
    }
  }
  /** Ambar kapısındaki not: Sevim yoksa görev buradan alınır (görev veren ölse de kilit yok). */
  class Note extends LV.Entity {
    constructor(x, y) { super(x, y, { r: 8, type: 'sideNote', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' }); }
    update(dt, game) { this.interactLabel = st(game, 'side_sefer') === 'available' && !alive(depot(game)) ? 'Oku: Ambar kapısındaki not' : null; }
    onInteract(game) {
      if (!this.interactLabel) return;
      say('depot', "(Kapıya çivilenmiş bir kâğıt, Sevim'in iri harfleriyle.) \"Kuzey Ağılı'na kışlık erzak. Araba önde. Kim götürürse yükün parası onun.\"", [
        { label: '[Kabul et] Arabayı ben götürürüm.', action: () => seferAccept(game, true) }, { label: '(Bırak)' }]);
    }
    draw(ctx) { if (!this.interactLabel) return; ctx.fillStyle = '#e9dfc4'; ctx.fillRect(this.x - 5, this.y - 18, 10, 12); ctx.fillStyle = '#7a6a50'; ctx.fillRect(this.x - 3, this.y - 15, 6, 1); ctx.fillRect(this.x - 3, this.y - 12, 6, 1); }
  }

  function ensureCart(game, force) {
    const s = S(game), P = places2(game);
    if (st(game, 'side_sefer') !== 'active' || s.sefer.delivered) return;
    const c = R.cart, p = game.player;
    if (force && alive(c)) { if (p && p.mount === c && p.dismount) p.dismount(game, true); c.remove = true; c.dead = true; }
    if (force || !alive(c)) {
      R.cart = game.add(new SupplyCart(P.cart.x, P.cart.y)); R.lostT = 0;
      if (c && !force) toast(game, 'Ambar yeni bir erzak arabası hazırladı.');
    }
  }
  function ensureBlock(game) {
    const s = S(game), P = places2(game), E = LV.Elements;
    if (s.sefer.road || !E || st(game, 'side_sefer') !== 'active') return;
    R.block = R.block || [];
    P.block.forEach((b, i) => {
      if (R.block[i]) return;
      let e;
      if (b.rock) { e = new E.Rock(b.x, b.y, 22); e.mass = 60; }   // araba itemez; telekinezi kaldırır
      else e = new E.Barricade(b.x, b.y, Math.PI / 2);
      e.sideBlock = i; R.block[i] = game.add(e);
    });
  }
  function blockLeft(game) {
    const P = places2(game);
    let n = 0;
    (R.block || []).forEach((e, i) => { const b = P.block[i]; if (e && alive(e) && !e.lifted && U.dist2(e.x, e.y, b.x, b.y) < 60 * 60) n++; });
    return n;
  }
  function seferAccept(game, note) {
    if (st(game, 'side_sefer') !== 'available') return;
    LV.Quests.accept(game, 'side_sefer');
    ensureCart(game); ensureBlock(game); refresh(game);
    if (!note) say('depot', "Araba ambarın önünde, senin sayılır; kimse hırsız demez. Kuzey Ağılı köprüden sonra yolun sağında kalır, çobanlar boşaltır. Kütüklere ateş iyi gelir. Kayalara ne gelir bilmem, sen bilirsin.", [{ label: 'Yola çıkıyorum.' }]);
  }
  function talkSevim(game, v) {
    const s = S(game), q = st(game, 'side_sefer'), end = ending(game);
    if (st(game, 'side_saman') === 'active' && s.saman.clues.saman && !s.told.depot) { talkDepot(game); return; }
    if (q === 'available') {
      const tail = end === 'kral' ? " Kral'ın adamları köprüye bir nöbetçi dikse bu iş bize düşmezdi. Dikmediler." : end ? ' Taç meselesi bitti diyorlar. Yol kesiciler duymamış.' : '';
      say('depot', "(Sevim bir çuvalı arabaya yaslar.) Kuzey Ağılı'ndaki çobanlara kışlık un, tuz, bir de iki fıçı yağ gidecek. Arabacım sabah çıktı, yarım saatte geri geldi. Doğu köprüsünün başına kütük yığmışlar, yanına da kaya. Arkasında kimin beklediğini söylemesine gerek yok." + tail, [
        { label: '[Kabul et] Arabayı ben sürerim.', action: () => seferAccept(game) },
        { label: 'Köprüyü kim tutuyor?', action: () => say('depot', 'Tilki derler. Kızıl bir kürk giyer, haraç ister. Verirsen geçirir. Vermezsen arabacıma sor.', [
          { label: '[Kabul et] Arabayı ben sürerim.', action: () => seferAccept(game) }, { label: 'Şimdi olmaz.' }]) },
        { label: 'Şimdi olmaz.' },
      ]);
      return;
    }
    if (q === 'active') {
      say('depot', s.sefer.delivered ? 'Ağıla vardın mı?' : 'Araba nerede kaldı? Sıkıştıysa söyle, ambarda bir tane daha var. Yükü yeniden bağlarım.', [
        { label: '[Yeni araba] Araba yolda kaldı.', action: () => { ensureCart(game, true); say('depot', 'Önde, ambarın kapısında. Bu sefer kayalara çarpma.', [{ label: 'Peki.' }]); } },
        { label: 'Yoldayım.' },
      ]);
      return;
    }
    if (q === 'ready') { seferTurnIn(game); return; }
    if (q === 'done' && !s.told.sevim) { s.told.sevim = 1; say('depot', 'Çobanlar bir kuzu yollamış, ambarın arkasında meliyor. Ne yapacağımı bilmiyorum.', [{ label: '(Ayrıl)' }]); }
  }
  function seferTurnIn(game) {
    const s = S(game), toll = s.sefer.choice === 'pay', g = toll ? SEFER.toll : SEFER.gold, p = game.player;
    if (st(game, 'side_sefer') !== 'ready') return;
    if (!s.paid.sefer_gold) { s.paid.sefer_gold = 1; if (p) p.gold = (p.gold || 0) + g; audio('coin'); }
    finish(game, 'side_sefer', `+${g} altın`);
    s.told.sevim = 1;
    say('depot', toll ? "Üçte biri gitti demek. Tilki'ye kızamıyorum bile, kışın onun da karnı acıkıyor. Al, kalanın parası." : 'Bütün yük gitmiş. Arabacım utancından ambara giremiyor. Al, hakkın bu.', [{ label: '(Ayrıl)' }]);
  }
  function deliver(game) {
    const s = S(game);
    if (st(game, 'side_sefer') !== 'active' || s.sefer.delivered || !s.sefer.ambush) return;
    s.sefer.delivered = 1;
    if (R.cart) R.cart.load = 'hay';
    Q(game, 'side_sefer').objectives[2].done = true;
    if (alive(depot(game))) ready(game, 'side_sefer'); else { Q(game, 'side_sefer').state = 'ready'; seferTurnIn(game); }
    refresh(game);
    say('coban', s.sefer.choice === 'pay' ? 'Üç çuval eksik, ama olsun. Kış geçer. Sevim\'e söyle, borcumuzu baharda öderiz.' : "Un da tam, tuz da. Sevim'e söyle, baharda ilk kuzu onun.", [{ label: '(Ayrıl)' }]);
  }
  function ambushStart(game) {
    const s = S(game), P = places2(game), c = R.cart;
    if (s.sefer.ambush || R.amb) return;
    const ax = P.amb.x, ay = P.amb.y - 140;
    const mk = (dx, v) => { const at = freeNear(ax + dx, ay); return tagNoReward(game.add(new LV.Bandit(at.x, at.y, { variant: v }))); };
    R.amb = [mk(0, 'shield'), mk(-70, null), mk(70, 'archer')];
    R.amb[0].name = 'Tilki'; R.amb[0].sideTilki = true;
    for (const e of R.amb) { e.home = { x: ax, y: ay }; e.stun = 0.6; }
    if (c && c.vx !== undefined) { c.vx *= 0.2; c.vy *= 0.2; }
    audio('whistle', { x: ax, y: ay });
    const o = [
      { label: '[Pay ver] Al üçte birini, yolu aç.', action: () => ambushChoose(game, 'pay') },
      { label: '[Savaş] Tek çuval yok sana.', action: () => ambushChoose(game, 'fight') },
      { label: '[Fıçı] Arabadaki yağ fıçılarını indir.', action: () => ambushChoose(game, 'barrel') },
    ];
    say('tilki', "(Yolun ortasında kızıl kürklü bir adam, iki yanında iki adam.) Ağır araba, yavaş tekerlek. Sevim'in unu mu bu? Üçte birini bırak, gerisini götür. Kimse kanamaz, çobanlar da aç kalmaz. Ben de aç kalmam.", o);
  }
  function ambushChoose(game, c) {
    const s = S(game), P = places2(game);
    if (!R.amb || s.sefer.ambush) return false;
    s.sefer.choice = c;
    if (c === 'pay') {
      for (const e of R.amb) { e.remove = true; e.dead = true; e.solid = false; }
      R.amb = null; s.sefer.ambush = 1;
      toast(game, "Tilki'nin adamları üç çuvalı sırtlayıp ağaçların arasına çekildi.");
      say('tilki', 'Akıllı adam. Sevim\'e selam söyle; bir dahakine çuvalları daha sıkı bağlasın.', [{ label: '(Geç)' }]);
      refresh(game);
      return true;
    }
    for (const e of R.amb) if (e.aggro) e.aggro(game, false);
    if (c === 'barrel' && LV.Elements && LV.Elements.Barrel) {
      const cx = R.cart ? R.cart.x : P.amb.x, cy = R.cart ? R.cart.y - 50 : P.amb.y;
      R.barrels = [-26, 26].map((dx) => { const at = freeNear(cx + dx, cy); return game.add(new LV.Elements.Barrel(at.x, at.y)); });
      toast(game, 'İki yağ fıçısı arabadan indi: telekineziyle fırlat ya da ateşle patlat. Kuru ot da tutuşur.');
    } else toast(game, 'Tilki: "Un ağır, ölü daha ağır." Yol kesiciler saldırıyor!', 'bad');
    return true;
  }
  /** 5 Hz (refresh): yol, pusu, kayıp/sıkışmış araba. */
  function tickSefer(game, dt) {
    const s = S(game), q = Q(game, 'side_sefer'), P = places2(game);
    if (!q || q.state !== 'active') return;
    const o = q.objectives, c = R.cart, p = game.player, b = body(game);
    ensureCart(game); ensureBlock(game);
    o[0].done = o[0].done || !!(p && R.cart && p.mount === R.cart);
    if (!s.sefer.road) {
      const left = blockLeft(game); o[1].progress = 4 - left;
      if (!left) { s.sefer.road = 1; toast(game, 'Köprü yolu açıldı.'); audio('quest'); }
      else if (alive(c) && c.y < P.block[0].y - 3 * T()) s.sefer.road = 1;   // araba başka köprüden geçti: kilit yok
    }
    o[1].done = !!s.sefer.road; if (o[1].done) o[1].progress = 4;
    // pusu: araba köprüyü geçip Tilki'nin yerine yaklaşınca
    if (!s.sefer.ambush && alive(c) && b && !R.amb && s.sefer.road && U.dist2(c.x, c.y, P.amb.x, P.amb.y) < SEFER.ambushR * SEFER.ambushR && U.dist2(b.x, b.y, c.x, c.y) < 300 * 300) ambushStart(game);
    if (R.amb && !s.sefer.ambush) {
      const left = R.amb.filter((e) => alive(e) && U.dist2(e.x, e.y, P.amb.x, P.amb.y) < 900 * 900);
      if (!left.length) { R.amb = null; s.sefer.ambush = 1; toast(game, 'Yol temiz. Ağıl ileride.'); audio('quest'); }
      else if (!p || p.dead || U.dist2(b.x, b.y, P.amb.x, P.amb.y) > SEFER.leaveR * SEFER.leaveR) {   // oyuncu öldü/uzaklaştı: pusu sıfırlanır (ödülsüz, yeniden kurulur)
        for (const e of R.amb) { e.remove = true; e.dead = true; }
        R.amb = null; s.sefer.choice = null;
      }
    }
    // kayıp araba: uzun süre uzakta ve binilmemişse ambara döner
    if (alive(c) && p && p.mount !== c && U.dist2(b.x, b.y, c.x, c.y) > SEFER.lostR * SEFER.lostR) {
      R.lostT = (R.lostT || 0) + dt;
      if (R.lostT > SEFER.lostT) { ensureCart(game, true); toast(game, 'Erzak arabası ambara geri getirildi.'); }
    } else R.lostT = 0;
    // hedef
    if (!o[0].done && alive(R.cart)) setTarget(q, R.cart.x, R.cart.y);
    else if (!s.sefer.road) setTarget(q, P.block[1].x, P.block[1].y);
    else if (!s.sefer.ambush) setTarget(q, P.amb.x, P.amb.y);
    else setTarget(q, P.drop.x, P.drop.y);
  }

  /* ================================================================ Dönmeyen Nöbetçi */
  const NCLUE = {
    mizrak: { label: 'İncele: Kırık mızrak', text: 'Kırık bir muhafız mızrağı. Sapı ortasından parçalanmış, ucunda kurumuş kan. Deniz mızrağını hiç bırakmazmış.' },
    kan: { label: 'İncele: Kan izi', text: 'Otların üstünde kan damlaları, kuzeye doğru seyreliyor. Yanlarında pençe izleri var. En az üç kurt.' },
    fener: { label: 'İncele: Devrilmiş fener', text: 'Devrilmiş bir nöbet feneri. Camı sağlam, yağı bitmiş. Fener kasabanın değil, Kızıl Han\'ın feneri; tabanında hanın mührü var.' },
  };
  class NClue extends LV.Entity {
    constructor(x, y, id) { super(x, y, { r: 8, type: 'sideClue', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' }); this.clue = id; this.t = Math.random() * 6; this.sortBias = -50; }
    open(game) { const s = S(game); return s && st(game, 'side_nobet') === 'active' && !s.nobet.clues[this.clue]; }
    update(dt, game) { this.t += dt; this.interactLabel = this.open(game) ? NCLUE[this.clue].label : null; }
    onInteract(game) {
      if (!this.open(game)) return;
      S(game).nobet.clues[this.clue] = 1; audio('ui'); refresh(game);
      say('clue', NCLUE[this.clue].text, [{ label: '(Devam)' }]);
    }
    draw(ctx, game) {
      const x = this.x, y = this.y;
      ctx.save();
      if (this.clue === 'mizrak') { ctx.strokeStyle = '#6b4a2e'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 14, y + 2); ctx.lineTo(x + 2, y - 3); ctx.stroke(); ctx.fillStyle = '#b8bcc2'; ctx.fillRect(x + 2, y - 5, 6, 3); }
      else if (this.clue === 'kan') { ctx.fillStyle = 'rgba(120,20,18,0.8)'; for (let i = 0; i < 5; i++) ctx.fillRect(x - 10 + i * 5, y - 2 + (i % 2) * 3, 2.5, 2); }
      else { ctx.fillStyle = '#3a2c1e'; ctx.fillRect(x - 6, y - 3, 12, 7); ctx.fillStyle = 'rgba(255,220,150,0.5)'; ctx.fillRect(x - 4, y - 1, 8, 3); }
      if (this.open(game)) { ctx.globalAlpha = 0.35 + 0.25 * Math.sin(this.t * 4); ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y - 2, 18, 0, TAU); ctx.stroke(); }
      ctx.restore();
    }
  }

  /** Deniz: yaralı muhafız. Ölmez; canı biterse yere düşer (merhem ya da sargıyla kalkar). Nav ile oyuncuyu izler, takılırsa yanına konur. */
  class Deniz extends LV.Villager {
    constructor(x, y) {
      super(x, y, { name: 'Deniz (Muhafız)' });
      this.type = 'sideGuard'; this.sideDeniz = true;          // anahtarsız: kayıt durumu game.side'da
      this.maxHp = NOBET.hp; this.hp = 40; this.speed = NOBET.follow;
      this.look.tunic = '#7a1d1d'; this.look.tunicDark = '#561313'; this.look.dress = false; this.look.longHair = false; this.look.hat = 0; this.look.basket = false;
      this.mode = 'wait'; this.downed = false; this.wrapT = 0; this.stuckT = 0; this.lastD = Infinity;
    }
    defend(game, amount, inf) {
      const p = game.player, src = inf && inf.source;
      if (this.downed || (p && (src === p || src === p.mount))) return 0;   // oyuncunun kazara vuruşu: hasar yok, suç yok
      if (this.hp - amount <= 0) {
        this.hp = 1; this.downed = true; this.vx = this.vy = 0;
        this.say('Ah... bacağım!', 1.6, '#ffb07a'); toast(game, 'Deniz yere düştü. Yanına git: merhem sür ya da yarasını sar.', 'bad');
        return 0;
      }
      return 1;
    }
    update(dt, game) {
      this.commonTimers(dt);
      this.dead = false;
      this.interactLabel = denizLabel(game, this);
      this.solid = this.mode !== 'follow' && !this.downed;   // eşlikte oyuncunun yolunu tıkamaz (içinden geçilir)
      const p = game.player, b = body(game), NV = LV.Nav;
      if (this.downed) {                                        // sargı: oyuncu yanında durdukça dolar
        if (this.wrapT > 0) {
          if (!b || U.dist2(b.x, b.y, this.x, this.y) > 80 * 80 || (p && p.mount)) { this.wrapT = 0; this.say('Bırakma...', 1, '#ffb07a'); }
          else if ((this.wrapT -= dt) <= 0) { this.wrapT = 0; revive(game, this, 0.35); }
        }
        this.vx = this.vy = 0; return;
      }
      if (this.stun > 0) { LV.Physics.integrate(game, this, dt, 0.2); return; }
      let tx = this.x, ty = this.y, arrive = 18;
      if (this.mode === 'follow' && b) { tx = b.x; ty = b.y; arrive = 56; }
      else if (this.mode === 'post') { const c = captain(game), P = places2(game); if (alive(c)) { tx = c.x + 50; ty = c.y + 20; } else { tx = P.home ? P.home.x : this.x; ty = P.home ? P.home.y : this.y; } arrive = 30; }
      const d = Math.hypot(tx - this.x, ty - this.y);
      if (this.mode === 'follow' && b && NV) {
        // güvenli kurtarma: çok uzakta ya da ilerleyemiyorsa oyuncunun arkasına konur
        if (d < this.lastD - 3 || d < arrive + 10) { this.lastD = d; this.stuckT = 0; } else this.stuckT += dt;
        if (d > NOBET.lostR || (d > 140 && this.stuckT > NOBET.stuckT)) {
          const at = rescueSpot(game, b, this, d > NOBET.lostR ? 300 : 160);
          this.x = at.x; this.y = at.y; this.vx = this.vy = 0; NV.reset(this); this.stuckT = 0; this.lastD = Infinity;
          R.recovered = (R.recovered || 0) + 1; if (!at.hidden) R.recoveredSeen = (R.recoveredSeen || 0) + 1;
        }
      }
      if (d > arrive && NV) {
        // yaralı ama geride kalınca hızlanır: yakın 1,45× (≈90), 140 px üstü 2,25× (≈140), 300 px üstü 2,6× (≈161 < oyuncu yürüyüşü 165)
        const sp = this.mode === 'follow' ? this.speed * (d > 300 ? NOBET.farK : d > 140 ? NOBET.midK : NOBET.nearK) : this.speed;
        NV.navTo(game, this, tx, ty, sp, dt, { arrive });
      } else this.idle(dt, game);
      this.animate(dt);
    }
  }
  /** Kurtarma noktası: oyuncunun Deniz'e bakan tarafında (geride kaldığı yön), 300 px..lostR−40 arası, oyuncuyla aynı yürünür bölgede,
      tercihen kamera görüşünün dışında (ışınlanma görünmesin). Hiçbiri yoksa en uzak geçerli aday; o da yoksa eski davranış (70 px arka). */
  function rescueSpot(game, b, d, minR) {
    const NV = LV.Nav, cam = game.camera, m = 40;
    const off = (x, y) => !cam || x < cam.x - m || x > cam.x + cam.w + m || y < cam.y - m || y > cam.y + cam.h + m;
    const reg = NV && NV.regionOf ? NV.regionOf(b.x, b.y) : -1;
    const base = Math.atan2(d.y - b.y, d.x - b.x);
    let best = null;
    for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      for (let r = minR || 300; r <= NOBET.lostR - 40; r += 50) {
        const x = b.x + Math.cos(base + da) * r, y = b.y + Math.sin(base + da) * r;
        if (!NV.walkable(x, y) || (reg >= 0 && NV.regionOf(x, y) !== reg)) continue;
        if (off(x, y)) return { x, y, hidden: true };
        if (!best || r > best.r) best = { x, y, r };
      }
    }
    if (best) return { x: best.x, y: best.y, hidden: false };
    const a = Math.atan2(b.vy || 0.01, b.vx || 0.01), at = freeNear(b.x - Math.cos(a) * 70, b.y - Math.sin(a) * 70);
    return { x: at.x, y: at.y, hidden: false };
  }
  function captain(game) { for (const e of game.entities) if (e.type === 'guard' && e.captain && alive(e)) return e; return null; }
  function revive(game, d, frac) { d.downed = false; d.hp = Math.max(d.hp, Math.round(d.maxHp * frac)); d.say('Kalkıyorum... sağ ol.', 1.4, '#e8dcc8'); }
  function denizLabel(game, d) {
    const s = S(game), n = s && s.nobet, q = st(game, 'side_nobet');
    if (!n) return null;
    if (d.downed) return d.wrapT > 0 ? null : invCount(game, 'merhem') > 0 ? 'Merhem sür: Deniz' : 'Yarasını sar: Deniz (3 sn yanında kal)';
    if (q === 'active' && !n.escort && !n.home) return 'Konuş: Deniz';
    if (q === 'active' && n.home && (!n.told || !alive(captain(game)))) return 'Konuş: Deniz';
    if (q === 'done' && !s.told.deniz) return 'Konuş: Deniz';
    return null;
  }
  function serverName(game) {
    for (const e of game.entities) if (e.type === 'villager' && e.jobIdx === 6 && !e.remove) return String(e.name).replace(/\s*\(.*\)$/, '');
    return 'garson kız';
  }
  function spawnWolves(game, d) {
    const W = LV.Wildlife, P = places2(game);
    if (!W || !W.Animal || R.wolves) return;
    const terr = { x: P.site.x, y: P.site.y, r: 320, sp: 'wolf', id: 97 };   // id: kurt yayılma açısı için gerekli (yoksa NaN → kurtlar yaklaşamıyordu)
    const ax = P.site.x + (P.site.x - P.from.x), ay = P.site.y + (P.site.y - P.from.y), L = Math.hypot(ax - P.site.x, ay - P.site.y) || 1;
    R.wolves = [-0.5, 0.5].map((k) => {
      const at = freeNear(P.site.x + (ax - P.site.x) / L * 360 + k * 90, P.site.y + (ay - P.site.y) / L * 360 + k * 60);
      const w = tagNoReward(game.add(new W.Animal('wolf', at.x, at.y, terr)));
      w.prey = d; w.state = 'hunt'; w.actT = 40;
      return w;
    });
  }
  function talkDeniz(game, d) {
    const s = S(game), n = s.nobet, q = st(game, 'side_nobet');
    if (d.downed) {
      if (invCount(game, 'merhem') > 0) { LV.Inventory.take('merhem', 1); revive(game, d, 0.6); audio('ui'); toast(game, '-1 Şifalı Merhem'); }
      else { d.wrapT = NOBET.wrapT; d.say('Sıkı bağla...', 1.2, '#e8dcc8'); toast(game, 'Yarasını sarıyorsun: yanından ayrılma.'); }
      return;
    }
    if (q === 'active' && !n.escort && !n.home) {
      n.found = 1; refresh(game);
      say('deniz', "(Bir kayaya yaslanmış, bacağına bez dolamış.) Yüzbaşı mı gönderdi? ...İki gecedir buradayım. Kurtlar beni bıraktı ama gitmediler, şuralarda dolaşıyorlar. Kalkabilirim. Yavaş yürürüm ama yürürüm.", [
        { label: "[Eşlik et] Yaslan bana, kasabaya dönüyoruz.", action: () => { n.escort = 1; d.mode = 'follow'; spawnWolves(game, d); refresh(game); d.say('Geliyorlar, arkamda!', 2, '#ffb07a'); } },
        { label: 'Biraz bekle.' },
      ]);
      return;
    }
    if (q === 'active' && n.home && !n.told) {
      n.told = 1; refresh(game);
      say('deniz', `(Deniz soluklanır, sesini alçaltır.) Sana yalan söylemeyeceğim. Kurtlar beni devriyede yakalamadı. Nöbeti bırakıp Kızıl Han'a gittim, ${serverName(game)} için. Dönüşte yolu kısaltayım dedim, vadiden geçtim. Gerisini gördün. Yüzbaşı'ya ne diyeceğin sana kalmış; ne dersen onu doğrularım.`, [{ label: 'Düşüneceğim.' }]);
      return;
    }
    if (q === 'active' && n.home && !alive(captain(game))) { nobetReport(game, 'deniz'); return; }
    if (q === 'done' && !s.told.deniz) {
      s.told.deniz = 1;
      const L = { dogru: 'Ahır nöbeti. Atlar en azından yalan söylemiyor. Kızamıyorum sana, haklıydın.', yalan: 'Pelerin yakıştı. Bir daha nöbetimi bırakmam, söz. Bu sözü de kimseye söyleme.', araci: 'Bir ay maaşsız. Ama ahırda değilim, kuzeydeyim. Sağ ol.' };
      const line = s.told.nobetSelf && n.choice !== 'yalan' ? 'Defter yazıldı. Yeni yüzbaşı ne derse onu çekerim.' : L[n.choice];
      say('deniz', line || 'Bacağım iyileşiyor.', [{ label: '(Ayrıl)' }]);
    }
  }
  function nobetAccept(game) {
    if (st(game, 'side_nobet') !== 'available') return;
    LV.Quests.accept(game, 'side_nobet');
    ensureDeniz(game); refresh(game);
    say('captain', 'Devriye yolu köprüden kuzeye çıkar. İz arıyorsan mızrağından başla; Deniz mızrağını hiç bırakmaz.', [{ label: 'Bulurum onu.' }]);
  }
  const VAROL_END = {
    kral: "Kral'ın kafilesi yakında yolları sayacak. Boş kalan her nöbet yeri bir kayıt demek. ",
    vadi: 'Taş yeniden yanıyor diye kurtlar sakinleşmedi. ',
    borin: 'Taç eridi ama nöbet yine nöbet. ',
  };
  function nobetReport(game, who, fb) {
    const s = S(game), j = game.justice || { rep: 0 }, cap = who === 'captain';
    const text = cap ? (VAROL_END[ending(game)] || '') + 'Buldun demek. Ayakta mı? İyi. Şimdi anlat: nöbetçim iki gece nerede kaldı?'
      : "(Deniz yüzbaşının boş masasına bakar.) Yüzbaşı yok artık. Nöbet defterini ben tutuyorum. Ne yazayım, sen söyle.";
    const o = [
      { label: '[Doğruyu söyle] Nöbeti bırakıp hana gitmiş. Dönüşte kurtlara yakalanmış.', action: () => nobetChoose(game, 'dogru', who) },
      { label: '[Yalan söyle] Devriyede kurtlar sarmış, mızrağı kırılana dek dövüşmüş.', action: () => nobetChoose(game, 'yalan', who) },
    ];
    if (j.rep >= NOBET.midRep) o.push({ label: '[Araya gir] Hana gitmiş, doğru. Ama iki gece kurtlarla tek başına dayandı. Bu kadarı ceza sayılmaz mı?', action: () => nobetChoose(game, 'araci', who) });
    say(cap ? 'captain' : 'deniz', text, o.concat(back(fb)));
  }
  function nobetChoose(game, c, who) {
    const s = S(game), n = s.nobet, j = game.justice || { rep: 0 }, p = game.player;
    if (st(game, 'side_nobet') !== 'active' || !n.home || n.choice) return false;
    if (c === 'araci' && j.rep < NOBET.midRep) return false;
    n.choice = c;
    let extra = `+${NOBET.gold} altın`, text;
    if (!s.paid.nobet_gold) { s.paid.nobet_gold = 1; if (p) p.gold = (p.gold || 0) + NOBET.gold; }
    if (c === 'dogru') { rep(game, NOBET.repTrue); text = 'Nöbet yeri iki gece boş kalmış. O iki gece kuzeyden biri inseydi... Bir ay ahır nöbeti tutacak, maaşı yarıya inecek. Doğruyu söylediğin için sağ ol. Kolay değildi.'; }
    else if (c === 'yalan') {
      if (!s.paid.pelerin) { s.paid.pelerin = 1; if (LV.Inventory) LV.Inventory.add('muhafiz_pelerini', 1); extra += ' · Muhafız Pelerini'; }
      text = "Mızrağı kırılana dek demek... Deniz'den beklemezdim. Bir hafta yatsın, sonra yine kuzeye. (Çıkarken Deniz omzuna kendi pelerinini bırakır.)";
    } else { rep(game, NOBET.repMid); text = 'Sana borcumuz var, biliyorum. Peki. Bir ay maaşsız nöbet tutacak, ahıra göndermeyeceğim. Bir daha olursa senin sözün de onu kurtarmaz.'; }
    if (who !== 'captain') s.told.nobetSelf = 1;   // final D6: yüzbaşı yokken ceza verilmedi; görev sonrası replik buna göre
    if (who !== 'captain') text = c === 'yalan' ? '(Deniz deftere "devriyede kurt saldırısı" yazar, sonra pelerinini çıkarıp sana uzatır.) Bunu sen taşı. Bana her baktığımda hatırlatır.' : c === 'dogru' ? '(Deniz deftere doğrusunu yazar.) Hak ettim. Yeni yüzbaşı gelince okur.' : '(Deniz deftere doğrusunu yazar, altına senin adını ekler.) Senin sözün de kayıtta. Sağ ol.';
    Q(game, 'side_nobet').objectives[3].done = true;
    finish(game, 'side_nobet', extra);
    if (R.deniz) R.deniz.mode = 'post';
    say(who === 'captain' ? 'captain' : 'deniz', text, [{ label: '(Ayrıl)' }]);
    return true;
  }
  function ensureDeniz(game) {
    const s = S(game), n = s.nobet, q = st(game, 'side_nobet'), P = places2(game);
    if (q !== 'active' && !(q === 'done' && !s.told.deniz)) return;
    let d = R.deniz;
    if (!d || d.remove) {
      const at = n.home || q === 'done' ? (P.home || P.gate) : P.site;
      d = R.deniz = game.add(new Deniz(at.x, at.y));
      d.mode = q === 'done' ? 'post' : n.home ? 'wait' : n.escort ? 'follow' : 'wait';
    }
  }
  function tickNobet(game, dt) {
    const s = S(game), n = s.nobet, q = Q(game, 'side_nobet'), P = places2(game);
    if (!q) return;
    if (q.state === 'active' || (q.state === 'done' && !s.told.deniz)) ensureDeniz(game);
    if (q.state !== 'active') return;
    const o = q.objectives, d = R.deniz, nc = Object.keys(n.clues).length;
    o[0].progress = nc; o[0].done = nc >= 3 || !!n.found; if (o[0].done) o[0].progress = 3;
    o[1].done = !!n.found; o[2].done = !!n.home;
    if (n.escort && !n.home && d && !d.downed && inTown(game, d.x, d.y)) {
      n.home = 1; d.mode = 'wait'; P.home = { x: d.x, y: d.y };
      if (R.wolves) for (const w of R.wolves) if (alive(w)) { w.prey = null; w.state = 'return'; }
      toast(game, "Deniz kasabaya vardı. Yüzbaşı'ya gitmeden önce onunla konuş."); audio('quest');
      o[2].done = true;
    }
    if (!n.found) { const c = ['mizrak', 'kan', 'fener'].find((k) => !n.clues[k]); const e = c && R.nclues[c]; if (e) setTarget(q, e.x, e.y); else if (d) setTarget(q, d.x, d.y); }
    else if (!n.home && d) { const g = n.escort && !d.downed; setTarget(q, g ? P.gate.x : d.x, g ? P.gate.y : d.y); }   // final D6: düşen Deniz'i göster
    else { const c = captain(game); if (!n.told || !c) { if (d) setTarget(q, d.x, d.y); } else setTarget(q, c.x, c.y); }
  }
  /** Yüzbaşı kancası (wanted.js): yan görev konusu varsa diyaloğu devralır; "(Başka bir konu)" hikâye konusuna döner. */
  function guardTopic(game, g) {
    const s = S(game), q = st(game, 'side_nobet'), cap = captain(game);
    if (!s) return null;
    const giver = g.captain || (!cap && !g.reinforcement);
    if (q === 'available' && giver) return g.captain ? 'Konuş: Yüzbaşı Varol (Deniz)' : 'Konuş: Muhafız (Deniz)';
    if (q === 'active' && g.captain && s.nobet.home && s.nobet.told && !s.nobet.choice) return 'Konuş: Yüzbaşı Varol (rapor)';
    return null;
  }
  function guardTalk(game, g, fb) {
    const s = S(game), q = st(game, 'side_nobet');
    if (!guardTopic(game, g)) return false;
    if (q === 'available') {
      const t = g.captain ? "Deniz iki gecedir dönmedi. Kuzey devriyesindeydi, Fısıldayan Vadi'de, kurtların olduğu tarafta. Adamlarımı kasabadan ayıramam; bir kişi eksikken zaten zor tutuyoruz. Sen git, bak. Ölüyse künyesini getir. Annesine ben söylerim."
        : "Yüzbaşı'yı kaybettik, şimdi de Deniz yok. İki gecedir kuzey devriyesinden dönmedi. Kurtların tarafına gitmişti. Bakacak kimse kalmadı.";
      say(g.captain ? 'captain' : 'guard', t, [{ label: '[Kabul et] Bulurum onu.', action: () => nobetAccept(game) }, { label: 'Şimdi olmaz.' }].concat(back(fb)));
      return true;
    }
    nobetReport(game, 'captain', fb);
    return true;
  }

  /* ---------------------------------------------------------------- durum (Quests.refresh çağırır) */
  function refresh(game) {
    const s = S(game);
    if (!s || !game.quests) return;
    const q1 = Q(game, 'side_saman'), q2 = Q(game, 'side_kadeh');
    // Kül Kokan Saman
    if (q1) {
      if (q1.state === 'locked') q1.state = 'available';
      const n = Object.keys(s.saman.clues).length, P = places(game);
      if (q1.state === 'active') {
        const o = q1.objectives;
        o[0].progress = n; o[0].done = n >= 3;
        const il = R.ilgin;
        if (o[0].done && !s.saman.seen && alive(il) && il.ritual) {
          const p = game.player, b = p && (p.mount || p);
          if (b && U.dist2(b.x, b.y, il.x, il.y) < RIT.near * RIT.near) { s.saman.seen = 1; toast(game, 'Ahırın önünde titrek bir mum ışığı... biri diz çökmüş.'); audio('quest'); }
        }
        o[1].done = !!s.saman.seen;
        if (!alive(il) && !s.saman.choice && (o[0].done || s.saman.seen)) {   // Ilgın öldü: görev kilitlenmez
          s.saman.choice = 'yok'; o[2].done = true;
          if (alive(seyis(game))) ready(game, 'side_saman'); else { q1.state = 'ready'; samanTurnInSilent(game); }
        }
        if (q1.state === 'active') {
          if (!o[0].done) { const c = ['saman', 'yun', 'halka'].find((k) => !s.saman.clues[k]); const e = R.clues[c]; if (e) setTarget(q1, e.x, e.y); }
          else if (!s.saman.seen) setTarget(q1, P.ring.x, P.ring.y);
          else if (alive(il)) setTarget(q1, il.x, il.y);
        }
      }
      if (q1.state === 'ready') {
        const v = seyis(game);
        if (alive(v)) setTarget(q1, v.x, v.y);
        else samanTurnInSilent(game);                   // Seyis öldü: ödül hemen
      }
    }
    // Kadehteki Arma
    if (q2) {
      if (q2.state === 'locked' && kadehEligible(game)) q2.state = 'available';
      if (q2.state === 'active') {
        q2.objectives[0].done = true; q2.objectives[1].done = !!s.kadeh.borin;
        const k = LV.Inventory && LV.Inventory.keeper ? LV.Inventory.keeper() : null;
        const b = game.entities.find((e) => e.type === 'npc' && e.npcId === 'blacksmith' && !e.remove);
        const t = s.kadeh.borin ? k : b;
        if (t) setTarget(q2, t.x, t.y);
      }
    }
    if (game.world && game.world.buildings && R.nclues) {
      tickSefer(game, 0.2);
      tickNobet(game, 0.2);
      const q3 = Q(game, 'side_sefer'), q4 = Q(game, 'side_nobet');
      if (q3 && q3.state === 'ready') { const v = depot(game); if (alive(v)) setTarget(q3, v.x, v.y); else seferTurnIn(game); }
      if (q4 && q4.state === 'active' && s.nobet.home && s.nobet.told && alive(captain(game))) { const c = captain(game); setTarget(q4, c.x, c.y); }
    }
  }
  /** Yükleme/sıfırlama: kaydedilmeyen çalışma varlıkları kaldırılır; araba ambara, Deniz bulunduğu yere döner, pusu yeniden kurulur. */
  function clearRuntime(game) {
    const p = game.player;
    const kill = (e) => { if (!e) return; if (p && p.mount === e && p.dismount) p.dismount(game, true); e.remove = true; e.dead = true; e.solid = false; };
    kill(R.cart); kill(R.deniz);
    for (const k of ['amb', 'wolves', 'block', 'barrels']) { (R[k] || []).forEach(kill); R[k] = null; }
    R.cart = null; R.deniz = null; R.lostT = 0;
  }

  /* ---------------------------------------------------------------- kayıt */
  function save(game) { return JSON.parse(JSON.stringify(S(game))); }
  function load(game, d) {
    const s = fresh();
    if (d) {
      const a = d.saman || {};
      for (const k of ['saman', 'yun', 'halka']) if (a.clues && a.clues[k]) s.saman.clues[k] = 1;
      s.saman.seen = a.seen ? 1 : 0;
      s.saman.choice = ['teslim', 'sir', 'ikna', 'yok'].indexOf(a.choice) >= 0 ? a.choice : null;
      s.saman.horse = typeof a.horse === 'string' ? a.horse : null;
      const k = d.kadeh || {};
      s.kadeh.cup = k.cup ? 1 : 0; s.kadeh.borin = k.borin ? 1 : 0;
      s.kadeh.choice = ['hediye', 'sat', 'sakla', 'soyle'].indexOf(k.choice) >= 0 ? k.choice : null;
      const f = d.sefer || {};
      s.sefer.road = f.road ? 1 : 0; s.sefer.ambush = f.ambush ? 1 : 0; s.sefer.delivered = f.delivered ? 1 : 0;
      s.sefer.choice = s.sefer.ambush && ['pay', 'fight', 'barrel'].indexOf(f.choice) >= 0 ? f.choice : null;   // çözülmemiş pusu yeniden kurulur
      const n = d.nobet || {};
      for (const k of ['mizrak', 'kan', 'fener']) if (n.clues && n.clues[k]) s.nobet.clues[k] = 1;
      s.nobet.found = n.found ? 1 : 0; s.nobet.home = n.home ? 1 : 0; s.nobet.told = n.told ? 1 : 0;
      s.nobet.escort = s.nobet.home ? 1 : 0;                                                               // eşlik kaydedilmez: Deniz bulunduğu yerde bekler
      s.nobet.choice = ['dogru', 'yalan', 'araci'].indexOf(n.choice) >= 0 ? n.choice : null;
      s.inn = d.inn ? 1 : 0;
      if (d.paid) for (const id in d.paid) if (d.paid[id]) s.paid[id] = 1;
      if (d.told) s.told = Object.assign({}, d.told);
    }
    game.side = s;
    clearRuntime(game);
    // hediye at: Save entities (order 30) owned'ı yazdı; yine de hediyeyi uygula (eski/elle düzenlenmiş kayıt)
    if (s.saman.horse) for (const e of game.entities) if (e.type === 'horse' && e.saveKey === s.saman.horse) { e.owned = false; e.stolen = false; e.sideGift = true; }
    refresh(game);
  }

  /* ---------------------------------------------------------------- API */
  const Side = {
    XP, INN, KADEH_PRICE, RIT, Clue, Ilgin,

    init(game) {
      game.side = fresh();
      R.clues = {}; R.ilgin = null; R.places = null; R.places2 = null; R.nclues = null;
      R.cart = R.deniz = R.amb = R.wolves = R.block = R.barrels = null;
      const list = game.quests.list;
      for (const q of defs()) if (!list.some((x) => x.id === q.id)) list.push(q);
      if (LV.Save && LV.Save.register) LV.Save.register('side', { save, load }, 42);
    },

    populate(game) {
      if (!game.world || !game.world.buildings) return;
      const P = places(game);
      for (const id of ['saman', 'yun', 'halka']) R.clues[id] = game.add(new Clue(P[id === 'halka' ? 'ring' : id].x, P[id === 'halka' ? 'ring' : id].y, id));
      R.ilgin = game.add(new Ilgin(P.chapel.x, P.chapel.y));
      const P2s = places2(game), dep = bld(game, 'depot');
      R.nclues = {};
      for (const id of ['mizrak', 'kan', 'fener']) R.nclues[id] = game.add(new NClue(P2s.nclue[id].x, P2s.nclue[id].y, id));
      R.drop = game.add(new Drop(P2s.drop.x, P2s.drop.y));
      if (dep) { const at = freeNear(dep.door.x + 26, dep.door.y - 18); game.add(new Note(at.x, at.y)); }
    },

    refresh,

    /** Köylü kancası (entities.js): etiket + konuşma. */
    villagerLabel,
    talkVillager(game, v) {
      if (!S(game) || !LV.UI || !LV.UI.showDialog) return;
      if (v.sideIlgin) { talkIlgin(game, v); return; }
      if (v.jobIdx === 3) { talkSeyis(game, v); return; }
      if (v.jobIdx === 4 && villagerLabel(game, v)) talkSevim(game, v);
      if (v.sideDeniz) talkDeniz(game, v);
    },
    /** Muhafız kancası (wanted.js): etiket + konuşma; fb = hikâye konusu varsa ona dönüş. */
    guardLabel: guardTopic, guardTalk,
    guardUrgent: (game, g) => { const s = S(game); return !!s && st(game, 'side_nobet') === 'active' && !!g.captain; },

    /** Görev NPC'leri (Quests.talk, Story'den sonra). */
    talk(game, npcId, fb) {
      const s = S(game);
      if (!s || !LV.UI || !LV.UI.showDialog) return false;
      if (npcId === 'blacksmith' && st(game, 'side_kadeh') === 'active' && !s.kadeh.borin) { borinKadeh(game); return true; }
      return false;
    },
    innTalk,
    /** Han fiyatı: Kadehteki Arma indirimi (kalıcı, kayıtta). */
    innCost(game, kind, base) { const s = S(game); return s && s.inn ? INN[kind] : base; },

    chooseSaman: ilginChoose, chooseKadeh: kadehChoose, turnInSaman: samanTurnIn,
    chooseAmbush: ambushChoose, deliver, chooseNobet: nobetChoose, newCart: (game) => ensureCart(game, true),
    SEFER, NOBET, SupplyCart, Deniz,
    seyis, depot, captain, places, places2, refs: () => R,
    state: (game) => S(game || LV.game),
    reset(game) {
      game.side = fresh();
      clearRuntime(game);
      for (const d of defs()) { const q = Q(game, d.id); if (q) Object.assign(q, { state: d.state, target: null, objectives: d.objectives }); }
    },
  };

  LV.Side = Side;
})();

/* Keşif (LV.Explore, P3.11): lore notları, Not Defteri, adlı yerler. Kayıt bölümü 'explore' (order 43).
   Quests.init/populate bu modülü çağırır. Ödüller `paid` ile bir kez. Notlar görev işareti almaz; konumları defterde açıklanmaz. */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const U = LV.U;
  const XP = { note: 15, place: 20 };
  const BOOK = 'not_defteri';
  const NEAR = 140;                                     // yer keşfi yarıçapı (px)

  /* ---------------------------------------------------------------- notlar (kısa, her biri ayrı ses) */
  const NOTES = [
    { id: 'kamp', title: 'Yırtık hesap sayfası', who: "Kara Doruk'un kâhyası",
      text: "Salı: iki tuz arabası, biri ödedi. Çarşamba: keşiş, parası yok, duasını aldık, işe yaramadı. Perşembe: Tilki yine kendi payını önden aldı. Doruk'a söylemeyeceğim, söylersem payımı da o alır. Yağ fıçıları bitti. Kışa kadar kuru otla ısınacağız; Doruk ateş yakmayı yasakladı, otluk tutuşur diye. Haklı. Ama donuyoruz." },
    { id: 'harabe', title: 'Taşa kazınmış satırlar', who: 'Adı silinmiş bir taş bekçisi',
      text: "Rüzgâr beş taşın arasından geçince ses çıkar. Halk buna fısıltı der, vadiye adını o vermiş. Biz taşları dinlemeyiz, sayarız: beşi de sesliyse yıl iyi geçer, biri susarsa bekçi taşı temizler. Bu yıl ikisi sustu. Temizledim, yine sustular." },
    { id: 'kopru', title: 'Köprü ayağına çivili levha', who: 'Köprü ustası Halit',
      text: "Bu köprüyü eski sığ geçidin yerine diktik. Geçitte bir bahar bir un arabası, atıyla birlikte gitti; arabacı kurtuldu, at kurtulmadı. Kral'ın parası taşa yetti, korkuluğa yetmedi. Korkulukları köylüler kendi tahtasıyla çaktı. Kim geçerse bir tahtanın parasını borç bilsin." },
    { id: 'kurt', title: 'Avcının cebinden düşmüş not', who: 'Avcı Emre',
      text: "Kurtlar nehri geçmez. Üç kış izledim, bir kere bile geçmediler. Gece daha cesur olurlar, kuru otta daha temkinli; ateşten korkuyorlar, akılları var. Kızım bir yavru istiyor. Bu not kızıma: yavru yok. Geçen kış bir tanesi kapımıza kadar geldi, kar üstünde oturup bekledi. Bir şey istemedi. Sabah gitmişti." },
    { id: 'han', title: 'Kilerde unutulmuş mektup', who: 'Bir yün tüccarı, karısına',
      text: "Kızıl Han'dayım, karnım tok, kesem hafif. Kral'ın vergicisi bu ay iki kere geldi, ikisinde de başka bir şey yazdırdı. Hancı ikisine de aynı şarabı verdi, ikisi de beğendi. Kasabada herkes kuzeyden korkuyor ama kimse kuzeye gitmiyor ki korksun. Bahara dönerim. Keçiyi satma." },
    { id: 'sapel', title: 'Vaaz taslağı, üstü çizik', who: 'Şapel rahibi',
      text: "Kardeşlerim, kül duası eski yasanın duasıdır ve... (çizilmiş) Kardeşlerim, ölülerimizi anarken... (çizilmiş) Ben bu duayı çocukken annemden öğrendim. Kürsüden yasaklamamı istiyorlar. Yasaklarsam evlerde okunacak, yasaklamazsam burada. Hangisi daha iyi bilmiyorum. Pazara kadar karar vermem lazım." },
    { id: 'agil', title: 'Ağıl tahtasına kazınmış çentikler', who: 'Çoban çocuğu',
      text: "On dört kuzu. On üç. On dört (biri saklanmış). Gece taşın oradan ışık gördüm, babam bakma dedi, baktım. Işık kımıldamadı. Kurt da değil, adam da değil. Babam yıldızın düştüğü yer diyor. On dört kuzu." },
    { id: 'tas', title: 'Mühür mumuyla kapatılmış mektup', who: "Tolun'un bir yeminlisi, eşine",
      text: "Yarın sabah dönmezsem beni arama. Bey'in emanetini taşın altına koyuyorum, yarısını. Öbür yarısını Bey'in yanındakiler götürdü, nereye bilmiyorum. Salonda ne olduğunu sana anlatamam, çünkü ben de görmedim. Dumanı gördüm, o kadar. Çocuklara babanız korkak değildi de. Belki biraz korktu. Ama gitmedi." },
  ];

  /* ---------------------------------------------------------------- adlı yerler */
  const PLACES = [
    { id: 'kurtini', name: 'Kurt İni', look: 'den' },
    { id: 'kule', name: 'Yıkık Gözetleme Kulesi', look: 'tower' },
    { id: 'iskele', name: 'Eski Sal İskelesi', look: 'pier' },
    { id: 'gecit', name: "Tilki'nin Geçidi", look: 'sign' },
    { id: 'halka', name: 'Kül Halkası Taşı', look: 'ring' },
    { id: 'yamac', name: 'Dikilitaş Yamacı', look: 'cairn' },
  ];

  /* ---------------------------------------------------------------- yardımcılar */
  const R = { notes: {}, places: {}, spots: null };
  function S(game) { return game && game.explore; }
  function fresh() { return { notes: {}, places: {}, paid: {}, open: {} }; }
  function emit(game, n, d) { if (game && game.events) game.events.emit(n, d); }
  function toast(game, text, kind) { emit(game, 'toast', { text, kind: kind || 'info' }); }
  function audio(n, o) { if (LV.Audio && LV.Audio.play) LV.Audio.play(n, o); }
  function T() { return LV.CFG.TILE; }
  function P2(tx, ty) { return { x: (tx + 0.5) * T(), y: (ty + 0.5) * T() }; }
  function freeNear(x, y) {
    const N = LV.Nav;
    if (!N || !N.walkable || N.walkable(x, y)) return { x, y };
    for (let r = 16; r <= 200; r += 12) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (N.walkable(px, py)) return { x: px, y: py };
    }
    return { x, y };
  }
  function bld(game, kind) { return game.world.buildings.find((b) => b.kind === kind) || null; }
  function pay(game, key, xp, reason) {
    const s = S(game);
    if (s.paid[key]) return false;
    s.paid[key] = 1;
    emit(game, 'xp', { amount: scaled(game, xp), reason });
    return true;
  }

  /** Konumlar dünyadan türetilir (deterministik). */
  function spots(game) {
    if (R.spots) return R.spots;
    const w = game.world, TS = T(), sp = w.spawns || {};
    const camp = w._campC || P2(100, 40), ruin = w._ruinC || P2(36, 32);
    // Deniz'in ini ve avcı notunun ini SABİT (sidequests places2 ile aynı; final denetim: populate Wildlife.init'ten önce koştuğu için hep bu değerlerdi)
    const denA = { x: 60 * TS, y: 40 * TS, r: 400 };
    const denB = { x: denA.x + 30 * TS, y: denA.y - 8 * TS, r: 400 };
    const br = (w.bridges && w.bridges[1]) || { x0: 112, x1: 115, y0: 96, y1: 106 };
    const inn = bld(game, 'inn'), ch = bld(game, 'chapel');
    const star = sp.starStone || P2(36, 32);
    const side = LV.Side && LV.Side.places2 ? LV.Side.places2(game) : null;
    const drop = side ? side.drop : P2(br.x0 + 9.5, br.y0 - 24), amb = side ? side.amb : P2(br.x0 + 3.5, br.y0 - 12);
    const ob = game.quests && game.quests.obelisks && game.quests.obelisks[0];
    const rx = 20, ry = w.riverYc ? w.riverYc[rx] + w.riverHw[rx] + 2 : 101;
    const f = (p, dx, dy) => freeNear(p.x + (dx || 0), p.y + (dy || 0));
    R.spots = {
      notes: {
        kamp: f(camp, 70, 90), harabe: f(ruin, -110, 50), kopru: f(P2(br.x1 + 2, br.y1 + 2)),
        kurt: f({ x: denB.x, y: denB.y + denB.r * 0.35 }), han: inn ? f({ x: inn.x + 40, y: inn.y + 40 }) : f(P2(62, 136)),
        sapel: ch ? f(ch.door, -60, 30) : f(P2(110, 140)), agil: f(drop, 50, -30), tas: f(star, 80, 70),
      },
      places: {
        kurtini: f(denA), kule: f(P2(92, 57)), iskele: f(P2(rx, ry)), gecit: f(amb, -90, 0),
        halka: f(P2(28, 82)), yamac: ob ? f(ob, 0, 90) : f(P2(30, 44)),
      },
    };
    return R.spots;
  }

  /* ---------------------------------------------------------------- varlıklar */
  class Note extends LV.Entity {
    constructor(x, y, id) {
      super(x, y, { r: 8, type: 'loreNote', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' });
      this.note = id; this.sortBias = -40; this.t = Math.random() * 6;
    }
    update(dt, game) {
      this.t += dt;
      const s = S(game);
      this.interactLabel = s && s.notes[this.note] ? 'Yeniden oku: ' + byId(this.note).title : 'Oku: ' + byId(this.note).title;
    }
    onInteract(game) { readNote(game, this.note); }
    draw(ctx, game) {
      const s = S(game), read = s && s.notes[this.note], x = this.x, y = this.y;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x - 6, y - 1, 13, 4);
      ctx.translate(x, y - 3); ctx.rotate(-0.25);
      ctx.fillStyle = read ? '#bfb398' : '#e9dfc4'; ctx.fillRect(-6, -4, 12, 8);
      ctx.fillStyle = '#7a6a50'; ctx.fillRect(-4, -2, 8, 1); ctx.fillRect(-4, 1, 6, 1);
      ctx.restore();
      if (!read) {   // hafif rüzgâr kıpırtısı: dikkatli göz fark eder, görev işareti yok
        ctx.globalAlpha = 0.25 + 0.15 * Math.sin(this.t * 2.2);
        ctx.fillStyle = '#fff3d0'; ctx.fillRect(x + 4, y - 7, 2, 2);
        ctx.globalAlpha = 1;
      }
    }
  }
  class Place extends LV.Entity {
    constructor(x, y, def) {
      super(x, y, { r: 14, type: 'landmark', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' });
      this.place = def.id; this.look = def.look; this.sortBias = -30; this.checkT = Math.random() * 0.25;
    }
    update(dt, game) {
      if ((this.checkT -= dt) > 0) return;
      this.checkT = 0.25;
      if (this.place === 'kurtini') { syncBook(game); checkHidden(game); }   // envanter sonradan kurulsa/yüklense de defter yerinde
      const s = S(game), p = game.player;
      if (!s || s.places[this.place] || !p || p.dead) return;
      const b = p.mount || p;
      if (U.dist2(b.x, b.y, this.x, this.y) < NEAR * NEAR) discover(game, this.place);
    }
    draw(ctx) {
      const x = this.x, y = this.y;
      ctx.save();
      if (this.look === 'tower') {
        ctx.fillStyle = '#6f6a63'; ctx.fillRect(x - 16, y - 30, 12, 34); ctx.fillRect(x - 4, y - 14, 10, 18); ctx.fillRect(x + 8, y - 6, 8, 10);
        ctx.fillStyle = '#4f4a44'; ctx.fillRect(x - 14, y - 22, 4, 5);
      } else if (this.look === 'pier') {
        ctx.fillStyle = '#6b4a2e'; for (let i = 0; i < 4; i++) ctx.fillRect(x - 18 + i * 10, y - 4, 8, 14);
        ctx.fillStyle = '#4a3220'; ctx.fillRect(x - 20, y + 10, 3, 8); ctx.fillRect(x + 18, y + 10, 3, 8);
      } else if (this.look === 'sign') {
        ctx.fillStyle = '#5a3d22'; ctx.fillRect(x - 1.5, y - 22, 3, 26);
        ctx.fillStyle = '#8a6238'; ctx.fillRect(x - 12, y - 22, 22, 7);
        ctx.fillStyle = '#c45a2a'; ctx.beginPath(); ctx.moveTo(x + 10, y - 22); ctx.lineTo(x + 14, y - 18.5); ctx.lineTo(x + 10, y - 15); ctx.fill();
      } else if (this.look === 'ring') {
        ctx.strokeStyle = 'rgba(70,64,58,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y + 4, 26, 13, 0, 0, TAU); ctx.stroke();
        ctx.fillStyle = '#8a857d'; ctx.fillRect(x - 6, y - 16, 12, 20); ctx.fillStyle = '#5e5a54'; ctx.fillRect(x - 3, y - 12, 6, 2);
      } else if (this.look === 'cairn') {
        ctx.fillStyle = '#7d776e'; ctx.beginPath(); ctx.ellipse(x, y, 12, 6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#958e84'; ctx.beginPath(); ctx.ellipse(x, y - 7, 8, 5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#aaa398'; ctx.beginPath(); ctx.ellipse(x, y - 12, 4.5, 3.5, 0, 0, TAU); ctx.fill();
      } else {   // den: kemik ve kazınmış toprak
        ctx.fillStyle = 'rgba(60,44,30,0.55)'; ctx.beginPath(); ctx.ellipse(x, y, 22, 10, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e4dccb'; ctx.fillRect(x - 8, y - 2, 10, 2); ctx.fillRect(x + 4, y + 3, 7, 2);
      }
      ctx.restore();
    }
  }

  /* ---------------------------------------------------------------- gizli alanlar (2. parti) */
  // Her biri taş halkayla çevrili bir kovuk; tek açıklığı bir engel kapatır. Görev işareti yok:
  // ipucu engelin kendisi (kuru diken, sürtünme izi, kapalı ay çiçekleri) ve yakındaki iz (kül, sürüklenme, solgun çiçek).
  const HID = {
    ates: { name: 'Kömürcü Kovuğu', gold: 70, items: { iksir: 2 }, xp: 25 },
    tas: { name: 'Bekçinin Mahzeni', gold: 60, items: { mana_ozu: 3 }, xp: 25 },
    gece: { name: 'Ay Sarmaşığı Kovuğu', gold: 40, items: {}, xp: 25 },
  };
  const RING = 62, SEAL = 'kronikci_muhru', SEAL_XP = 1.25;
  const night = (game) => !!(game.time && LV.Lighting && LV.Lighting.isNight && LV.Lighting.isNight(game));

  /** Halkanın bütün taşları ve merkezi yürünebilir olan en yakın yer. */
  function site(x, y, ang) {
    const N = LV.Nav, ca = Math.cos(ang), sa = Math.sin(ang);
    const ok = (cx, cy) => N.walkable(cx, cy) && [...Array(12)].every((_, k) => N.walkable(cx + Math.cos(k * TAU / 12) * (RING + 30), cy + Math.sin(k * TAU / 12) * (RING + 30))) &&
      [...Array(14)].every((_, k) => { const d = RING + 20 + k * 12; return [-20, 0, 20].every((o) => N.walkable(cx + ca * d - sa * o, cy + sa * d + ca * o)); });   // giriş önü açık
    if (!N || !N.walkable) return { x, y };
    for (let r = 0; r <= 600; r += 24) for (let k = 0; k < (r ? 16 : 1); k++) {
      const px = x + Math.cos(k * TAU / 16) * r, py = y + Math.sin(k * TAU / 16) * r;
      if (ok(px, py)) return { x: px, y: py };
    }
    return { x, y };
  }
  class Stone extends LV.Entity {
    constructor(x, y) { super(x, y, { r: 18, type: 'hideStone', kind: 'prop', team: 'neutral', static: true, mass: 99 }); this.v = (x * 3 + y * 7) & 3; }
    update() {}
    draw(ctx) {
      const x = this.x, y = this.y;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 8, 19, 7, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = ['#7a746b', '#6d675f', '#857e74', '#736d64'][this.v]; ctx.beginPath(); ctx.ellipse(x, y - 4, 18, 14, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.ellipse(x - 5, y - 10, 8, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(80,110,60,0.45)'; ctx.fillRect(x - 10, y + 2, 9, 3);
    }
  }
  /** Zemin izi: ateş → kül ve yanık kütük, taş → sürüklenme izi, gece → solgun çiçekler (gece açar). */
  class Trace extends LV.Entity {
    constructor(x, y, kind, ang) { super(x, y, { r: 4, type: 'hideTrace', kind: 'prop', solid: false, static: true, collideMode: 'none' }); this.k = kind; this.a = ang; this.sortBias = -60; }
    update() {}
    draw(ctx, game) {
      const x = this.x, y = this.y;
      ctx.save();
      if (this.k === 'ates') {
        ctx.fillStyle = 'rgba(40,36,34,0.35)'; ctx.beginPath(); ctx.ellipse(x, y, 30, 12, 0.3, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2e241c'; ctx.fillRect(x - 5, y - 12, 10, 14); ctx.fillStyle = '#c45a2a'; ctx.fillRect(x - 2, y - 12, 3, 2);
      } else if (this.k === 'tas') {
        ctx.translate(x, y); ctx.rotate(this.a); ctx.fillStyle = 'rgba(70,52,36,0.35)';
        ctx.fillRect(-46, -9, 70, 3); ctx.fillRect(-40, 6, 64, 3);
      } else {
        const op = night(game) ? 1 : 0.35;
        for (let i = 0; i < 5; i++) {
          const fx = x + Math.cos(i * 1.7) * 18, fy = y + Math.sin(i * 2.3) * 9;
          ctx.fillStyle = `rgba(210,225,255,${0.5 * op})`; ctx.beginPath(); ctx.arc(fx, fy, night(game) ? 2.6 : 1.4, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    }
  }
  class Thorn extends LV.Elements.Bush {
    constructor(x, y) { super(x, y); this.type = 'thornBush'; this.solid = true; this.r = 15; this.name = 'Kuru Diken'; this.interactLabel = 'İncele: Kuru diken'; }
    onInteract(game) { toast(game, 'Dikenler kupkuru, dalları birbirine geçmiş. Elle sökülmez ama bir kıvılcım yeter.'); }
  }
  class Gate extends LV.Entity {
    constructor(x, y, ang) { super(x, y, { r: 30, type: 'moonVine', kind: 'prop', team: 'neutral', static: true, mass: 99 }); this.a = ang; this.t = 0; this.interactLabel = 'İncele: Solgun sarmaşık'; }
    update(dt, game) {
      this.t += dt;
      const s = S(game), p = game.player;
      if (!s) return;
      if (!s.open.gece && p && !p.dead) {
        const d2 = U.dist2(p.x, p.y, this.x, this.y);
        if (night(game) && d2 < 600 * 600) { s.open.gece = 1; toast(game, 'Sarmaşık ay ışığında çözülüp taşların arasından çekiliyor.'); audio('quest'); }
        else if (U.dist2(p.x, p.y, this.cx, this.cy) < (RING - 14) * (RING - 14)) s.open.gece = 1;   // oyuncu bir yolla içerideyse asla kilitleme
      }
      this.solid = !s.open.gece;
      this.interactLabel = this.solid ? 'İncele: Solgun sarmaşık' : null;
    }
    onInteract(game) { toast(game, 'Sarmaşık taşa yapışmış, çiçekleri sımsıkı kapalı. Gündüz bu kovuğa girilmez; ay ışığını bekliyor gibi.'); }
    draw(ctx, game) {
      const s = S(game), open = s && s.open.gece, x = this.x, y = this.y;
      ctx.save(); ctx.translate(x, y); ctx.rotate(this.a + Math.PI / 2);
      ctx.strokeStyle = open ? 'rgba(90,120,80,0.35)' : '#4f6b43'; ctx.lineWidth = 3;
      const n = open ? 2 : 6;
      for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.moveTo(-30 + i * 12, -8); ctx.quadraticCurveTo(-24 + i * 12, -26 - (i % 2) * 6, -18 + i * 12, -6); ctx.stroke(); }
      if (!open) { ctx.fillStyle = night(game) ? '#e8f0ff' : '#b9b7a6'; for (let i = 0; i < 5; i++) ctx.fillRect(-26 + i * 13, -22 - (i % 2) * 5, 3, 3); }
      ctx.restore();
    }
  }
  class Cache extends LV.Entity {
    constructor(x, y, id) { super(x, y, { r: 12, type: 'hideCache', kind: 'prop', team: 'neutral', static: true }); this.cache = id; }
    update(dt, game) { const s = S(game); this.interactLabel = s && !s.paid['cache:' + this.cache] ? 'Aç: Eski sandık' : null; }
    onInteract(game) { openCache(game, this.cache); }
    draw(ctx, game) {
      const s = S(game), done = s && s.paid['cache:' + this.cache], x = this.x, y = this.y;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - 13, y + 4, 26, 5);
      ctx.fillStyle = '#5a3d22'; ctx.fillRect(x - 12, y - 10, 24, 15);
      ctx.fillStyle = done ? '#3a2716' : '#6e4a2a'; ctx.fillRect(x - 12, y - (done ? 16 : 13), 24, done ? 4 : 6);
      ctx.fillStyle = '#b08a3a'; ctx.fillRect(x - 2, y - 8, 4, 5);
    }
  }
  function openCache(game, id) {
    const s = S(game), d = HID[id], p = game.player;
    if (!s || !d || s.paid['cache:' + id]) return false;
    s.paid['cache:' + id] = 1;
    const gold = Math.round(d.gold * ((p && p.mods && p.mods.goldFind) || 1));   // final D6: Tüccar Mührü bonusu (Inventory.openChest ile aynı)
    if (p) p.gold = (p.gold || 0) + gold;
    const got = [];
    for (const k in d.items) { if (LV.Inventory) LV.Inventory.add(k, d.items[k]); got.push((d.items[k] > 1 ? d.items[k] + ' ' : '') + (LV.Inventory && LV.Inventory.ITEMS && LV.Inventory.ITEMS[k] ? LV.Inventory.ITEMS[k].name : k)); }
    const xp = scaled(game, d.xp);
    emit(game, 'xp', { amount: xp, reason: 'hidden:' + id });
    toast(game, `${d.name}: +${gold} altın` + (got.length ? ', ' + got.join(', ') : ''), 'good');
    audio('coin');
    return true;
  }
  /** Sekiz notun hepsi okununca Kronikçi Mührü, bir kez. Heybede/kuşanılı zaten varsa (eski 2. parti kaydı) ikinci kopya verilmez. */
  function checkSeal(game, quiet) {
    const s = S(game), I = game.inventory;
    if (!s || s.paid.seal || readCount(s) < NOTES.length || !I || !I.items) return false;
    s.paid.seal = 1;
    const has = (I.items[SEAL] || 0) > 0 || (I.equip && I.equip.charm === SEAL);
    if (!has) { if (LV.Inventory) LV.Inventory.add(SEAL, 1); else I.items[SEAL] = 1; }
    if (!quiet) toast(game, "Sekiz notun hepsi defterde. Kronikçi Mührü artık senin.", 'good');
    return true;
  }
  /** Kronikçi Mührü takılıysa YENİ keşif ödülleri ×1.25; ödenmiş ödüller `paid` yüzünden geri gelmez. */
  function scaled(game, xp) {
    const E = game.inventory && game.inventory.equip;
    return E && E.charm === SEAL ? Math.round(xp * SEAL_XP) : xp;
  }
  function buildHidden(game) {
    const P = spots(game), out = {};
    const defs = {
      ates: { c: site(P.places.halka.x + 260, P.places.halka.y + 40, 0), ang: 0 },
      tas: { c: site(P.places.kule.x - 40, P.places.kule.y + 230, Math.PI / 2), ang: Math.PI / 2 },
      gece: { c: site(P.notes.agil.x + 230, P.notes.agil.y - 60, Math.PI), ang: Math.PI },
    };
    for (const id in defs) {
      const { c, ang } = defs[id], o = { c, ang, stones: [] };
      for (let k = 0; k < 12; k++) {
        const a = k * TAU / 12;
        if (Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))) < 0.6) continue;
        o.stones.push(game.add(new Stone(c.x + Math.cos(a) * RING, c.y + Math.sin(a) * RING)));
      }
      const gx = c.x + Math.cos(ang) * RING, gy = c.y + Math.sin(ang) * RING, tx = -Math.sin(ang), ty = Math.cos(ang);
      const out1 = { x: c.x + Math.cos(ang) * (RING + 70), y: c.y + Math.sin(ang) * (RING + 70) };
      o.trace = game.add(new Trace(out1.x + tx * 30, out1.y + ty * 30, id, ang));
      o.gate = { x: gx, y: gy };
      if (id === 'ates') o.thorns = [-25, 0, 25].map((d) => game.add(new Thorn(gx + tx * d, gy + ty * d)));
      else if (id === 'tas') { o.rock = game.add(new LV.Elements.Rock(gx, gy, 26)); o.rock.mass = 60; o.rockAt = { x: gx, y: gy }; }
      else { o.vine = game.add(new Gate(gx, gy, ang)); o.vine.cx = c.x; o.vine.cy = c.y; }
      o.cache = game.add(new Cache(c.x, c.y, id));
      out[id] = o;
    }
    return out;
  }
  /** Açılma denetimi (4 Hz, Place 'kurtini' üzerinden): kalıcı bayrak `open`. */
  function checkHidden(game) {
    const s = S(game), H = R.hidden;
    if (!s || !H) return;
    if (!s.open.ates && H.ates.thorns.every((t) => t.dead || t.remove)) s.open.ates = 1;
    const rk = H.tas.rock;
    if (!s.open.tas && (rk.dead || rk.remove || U.dist2(rk.x, rk.y, H.tas.rockAt.x, H.tas.rockAt.y) > 45 * 45)) s.open.tas = 1;
  }
  /** Yüklemeden sonra: açılmış alan yeniden kapanmaz. */
  function applyOpen(game) {
    const s = S(game), H = R.hidden;
    if (!s || !H) return;
    if (s.open.ates) for (const t of H.ates.thorns) { t.dead = true; t.remove = true; t.solid = false; }
    if (s.open.tas) {
      const rk = H.tas.rock, a = H.tas.ang + Math.PI / 2;
      if (!rk.lifted && U.dist2(rk.x, rk.y, H.tas.rockAt.x, H.tas.rockAt.y) < 45 * 45) { rk.x = H.tas.rockAt.x + Math.cos(a) * 70 + Math.cos(H.tas.ang) * 40; rk.y = H.tas.rockAt.y + Math.sin(a) * 70 + Math.sin(H.tas.ang) * 40; rk.vx = rk.vy = 0; }
    }
  }

  /* ---------------------------------------------------------------- akış */
  function byId(id) { return NOTES.find((n) => n.id === id); }
  function readCount(s) { return Object.keys(s.notes).length; }
  function say(speaker, role, text, options) {
    if (!LV.UI || !LV.UI.showDialog) return false;
    LV.UI.showDialog({ speaker, role, text, options: options && options.length ? options : [{ label: '(Kapat)' }] });
    return true;
  }
  function readNote(game, id) {
    const s = S(game), n = byId(id);
    if (!s || !n) return false;
    const first = !s.notes[id];
    s.notes[id] = 1;
    syncBook(game);
    if (first && pay(game, 'note:' + id, XP.note, 'lore:' + id)) {
      toast(game, `Not Defteri'ne eklendi (${readCount(s)}/${NOTES.length})`, 'good');
      audio('ui');
    }
    checkSeal(game);
    say(n.title, n.who, n.text, [{ label: '(Kapat)' }]);
    return true;
  }
  function discover(game, id) {
    const s = S(game), d = PLACES.find((p) => p.id === id);
    if (!s || !d || s.places[id]) return false;
    s.places[id] = 1;
    if (pay(game, 'place:' + id, XP.place, 'place:' + id)) { toast(game, 'Yer keşfedildi: ' + d.name, 'good'); audio('quest'); }
    return true;
  }
  /** Not Defteri her zaman heybede tam 1 tane (satılmaz, kaybolmaz, çoğalmaz). */
  function syncBook(game) {
    const I = game.inventory;
    if (I && I.items && I.items[BOOK] !== 1) I.items[BOOK] = 1;
  }
  /** Defter: okunan notların listesi; okunmamışların yeri söylenmez. */
  function openJournal(game) {
    const s = S(game);
    if (!s) return false;
    const read = NOTES.filter((n) => s.notes[n.id]), left = NOTES.length - read.length;
    const places = PLACES.filter((p) => s.places[p.id]).map((p) => p.name);
    const head = `Notlar: ${read.length}/${NOTES.length}. ` + (left ? `${left} not hâlâ vadide bir yerde.` : 'Bütün notlar burada.') +
      `\nKeşfedilen yerler (${places.length}/${PLACES.length}): ${places.length ? places.join(', ') : 'henüz yok'}.`;
    const opts = read.map((n) => ({ label: n.title, action: () => say(n.title, n.who, n.text, [{ label: '(Deftere dön)', action: () => openJournal(game) }, { label: '(Kapat)' }]) }));
    opts.push({ label: '(Kapat)' });
    return say('Not Defteri', 'Heybe', head, opts);
  }

  /* ---------------------------------------------------------------- kayıt */
  function save(game) { return JSON.parse(JSON.stringify(S(game))); }
  function load(game, d) {
    const s = fresh();
    if (d) {
      for (const n of NOTES) if (d.notes && d.notes[n.id]) s.notes[n.id] = 1;
      for (const p of PLACES) if (d.places && d.places[p.id]) s.places[p.id] = 1;
      if (d.paid) for (const k in d.paid) if (d.paid[k]) s.paid[k] = 1;
      if (d.open) for (const k in HID) if (d.open[k]) s.open[k] = 1;
    }
    game.explore = s;
    syncBook(game);
    applyOpen(game);
    checkSeal(game, true);   // 8 notu okumuş eski kayıt da mührü alır (envanter order 36, önce yüklenir)
  }

  /* ---------------------------------------------------------------- API */
  const Explore = {
    NOTES, PLACES, XP, BOOK,
    init(game) {
      game.explore = fresh();
      R.notes = {}; R.places = {}; R.spots = null; R.hidden = null;
      if (LV.Save && LV.Save.register) LV.Save.register('explore', { save, load }, 43);
    },
    populate(game) {
      if (!game.world || !game.world.buildings) return;
      const P = spots(game);
      for (const n of NOTES) R.notes[n.id] = game.add(new Note(P.notes[n.id].x, P.notes[n.id].y, n.id));
      for (const p of PLACES) R.places[p.id] = game.add(new Place(P.places[p.id].x, P.places[p.id].y, p));
      R.hidden = buildHidden(game);
      syncBook(game);
      applyOpen(game);
    },
    readNote, discover, openJournal, syncBook, spots, openCache, checkSeal, checkHidden, applyOpen, scaled,
    HID, SEAL, SEAL_XP,
    refs: () => R,
    state: (game) => S(game || LV.game),
    reset(game) { game.explore = fresh(); syncBook(game); },
  };
  LV.Explore = Explore;
})();

/* Ana hikâye "Kül ve Taç" (LV.Story, P3.9).
   Görevler game.quests.list içinde yaşar (HUD, minimap, kayıt aynı yol); hikâyeye özgü durum game.story'de.
   Quests.init/populate/refresh/talk ve Wanted.guardLabel/talk bu modülü çağırır; main.js değişmedi.
   Adımlar: story_muhur (Yanık Mühür) → story_mahzen (Mahzenin Sırrı) → story_bedel (Yasanın Bedeli, seçim) → story_final (Kül Gecesi).
   Final: gece Yıldız Taşı'nda 3 dalga Kül Yeminlileri + Kül Yeminlisi (Bandit alt sınıfı). Dövüş kaydedilmez; ölüm/ayrılma/yükleme dövüşü
   sıfırlar, görev bozulmaz. Final düşmanları tecrübe/altın/kese vermez; ödüller ve kalıcı dünya etkileri zaferde, bir kez. */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const U = LV.U;
  const IDS = ['story_muhur', 'story_mahzen', 'story_bedel', 'story_final'];
  const XP = { story_muhur: 120, story_mahzen: 150, story_bedel: 60, story_final: 250 };
  const GOLD = { story_muhur: 40, story_mahzen: 60, story_bedel: 0, story_final: 0 };
  /** Sonlar: eşit ağırlıkta üç paket (bir eşsiz eşya + bir kalıcı kazanç + itibar). */
  const ENDING = {
    kral: { item: 'kraliyet_berati', gold: 200, rep: 20 },
    vadi: { item: 'tac_halkasi', maxMana: 30, rep: -10 },
    borin: { item: 'kul_ve_tac', maxHp: 15, rep: -5 },
  };
  const FIGHT = { startR: 300, leaveR: 1000, spawnR: 520, gap: 3, endT: 1.5 };
  const WAVES = [[null, null, 'archer'], ['shield', 'archer', null, null], ['boss', null]];
  const ITEM = { a: 'tac_kara', b: 'tac_yildiz' };
  const CHOICES = ['kral', 'vadi', 'borin'];
  const DONATE = { cost: 50, rep: 5, gate: -20 };       // Kral yolu itibar > −20 ister; bağış eşiğin üstüne çıkaramaz
  const WHO = {
    blacksmith: { name: 'Demirci Borin', role: "Oakhaven'ın Demircisi" },
    traveler: { name: 'Sessiz Yolcu', role: 'Gizemli Gezgin · Kızıl Han' },
    captain: { name: 'Yüzbaşı Varol', role: 'Kraliyet Muhafızları · Oakhaven' },
    guard: { name: 'Kraliyet Muhafızı', role: 'Yüzbaşının yerine · Oakhaven' },   // yüzbaşı ölüyse taç konusunu bir muhafız sürdürür (final denetim)
    weight: { name: 'Kararın Ağırlığı', role: 'Bu seçim geri alınmaz' },
  };

  /* ---------------------------------------------------------------- yardımcılar */
  function S(game) { return game && game.story; }
  function fresh() { return { shards: { a: 0, b: 0 }, spent: 0, mapRead: 0, choice: null, paid: {}, leaderPos: null, told: {}, reached: 0, ended: 0 }; }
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
  function setTarget(q, x, y) { if (!q.target) q.target = { x, y }; else { q.target.x = x; q.target.y = y; } }
  function npc(game, id) {
    const L = game.entities;
    for (let i = 0; i < L.length; i++) if (L[i].type === 'npc' && L[i].npcId === id && !L[i].remove) return L[i];
    return (game.world && game.world.spawns && game.world.spawns[id]) || null;
  }
  function leader(game) {
    const L = game.entities;
    for (let i = 0; i < L.length; i++) if (L[i].type === 'banditLeader' && !L[i].dead && !L[i].remove) return L[i];
    return null;
  }
  function puzzleSite(game) { return game.world && game.world.spawns && game.world.spawns.puzzles; }
  function solved(game, id) { return !!(LV.Puzzles && LV.Puzzles.solved(game, id)); }
  /** Yürünebilir en yakın nokta (parça duvar/su içine düşmesin). */
  function freeNear(x, y) {
    const N = LV.Nav;
    if (!N || !N.walkable || N.walkable(x, y)) return { x, y };
    for (let r = 24; r <= 200; r += 12) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (N.walkable(px, py)) return { x: px, y: py };
    }
    return { x, y };
  }

  /** Görev eşyası sayısı hikâye durumundan türetilir: satılamaz, kaybolmaz, çoğaltılamaz. */
  function syncItems(game) {
    const s = S(game), I = game.inventory;
    if (!s || !I || !I.items) return;
    const want = { a: s.shards.a && !s.spent ? 1 : 0, b: s.shards.b && !s.spent ? 1 : 0 };
    for (const k in ITEM) {
      const id = ITEM[k], has = I.items[id] || 0;
      if (has === want[k]) continue;
      if (want[k]) I.items[id] = 1; else delete I.items[id];
    }
  }

  /* ---------------------------------------------------------------- görev tanımları */
  function defs() {
    return [
      { id: 'story_muhur', title: 'Kül ve Taç I: Yanık Mühür', giver: 'traveler', giverName: 'Sessiz Yolcu', state: 'locked', story: true,
        desc: "Tacın kararmış yarısı Kara Doruk'un kemerindeydi. Parçayı bul, Demirci Borin'e göster.",
        objectives: [{ text: "Kara Doruk'un taç parçasını bul", done: false }, { text: "Parçayı Demirci Borin'e göster", done: false }], target: null },
      { id: 'story_mahzen', title: 'Kül ve Taç II: Mahzenin Sırrı', giver: 'blacksmith', giverName: 'Demirci Borin', state: 'locked', story: true,
        desc: "Yıldız bekçileri tacın öbür yarısını harabelere gömdü. Yıldız Mahzeni'ndeki haritayı oku, parçayı bul, Sessiz Yolcu'ya dön.",
        objectives: [{ text: "Yıldız Mahzeni'ndeki haritayı oku", done: false }, { text: 'Yıldızlı taç parçasını bul', done: false }, { text: "Sessiz Yolcu'ya dön", done: false }], target: null },
      { id: 'story_bedel', title: 'Kül ve Taç III: Yasanın Bedeli', giver: 'traveler', giverName: 'Sessiz Yolcu', state: 'locked', story: true,
        desc: 'Tacın iki yarısı sende. Yolcu, Borin ve Yüzbaşı Varol başka başka şeyler istiyor. Hepsini dinle, sonra karar ver.',
        objectives: [{ text: 'Tacın kime gideceğine karar ver (Yolcu · Borin · Yüzbaşı)', done: false }], target: null },
      { id: 'story_final', title: 'Kül ve Taç IV: Kül Gecesi', giver: 'traveler', giverName: 'Sessiz Yolcu', state: 'locked', story: true,
        desc: "Kül Yeminlileri haber yolladı: tacı gece Yıldız Taşı'na getir, yoksa Oakhaven yanar. Gece taşın başına git ve onları durdur.",
        objectives: [{ text: "Gece Yıldız Taşı'na git", done: false }, { text: 'Kül Yeminlilerini durdur', done: false, progress: 0, total: 3 }, { text: 'Tacın kaderini tamamla', done: false }], target: null },
    ];
  }

  function accept(game, id) {
    const q = Q(game, id);
    if (!q) return false;
    if (q.state === 'locked') q.state = 'available';
    return LV.Quests.accept(game, id);
  }
  /** Adım tamamlama: ödül hikâye kaydında işaretlenir, ikinci kez verilmez. */
  function finish(game, id) {
    const q = Q(game, id), s = S(game), p = game.player;
    if (!q || q.state === 'done') return false;
    q.state = 'done'; q.target = null;
    for (const o of q.objectives) o.done = true;
    emit(game, 'quest', { id, state: 'done' });
    audio('quest');
    toast(game, 'Görev Tamamlandı: ' + q.title);
    if (!s.paid[id]) {
      s.paid[id] = 1;
      if (GOLD[id] && p) { p.gold = (p.gold || 0) + GOLD[id]; audio('coin'); }
      emit(game, 'xp', { amount: XP[id], reason: 'quest:' + id });
      toast(game, (GOLD[id] ? `+${GOLD[id]} altın · ` : '') + `+${XP[id]} tecrübe`, 'good');
    }
    return true;
  }

  /* ---------------------------------------------------------------- dünya nesneleri */
  class Relic extends LV.Entity {
    constructor(x, y, relic) {
      super(x, y, { r: 10, type: 'storyRelic', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' });
      this.relic = relic;                    // 'a' | 'b' | 'map'
      this.t = Math.random() * 6;
      this.sortBias = relic === 'map' ? -60 : 0;
      this.col = relic === 'a' ? '#c9a25a' : '#bfeaff';
      this.lightOn = { radius: relic === 'a' ? 70 : 85, color: relic === 'a' ? [255, 170, 80] : [140, 225, 255], intensity: 0.55, flicker: 0.2 };
    }
    /** Alınabilir/okunabilir mi? (etiket ve ışık buna bağlı) */
    ready(game) {
      const s = S(game);
      if (!s) return false;
      if (this.relic === 'a') return st(game, 'story_muhur') === 'active' && !s.shards.a;
      if (this.relic === 'b') return st(game, 'story_mahzen') === 'active' && s.mapRead && !s.shards.b;
      return st(game, 'story_mahzen') === 'active' && !s.mapRead;
    }
    update(dt, game) {
      this.t += dt;
      const s = S(game), on = this.ready(game);
      if (this.relic !== 'map' && s && s.shards[this.relic]) { this.remove = true; return; }
      this.interactLabel = on ? (this.relic === 'map' ? 'Oku: Yıldız Haritası' : 'Al: ' + LV.Inventory.ITEMS[ITEM[this.relic]].name) : null;
      this.light = on ? this.lightOn : null;
    }
    onInteract(game) {
      if (!this.ready(game)) return;
      const s = S(game);
      if (this.relic === 'map') { readMap(game); return; }
      s.shards[this.relic] = 1;
      syncItems(game);
      this.remove = true;
      audio('stone', { x: this.x, y: this.y });
      if (LV.Particles) LV.Particles.burst(game, this.x, this.y - 6, 14, { color: this.col, speed: 60, life: 0.8, size: 2, glow: true });
      toast(game, 'Heybene eklendi: ' + LV.Inventory.ITEMS[ITEM[this.relic]].name);
      refresh(game);
      if (this.relic === 'a') say('weight', "Toka avucunda ağır. Kül tutmuş bir halka; iç yüzündeki damga, ocakta dövülen her şeyin taşıdığı o küçük örs işareti. Kara Doruk bunu kemerinde taşımış, ne olduğunu bilerek ya da bilmeyerek.", [{ label: '(Borin bunu tanır)' }]);
      else say('weight', 'Taşın altındaki oyuktan soğuk bir ışık yükseliyor. Tacın öbür yarısı, kararmış eşinden daha hafif. Avucuna aldığında iki parça birbirini çekiyor gibi.', [{ label: '(Yolcu’ya dön)' }]);
    }
    draw(ctx, game) {
      const s = S(game);
      if (!s) return;
      const on = this.ready(game);
      if (this.relic === 'map') { drawMap(ctx, this, on); return; }
      if (this.relic === 'b' && !on) {                    // harita okunmadan yalnız taşta bir çatlak parıltısı
        ctx.save(); ctx.globalAlpha = 0.25 + 0.1 * Math.sin(this.t * 2); ctx.fillStyle = '#9fe8ff';
        ctx.fillRect(this.x - 1, this.y - 6, 2, 10); ctx.restore(); return;
      }
      this.drawShadow(ctx, 0.6, 0.22);
      const bob = Math.sin(this.t * 2.2) * 2;
      ctx.save();
      ctx.translate(this.x, this.y - 8 + bob);
      ctx.globalAlpha = 0.22 + 0.12 * Math.sin(this.t * 3);
      ctx.fillStyle = this.col; ctx.beginPath(); ctx.arc(0, -2, 14, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = this.col; ctx.strokeStyle = '#2a2014'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-9, 4); ctx.lineTo(-9, -3); ctx.lineTo(-6, -10); ctx.lineTo(-3, -3); ctx.lineTo(1, -12); ctx.lineTo(4, -3); ctx.lineTo(6, -6);
      ctx.lineTo(8, 1); ctx.lineTo(6, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = this.relic === 'a' ? '#ff9a3a' : '#e8fbff';
      ctx.beginPath(); ctx.arc(-3, 0, 2, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }
  function drawMap(ctx, e, on) {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.strokeStyle = on ? 'rgba(150,230,255,0.85)' : 'rgba(70,64,56,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 24, 13, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = on ? 'rgba(200,245,255,' + (0.65 + 0.3 * Math.sin(e.t * 3)).toFixed(2) + ')' : 'rgba(60,56,50,0.85)';
    for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i / 5) * TAU; ctx.fillRect(Math.cos(a) * 15 - 1.5, Math.sin(a) * 8 - 1.5, 3, 3); }
    ctx.fillRect(-2, -2, 4, 4);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-16, -9); ctx.stroke();   // kuzeybatıyı (Batık Kapı) gösteren çizgi
    ctx.restore();
  }

  const R = { a: null, b: null, map: null };
  function relicSpots(game) {
    const sp = puzzleSite(game);
    if (!sp) return null;
    return { map: { x: sp.mahzen.chest.x, y: sp.mahzen.chest.y - 3.5 * 32 }, b: { x: sp.batik.chest.x + 3 * 32, y: sp.batik.chest.y - 32 } };
  }
  /** Kara Doruk düştüyse parça cesedin (ya da kampın) yanında belirir. Kaydedilmez; her açılışta durumdan yeniden kurulur. */
  function ensureShardA(game) {
    const s = S(game);
    if (R.a && !R.a.remove) return R.a;
    const sp = game.world.spawns.banditLeader;
    const at = freeNear((s.leaderPos && s.leaderPos.x) || sp.x, (s.leaderPos && s.leaderPos.y) || sp.y);
    R.a = game.add(new Relic(at.x, at.y, 'a'));
    return R.a;
  }

  function readMap(game) {
    const s = S(game);
    if (s.mapRead) return;
    s.mapRead = 1;
    audio('stone');
    refresh(game);
    say('weight', "Taşa kazınmış bir gökyüzü: beş yıldız halka olmuş, ortada altıncısı. Bir çizgi ortadaki yıldızdan kuzeybatıya uzanıyor ve başka bir işarette bitiyor. Batık Kapı'nın önündeki oymanın aynısı. Altında tek satır var: \"Yarısını taş tutar, yarısını yemin.\"", [{ label: "(Batık Kapı'ya git)" }]);
  }

  /* ---------------------------------------------------------------- durum + hedefler (Quests.refresh çağırır) */
  function refresh(game) {
    const s = S(game);
    if (!s || !game.quests) return;
    const q1 = Q(game, 'story_muhur'), q2 = Q(game, 'story_mahzen'), q3 = Q(game, 'story_bedel');
    if (!q1 || !q2 || !q3) return;
    // tutarlılık onarımı (eski/elle düzenlenmiş kayıt): ileri durum, önceki adımın eşyasını ima eder; seçimsiz bitiş geri açılır
    if (q1.state === 'ready' || q1.state === 'done') s.shards.a = 1;
    if (q2.state === 'ready' || q2.state === 'done') { s.shards.b = 1; s.mapRead = 1; }
    if (q3.state === 'done' && !s.choice) q3.state = 'active';
    // kilit açma
    if (q1.state === 'locked' && st(game, 'starstone') === 'done') {
      q1.state = 'available';
      if (!s.told.q1) { s.told.q1 = 1; toast(game, 'Sessiz Yolcu seninle yeniden konuşmak istiyor.'); }
    }
    if (q2.state === 'locked' && q1.state === 'done') q2.state = 'available';
    if (q3.state === 'locked' && q2.state === 'done') q3.state = 'available';

    // 1) Yanık Mühür
    if (q1.state === 'active') {
      q1.objectives[0].done = !!s.shards.a;
      if (s.shards.a) { q1.state = 'ready'; emit(game, 'quest', { id: q1.id, state: 'ready' }); audio('quest'); toast(game, "Taç parçası sende. Demirci Borin'e göster."); }
      else {
        const L = leader(game);
        if (L) setTarget(q1, L.x, L.y);
        else { const a = ensureShardA(game); setTarget(q1, a.x, a.y); }
      }
    }
    if (q1.state === 'ready') { q1.giver = 'blacksmith'; q1.giverName = WHO.blacksmith.name; const n = npc(game, 'blacksmith'); if (n) setTarget(q1, n.x, n.y); }

    // 2) Mahzenin Sırrı
    if (q2.state === 'active') {
      const sp = puzzleSite(game), spots = relicSpots(game);
      q2.objectives[0].done = !!s.mapRead;
      q2.objectives[1].done = !!s.shards.b;
      if (s.shards.b) { q2.state = 'ready'; emit(game, 'quest', { id: q2.id, state: 'ready' }); audio('quest'); toast(game, "Tacın iki yarısı da sende. Sessiz Yolcu'ya dön."); }
      else if (sp && spots) {
        if (!s.mapRead) { if (solved(game, 'mahzen')) setTarget(q2, spots.map.x, spots.map.y); else setTarget(q2, sp.mahzen.vines.x, sp.mahzen.vines.y); }
        else if (solved(game, 'batik')) setTarget(q2, spots.b.x, spots.b.y);
        else setTarget(q2, (sp.batik.plates[0].x + sp.batik.plates[1].x) / 2, sp.batik.plates[0].y);
      }
    }
    if (q2.state === 'ready') { q2.giver = 'traveler'; q2.giverName = WHO.traveler.name; const n = npc(game, 'traveler'); if (n) setTarget(q2, n.x, n.y); }

    // 3) Yasanın Bedeli: hedef yok (üç kişi), seçim diyalogda
    if (q3.state === 'active') { q3.target = null; q3.objectives[0].done = !!s.choice; }

    // 4) Kül Gecesi
    const q4 = Q(game, 'story_final');
    if (q4) {
      if (!s.choice && q4.state !== 'locked') q4.state = 'locked';                       // seçimsiz final olmaz
      if (q4.state === 'done' && !s.ended) q4.state = 'active';                          // ödülsüz bitiş geri açılır
      if (s.ended && q4.state !== 'done') { q4.state = 'done'; for (const o of q4.objectives) o.done = true; }
      if (q4.state === 'locked' && s.choice && q3.state === 'done') { q4.state = 'active'; emit(game, 'quest', { id: q4.id, state: 'active' }); }
      if (s.choice) {
        const gv = s.choice === 'kral' ? ['captain', WHO.captain.name] : s.choice === 'borin' ? ['blacksmith', WHO.blacksmith.name] : ['traveler', WHO.traveler.name];
        q4.giver = gv[0]; q4.giverName = gv[1];
      }
      if (q4.state === 'active') {
        const F = R.fight, stn = stonePos(game);
        q4.objectives[0].done = !!F;   // final D6: dövüş sıfırlanınca/yüklenince hedef yeniden açık (s.reached yalnız kayıtta kalır)
        q4.objectives[0].text = F ? "Gece Yıldız Taşı'na git" : "Gece Yıldız Taşı'na git" + (LV.Lighting && !LV.Lighting.isNight(game) ? ' (gece olmasını bekle)' : '');
        const o1 = q4.objectives[1];
        o1.progress = F ? Math.max(0, F.wave - (F.alive.length ? 1 : 0)) : 0; o1.done = false;
        if (F && F.boss && !F.boss.dead) setTarget(q4, F.boss.x, F.boss.y);
        else if (stn) setTarget(q4, stn.x, stn.y);
      }
    }
    syncItems(game);
  }

  /* ---------------------------------------------------------------- Kül Yeminlisi (Bandit alt sınıfı) */
  const ASH = { hp: 300, dmg: 14, armorMul: 0.25, armorBreak: 7, regrow: 1.4, rainFirst: 4, rainCD: 9, rainR: 62, rainDmg: 18, rainT: [1.0, 0.85, 0.85], recover: 1.2, call: 0.5 };
  /** Kül Zırhı: kılıç/ok ×0,25 ve sersemlemez. Ateş, patlama, fırlatılan nesne (darbe) zırhı 7 sn kırar (0,7 sn sersem); sonra 1,4 sn görünür toplanır.
      Kor Yağmuru: oyuncunun durduğu yere sırayla 3 kızıl daire (bloklanamaz), ardından 1,2 sn açık. Can %50 altında bir kez yeminli çağırır. */
  class AshSworn extends LV.Bandit {
    constructor(x, y) {
      super(x, y, {});
      this.name = 'Kül Yeminlisi'; this.maxHp = this.hp = ASH.hp; this.dmg = ASH.dmg; this.r = 14; this.mass = 2.2;
      this.ashSworn = true; this.armor = 1; this.armorT = 0; this.regrowT = 0; this.rainCD = ASH.rainFirst; this.rain = null; this.called = false;
      this.hood = '#5b5650'; this.leather = '#35312d'; this.mask = true; this.chatCD = 999; this.clang = 0;
      this.retreated = true;   // final bossu %30 canda sıradan haydut gibi kaçmaz (final denetimi D5)
    }
    runSpeed() { return 116; }
    /** Duruş (Kara Doruk kuralı): zırh kırıkken her hafif vuruş sersemletip bossu kilitliyordu (D5). Kırılma sersemliği (ilk 0,7 sn)
        ve savuşturma sendelemesi korunur; ağır vuruş en çok 0,3 sn sendeletir. */
    onHurt(game, info) {
      if (!(this.staggered > 0) && this.armorT < ASH.armorBreak - 0.7) this.stun = info && info.heavy ? Math.min(this.stun, 0.3) : 0;
      super.onHurt(game, info);
    }
    breakArmor(game) {
      if (!this.armor) return;
      this.armor = 0; this.armorT = ASH.armorBreak; this.regrowT = 0;
      this.stun = Math.max(this.stun, 0.7);
      if (this.rain) this.endRain(false);
      if (game.particles) {
        LV.Particles.text(game, this.x, this.y - 26, 'Kül zırhı çatladı!', '#ffb15a', 14);
        LV.Particles.burst(game, this.x, this.y - 8, 18, { color: '#8d877f', speed: 140, life: 0.7, size: 2.5 });
      }
      audio('stone', { x: this.x, y: this.y });
    }
    defend(game, amount, inf) {
      const k = (inf && inf.kind) || 'slash';
      if (k === 'fire' || k === 'blast' || k === 'impact') { this.breakArmor(game); return 1; }
      if (this.armor && (k === 'slash' || k === 'arrow')) {
        const C = LV.Combat, s = inf.source, a = s ? Math.atan2(s.y - this.y, s.x - this.x) : this.angle;
        if (C && C.guardFx) C.guardFx(game, this.x + Math.cos(a) * 12, this.y + Math.sin(a) * 12, a, 'block');
        if (this.clang <= 0 && game.particles) { LV.Particles.text(game, this.x, this.y - 24, 'Kül zırhı', '#c9c2b8', 12); this.clang = 2; }
        return ASH.armorMul;
      }
      return 1;
    }
    endRain(recover) {
      if (LV.Combat) LV.Combat.clearTelegraph(this);
      this.rain = null; this.rainCD = ASH.rainCD;
      if (recover) { this.state = 'recover'; this.actT = ASH.recover; } else if (this.state === 'special') this.state = 'aggro';
    }
    rainMark(game, p) {
      const R0 = this.rain;
      R0.x = p.x; R0.y = p.y; R0.t = ASH.rainT[R0.i];
      if (LV.Combat) LV.Combat.telegraph(game, this, { shape: 'circle', range: ASH.rainR, t: R0.t, danger: 2, x: R0.x, y: R0.y, follow: false });
    }
    rainStrike(game) {
      const R0 = this.rain, p = game.player, b = p && (p.mount || p);
      if (b && !p.dead && U.dist(b.x, b.y, R0.x, R0.y) < ASH.rainR + (b.r || 12) * 0.5)
        LV.Combat.applyDamage(game, b, ASH.rainDmg, { source: this, kind: 'fire', unblockable: true });
      for (const e of game.entities) if (e.explosive && !e.dead && !e.remove && e.detonate && U.dist(e.x, e.y, R0.x, R0.y) < ASH.rainR) e.detonate(game, this);
      if (game.particles) LV.Particles.burst(game, R0.x, R0.y, 22, { color: '#ff7a2a', speed: 170, life: 0.6, size: 2.6, glow: true });
      if (LV.Combat && LV.Combat.shake) LV.Combat.shake(game, 3);
      audio('explode', { x: R0.x, y: R0.y });
    }
    update(dt, game) {
      if (this.clang > 0) this.clang -= dt;
      if (!this.dead) {
        if (this.burning > 0 && this.armor) this.breakArmor(game);
        if (!this.armor) {
          if (this.armorT > 0) {
            this.armorT -= dt;
            if (this.armorT <= 0) { this.regrowT = ASH.regrow; this.say('Kül, beni yeniden giydir!', 1.4, '#c9c2b8'); }
          } else if (this.regrowT > 0) { this.regrowT -= dt; if (this.regrowT <= 0) this.armor = 1; }
        }
        if (!this.called && this.hp < this.maxHp * ASH.call) { this.called = true; this.say('Yeminliler! Bana!', 2, '#ff9a6a'); }
        if (this.rainCD > 0) this.rainCD -= dt;
        if (this.rain) {
          if (this.stun > 0.12) { this.endRain(false); }
          else {
            this.commonTimers(dt); this.animate(dt);
            const p = game.player;
            if (!p || p.dead) { this.endRain(false); return; }
            this.vx *= 0.8; this.vy *= 0.8; this.state = 'special';
            this.angle = U.lerpAngle(this.angle, Math.atan2(p.y - this.y, p.x - this.x), Math.min(1, dt * 4));
            this.rain.t -= dt;
            if (this.rain.t <= 0) {
              this.rainStrike(game);
              if (++this.rain.i >= ASH.rainT.length) this.endRain(true);
              else this.rainMark(game, p.mount || p);
            }
            return;
          }
        } else if (this.state === 'aggro' && this.rainCD <= 0 && !(this.stun > 0)) {
          const p = game.player, b = p && (p.mount || p);
          if (b && !p.dead && U.dist2(this.x, this.y, b.x, b.y) < 430 * 430 && LV.Physics.los(game, this.x, this.y, b.x, b.y)) {
            this.endAttack(); this.state = 'special'; this.rain = { i: 0, t: 0, x: 0, y: 0 };
            this.say('Kor yağsın!', 1.4, '#ff8a4a');
            this.rainMark(game, b);
            return;
          }
        }
      }
      super.update(dt, game);
    }
    draw(ctx, game) {
      super.draw(ctx, game);
      if (this.dead) return;
      ctx.save();
      const y = this.y - 10;
      if (this.armor) {
        ctx.strokeStyle = '#8f8981'; ctx.lineWidth = 3.2;
        for (let i = 0; i < 5; i++) { const a = this.angle + 0.5 + i * 1.25; ctx.beginPath(); ctx.arc(this.x, y, this.r + 3, a, a + 0.8); ctx.stroke(); }
      } else if (this.regrowT > 0) {
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(game.t * 18);
        ctx.strokeStyle = '#c9c2b8'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.arc(this.x, y, this.r + 6 + this.regrowT * 8, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      } else {
        ctx.globalAlpha = 0.35 + 0.2 * Math.sin(game.t * 9);
        ctx.fillStyle = '#ff7a2a'; ctx.beginPath(); ctx.arc(this.x, y, this.r + 2, 0, TAU); ctx.fill();
      }
      if (this.rain) { ctx.globalAlpha = 0.8; ctx.fillStyle = '#ffb15a'; ctx.beginPath(); ctx.arc(this.x + Math.cos(this.angle) * 6, y - 22, 4 + Math.sin(game.t * 20), 0, TAU); ctx.fill(); }
      ctx.restore();
    }
  }

  /* ---------------------------------------------------------------- final dövüşü (kaydedilmez) */
  function stonePos(game) { const st0 = game.quests && game.quests.stone; return st0 || (game.world && game.world.spawns.starStone) || null; }
  function tagFinal(game, e, stn) {
    e.respawned = true; e.group = 'final'; e.xpValue = 0; e.goldMul = 0; e.noLoot = true; e.oath = true;
    e.home = { x: stn.x, y: stn.y };
    game.add(e);
    if (e.aggro) e.aggro(game, false);
    R.fight.alive.push(e);
    return e;
  }
  function spawnWave(game) {
    const F = R.fight, stn = stonePos(game), list = WAVES[F.wave];
    F.wave++;
    const n = list.length;
    list.forEach((v, i) => {
      const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.32, at = freeNear(stn.x + Math.cos(a) * FIGHT.spawnR, stn.y + Math.sin(a) * FIGHT.spawnR);
      const e = v === 'boss' ? new AshSworn(at.x, at.y) : new LV.Bandit(at.x, at.y, { variant: v });
      tagFinal(game, e, stn);
      if (v === 'boss') { F.boss = e; e.say('Taç yeminindir, yabancı!', 2.2, '#ff9a6a'); }
    });
    audio('whistle', { x: stn.x, y: stn.y - FIGHT.spawnR });
    toast(game, F.wave === WAVES.length ? 'Kül Yeminlisi geldi! Zırhını ateşle ya da fırlattığın bir şeyle kır.' : `Kül Yeminlileri geliyor (${F.wave}/${WAVES.length})`, 'bad');
  }
  /** Taşın çevresine yağ fıçıları ve kayalar: ateş/telekinezi avantajı. Yalnız eksikler konur (birikmez, kaydedilmez). */
  function arenaProps(game, stn) {
    const E = LV.Elements;
    if (!E || !E.Barrel) return;
    const spots = [[-150, -150, 'b'], [150, -150, 'b'], [-230, 40, 'b'], [230, 40, 'b'], [-90, -250, 'r'], [90, -250, 'r']];
    R.props = R.props || [];
    spots.forEach((sp, i) => {
      const old = R.props[i];
      if (old && !old.remove && !old.dead) return;
      const at = freeNear(stn.x + sp[0], stn.y + sp[1]);
      R.props[i] = game.add(sp[2] === 'b' ? new E.Barrel(at.x, at.y) : new E.Rock(at.x, at.y, 17));
    });
  }
  function startFight(game) {
    const s = S(game), stn = stonePos(game);
    R.fight = { wave: 0, alive: [], gap: 2, endT: 0, boss: null, called: false };
    s.reached = 1;
    arenaProps(game, stn);
    toast(game, 'Kül kokusu... Yeminliler taşın çevresini sarıyor. Fıçılar ve kayalar işine yarayabilir.', 'quest');
    audio('quest');
  }
  function abortFight(game, why) {
    const F = R.fight;
    if (!F) return;
    for (const e of F.alive) {
      if (e.remove) continue;
      if (game.particles && !e.dead) LV.Particles.burst(game, e.x, e.y - 8, 10, { color: '#8d877f', speed: 60, life: 0.9, size: 2 });
      e.remove = true;
    }
    R.fight = null;
    if (why === 'leave') toast(game, "Yeminliler küle karışıp dağıldı. Gece Yıldız Taşı'na yeniden gel.", 'info');
  }
  function tickFinal(dt, game) {
    const s = S(game), q = Q(game, 'story_final');
    if (!s || !q) return;
    const F = R.fight, p = game.player, stn = stonePos(game);
    if (q.state !== 'active' || !stn) { if (F) abortFight(game, null); return; }
    if (!F) {
      if (p && !p.dead && game.state === 'play' && LV.Lighting && LV.Lighting.isNight(game)) {
        const b = p.mount || p;
        if (U.dist2(b.x, b.y, stn.x, stn.y) < FIGHT.startR * FIGHT.startR) startFight(game);
      }
      return;
    }
    if (!p || p.dead) { abortFight(game, 'dead'); return; }
    const b = p.mount || p;
    if (U.dist2(b.x, b.y, stn.x, stn.y) > FIGHT.leaveR * FIGHT.leaveR) { abortFight(game, 'leave'); return; }
    for (let i = F.alive.length - 1; i >= 0; i--) if (F.alive[i].dead || F.alive[i].remove) F.alive.splice(i, 1);
    if (F.boss && F.boss.called && !F.called) {        // Kül Yeminlisi'nin çağrısı: bir kez, iki baltalı
      F.called = true;
      for (let i = 0; i < 2; i++) { const at = freeNear(stn.x + (i ? 1 : -1) * 300, stn.y - 380); tagFinal(game, new LV.Bandit(at.x, at.y, {}), stn); }
    }
    if (F.alive.length) return;
    if (F.wave >= WAVES.length) { F.endT += dt; if (F.endT >= FIGHT.endT) victory(game); return; }
    F.gap -= dt;
    if (F.gap <= 0) { F.gap = FIGHT.gap; spawnWave(game); }
  }

  /* ---------------------------------------------------------------- sonlar */
  const EPILOGUE = {
    kral: [
      "Son yeminli küle döndüğünde doğu ağarmaya başlamıştı. Sabah kraliyet kafilesi harabelere tırmandı. Yüzbaşı iki parçayı mühürlü bir sandığa koydu, sandığı kendi eliyle arabaya bağladı. Öğleye kadar Oakhaven meydanına Kral'ın sancakları dikilmişti.",
      'captain', "Berat senin. Kral'ın mührü üstte, adın altta. Bundan sonra bu vadide yollar kayıtlı, yasa yazılı olacak. Kapüşonlu dostun gitti bu arada; hanın kapısına bir yıldız çizip çıkmış. Ne demek istediğini sen bilirsin.",
    ],
    vadi: [
      'Son yeminli düştüğünde Yolcu taşın yanındaydı; ne zaman geldiğini kimse görmedi. İki parçayı taşın üstüne koydu. Halka birleşmedi, taşın içine gömüldü ve ışık beş dikilitaşa birden yayıldı. O geceden sonra harabeler bir daha karanlık kalmadı.',
      'traveler', "Taç artık kimsenin başında değil. Yasa da öyle. Köyler davalarını kendileri görecek, bazen iyi bazen kötü. Taşın bir parçası seninle kaldı, hissediyorsun değil mi? Yüzbaşı bunu hoş karşılamayacak, Kral da. Ama vadi bu gece nefes aldı.",
    ],
    borin: [
      'Yeminliler dağıldığında Borin harabelere kadar çıkmıştı; elinde fener, sırtında çekiç. Parçaları bir deri keseye koydu ve tek kelime etmeden kasabaya döndü. Üç gün ocağı sönmedi. Dördüncü sabah örsün başında mavi beyaz bir ışık vardı.',
      'blacksmith', "Al. Kül ve Taç. Adını ben koymadım, kendiliğinden geldi. Yıldızın kalbi namluda, eski taçtan iz kalmadı. Bundan sonra kimse o halkayı bir başa koyamaz. Kılıç kimin elindeyse yasa da onun vicdanında. İyi taşı onu, evlat.",
    ],
  };
  function grantEnding(game) {
    const s = S(game), p = game.player, E = ENDING[s.choice];
    if (!E || s.paid.ending || !p) return false;
    s.paid.ending = 1;
    const got = [];
    if (E.item && LV.Inventory) { LV.Inventory.add(E.item, 1); got.push(LV.Inventory.ITEMS[E.item].name); }
    if (E.gold) { p.gold = (p.gold || 0) + E.gold; got.push(`+${E.gold} altın`); audio('coin'); }
    if (E.maxMana) { p.maxMana = (p.maxMana || 100) + E.maxMana; p.mana = p.maxMana; got.push(`Azami mana +${E.maxMana}`); }
    if (E.maxHp) { p.maxHp = (p.maxHp || 100) + E.maxHp; p.hp = p.maxHp; got.push(`Azami can +${E.maxHp}`); }
    if (E.rep && game.justice) { game.justice.rep = U.clamp(game.justice.rep + E.rep, -100, 100); got.push(`İtibar ${E.rep > 0 ? '+' : ''}${E.rep}`); }
    toast(game, got.join(' · '), 'good');
    return true;
  }
  function victory(game) {
    const s = S(game), q = Q(game, 'story_final');
    R.fight = null;
    if (!q || q.state !== 'active') return;
    s.ended = 1; s.spent = 1;
    q.objectives[1].progress = 3;
    finish(game, 'story_final');
    grantEnding(game);
    syncItems(game);
    applyWorld(game);
    const ep = EPILOGUE[s.choice];
    if (ep && LV.UI && LV.UI.showDialog) {
      LV.UI.showDialog({ speaker: 'Kül ve Taç', role: PATH[s.choice], text: ep[0], options: [{ label: '(Devam)', action: () => say(ep[1], ep[2], [{ label: '(Vadi seni bekliyor)' }]) }] });
    }
  }

  /** Kalıcı dünya etkileri: kayıttan (choice + ended) türetilir, yineleme güvenli. */
  class WorldFx extends LV.Entity {
    constructor(x, y, fx) {
      super(x, y, { r: 6, type: 'storyFx', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' });
      this.fx = fx; this.t = 0; this.sortBias = fx === 'crown' ? 60 : 0;
      if (fx === 'crown') this.light = { radius: 300, color: [150, 235, 255], intensity: 0.75, flicker: 0.12 };
      else if (fx === 'forge') this.light = { radius: 110, color: [190, 220, 255], intensity: 0.65, flicker: 0.35 };
    }
    update(dt) { this.t += dt; }
    draw(ctx) {
      ctx.save();
      if (this.fx === 'banner') {
        ctx.fillStyle = '#4a3420'; ctx.fillRect(this.x - 2, this.y - 64, 4, 64);
        const w = Math.sin(this.t * 2.2) * 3;
        ctx.fillStyle = '#8e1c1c'; ctx.beginPath(); ctx.moveTo(this.x + 2, this.y - 62); ctx.lineTo(this.x + 26 + w, this.y - 58); ctx.lineTo(this.x + 24 + w, this.y - 34); ctx.lineTo(this.x + 2, this.y - 38); ctx.fill();
        ctx.fillStyle = '#e8c15a'; ctx.beginPath(); ctx.arc(this.x + 14 + w * 0.5, this.y - 48, 4, 0, TAU); ctx.fill();
      } else if (this.fx === 'crown') {
        const y = this.y - 92 + Math.sin(this.t * 1.6) * 4;
        ctx.globalAlpha = 0.85; ctx.strokeStyle = '#d8f7ff'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(this.x - 14, y + 6); ctx.lineTo(this.x - 14, y - 4); ctx.lineTo(this.x - 7, y + 1); ctx.lineTo(this.x, y - 9); ctx.lineTo(this.x + 7, y + 1); ctx.lineTo(this.x + 14, y - 4); ctx.lineTo(this.x + 14, y + 6); ctx.closePath(); ctx.stroke();
      } else if (this.fx === 'forge') {
        ctx.globalAlpha = 0.55 + 0.25 * Math.sin(this.t * 7);
        ctx.fillStyle = '#cfe6ff'; ctx.beginPath(); ctx.ellipse(this.x, this.y - 10, 5, 9 + Math.sin(this.t * 11) * 2, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }
  function applyWorld(game) {
    const s = S(game);
    if (!s || !s.ended) return;
    R.fx = (R.fx || []).filter((e) => !e.remove);
    if (!R.fx.length) {
      const W = game.world, sp = W.spawns;
      if (s.choice === 'kral') {
        const z = W.zones.town, cx = z.x + z.w / 2, cy = z.y + z.h / 2;
        for (const dx of [-70, 70]) { const at = freeNear(cx + dx, cy); R.fx.push(game.add(new WorldFx(at.x, at.y, 'banner'))); }
      } else if (s.choice === 'vadi') {
        const stn = stonePos(game); if (stn) R.fx.push(game.add(new WorldFx(stn.x, stn.y, 'crown')));
      } else if (s.choice === 'borin' && sp.blacksmith) R.fx.push(game.add(new WorldFx(sp.blacksmith.x + 25, sp.blacksmith.y + 2, 'forge')));
    }
    if (s.choice === 'kral') for (const e of game.entities) if (e.type === 'npc' && e.npcId === 'traveler') e.remove = true;   // Yolcu yoluna gitti
  }

  class Ctl extends LV.Entity {
    constructor() { super(0, 0, { r: 1, type: 'storyctl', kind: 'prop', team: 'neutral', solid: false, static: true, collideMode: 'none' }); }
    update(dt, game) { tickFinal(dt, game); }
    draw() {}
  }

  /* ---------------------------------------------------------------- Kral yolu kapısı */
  function justice(game) { return game.justice || { bounty: 0, rep: 0 }; }
  function canKral(game) {
    const j = justice(game), W = game.wanted;
    if (W && W.level > 0) return { ok: false, reason: 'wanted' };
    if (j.bounty > 0) return { ok: false, reason: 'bounty' };
    if (j.rep <= DONATE.gate) return { ok: false, reason: 'rep' };
    return { ok: true };
  }
  function donate(game) {
    const j = game.justice, p = game.player;
    if (!j || !p || j.rep > DONATE.gate || (p.gold || 0) < DONATE.cost) return false;
    p.gold -= DONATE.cost;
    j.rep = Math.min(DONATE.gate + 1, j.rep + DONATE.rep);
    audio('coin');
    toast(game, `Kraliyet sandığına ${DONATE.cost} altın bıraktın. İtibar: ${j.rep}`, 'good');
    return true;
  }
  /** Yüzbaşıyla konuşulacak hikâye konusu: 'choice' | 'final' (Kral yolu) | 'epi' (son sonrası, bir kez) | null */
  function captainTopic(game, s) {
    if (!s.choice && st(game, 'story_bedel') === 'active') return 'choice';
    if (s.choice === 'kral' && st(game, 'story_final') === 'active') return 'final';
    if (s.ended && !s.told.ep_cap && EPI.captain[s.choice]) return 'epi';
    return null;
  }
  const capWho = (g) => (g && !g.captain ? 'guard' : 'captain');   // konuşan: Varol mu, yerine bakan muhafız mı
  /** Yüzbaşı ölmüşse onun yerine bakan ilk muhafız (Kral yolu kapanmasın). */
  function captainOf(game) {
    let alt = null;
    for (const e of game.entities) {
      if (e.type !== 'guard' || e.dead || e.remove || e.reinforcement || e.leaving) continue;
      if (e.captain) return e;
      if (!alt) alt = e;
    }
    return alt;
  }

  /* ---------------------------------------------------------------- seçim */
  const PREVIEW = {
    vadi: "Taç Yıldız Taşı'na döner ve bir daha kimsenin başına konmaz. Vadi kendi yasasına kavuşur: köyler davalarını kendileri görür, taş geceleri yine yanar. Taşın gücünün bir kısmı sana geçer, büyün derinleşir. Kral'ın adamları bunu bir meydan okuma sayar; muhafızlar sana eskisi kadar sıcak bakmaz, yolları koruyacak bir ordu da gelmez.",
    kral: "Taç başkente gider. Vadiye kraliyet garnizonu yerleşir, yollar güvenli olur, vergi de onunla birlikte gelir. Kasaba seni kanunun yanında duran biri olarak anar; tüccarlar da muhafızlar da bunu unutmaz, kesene de yansır. Vadi kendi yasasını bir daha göremez. Sessiz Yolcu yoluna gider ve dönmez.",
    borin: "Taç bir daha birleşmez. Borin iki yarıyı eritip tek bir kılıca döver, yıldızın kalbi namluda yaşar. Elinde vadinin en iyi çeliği kalır ama efsane biter. Ne Kral'ın ne vadinin yasası olur; yasa, kılıcı taşıyanın vicdanına kalır. Yolcu da Yüzbaşı da bunu kolay kolay affetmez.",
  };
  const PATH = { vadi: "Vadi'nin yolu", kral: "Kral'ın yolu", borin: "Borin'in yolu" };
  const CONFIRM = {
    vadi: "[Kesin karar] Taç Yıldız Taşı'na dönecek.",
    kral: "[Kesin karar] Taç Kral'a gidecek.",
    borin: '[Kesin karar] Borin parçaları kılıca dövecek.',
  };
  function preview(game, c, back) {
    if (c === 'kral' && !canKral(game).ok) { back(); return; }
    LV.UI.showDialog({ speaker: WHO.weight.name, role: PATH[c] + ' · geri alınmaz', text: PREVIEW[c] + ' Kül Yeminlileri ise hangi yolu seçersen seç tacın peşine düşecek.', options: [
      { label: CONFIRM[c], action: () => choose(game, c) },
      { label: 'Biraz daha düşüneyim.', action: back },
    ] });
  }
  const AFTER = {
    vadi: ['traveler', "Öyleyse taş bekleyecek. Yalnız bir sorun var: bu sabah hanın kapısına bir ok çakılmıştı, ucunda bir avuç kül. \"Tacı gece Yıldız Taşı'na getir, yoksa Oakhaven yanar.\" Yeminliler. Gelsinler. Parçaları taşa sen götür, gece. Ben de orada olacağım."],
    kral: ['captain', "Doğru karar. Ama kafile başkentten gelene dek bir haftası var, kuzeydekilerin ise sabrı yok. Nöbetçiler sabah kapıda bir ok buldu, ucunda kül: \"Tacı gece Yıldız Taşı'na getir, yoksa Oakhaven yanar.\" Kasabayı ateşe vermelerine izin veremem. Gece taşa git, onları orada bitir. Parçalar o zamana dek sende kalsın."],
    borin: ['blacksmith', "Ha! Ocağı yakarım, sen yeter ki parçaları sağ getir. Bu sabah kapıma ok çakmışlar, bak: ucunda kül, yanında bir pusula. \"Tacı gece Yıldız Taşı'na getir, yoksa Oakhaven yanar.\" İt sürüsü. Git, gece taşın başında hesaplaş onlarla. Sonra gel, örs bekliyor."],
  };
  function choose(game, c) {
    const s = S(game), q3 = Q(game, 'story_bedel');
    if (!s || s.choice || CHOICES.indexOf(c) < 0 || !q3 || q3.state !== 'active') return false;
    if (c === 'kral' && !canKral(game).ok) return false;
    s.choice = c;
    q3.objectives[0].done = true;
    toast(game, 'Karar verildi: ' + PATH[c]);
    finish(game, 'story_bedel');
    accept(game, 'story_final');
    const a = AFTER[c];
    say(a[0], a[1], [{ label: '(Ayrıl)' }]);
    return true;
  }

  /* ---------------------------------------------------------------- diyaloglar */
  function back(label, fb) { return fb ? [{ label: label || '(Başka bir konu)', action: fb }] : []; }

  // ---- Sessiz Yolcu
  function travelerAcceptA(game) {
    accept(game, 'story_muhur');
    const camp = !leader(game);
    say('traveler', "Kara Doruk'un kemerine bak. " + (camp ? 'Kamp dağıldıysa toka kül arasında bir yerde kalmıştır, kül onu kimseye vermez. ' : '') +
      'Parçayı bulursan Borin\'e götür. O halkayı kimin dövdüğünü benden iyi bilir; ben demirden anlamam, yalnızca neyin eksik olduğunu bilirim.', [{ label: 'Kuzeye gidiyorum.' }]);
  }
  function travelerLoreA(game, fb) {
    say('traveler', "Altın kül olur, yıldız olmaz. Altmış yıl önce Tolun Bey'in salonu yandığında taç ocağa düştü ve ikiye çatladı. Bir yarısını Tolun'un yeminli adamları kaptı. Öbürünü başkaları sakladı. Yeminlilerin torunları bugün kuzeyde haydutluk ediyor; başlarındakine Kara Doruk diyorlar. Kemerinde garip bir toka taşırmış.", [
      { label: '[Kabul et] Tokayı bulurum.', action: () => travelerAcceptA(game) },
      ...back('(Başka bir konu)', fb),
      { label: 'Sonra konuşalım.' },
    ]);
  }
  function travelerExplain(game, fb) {
    say('traveler', "Üç kapı var. Ben tacın Yıldız Taşı'na dönmesini isterim; orada uyursa yasa kimsenin başında durmaz, vadinin toprağında kalır. Kasabanın yüzbaşısı onu Kral'a göndermek ister, bunu ona sormadan biliyorum. Borin her şeye demir gözüyle bakar, onun da bir fikri vardır. Yüzbaşının defterinde borcun varsa önce onu kapat; Varol adı lekeli birini dinlemez. Üçünü de dinle, sonra seç.", [
      { label: "[Vadi'nin yolu] Taç Yıldız Taşı'na dönsün.", action: () => preview(game, 'vadi', () => travelerExplain(game, fb)) },
      ...back('(Başka bir konu)', fb),
      { label: 'Ötekileri de dinleyeceğim.' },
    ]);
  }
  function travelerTurnInB(game, fb) {
    finish(game, 'story_mahzen');
    accept(game, 'story_bedel');
    say('traveler', "(Yolcu parçaya dokunmuyor, yalnızca bakıyor.) Bekçiler iyi saklamış. Altmış yıl taşın altında... Şimdi iki yarı da sende. Taç bir daha kimin olacak, buna sen karar vereceksin. Bekçiler tacı saklamayı bilirdi; kime verileceğini seçmek hiçbir zaman onların işi olmadı.", [
      { label: 'Ne yapmam gerek?', action: () => travelerExplain(game, fb) },
      { label: 'Bekçileri nereden biliyorsun?', action: () => say('traveler', "Bekçilerin sonuncusu benim, diyelim. Haritayı ben çizmedim ama okumayı bana öğrettiler. Bir de beklemeyi. O kadar uzun bekledim ki adım bile aklımdan çıktı.", [{ label: 'Ne yapmam gerek?', action: () => travelerExplain(game, fb) }]) },
    ]);
  }
  function talkTraveler(game, fb) {
    const s = S(game), a = st(game, 'story_muhur'), b = st(game, 'story_mahzen'), c = st(game, 'story_bedel');
    if (a === 'available') {
      say('traveler', '(Yolcu ocağın közünü bir dalla karıştırıyor.) Taş uyandı ama yarım uyandı. Bir şey eksik. Kaç gecedir rüyamda aynı halkayı görüyorum: kararmış, ikiye bölünmüş bir taç.', [
        { label: 'Taç mı? Küle dönmemiş miydi?', action: () => travelerLoreA(game, fb) },
        { label: '[Kabul et] Eksik parçayı bulurum.', action: () => travelerAcceptA(game) },
        ...back('(Başka bir konu)', fb),
        { label: 'Sonra konuşalım.' },
      ]);
      return true;
    }
    if (a === 'active' || a === 'ready') {
      say('traveler', a === 'ready' ? 'Avucundaki o soğukluk... Buldun. Bana değil, Borin\'e göster. Ocağın dilini o bilir.'
        : "Parça hâlâ kuzeyde. Kara Doruk'un düştüğü yere bak; " + (leader(game) ? 'tabii önce düşmesi gerek.' : 'kül yabancı eli sevmez ama seni tanır.'), [
        ...back('(Başka bir konu)', fb), { label: 'Yola devam.' }]);
      return true;
    }
    if (b === 'ready') {
      say('traveler', '(Yolcu başını kaldırıyor.) Taşın soğuğunu üstünde taşıyorsun. Göster bana.', [
        { label: '[Göster] Tacın öbür yarısı.', action: () => travelerTurnInB(game, fb) },
        ...back('(Başka bir konu)', fb),
      ]);
      return true;
    }
    if (b === 'active') {
      say('traveler', s.mapRead ? "Harita seni Batık Kapı'ya gönderdiyse taş orada tutuyordur. Taş taşa yaslanır, kapı öyle açılır."
        : "Mahzenin duvarları konuşur, okumayı bilene. Yıldız Mahzeni'nin en dibine in.", [...back('(Başka bir konu)', fb), { label: 'Yola devam.' }]);
      return true;
    }
    if ((c === 'available' || c === 'active') && !s.choice) {
      if (c === 'available') accept(game, 'story_bedel');
      travelerExplain(game, fb);
      return true;
    }
    if (st(game, 'story_final') === 'active' && s.choice === 'vadi') {
      say('traveler', "Gece taşın başında buluşuruz. Yeminliler önce gelir, hep öyle yaparlar. Taşın çevresinde bekçilerden kalma yağ fıçıları var; ateşin onları tanır. Bir de liderlerinin sırtındaki kül... o kül alevden korkar.", [...back('(Başka bir konu)', fb), { label: 'Gece görüşürüz.' }]);
      return true;
    }
    if (s.ended && !s.told.ep_traveler && EPI.traveler[s.choice]) {
      s.told.ep_traveler = 1;
      say('traveler', EPI.traveler[s.choice], [...back('(Başka bir konu)', fb), { label: 'Hoşça kal, Yolcu.' }]);
      return true;
    }
    return false;
  }
  /** Son sonrası birer kez söylenen sözler (her karakter kendi gözünden). */
  const EPI = {
    traveler: {
      vadi: 'Taş artık geceleri kendi kendine yanıyor. Dikilitaşlar da. Çocuklar harabelere çıkıp ışığın altında oyun oynuyor; kimse onları kovmuyor. Bekçilerin istediği buydu galiba, ben bile bilmiyordum.',
      borin: "Taç bitti. Taş yine de yanıyor; belki ondan bir şey hiç gitmeyecek. Borin'in kılıcını gördüm. Güzel iş. Dikkatli taşı onu.",
    },
    blacksmith: {
      kral: 'Duydum, Kral\'ın adamlarına vermişsin. Sancaklar güzel duruyor. Vergiler gelince ne kadar güzel kalacak, göreceğiz.',
      vadi: 'Harabeler geceleri ışıl ışıl. Kömürüm de daha parlak yanıyor. Belki o kapüşonlu haklıydı, kim bilir.',
      borin: 'Kılıç nasıl? Ses ediyor mu? Etmiyorsa iyi. İyi çelik susar.',
    },
    captain: {
      kral: 'Sancakları gördün mü? Kafilenin dönüşü başkentte konuşuluyor. Adın da. Defterde artık kara not yok, yalnızca mühür var.',
      vadi: 'Başkente rapor yazdım. Bir taşın içine taç gömüldü dedim, güldüler. Ben gülmedim. Yine de bil: Kral bunu unutmaz.',
      borin: "Kral'ın malı bir ocakta eritildi. Bunu deftere nasıl yazacağımı bilmiyorum. Seni de.",
    },
  };

  // ---- Demirci Borin
  function borinFire(game, fb) {
    say('blacksmith', "Dedem anlatırdı. Kral'ın elçisi geldi, tacı istedi; vadi kraliyet defterine yazılsın, yasa başkentten gelsin diye. Tolun Bey vermedi. O gece salon yandı. Kimin yaktığı hâlâ kavga konusu: muhafızlar Tolun'un adamları yaktı der, kuzeydekiler Kral'ın meşaleleri. Dedem yalnızca şunu gördü: taç ocağa düştü, çatladı, ikiye ayrıldı. Bir yarısını yeminliler kaptı. Öbürünü kapüşonlu birileri harabelere doğru götürdü.", [
      { label: 'Öbür yarısı harabelerde mi?', action: () => borinTurnInA(game, fb) },
    ]);
  }
  function borinTurnInA(game, fb) {
    finish(game, 'story_muhur');
    accept(game, 'story_mahzen');
    say('blacksmith', "Kapüşonlu dedimse... Han'daki ahbabına benziyorlardı. Neyse. Harabelerin altında bir mahzen var, kuzeydeki taş odaların en derini. Yıldızcılar oraya bir şey gömdüyse yerini de taşa kazımışlardır, öyle huyları var. Al şu keseyi, yol parası. Bulursan önce bana göster. Yok, önce Yolcu'ya göster. İkimize de göster işte.", [{ label: 'Mahzene iniyorum.' }]);
  }
  function talkBorin(game, fb) {
    const s = S(game), a = st(game, 'story_muhur'), b = st(game, 'story_mahzen'), c = st(game, 'story_bedel');
    if (a === 'ready') {
      say('blacksmith', '(Borin parçayı alıp örsün ışığına tutuyor. Uzun süre susuyor.) Bu damga... dedemin ustasının damgası. Oakhaven ocağı. Dedem çırakken bu halkayı o örste dövmüşler, yıldızın kalbini ortasına gömmüşler. Masal sanırdım, evlat. Şimdi masal elimde ağırlık yapıyor.', [
        { label: "Tolun Bey'in salonunda ne oldu?", action: () => borinFire(game, fb) },
        { label: 'Öbür yarısı nerede olabilir?', action: () => borinTurnInA(game, fb) },
        ...back('(Başka bir konu)', fb),
      ]);
      return true;
    }
    if (b === 'available') {
      say('blacksmith', "Mahzen işini unutmadın, değil mi? Harabelerin altındaki en derin oda. Yıldızcılar oraya bir şey gömdüyse yerini de taşa kazımışlardır.", [
        { label: '[Kabul et] Mahzene ineceğim.', action: () => { accept(game, 'story_mahzen'); } },
        ...back('(Başka bir konu)', fb),
      ]);
      return true;
    }
    if (c === 'active' && !s.choice) {
      say('blacksmith', "Taç mı? Bak, ben demirciyim. Altmış yıl önce bir taç yüzünden koca salon yandı, yarım vadi kül oldu. O yıldız kalbi hangi başa konduysa yangın çağırdı. Bana bırak: iki yarıyı eritirim, bir kılıç yaparım. Kılıç kimseye hükmetmez, keser ve korur. Kasaba da hangi yasayla yaşayacağına kendi karar verir.", [
        { label: "[Borin'in yolu] Parçaları kılıca döv.", action: () => preview(game, 'borin', () => talkBorin(game, fb)) },
        ...back('(Başka bir konu)', fb),
        { label: 'Düşüneceğim, usta.' },
      ]);
      return true;
    }
    if (st(game, 'story_final') === 'active' && s.choice === 'borin') {
      say('blacksmith', 'Gece, taş, yeminliler. Liderlerinin sırtında kül var derler, kılıç işlemez. Ateş işler ama. Bir fıçı da işler, kafasına atarsan. Sağ dön, örs seni bekliyor.', [...back('(Başka bir konu)', fb), { label: 'Döneceğim, usta.' }]);
      return true;
    }
    if (s.ended && !s.told.ep_blacksmith && EPI.blacksmith[s.choice]) {
      s.told.ep_blacksmith = 1;
      say('blacksmith', EPI.blacksmith[s.choice], [...back('(Başka bir konu)', fb), { label: 'Kendine iyi bak, usta.' }]);
      return true;
    }
    return false;
  }

  // ---- Yüzbaşı Varol (Wanted.talk üzerinden)
  function captainFire(game, g) {
    say(capWho(g), "Kayıtlara göre Tolun'un adamları. Tacı teslim etmektense salonu yakmayı seçmişler. Kuzeydekiler başka türlü anlatır, bilirim. Ben kayıtlara bakarım. Kayıt olmazsa elimde ne kalır?", [
      { label: 'Anladım.', action: () => talkCaptain(game, g) },
    ]);
  }
  function talkCaptain(game, g) {
    const s = S(game), k = canKral(game), j = justice(game), p = game.player;
    const cap = !g || g.captain;
    let text = (cap ? '(Yüzbaşı bir defteri kapatıyor.)' : '(Muhafız, ölen yüzbaşının defterini açıyor.)') + " Han'daki kapüşonlunun sana ne anlattığını tahmin edebiliyorum. Ben kısa keseyim: o taç Kral'ın malıdır, altmış yıl önce de öyleydi. Vadide yasa yok diye insanlar yolda soyuluyor. Tacı bana ver, başkente gitsin. Karşılığında vadiye asker gelir, sana da Kral'ın beratı.";
    const opts = [];
    if (k.ok) opts.push({ label: "[Kral'ın yolu] Taç başkente gitsin.", action: () => preview(game, 'kral', () => talkCaptain(game, g)) });
    else {
      text += ' Ama defterde adının yanında hâlâ kara bir not var. Kral, adı lekeli birinden hediye almaz.';
      if (k.reason === 'rep') {
        const gold = (p && p.gold) || 0;
        opts.push(gold >= DONATE.cost ? { label: `[Bağış] Kraliyet sandığına ${DONATE.cost} altın bırak (itibar +${DONATE.rep})`, action: () => { donate(game); talkCaptain(game, g); } }
          : { label: `[Bağış] ${DONATE.cost} altın gerek; kesen yetmiyor`, action: () => talkCaptain(game, g) });
        text += ` (İtibar: ${j.rep}; Kral'ın yolu için −${-DONATE.gate - 1} ya da üstü gerekir.)`;
      }
    }
    opts.push({ label: "Tolun Bey'in salonunu kim yaktı?", action: () => captainFire(game, g) });
    opts.push({ label: cap ? 'Düşüneceğim, yüzbaşı.' : 'Düşüneceğim.' });
    return !!s && say(capWho(g), text, opts);
  }

  /* ---------------------------------------------------------------- kayıt */
  function save(game) { return JSON.parse(JSON.stringify(S(game))); }
  function load(game, d) {
    const s = fresh();
    if (d) {
      s.shards.a = d.shards && d.shards.a ? 1 : 0;
      s.shards.b = d.shards && d.shards.b ? 1 : 0;
      s.spent = d.spent ? 1 : 0;
      s.mapRead = d.mapRead ? 1 : 0;
      s.choice = CHOICES.indexOf(d.choice) >= 0 ? d.choice : null;
      for (const id of IDS) if (d.paid && d.paid[id]) s.paid[id] = 1;
      if (d.leaderPos && isFinite(d.leaderPos.x) && isFinite(d.leaderPos.y)) s.leaderPos = { x: +d.leaderPos.x, y: +d.leaderPos.y };
      if (d.told) s.told = Object.assign({}, d.told);
      if (d.paid && d.paid.ending) s.paid.ending = 1;
      s.reached = d.reached ? 1 : 0;
      s.ended = d.ended && s.choice ? 1 : 0;
    }
    if (R.fight) abortFight(game, null);                // dövüş kaydedilmez: yükleme her zaman temiz başlar
    game.story = s;
    // final D6: quests bölümü (order 40) refresh'i boş durumla parçayı kamp başlangıcında kurmuş olabilir → ceset yerinde yeniden kurulsun
    if (R.a && !s.shards.a) { R.a.remove = true; R.a = null; }
    // quests bölümü (order 40) yüklenirken boş hikâye durumu seçimsiz bitişi geri açmış olabilir
    const q3 = Q(game, 'story_bedel');
    if (s.choice && q3 && q3.state === 'active') { q3.state = 'done'; for (const o of q3.objectives) o.done = true; }
    refresh(game);
    applyWorld(game);
  }

  /* ---------------------------------------------------------------- API */
  const Story = {
    IDS, XP, GOLD, ITEM, CHOICES, DONATE, Relic,

    init(game) {
      game.story = fresh();
      R.a = R.b = R.map = null;
      const list = game.quests.list;
      for (const q of defs()) if (!list.some((x) => x.id === q.id)) list.push(q);
      if (LV.Save && LV.Save.register) LV.Save.register('story', { save, load }, 41);
      game.events.on('kill', (d) => {
        const t = d && d.target, s = S(game);
        if (t && t.type === 'banditLeader' && s && !s.shards.a) s.leaderPos = { x: t.x, y: t.y };
      });
    },

    populate(game) {
      const spots = relicSpots(game);
      if (!spots) return;
      R.map = game.add(new Relic(spots.map.x, spots.map.y, 'map'));
      R.b = game.add(new Relic(spots.b.x, spots.b.y, 'b'));
      R.a = null; R.fight = null; R.fx = []; R.props = [];
      R.ctl = game.add(new Ctl());
    },

    /** Hikâyeyi başa sarar (test/yeni oyun): durum, görevler, dünya nesneleri. */
    reset(game) {
      abortFight(game, null);
      for (const k of ['a', 'b', 'map', 'ctl']) if (R[k]) R[k].remove = true;
      for (const e of (R.fx || []).concat(R.props || [])) if (e) e.remove = true;
      if (!game.entities.some((e) => e.type === 'npc' && e.npcId === 'traveler' && !e.remove) && LV.QuestNPC && game.world.spawns.traveler) {
        game.add(new LV.QuestNPC(game.world.spawns.traveler.x, game.world.spawns.traveler.y, 'traveler'));   // Kral sonunda giden Yolcu geri
      }
      game.story = fresh();
      for (const d of defs()) { const q = Q(game, d.id); if (q) Object.assign(q, { state: 'locked', giver: d.giver, giverName: d.giverName, target: null, objectives: d.objectives }); }
      Story.populate(game);
      syncItems(game);
    },

    refresh,
    sync: syncItems,

    /** NPC diyaloğunu hikâye adımı varsa devralır; fb = normal diyalog. */
    talk(game, npcId, fb) {
      if (!S(game) || !LV.UI || !LV.UI.showDialog) return false;
      if (npcId === 'traveler') return talkTraveler(game, fb);
      if (npcId === 'blacksmith') return talkBorin(game, fb);
      return false;
    },
    /** Yüzbaşının etiketi: seçim aşamasında, aranma/borç yokken. */
    guardLabel(game, g) {
      const s = S(game), k = s && captainTopic(game, s);
      const nm = g && !g.captain ? 'Muhafız' : 'Yüzbaşı Varol';
      return k && captainOf(game) === g ? (k === 'epi' ? 'Konuş: ' + nm : 'Konuş: ' + nm + ' (taç)') : null;
    },
    captainTalk(game, g) {
      const s = S(game), k = s && captainTopic(game, s);
      if (!k || captainOf(game) !== g) return false;
      if (k === 'choice') return talkCaptain(game, g);
      if (k === 'final') return say(capWho(g), "Taşın başında, gece. Benim adamlarım kasabayı tutar; sen onları orada durdur. Liderlerini gördüm bir kere: sırtındaki kül kılıcı yutuyor. Fıçı patlat, ateş at, ne bulursan.", [{ label: g.captain ? 'Anlaşıldı, yüzbaşı.' : 'Anlaşıldı.' }]);
      s.told.ep_cap = 1;
      return say(capWho(g), EPI.captain[s.choice], [{ label: '(Ayrıl)' }]);
    },
    canKral, donate, choose, captainOf,
    AshSworn, ASH, ENDING, WAVES, FIGHT,
    fight: () => R.fight,
    tick: tickFinal,
    refs: () => R,
    state: (game) => S(game || LV.game),
  };

  LV.Story = Story;
})();

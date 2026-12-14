/* Envanter ve ekonomi (LV.Inventory): eşya kataloğu, heybe, kuşanma, tüketilebilirler,
   Borin'in demirhanesi ve Kızıl Han tezgâhı (alım/satım), handa dinlenme, ganimet sandıkları, haydut ganimeti.
   - Donanım etkileri yalnızca player.mods üzerinden işler (LV.Progression.addModSource) — yeteneklerle aynı yol.
   - Kayıt: 'inventory' bölümü (order 36). Eski kayıtlarda yoksa başlangıç heybesi verilir.
   - Yerdeki ganimet keseleri, yerdeki altın gibi kayda girmez. */
(function () {
  'use strict';
  const U = LV.U, TAU = Math.PI * 2;

  /* =====================================================================
     Katalog. stats yalnızca çarpan/direnç anahtarlarıdır (CONTRACT → mods).
     ===================================================================== */
  const CAT = { weapon: 'Silahlar', gear: 'Zırh & Tılsım', use: 'Tüketilebilir', loot: 'Değerli' };
  const ITEMS = {
    // --- silahlar
    gezgin_kilici: { name: 'Gezgin Kılıcı', cat: 'weapon', slot: 'weapon', price: 30, icon: 'sword', col: '#cfd3da',
      desc: 'Seninle bu vadiye gelen kılıç. Ne hızlı ne ağır; dengesiyle güvenilir.', stats: {} },
    haydut_pala: { name: 'Haydut Palası', cat: 'weapon', slot: 'weapon', price: 110, icon: 'sabre', col: '#b9a27a',
      desc: 'Kavisli, hafif, bakımsız. Erişimi kısa ama ardı ardına iner.',
      stats: { sword: 1.0, attackCd: 0.85, range: 0.9, attackSt: 0.85, parryWin: 1.25 } },
    uzun_kilic: { name: 'Demirci Uzun Kılıcı', cat: 'weapon', slot: 'weapon', price: 120, minLevel: 2, icon: 'long', col: '#e6e9ef',
      desc: 'Borin\'in örsünden çıkma. Uzun namlu, ağır vuruş; savuruşu biraz yavaş.',
      stats: { sword: 1.3, attackCd: 1.05, range: 1.18, attackSt: 1.1, blockCost: 0.9 } },
    savas_baltasi: { name: 'Savaş Baltası', cat: 'weapon', slot: 'weapon', price: 230, minLevel: 4, icon: 'axe', col: '#9aa0aa',
      desc: 'Kalkanı da kemiği de aynı kolaylıkla yarar. Her savuruş nefes ister.',
      stats: { sword: 1.75, attackCd: 1.3, arc: 1.15, knock: 1.5, attackSt: 1.4, parryWin: 0.75, riposte: 1.15 } },
    kor_disi: { name: 'Kor Dişi', cat: 'weapon', slot: 'weapon', price: 220, unique: true, icon: 'ember', col: '#ff8a3a',
      desc: 'Namlusunda söndürülemeyen bir kor yaşıyor. Değdiği düşmanı tutuşturur.',
      stats: { sword: 1.15, burnOnHit: 2.2 } },
    // --- zırhlar
    deri_yelek: { name: 'Deri Yelek', cat: 'gear', slot: 'armor', price: 60, icon: 'vest', col: '#8a5a32',
      desc: 'Kalın, yağlanmış deri. Hareketini kısıtlamadan sıyrıkları tutar.',
      stats: { resist: { slash: 0.12, impact: 0.12, arrow: 0.1 } } },
    zincir_zirh: { name: 'Zincir Zırh', cat: 'gear', slot: 'armor', price: 160, minLevel: 3, icon: 'mail', col: '#aab2bd',
      desc: 'Sık örülmüş demir halkalar. Kesiği ve darbeyi yutar; ağırlığı adımına biner.',
      stats: { resist: { slash: 0.28, impact: 0.22, trample: 0.2, blast: 0.1, arrow: 0.2 }, moveSpeed: 0.93, dashSt: 1.15, blockCost: 0.85 } },
    kul_ortusu: { name: 'Kül Örtüsü', cat: 'gear', slot: 'armor', price: 140, unique: true, icon: 'cloak', col: '#5b5560',
      desc: 'Yangından sağ çıkmış bir rahibin pelerini. Alevi tanır, büyüyü besler.',
      stats: { resist: { fire: 0.4, slash: 0.06 }, manaRegen: 1.2 } },
    // --- tılsımlar
    yildiz_kiymigi: { name: 'Yıldız Kıymığı', cat: 'gear', slot: 'charm', price: 160, unique: true, icon: 'star', col: '#9ff3ff',
      desc: 'Yıldız Taşı\'ndan kopmuş soğuk bir parça. Avucunda nabız gibi atar.',
      stats: { manaRegen: 1.5, firePower: 1.1 } },
    tuccar_muhru: { name: 'Tüccar Mührü', cat: 'gear', slot: 'charm', price: 80, icon: 'seal', col: '#e8c15a',
      desc: 'Lonca mührü taşıyanla pazarlık uzun sürmez. Haydut kesesinden de sandıktan da daha çok altın çıkar.',
      stats: { goldFind: 1.25, sellBonus: 1.2 } },
    muhafiz_pelerini: { name: 'Muhafız Pelerini', cat: 'gear', slot: 'charm', price: 70, unique: true, icon: 'cloak', col: '#7a1d1d',
      desc: "Deniz'in nöbet pelerini. Kalın yün, omzunda iki ok deliği yamalı.",
      stats: { resist: { arrow: 0.15, slash: 0.04 } } },
    avci_tilsimi: { name: 'Avcı Tılsımı', cat: 'gear', slot: 'charm', price: 90, icon: 'tooth', col: '#e9e0c8',
      desc: 'Kurt dişinden kolye. Nefesin çabuk toplanır, adımın hafifler.',
      stats: { staminaRegen: 1.3, moveSpeed: 1.05 } },
    // --- tüketilebilir
    merhem: { name: 'Şifalı Merhem', cat: 'use', price: 20, icon: 'jar', col: '#7cc46a', heal: 40,
      desc: 'Kekik ve çam reçinesi. Yaraya sürülür, sızı çabuk geçer. (+40 can)' },
    iksir: { name: 'Büyük Şifa İksiri', cat: 'use', price: 55, icon: 'flask', col: '#e0453a', heal: 100,
      desc: 'Koyu kırmızı, acı. Yutar yutmaz damarlarında sıcaklık dolaşır. (+100 can)' },
    mana_ozu: { name: 'Mana Özü', cat: 'use', price: 28, icon: 'flask', col: '#4d8fff', mana: 60,
      desc: 'Gece toplanmış çiğden damıtılır. (+60 mana)' },
    azik: { name: 'Yol Azığı', cat: 'use', price: 12, icon: 'bread', col: '#c99a55', regen: 2.5, regenT: 16, stamina: 30,
      desc: 'Kara ekmek, peynir, bir avuç kuru üzüm. Yavaş ama tok tutar. (16 saniyede +40 can; anında +30 dayanıklılık)' },
    av_eti: { name: 'Av Eti', cat: 'use', price: 10, icon: 'meat', col: '#b5523d', regen: 2, regenT: 15,
      desc: 'Geyik ya da domuzdan kesilmiş taze et. Ateşte pişirip yiyince yavaş yavaş güç verir. (15 saniyede +30 can)' },
    // --- değerli
    haydut_muhru: { name: 'Haydut Mührü', cat: 'loot', price: 18, icon: 'coinseal', col: '#a0522d',
      desc: 'Kampın kanlı damgası. Tüccarlar alır ama aynı gün çok getirirsen fiyatı kırarlar.' },
    kehribar: { name: 'Kehribar', cat: 'loot', price: 60, icon: 'gem', col: '#f0a830',
      desc: 'İçinde binlerce yıllık bir sinek uyuyor.' },
    gumus_kadeh: { name: 'Gümüş Kadeh', cat: 'loot', price: 45, icon: 'cup', col: '#d9dde4',
      desc: 'Kenarında silik bir arma. Biri bunu özlüyordur.' },
    // --- av ganimeti (P1.4, LV.Wildlife)
    kurt_postu: { name: 'Kurt Postu', cat: 'loot', price: 16, icon: 'pelt', col: '#8d8780',
      desc: 'Kalın, gri kış postu. Kurt ateşle ölürse post da yanar.' },
    domuz_disi: { name: 'Yaban Domuzu Dişi', cat: 'loot', price: 10, icon: 'tusk', col: '#efe6cf',
      desc: 'Kıvrık, sarı bir azı. Köylüler kapı eşiğine nazarlık diye çakar.' },
    geyik_boynuzu: { name: 'Geyik Boynuzu', cat: 'loot', price: 22, icon: 'antler', col: '#c9a878',
      desc: 'Yalnızca erkek geyikte bulunur. Bıçak sapı ustaları iyi para verir.' },
    kadim_yazit: { name: 'Kadim Yazıt Parçası', cat: 'loot', price: 50, icon: 'scroll', col: '#d8c79a',
      desc: '"...taç değil, onu taşıyan adımlar..." Gerisi kırık.' },
    kronikci_muhru: { name: 'Kronikçi Mührü', cat: 'gear', slot: 'charm', price: 90, unique: true, icon: 'seal', col: '#8fa8c8',
      stats: { manaRegen: 1.25 },
      desc: 'Vadinin eski kronikçilerinin bal mumu mührü. Takılıyken yeni keşiflerden %25 fazla deneyim kazanırsın.' },
    not_defteri: { name: 'Not Defteri', cat: 'loot', price: 0, quest: true, unique: true, read: true, icon: 'scroll', col: '#c9b48a',
      desc: 'Vadide bulduğun notları buraya yazıyorsun. Kenarları yağmurdan dalgalanmış.' },
    // --- görev eşyaları (P3.9, LV.Story yönetir: satılmaz, kullanılmaz, sayısı hikâye durumundan eşitlenir)
    tac_kara: { name: 'Kararmış Taç Parçası', cat: 'loot', price: 0, quest: true, unique: true, icon: 'crown', col: '#7a6440',
      desc: 'Yarım bir taç halkası, isten kararmış. İç yüzünde Oakhaven ocağının eski damgası seçiliyor. Kara Doruk bunu kemer tokası diye takmış.' },
    tac_yildiz: { name: 'Yıldızlı Taç Parçası', cat: 'loot', price: 0, quest: true, unique: true, icon: 'crown', col: '#bfeaff',
      desc: 'Tacın öbür yarısı. Altmış yıl taşın altında yatmış, hâlâ soğuk. Yıldız Taşı\'na yaklaşınca avucunda titriyor.' },
    // --- hikâye sonu ödülleri (P3.9; her biri yalnız kendi sonunda, bir kez)
    kraliyet_berati: { name: 'Kraliyet Beratı', cat: 'gear', slot: 'charm', price: 200, unique: true, icon: 'seal', col: '#d8b04a',
      desc: 'Kral\'ın mührü üstte, adın altta. Tüccar da muhafız da önce mühre bakar, sonra yüzüne.',
      stats: { goldFind: 1.2, sellBonus: 1.15, staminaRegen: 1.15, resist: { arrow: 0.1 } } },
    tac_halkasi: { name: 'Taç Halkası', cat: 'gear', slot: 'charm', price: 200, unique: true, icon: 'star', col: '#bff4ff',
      desc: 'Taş tacı yuttuğunda avucunda kalan ince ışık halkası. Büyüyü besler, ateşi derinleştirir.',
      stats: { manaRegen: 1.4, firePower: 1.15 } },
    kul_ve_tac: { name: 'Kül ve Taç', cat: 'weapon', slot: 'weapon', price: 200, unique: true, icon: 'ember', col: '#d9ecff',
      desc: 'Borin\'in iki taç yarısından dövdüğü kılıç. Namlusunda yıldızın kalbi atar; değdiği yeri kısa bir süre tutuşturur.',
      stats: { sword: 1.4, attackCd: 1.0, range: 1.1, parryWin: 1.1, burnOnHit: 1.5 } },
  };
  const ORDER = Object.keys(ITEMS);
  for (const id of ORDER) ITEMS[id].id = id;

  const SELL_RATE = { weapon: 0.4, gear: 0.4, use: 0.4, loot: 1 };
  const POTION_CD = 3;   // iksir zinciriyle dövüşü önemsizleştirmesin
  const ROOM_COST = 25, HEARTH_COST = 10, RESTED_TIME = 240;
  const CHEST_XP = 20;
  const START = { items: { gezgin_kilici: 1, merhem: 2 }, equip: { weapon: 'gezgin_kilici', armor: null, charm: null } };

  const SHOPS = {
    borin: { name: 'Borin\'in Demirhanesi', owner: 'Demirci Borin', greet: 'Örsün başında her şeyin bir fiyatı var, evlat. Bak, seç, ödeyemezsen dokunma.',
      base: { uzun_kilic: 1, savas_baltasi: 1, deri_yelek: 1, zincir_zirh: 1, merhem: 2 }, restock: ['merhem'] },
    inn: { name: 'Kızıl Han Tezgâhı', owner: 'Hancı Mera', greet: 'Erzak, ilaç, bir de yolda işe yarar ufak tefek. Pazarlık yok, şarap var.',
      base: { merhem: 4, iksir: 2, mana_ozu: 3, azik: 6, avci_tilsimi: 1, tuccar_muhru: 1 }, restock: ['merhem', 'iksir', 'mana_ozu', 'azik'] },
  };

  /** Bir haydut öldüğünde: %35 ihtimalle bu tablodan bir ganimet kesesi düşer. */
  const BANDIT_LOOT = [['merhem', 45], ['haydut_muhru', 40], ['mana_ozu', 15]];

  /* Sandıklar: yer = dünya verisinden çıpa (findFree ile yürünebilir karoya oturur). */
  const CHESTS = [
    { id: 'cayir', name: 'Terk Edilmiş Sandık', gold: 25, items: { merhem: 2, azik: 2 },
      at: (w) => ({ x: w.zones.town.x - 5 * 32, y: w.zones.town.y + w.zones.town.h * 0.55 }) },
    { id: 'kamp', name: 'Haydut Sandığı', gold: 70, items: { haydut_pala: 1, kehribar: 1 },
      at: (w) => ({ x: w.spawns.banditLeader.x + 56, y: w.spawns.banditLeader.y - 40 }),
      lock: (g) => (g.entities.some((e) => e.type === 'banditLeader' && !e.dead && !e.remove) ? 'Kilidin anahtarı haydut liderinin kemerinde.' : null) },
    { id: 'harabe', name: 'Mühürlü Sandık', gold: 60, items: { yildiz_kiymigi: 1, kadim_yazit: 1 },
      at: (w) => ({ x: w.spawns.starStone.x, y: w.spawns.starStone.y + 130 }),
      lock: (g) => (g.quests && g.quests.awakened ? null : 'Kapağındaki yıldız oymaları sönük. Taş uyanmadan açılmayacak.') },
    { id: 'nehir', name: 'Kıyıya Vurmuş Sandık', gold: 40, items: { kul_ortusu: 1, gumus_kadeh: 1 },
      at: (w) => { const tx = 14; return { x: tx * 32, y: ((w.riverYc ? w.riverYc[tx] + w.riverHw[tx] + 2.5 : 100)) * 32 }; } },
    { id: 'kaya', name: 'Kayanın Altındaki Sandık', gold: 50, items: { kor_disi: 1, mana_ozu: 1 }, rock: true,
      at: (w) => ({ x: w.w * 32 * 0.5, y: 24 * 32 }) },
    // Harabe bulmaca hazineleri (P2.4): oda kapısı açılmadan erişilemez; kilit ek güvence (tek açılış Inventory'de kayıtlı)
    { id: 'kor', name: 'Isıdan Kararmış Sandık', gold: 50, items: { merhem: 2, kor_disi: 1 },
      at: (w) => w.spawns.puzzles && w.spawns.puzzles.kor.chest,
      lock: (g) => (LV.Puzzles && !LV.Puzzles.solved(g, 'kor') ? 'Kapak taşa kaynamış gibi.' : null) },
    { id: 'batik', name: 'Batık Odanın Sandığı', gold: 60, items: { mana_ozu: 1, kehribar: 1 },
      at: (w) => w.spawns.puzzles && w.spawns.puzzles.batik.chest,
      lock: (g) => (LV.Puzzles && !LV.Puzzles.solved(g, 'batik') ? 'Kapak taşa kaynamış gibi.' : null) },
    { id: 'mahzen', name: 'Yıldız Mahzeni Sandığı', gold: 80, items: { yildiz_kiymigi: 1, gumus_kadeh: 1 },
      at: (w) => w.spawns.puzzles && w.spawns.puzzles.mahzen.chest,
      lock: (g) => (LV.Puzzles && !LV.Puzzles.solved(g, 'mahzen') ? 'Kapak taşa kaynamış gibi.' : null) },
  ];

  let G = null;
  const st = { potCd: 0, regenT: 0, regenRate: 0, chests: [], keeper: null, built: false, sel: null, selSide: 'mine', tab: 'all', mode: 'inv', shop: null, back: 'play' };

  function emit(name, data) { if (G && G.events) G.events.emit(name, data); }
  function toast(text, kind) { emit('toast', { text, kind: kind || 'info' }); }
  function audio(n, o) { if (LV.Audio && LV.Audio.play) LV.Audio.play(n, o); }
  function inv() { return G.inventory; }
  function count(id) { return inv().items[id] || 0; }
  function add(id, n) { if (!ITEMS[id]) return; const I = inv(); I.items[id] = (I.items[id] || 0) + (n || 1); }
  function take(id, n) {
    const I = inv(), c = I.items[id] || 0;
    n = n || 1;
    if (c < n) return false;
    if (c === n) delete I.items[id]; else I.items[id] = c - n;
    return true;
  }
  function level() { return (G.progress && G.progress.level) || 1; }
  function fresh() {
    return { items: Object.assign({}, START.items), equip: Object.assign({}, START.equip), chests: {}, stock: {}, stockDay: 0, rested: 0, sold: {} };
  }

  /* ---------------- fiyat ---------------- */
  function repMul(sell) { return LV.Wanted && LV.Wanted.priceMul ? LV.Wanted.priceMul(G, sell) : 1; }   // itibar ±%10 (P2.3)
  function buyPrice(id) { return Math.max(1, Math.round(ITEMS[id].price * repMul(false))); }
  function sellPrice(id) {
    const it = ITEMS[id], m = G.player && G.player.mods;
    // pazar doygunluğu: aynı gün aynı ganimetten çok satılırsa fiyat düşer (av/haydut kasmasını sınırlar)
    const glut = it.cat === 'loot' ? Math.max(0.3, 1 - 0.18 * ((inv().sold && inv().sold[id]) || 0)) : 1;
    return Math.max(1, Math.floor(it.price * SELL_RATE[it.cat] * glut * ((m && m.sellBonus) || 1) * repMul(true)));
  }

  /* ---------------- donanım → mods ---------------- */
  function modSource(game, m) {
    const I = game.inventory;
    if (!I) return;
    for (const slot of ['weapon', 'armor', 'charm']) {
      const it = ITEMS[I.equip[slot]];
      if (!it || !it.stats) continue;
      for (const k in it.stats) {
        const v = it.stats[k];
        if (k === 'resist') { for (const r in v) m.resist[r] = Math.min(0.75, (m.resist[r] || 0) + v[r]); }
        else if (k === 'burnOnHit') m.burnOnHit = Math.max(m.burnOnHit || 0, v);
        else if (typeof m[k] === 'number') m[k] *= v;
      }
    }
    if (I.rested > 0) { m.staminaRegen *= 1.3; m.manaRegen *= 1.3; }
  }
  function recalc() { if (LV.Progression && LV.Progression.recalc) LV.Progression.recalc(G); }

  function canEquip(id) {
    const it = ITEMS[id];
    if (!it || !it.slot) return { ok: false, reason: 'Bu kuşanılmaz.' };
    if (!count(id)) return { ok: false, reason: 'Heybende yok.' };
    if (it.minLevel && level() < it.minLevel) return { ok: false, reason: `Seviye ${it.minLevel} gerekli.` };
    return { ok: true };
  }
  function equip(id) {
    const c = canEquip(id);
    if (!c.ok) { toast(c.reason, 'bad'); return false; }
    const it = ITEMS[id];
    inv().equip[it.slot] = id;
    recalc();
    audio('ui');
    emit('equip', { slot: it.slot, id });
    return true;
  }
  function unequip(slot) {
    const I = inv();
    if (!I.equip[slot]) return false;
    if (slot === 'weapon') { toast('Silahsız yürümek bu vadide akıl kârı değil.', 'bad'); return false; }
    I.equip[slot] = null;
    recalc();
    emit('equip', { slot, id: null });
    return true;
  }
  function isEquipped(id) { const E = inv().equip; return E.weapon === id || E.armor === id || E.charm === id; }

  /* ---------------- tüketilebilir ---------------- */
  function use(id) {
    const it = ITEMS[id], p = G.player;
    if (!it || it.cat !== 'use' || !p || p.dead) return false;
    if (!count(id)) return false;
    if ((it.heal || it.mana) && st.potCd > 0) return false;
    if (it.heal && p.hp >= p.maxHp && !it.mana) { toast('Canın zaten dolu.', 'info'); return false; }
    if (it.mana && !it.heal && p.mana >= p.maxMana) { toast('Manan zaten dolu.', 'info'); return false; }
    if (it.regen && st.regenT > 0) { toast('Az önce yedin; mide de dinlenmek ister.', 'info'); return false; }
    take(id, 1);
    if (it.heal) {
      const h = Math.min(it.heal, p.maxHp - p.hp); p.hp += h;
      if (G.particles) { LV.Particles.text(G, p.x, p.y - 26, '+' + Math.round(h), '#8fe08a', 15); LV.Particles.burst(G, p.x, p.y - 6, 14, { color: '#9be88a', glow: true, speed: 90, life: 0.6, size: 2 }); }
    }
    if (it.mana) {
      const v = Math.min(it.mana, p.maxMana - p.mana); p.mana += v;
      if (G.particles) LV.Particles.text(G, p.x, p.y - 26, '+' + Math.round(v) + ' mana', '#8fc0ff', 14);
    }
    if (it.regen) { st.regenT = it.regenT; st.regenRate = it.regen; }
    if (it.stamina) p.stamina = Math.min(p.maxStamina, p.stamina + it.stamina);
    if (it.heal || it.mana) st.potCd = POTION_CD;
    audio('ui');
    emit('use', { id });
    syncHud();
    return true;
  }
  /** '3': eksik cana en uygun şifa (az eksikse merhem, çok eksikse iksir), '4': mana özü */
  function quickHeal() {
    const p = G.player, miss = p.maxHp - p.hp;
    if (miss <= 0) return false;
    const order = miss > 80 ? ['iksir', 'merhem', 'azik'] : ['merhem', 'iksir', 'azik'];
    for (const id of order) if (count(id)) return use(id);
    toast('Heybende şifa yok.', 'bad');
    return false;
  }
  function quickMana() {
    if (count('mana_ozu')) return use('mana_ozu');
    toast('Heybende mana özü yok.', 'bad');
    return false;
  }

  /* ---------------- ticaret ---------------- */
  function stockOf(shopId) {
    const I = inv();
    if (!I.stock[shopId]) I.stock[shopId] = Object.assign({}, SHOPS[shopId].base);
    return I.stock[shopId];
  }
  function restockIfNewDay() {
    const I = inv(), day = (G.time && G.time.day) || 1;
    if (I.stockDay === day) return;
    const first = !I.stockDay;
    I.stockDay = day;
    if (first) return;
    for (const sid in SHOPS) {
      const s = stockOf(sid), b = SHOPS[sid].base;
      for (const id of SHOPS[sid].restock) s[id] = Math.max(s[id] || 0, b[id]);
    }
  }
  function canBuy(shopId, id) {
    const it = ITEMS[id], s = stockOf(shopId), p = G.player;
    if (!it || !(s[id] > 0)) return { ok: false, reason: 'Tezgâhta kalmadı.' };
    if (it.minLevel && level() < it.minLevel) return { ok: false, reason: `Seviye ${it.minLevel} gerekli.` };
    if ((p.gold || 0) < buyPrice(id)) return { ok: false, reason: `${buyPrice(id)} altın gerekli.` };
    return { ok: true };
  }
  function buy(shopId, id) {
    const c = canBuy(shopId, id);
    if (!c.ok) { toast(c.reason, 'bad'); return false; }
    const s = stockOf(shopId), p = G.player;
    p.gold -= buyPrice(id);
    s[id]--; if (s[id] <= 0) delete s[id];
    add(id, 1);
    audio('coin');
    emit('trade', { shop: shopId, id, gold: -buyPrice(id) });
    // tek kuşanılabilir alındıysa ve o yuva boşsa hemen kuşan
    const it = ITEMS[id];
    if (it.slot && !inv().equip[it.slot]) equip(id);
    return true;
  }
  function canSell(id) {
    if (!count(id)) return { ok: false, reason: 'Heybende yok.' };
    if (ITEMS[id].quest) return { ok: false, reason: 'Görev eşyası; satılmaz.' };
    // silahın çıkar düğmesi yok: başka silah kuşanmak tek yol (final denetim)
    if (isEquipped(id) && count(id) <= 1) return { ok: false, reason: ITEMS[id].slot === 'weapon' ? 'Elindeki silahı satamazsın; önce başka bir silah kuşan.' : 'Kuşandığın eşyayı satamazsın; önce çıkar.' };
    return { ok: true };
  }
  function sell(shopId, id) {
    const c = canSell(id);
    if (!c.ok) { toast(c.reason, 'bad'); return false; }
    const v = sellPrice(id), p = G.player;
    take(id, 1);
    p.gold = (p.gold || 0) + v;
    const s = stockOf(shopId);
    if (ITEMS[id].cat !== 'loot') s[id] = (s[id] || 0) + 1;     // geri satın alınabilir
    else { const S = inv().sold || (inv().sold = {}); S[id] = (S[id] || 0) + 1; }
    audio('coin');
    emit('gold', { amount: v });
    emit('trade', { shop: shopId, id, gold: v });
    return true;
  }

  /* ---------------- dinlenme (Kızıl Han) ---------------- */
  /* Çalışma saatleri (P2.2): yalnız ticaret tezgâhı kapanır; görev, diyalog, oda ve ocak her saat açık. */
  const HOURS = { borin: [6, 21], inn: [6, 24] };
  function shopOpen(game, shop) {
    const h = (game && game.time) ? game.time.hours : 12, r = HOURS[shop];
    return !r || (h >= r[0] && h < r[1]);
  }
  /** Han fiyatı: Kadehteki Arma indirimi (LV.Side, kalıcı). */
  function innCost(g, kind) { const base = kind === 'room' ? ROOM_COST : HEARTH_COST; return LV.Side && LV.Side.innCost ? LV.Side.innCost(g, kind, base) : base; }
  function innMenu(game, plain) {
    const g = game || G;
    if (!LV.UI || !LV.UI.showDialog) return;
    if (!plain && LV.Side && LV.Side.innTalk && LV.Side.innTalk(g, () => innMenu(g, true))) return;   // yan görev konusu (P3.10)
    const open = shopOpen(g, 'inn');
    LV.UI.showDialog({ speaker: 'Hancı Mera', role: 'Kızıl Han', text: open ? pickLine(g) : 'Hıh? Gecenin bu saatinde... Tezgâh sabah altıda açılır. Yatak istiyorsan söyle, odalar hep açık.',
      options: [
        { label: `Oda tut, sabaha dek uyu (${innCost(g, 'room')} altın)`, action: () => rest(g, 'room') },
        { label: `Ocağın başında soluklan (${innCost(g, 'hearth')} altın)`, action: () => rest(g, 'hearth') },
        open ? { label: '[Ticaret] Erzak ve ilaç', action: () => openTrade('inn') } : { label: '[Ticaret] Tezgâh kapalı (06:00\'da açılır)', action: () => innMenu(g) },
        { label: '(Ayrıl)' },
      ] });
  }
  const INN_LINES = [
    'Çizmelerini kapıda silkele, yolcu. Çorba sıcak, yatak kuru, fiyat da belli.',
    'Muhafızlar dün gece yine geç saate kadar içti. Sen erken yatarsan iyi edersin.',
    'Sessiz Yolcu köşede oturuyor yine. Ne yer ne içer; yalnızca ateşe bakar.',
    'Kuzeyden gelenlerin gözünde hep aynı yorgunluk var. Otur, bir nefes al.',
  ];
  let innI = 0;
  function pickLine(g) {   // final D6: Kral sonundan sonra Yolcu gitmişse onun satırı atlanır
    innI = (innI + 1) % INN_LINES.length;
    if (innI === 2 && g && !g.entities.some((e) => e.type === 'npc' && e.npcId === 'traveler' && !e.remove)) innI = 3;
    return INN_LINES[innI];
  }

  function rest(game, kind) {
    const p = game.player, T = game.time;
    if (game.wanted && game.wanted.level > 0) {
      LV.UI.showDialog({ speaker: 'Hancı Mera', role: 'Kızıl Han', text: 'Kapıda iki muhafız seni soruyordu. Önce o işi hallet; aranan adamı hanımda oturtmam.', options: [{ label: '(Ayrıl)' }] });
      return;
    }
    const cost = innCost(game, kind);
    if ((p.gold || 0) < cost) {
      LV.UI.showDialog({ speaker: 'Hancı Mera', role: 'Kızıl Han', text: `Kesen hafif görünüyor. ${cost} altın; ne eksik ne fazla.`, options: [{ label: 'Peki.' }] });
      return;
    }
    p.gold -= cost;
    audio('coin');
    if (kind === 'room') {
      p.hp = p.maxHp; p.mana = p.maxMana; p.stamina = p.maxStamina; p.burning = 0;
      // sabah 07:00'ye kadar uyu
      if (T) { if (T.hours >= 7) T.day = (T.day || 1) + 1; T.hours = 7; }
      inv().rested = RESTED_TIME;
      recalc();
      restockIfNewDay();
      toast('Sabaha dek uyudun. Dinç: 4 dakika boyunca dayanıklılık ve mana daha hızlı dolar.', 'good');
      if (LV.Save && LV.Save.save) LV.Save.save('auto');   // diyalog açılmadan (durum hâlâ oyun) uykuyu kaydet
      LV.UI.showDialog({ speaker: 'Hancı Mera', role: 'Kızıl Han', text: 'Günaydın. Horlamadın, şaşırdım. Kahvaltı yok ama ekmek bayat değil.', options: [{ label: '(Kalk)' }] });
    } else {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.5);
      p.stamina = p.maxStamina;
      if (T) { T.hours += 1; if (T.hours >= 24) { T.hours -= 24; T.day = (T.day || 1) + 1; } }
      toast('Ocağın başında bir saat soluklandın. Canının yarısı döndü.', 'good');
    }
    syncHud();
  }

  /* =====================================================================
     Varlıklar: Sandık, Ganimet Kesesi, Hancı
     ===================================================================== */
  class Chest extends LV.Entity {
    constructor(def, x, y) {
      super(x, y, { r: 13, mass: 50, type: 'chest', kind: 'prop', team: 'neutral', name: def.name, static: true, solid: true });
      this.def = def; this.opened = false; this.lidT = 0; this.glint = Math.random() * 3; this.rock = null;
      this.light = { radius: 34, color: [255, 200, 110], intensity: 0.22, flicker: 0.2 };
      this.interactLabel = 'Aç: ' + def.name;
      this.sortBias = -2;
    }
    covered() { return !!(this.rock && !this.rock.remove && Math.hypot(this.rock.x - this.x, this.rock.y - this.y) < this.r + this.rock.r - 2); }
    update(dt, game) {
      this.glint += dt;
      if (this.opened) { this.lidT = Math.min(1, this.lidT + dt * 3); this.light = null; this.interactLabel = null; return; }
      const cov = this.covered();
      this.solid = !cov;
      // kaya sandığın üstündeyken itilemez/kılıçla kaydırılamaz: yalnızca telekinezi kaldırır
      if (this.rock && !this.rock.remove) this.rock.static = cov && !this.rock.lifted;
      this.interactLabel = cov ? 'İncele: Kayanın altındaki sandık' : 'Aç: ' + this.def.name;
    }
    onInteract(game) {
      if (this.opened) return;
      if (this.covered()) { toast('Kapağın üstüne ağır bir kaya oturmuş. Kolla kıpırdamaz... zihninle belki.', 'info'); audio('ui'); return; }
      const why = this.def.lock && this.def.lock(game);
      if (why) { toast(why, 'info'); audio('ui'); return; }
      openChest(game, this, true);
    }
    draw(ctx, game) {
      const x = this.x, y = this.y;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(x + 1, y + 8, 15, 5, 0, 0, TAU); ctx.fill();
      // gövde
      ctx.fillStyle = '#6b4424'; ctx.fillRect(x - 13, y - 6, 26, 14);
      ctx.fillStyle = '#7d5230'; ctx.fillRect(x - 13, y - 6, 26, 3);
      ctx.fillStyle = '#3e2a1a'; ctx.fillRect(x - 13, y + 1, 26, 1);
      ctx.fillStyle = '#8f8a80'; ctx.fillRect(x - 10, y - 6, 3, 14); ctx.fillRect(x + 7, y - 6, 3, 14);
      // kapak
      const lift = this.lidT;
      if (lift > 0) {
        ctx.fillStyle = '#2a1a0e'; ctx.fillRect(x - 12, y - 7, 24, 3);
        if (!this.opened || lift < 1) { /* açılıyor */ }
        ctx.fillStyle = '#5a3a20'; ctx.fillRect(x - 13, y - 13 - lift * 6, 26, 7);
        ctx.fillStyle = '#8f8a80'; ctx.fillRect(x - 10, y - 13 - lift * 6, 3, 7); ctx.fillRect(x + 7, y - 13 - lift * 6, 3, 7);
      } else {
        ctx.fillStyle = '#7a4e2a';
        ctx.beginPath(); ctx.moveTo(x - 13, y - 6); ctx.lineTo(x - 13, y - 10); ctx.quadraticCurveTo(x, y - 17, x + 13, y - 10); ctx.lineTo(x + 13, y - 6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#8f8a80'; ctx.fillRect(x - 10, y - 13, 3, 7); ctx.fillRect(x + 7, y - 13, 3, 7);
        ctx.fillStyle = '#d4a64a'; ctx.fillRect(x - 2, y - 7, 4, 5);
        // altın pırıltı (kilitsiz, kapalı)
        if (!this.covered()) {
          const s = (Math.sin(this.glint * 2.2) + 1) / 2;
          ctx.globalAlpha = 0.35 + 0.5 * s; ctx.fillStyle = '#fff2b0';
          ctx.fillRect(x + 4 + s * 3, y - 12, 1.5, 1.5); ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
    }
  }

  function openChest(game, c, fx) {
    c.opened = true;
    inv().chests[c.def.id] = 1;
    const p = game.player, d = c.def, got = [];
    if (fx) {
      if (d.gold) {
        const gold = Math.round(d.gold * ((p.mods && p.mods.goldFind) || 1));
        p.gold = (p.gold || 0) + gold; emit('gold', { amount: gold }); got.push(gold + ' altın');
      }
      for (const id in d.items) { add(id, d.items[id]); got.push((d.items[id] > 1 ? d.items[id] + '× ' : '') + ITEMS[id].name); }
      audio('coin'); audio('stone', { x: c.x, y: c.y, volume: 0.4 });
      if (game.particles) LV.Particles.burst(game, c.x, c.y - 10, 26, { color: '#ffd77a', glow: true, speed: 160, life: 0.8, size: 2.2, drag: 2 });
      toast(`${d.name}: ${got.join(', ')}`, 'quest');
      emit('xp', { amount: CHEST_XP, x: c.x, y: c.y, reason: 'chest' });
      emit('chest', { id: d.id });
      syncHud();
    } else c.lidT = 1;
  }

  class LootBag extends LV.Entity {
    constructor(x, y, id) {
      super(x, y, { r: 6, mass: 0.3, type: 'loot', kind: 'pickup', solid: false, collideMode: 'fly', friction: 3, team: 'neutral', name: ITEMS[id].name });
      this.item = id; this.age = 0;
      const a = Math.random() * TAU; this.vx = Math.cos(a) * 60; this.vy = Math.sin(a) * 60;
      this.sortBias = -3;
    }
    update(dt, game) {
      this.age += dt;
      if (this.age > 90) { this.remove = true; return; }
      const p = game.player;
      if (p && !p.dead && this.age > 0.5) {
        const b = p.mount || p, dx = b.x - this.x, dy = b.y - this.y, d = Math.hypot(dx, dy);
        if (d < (b.r || 11) + 8) {
          this.remove = true; add(this.item, 1); audio('coin', { x: this.x, y: this.y });
          if (game.particles) LV.Particles.text(game, this.x, this.y - 12, '+ ' + ITEMS[this.item].name, '#f3dc9a', 12);
          syncHud();
          return;
        }
        if (d < 70) { this.vx = U.damp(this.vx, dx / d * 260, 10, dt); this.vy = U.damp(this.vy, dy / d * 260, 10, dt); LV.Physics.move(game, this, dt, 0); return; }
      }
      LV.Physics.integrate(game, this, dt, 0.3);
    }
    draw(ctx) {
      if (this.age > 85 && (((this.age * 8) | 0) & 1)) return;
      const x = this.x, y = this.y - 2 - Math.abs(Math.sin(this.age * 3)) * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(this.x, this.y + 4, 6, 2.4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#8a6a3a'; ctx.beginPath(); ctx.ellipse(x, y, 6, 5.5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#5a4224'; ctx.fillRect(x - 3, y - 7, 6, 2.4);
      ctx.fillStyle = ITEMS[this.item].col; ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  }

  class Innkeeper extends LV.Entity {
    constructor(x, y) {
      super(x, y, { r: 14, mass: 50, type: 'innkeeper', kind: 'prop', team: 'neutral', name: 'Hancı Mera', static: true, solid: true });
      this.interactLabel = 'Konuş: Hancı Mera';
      this.t = Math.random() * 5;
    }
    update(dt) { this.t += dt; }
    onInteract(game) { innMenu(game); }
    draw(ctx, game) {
      const x = this.x, y = this.y;
      ctx.save();
      // hancı (tezgâhın arkasında)
      const bob = Math.sin(this.t * 1.6) * 0.6;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y - 4, 9, 4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#6a2f3a'; ctx.beginPath(); ctx.ellipse(x, y - 9 + bob, 8, 7, 0, 0, TAU); ctx.fill();   // elbise
      ctx.fillStyle = '#e8dcc0'; ctx.fillRect(x - 5, y - 11 + bob, 10, 5);                                 // önlük
      ctx.fillStyle = '#d9a27a'; ctx.beginPath(); ctx.arc(x, y - 17 + bob, 4.6, 0, TAU); ctx.fill();          // baş
      ctx.fillStyle = '#5a2e1a'; ctx.beginPath(); ctx.arc(x, y - 18.5 + bob, 4.8, Math.PI, TAU); ctx.fill(); // saç
      // tezgâh
      ctx.fillStyle = '#5a3a20'; ctx.fillRect(x - 20, y - 4, 40, 11);
      ctx.fillStyle = '#7d5230'; ctx.fillRect(x - 20, y - 5, 40, 3);
      ctx.fillStyle = '#c9b07a'; ctx.fillRect(x - 14, y - 9, 4, 5); ctx.fillRect(x + 9, y - 9, 4, 5);      // maşrapalar
      ctx.fillStyle = '#d4a64a'; ctx.beginPath(); ctx.arc(x + 2, y - 6, 2, 0, TAU); ctx.fill();               // zil
      ctx.restore();
    }
  }

  /* ---------------- yerleşim ---------------- */
  function freeAt(game, x, y, maxR) {
    const w = game.world, T = LV.CFG.TILE;
    const ok = (tx, ty) => {
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (w.isSolid(tx + i, ty + j) || (w.isWater && w.isWater(tx + i, ty + j))) return false;
      for (const b of w.buildings || []) if (U.pointInRect(tx * T + 16, ty * T + 16, b)) return false;
      return true;
    };
    const cx = U.clamp((x / T) | 0, 2, w.w - 3), cy = U.clamp((y / T) | 0, 2, w.h - 3);
    for (let r = 0; r <= (maxR || 14); r++) {
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const tx = cx + i, ty = cy + j;
        if (tx < 2 || ty < 2 || tx >= w.w - 2 || ty >= w.h - 2) continue;
        if (ok(tx, ty)) return { x: tx * T + 16, y: ty * T + 16 };
      }
    }
    return null;
  }
  function freeInside(game, rect, near) {
    // Han içi: bina içi zemini kabul et (bina dikdörtgeni engel sayılmaz)
    const w = game.world, T = LV.CFG.TILE;
    const cx = (near.x / T) | 0, cy = (near.y / T) | 0;
    for (let r = 2; r <= 8; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const tx = cx + i, ty = cy + j, px = tx * T + 16, py = ty * T + 16;
      if (!U.pointInRect(px, py, rect)) continue;
      let bad = false;
      for (let jj = -1; jj <= 1 && !bad; jj++) for (let ii = -1; ii <= 1; ii++) if (w.isSolid(tx + ii, ty + jj)) { bad = true; break; }
      if (!bad) return { x: px, y: py };
    }
    return null;
  }

  function populate(game) {
    const w = game.world;
    st.chests.length = 0;
    for (const d of CHESTS) {
      let a = null;
      try { a = d.at(w); } catch (e) { a = null; }
      const pos = a && freeAt(game, a.x, a.y, 14);
      if (!pos) { console.warn('[Inventory] sandık yeri yok:', d.id); continue; }
      const c = game.add(new Chest(d, pos.x, pos.y));
      st.chests.push(c);
      if (d.rock && LV.Elements && LV.Elements.Rock) {
        c.rock = game.add(new LV.Elements.Rock(pos.x, pos.y - 2, 17));
        c.solid = false;
      }
    }
    const inn = w.zones && w.zones.inn, tr = w.spawns && w.spawns.traveler;
    if (inn && tr) {
      const pos = freeInside(game, inn, tr);
      if (pos) st.keeper = game.add(new Innkeeper(pos.x, pos.y));
    }
  }

  /* ---------------- olaylar ---------------- */
  function onKill(d) {
    const t = d && d.target;
    if (!t || t.team !== 'bandit' || t.type === 'banditLeader' || t.noLoot) return;   // noLoot: hikâye finali (ödül görevde)
    if (t.respawned && d.source !== G.player) return;   // başkasının öldürdüğü yeniden doğan haydut kese bırakmaz
    if (Math.random() > 0.35) return;
    let r = Math.random() * 100, id = BANDIT_LOOT[0][0];
    for (const [k, w] of BANDIT_LOOT) { if (r < w) { id = k; break; } r -= w; }
    G.add(new LootBag(t.x, t.y, id));
  }
  function onDamage(d) {
    const p = G.player, m = p && p.mods;
    if (!m || !(m.burnOnHit > 0) || !d || d.source !== p || d.kind !== 'slash') return;
    const t = d.target;
    if (!t || t.dead || t.remove || t === p) return;
    t.burning = Math.max(t.burning || 0, m.burnOnHit);
    t.burnSource = p;
  }

  /* =====================================================================
     Arayüz: heybe (I) ve ticaret paneli, HUD hızlı yuvaları
     ===================================================================== */
  const ICON = {
    sword: (c) => `<path d="M16 3 18 5 9 20 7 18Z" fill="${c}" stroke="#555" stroke-width=".6"/><path d="M5 16 10 21 9 22 4 17Z" fill="#d4a64a"/><path d="M3 23 6 20 7 21 4 24Z" fill="#6b4422"/>`,
    sabre: (c) => `<path d="M19 3C20 9 15 16 8 19L6 17C12 14 16 9 19 3Z" fill="${c}" stroke="#555" stroke-width=".6"/><path d="M4 16 9 21 8 22 3 17Z" fill="#8a5a32"/><path d="M2 22 5 19 6 20 3 23Z" fill="#3a2a14"/>`,
    long: (c) => `<path d="M20 1 22 3 9 20 6 17Z" fill="${c}" stroke="#666" stroke-width=".6"/><path d="M3 15 10 22 9 23 2 16Z" fill="#d4a64a"/><path d="M2 23 5 20 6 21 3 24Z" fill="#6b4422"/>`,
    axe: (c) => `<path d="M6 22 17 5" stroke="#6b4422" stroke-width="2.4" stroke-linecap="round"/><path d="M13 3C18 2 22 6 21 11L15 9Z" fill="${c}" stroke="#555" stroke-width=".6"/>`,
    ember: (c) => `<path d="M16 3 18 5 9 20 7 18Z" fill="#3a3030" stroke="${c}" stroke-width="1"/><path d="M10 15 15 7" stroke="${c}" stroke-width="1.4"/><path d="M5 16 10 21 9 22 4 17Z" fill="#a03a1a"/><path d="M3 23 6 20 7 21 4 24Z" fill="#3a2a14"/>`,
    vest: (c) => `<path d="M7 4 10 3 12 6 14 3 17 4 20 9 18 10 18 21 6 21 6 10 4 9Z" fill="${c}" stroke="#3a2414" stroke-width=".8"/><path d="M12 6V20" stroke="#3a2414" stroke-width=".7"/>`,
    mail: (c) => `<path d="M7 4 10 3 12 5 14 3 17 4 21 10 18 11 18 21 6 21 6 11 3 10Z" fill="${c}" stroke="#555" stroke-width=".8"/><path d="M7 9H17M7 12H17M7 15H17M7 18H17" stroke="#6f7680" stroke-width=".7" stroke-dasharray="1 1"/>`,
    cloak: (c) => `<path d="M12 2C8 2 6 5 6 8L3 22H21L18 8C18 5 16 2 12 2Z" fill="${c}" stroke="#2a2630" stroke-width=".8"/><path d="M12 9V22" stroke="#ff8a3a" stroke-width=".6" opacity=".7"/>`,
    star: (c) => `<path d="M12 2 14.5 9.5 22 12 14.5 14.5 12 22 9.5 14.5 2 12 9.5 9.5Z" fill="${c}" stroke="#4aa8c0" stroke-width=".6"/>`,
    seal: (c) => `<circle cx="12" cy="13" r="8" fill="${c}" stroke="#8a6a1e" stroke-width="1"/><path d="M8 13H16M12 9V17" stroke="#8a6a1e" stroke-width="1.2"/><path d="M10 3H14V6H10Z" fill="#7a5a2a"/>`,
    tooth: (c) => `<path d="M4 6C9 11 15 11 20 6" fill="none" stroke="#8a6a3a" stroke-width="1"/><path d="M10 10 12 21 14 10Z" fill="${c}" stroke="#8a7a5a" stroke-width=".6"/>`,
    jar: (c) => `<path d="M7 8H17V20C17 21 16 22 15 22H9C8 22 7 21 7 20Z" fill="#c9b48a" stroke="#6b5530" stroke-width=".8"/><path d="M7 12H17V17H7Z" fill="${c}"/><path d="M6 5H18V8H6Z" fill="#7a5a2a"/>`,
    flask: (c) => `<path d="M10 2H14V8L19 18C20 20 19 22 17 22H7C5 22 4 20 5 18L10 8Z" fill="#d8e4ec" fill-opacity=".35" stroke="#9aa6ae" stroke-width=".8"/><path d="M7 15H17L19 18C20 20 19 22 17 22H7C5 22 4 20 5 18Z" fill="${c}"/><path d="M9.5 1H14.5V3H9.5Z" fill="#7a5a2a"/>`,
    pelt: (c) => `<path d="M6 4C9 6 15 6 18 4L20 9 18 12 20 20 15 18 12 21 9 18 4 20 6 12 4 9Z" fill="${c}" stroke="#4a4440" stroke-width=".8"/><path d="M9 9C11 11 13 11 15 9" stroke="#5e5852" stroke-width=".8" fill="none"/>`,
    tusk: (c) => `<path d="M6 20C6 11 11 5 19 4C14 8 11 13 11 20Z" fill="${c}" stroke="#8a7a5a" stroke-width=".8"/>`,
    antler: (c) => `<path d="M12 22V12M12 12 7 6M12 12 17 6M7 6 4 3M7 6 6 2M17 6 20 3M17 6 18 2M12 16 8 13M12 16 16 13" stroke="${c}" stroke-width="1.8" stroke-linecap="round" fill="none"/>`,
    meat: (c) => `<path d="M5 14C3 8 9 3 15 5C20 7 21 13 17 17C13 20 7 19 5 14Z" fill="${c}" stroke="#5a2418" stroke-width=".8"/><path d="M16 16 21 21" stroke="#efe6cf" stroke-width="2.2" stroke-linecap="round"/>`,
    bread: (c) => `<path d="M3 15C3 9 8 6 12 6C16 6 21 9 21 15C21 18 18 19 12 19C6 19 3 18 3 15Z" fill="${c}" stroke="#6b4a22" stroke-width=".8"/><path d="M8 10 9 14M12 9V14M16 10 15 14" stroke="#8a5a28" stroke-width=".9"/>`,
    coinseal: (c) => `<circle cx="12" cy="12" r="9" fill="${c}" stroke="#4a2414" stroke-width="1"/><path d="M8 8 16 16M16 8 8 16" stroke="#e0c08a" stroke-width="1.4"/>`,
    gem: (c) => `<path d="M7 4H17L21 10 12 21 3 10Z" fill="${c}" stroke="#8a5a10" stroke-width=".8"/><path d="M3 10H21M9 4 12 21 15 4" stroke="#fff2c0" stroke-width=".5" opacity=".6"/>`,
    cup: (c) => `<path d="M5 3H19C19 10 16 13 12 13C8 13 5 10 5 3Z" fill="${c}" stroke="#777" stroke-width=".8"/><path d="M12 13V19M7 21H17" stroke="${c}" stroke-width="2"/>`,
    crown: (c) => `<path d="M3 18 4 8 8 12 12 5 13 18Z" fill="${c}" stroke="#4a3a1e" stroke-width=".9"/><path d="M13 18 15 15 14 12 16 10 15 7" stroke="#2a2216" stroke-width="1" fill="none"/><circle cx="8" cy="15" r="1.4" fill="#ffd36a"/>`,
    scroll: (c) => `<path d="M6 4H17V20H6Z" fill="${c}" stroke="#7a6a4a" stroke-width=".8"/><path d="M9 8H15M9 11H15M9 14H13" stroke="#6b5a3a" stroke-width=".8"/><path d="M15 16 19 21 13 20Z" fill="#a89a72"/>`,
  };
  function iconSvg(id) {
    const it = ITEMS[id];
    return `<svg viewBox="0 0 24 24">${(ICON[it.icon] || ICON.gem)(it.col)}</svg>`;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  const RES_NAME = { slash: 'kesik', impact: 'darbe', fire: 'ateş', blast: 'patlama', trample: 'çiğnenme', arrow: 'ok' };
  /** Eşyanın etki satırları: [metin, iyi mi] */
  function statLines(id) {
    const it = ITEMS[id], s = it.stats || {}, L = [];
    const pctv = (v) => (v > 1 ? '+' : '−') + Math.round(Math.abs(v - 1) * 100) + '%';
    if (s.sword) L.push([`Hasar ${pctv(s.sword)}`, s.sword > 1]);
    if (s.attackCd) L.push([`Vuruş hızı ${pctv(1 / s.attackCd)}`, s.attackCd < 1]);
    if (s.range) L.push([`Erişim ${pctv(s.range)}`, s.range > 1]);
    if (s.arc) L.push([`Savuruş yayı ${pctv(s.arc)}`, true]);
    if (s.knock) L.push([`Geri itme ${pctv(s.knock)}`, true]);
    if (s.attackSt) L.push([`Vuruş başına dayanıklılık ${pctv(s.attackSt)}`, s.attackSt < 1]);
    if (s.burnOnHit) L.push([`Vuruşta tutuşturur (${s.burnOnHit} sn)`, true]);
    if (s.parryWin) L.push([`Savuşturma penceresi ${pctv(s.parryWin)}`, s.parryWin > 1]);
    if (s.blockCost) L.push([`Blok bedeli ${pctv(s.blockCost)}`, s.blockCost < 1]);
    if (s.riposte) L.push([`Karşı darbe ${pctv(s.riposte)}`, true]);
    if (s.resist) for (const k in s.resist) L.push([`${RES_NAME[k] || k} direnci %${Math.round(s.resist[k] * 100)}`, true]);
    if (s.moveSpeed) L.push([`Yürüyüş hızı ${pctv(s.moveSpeed)}`, s.moveSpeed > 1]);
    if (s.dashSt) L.push([`Atılma bedeli ${pctv(s.dashSt)}`, s.dashSt < 1]);
    if (s.manaRegen) L.push([`Mana yenilenmesi ${pctv(s.manaRegen)}`, true]);
    if (s.staminaRegen) L.push([`Dayanıklılık yenilenmesi ${pctv(s.staminaRegen)}`, true]);
    if (s.firePower) L.push([`Ateş Kıvılcımı ${pctv(s.firePower)}`, true]);
    if (s.goldFind) L.push([`Düşmanlardan altın ${pctv(s.goldFind)}`, true]);
    if (s.sellBonus) L.push([`Satış fiyatı ${pctv(s.sellBonus)}`, true]);
    if (it.heal) L.push([`+${it.heal} can`, true]);
    if (it.mana) L.push([`+${it.mana} mana`, true]);
    if (it.regen) L.push([`${it.regenT} sn boyunca +${Math.round(it.regen * it.regenT)} can`, true]);
    if (it.minLevel) L.push([`Seviye ${it.minLevel} gerekli`, level() >= it.minLevel]);
    return L;
  }

  const UIX = {};
  function buildUI() {
    const root = document.getElementById('hud');
    if (!root) return;
    // HUD: hızlı yuvalar (3 / 4) + Dinç göstergesi — bölge satırının üstüne
    const vit = root.querySelector('.tl .vit'), region = root.querySelector('.tl .region');
    if (vit) {
      const q = document.createElement('div');
      q.className = 'qslots';
      q.innerHTML = `<span class="qs qs-h"><b class="cap">3</b><i>${iconSvg('merhem')}</i><em></em></span>` +
        `<span class="qs qs-m"><b class="cap">4</b><i>${iconSvg('mana_ozu')}</i><em></em></span><span class="qs-buff"></span>`;
      if (region) vit.insertBefore(q, region); else vit.appendChild(q);
      UIX.qh = q.querySelector('.qs-h em'); UIX.qm = q.querySelector('.qs-m em'); UIX.buff = q.querySelector('.qs-buff');
      UIX.qhEl = q.querySelector('.qs-h'); UIX.qmEl = q.querySelector('.qs-m');
    }
    const panel = document.createElement('div');
    panel.className = 'iv-panel';
    panel.innerHTML = '<div class="iv-box"><div class="t-orn"><i></i><b></b><i></i></div><h3 class="iv-title"></h3><div class="iv-sub"></div>' +
      '<div class="iv-tabs"></div><div class="iv-body"><div class="iv-col iv-shop"><div class="iv-h">Tezgâh</div><div class="iv-grid g-shop"></div></div>' +
      '<div class="iv-col iv-mine"><div class="iv-h">Heyben</div><div class="iv-grid g-mine"></div></div>' +
      '<div class="iv-col iv-side"><div class="iv-equip"></div><div class="iv-stats"></div></div></div>' +
      '<div class="iv-detail"></div><div class="iv-foot"><span class="iv-gold"><i class="coin"></i><b></b></span><span class="iv-hint"></span><button class="btn" data-iv="close">Kapat</button></div></div>';
    root.appendChild(panel);
    UIX.panel = panel;
    for (const k of ['title', 'sub', 'tabs', 'detail', 'equip', 'stats', 'hint']) UIX[k] = panel.querySelector('.iv-' + k);
    UIX.gShop = panel.querySelector('.g-shop'); UIX.gMine = panel.querySelector('.g-mine'); UIX.gold = panel.querySelector('.iv-gold b');
    panel.addEventListener('click', onClick);
    st.built = true;
  }

  function cell(id, n, side, extra) {
    const it = ITEMS[id], sel = st.sel === id && st.selSide === side;
    return `<button class="iv-cell c-${it.cat}${sel ? ' sel' : ''}${extra || ''}" data-iv="pick" data-id="${id}" data-side="${side}" title="${esc(it.name)}">` +
      `${iconSvg(id)}${n > 1 ? `<em>${n}</em>` : ''}${isEquipped(id) && side === 'mine' ? '<u>K</u>' : ''}</button>`;
  }
  function render() {
    if (!UIX.panel || !G) return;
    const I = inv(), p = G.player, trade = st.mode === 'trade', shop = trade && SHOPS[st.shop];
    UIX.panel.classList.toggle('trade', !!trade);
    UIX.title.textContent = trade ? shop.name : 'Heybe';
    UIX.sub.textContent = trade ? `${shop.owner}: “${shop.greet}”` : "Sırtında heybe, belinde kılıç. Fazlasını Borin'e ya da Mera'ya satarsın.";
    // sekmeler
    const tabs = [['all', 'Tümü']].concat(Object.keys(CAT).map((k) => [k, CAT[k]]));
    UIX.tabs.innerHTML = tabs.map(([k, n]) => `<button class="iv-tab${st.tab === k ? ' on' : ''}" data-iv="tab" data-tab="${k}">${n}</button>`).join('');
    const inTab = (id) => st.tab === 'all' || ITEMS[id].cat === st.tab;
    let mine = '';
    for (const id of ORDER) if (I.items[id] && inTab(id)) mine += cell(id, I.items[id], 'mine');
    UIX.gMine.innerHTML = mine || '<div class="iv-empty">Bu bölmede bir şey yok.</div>';
    if (trade) {
      const s = stockOf(st.shop);
      let h = '';
      for (const id of ORDER) if (s[id] > 0 && inTab(id)) h += cell(id, s[id], 'shop', canBuy(st.shop, id).ok ? '' : ' dim');
      UIX.gShop.innerHTML = h || '<div class="iv-empty">Tezgâh bu bölmede boş.</div>';
    }
    // kuşanılanlar + özellikler
    const slotName = { weapon: 'Silah', armor: 'Zırh', charm: 'Tılsım' };
    UIX.equip.innerHTML = Object.keys(slotName).map((s) => {
      const id = I.equip[s];
      return `<div class="iv-slot"><span class="sl">${slotName[s]}</span>${id ? `<button class="iv-cell eq" data-iv="pick" data-id="${id}" data-side="mine">${iconSvg(id)}</button><b>${ITEMS[id].name}</b>` : '<i class="iv-none"></i><b class="none">Boş</b>'}</div>`;
    }).join('');
    const m = p.mods || {}, P = LV.CFG.PLAYER, rs = m.resist || {};
    const res = Object.keys(RES_NAME).filter((k) => rs[k] > 0).map((k) => `${RES_NAME[k]} %${Math.round(rs[k] * 100)}`).join(', ') || 'yok';
    UIX.stats.innerHTML =
      `<div><span>Kılıç hasarı</span><b>${Math.round(p.swordDamage * (m.sword || 1))}</b></div>` +
      `<div><span>Vuruş aralığı</span><b>${(P.attackCooldown * (m.attackCd || 1)).toFixed(2)} sn</b></div>` +
      `<div><span>Erişim</span><b>${Math.round(P.swordRange * (m.range || 1))}</b></div>` +
      `<div><span>Direnç</span><b class="sm">${res}</b></div>` +
      `<div><span>Yürüyüş</span><b>${Math.round(P.speed * (m.moveSpeed || 1))}</b></div>` +
      `<div><span>Mana / sn</span><b>${(P.manaRegen * (m.manaRegen || 1)).toFixed(1)}</b></div>` +
      (I.rested > 0 ? `<div class="buff"><span>Dinç</span><b>${fmtT(I.rested)}</b></div>` : '');
    UIX.gold.textContent = Math.floor(p.gold || 0);
    UIX.hint.innerHTML = trade ? 'Tezgâhtan seç: satın al · Heybenden seç: sat' : '<span class="cap">I</span> / <span class="cap cap-w">Esc</span> kapat · <span class="cap">3</span> şifa · <span class="cap">4</span> mana';
    renderDetail();
  }
  function fmtT(s) { s = Math.ceil(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  function renderDetail() {
    const id = st.sel;
    if (!id || !ITEMS[id]) { UIX.detail.innerHTML = '<div class="iv-dempty">Bir eşya seç.</div>'; return; }
    const it = ITEMS[id], side = st.selSide, trade = st.mode === 'trade';
    const lines = statLines(id).map(([t, g]) => `<li class="${g ? 'up' : 'down'}">${esc(t)}</li>`).join('');
    // kuşanılı eşyayla kıyas
    let cmp = '';
    if (it.slot) {
      const cur = inv().equip[it.slot];
      if (cur && cur !== id) cmp = `<div class="iv-cmp">Şu an: <b>${ITEMS[cur].name}</b> — ${statLines(cur).filter((l) => !/Seviye/.test(l[0])).map((l) => l[0]).join(', ') || 'temel değerler'}</div>`;
    }
    let btns = '';
    if (trade && side === 'shop') {
      const c = canBuy(st.shop, id);
      btns = `<button class="btn" data-iv="buy"${c.ok ? '' : ' disabled'}>Satın al · ${buyPrice(id)} altın</button>` + (c.ok ? '' : `<span class="iv-why">${esc(c.reason)}</span>`);
    } else if (side === 'mine' && count(id)) {
      if (trade) {
        const c = canSell(id);
        btns = `<button class="btn" data-iv="sell"${c.ok ? '' : ' disabled'}>Sat · ${sellPrice(id)} altın</button>` + (c.ok ? '' : `<span class="iv-why">${esc(c.reason)}</span>`);
      } else if (it.slot) {
        if (isEquipped(id)) btns = it.slot === 'weapon' ? '<span class="iv-why">Kuşanılı</span>' : '<button class="btn" data-iv="unequip">Çıkar</button>';
        else { const c = canEquip(id); btns = `<button class="btn" data-iv="equip"${c.ok ? '' : ' disabled'}>Kuşan</button>` + (c.ok ? '' : `<span class="iv-why">${esc(c.reason)}</span>`); }
      } else if (it.cat === 'use') btns = '<button class="btn" data-iv="use">Kullan</button>';
      else if (it.read) btns = '<button class="btn" data-iv="read">Oku</button>';   // P3.11 Not Defteri
      else btns = it.quest ? '<span class="iv-why">Görev eşyası</span>' : '<span class="iv-why">Bir tüccara satılabilir.</span>';
    }
    const val = it.quest ? 'Görev eşyası · satılmaz' : it.cat === 'loot' ? `Değeri: ${sellPrice(id)} altın` : `Fiyat: ${it.price} · Satış: ${sellPrice(id)}`;
    UIX.detail.innerHTML = `<div class="iv-dicon c-${it.cat}">${iconSvg(id)}</div><div class="iv-dtext"><b>${esc(it.name)}</b><span class="iv-cat">${CAT[it.cat]}${it.unique ? ' · eşsiz' : ''} · ${val}</span>` +
      `<p>${esc(it.desc)}</p><ul>${lines}</ul>${cmp}</div><div class="iv-act">${btns}</div>`;
  }

  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-iv]') : null;
    if (!b || b.disabled) return;
    e.stopPropagation();
    const a = b.getAttribute('data-iv');
    if (a === 'close') { audio('ui'); close(); return; }
    if (a === 'tab') { st.tab = b.getAttribute('data-tab'); audio('ui'); }
    else if (a === 'pick') { st.sel = b.getAttribute('data-id'); st.selSide = b.getAttribute('data-side'); audio('ui'); }
    else if (a === 'equip') equip(st.sel);
    else if (a === 'unequip') unequip(ITEMS[st.sel].slot);
    else if (a === 'use') use(st.sel);
    else if (a === 'read') { audio('ui'); close(); if (LV.Explore) LV.Explore.openJournal(G); return; }
    else if (a === 'buy') { if (buy(st.shop, st.sel) && !(stockOf(st.shop)[st.sel] > 0)) st.selSide = 'mine'; }
    else if (a === 'sell') { sell(st.shop, st.sel); if (!count(st.sel)) st.sel = null; }
    render();
    syncHud();
  }

  function isOpen() { return !!(UIX.panel && UIX.panel.classList.contains('open')); }
  function open(mode, shopId) {
    if (!G || !UIX.panel || isOpen()) return false;
    if (G.state !== 'play' && G.state !== 'dialog' && G.state !== 'paused') return false;
    st.mode = mode || 'inv'; st.shop = shopId || null; st.tab = 'all';
    st.sel = null; st.selSide = 'mine';
    st.back = G.state === 'paused' ? 'paused' : 'play';
    if (st.mode === 'trade') restockIfNewDay();
    render();
    UIX.panel.classList.add('open');
    G.setState('inventory');
    return true;
  }
  function openTrade(shopId) { return open('trade', shopId); }
  function close() {
    if (!isOpen()) return;
    UIX.panel.classList.remove('open');
    if (G.state === 'inventory') G.setState(st.back);
  }

  function syncHud() {
    if (!UIX.qh || !G || !G.inventory) return;
    const h = count('merhem') + count('iksir'), m = count('mana_ozu');
    UIX.qh.textContent = h; UIX.qm.textContent = m;
    UIX.qhEl.classList.toggle('empty', !h); UIX.qmEl.classList.toggle('empty', !m);
    const r = inv().rested;
    UIX.buff.textContent = r > 0 ? 'Dinç ' + fmtT(r) : '';
  }

  function onKey(e) {
    if (!G || e.repeat) return;
    if (isOpen() && (e.code === 'Escape' || (e.code === 'KeyI' && st.mode === 'inv'))) { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.code === 'KeyI' && G.state === 'play') { e.preventDefault(); open('inv'); }
  }

  /* =====================================================================
     API
     ===================================================================== */
  const Inventory = {
    ITEMS, SHOPS, CHESTS, CAT,

    /** main boot: Progression.init'ten sonra, Save.init'ten önce (sandıklar/kaya kayıt anahtarı almadan önce eklenir). */
    init(game) {
      G = game;
      game.inventory = fresh();
      if (LV.Progression && LV.Progression.addModSource) LV.Progression.addModSource(modSource);
      recalc();
      populate(game);
      buildUI();
      syncHud();
      game.events.on('kill', onKill);
      game.events.on('damage', onDamage);
      game.events.on('state', (d) => { if (d.to !== 'inventory' && isOpen()) UIX.panel.classList.remove('open'); });
      game.events.on('levelup', () => { if (isOpen()) render(); });
      window.addEventListener('keydown', onKey, true);
      if (LV.Save && LV.Save.register) {
        LV.Save.register('inventory', {
          save: (g) => {
            const I = g.inventory;
            return { items: Object.assign({}, I.items), equip: Object.assign({}, I.equip), chests: Object.keys(I.chests),
              stock: JSON.parse(JSON.stringify(I.stock)), stockDay: I.stockDay, rested: Math.round(I.rested), sold: Object.assign({}, I.sold) };
          },
          load: (g, d) => {
            const I = g.inventory;
            I.items = {};
            // bozuk kayıt: yalnız bilinen eşya, sonlu pozitif adet; adet 999'la sınırlı (|0 taşması eksi sayı üretiyordu)
            const its = d.items && typeof d.items === 'object' ? d.items : {};
            for (const id in its) { const n = its[id]; if (ITEMS[id] && typeof n === 'number' && isFinite(n) && n >= 1) I.items[id] = Math.min(999, Math.floor(n)); }
            for (const s of ['weapon', 'armor', 'charm']) { const id = d.equip && d.equip[s]; I.equip[s] = id && ITEMS[id] && I.items[id] ? id : null; }
            if (!I.equip.weapon) { if (!I.items.gezgin_kilici) I.items.gezgin_kilici = 1; I.equip.weapon = 'gezgin_kilici'; }
            I.stock = {};
            for (const sid in d.stock && typeof d.stock === 'object' ? d.stock : {}) if (SHOPS[sid] && d.stock[sid] && typeof d.stock[sid] === 'object') { I.stock[sid] = {}; for (const id in d.stock[sid]) if (ITEMS[id]) I.stock[sid][id] = Math.max(0, Math.min(999, d.stock[sid][id] | 0)); }
            I.stockDay = d.stockDay | 0; I.rested = Math.max(0, Math.min(600, +d.rested || 0));
            I.sold = {}; for (const id in d.sold || {}) if (ITEMS[id] && +d.sold[id] > 0) I.sold[id] = +d.sold[id];
            I.chests = {};
            for (const id of Array.isArray(d.chests) ? d.chests : []) { if (typeof id !== 'string') continue; I.chests[id] = 1; const c = st.chests.find((x) => x.def.id === id); if (c) openChest(g, c, false); }
            recalc(); syncHud();
          },
        }, 36);
      }
    },

    /** main.step (Progression.update'ten sonra): hızlı yuvalar, iksir beklemesi, azık, Dinç süresi, günlük stok. */
    update(game, dt) {
      const I = game.inventory, p = game.player;
      if (st.potCd > 0) st.potCd -= dt;
      // pazar doygunluğu oynanış süresiyle erir (60 sn'de bir satış); gün değişimi / uyku sıfırlamaz
      if (I.sold) for (const id in I.sold) { I.sold[id] -= dt / 60; if (I.sold[id] <= 0) delete I.sold[id]; }
      if (st.regenT > 0 && p && !p.dead) { st.regenT -= dt; p.hp = Math.min(p.maxHp, p.hp + st.regenRate * dt); }
      if (I.rested > 0) {
        const was = Math.ceil(I.rested);
        I.rested -= dt;
        if (I.rested <= 0) { I.rested = 0; recalc(); toast('Dinçliğin geçti.', 'info'); }
        if (Math.ceil(I.rested) !== was) syncHud();
      }
      if (p && !p.dead) {
        const In = LV.Input;
        if (In.pressed('Digit3') || In.pressed('Numpad3')) quickHeal();
        if (In.pressed('Digit4') || In.pressed('Numpad4')) quickMana();
      }
      restockIfNewDay();
    },

    count: (id) => count(id), add: (id, n) => { add(id, n); syncHud(); }, take: (id, n) => { const r = take(id, n); syncHud(); return r; },
    equip, unequip, use, buy, sell, canBuy, canSell, canEquip, buyPrice, sellPrice,
    open, openTrade, close, isOpen, innMenu, rest, shopOpen, HOURS,
    chests: () => st.chests, keeper: () => st.keeper,
    /** Yere ganimet kesesi bırakır (av, P1.4). */
    dropLoot(game, x, y, id) { if (ITEMS[id] && (game || G)) (game || G).add(new LootBag(x, y, id)); },
  };

  LV.Inventory = Inventory;
})();

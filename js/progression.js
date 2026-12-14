/* Karakter gelişimi (LV.Progression): tecrübe, seviye, dört dallı yetenek ağacı.
   - Tecrübe kaynakları: düşman öldürme (tür tablosu ya da e.xpValue), 'xp' olayı (görevler, dikilitaşlar…), yeni bölge keşfi.
   - Yetenekler oyuncuya yalnızca sayısal çarpanlar yazar: player.mods. Diğer modüller bunları varsayılanlarıyla okur
     (mods yoksa oyun eskisi gibi davranır). Seviye kazançları ve "Derin Nefes" azami değerleri doğrudan artırır;
     bunlar kayıtta 'player' bölümüyle gelir, burada yeniden uygulanmaz.
   - Kayıt: 'progress' bölümü (order 35, player'dan önce). */
(function () {
  'use strict';
  const MAX_LEVEL = 20;
  const LEVEL_GAIN = { maxHp: 8, maxStamina: 4, maxMana: 5 };
  const TIER2_LEVEL = 3;              // ikinci kademe yetenekler için gereken seviye
  const KILL_XP = { bandit: 25, banditLeader: 90 };
  const REGION_XP = 25;
  const KILL_HEAL = 8;

  /** Seviye L'den L+1'e gereken tecrübe */
  function xpToNext(L) { const k = L - 1; return 40 + 25 * k + 5 * k * k; }
  // Denge (final D5): bir kerelik içerik ≈2580 tecrübe (kronikçi mührüyle biraz fazlası) → ~Sv 10, 9 puan; toplam 28 kademe, MAX_LEVEL içerikle ulaşılmaz.

  /* Varsayılan çarpanlar: mods hiç yoksa modüllerin kullandığı değerlerle aynıdır. */
  const DEFAULT_MODS = {
    sword: 1, attackCd: 1, attackSt: 1, heavy: 1.4, heavyArc: 1.15, killHeal: 0,
    firePower: 1, fireCost: 1, burnTime: 1,
    throwSpeed: 1, tkMana: 1, grabRange: 1, holdDist: 1, impact: 1,
    mountSpeed: 1, mountAccel: 1, spurCost: 18, spurTime: 1, trample: 1,
    // donanım / tüketilebilir etkileri (LV.Inventory mod kaynağı)
    range: 1, arc: 1, knock: 1, burnOnHit: 0,
    moveSpeed: 1, dashSt: 1, staminaRegen: 1, manaRegen: 1, goldFind: 1, sellBonus: 1,
    // savunma (P2.1): blok dayanıklılık bedeli, parry penceresi, karşı darbe çarpanı — Entities tavanlarla okur
    blockCost: 1, parryWin: 1, riposte: 1,
  };
  /** Ek çarpan kaynakları (envanter, geçici etkiler): fn(game, mods) — recalc sırasında yetenekten sonra çağrılır. */
  const modSources = [];

  const pct = (v) => '%' + Math.round(v);
  /* Yetenek ağacı. apply(m, r): r kademe için çarpanları değiştirir. onLearn: öğrenildiği an kalıcı etki. */
  const TREE = [
    { id: 'sword', name: 'Çelik Yolu', sub: 'Kılıç', skills: [
      { id: 'keskin', name: 'Keskin Ağız', max: 3, tier: 1,
        flavor: 'Borin hep söyler: kör kılıç, kınında taşınan bir taştır.',
        eff: (r) => `Kılıç hasarı +${pct(10 * r)}`,
        apply: (m, r) => { m.sword *= 1 + 0.10 * r; } },
      { id: 'akici', name: 'Akıcı Duruş', max: 2, tier: 1,
        flavor: 'Nefesini kılıcın ritmine bağla; kol yorulmadan iş biter.',
        eff: (r) => `Vuruş arası −${pct(10 * r)}, vuruş dayanıklılığı −${pct(25 * r)}, blok bedeli −${pct(15 * r)}`,
        apply: (m, r) => { m.attackCd *= 1 - 0.10 * r; m.attackSt *= 1 - 0.25 * r; m.blockCost *= 1 - 0.15 * r; } },
      { id: 'ruzgar', name: 'Kesen Rüzgâr', max: 1, tier: 2, req: { keskin: 2 },
        flavor: 'Üçüncü vuruş artık uyarı sayılmaz.',
        eff: () => 'Ağır vuruş hasarı ×1,4 yerine ×1,9; yay genişler; karşı darbe +%25',
        apply: (m) => { m.heavy = 1.9; m.heavyArc = 1.4; m.riposte *= 1.25; } },
      { id: 'kanbedeli', name: 'Kan Bedeli', max: 1, tier: 2, req: { akici: 1 },
        flavor: 'Düşen her rakip, sana biraz nefes bırakır.',
        eff: () => `Kılıçla devirdiğin her düşman +${KILL_HEAL} can`,
        apply: (m) => { m.killHeal = KILL_HEAL; } },
    ] },
    { id: 'fire', name: 'Kor Yolu', sub: 'Ateş', skills: [
      { id: 'koryuregi', name: 'Kor Yüreği', max: 3, tier: 1,
        flavor: 'İçindeki kıvılcım büyüdükçe avucun ısınır.',
        eff: (r) => `Ateş Kıvılcımı gücü +${pct(15 * r)}`,
        apply: (m, r) => { m.firePower *= 1 + 0.15 * r; } },   // 0,12→0,15 (D5): yanma güçten etkilenmediği için kademe değeri çok düşüktü
      { id: 'sabirli', name: 'Sabırlı Alev', max: 2, tier: 1,
        flavor: 'Az odunla ısıtmayı bilen ocak, gece boyu yanar.',
        eff: (r) => `Ateş Kıvılcımı mana bedeli −${pct(15 * r)}`,
        apply: (m, r) => { m.fireCost *= 1 - 0.15 * r; } },
      { id: 'karaiz', name: 'Kara İz', max: 1, tier: 2, req: { koryuregi: 2 },
        flavor: 'Dokunduğun yerden duman kolay kolay çekilmez.',
        eff: () => 'Tutuşturduğun düşmanlar +%60 daha uzun yanar',
        apply: (m) => { m.burnTime = 1.6; } },
      { id: 'kulbekcisi', name: 'Kül Bekçisi', max: 1, tier: 2, req: { sabirli: 1 },
        flavor: 'Kendi yaktığın ateş artık seni tanıyor.',
        eff: () => 'Ateş hasarına %50 direnç',
        apply: (m) => { m.resist.fire = 0.5; } },
    ] },
    { id: 'mind', name: 'Zihin Yolu', sub: 'Telekinezi', skills: [
      { id: 'zihin', name: 'Zihin Yumruğu', max: 3, tier: 1,
        flavor: 'Taşı kaldıran kol değil, irade.',
        eff: (r) => `Fırlatma hızı +${pct(12 * r)}`,
        apply: (m, r) => { m.throwSpeed *= 1 + 0.12 * r; } },
      { id: 'durgun', name: 'Durgun Su', max: 2, tier: 1,
        flavor: 'Sakin zihin yükü daha az hisseder.',
        eff: (r) => `Telekinezi mana tüketimi −${pct(25 * r)}`,
        apply: (m, r) => { m.tkMana *= 1 - 0.25 * r; } },
      { id: 'uzunel', name: 'Uzun El', max: 1, tier: 2, req: { durgun: 1 },
        flavor: 'Gözünün eriştiği yere elin de erişir.',
        eff: () => 'Kavrama menzili +%40, taşıma mesafesi +%30',
        apply: (m) => { m.grabRange = 1.4; m.holdDist = 1.3; } },
      { id: 'goktasi', name: 'Göktaşı', max: 1, tier: 2, req: { zihin: 2 },
        flavor: 'Bıraktığın şey yere değil, hedefe düşer.',
        eff: () => 'Fırlatılan nesnelerin çarpma hasarı +%50',
        apply: (m) => { m.impact = 1.5; } },
    ] },
    { id: 'ride', name: 'Eyer Yolu', sub: 'Binicilik', skills: [
      { id: 'derinnefes', name: 'Derin Nefes', max: 3, tier: 1,
        flavor: 'Uzun yolun yolcusu soluğunu tartarak harcar.',
        eff: (r) => `Azami dayanıklılık +${15 * r}`,
        apply: () => {},
        onLearn: (p) => { p.maxStamina += 15; p.stamina = Math.min(p.maxStamina, p.stamina + 15); } },
      { id: 'dortnala', name: 'Dörtnala', max: 2, tier: 1,
        flavor: 'At, binicisinin sabırsızlığını dizginlerden duyar.',
        eff: (r) => `Binek azami hızı +${pct(8 * r)}, ivme +${pct(10 * r)}`,
        apply: (m, r) => { m.mountSpeed *= 1 + 0.08 * r; m.mountAccel *= 1 + 0.10 * r; } },
      { id: 'mahmuz', name: 'Mahmuz Ustası', max: 1, tier: 2, req: { dortnala: 1 },
        flavor: 'Doğru anda dokunan topuk kırbaçtan iyidir.',
        eff: () => 'Mahmuz bedeli 18 yerine 9 dayanıklılık, süresi 1,6 sn',
        apply: (m) => { m.spurCost = 9; m.spurTime = 1.6; } },
      { id: 'demirnal', name: 'Demir Nal', max: 1, tier: 2, req: { dortnala: 2 },
        flavor: 'Önüne çıkan, nal sesini son kez duyar.',
        eff: () => 'Binekle çiğneme hasarı +%60',
        apply: (m) => { m.trample = 1.6; } },
    ] },
  ];
  const SKILL = {};
  for (const b of TREE) for (const s of b.skills) { s.branch = b.id; SKILL[s.id] = s; }

  let G = null, regionT = 0;
  const UIX = { panel: null, tree: null, head: null, tip: null, hud: null, hudLv: null, hudFill: null, hudTxt: null, hudPts: null, back: 'play' };

  function emit(name, data) { if (G && G.events) G.events.emit(name, data); }
  function toast(text, kind) { emit('toast', { text, kind: kind || 'info' }); }
  function audio(n, o) { if (LV.Audio && LV.Audio.play) LV.Audio.play(n, o); }

  function freshState() { return { level: 1, xp: 0, points: 0, skills: {}, regions: {} }; }
  function rank(id) { return (G && G.progress && G.progress.skills[id]) || 0; }

  /** player.mods'u öğrenilmiş yeteneklerden yeniden kurar. */
  function recalc(game) {
    const p = game.player;
    if (!p) return;
    const m = Object.assign({}, DEFAULT_MODS);
    m.resist = {};
    const sk = game.progress.skills;
    for (const id in sk) { const s = SKILL[id]; if (s && sk[id] > 0) s.apply(m, Math.min(sk[id], s.max)); }
    for (const fn of modSources) { try { fn(game, m); } catch (err) { console.error('[mods]', err); } }
    p.mods = m;
  }

  /* ---------------- tecrübe ---------------- */
  function grant(game, amount, opt) {
    const P = game.progress, p = game.player;
    amount = Math.round(+amount || 0);
    if (!P || amount <= 0 || P.level >= MAX_LEVEL) return 0;
    P.xp += amount;
    const o = opt || {};
    if (game.particles && p) {
      const x = o.x !== undefined ? o.x : p.x, y = o.y !== undefined ? o.y : p.y;
      LV.Particles.text(game, x, y - 34, '+' + amount + ' tecrübe', '#f3dc9a', 12);
    }
    let gained = 0;
    while (P.level < MAX_LEVEL && P.xp >= xpToNext(P.level)) {
      P.xp -= xpToNext(P.level);
      P.level++; P.points++; gained++;
      if (p) {
        p.maxHp += LEVEL_GAIN.maxHp; p.maxStamina += LEVEL_GAIN.maxStamina; p.maxMana += LEVEL_GAIN.maxMana;
        if (!p.dead) { p.hp = p.maxHp; p.stamina = p.maxStamina; p.mana = p.maxMana; }
      }
    }
    if (P.level >= MAX_LEVEL) P.xp = 0;
    if (gained) levelUpFx(game, gained);
    emit('xpgain', { amount, level: P.level, reason: o.reason || '' });
    syncHud();
    if (isOpen()) render();
    return gained;
  }

  function levelUpFx(game, n) {
    const P = game.progress, p = game.player;
    audio('quest');
    if (p && game.particles) {
      LV.Particles.burst(game, p.x, p.y - 10, 46, { color: '#ffd77a', glow: true, speed: 300, life: 1.0, size: 2.6, drag: 2.4 });
      LV.Particles.burst(game, p.x, p.y - 10, 18, { color: '#fff4d0', glow: true, speed: 140, life: 1.3, size: 2, drag: 1.6 });
      LV.Particles.text(game, p.x, p.y - 58, 'Seviye ' + P.level + '!', '#ffe08a', 22);
    }
    if (LV.Combat && LV.Combat.shake) LV.Combat.shake(game, 4);
    const pts = n > 1 ? `${n} yetenek puanı` : 'bir yetenek puanı';
    toast(`Seviye ${P.level}. Can, dayanıklılık ve mana tazelendi; ${pts} kazandın. [K] Yetenekler`, 'quest');
    emit('levelup', { level: P.level, points: P.points });
  }

  function onKill(d) {
    const g = G, p = g && g.player, t = d && d.target;
    if (!p || !t || d.source !== p) return;
    const xp = typeof t.xpValue === 'number' ? t.xpValue : (KILL_XP[t.type] || 0);
    if (xp > 0) grant(g, xp, { x: t.x, y: t.y, reason: 'kill' });
    const heal = p.mods && p.mods.killHeal;
    if (heal && d.kind === 'slash' && t.kind === 'actor' && !p.dead) {
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + heal);
      if (p.hp > before && g.particles) LV.Particles.text(g, p.x, p.y - 24, '+' + Math.round(p.hp - before), '#8fe08a', 13);
    }
  }

  /* ---------------- öğrenme ---------------- */
  function canLearn(game, id) {
    const s = SKILL[id], P = game && game.progress;
    if (!s || !P) return { ok: false, reason: 'Bilinmeyen yetenek.' };
    const r = P.skills[id] || 0;
    if (r >= s.max) return { ok: false, reason: 'Bu yeteneği tamamen öğrendin.' };
    if (s.tier === 2 && P.level < TIER2_LEVEL) return { ok: false, reason: `Seviye ${TIER2_LEVEL} gerekli.` };
    for (const k in s.req || {}) {
      if ((P.skills[k] || 0) < s.req[k]) return { ok: false, reason: `Önce ${SKILL[k].name} (${s.req[k]}. kademe).` };
    }
    if (P.points < 1) return { ok: false, reason: 'Yetenek puanın yok.' };
    return { ok: true };
  }

  function learn(game, id) {
    const c = canLearn(game, id);
    if (!c.ok) return c;
    const s = SKILL[id], P = game.progress;
    P.points--;
    P.skills[id] = (P.skills[id] || 0) + 1;
    if (s.onLearn && game.player) s.onLearn(game.player);
    recalc(game);
    audio('stone');
    toast(s.max > 1 ? `${s.name} (${P.skills[id]}. kademe) öğrenildi.` : `${s.name} öğrenildi.`, 'good');
    emit('skill', { id, rank: P.skills[id] });
    syncHud();
    if (isOpen()) render();
    return { ok: true };
  }

  /* ---------------- bölge keşfi ---------------- */
  function checkRegion(game) {
    const p = game.player, P = game.progress;
    if (!p || p.dead) return;
    let name = '';
    try { name = game.world.regionAt(p.x, p.y) || ''; } catch (e) { return; }
    if (!name || P.regions[name]) return;
    P.regions[name] = 1;
    toast(`Yeni yer: ${name}`, 'info');
    grant(game, REGION_XP, { reason: 'region' });
  }

  /* ---------------- arayüz ---------------- */
  const SIGIL = {
    sword: '<svg viewBox="0 0 24 24"><path d="M12 2 14 5V15H10V5Z" fill="#e8e1cf" stroke="#8a7a5a" stroke-width=".8"/><path d="M6 15H18V17H6Z" fill="#d4a64a"/><path d="M11 17H13V21H11Z" fill="#6b4422"/><circle cx="12" cy="22" r="1.3" fill="#d4a64a"/></svg>',
    fire: '<svg viewBox="0 0 24 24"><path d="M12 2C13 7 18 9 18 15A6 6 0 0 1 6 15C6 11 9 10 9 6 11 8 11 10 12 11 13 8 12 5 12 2Z" fill="#ff8a3a"/><path d="M12 11C13 14 15 15 15 17A3 3 0 0 1 9 17C9 15 11 14 12 11Z" fill="#ffe08a"/></svg>',
    mind: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="10" ry="6" fill="none" stroke="#9fd8ff" stroke-width="1.4"/><circle cx="12" cy="12" r="3.6" fill="#b893ff"/><circle cx="12" cy="12" r="1.4" fill="#fff"/></svg>',
    ride: '<svg viewBox="0 0 24 24"><path d="M6 4C3 9 4 17 8 21H10L9 18C7 15 7 10 9 6H15C17 10 17 15 15 18L14 21H16C20 17 21 9 18 4Z" fill="#c9b07a" stroke="#6b5530" stroke-width=".8"/><circle cx="7.5" cy="9" r=".9" fill="#3a2a14"/><circle cx="16.5" cy="9" r=".9" fill="#3a2a14"/><circle cx="7" cy="14" r=".9" fill="#3a2a14"/><circle cx="17" cy="14" r=".9" fill="#3a2a14"/></svg>',
  };
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function buildUI() {
    const root = document.getElementById('hud');
    if (!root) return;
    // HUD: seviye + tecrübe çubuğu (mana çubuğunun altında)
    const mp = root.querySelector('.tl .b-mp');
    if (mp) {
      const w = document.createElement('div');
      w.className = 'xpb';
      w.title = 'Tecrübe · [K] Yetenekler';
      w.innerHTML = '<span class="xp-lv">Sv <b>1</b></span><div class="xp-t"><i class="xp-f"></i><span class="xp-v"></span></div><span class="xp-pts"><b class="cap">K</b><em></em></span>';
      mp.insertAdjacentElement('afterend', w);
      UIX.hud = w; UIX.hudLv = w.querySelector('.xp-lv b'); UIX.hudFill = w.querySelector('.xp-f');
      UIX.hudTxt = w.querySelector('.xp-v'); UIX.hudPts = w.querySelector('.xp-pts em');
      w.addEventListener('click', () => { if (G && G.state === 'play') open(); });
    }
    // yetenek paneli
    const panel = document.createElement('div');
    panel.className = 'sk-panel';
    let tree = '';
    for (const b of TREE) {
      tree += `<section class="sk-br br-${b.id}"><header><i class="sk-sig">${SIGIL[b.id]}</i><b>${b.name}</b><em>${b.sub}</em></header>`;
      for (const tier of [1, 2]) {
        if (tier === 2) tree += '<div class="sk-link"><i></i></div>';
        tree += '<div class="sk-tier">';
        for (const s of b.skills) if (s.tier === tier) tree += `<button class="sk-node" data-sk="learn" data-id="${s.id}"></button>`;
        tree += '</div>';
      }
      tree += '</section>';
    }
    panel.innerHTML = '<div class="sk-box"><div class="t-orn"><i></i><b></b><i></i></div><h3 class="sk-title">Yetenekler</h3>' +
      '<div class="sk-head"></div><div class="sk-tree">' + tree + '</div>' +
      '<div class="sk-foot"><div class="sk-tip"></div><button class="btn" data-sk="close">Kapat</button></div>' +
      '<div class="sk-hint"><span class="cap">K</span> / <span class="cap cap-w">Esc</span> kapat</div></div>';
    root.appendChild(panel);
    UIX.panel = panel; UIX.head = panel.querySelector('.sk-head'); UIX.tip = panel.querySelector('.sk-tip');
    UIX.nodes = {};
    panel.querySelectorAll('.sk-node').forEach((n) => { UIX.nodes[n.getAttribute('data-id')] = n; });
    panel.addEventListener('click', onClick);
    panel.addEventListener('mouseover', (e) => {
      const n = e.target.closest ? e.target.closest('.sk-node') : null;
      if (n) showTip(n.getAttribute('data-id'));
    });
    // duraklat menüsü düğmesi
    const pBtns = root.querySelector('.scr-pause .p-btns');
    if (pBtns) {
      const b = document.createElement('button');
      b.className = 'btn'; b.setAttribute('data-sk', 'open'); b.textContent = 'Yetenekler';
      pBtns.insertBefore(b, pBtns.children[1] || null);
      b.addEventListener('click', (e) => { e.stopPropagation(); audio('ui'); open(); });
    }
  }

  function showTip(id) {
    const s = SKILL[id];
    if (!s || !UIX.tip) return;
    const r = rank(id), c = canLearn(G, id);
    let h = `<b>${s.name}</b> <i>“${esc(s.flavor)}”</i><br>`;
    if (r > 0) h += `<span class="now">Şimdi: ${esc(s.eff(r))}</span> `;
    if (r < s.max) h += `<span class="nx">${r > 0 ? 'Sonraki' : 'Öğrenince'}: ${esc(s.eff(r + 1))}</span>`;
    if (!c.ok && r < s.max) h += ` <span class="rq">${esc(c.reason)}</span>`;
    UIX.tip.innerHTML = h;
  }

  function render() {
    if (!UIX.panel || !G) return;
    const P = G.progress, need = P.level >= MAX_LEVEL ? 1 : xpToNext(P.level);
    const f = P.level >= MAX_LEVEL ? 1 : P.xp / need;
    UIX.head.innerHTML = `<span class="sk-lv">Seviye <b>${P.level}</b></span>` +
      `<div class="sk-xp"><i style="width:${(f * 100).toFixed(1)}%"></i><span>${P.level >= MAX_LEVEL ? 'Azami seviye' : P.xp + ' / ' + need + ' tecrübe'}</span></div>` +
      `<span class="sk-pts${P.points > 0 ? ' has' : ''}">Yetenek puanı <b>${P.points}</b></span>`;
    for (const id in UIX.nodes) {
      const s = SKILL[id], n = UIX.nodes[id], r = rank(id), c = canLearn(G, id);
      let pips = '';
      for (let i = 0; i < s.max; i++) pips += `<i class="${i < r ? 'on' : ''}"></i>`;
      const cls = r >= s.max ? 'maxed' : c.ok ? 'avail' : (r > 0 ? 'learned' : 'locked');
      n.className = 'sk-node ' + cls + (r > 0 ? ' has' : '');
      n.innerHTML = `<b>${s.name}</b><span class="sk-pips">${pips}</span><span class="sk-eff">${esc(s.eff(Math.max(1, r)))}</span>` +
        (cls === 'locked' && P.points > 0 ? `<em class="sk-req">${esc(c.reason)}</em>` : '');
    }
    if (!UIX.tip.innerHTML) UIX.tip.innerHTML = '<i>Bir yeteneğin üzerine gel; ayrıntısı burada görünür. Öğrenmek için tıkla.</i>';
  }

  function syncHud() {
    if (!UIX.hud || !G) return;
    const P = G.progress, max = P.level >= MAX_LEVEL, need = max ? 1 : xpToNext(P.level);
    UIX.hudLv.textContent = P.level;
    UIX.hudFill.style.transform = `scaleX(${max ? 1 : Math.min(1, P.xp / need).toFixed(3)})`;
    UIX.hudTxt.textContent = max ? 'Azami' : `${P.xp}/${need}`;
    UIX.hudPts.textContent = P.points > 0 ? `${P.points} puan` : '';
    UIX.hud.classList.toggle('has-pts', P.points > 0);
  }

  function isOpen() { return !!(UIX.panel && UIX.panel.classList.contains('open')); }
  function open() {
    if (!G || !UIX.panel || isOpen()) return;
    if (G.state !== 'play' && G.state !== 'paused') return;
    UIX.back = G.state;
    UIX.tip.innerHTML = '';
    render();
    UIX.panel.classList.add('open');
    G.setState('skills');
  }
  function close() {
    if (!UIX.panel || !isOpen()) return;
    UIX.panel.classList.remove('open');
    if (G && G.state === 'skills') G.setState(UIX.back === 'paused' ? 'paused' : 'play');
  }

  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-sk]') : null;
    if (!b) return;
    e.stopPropagation();
    const act = b.getAttribute('data-sk');
    if (act === 'close') { audio('ui'); close(); return; }
    if (act === 'learn') {
      const id = b.getAttribute('data-id'), r = learn(G, id);
      if (!r.ok) { audio('ui'); b.classList.remove('deny'); void b.offsetWidth; b.classList.add('deny'); }
      showTip(id);
    }
  }

  function onKey(e) {
    if (!G || e.repeat) return;
    if (isOpen() && (e.code === 'Escape' || e.code === 'KeyK')) {
      e.preventDefault(); e.stopImmediatePropagation(); close(); return;
    }
    if (e.code === 'KeyK' && G.state === 'play') { e.preventDefault(); open(); }
  }

  /* ---------------- API ---------------- */
  const Progression = {
    TREE, MAX_LEVEL, DEFAULT_MODS, xpToNext,

    /** main.js boot: UI.init'ten sonra, Save.init'ten önce. */
    init(game) {
      G = game;
      game.progress = freshState();
      recalc(game);
      try { const r = game.world.regionAt(game.player.x, game.player.y); if (r) game.progress.regions[r] = 1; } catch (e) { /* yok */ }
      game.events.on('kill', onKill);
      game.events.on('xp', (d) => { if (d && d.amount > 0) grant(game, d.amount, d); });
      game.events.on('state', (d) => { if (d.to !== 'skills' && isOpen()) { UIX.panel.classList.remove('open'); } });
      buildUI();
      syncHud();
      window.addEventListener('keydown', onKey, true);
      if (LV.Save && LV.Save.register) {
        LV.Save.register('progress', {
          save: (g) => ({ level: g.progress.level, xp: g.progress.xp, points: g.progress.points,
            skills: Object.assign({}, g.progress.skills), regions: Object.keys(g.progress.regions) }),
          load: (g, d) => {
            const P = g.progress;
            P.level = Math.max(1, Math.min(MAX_LEVEL, d.level | 0 || 1));
            P.xp = Math.max(0, d.xp | 0); P.points = Math.max(0, d.points | 0);
            P.skills = {};
            for (const id in d.skills || {}) if (SKILL[id]) P.skills[id] = Math.min(SKILL[id].max, d.skills[id] | 0);
            if (Array.isArray(d.regions)) for (const r of d.regions) if (typeof r === 'string') P.regions[r] = 1;   // bozuk kayıtta dizi değilse atla
            recalc(g);
            syncHud();
          },
        }, 35);
      }
    },

    /** main.step (Quests.update'ten sonra): bölge keşfi. */
    update(game, dt) {
      regionT -= dt;
      if (regionT <= 0) { regionT = 0.5; checkRegion(game); }
    },

    /** Kayıt göçü (v1 → v2): ilerleme bölümü olmayan eski kayıtta kazanılmış tecrübeyi yapılmış işlerden hesaplar;
        sections.progress'i yazar ve seviye kazançlarını sections.player.stats'a ekler. */
    fromLegacy(sections) {
      let xp = 0;
      const q = sections.quests;
      const QX = (LV.Quests && LV.Quests.XP) || { quest: {}, obelisk: 0, stone: 0 };
      if (q) {
        for (const s of q.list || []) if (s.state === 'done') xp += QX.quest[s.id] || 0;
        xp += (q.obelisks || []).filter(Boolean).length * QX.obelisk;
        if (q.awakened) xp += QX.stone;
      }
      for (const r of sections.entities || []) {
        if (!r.gone) continue;
        const t = String(r.k).split('#')[0];
        xp += KILL_XP[t] || 0;
      }
      let level = 1, points = 0;
      while (level < MAX_LEVEL && xp >= xpToNext(level)) { xp -= xpToNext(level); level++; points++; }
      sections.progress = { level, xp: level >= MAX_LEVEL ? 0 : xp, points, skills: {}, regions: [] };
      const st = sections.player && sections.player.stats;
      if (st && level > 1) {
        const n = level - 1;
        if (typeof st.maxHp === 'number') { st.maxHp += LEVEL_GAIN.maxHp * n; st.hp = st.maxHp; }
        if (typeof st.maxStamina === 'number') st.maxStamina += LEVEL_GAIN.maxStamina * n;
        if (typeof st.maxMana === 'number') st.maxMana += LEVEL_GAIN.maxMana * n;
      }
      return sections.progress;
    },

    grant: (game, amount, opt) => grant(game, amount, opt),
    learn: (game, id) => learn(game, id),
    canLearn: (game, id) => canLearn(game, id),
    rank: (game, id) => ((game && game.progress && game.progress.skills[id]) || 0),
    recalc,
    /** Envanter gibi sistemler çarpan ekler; ekledikten / durum değişince recalc(game) çağırın. */
    addModSource(fn) { if (typeof fn === 'function' && modSources.indexOf(fn) < 0) modSources.push(fn); },
    open, close, isOpen,
  };

  LV.Progression = Progression;
})();

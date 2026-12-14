/* Arayüz: DOM HUD (barlar, altın, saat, bölge, aranma, görevler, kontrol çubuğu, istem, bildirimler),
   diyalog paneli, başlık/duraklat/ölüm ekranları, canlı minimap + büyük harita, dünya üstü görev işaretleri. */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const NPC_IDS = ['blacksmith', 'traveler'];
  const TYPE_SPEED = 70;           // karakter / sn

  let G = null, built = false;
  const $ = {};                    // DOM referansları
  const C = {                      // önbellekli son değerler (yalnızca değişince DOM'a yaz)
    state: null, rootCls: '', hit: 0, hitShown: -1, low: false,
    gold: null, clock: '', phase: '', region: '', regionCand: '', regionCandN: 0, lastBanner: '', bannerT: 0,
    wl: -1, cooling: null, coolF: -1, wstatus: '', qsig: null, qids: '', ctrlMask: -1, useLabel: '', prompt: undefined,
    activeQuests: [], fpsT: 0,
  };
  let uiT = 0, frameN = 0, slowA = 0, slowB = 0;
  let mapOpen = false, fpsOn = false, needResize = true;
  const MAP_BLOCK = new Set(['Digit1', 'Numpad1', 'Digit2', 'Numpad2', 'KeyE']);
  const toasts = [];
  const D = { open: false, data: null, opts: null, text: '', shown: 0, lastN: -1, typing: false, seq: 0 };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'));
  }
  function audio(n, o) { if (LV.Audio && LV.Audio.play) LV.Audio.play(n, o); }
  function tile() { return (LV.CFG && LV.CFG.TILE) || 32; }
  function darkness(game) {
    try { return (LV.Lighting && LV.Lighting.darkness && game.time) ? LV.Lighting.darkness(game) || 0 : 0; } catch (e) { return 0; }
  }

  /* ================= SVG / şablonlar ================= */
  const SWORD = '<svg class="sw" viewBox="0 0 24 64" aria-hidden="true"><path class="bl" d="M12 1.5 15.4 9V40H8.6V9Z"/><path class="fu" d="M12 9V37"/><rect class="gd" x="2.5" y="40" width="19" height="4.4" rx="2"/><rect class="gp" x="10" y="44.4" width="4" height="12.4" rx="1"/><circle class="pm" cx="12" cy="59.6" r="3.4"/></svg>';
  const CROWN = '<svg class="crown" viewBox="0 0 64 40" aria-hidden="true"><path class="cr" d="M6 33 3 9 18 21 32 3 46 21 61 9 58 33Z"/><rect class="cb" x="6" y="32" width="52" height="6" rx="1.6"/><circle class="cj" cx="32" cy="24" r="3.6"/><circle class="cj2" cx="18" cy="27.5" r="2.4"/><circle class="cj2" cx="46" cy="27.5" r="2.4"/><circle class="cj2" cx="3" cy="9" r="2"/><circle class="cj2" cx="32" cy="3" r="2.2"/><circle class="cj2" cx="61" cy="9" r="2"/></svg>';
  const EMBLEM = '<svg viewBox="0 0 48 56" aria-hidden="true"><defs>' +
    '<linearGradient id="lvEmbG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d2219"/><stop offset="1" stop-color="#2e0b08"/></linearGradient>' +
    '<linearGradient id="lvEmbF" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#d9531f"/><stop offset=".6" stop-color="#f6a23a"/><stop offset="1" stop-color="#ffe08a"/></linearGradient></defs>' +
    '<path d="M24 2 44 8V26C44 40 34 49 24 54 14 49 4 40 4 26V8Z" fill="url(#lvEmbG)" stroke="#d4a64a" stroke-width="2"/>' +
    '<path d="M24 5.6 41 10.6V26C41 38 32.6 46 24 50.4 15.4 46 7 38 7 26V10.6Z" fill="none" stroke="#8a6a2e" stroke-width="1"/>' +
    '<path d="M13 22 12 13 17.5 17.5 24 10 30.5 17.5 36 13 35 22Z" fill="#d4a64a" stroke="#f6dc8a" stroke-width=".8"/>' +
    '<path class="emb-fl" d="M24 45C17 41 18 34 22 30 22 34 24 35 25 34 24 31 26 28 28 26 28 31 31 33 30 38 29.5 42 27 44 24 45Z" fill="url(#lvEmbF)"/>' +
    '<path d="M15 47H33" stroke="#7a6a5a" stroke-width="1.6" stroke-linecap="round"/></svg>';

  const CONTROLS = [
    { id: 'move', keys: ['W', 'A', 'S', 'D'], label: 'Hareket' },
    { id: 'atk', mouse: true, label: 'Kılıç' },
    { id: 'block', mouse: 'right', label: 'Blok' },
    { id: 'dash', keys: ['Shift'], label: 'Atılma', wide: true },
    { id: 'fire', keys: ['1'], label: 'Ateş Kıvılcımı', gem: 'fire' },
    { id: 'tk', keys: ['2'], label: 'Telekinezi', gem: 'tk' },
    { id: 'use', keys: ['E'], label: 'Etkileşim/Bin' },
    { id: 'map', keys: ['M'], label: 'Harita' },
    { id: 'inv', keys: ['I'], label: 'Heybe' },
    { id: 'skills', keys: ['K'], label: 'Yetenekler' },
    { id: 'menu', keys: ['Esc'], label: 'Menü', wide: true },
  ];

  function controlsHTML() {
    let h = '';
    for (let i = 0; i < CONTROLS.length; i++) {
      const c = CONTROLS[i];
      h += `<div class="ck" data-c="${c.id}">`;
      if (c.mouse) h += `<span class="mouse${c.mouse === 'right' ? ' mouse-r' : ''}"><i></i></span><span class="cap cap-w">${c.mouse === 'right' ? 'Sağ Tık' : 'Sol Tık'}</span>`;
      else for (let k = 0; k < c.keys.length; k++) h += `<span class="cap${c.wide ? ' cap-w' : ''}">${c.keys[k]}</span>`;
      if (c.gem) h += `<i class="gem gem-${c.gem}"></i>`;
      h += `<em class="cl">${c.label}</em></div>`;
      if (i < CONTROLS.length - 1) h += '<i class="sep"></i>';
    }
    return h;
  }

  function controlsListHTML() {
    const rows = [
      ['WASD / Yön tuşları', 'Yürü · binekteyken sür (W gaz, S fren/geri, A/D dönüş)'],
      ['Sol Tık', 'Kılıç savur (geri savurma)'],
      ['Sağ Tık (basılı tut)', 'Blok — önden gelen darbeyi azaltır, dayanıklılık yer. Tam vaktinde kaldırırsan savuşturur: rakip sendeler, sonraki vuruşun karşı darbe olur. Kızıl işaretli saldırı bloklanmaz, kaç'],
      ['Shift / Space', 'Atılma — dayanıklılık harcar'],
      ['1', 'Ateş Kıvılcımı — fare yönüne ateş topu; kuru ot, çalı, barikat ve yağ fıçılarını tutuşturur'],
      ['2 (basılı tut)', 'Telekinezi — kaya/fıçı kaldır, fareyle taşı, bırakınca fırlat'],
      ['E', 'Konuş · incele · ata/arabaya bin ya da in'],
      ['M', 'Büyük harita'],
      ['K', 'Yetenekler (seviye atlayınca yetenek puanı harca)'],
      ['I', 'Heybe — eşyalar, kuşanma, iksirler'],
      ['3 / 4', 'Şifa / mana özü kullan'],
      ['F5 / F9', 'Hızlı kayıt / hızlı yükle'],
      ['Esc', 'Duraklat · diyaloğu kapat'],
      ['F3', 'FPS göstergesi'],
    ];
    let h = '<table class="ctab">';
    for (let i = 0; i < rows.length; i++) h += `<tr><td><span class="cap cap-w">${esc(rows[i][0])}</span></td><td>${esc(rows[i][1])}</td></tr>`;
    return h + '</table>';
  }

  function embersHTML() {
    let h = '<div class="embers">';
    for (let i = 0; i < 18; i++) {
      const left = (i * 53) % 100, delay = ((i * 37) % 90) / 10, dur = 7 + ((i * 13) % 6), size = 2 + (i % 3);
      h += `<i style="left:${left}%;animation-delay:-${delay}s;animation-duration:${dur}s;width:${size}px;height:${size}px"></i>`;
    }
    return h + '</div>';
  }

  function buildDOM(root) {
    let swords = '';
    for (let i = 0; i < 5; i++) swords += SWORD;
    root.innerHTML =
      // vinyetler
      '<div class="vig vig-low"></div><div class="vig vig-hit"></div>' +
      // sol üst
      '<div class="tl g"><div class="emb">' + EMBLEM + '</div><div class="vit">' +
      '<div class="bar b-hp"><i class="lag"></i><i class="fill"></i><span class="bn">Can</span><span class="bv"></span></div>' +
      '<div class="bar b-st"><i class="lag"></i><i class="fill"></i><span class="bn">Dayanıklılık</span><span class="bv"></span></div>' +
      '<div class="bar b-mp"><i class="lag"></i><i class="fill"></i><span class="bn">Mana</span><span class="bv"></span></div>' +
      '<div class="row2"><span class="gold"><i class="coin"></i><b class="gv">0</b><em class="gpop"></em></span>' +
      '<span class="clock"><i class="sky s-day"></i><b class="ct">--:--</b><em class="cp"></em></span></div>' +
      '<div class="region"><i class="rg-dot"></i><span class="rg"></span></div>' +
      '</div></div>' +
      // sağ üst
      '<div class="tr g"><div class="wanted"><div class="w-title">Kraliyet Aranma Seviyesi</div>' +
      '<div class="w-row"><div class="w-swords">' + swords + '</div><div class="w-crown">' + CROWN + '</div></div>' +
      '<div class="w-cool"><i></i></div><div class="w-status">Yasa seni aramıyor</div><div class="w-rep"></div></div>' +
      '<div class="quests"><div class="q-head"><span>Aktif Görevler</span></div><div class="q-list"></div></div></div>' +
      // minimap
      '<div class="mm g"><canvas class="mm-cv"></canvas><div class="mm-ring"></div><div class="mm-n">K</div><div class="mm-tag">M · Harita</div></div>' +
      // alt orta
      '<div class="bottom g"><div class="prompt"><span class="cap">E</span><span class="pt"></span></div>' +
      '<div class="ctrl">' + controlsHTML() + '</div></div>' +
      // bölge başlığı
      '<div class="rbanner"><div class="rb-small"></div><div class="rb-big"></div><div class="rb-orn"><i></i></div><div class="rb-sub"></div></div>' +
      // bildirimler
      '<div class="toasts"></div>' +
      // diyalog
      '<div class="dlg"><div class="dlg-plate"><span class="dlg-name"></span><span class="dlg-role"></span></div>' +
      '<div class="dlg-text"><span class="ds"></span><span class="dh"></span></div><div class="dlg-opts"></div>' +
      '<div class="dlg-hint">Space / E: geç · 1–4: seç · Esc: kapat</div></div>' +
      // büyük harita
      '<div class="bigmap"><div class="bm-frame"><div class="bm-title">Vadi Haritası</div><canvas class="bm-cv"></canvas>' +
      '<div class="bm-legend"><span><i class="lg lg-p"></i>Sen</span><span><i class="lg lg-q"></i>Görev</span><span><i class="lg lg-g"></i>Muhafız</span>' +
      '<span><i class="lg lg-v"></i>Köylü</span><span><i class="lg lg-b"></i>Haydut</span><span><i class="lg lg-m"></i>At / Araba</span></div>' +
      '<div class="bm-hint">M / Esc: kapat</div></div></div>' +
      // başlık ekranı
      '<div class="scr scr-title">' + embersHTML() + '<div class="t-box">' +
      '<div class="t-orn"><i></i><b></b><i></i></div><h1>Vadi\'nin Yasası</h1><h2>Kül ve Taç</h2>' +
      '<p class="t-intro">Taç küle döndüğünde yasa da rüzgâra karıştı. Oakhaven\'ın taş yollarında muhafızlar hâlâ kralın adını anar; ' +
      'kuzeyde, Fısıldayan Vadi\'nin kuru otlukları arasında ise haydutlar ve unutulmuş taşlar bekler. ' +
      'Kadim dikilitaşlar geceleri yeniden parlamaya başladı... ve sen, tam o gece geldin.</p>' +
      '<button class="btn btn-main" data-act="start">Yolculuğa Başla</button><div class="t-enter">ya da <span class="cap cap-w">Enter</span></div>' +
      '<div class="t-ctrls"><span><b class="cap">WASD</b> Hareket</span><span><b class="cap cap-w">Sol Tık</b> Kılıç</span><span><b class="cap cap-w">Shift</b> Atılma</span>' +
      '<span><b class="cap">1</b> Ateş</span><span><b class="cap">2</b> Telekinezi</span><span><b class="cap">E</b> Etkileşim/Bin</span><span><b class="cap">M</b> Harita</span></div>' +
      '</div></div>' +
      // duraklat
      '<div class="scr scr-pause"><div class="p-box"><div class="t-orn"><i></i><b></b><i></i></div><h3>Duraklatıldı</h3>' +
      '<div class="p-btns"><button class="btn" data-act="resume">Devam</button><button class="btn" data-act="settings">Ayarlar</button><button class="btn" data-act="controls">Kontroller</button></div>' +
      settingsHTML() +
      '<div class="p-ctrls">' + controlsListHTML() + '</div><div class="p-hint"><span class="cap cap-w">Esc</span> devam et</div></div></div>' +
      // ölüm
      '<div class="scr scr-dead"><div class="d-box"><h3>Düştün...</h3><p class="d-sub">Vadi bir yolcuyu daha toprağına çekti. Ama yasa henüz yazılmadı.</p>' +
      '<p class="d-lost"></p><button class="btn btn-main" data-act="respawn">Yeniden Doğ</button></div></div>' +
      // fps
      '<div class="fps"></div>';

    const q = (s) => root.querySelector(s);
    $.root = root;
    $.vigHit = q('.vig-hit'); $.vigLow = q('.vig-low');
    $.bars = {};
    [['hp', '.b-hp'], ['st', '.b-st'], ['mp', '.b-mp']].forEach(([k, s]) => {
      const el = q(s);
      $.bars[k] = { el, fill: el.querySelector('.fill'), lagEl: el.querySelector('.lag'), val: el.querySelector('.bv'), f: -1, lag: 1, lagShown: -1, hold: 0, v: null, m: null };
    });
    $.gold = q('.gold'); $.gv = q('.gv'); $.gpop = q('.gpop');
    $.sky = q('.sky'); $.ct = q('.ct'); $.cp = q('.cp'); $.rg = q('.rg');
    $.wanted = q('.wanted'); $.swords = root.querySelectorAll('.w-swords .sw'); $.crown = q('.w-crown');
    $.wcool = q('.w-cool i'); $.wstatus = q('.w-status'); $.wrep = q('.w-rep');
    $.qlist = q('.q-list');
    $.mm = q('.mm'); $.mmCv = q('.mm-cv'); $.mmCtx = $.mmCv.getContext('2d');
    $.prompt = q('.prompt'); $.pt = q('.pt');
    $.ctrl = {};
    root.querySelectorAll('.ck').forEach((el) => { $.ctrl[el.getAttribute('data-c')] = el; });
    $.useLabel = $.ctrl.use ? $.ctrl.use.querySelector('.cl') : null;
    $.banner = q('.rbanner'); $.rbSmall = q('.rb-small'); $.rbBig = q('.rb-big'); $.rbSub = q('.rb-sub');
    $.toasts = q('.toasts');
    $.dlg = q('.dlg'); $.dName = q('.dlg-name'); $.dRole = q('.dlg-role'); $.dText = q('.dlg-text');
    $.dShown = q('.ds'); $.dHidden = q('.dh'); $.dOpts = q('.dlg-opts');
    $.bigmap = q('.bigmap'); $.bmCv = q('.bm-cv'); $.bmCtx = $.bmCv.getContext('2d');
    $.pause = q('.scr-pause'); $.dLost = q('.d-lost');
    $.fps = q('.fps');

    // tıklamalar
    root.addEventListener('click', onClick);
    $.dOpts.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('.opt') : null;
      if (b) { e.stopPropagation(); choose(+b.getAttribute('data-i')); }
    });
    $.dText.addEventListener('click', () => { if (D.typing) finishTyping(); });
  }

  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b || !G) return;
    const act = b.getAttribute('data-act');
    audio('ui');
    if (act === 'start') startGame();
    else if (act === 'resume') { if (G.state === 'paused') G.setState('play'); }
    else if (act === 'controls') { $.pause.classList.remove('show-set'); $.pause.classList.toggle('show-ctrls'); }
    else if (act === 'settings') { $.pause.classList.remove('show-ctrls'); $.pause.classList.toggle('show-set'); syncSettingsUI(); }
    else if (act === 'pq') setSetting('particles', b.getAttribute('data-q'));
    else if (act === 'setdef') { Object.assign(SET, SET_DEF); saveSettings(); applySettings(G); }
    else if (act === 'respawn') respawn();
  }

  function startGame() {
    if (!G || G.state !== 'title') return;
    if (LV.Audio && LV.Audio.init) LV.Audio.init();
    G.start();
  }
  function respawn() {
    if (!G || G.state !== 'dead') return;
    if (G.respawn) G.respawn();
  }

  /* ================= girdi ================= */
  function digitIndex(code) {
    if (code.length === 6 && code.indexOf('Digit') === 0) return code.charCodeAt(5) - 49;
    if (code.length === 7 && code.indexOf('Numpad') === 0) return code.charCodeAt(6) - 49;
    return -1;
  }
  function onKey(e) {
    if (!G || !built) return;
    const code = e.code || '';
    if (code === 'F3') { e.preventDefault(); fpsOn = !fpsOn; syncRootClass(); return; }
    if (e.repeat) return;
    const st = G.state;
    if (st === 'title') {
      if (code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); startGame(); }
      return;
    }
    if (st === 'dead') {
      if (code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); respawn(); }
      return;
    }
    if (st === 'dialog') {
      if (code === 'Escape') { e.preventDefault(); UI.closeDialog(); return; }
      const n = digitIndex(code);
      if (n >= 0 && n <= 3) { e.preventDefault(); choose(n); return; }
      if (code === 'Space' || code === 'KeyE' || code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); advance(); }
      return;
    }
    if (code === 'Escape') {
      e.preventDefault();
      if (mapOpen) { setMap(false); return; }
      if (st === 'play') G.setState('paused');
      else if (st === 'paused') G.setState('play');
      return;
    }
    if (code === 'KeyM' && st === 'play') setMap(!mapOpen);
  }

  /* ================= kök sınıfı / durum ================= */
  function syncRootClass() {
    if (!$.root || !G) return;
    const cls = 'st-' + G.state + (mapOpen ? ' map-open' : '') + (fpsOn ? ' fps-on' : '') + (D.open ? ' dlg-open' : '');
    if (cls !== C.rootCls) { C.rootCls = cls; $.root.className = cls; }
  }
  function onStateChange(st) {
    if (C.state === 'paused' && st !== 'paused') {   // menüde basılan tuşlar oyuna saldırı/büyü olarak sızmasın
      if (LV.Input && LV.Input.reset) LV.Input.reset();
      const a = document.activeElement; if (a && a.blur && a !== document.body) a.blur();
      $.pause.classList.remove('show-set');
    }
    C.state = st;
    if (st !== 'dialog' && D.open) { D.open = false; D.opts = null; $.dlg.classList.remove('open'); }
    if (st !== 'play' && mapOpen) mapOpen = false;
    if (st !== 'paused') $.pause.classList.remove('show-ctrls');
    if (st === 'dead') {
      const p = G.player, lost = Math.floor(((p && p.gold) || 0) * 0.1);
      $.dLost.textContent = lost > 0 ? `Yeniden doğduğunda kesenden ${lost} altın yolda kalacak.` : 'Kesen zaten boş; kaybedecek altının yok.';
    }
    if (st !== 'play') C.prompt = undefined;
    syncRootClass();
  }

  /* ================= diyalog ================= */
  function finishTyping() {
    D.typing = false;
    $.dShown.textContent = D.text;
    $.dHidden.textContent = '';
    $.dlg.classList.add('typed');
  }
  function advance() {
    if (!D.open) return;
    if (D.typing) { finishTyping(); return; }
    if (D.opts && D.opts.length === 1) choose(0);
  }
  function choose(i) {
    if (!D.open || !D.opts) return;
    const o = D.opts[i];
    if (!o) return;
    audio('ui');
    const seq = D.seq;
    if (typeof o.action === 'function') {
      try { o.action(); } catch (err) { console.error(err); }
    }
    if (D.seq === seq && D.open) UI.closeDialog();
  }
  function updateDialog(dt) {
    if (!D.open || !D.typing) return;
    D.shown += dt * TYPE_SPEED;
    const n = Math.floor(D.shown);
    if (n >= D.text.length) { finishTyping(); return; }
    if (n !== D.lastN) {
      D.lastN = n;
      $.dShown.textContent = D.text.slice(0, n);
      $.dHidden.textContent = D.text.slice(n);
    }
  }

  /* ================= bildirimler ================= */
  const TOAST_KINDS = { info: 1, good: 1, bad: 1, quest: 1 };
  function updateToasts(dt) {
    for (let i = toasts.length - 1; i >= 0; i--) {
      const t = toasts[i];
      t.t += dt;
      if (!t.out && t.t > t.max - 0.45) { t.out = true; t.el.classList.add('out'); }
      if (t.t >= t.max) { if (t.el.parentNode) t.el.parentNode.removeChild(t.el); toasts.splice(i, 1); }
    }
  }

  /* ================= bölge ================= */
  const DATIVE = {
    'Oakhaven Kasabası': "Oakhaven Kasabası'na", 'Fısıldayan Vadi': "Fısıldayan Vadi'ye", 'Haydut Kampı': "Haydut Kampı'na",
    'Kadim Harabeler': "Kadim Harabeler'e", 'Gümüşsu Nehri': "Gümüşsu Nehri'ne", 'Kızıl Han': "Kızıl Han'a",
  };
  const REGION_SUB = {
    'Oakhaven Kasabası': 'Taş yollar, sıcak ocaklar ve kraliyetin uyanık gözü',
    'Fısıldayan Vadi': 'Rüzgâr burada eski isimleri fısıldar',
    'Haydut Kampı': 'Yasanın ulaşamadığı yer',
    'Kadim Harabeler': 'Yıldızın kalbi burada uyur',
    'Gümüşsu Nehri': 'Soğuk, berrak ve sabırsız',
    'Kızıl Han': 'Bira, söylenti ve sıcak bir ocak',
  };
  function dative(n) {
    if (DATIVE[n]) return DATIVE[n];
    const V = 'aeıioöuüAEIİOÖUÜ';
    let last = '';
    for (let i = n.length - 1; i >= 0; i--) if (V.indexOf(n[i]) >= 0) { last = n[i]; break; }
    const v = 'aıouAIOU'.indexOf(last) >= 0 ? 'a' : 'e';
    return n + "'" + (V.indexOf(n[n.length - 1]) >= 0 ? 'y' : '') + v;
  }
  function showBanner(name) {
    $.rbSmall.textContent = dative(name) + ' girdin';
    $.rbBig.textContent = name;
    $.rbSub.textContent = REGION_SUB[name] || '';
    $.banner.classList.add('show');
    C.bannerT = 3.6;
    C.lastBanner = name;
  }

  /* ================= HUD güncelleme ================= */
  function setBar(b, v, max, dt) {
    v = +v || 0; max = +max || 0;
    const f = max > 0 ? clamp(v / max, 0, 1) : 0;
    if (Math.abs(f - b.f) > 0.0015) { b.f = f; b.fill.style.transform = 'scaleX(' + f.toFixed(4) + ')'; }
    if (f >= b.lag) { b.lag = f; b.hold = 0.45; }
    else if (b.hold > 0) b.hold -= dt;
    else b.lag = Math.max(f, b.lag - dt * 0.45);
    if (Math.abs(b.lag - b.lagShown) > 0.002) { b.lagShown = b.lag; b.lagEl.style.transform = 'scaleX(' + b.lag.toFixed(4) + ')'; }
    const iv = Math.ceil(v), im = Math.round(max);
    if (iv !== b.v || im !== b.m) { b.v = iv; b.m = im; b.val.textContent = iv + ' / ' + im; }
  }

  function updateVitals(game, dt) {
    const p = game.player;
    if (!p) return;
    setBar($.bars.hp, p.hp, p.maxHp, dt);
    setBar($.bars.st, p.stamina, p.maxStamina, dt);
    setBar($.bars.mp, p.mana, p.maxMana, dt);
    const g = Math.floor(p.gold || 0);
    if (g !== C.gold) {
      if (C.gold !== null && g !== C.gold) {
        const d = g - C.gold;
        $.gpop.textContent = (d > 0 ? '+' : '−') + Math.abs(d);
        $.gpop.className = 'gpop ' + (d > 0 ? 'up' : 'down') + (C.popFlip ? ' pa' : ' pb');
        C.popFlip = !C.popFlip;
        $.gold.classList.toggle('bump-a', C.popFlip); $.gold.classList.toggle('bump-b', !C.popFlip);
      }
      C.gold = g;
      $.gv.textContent = String(g);
    }
    // düşük can
    const low = !p.dead && p.maxHp > 0 && p.hp / p.maxHp < 0.3 && game.state === 'play';
    if (low !== C.low) { C.low = low; $.vigLow.classList.toggle('on', low); }
    // hasar parlaması
    if (C.hit > 0) C.hit = Math.max(0, C.hit - dt * 2.4);
    const hs = Math.round(C.hit * 50) / 50;
    if (hs !== C.hitShown) { C.hitShown = hs; $.vigHit.style.opacity = String(hs); }
  }

  function updateClock(game) {
    if (!LV.Lighting || !game.time) return;
    let ts = '', ph = '';
    try { ts = LV.Lighting.timeString ? LV.Lighting.timeString(game) : ''; ph = LV.Lighting.phaseName ? LV.Lighting.phaseName(game) : ''; } catch (e) { return; }
    if (ts !== C.clock) { C.clock = ts; $.ct.textContent = ts; }
    if (ph !== C.phase) {
      C.phase = ph;
      $.cp.textContent = ph;
      const cls = ph === 'Gece' ? 's-night' : ph === 'Şafak' ? 's-dawn' : ph === 'Alacakaranlık' ? 's-dusk' : 's-day';
      $.sky.className = 'sky ' + cls;
    }
  }

  function updateRegion(game) {
    const w = game.world, p = game.player;
    if (!w || !w.regionAt || !p) return;
    const b = p.mount || p;
    let r = '';
    try { r = w.regionAt(b.x, b.y) || ''; } catch (e) { return; }
    if (r !== C.region) { C.region = r; $.rg.textContent = r; }
    if (game.state !== 'play') return;
    if (r === C.regionCand) C.regionCandN++;
    else { C.regionCand = r; C.regionCandN = 1; }
    if (r && C.regionCandN === 2 && r !== C.lastBanner) showBanner(r);
  }

  function updateWanted(game) {
    const w = game.wanted;
    const lvl = w ? clamp(w.level | 0, 0, 5) : 0;
    if (lvl !== C.wl) {
      const prev = C.wl;
      for (let i = 0; i < $.swords.length; i++) $.swords[i].classList.toggle('on', i < lvl);
      $.crown.classList.toggle('lit', lvl >= 5);
      $.wanted.classList.toggle('active', lvl > 0);
      if (prev >= 0 && lvl > prev) {
        $.wanted.classList.remove(C.wFlip ? 'shake-a' : 'shake-b');
        $.wanted.classList.add(C.wFlip ? 'shake-b' : 'shake-a');
        C.wFlip = !C.wFlip;
      }
      const settled = G && G.justice && G.justice.settledT !== undefined && G.t - G.justice.settledT < 1;   // ödeme/zindan: "izini kaybetti" deme
      if (prev > 0 && lvl === 0 && UI && !settled) UI.toast('Kraliyet muhafızları izini kaybetti.', 'good');
      C.wl = lvl;
    }
    const cooling = !!(w && lvl > 0 && !w.seen && w.cooldown > 0);
    if (cooling !== C.cooling) { C.cooling = cooling; $.wanted.classList.toggle('cooling', cooling); }
    const cf = w && lvl > 0 && w.cooldownMax > 0 ? clamp(w.cooldown / w.cooldownMax, 0, 1) : 0;
    if (Math.abs(cf - C.coolF) > 0.008) { C.coolF = cf; $.wcool.style.transform = 'scaleX(' + cf.toFixed(3) + ')'; }
    const jj = G && G.justice, bounty = jj ? jj.bounty : 0;
    const s = lvl === 0 ? (bounty > 0 ? 'Ödenmemiş ceza: ' + bounty + ' altın' : 'Yasa seni aramıyor') : (w && w.seen ? 'Muhafızlar seni görüyor!' : 'Gözden kayboldun... izini sil');
    if (s !== C.wstatus) { C.wstatus = s; $.wstatus.textContent = s; $.wanted.classList.toggle('seen', !!(w && w.seen && lvl > 0)); }
    const rp = jj ? jj.rep : 0;
    if (rp !== C.wrep && $.wrep && LV.Wanted && LV.Wanted.repName) {
      C.wrep = rp; $.wrep.textContent = 'Kasaba itibarı: ' + LV.Wanted.repName(rp) + ' (' + (rp > 0 ? '+' : '') + rp + ')';
      $.wrep.className = 'w-rep' + (rp <= -20 ? ' bad' : rp >= 20 ? ' good' : '');
    }
  }

  function updateQuests(game) {
    const list = (LV.Quests && LV.Quests.active) ? LV.Quests.active(game) : [];
    C.activeQuests = list;
    let sig = '';
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      sig += q.id + ':' + q.state + ':';
      const ob = q.objectives || [];
      // hedef metni de imzada: gece/gündüz gibi yalnız metni değişen hedef (story.js) HUD'da bayat kalmasın (final denetim)
      for (let k = 0; k < ob.length; k++) sig += (ob[k].done ? 1 : 0) + (ob[k].progress !== undefined ? ob[k].progress + '/' + ob[k].total : '') + (ob[k].text || '') + ',';
      sig += '|';
    }
    if (sig === C.qsig) return;
    const prevIds = C.qids;
    C.qsig = sig;
    let ids = '';
    let h = '';
    if (!list.length) {
      h = '<div class="q-empty">Kasabadaki insanlarla konuş — belki birinin sana işi vardır.</div>';
    }
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      ids += '[' + q.id + ']';
      const isNew = prevIds.indexOf('[' + q.id + ']') < 0;
      h += `<div class="q q-${q.state}${isNew ? ' q-new' : ''}"><div class="q-t"><i class="q-gem"></i>${esc(q.title)}</div><ul>`;
      const ob = q.objectives || [];
      let cur = false;
      for (let k = 0; k < ob.length; k++) {
        const o = ob[k];
        let cls = o.done ? 'done' : '';
        if (!o.done && !cur) { cls = 'cur'; cur = true; }
        else if (!o.done) cls = 'later';
        const prog = (o.total !== undefined && o.total > 0 && !o.done) ? ` <b>${o.progress | 0}/${o.total}</b>` : '';
        h += `<li class="${cls}"><span class="qk"></span>${esc(o.text)}${prog}</li>`;
      }
      h += '</ul>';
      if (q.state === 'ready') h += `<div class="q-note">Ödülünü almak için dön: ${esc(q.giverName || 'görevi veren')}</div>`;
      h += '</div>';
    }
    C.qids = ids;
    $.qlist.innerHTML = h;
  }

  function updatePrompt(game) {
    let label = null;
    if (game.state === 'play') {
      const t = game.interactTarget, p = game.player;
      if (t && !t.dead && !t.remove && t.interactLabel) label = t.interactLabel;
      else if (p && p.mount) label = 'İn';
    }
    if (label !== C.prompt) {
      C.prompt = label;
      if (label) $.pt.textContent = label;
      $.prompt.classList.toggle('show', !!label);
    }
  }

  function updateControls(game) {
    const p = game.player;
    if (!p) return;
    const cfg = LV.CFG || {};
    const mounted = !!p.mount;
    const mana = p.mana || 0, stam = p.stamina || 0;
    const fireCost = (cfg.FIREBALL && cfg.FIREBALL.cost) || 14;
    const tkCost = (cfg.TK && cfg.TK.grabCost) || 6;
    const dashCost = (cfg.PLAYER && cfg.PLAYER.dashCost) || 28;
    const mask = (mounted ? 1 : 0) | (mana < fireCost ? 2 : 0) | (mana < tkCost ? 4 : 0) | (stam < dashCost ? 8 : 0);
    if (mask !== C.ctrlMask) {
      C.ctrlMask = mask;
      const k = $.ctrl;
      if (k.atk) k.atk.classList.toggle('off', mounted);
      if (k.fire) k.fire.classList.toggle('off', mounted || mana < fireCost);
      if (k.tk) k.tk.classList.toggle('off', mounted || mana < tkCost);
      if (k.dash) k.dash.classList.toggle('off', mounted || stam < dashCost);
      const ul = mounted ? 'İn' : 'Etkileşim/Bin';
      if ($.useLabel && ul !== C.useLabel) { C.useLabel = ul; $.useLabel.textContent = ul; }
    }
  }

  /* ================= minimap ================= */
  const MM = { base: null, bctx: null, version: -999, builtAt: -99, colors: [], px: 0, dpr: 1 };
  function parseHex(c) {
    if (typeof c !== 'string' || c[0] !== '#') return [0, 0, 0];
    if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    const v = parseInt(c.slice(1, 7), 16);
    return isNaN(v) ? [0, 0, 0] : [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function buildBase(world) {
    const w = world.w | 0, h = world.h | 0;
    if (!w || !h || !world.tileAt) return;
    if (!MM.base) {
      MM.base = document.createElement('canvas');
      MM.base.width = w; MM.base.height = h;
      MM.bctx = MM.base.getContext('2d');
    }
    const bc = MM.bctx, img = bc.createImageData(w, h), d = img.data, cols = MM.colors, hash = LV.U.hash2;
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const t = world.tileAt(tx, ty);
        let c = cols[t];
        if (!c) c = cols[t] = parseHex(world.tileColor ? world.tileColor(t) : '#000000');
        const n = (hash(tx, ty, 5) - 0.5) * 14;
        const i = (ty * w + tx) * 4;
        d[i] = c[0] + n; d[i + 1] = c[1] + n; d[i + 2] = c[2] + n; d[i + 3] = 255;
      }
    }
    bc.putImageData(img, 0, 0);
    const T = tile();
    if (Array.isArray(world.buildings)) {
      bc.lineWidth = 0.6;
      bc.strokeStyle = 'rgba(20,12,6,0.85)';
      for (let i = 0; i < world.buildings.length; i++) {
        const b = world.buildings[i];
        bc.fillStyle = b.roof || '#7a4a32';
        bc.fillRect(b.x / T, b.y / T, b.w / T, b.h / T);
        bc.strokeRect(b.x / T + 0.3, b.y / T + 0.3, b.w / T - 0.6, b.h / T - 0.6);
      }
    }
    MM.version = world.version;
    MM.builtAt = uiT;
  }
  function ensureBase(world) {
    if (!MM.base || (world.version !== MM.version && uiT - MM.builtAt >= 1)) buildBase(world);
    return !!MM.base;
  }
  function dotColor(e) {
    if (e.kind === 'mount') return '#b07a43';
    if (e.type === 'obelisk') return e.active ? '#7ff0ff' : '#a07ee0';
    if (e.type === 'starStone') return e.awake ? '#d8fdff' : '#b9a6f0';
    if (e.kind !== 'actor' && e.type !== 'npc') return null;
    if (e.team === 'guard') return '#5aa0ff';
    if (e.team === 'bandit') return '#ff4a3a';
    if (e.team === 'town') return e.type === 'npc' ? '#ffd76a' : '#efe6cf';
    if (e.wild) return e.type === 'deer' ? '#d8c39a' : '#b98a5a';   // vahşi hayvanlar (LV.Wildlife)
    return null;
  }
  function playerAngle(p) {
    if (p.mount && typeof p.mount.angle === 'number') return p.mount.angle;
    if (typeof p.facing === 'number') return p.facing;
    if (p.facing && typeof p.facing === 'object') return Math.atan2(p.facing.y || 0, p.facing.x || 0);
    return p.angle || 0;
  }
  function drawArrowShape(c, x, y, a, s, fill, stroke) {
    c.save();
    c.translate(x, y); c.rotate(a);
    c.beginPath();
    c.moveTo(7 * s, 0); c.lineTo(-5 * s, -5 * s); c.lineTo(-2.2 * s, 0); c.lineTo(-5 * s, 5 * s); c.closePath();
    c.fillStyle = fill; c.fill();
    c.lineWidth = 1.2 * s; c.strokeStyle = stroke; c.stroke();
    c.restore();
  }
  function drawDiamond(c, x, y, s, fill) {
    c.beginPath();
    c.moveTo(x, y - s); c.lineTo(x + s * 0.75, y); c.lineTo(x, y + s); c.lineTo(x - s * 0.75, y); c.closePath();
    c.fillStyle = fill; c.fill();
    c.lineWidth = Math.max(1, s * 0.28); c.strokeStyle = 'rgba(40,24,6,0.95)'; c.stroke();
  }

  function resizeMinimap() {
    needResize = false;
    const s = $.mm.clientWidth || 200;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    MM.dpr = dpr;
    MM.px = Math.max(64, Math.round(s * dpr));
    $.mmCv.width = MM.px; $.mmCv.height = MM.px;
    if (mapOpen) layoutBigMap();
  }

  function drawMinimap(game) {
    const c = $.mmCtx, S = MM.px;
    const world = game.world, p = game.player;
    if (!c || !S || !world || !p) return;
    if (!ensureBase(world)) return;
    const T = tile(), b = p.mount || p;
    const VIEW = 70, sc = S / VIEW, R = S / 2, k = S / 200;
    const ptx = b.x / T, pty = b.y / T;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath(); c.arc(R, R, R - 0.5, 0, TAU); c.clip();
    c.fillStyle = '#0c0a07'; c.fillRect(0, 0, S, S);
    c.imageSmoothingEnabled = false;
    c.setTransform(sc, 0, 0, sc, R - ptx * sc, R - pty * sc);
    c.drawImage(MM.base, 0, 0);
    c.setTransform(1, 0, 0, 1, 0, 0);
    const dk = darkness(game);
    if (dk > 0.05) { c.fillStyle = 'rgba(8,12,32,' + (dk * 0.38).toFixed(3) + ')'; c.fillRect(0, 0, S, S); }

    // varlık noktaları
    const L = game.entities, lim = (R - 3) * (R - 3), ds = Math.max(1.5, 2.3 * k);
    let lastCol = '';
    for (let i = 0; i < L.length; i++) {
      const e = L[i];
      if (e === p || e.dead || e.remove || e.rider === p) continue;
      const col = dotColor(e);
      if (!col) continue;
      const sx = R + (e.x / T - ptx) * sc, sy = R + (e.y / T - pty) * sc;
      const dx = sx - R, dy = sy - R;
      if (dx * dx + dy * dy > lim) continue;
      if (col !== lastCol) { c.fillStyle = col; lastCol = col; }
      if (e.kind === 'mount') c.fillRect(sx - ds, sy - ds * 0.7, ds * 2, ds * 1.4);
      else if (e.type === 'obelisk' || e.type === 'starStone') {
        const z = e.type === 'starStone' ? ds * 1.8 : ds * 1.2;
        c.fillRect(sx - z * 0.5, sy - z * 0.5, z, z);
      } else { c.beginPath(); c.arc(sx, sy, ds, 0, TAU); c.fill(); }
    }

    // görev hedefleri
    const qs = C.activeQuests, pulse = 1 + 0.18 * Math.sin(uiT * 5);
    for (let i = 0; i < qs.length; i++) {
      const t = qs[i].target;
      if (!t) continue;
      const sx = R + (t.x / T - ptx) * sc, sy = R + (t.y / T - pty) * sc;
      const dx = sx - R, dy = sy - R, d = Math.sqrt(dx * dx + dy * dy);
      const col = qs[i].state === 'ready' ? '#fff0a8' : '#f2c14e';
      if (d < R - 10 * k) drawDiamond(c, sx, sy, 6 * k * pulse, col);
      else {
        const a = Math.atan2(dy, dx), rr = R - 9 * k;
        drawArrowShape(c, R + Math.cos(a) * rr, R + Math.sin(a) * rr, a, 1.05 * k * pulse, col, 'rgba(40,24,6,0.95)');
      }
    }

    // oyuncu oku
    drawArrowShape(c, R, R, playerAngle(p), 1.25 * k, '#ffffff', 'rgba(10,8,6,0.95)');

    // aranma nabzı
    const w = game.wanted;
    if (w && w.level > 0) {
      const red = Math.floor(uiT * 3) % 2 === 0;
      const a = 0.55 + 0.35 * Math.sin(uiT * 10);
      c.lineWidth = 6 * k;
      c.strokeStyle = red ? 'rgba(255,48,40,' + a.toFixed(3) + ')' : 'rgba(60,120,255,' + a.toFixed(3) + ')';
      c.beginPath(); c.arc(R, R, R - 3 * k, 0, TAU); c.stroke();
    }
    c.restore();
  }

  /* ================= büyük harita ================= */
  const BM = { s: 1, w: 0, h: 0, dpr: 1, labels: null, vig: null };
  const ZONE_NAMES = { town: 'Oakhaven Kasabası', inn: 'Kızıl Han', camp: 'Haydut Kampı', ruins: 'Kadim Harabeler', valley: 'Fısıldayan Vadi' };
  function computeLabels(world) {
    const T = tile(), out = [], z = world.zones || {};
    for (const k in ZONE_NAMES) {
      const r = z[k];
      if (!r) continue;
      let y = (r.y + r.h / 2) / T;
      if (k === 'valley') y = (r.y + r.h * 0.22) / T;
      if (k === 'inn') y = (r.y + r.h) / T + 2.2;
      if (k === 'camp' || k === 'ruins') y -= 3.2;   // görev hedefi (◆) bölge merkezinde: ad üstüne binmesin (final D7)
      out.push({ x: (r.x + r.w / 2) / T, y, text: ZONE_NAMES[k], big: k === 'town' || k === 'valley', river: false });
    }
    // nehir: orta satırlardan başlayıp su karosu ara
    if (world.isWater) {
      const mid = (world.h / 2) | 0;
      outer: for (let d = 0; d < world.h / 2; d += 2) {
        for (let s = -1; s <= 1; s += 2) {
          const ty = mid + d * s;
          if (ty < 0 || ty >= world.h) continue;
          let x0 = -1, x1 = -1;
          for (let tx = 0; tx < world.w; tx++) {
            if (world.isWater(tx, ty)) { if (x0 < 0) x0 = tx; x1 = tx; } else if (x0 >= 0) break;
          }
          if (x0 >= 0) { out.push({ x: (x0 + x1) / 2 + 6, y: ty - 1.5, text: 'Gümüşsu Nehri', big: false, river: true }); break outer; }
        }
      }
    }
    return out;
  }
  function labelFont(l, dpr) {
    return (l.river ? 'italic ' : 'bold ') + Math.round((l.big ? 17 : 13) * dpr) + "px Georgia, 'Palatino Linotype', 'Book Antiqua', serif";
  }
  /** Etiketleri piksel konumlarına yerleştirir; çakışanları aşağı/yukarı kaydırır. */
  function placeLabels() {
    const c = $.bmCtx, L = BM.labels || [], s = BM.s, dpr = BM.dpr, boxes = [];
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      c.font = labelFont(l, dpr);
      const w = c.measureText(l.text).width + 8 * dpr, h = (l.big ? 21 : 16) * dpr;
      let x = clamp(l.x * s, w / 2 + 4, BM.w - w / 2 - 4), y = clamp(l.y * s, h, BM.h - h);
      for (let tries = 0; tries < 8; tries++) {
        let hit = null;
        for (let k = 0; k < boxes.length; k++) {
          const b = boxes[k];
          if (Math.abs(b.x - x) < (b.w + w) / 2 && Math.abs(b.y - y) < (b.h + h) / 2) { hit = b; break; }
        }
        if (!hit) break;
        y = hit.y + (y >= hit.y ? 1 : -1) * ((hit.h + h) / 2 + 2 * dpr);
        y = clamp(y, h, BM.h - h);
      }
      l.px = x; l.py = y;
      boxes.push({ x, y, w, h });
    }
  }
  function layoutBigMap() {
    if (!G || !G.world) return;
    const world = G.world, iw = window.innerWidth || 1280, ih = window.innerHeight || 720;
    const s = Math.min((iw * 0.88) / world.w, (ih * 0.74) / world.h);
    const cw = Math.max(80, Math.floor(world.w * s)), ch = Math.max(100, Math.floor(world.h * s));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    $.bmCv.style.width = cw + 'px'; $.bmCv.style.height = ch + 'px';
    $.bmCv.width = Math.round(cw * dpr); $.bmCv.height = Math.round(ch * dpr);
    BM.s = s * dpr; BM.w = $.bmCv.width; BM.h = $.bmCv.height; BM.dpr = dpr;
    if (!BM.labels) BM.labels = computeLabels(world);
    placeLabels();
    const g = $.bmCtx.createRadialGradient(BM.w / 2, BM.h / 2, Math.min(BM.w, BM.h) * 0.3, BM.w / 2, BM.h / 2, Math.max(BM.w, BM.h) * 0.62);
    g.addColorStop(0, 'rgba(60,36,14,0)'); g.addColorStop(1, 'rgba(60,36,14,0.55)');
    BM.vig = g;
  }
  function setMap(on) {
    if (!G) return;
    if (on && G.state !== 'play') return;
    mapOpen = on;
    if (on) { layoutBigMap(); drawBigMap(G); }
    audio('ui');
    syncRootClass();
  }
  function drawBigMap(game) {
    const c = $.bmCtx, world = game.world, p = game.player;
    if (!c || !world || !p || !BM.w) return;
    if (!ensureBase(world)) return;
    const T = tile(), s = BM.s, dpr = BM.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, BM.w, BM.h);
    c.imageSmoothingEnabled = false;
    c.setTransform(s, 0, 0, s, 0, 0);
    c.drawImage(MM.base, 0, 0);
    c.setTransform(1, 0, 0, 1, 0, 0);
    // eski harita tonu
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = '#e9d6a8'; c.fillRect(0, 0, BM.w, BM.h);
    c.globalCompositeOperation = 'source-over';
    if (BM.vig) { c.fillStyle = BM.vig; c.fillRect(0, 0, BM.w, BM.h); }

    // bölge adları
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const L = BM.labels || [];
    c.lineJoin = 'round';
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      const lx = l.px !== undefined ? l.px : l.x * s, ly = l.py !== undefined ? l.py : l.y * s;
      c.font = labelFont(l, dpr);
      c.lineWidth = 3.5 * dpr; c.strokeStyle = 'rgba(30,18,8,0.85)';
      c.strokeText(l.text, lx, ly);
      c.fillStyle = l.river ? '#bfe4ff' : '#f4e6c0';
      c.fillText(l.text, lx, ly);
    }

    // varlıklar
    const E = game.entities, ds = 2.1 * dpr;
    let lastCol = '';
    for (let i = 0; i < E.length; i++) {
      const e = E[i];
      if (e === p || e.dead || e.remove || e.rider === p) continue;
      const col = dotColor(e);
      if (!col) continue;
      if (col !== lastCol) { c.fillStyle = col; lastCol = col; }
      const x = (e.x / T) * s, y = (e.y / T) * s;
      if (e.kind === 'mount') c.fillRect(x - ds, y - ds * 0.7, ds * 2, ds * 1.4);
      else if (e.type === 'obelisk' || e.type === 'starStone') { const z = (e.type === 'starStone' ? 5 : 3.4) * dpr; c.fillRect(x - z / 2, y - z / 2, z, z); }
      else { c.beginPath(); c.arc(x, y, ds, 0, TAU); c.fill(); }
    }

    // NPC görev işaretleri
    const Q = game.quests;
    if (Q && Q.npcs && LV.Quests && LV.Quests.markerFor) {
      c.font = 'bold ' + Math.round(16 * dpr) + 'px Georgia, serif';
      for (let i = 0; i < NPC_IDS.length; i++) {
        const e = Q.npcs[NPC_IDS[i]];
        if (!e) continue;
        const m = LV.Quests.markerFor(game, NPC_IDS[i]);
        if (!m) continue;
        const x = (e.x / T) * s, y = (e.y / T) * s - 10 * dpr;
        c.lineWidth = 3 * dpr; c.strokeStyle = 'rgba(30,18,8,0.9)'; c.strokeText(m, x, y);
        c.fillStyle = '#ffd25e'; c.fillText(m, x, y);
      }
    }

    // görev hedefleri
    const qs = C.activeQuests, pulse = 1 + 0.15 * Math.sin(uiT * 5);
    c.font = 'italic ' + Math.round(11 * dpr) + 'px Georgia, serif';
    for (let i = 0; i < qs.length; i++) {
      const t = qs[i].target;
      if (!t) continue;
      const x = (t.x / T) * s, y = (t.y / T) * s;
      drawDiamond(c, x, y, 8 * dpr * pulse, qs[i].state === 'ready' ? '#fff0a8' : '#f2c14e');
      c.lineWidth = 3 * dpr; c.strokeStyle = 'rgba(30,18,8,0.85)';
      c.strokeText(qs[i].title, x, y + 16 * dpr);
      c.fillStyle = '#ffe9a8'; c.fillText(qs[i].title, x, y + 16 * dpr);
    }

    // oyuncu
    const b = p.mount || p;
    const px = (b.x / T) * s, py = (b.y / T) * s;
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.beginPath(); c.arc(px, py, (10 + 3 * Math.sin(uiT * 4)) * dpr, 0, TAU); c.fill();
    drawArrowShape(c, px, py, playerAngle(p), 1.5 * dpr, '#ffffff', 'rgba(10,8,6,0.95)');
  }

  /* ================= dünya üstü işaretler ================= */
  let MK = null;
  function markerSprites() {
    if (MK) return MK;
    const mkTxt = (ch, c1, c2) => {
      const cv = document.createElement('canvas'); cv.width = 34; cv.height = 44;
      const g = cv.getContext('2d');
      g.font = "bold 34px Georgia, 'Palatino Linotype', serif";
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = 'rgba(255,200,80,0.9)'; g.shadowBlur = 8;
      const gr = g.createLinearGradient(0, 6, 0, 38);
      gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.lineWidth = 4; g.strokeStyle = 'rgba(40,22,6,0.95)';
      g.strokeText(ch, 17, 23);
      g.shadowBlur = 0;
      g.fillStyle = gr; g.fillText(ch, 17, 23);
      return cv;
    };
    const chev = document.createElement('canvas'); chev.width = 26; chev.height = 30;
    const g = chev.getContext('2d');
    g.shadowColor = 'rgba(255,200,80,0.9)'; g.shadowBlur = 6;
    g.beginPath(); g.moveTo(13, 27); g.lineTo(23, 9); g.lineTo(13, 14); g.lineTo(3, 9); g.closePath();
    g.fillStyle = '#f2c14e'; g.fill();
    g.shadowBlur = 0; g.lineWidth = 1.6; g.strokeStyle = 'rgba(50,28,6,0.95)'; g.stroke();
    g.beginPath(); g.moveTo(13, 3); g.lineTo(17, 7); g.lineTo(13, 11); g.lineTo(9, 7); g.closePath();
    g.fillStyle = '#fff0b0'; g.fill(); g.stroke();
    MK = { ex: mkTxt('!', '#fff3b8', '#e0a12e'), q: mkTxt('?', '#ffffff', '#f2c14e'), chev };
    return MK;
  }
  function onCam(game, x, y, m) {
    const c = game.camera;
    return x > c.x - m && x < c.x + c.w + m && y > c.y - m && y < c.y + c.h + m;
  }

  /* ================= Ayarlar (P4.12/3) =================
     Ayrı localStorage anahtarı; oyun kaydından bağımsız (yeni oyun / yükleme dokunmaz). Bozuk veri → güvenli varsayılan.
     Parçacık kalitesi ve sarsıntı korumalı dosyalara dokunmadan çalışma anında uygulanır:
     LV.Particles.spawn sarmalanır (düşük %30, orta %60 üretim), kamera 'shake' alanı kapalıyken 0 okunur. */
  const SET_KEY = 'lv.settings';
  const SET_DEF = { v: 1, master: 0.6, music: 0.5, sfx: 1, particles: 'high', shake: true };
  const PQ = { low: 0.3, medium: 0.6, high: 1 };
  const SET = Object.assign({}, SET_DEF);
  const DUMMY_P = { alive: false };
  function sanitize(d) {
    const s = Object.assign({}, SET_DEF);
    if (!d || typeof d !== 'object') return s;
    for (const k of ['master', 'music', 'sfx']) { const v = +d[k]; if (isFinite(v)) s[k] = Math.max(0, Math.min(1, v)); }
    if (PQ[d.particles]) s.particles = d.particles;
    if (typeof d.shake === 'boolean') s.shake = d.shake;
    return s;
  }
  function loadSettings() {
    let raw = null;
    try { raw = JSON.parse(window.localStorage.getItem(SET_KEY) || 'null'); } catch (e) { raw = null; }
    Object.assign(SET, sanitize(raw));
  }
  function saveSettings() { try { window.localStorage.setItem(SET_KEY, JSON.stringify(SET)); } catch (e) { /* özel kip vb. */ } }
  function hookParticles() {
    const P = LV.Particles;
    if (!P || P._qHooked) return;
    const raw = P.spawn;
    P.spawn = function (game, o) { const q = PQ[SET.particles] || 1; if (q < 1 && Math.random() >= q) return DUMMY_P; return raw.call(P, game, o); };
    P._qHooked = true;
  }
  function hookShake(game) {
    const cam = game && game.camera;
    if (!cam || cam._shakeHooked) return;
    let v = cam.shake || 0;
    Object.defineProperty(cam, 'shake', { configurable: true, enumerable: true, get() { return SET.shake ? v : 0; }, set(x) { v = SET.shake ? x : 0; } });
    cam._shakeHooked = true;
  }
  function applySettings(game) {
    const A = LV.Audio;
    if (A) { if (A.setVolume) A.setVolume(SET.master); if (A.setMusicVolume) A.setMusicVolume(SET.music); if (A.setSfxVolume) A.setSfxVolume(SET.sfx); }
    hookParticles(); hookShake(game || G);
    syncSettingsUI();
  }
  function setSetting(k, v) {
    if (!(k in SET_DEF) || k === 'v') return false;
    const next = sanitize(Object.assign({}, SET, { [k]: v }));
    Object.assign(SET, next); saveSettings(); applySettings(G);
    return true;
  }
  function settingsHTML() {
    const sl = (k, label) => `<label class="s-row"><span>${label}</span><input type="range" min="0" max="100" step="1" data-set="${k}"><b class="s-val" data-sv="${k}"></b></label>`;
    return '<div class="p-set">' + sl('master', 'Genel ses') + sl('music', 'Müzik') + sl('sfx', 'Efektler') +
      '<div class="s-row"><span>Parçacık</span><div class="s-seg">' +
      ['low', 'medium', 'high'].map((q, i) => `<button class="btn s-q" data-act="pq" data-q="${q}">${['Düşük', 'Orta', 'Yüksek'][i]}</button>`).join('') + '</div></div>' +
      '<label class="s-row"><span>Ekran sarsıntısı</span><input type="checkbox" data-set="shake"><b class="s-val" data-sv="shake"></b></label>' +
      '<div class="p-btns"><button class="btn" data-act="setdef">Varsayılanlara dön</button></div></div>';
  }
  function syncSettingsUI() {
    if (!$.pause) return;
    $.pause.querySelectorAll('[data-set]').forEach((el) => {
      const k = el.getAttribute('data-set');
      if (el.type === 'checkbox') el.checked = !!SET[k]; else el.value = Math.round(SET[k] * 100);
    });
    // yalnız ayar değer etiketleri: save.js düğmeleri de data-sv kullanır (Kaydet/Yükle "NaN%" oluyordu — final D7)
    $.pause.querySelectorAll('.s-val[data-sv]').forEach((el) => { const k = el.getAttribute('data-sv'); el.textContent = k === 'shake' ? (SET.shake ? 'Açık' : 'Kapalı') : Math.round(SET[k] * 100) + '%'; });
    $.pause.querySelectorAll('.s-q').forEach((b) => b.classList.toggle('on', b.getAttribute('data-q') === SET.particles));
  }
  function bindSettingsUI() {
    const box = $.pause && $.pause.querySelector('.p-set');
    if (!box) return;
    box.addEventListener('input', (e) => {
      const el = e.target, k = el && el.getAttribute && el.getAttribute('data-set');
      if (!k) return;
      setSetting(k, el.type === 'checkbox' ? el.checked : (+el.value) / 100);   // anında uygula
    });
    box.addEventListener('change', (e) => { const el = e.target; if (el && el.type === 'checkbox') setSetting('shake', el.checked); });
    // menü odağındayken tuşlar oyuna sızmasın (Esc hariç: devam etmek için)
    box.addEventListener('keydown', (e) => { if (e.code !== 'Escape') e.stopPropagation(); });
  }

  /* ================= API ================= */
  const UI = {
    /** Ayarlar: get() kopya, set(k, v) anında uygular + saklar, reset() varsayılan, reload() depodan yeniden okur. */
    settings: {
      KEY: SET_KEY, DEFAULTS: SET_DEF, PQ,
      get: () => Object.assign({}, SET),
      set: (k, v) => setSetting(k, v),
      reset: () => { Object.assign(SET, SET_DEF); saveSettings(); applySettings(G); return Object.assign({}, SET); },
      reload: () => { loadSettings(); applySettings(G); return Object.assign({}, SET); },
      sanitize,
    },
    init(game) {
      G = game;
      const root = document.getElementById('hud');
      if (!root) return;
      buildDOM(root);
      built = true;
      bindSettingsUI(); loadSettings(); applySettings(game);
      onStateChange(game.state);
      game.events.on('toast', (d) => { if (d && d.text) UI.toast(d.text, d.kind); });
      game.events.on('damage', (d) => {
        if (d && G && d.target === G.player && d.amount > 0) C.hit = Math.min(1, C.hit + 0.35 + d.amount / 40);
      });
      game.events.on('crime', (d) => {
        if (!d || !d.witnessed) return;
        const names = { assault: 'Saldırı', murder: 'Cinayet', theft: 'Binek hırsızlığı', arson: 'Kundaklama' };
        UI.toast('Suçun görüldü: ' + (names[d.type] || 'Suç') + '!', 'bad');
      });
      game.events.on('respawn', (d) => {
        const lost = d && d.lost ? d.lost : 0;
        UI.toast(lost > 0 ? `Yeniden doğdun. Yolda ${lost} altın kaybettin.` : 'Yeniden doğdun. Vadi seni bir kez daha kabul etti.', lost > 0 ? 'bad' : 'info');
      });
      window.addEventListener('keydown', onKey);
      // Harita oyun durumunu değiştirmez ('play'): açıkken büyü/etkileşim tuşları ve tuvale tıklama oyuna gitmesin.
      // Hareket serbest; bırakma (keyup/mouseup) engellenmez, basılı kalan tuş takılmaz.
      window.addEventListener('keydown', (e) => { if (mapOpen && MAP_BLOCK.has(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
      window.addEventListener('mousedown', (e) => { if (mapOpen && e.target === game.canvas) e.stopPropagation(); }, true);
      window.addEventListener('resize', () => { needResize = true; });
      // ilk kullanıcı hareketinde sesi aç
      const unlock = () => {
        if (LV.Audio && LV.Audio.init) LV.Audio.init();
        if (LV.Audio && LV.Audio.ready && LV.Audio.ready()) {
          window.removeEventListener('pointerdown', unlock, true);
          window.removeEventListener('keydown', unlock, true);
        }
      };
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);
      if (game.canvas) game.canvas.style.cursor = 'crosshair';
    },

    update(game, dt) {
      if (!built) return;
      G = game;
      uiT += dt; frameN++;
      if (game.camera && !game.camera._shakeHooked) hookShake(game);              // yeni kamera nesnesi olursa
      if (game.events && !game.events._hitFxOn && LV.Entities && LV.Entities.installHitFx)
        LV.Entities.installHitFx(game, [LV.Player, LV.Villager, LV.Guard, LV.Bandit, LV.Story && LV.Story.AshSworn, LV.Wildlife && LV.Wildlife.Animal]);
      const st = game.state;
      if (st !== C.state) onStateChange(st);
      if (needResize) resizeMinimap();
      updateDialog(dt);
      updateToasts(dt);
      if (C.bannerT > 0) { C.bannerT -= dt; if (C.bannerT <= 0) $.banner.classList.remove('show'); }

      if (st !== 'title') {
        updateVitals(game, dt);
        updateWanted(game);
        updatePrompt(game);
        updateControls(game);
        slowA += dt;
        if (slowA >= 0.25) { slowA = 0; updateQuests(game); updateClock(game); updateRegion(game); }
        if (frameN % 3 === 0) drawMinimap(game);
        if (mapOpen && frameN % 6 === 0) drawBigMap(game);
      }
      slowB += dt;
      if (slowB >= 0.5) {
        slowB = 0;
        if (LV.Audio && LV.Audio.setAmbience) LV.Audio.setAmbience(game);
        if (fpsOn) $.fps.textContent = Math.round(game.fps || 0) + ' FPS · ' + game.entities.length + ' varlık';
      }
    },

    showDialog(d) {
      if (!built || !d) return;
      D.seq++;
      D.data = d;
      D.open = true;
      D.text = String(d.text || '');
      D.shown = 0; D.lastN = -1; D.typing = D.text.length > 0;
      $.dName.textContent = d.speaker || '';
      $.dRole.textContent = d.role || '';
      $.dRole.style.display = d.role ? '' : 'none';
      $.dShown.textContent = '';
      $.dHidden.textContent = D.text;
      const opts = Array.isArray(d.options) && d.options.length ? d.options : [{ label: 'Devam' }];
      D.opts = opts;
      let h = '';
      for (let i = 0; i < opts.length; i++) {
        h += `<button class="opt" data-i="${i}"><span class="on">${i + 1}</span><span class="ol">${esc(opts[i].label || '...')}</span></button>`;
      }
      $.dOpts.innerHTML = h;
      $.dlg.classList.remove('typed');
      $.dlg.classList.add('open');
      if (!D.typing) $.dlg.classList.add('typed');
      if (G && G.state === 'play') G.setState('dialog');
      if (G) { C.state = G.state; }
      if (mapOpen) mapOpen = false;
      syncRootClass();
    },

    closeDialog() {
      if (!built) return;
      D.open = false; D.data = null; D.opts = null; D.typing = false;
      $.dlg.classList.remove('open');
      if (G && G.state === 'dialog') G.setState('play');
      if (G) C.state = G.state;
      syncRootClass();
    },

    isDialogOpen() { return D.open; },
    isMapOpen() { return mapOpen; },

    toast(text, kind) {
      if (!built || text === undefined || text === null) return;
      text = String(text);
      kind = TOAST_KINDS[kind] ? kind : 'info';
      for (let i = 0; i < toasts.length; i++) {
        const t = toasts[i];
        if (t.text === text && !t.out) {
          t.n++; t.t = Math.min(t.t, 0.35);
          t.cnt.textContent = '×' + t.n;
          return;
        }
      }
      const el = document.createElement('div');
      el.className = 'toast k-' + kind;
      el.innerHTML = '<i class="tg"></i><span class="tt">' + esc(text) + '</span><b class="tc"></b>';
      $.toasts.appendChild(el);
      toasts.push({ el, text, t: 0, max: kind === 'quest' ? 4.8 : 3.6, out: false, n: 1, cnt: el.lastChild });
      while (toasts.length > 4) {
        const o = toasts.shift();
        if (o.el.parentNode) o.el.parentNode.removeChild(o.el);
      }
    },

    /** Dünya uzayı (ışıklandırmadan sonra): görev veren NPC işaretleri + hedef okları */
    drawWorld(ctx, game) {
      if (!built) return;
      const st = game.state;
      if (st !== 'play' && st !== 'dialog') return;
      const Q = game.quests;
      const spr = markerSprites();
      ctx.save();
      if (Q && Q.npcs && LV.Quests && LV.Quests.markerFor) {
        for (let i = 0; i < NPC_IDS.length; i++) {
          const e = Q.npcs[NPC_IDS[i]];
          if (!e || e.remove || !onCam(game, e.x, e.y, 80)) continue;
          const m = LV.Quests.markerFor(game, NPC_IDS[i]);
          if (!m) continue;
          const img = m === '!' ? spr.ex : spr.q;
          const bob = Math.sin(uiT * 3 + i * 1.7) * 3;
          ctx.drawImage(img, e.x - img.width / 2, e.y - (e.r || 12) - 30 - img.height + bob);
        }
      }
      const qs = C.activeQuests;
      for (let i = 0; i < qs.length; i++) {
        const q = qs[i], t = q.target;
        if (!t || q.state === 'ready' || !onCam(game, t.x, t.y, 60)) continue;
        const off = q.id === 'starstone' ? 140 : 70;
        const bob = Math.sin(uiT * 3.2 + i) * 4;
        ctx.globalAlpha = 0.85 + 0.15 * Math.sin(uiT * 5);
        ctx.drawImage(spr.chev, t.x - 13, t.y - off - 30 + bob);
      }
      ctx.restore();
    },

    /** Ekran uzayı: görüş dışındaki görev hedefleri için kenar okları */
    drawScreen(ctx, game) {
      if (!built || game.state !== 'play') return;
      const qs = C.activeQuests;
      if (!qs.length) return;
      const cam = game.camera, z = cam.zoom, dpr = cam.dpr || 1;
      const W = game.canvas.width, H = game.canvas.height, m = 64 * dpr;
      const mT = 70 * dpr, mB = 128 * dpr;     // üstte bildirimler, altta kontrol çubuğu
      const p = game.player, b = p ? (p.mount || p) : null;
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold ' + Math.round(12 * dpr) + "px Georgia, 'Palatino Linotype', serif";
      for (let i = 0; i < qs.length; i++) {
        const t = qs[i].target;
        if (!t) continue;
        const sx = (t.x - cam.x - cam.ox) * z, sy = (t.y - cam.y - cam.oy) * z;
        if (sx > m && sx < W - m && sy > m && sy < H - m) continue;
        const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
        const kx = dx !== 0 ? (W / 2 - m) / Math.abs(dx) : Infinity;
        const ky = dy !== 0 ? (H / 2 - (dy < 0 ? mT : mB)) / Math.abs(dy) : Infinity;
        const k = Math.min(kx, ky, 1);
        const ex = cx + dx * k, ey = cy + dy * k, a = Math.atan2(dy, dx);
        const s = dpr * (1 + 0.08 * Math.sin(uiT * 6));
        ctx.globalAlpha = 0.9;
        drawArrowShape(ctx, ex, ey, a, 2.1 * s, qs[i].state === 'ready' ? '#fff0a8' : '#f2c14e', 'rgba(40,24,6,0.95)');
        if (b) {
          const dist = Math.round(Math.hypot(t.x - b.x, t.y - b.y) / tile());
          const lx = ex - Math.cos(a) * 24 * dpr, ly = ey - Math.sin(a) * 24 * dpr;
          ctx.lineWidth = 3 * dpr; ctx.strokeStyle = 'rgba(20,12,6,0.85)';
          ctx.strokeText(dist + ' m', lx, ly);
          ctx.fillStyle = '#ffe9a8'; ctx.fillText(dist + ' m', lx, ly);
        }
      }
      ctx.restore();
    },
  };

  LV.UI = UI;
})();

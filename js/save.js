/* Kayıt / yükleme (LV.Save) — sürümlü şema, modül bölümleri, otomatik + elle kayıt.
   Tasarım:
   - Kayıt = { v, meta, sections:{ id: veri } }. Her sistem kendi bölümünü register() ile ekler;
     ileride envanter / ekonomi / ilerleme kendi bölümlerini ekler, çekirdek şema değişmez.
   - Yükleme her zaman TAZE bir dünyaya uygulanır: başlık ekranındaysa doğrudan, oyun içindeyse
     sayfa yenilenip açılışta uygulanır (olay dinleyicileri / AI durumları temiz kalır).
   - Varlıklar dünya üretimi deterministik olduğu için populate sırasındaki "tür#sıra" anahtarıyla eşlenir. */
(function () {
  'use strict';
  const SCHEMA = 2;
  const PREFIX = 'lv.save.';
  const PENDING = 'lv.pendingLoad';
  const SLOTS = ['auto', 'quick', '1', '2', '3'];
  const SLOT_NAMES = { auto: 'Otomatik Kayıt', quick: 'Hızlı Kayıt', 1: 'Kayıt I', 2: 'Kayıt II', 3: 'Kayıt III' };
  const AUTOSAVE_EVERY = 120;            // sn oynanış
  const KEYED = new Set(['villager', 'guard', 'bandit', 'banditLeader', 'horse', 'cart', 'rock', 'barrel', 'barricade', 'bush', 'hay', 'pblock']);
  const MOVABLE = new Set(['horse', 'cart', 'rock', 'barrel', 'pblock']);
  const PLAYER_STATS = ['hp', 'maxHp', 'stamina', 'maxStamina', 'mana', 'maxMana', 'gold', 'swordDamage', 'fireballPower', 'facing'];

  /** Eski sürümleri SCHEMA'ya taşıyan adımlar: MIGRATE[n](data) → n+1 sürümü */
  const MIGRATE = {
    // v1 → v2: ilerleme sistemi (P1.2) öncesi kayıt — kazanılmış tecrübeyi yapılmış işlerden geri hesapla
    1: (d) => {
      d.v = 2;
      if (d.sections && !d.sections.progress && LV.Progression && LV.Progression.fromLegacy) LV.Progression.fromLegacy(d.sections);
      return d;
    },
  };

  const sections = [];      // {id, order, save(game), load(game, data, v)}
  const registry = [];      // açılışta anahtar verilen varlıklar (listeden silinseler de burada kalır)
  let G = null, baseTiles = null, autoT = 0, questDirty = -1, loading = false;
  let mem = null;           // localStorage yoksa bellek içi yedek

  /* ---------------- depolama ---------------- */
  function store() {
    if (mem) return mem;
    try {
      const k = '__lv_probe__';
      window.localStorage.setItem(k, '1'); window.localStorage.removeItem(k);
      return window.localStorage;
    } catch (e) {
      const m = new Map();
      mem = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
      return mem;
    }
  }
  function readRaw(slot) {
    try { const s = store().getItem(PREFIX + slot); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
  function toast(text, kind) { if (G && G.events) G.events.emit('toast', { text, kind: kind || 'info' }); }
  const num = (v) => typeof v === 'number' && isFinite(v);

  /* ---------------- çekirdek bölümler ---------------- */
  function region(game, x, y) { try { return game.world.regionAt(x, y) || ''; } catch (e) { return ''; } }

  const core = [
    { id: 'time', order: 10,
      save: (g) => ({ hours: g.time.hours, day: g.time.day, playTime: g.playTime || 0 }),
      load: (g, d) => {
        if (num(d.hours) && d.hours >= 0 && d.hours < 24) g.time.hours = d.hours;
        if (num(d.day) && d.day >= 1) g.time.day = Math.floor(d.day);
        g.playTime = num(d.playTime) && d.playTime >= 0 ? d.playTime : 0;
      } },

    // Dünya: üretilmiş haritadan farklı karolar (kül vb.) — tür bazında delta kodlu indeks listesi
    { id: 'world', order: 20,
      save: (g) => {
        const t = g.world.tiles, by = {};
        if (!baseTiles || baseTiles.length !== t.length) return { n: t.length, d: {} };
        for (let i = 0; i < t.length; i++) {
          if (t[i] === baseTiles[i]) continue;
          const L = by[t[i]] || (by[t[i]] = { last: 0, idx: [] });
          L.idx.push(i - L.last); L.last = i;
        }
        const d = {}; for (const k in by) d[k] = by[k].idx;
        return { n: t.length, d };
      },
      load: (g, d) => {
        const w = g.world;
        if (!d || d.n !== w.tiles.length) return;
        const mask = w.puzzleMask;                   // bulmaca odaları: karoları Puzzles bölümü yönetir (eski kayıtlar odaları bozmasın)
        for (const k in d.d) {
          const tile = +k; let i = 0;
          for (const delta of d.d[k]) { i += delta; if (mask && mask[i]) continue; w.setTile(i % w.w, (i / w.w) | 0, tile); }
        }
      } },

    // Anahtarlı varlıklar: ölü/yok olanlar, taşınabilirlerin konumu, binek sahipliği, can
    { id: 'entities', order: 30,
      save: (g) => {
        const out = [];
        // game.entities değil kayıt defteri: ceset solup listeden silinse de "yok oldu" bilgisi korunur
        for (const e of registry) {
          const r = { k: e.saveKey };
          if (e.dead || e.remove) r.gone = 1;
          else {
            if (MOVABLE.has(e.type)) { r.x = Math.round(e.x); r.y = Math.round(e.y); r.a = +e.angle.toFixed(3); }
            if (e.maxHp > 0 && e.hp < e.maxHp) r.hp = Math.round(e.hp);
            if (e.kind === 'mount') { r.o = e.owned ? 1 : 0; if (e.stolen) r.s = 1; }
          }
          if (r.gone || r.x !== undefined || r.hp !== undefined || r.o === 0) out.push(r);
        }
        return out;
      },
      load: (g, list) => {
        if (!Array.isArray(list)) return;
        const map = keyMap(g);
        for (const r of list) {
          const e = r && typeof r.k === 'string' ? map.get(r.k) : null;
          if (!e) continue;
          if (r.gone) { e.dead = true; e.solid = false; e.remove = true; e.interactLabel = null; continue; }
          if (num(r.x) && num(r.y)) {
            e.x = r.x; e.y = r.y; e.vx = 0; e.vy = 0;
            if (typeof r.a === 'number') e.angle = r.a;
            if (e.home) { e.home.x = r.x; e.home.y = r.y; }
            if ('homeAngle' in e) e.homeAngle = e.angle;
          }
          if (num(r.hp) && e.maxHp > 0) e.hp = Math.max(1, Math.min(e.maxHp, r.hp));
          if (e.kind === 'mount' && r.o !== undefined) {
            e.owned = !!r.o; e.stolen = !!r.s;
            if (e.baseLabel) e.interactLabel = e.baseLabel();
          }
        }
      } },

    // Oyuncu: konum, istatistikler, bindiği binek (en son uygulanır)
    { id: 'player', order: 90,
      save: (g) => {
        const p = g.player, b = p.mount || p, s = {};
        for (const k of PLAYER_STATS) if (typeof p[k] === 'number') s[k] = +p[k].toFixed(3);
        return { x: Math.round(b.x), y: Math.round(b.y), stats: s, mount: p.mount && p.mount.saveKey ? p.mount.saveKey : null };
      },
      load: (g, d) => {
        const p = g.player;
        // bozuk/elle düzenlenmiş kayıt: sonlu sayı değilse ya da anlamsızsa mevcut (yeni oyun) değeri korunur
        const st = d.stats && typeof d.stats === 'object' ? d.stats : {};
        for (const k of PLAYER_STATS) {
          const v = st[k];
          if (!num(v)) continue;
          if ((k === 'maxHp' || k === 'maxMana' || k === 'maxStamina' || k === 'swordDamage' || k === 'fireballPower') && !(v > 0)) continue;
          p[k] = k === 'gold' ? Math.max(0, Math.floor(v)) : v;
        }
        p.hp = Math.max(1, Math.min(p.maxHp, p.hp));
        p.mana = Math.max(0, Math.min(p.maxMana, p.mana)); p.stamina = Math.max(0, Math.min(p.maxStamina, p.stamina));
        p.invuln = 1.5;                              // yüklenir yüklenmez hasar almasın
        const W = g.world, TSZ = LV.CFG.TILE;
        if (num(d.x) && num(d.y) && d.x >= 0 && d.y >= 0 && d.x < W.w * TSZ && d.y < W.h * TSZ) { p.x = d.x; p.y = d.y; }
        p.vx = 0; p.vy = 0;
        // eski kayıt: konum artık duvar içindeyse (yeni harabe odaları) en yakın boş karoya
        const w = g.world, TS = LV.CFG.TILE, tx0 = Math.floor(p.x / TS), ty0 = Math.floor(p.y / TS);
        if (w && w.isSolid(tx0, ty0)) {
          let best = null;
          for (let r = 1; r < 8 && !best; r++) for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && !w.isSolid(tx0 + dx, ty0 + dy)) { best = { x: (tx0 + dx + 0.5) * TS, y: (ty0 + dy + 0.5) * TS }; break; }
          }
          if (best) { p.x = best.x; p.y = best.y; }
        }
        if (d.mount) {
          const mt = keyMap(g).get(d.mount);
          if (mt && !mt.remove && !mt.rider && p.mountUp) { mt.x = p.x; mt.y = p.y; p.mountUp(g, mt); }   // doğrulanmış/duvardan çıkarılmış oyuncu konumu (ham d.x değil)
        }
      } },
  ];

  function keyMap() {
    const m = new Map();
    for (const e of registry) m.set(e.saveKey, e);
    return m;
  }

  /** populate sonrası deterministik anahtarlar: "tür#sıra"; varlıklar kayıt defterinde kalıcı tutulur. */
  function assignKeys(g) {
    const count = {};
    registry.length = 0;
    for (const e of g.entities) {
      if (!KEYED.has(e.type)) continue;
      const n = count[e.type] = (count[e.type] || 0) + 1;
      e.saveKey = e.type + '#' + n;
      registry.push(e);
    }
  }

  /* ---------------- kayıt kuralları ---------------- */
  function canSave(g) {
    if (!g || !g.player || g.state === 'title') return { ok: false, reason: 'Yolculuk henüz başlamadı.' };
    if (g.player.dead || g.state === 'dead') return { ok: false, reason: 'Düşmüşken kayıt yapılamaz.' };
    if (g.wanted && g.wanted.level > 0) return { ok: false, reason: 'Muhafızlar peşindeyken kayıt yapılamaz.' };
    return { ok: true };
  }

  function serialize(g) {
    const data = { v: SCHEMA, meta: {}, sections: {} };
    for (const s of sections) {
      try { data.sections[s.id] = s.save(g); } catch (err) { console.error('[kayıt:' + s.id + ']', err); }
    }
    const p = g.player, b = p.mount || p, act = g.quests && g.quests.list ? g.quests.list.filter((q) => q.state === 'active' || q.state === 'ready').length : 0;
    data.meta = {
      savedAt: new Date().toISOString(),
      day: g.time.day || 1,
      time: LV.Lighting && LV.Lighting.timeString ? LV.Lighting.timeString(g) : '',
      region: region(g, b.x, b.y),
      gold: Math.floor(p.gold || 0),
      quests: act,
      done: g.quests && g.quests.list ? g.quests.list.filter((q) => q.state === 'done').length : 0,
      playTime: Math.floor(g.playTime || 0),
    };
    return data;
  }

  function migrate(data) {
    let d = data;
    while (d && d.v < SCHEMA) {
      const f = MIGRATE[d.v];
      if (!f) return null;
      d = f(d);
    }
    return d && d.v === SCHEMA ? d : null;
  }

  /** Taze (henüz oynanmamış) oyuna kayıt uygular. */
  function apply(g, raw) {
    const data = migrate(raw);
    if (!data || !data.sections) return false;
    for (const s of sections) {
      if (!(s.id in data.sections)) continue;
      const sec = data.sections[s.id];
      if (sec === null || typeof sec !== 'object') { console.warn('[yükleme:' + s.id + '] geçersiz bölüm atlandı'); continue; }   // bozuk bölüm: varsayılan kalır
      try { s.load(g, data.sections[s.id], data.v); } catch (err) { console.error('[yükleme:' + s.id + ']', err); }
    }
    autoT = 0;
    g.snapCamera();
    return true;
  }

  function write(slot, silent) {
    const c = canSave(G);
    if (!c.ok) { if (!silent) toast(c.reason, 'bad'); return false; }
    try {
      store().setItem(PREFIX + slot, JSON.stringify(serialize(G)));
      if (mem && !silent) toast('Tarayıcı kalıcı kayda izin vermiyor; kayıt yalnızca bu oturumda tutulacak.', 'bad');
      else if (!silent) toast((SLOT_NAMES[slot] || 'Kayıt') + ' yazıldı.', 'good');
      else toast('Otomatik kayıt', 'info');
      G.events.emit('saved', { slot });
      return true;
    } catch (err) {
      console.error('[kayıt]', err);
      toast('Kayıt başarısız: depolama dolu ya da kapalı.', 'bad');
      return false;
    }
  }

  /** Oyun içinden yükleme: sayfayı yenile, açılışta uygula. Başlıktaysa doğrudan uygula. */
  function load(slot) {
    const raw = readRaw(slot);
    if (!raw) { toast('Bu yuvada kayıt yok.', 'bad'); return false; }
    if (!migrate(raw)) { toast('Bu kayıt oyunun bu sürümüyle açılamıyor.', 'bad'); return false; }
    if (G.state === 'title' && !G.t) {
      if (!apply(G, raw)) { toast('Bu kayıt bozuk; açılamadı.', 'bad'); return false; }
      G.start();
      toast((SLOT_NAMES[slot] || 'Kayıt') + ' yüklendi.', 'good');
      return true;
    }
    loading = true;
    try { window.sessionStorage.setItem(PENDING, slot); } catch (e) { loading = false; toast('Yükleme başlatılamadı.', 'bad'); return false; }
    window.location.reload();
    return true;
  }

  function latestSlot() {
    let best = null, bt = '';
    for (const s of SLOTS) {
      const r = readRaw(s);
      if (r && r.meta && r.meta.savedAt > bt) { bt = r.meta.savedAt; best = s; }
    }
    return best;
  }

  /* ---------------- arayüz (başlık + duraklat menüsüne eklenen düğmeler, yuva paneli) ---------------- */
  const UIX = { panel: null, list: null, title: null, mode: 'load', armed: null, cont: null };

  function fmtPlay(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h} sa ${m} dk` : `${m} dk`;
  }
  function fmtDate(iso) {
    try { const d = new Date(iso); return d.toLocaleDateString('tr-TR') + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function buildUI() {
    const root = document.getElementById('hud');
    if (!root) return;
    const panel = document.createElement('div');
    panel.className = 'sv-panel';
    panel.innerHTML = '<div class="sv-box"><div class="t-orn"><i></i><b></b><i></i></div><h3 class="sv-title"></h3>' +
      '<div class="sv-list"></div><div class="sv-foot"><button class="btn" data-sv="close">Geri</button></div></div>';
    root.appendChild(panel);
    UIX.panel = panel; UIX.list = panel.querySelector('.sv-list'); UIX.title = panel.querySelector('.sv-title');
    panel.addEventListener('click', onPanelClick);

    const tStart = root.querySelector('.scr-title [data-act="start"]');
    if (tStart) {
      const wrap = document.createElement('div');
      wrap.className = 'sv-tbtns';
      wrap.innerHTML = '<button class="btn sv-cont" data-sv="continue">Devam Et</button><button class="btn" data-sv="open-load">Kayıtlar</button>';
      tStart.insertAdjacentElement('afterend', wrap);
      UIX.cont = wrap.querySelector('.sv-cont');
      wrap.addEventListener('click', onPanelClick);
      refreshTitle();
    }
    const pBtns = root.querySelector('.scr-pause .p-btns');
    if (pBtns) {
      const s = document.createElement('button'); s.className = 'btn'; s.setAttribute('data-sv', 'open-save'); s.textContent = 'Kaydet';
      const l = document.createElement('button'); l.className = 'btn'; l.setAttribute('data-sv', 'open-load'); l.textContent = 'Yükle';
      pBtns.insertBefore(l, pBtns.children[1] || null);
      pBtns.insertBefore(s, l);
      pBtns.addEventListener('click', onPanelClick);
    }
  }

  function refreshTitle() {
    if (!UIX.cont) return;
    const s = latestSlot();
    UIX.cont.style.display = s ? '' : 'none';
    UIX.cont.title = s ? (SLOT_NAMES[s] + ' — ' + fmtDate(readRaw(s).meta.savedAt)) : '';
  }

  function openPanel(mode) {
    if (!UIX.panel) return;
    UIX.mode = mode; UIX.armed = null;
    UIX.title.textContent = mode === 'save' ? 'Kaydet' : 'Kayıt Yükle';
    renderList();
    UIX.panel.classList.add('open');
  }
  function closePanel() { if (UIX.panel) { UIX.panel.classList.remove('open'); UIX.armed = null; } }
  function panelOpen() { return !!(UIX.panel && UIX.panel.classList.contains('open')); }

  function renderList() {
    const slots = UIX.mode === 'save' ? ['1', '2', '3'] : SLOTS;
    let html = '';
    if (UIX.mode === 'save') {
      const c = canSave(G);
      if (!c.ok) html += '<div class="sv-warn">' + esc(c.reason) + '</div>';
    }
    for (const s of slots) {
      const r = readRaw(s), m = r && r.meta;
      const armed = UIX.armed === s;
      const dis = UIX.mode === 'load' ? !r : !canSave(G).ok;
      html += `<button class="sv-slot${r ? '' : ' empty'}${armed ? ' armed' : ''}" data-sv="slot" data-slot="${s}"${dis ? ' disabled' : ''}>` +
        `<span class="sv-name">${SLOT_NAMES[s]}</span>` +
        (m ? `<span class="sv-meta">Gün ${esc(m.day)} · ${esc(m.time)} · ${esc(m.region)}</span>` +
             `<span class="sv-sub">${esc(m.gold)} altın · ${esc(m.quests)} aktif, ${esc(m.done || 0)} biten görev · ${fmtPlay(+m.playTime || 0)} oynandı</span>` +
             `<span class="sv-date">${fmtDate(m.savedAt)}</span>`
           : '<span class="sv-meta">Boş</span>') +
        (armed ? '<span class="sv-confirm">Üzerine yazmak için tekrar tıkla</span>' : '') +
        '</button>';
    }
    UIX.list.innerHTML = html;
  }

  function onPanelClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-sv]') : null;
    if (!b || b.disabled) return;
    e.stopPropagation();
    if (LV.Audio && LV.Audio.play) LV.Audio.play('ui');
    const act = b.getAttribute('data-sv');
    if (act === 'close') closePanel();
    else if (act === 'open-save') openPanel('save');
    else if (act === 'open-load') openPanel('load');
    else if (act === 'continue') { const s = latestSlot(); if (s) { if (LV.Audio && LV.Audio.init) LV.Audio.init(); load(s); } }
    else if (act === 'slot') {
      const slot = b.getAttribute('data-slot');
      if (UIX.mode === 'load') { if (LV.Audio && LV.Audio.init) LV.Audio.init(); closePanel(); load(slot); return; }
      if (readRaw(slot) && UIX.armed !== slot) { UIX.armed = slot; renderList(); return; }
      if (write(slot, false)) { closePanel(); refreshTitle(); }
    }
  }

  function onKey(e) {
    if (!G) return;
    if (panelOpen() && e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closePanel(); return; }
    if (e.repeat) return;
    if (e.code === 'F5') {
      e.preventDefault();                      // tarayıcı yenilemesini engelle
      if (G.state === 'play' || G.state === 'paused' || G.state === 'skills' || G.state === 'inventory') write('quick', false);
    } else if (e.code === 'F9') {
      e.preventDefault();
      if (G.state !== 'dialog') load(readRaw('quick') ? 'quick' : (latestSlot() || 'quick'));
    }
  }

  /* ---------------- API ---------------- */
  const Save = {
    SCHEMA, SLOTS,

    /** Yeni bölüm ekle (aynı id ikinci kez eklenirse güncellenir). order küçük olan önce yüklenir; 'player' 90'dır. */
    register(id, handler, order = 50) {
      const i = sections.findIndex((s) => s.id === id);
      const s = { id, order, save: handler.save, load: handler.load };
      if (i >= 0) sections[i] = s; else sections.push(s);
      sections.sort((a, b) => a.order - b.order);
    },

    /** main.js boot sonunda çağırır (populate + UI.init sonrası). */
    init(game) {
      G = game;
      if (game.playTime === undefined) game.playTime = 0;
      for (const s of core) Save.register(s.id, s, s.order);
      assignKeys(game);
      baseTiles = game.world.tiles.slice();
      buildUI();
      window.addEventListener('keydown', onKey, true);
      game.events.on('quest', () => { questDirty = 1.0; });
      game.events.on('state', (d) => { if (d.to !== 'paused' && d.to !== 'title') closePanel(); });
      const flush = () => { if (!loading && G.state !== 'title' && canSave(G).ok) { try { store().setItem(PREFIX + 'auto', JSON.stringify(serialize(G))); } catch (e) { /* sessiz */ } } };
      window.addEventListener('pagehide', flush);

      // oyun içi "Yükle" sonrası yenilenen sayfa: bekleyen kaydı uygula ve doğrudan oyuna gir
      let pending = null;
      try { pending = window.sessionStorage.getItem(PENDING); window.sessionStorage.removeItem(PENDING); } catch (e) { pending = null; }
      if (pending && !window.LV_TEST) {
        const raw = readRaw(pending);
        if (raw && apply(game, raw)) {
          game.start();
          toast((SLOT_NAMES[pending] || 'Kayıt') + ' yüklendi.', 'good');
        } else toast('Bu kayıt bozuk; açılamadı.', 'bad');
      }
    },

    /** main.step her adımda çağırır: oynanış süresi + otomatik kayıt. */
    update(game, dt) {
      game.playTime = (game.playTime || 0) + dt;
      autoT += dt;
      if (questDirty > 0) {
        questDirty -= dt;
        if (questDirty <= 0) { questDirty = -1; if (canSave(game).ok) { write('auto', true); autoT = 0; } }
      }
      if (autoT >= AUTOSAVE_EVERY) {
        if (canSave(game).ok && game.state === 'play') { write('auto', true); autoT = 0; }
        else autoT = AUTOSAVE_EVERY - 10;      // uygun olunca 10 sn içinde yeniden dene
      }
    },

    save: (slot) => write(slot, slot === 'auto'),
    load,
    apply,
    serialize,
    canSave,
    list: () => SLOTS.map((s) => ({ slot: s, name: SLOT_NAMES[s], meta: (readRaw(s) || {}).meta || null })),
    read: readRaw,
    remove: (slot) => { try { store().removeItem(PREFIX + slot); } catch (e) { /* sessiz */ } },
    latest: latestSlot,
    isPanelOpen: panelOpen,
  };

  LV.Save = Save;
})();

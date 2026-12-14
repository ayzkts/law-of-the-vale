/* Yol bulma (LV.Nav) — P2.2.
   - Karo ızgarasında 8 yönlü A* (köşe kesme yok). Adım maliyeti = (1 | √2) × hedef karonun maliyeti; en ucuz karo MIN_COST,
     sezgisel = octile × MIN_COST → kabul edilebilir ve tutarlı (en kısa yolu bulur, düğümü yeniden açmaz).
   - Aramalar kuyrukta, karelere dağıtılır: adım başına düğüm bütçesi VE gerçek süre bütçesi (performance.now).
   - Yumuşatma: NPC yarıçapı kadar kalın görüş hattı (merkez + iki yan çizgi) → köşe kesme / duvara sürtme yok.
   - Önbellek: (başlangıç karosu, hedef karosu) → yol; yürünebilirlik değişince temizlenir.
   - Geçici dinamik engel cezası yalnızca isteyen NPC'nin aramasına eklenir, önbelleğe yazılmaz (başkasının rotası bozulmaz).
   - Takip: navTo (fizikli, yakın NPC), farStep (fiziksiz, uzak NPC; yalnız doğrulanmış yol parçaları üzerinde ilerler). */
(function () {
  'use strict';
  const U = LV.U;
  const MIN_COST = 0.7, DIAG = Math.SQRT2;
  const NODE_BUDGET = 1600, TIME_BUDGET = 0.35, MAX_NODES = 12000, CACHE_MAX = 256, AVOID_COST = 6;
  const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];

  let G = null, W = 0, H = 0, N = 0, TS = 32, ver = -1;
  let walk = null, cost = null, comp = null, edge = null;   // comp: bağlı bölge etiketi; edge: katıya komşu karo (geniş arama)
  let gS = null, par = null, seen = null, closed = null, gen = 0;
  let hIdx = null, hKey = null, hLen = 0;
  const queue = [];
  let cur = null;                 // etkin arama
  const cache = new Map();
  let lastPumpT = -1;
  const S = { searches: 0, ok: 0, fail: 0, unreach: 0, retargets: 0, cacheHits: 0, nodes: 0, frameNodes: 0, frameMs: 0, maxFrameMs: 0, maxFrameNodes: 0, rebuilds: 0, regions: 0 };

  /* ------------------------------------------------ ızgara */
  function tileCost(T, t) {
    if (t === T.ROAD || t === T.COBBLE || t === T.BRIDGE) return MIN_COST;
    if (t === T.FLOOR || t === T.RUINFLOOR) return 0.85;
    if (t === T.DIRT || t === T.SAND || t === T.ASH) return 0.95;
    if (t === T.FIELD) return 1.3;
    return 1;
  }
  function build(game) {
    const w = game.world;
    G = game; W = w.w; H = w.h; N = W * H; TS = LV.CFG.TILE;
    const first = !walk;
    if (!walk) {
      walk = new Uint8Array(N); cost = new Float32Array(N); comp = new Int32Array(N); edge = new Uint8Array(N);
      gS = new Float32Array(N); par = new Int32Array(N); seen = new Uint32Array(N); closed = new Uint32Array(N);
      hIdx = new Int32Array(N * 4); hKey = new Float32Array(N * 4);
    }
    let changed = false;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, v = w.isSolid(x, y) ? 0 : 1;
      if (walk[i] !== v) { walk[i] = v; changed = true; }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!walk[i]) { cost[i] = 99; continue; }
      let c = tileCost(w.T, w.tiles[i]);
      // duvar dibinden hafif kaçın (≥ MIN_COST korunur → sezgisel bozulmaz)
      const e = !ok(x + 1, y) || !ok(x - 1, y) || !ok(x, y + 1) || !ok(x, y - 1);
      if (e) c += 0.15;
      cost[i] = c; edge[i] = e ? 1 : 0;
    }
    ver = w.version;
    S.rebuilds++;
    if (changed || first) label();
    if (changed) { cache.clear(); if (cur) restart(cur); }
  }
  /** Bağlı bölgeler (4-komşu = köşe kesmesiz 8 yönlü A* ile aynı erişim). Farklı bölgedeki hedef aranmadan reddedilir:
      ulaşılamaz istek eskiden MAX_NODES (12.000) düğüm yakıp FIFO kuyruğu ~8 adım tıkıyordu (P4 kapanış D2). */
  function label() {
    comp.fill(-1);
    const stack = new Int32Array(N);
    let id = 0;
    for (let s = 0; s < N; s++) {
      if (!walk[s] || comp[s] >= 0) continue;
      let sp = 0; stack[sp++] = s; comp[s] = id;
      while (sp) {
        const i = stack[--sp], x = i % W, y = (i / W) | 0;
        if (x + 1 < W && walk[i + 1] && comp[i + 1] < 0) { comp[i + 1] = id; stack[sp++] = i + 1; }
        if (x > 0 && walk[i - 1] && comp[i - 1] < 0) { comp[i - 1] = id; stack[sp++] = i - 1; }
        if (y + 1 < H && walk[i + W] && comp[i + W] < 0) { comp[i + W] = id; stack[sp++] = i + W; }
        if (y > 0 && walk[i - W] && comp[i - W] < 0) { comp[i - W] = id; stack[sp++] = i - W; }
      }
      id++;
    }
    S.regions = id;
  }
  function ok(x, y) { return x >= 0 && y >= 0 && x < W && y < H && walk[y * W + x] === 1; }
  function ensure(game) {
    if (!walk || G !== game) { G = null; build(game); }
    else if (game.world.version !== ver) build(game);
  }
  const walkPx = (x, y) => ok(Math.floor(x / TS), Math.floor(y / TS));

  /** Kalın görüş hattı: r yarıçaplı daire bu çizgi boyunca katıya değmeden geçer mi?
      avoid verilirse o karolar da engel sayılır (dinamik engel cezası yumuşatmada kaybolmasın). */
  function clearLine(x0, y0, x1, y1, r, avoid) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
    const okp = avoid ? (x, y) => { if (!walkPx(x, y)) return false; const i = Math.floor(y / TS) * W + Math.floor(x / TS); return avoid.indexOf(i) < 0; } : walkPx;
    if (L < 1) return okp(x1, y1);
    const nx = -dy / L * r, ny = dx / L * r, n = Math.ceil(L / 8);
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = x0 + dx * t, y = y0 + dy * t;
      if (!okp(x, y) || !okp(x + nx, y + ny) || !okp(x - nx, y - ny)) return false;
    }
    return true;
  }
  /** Yürünür en yakın karo (spiral, en çok R karo). region verilirse önce o bölgedeki karo aranır
      (hedef çitin/suyun öte yakasındaysa NPC berideki en yakın karoya gider; yoksa eski davranış). */
  function nearestWalk(tx, ty, R, region) {
    if (region !== undefined && region >= 0) {
      if (ok(tx, ty) && comp[ty * W + tx] === region) return ty * W + tx;
      for (let r = 1; r <= (R || 4); r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        if (ok(tx + i, ty + j) && comp[(ty + j) * W + tx + i] === region) return (ty + j) * W + tx + i;
      }
    }
    if (ok(tx, ty)) return ty * W + tx;
    for (let r = 1; r <= (R || 4); r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      if (ok(tx + i, ty + j)) return (ty + j) * W + tx + i;
    }
    return -1;
  }

  /* ------------------------------------------------ ikili yığın */
  function hPush(i, k) {
    if (hLen >= hIdx.length) return;
    let n = hLen++;
    while (n > 0) { const p = (n - 1) >> 1; if (hKey[p] <= k) break; hIdx[n] = hIdx[p]; hKey[n] = hKey[p]; n = p; }
    hIdx[n] = i; hKey[n] = k;
  }
  function hPop() {
    const top = hIdx[0], li = hIdx[--hLen], lk = hKey[hLen];
    let n = 0;
    for (;;) {
      let c = n * 2 + 1;
      if (c >= hLen) break;
      if (c + 1 < hLen && hKey[c + 1] < hKey[c]) c++;
      if (hKey[c] >= lk) break;
      hIdx[n] = hIdx[c]; hKey[n] = hKey[c]; n = c;
    }
    hIdx[n] = li; hKey[n] = lk;
    return top;
  }

  /* ------------------------------------------------ arama */
  function heur(i, gx, gy) {
    const x = i % W, y = (i / W) | 0, dx = Math.abs(x - gx), dy = Math.abs(y - gy);
    return MIN_COST * (dx + dy + (DIAG - 2) * Math.min(dx, dy));
  }
  function restart(t) {
    gen++; hLen = 0; t.expanded = 0;
    gS[t.s] = 0; par[t.s] = -1; seen[t.s] = gen;
    hPush(t.s, heur(t.s, t.gx, t.gy));
  }
  function finish(t, okFound) {
    t.done = true; t.ok = okFound; cur = null;
    S.searches++; if (okFound) S.ok++; else S.fail++;
    if (!okFound) return;
    const tiles = [];
    for (let i = t.g; i !== -1; i = par[i]) tiles.push(i);
    tiles.reverse();
    const raw = new Float32Array(tiles.length * 2);
    for (let k = 0; k < tiles.length; k++) { raw[k * 2] = (tiles[k] % W + 0.5) * TS; raw[k * 2 + 1] = (((tiles[k] / W) | 0) + 0.5) * TS; }
    t.pts = smooth(raw, t.r, t.avoid);
    if (!t.avoid) { cache.set(t.key, t.pts); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); }
  }
  /** Dize çekme: kalın görüş hattıyla atlanabilen ara noktaları at (ileri bakış ≤ 24 nokta). */
  function smooth(raw, r, avoid) {
    const n = raw.length / 2;
    if (n <= 2) return raw;
    const out = [raw[0], raw[1]];
    let i = 0;
    while (i < n - 1) {
      let j = Math.min(n - 1, i + 24);
      while (j > i + 1 && !clearLine(raw[i * 2], raw[i * 2 + 1], raw[j * 2], raw[j * 2 + 1], r, avoid)) j--;
      out.push(raw[j * 2], raw[j * 2 + 1]);
      i = j;
    }
    return new Float32Array(out);
  }
  /** Bütçe dolana dek kuyruktaki aramaları ilerlet. */
  function pump(game) {
    ensure(game);
    const t0 = performance.now();
    let nodes = 0;
    while (nodes < NODE_BUDGET) {
      if (!cur) {
        while (queue.length && queue[0].cancelled) queue.shift();
        if (!queue.length) break;
        cur = queue.shift(); cur.started = true;
        // aynı (başlangıç, hedef, r) isteği kuyruktayken önceki bitirdiyse önbellekten tamamla (yinelenen arama yok)
        const hit = cur.avoid ? null : cache.get(cur.key);
        if (hit) { cur.done = true; cur.ok = true; cur.pts = hit; S.cacheHits++; cur = null; continue; }
        restart(cur);
      }
      const t = cur, av = t.avoid;
      let found = false, dead = false;
      while (nodes < NODE_BUDGET) {
        if (!hLen) { dead = true; break; }
        const i = hPop();
        if (closed[i] === gen) continue;
        closed[i] = gen;
        if (i === t.g) { found = true; break; }
        nodes++; t.expanded++;
        if (t.expanded > MAX_NODES) { dead = true; break; }
        const x = i % W, y = (i / W) | 0, gi = gS[i];
        for (let d = 0; d < 8; d++) {
          const nx = x + DX[d], ny = y + DY[d];
          if (!ok(nx, ny)) continue;
          if (d >= 4 && (!ok(x + DX[d], y) || !ok(x, y + DY[d]))) continue;   // köşe kesme yok
          const ni = ny * W + nx;
          if (closed[ni] === gen) continue;
          if (t.wide && edge[ni] && ni !== t.g) continue;   // geniş (araba) arama: duvar/çit dibindeki karolardan geçmez
          let c = cost[ni];
          if (av && av.indexOf(ni) >= 0) c += AVOID_COST;
          const ng = gi + (d >= 4 ? DIAG : 1) * c;
          if (seen[ni] === gen && ng >= gS[ni]) continue;
          seen[ni] = gen; gS[ni] = ng; par[ni] = i;
          hPush(ni, ng + heur(ni, t.gx, t.gy));
        }
        if ((nodes & 31) === 0 && performance.now() - t0 > TIME_BUDGET) break;
      }
      if (found) finish(t, true);
      else if (dead) finish(t, false);
      if (performance.now() - t0 > TIME_BUDGET) break;
    }
    const ms = performance.now() - t0;
    S.nodes += nodes; S.frameNodes = nodes; S.frameMs = ms;
    if (ms > S.maxFrameMs) S.maxFrameMs = ms;
    if (nodes > S.maxFrameNodes) S.maxFrameNodes = nodes;
  }
  /** Her simülasyon adımında bir kez (ilk Nav çağrısı tetikler). */
  function tick(game) { if (game.t !== lastPumpT) { lastPumpT = game.t; pump(game); } }

  /** Yol isteği. o: {r: NPC yarıçapı, avoid: [karo indeksleri], wide: araba gibi geniş gövde (r ≤ 22, duvar dibi karolar kapalı)}.
      Önbellekteyse hemen döner. */
  function request(game, sx, sy, gx, gy, o) {
    ensure(game);
    const wide = !!(o && o.wide);
    const r = Math.min(wide ? 22 : 14, Math.max(6, (o && o.r) || 11)) + (wide ? 0.5 : 0);   // +0,5: geniş istekler ayrı önbellek anahtarı
    const s = nearestWalk(Math.floor(sx / TS), Math.floor(sy / TS), 3);
    const g = nearestWalk(Math.floor(gx / TS), Math.floor(gy / TS), 4, s >= 0 ? comp[s] : undefined);
    const t = { s, g, gx: g % W, gy: (g / W) | 0, r, wide, avoid: (o && o.avoid && o.avoid.length) ? o.avoid.slice() : null,
      key: (s * N + g) * 64 + r * 2, done: false, ok: false, pts: null, cancelled: false, expanded: 0 };
    if (s < 0 || g < 0) { t.done = true; S.fail++; return t; }
    if (comp[s] !== comp[g]) { t.done = true; S.fail++; S.unreach++; return t; }   // farklı bölge: aramaya gerek yok
    if (s === g) { t.done = true; t.ok = true; t.pts = new Float32Array([(g % W + 0.5) * TS, (((g / W) | 0) + 0.5) * TS]); return t; }
    if (!t.avoid) {
      const c = cache.get(t.key);
      if (c) { cache.delete(t.key); cache.set(t.key, c); t.done = true; t.ok = true; t.pts = c; S.cacheHits++; return t; }
    }
    queue.push(t);
    return t;
  }
  function cancel(t) { if (t && !t.done) { t.cancelled = true; if (cur === t) { cur = null; hLen = 0; } } }
  /** Kuyrukta bekleyen (henüz başlamamış) isteğin hedefini yerinde güncelle: kuyruk sırası korunur.
      Eskiden hareketli hedefi kovalayan NPC her 0,35 sn'de isteğini iptal edip kuyruğun sonuna ekliyordu → yoğunlukta açlık (D2). */
  function retarget(t, sx, sy, gx, gy) {
    if (!t || t.done || t.started || t.cancelled || t.avoid) return false;
    const s = nearestWalk(Math.floor(sx / TS), Math.floor(sy / TS), 3);
    const g = s >= 0 ? nearestWalk(Math.floor(gx / TS), Math.floor(gy / TS), 4, comp[s]) : -1;
    if (s < 0 || g < 0 || comp[s] !== comp[g]) return false;
    t.s = s; t.g = g; t.gx = g % W; t.gy = (g / W) | 0; t.key = (s * N + g) * 64 + t.r * 2;
    S.retargets++;
    if (s === g) { t.done = true; t.ok = true; t.cancelled = true; t.pts = new Float32Array([(g % W + 0.5) * TS, (((g / W) | 0) + 0.5) * TS]); return true; }
    const c = cache.get(t.key);
    if (c) { t.done = true; t.ok = true; t.cancelled = true; t.pts = c; S.cacheHits++; }
    return true;
  }

  /* ------------------------------------------------ takip */
  function navState(e) {
    return e._nav || (e._nav = { gx: NaN, gy: NaN, t: null, pts: null, i: 0, repT: 0, failT: 0, lookT: 0, chkT: 0, cx: e.x, cy: e.y,
      avoid: [], avoidT: 0, yieldT: 0, yx: 0, yy: 0, direct: false, dirT: 0 });
  }
  function want(game, e, st, x, y) {
    if (st.failT > 0 || st.repT > 0) return;
    if (st.t && !st.t.done && Math.abs(x - st.gx) < 48 && Math.abs(y - st.gy) < 48) return;
    if (st.pts && Math.abs(x - st.gx) < 40 && Math.abs(y - st.gy) < 40 && st.avoidT <= 0) return;
    if (st.t && st.avoidT <= 0 && retarget(st.t, e.x, e.y, x, y)) { st.gx = x; st.gy = y; st.repT = 0.35; st.pts = null; st.i = 0; return; }
    if (st.t) cancel(st.t);
    st.gx = x; st.gy = y; st.repT = 0.35;
    st.t = request(game, e.x, e.y, x, y, { r: e.r, avoid: st.avoidT > 0 ? st.avoid : null });
    st.pts = null; st.i = 0;
  }
  function take(st) {
    const t = st.t;
    if (!t || !t.done) return;
    st.t = null;
    if (t.ok && t.pts) { st.pts = t.pts; st.i = t.pts.length > 2 ? 1 : 0; }
    else { st.pts = null; st.failT = 2; }
  }
  function timers(st, dt) {
    if (st.repT > 0) st.repT -= dt;
    if (st.failT > 0) st.failT -= dt;
    if (st.lookT > 0) st.lookT -= dt;
    if (st.dirT > 0) st.dirT -= dt;
    if (st.yieldT > 0) st.yieldT -= dt;
    if (st.avoidT > 0) { st.avoidT -= dt; if (st.avoidT <= 0) st.avoid.length = 0; }
  }
  /**
   * Fizikli takip. Dönüş: 1 vardı, 0 yolda, -1 ulaşılamaz (eski düz yönelişe düşer).
   * o: {arrive: px (varsayılan 10), direct: düz görüş hattında A*'sız git (varsayılan true)}
   */
  function navTo(game, e, x, y, speed, dt, o) {
    tick(game);
    const st = navState(e);
    timers(st, dt);
    const steer = LV.Entities.steerTo;
    const arrive = (o && o.arrive) || 10;
    const dg = Math.hypot(x - e.x, y - e.y);
    if (dg <= arrive) { steer(game, e, x, y, 0, dt, 10); st.pts = null; return 1; }
    // kapı / köprü kilidi: sıra bekleyen, yana çekilir
    if (st.yieldT > 0) { steer(game, e, e.x + st.yx, e.y + st.yy, speed * 0.6, dt, 10); return 0; }
    // düz görüş hattı (kısa mesafe): A* gerekmez
    // (takılma cezası sürerken düz moda dönülmez: karolar açık görünse de önde dinamik engel var)
    if (st.dirT <= 0) { st.dirT = 0.25; st.direct = (!o || o.direct !== false) && st.avoidT <= 0 && dg < 260 && clearLine(e.x, e.y, x, y, Math.min(e.r, 14)); }
    let tx = x, ty = y, res = 0;
    if (st.direct) { st.pts = null; if (st.t) { cancel(st.t); st.t = null; } }
    else {
      want(game, e, st, x, y); take(st);
      if (st.pts) {
        const p = st.pts, n = p.length / 2;
        if (st.lookT <= 0 && st.i + 1 < n) { st.lookT = 0.3; if (clearLine(e.x, e.y, p[(st.i + 1) * 2], p[(st.i + 1) * 2 + 1], Math.min(e.r, 14), st.avoidT > 0 ? st.avoid : null)) st.i++; }
        let wx = p[st.i * 2], wy = p[st.i * 2 + 1];
        if (Math.hypot(wx - e.x, wy - e.y) < 12 && st.i < n - 1) { st.i++; wx = p[st.i * 2]; wy = p[st.i * 2 + 1]; }
        if (st.i >= n - 1) { tx = x; ty = y; }                  // son parça: gerçek hedefe
        else {
          const ddx = wx - e.x, ddy = wy - e.y, L = Math.hypot(ddx, ddy) || 1;
          tx = wx + ddx / L * 20; ty = wy + ddy / L * 20;      // ara noktada yavaşlama
        }
      } else if (st.failT > 0) res = -1;
    }
    steer(game, e, tx, ty, speed, dt, 9);
    // takılma: 1 sn'de 6 px'ten az ilerleme
    st.chkT += dt;
    if (st.chkT >= 1) {
      const moved = Math.hypot(e.x - st.cx, e.y - st.cy);
      st.chkT = 0; st.cx = e.x; st.cy = e.y;
      if (moved < 6 && speed > 0 && !(e.stun > 0)) unstick(game, e, st, tx, ty);
    }
    return res;
  }
  /** Takılan NPC: önündeki canlıya yol ver (düşük öncelikli olan yana çekilir) ya da önündeki karoya özel ceza ile yeniden yol ara. */
  function unstick(game, e, st, tx, ty) {
    const a = Math.atan2(ty - e.y, tx - e.x), ca = Math.cos(a), sa = Math.sin(a);
    if (game.grid) {
      const buf = [];
      game.grid.query(e.x + ca * e.r * 2, e.y + sa * e.r * 2, e.r * 2.2, buf);
      for (const o of buf) {
        if (o === e || o.dead || o.remove || o.kind !== 'actor' || o === game.player) continue;
        if ((o.id || 0) < (e.id || 0)) continue;               // küçük id geçiş hakkına sahip
        st.yieldT = 0.7; st.yx = -sa * 26; st.yy = ca * 26;     // sağa çekil
        return;
      }
    }
    // engelin kapladığı karolar: önündeki 2 karo + yanları (yalnız bu NPC'nin aramasında maliyet; yasak değil)
    for (let k = 1; k <= 2; k++) for (let s = -1; s <= 1; s++) {
      const px = e.x + ca * (e.r + 16 * k) - sa * s * 20, py = e.y + sa * (e.r + 16 * k) + ca * s * 20;
      const fx = Math.floor(px / TS), fy = Math.floor(py / TS);
      if (fx < 0 || fy < 0 || fx >= W || fy >= H) continue;
      const i = fy * W + fx;
      if (st.avoid.indexOf(i) < 0) st.avoid.push(i);
    }
    while (st.avoid.length > 12) st.avoid.shift();
    st.avoidT = 4; st.repT = 0; st.failT = 0; st.direct = false; st.dirT = 1;
    if (st.t) { cancel(st.t); st.t = null; }
    st.pts = null; st.gx = NaN;
  }
  /**
   * Uzak NPC: fiziksiz, yalnız doğrulanmış yol parçaları boyunca ilerler (duvar/çit/su içinden geçmez).
   * Yol hazır değilse bekler. Dönüş: 1 vardı, 0 yolda, -1 ulaşılamaz.
   */
  function farStep(game, e, x, y, speed, dt) {
    tick(game);
    const st = navState(e);
    timers(st, dt);
    if (Math.hypot(x - e.x, y - e.y) <= 10) { e.vx = 0; e.vy = 0; return 1; }
    if (!st.pts || Math.abs(x - st.gx) > 40 || Math.abs(y - st.gy) > 40) { st.repT = 0; want(game, e, st, x, y); }
    take(st);
    if (!st.pts) return st.failT > 0 ? -1 : 0;
    let left = speed * dt;
    const p = st.pts, n = p.length / 2;
    // yolun ilk noktası NPC'nin karosu: oraya düz git (aynı karo, güvenli); sonra parça parça
    const lastOk = walkPx(x, y);                              // hedef katıysa son ara nokta (komşu karo) varış sayılır
    while (left > 0 && st.i < n) {
      const fin = st.i === n - 1 && lastOk;
      const wx = fin ? x : p[st.i * 2], wy = fin ? y : p[st.i * 2 + 1];
      const dx = wx - e.x, dy = wy - e.y, d = Math.hypot(dx, dy);
      if (d <= left) {
        e.x = wx; e.y = wy; left -= d; st.i++;
      } else { e.x += dx / d * left; e.y += dy / d * left; e.angle = Math.atan2(dy, dx); left = 0; }
    }
    e.vx = 0; e.vy = 0;
    if (st.i >= n) { st.pts = null; return 1; }
    return 0;
  }
  /** Uzak mı? (kamera + kenar payı dışında ve oyuncudan uzak) */
  function isFar(game, e, dist) {
    const c = game.camera, m = 220, p = game.player, b = p ? (p.mount || p) : null;
    if (c && e.x > c.x - m && e.x < c.x + c.w + m && e.y > c.y - m && e.y < c.y + c.h + m) return false;
    return !b || U.dist2(e.x, e.y, b.x, b.y) > (dist || 1100) * (dist || 1100);
  }
  function reset(e) { if (e && e._nav) { if (e._nav.t) cancel(e._nav.t); e._nav = null; } }

  LV.Nav = {
    request, cancel, retarget, pump, tick, navTo, farStep, isFar, reset,
    /** Pikselin bağlı bölge etiketi (yürünmezse −1); iki nokta aynı bölgedeyse birbirine yürünebilir. */
    regionOf: (x, y) => { ensure(G || LV.game); const tx = Math.floor(x / TS), ty = Math.floor(y / TS); return ok(tx, ty) ? comp[ty * W + tx] : -1; },
    queueIndex: (t) => queue.indexOf(t),
    clearLine: (x0, y0, x1, y1, r) => { ensure(G || LV.game); return clearLine(x0, y0, x1, y1, r || 0); },
    walkable: (x, y) => { ensure(G || LV.game); return walkPx(x, y); },
    init(game) { G = null; walk = null; queue.length = 0; cur = null; cache.clear(); build(game); },
    stats: () => ({ queue: queue.length + (cur ? 1 : 0), cache: cache.size, ...S }),
    MIN_COST, NODE_BUDGET, TIME_BUDGET,
  };
})();

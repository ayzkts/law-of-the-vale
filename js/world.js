/* Vadi'nin Yasası — Dünya (LV.World)
   Deterministik harita üretimi, karo sorguları, parça (chunk) önbellekli zemin çizimi,
   dinamik süsler (meşale/kamp ateşi/su/ateş böceği) ve üst katman (çatılar, ağaç tepeleri). */
(function () {
  'use strict';
  const U = LV.U, CFG = LV.CFG;
  const TAU = Math.PI * 2;
  const TS = CFG.TILE, CH = CFG.CHUNK, CPX = CH * TS;
  const MAX_CHUNKS = 40;

  /* ---------------- Karo türleri ---------------- */
  const T = Object.freeze({
    GRASS: 0, DRYGRASS: 1, DIRT: 2, ROAD: 3, COBBLE: 4, WATER: 5, BRIDGE: 6, FLOOR: 7, WALL: 8, ASH: 9,
    SAND: 10, RUINFLOOR: 11, FENCE: 12, TREE: 13, WOODWALL: 14, RUINWALL: 15, TENT: 16, PROP: 17, FIELD: 18,
  });
  const NT = 19;
  const SOLID = new Uint8Array(NT), BLOCK = new Uint8Array(NT), FLAM = new Uint8Array(NT);
  [T.WATER, T.WALL, T.TREE, T.FENCE, T.WOODWALL, T.RUINWALL, T.TENT, T.PROP].forEach((t) => { SOLID[t] = 1; });
  [T.WALL, T.TREE, T.WOODWALL, T.RUINWALL, T.TENT].forEach((t) => { BLOCK[t] = 1; });
  [T.DRYGRASS, T.FIELD, T.TENT].forEach((t) => { FLAM[t] = 1; });

  const MINI = [
    '#4b7a36', '#b89b48', '#7a5f43', '#937756', '#8c877f', '#2f638f', '#8a6238', '#6e5236', '#57524b', '#3a3633',
    '#cfbb8c', '#918d82', '#6b4a2b', '#284a22', '#5a3d24', '#6f6b62', '#8a7356', '#6a5038', '#a88f3e',
  ];
  // Geçiş önceliği: yüksek olan komşusunun üstüne "saçak" bırakır
  const RANK = new Int8Array(NT).fill(-1);
  RANK[T.WATER] = 0; RANK[T.SAND] = 1; RANK[T.ROAD] = 2; RANK[T.DIRT] = 2; RANK[T.COBBLE] = 2;
  RANK[T.RUINFLOOR] = 3; RANK[T.FIELD] = 3; RANK[T.GRASS] = 5; RANK[T.DRYGRASS] = 6; RANK[T.ASH] = 7;

  const FLOWERS = ['#f4f0e6', '#f2d24b', '#b884e0', '#e25b5b', '#8fb8f0', '#f59ac0'];
  const COBS = ['#8b867d', '#7a756d', '#968f85', '#6f6a63', '#837d73'];
  const PLANKS = ['#7a5636', '#6f4d30', '#83603d', '#6a4a2e'];

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

  function trng(w, tx, ty, k) {
    return U.rng(((tx * 73856093) ^ (ty * 19349663) ^ (k * 83492791) ^ w.seed) >>> 0);
  }

  /* ================================================================
     ÜRETİM
     ================================================================ */
  function generate(w) {
    const W = w.w, H = w.h, tiles = w.tiles, under = w.under, seed = w.seed;
    const rnd = U.rng((seed ^ 0x5bd1e995) >>> 0);
    const inMap = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const get = (x, y) => (inMap(x, y) ? tiles[y * W + x] : T.TREE);
    const set = (x, y, t) => { if (inMap(x, y)) tiles[y * W + x] = t; };
    const disc = (cx, cy, r, fn) => {
      const x0 = Math.floor(cx - r), x1 = Math.ceil(cx + r), y0 = Math.floor(cy - r), y1 = Math.ceil(cy + r);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (!inMap(x, y)) continue;
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d2 = dx * dx + dy * dy;
        if (d2 <= r * r) fn(x, y, Math.sqrt(d2));
      }
    };
    const polyline = (pts, r, fn, wob) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.ceil(len / 0.35));
        for (let s = 0; s <= n; s++) {
          const t = s / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
          const rr = r + (wob ? (U.noise2(x * 0.35, y * 0.35, seed + 41) - 0.5) * wob : 0);
          disc(x, y, rr, fn);
        }
      }
    };
    const rect = (x0, y0, x1, y1, t) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, t); };

    /* 1) Taban: çimen, ağaç kümeleri, kuru otluk */
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const edge = Math.min(x, W - 1 - x, y, H - 1 - y);
      const f = U.fbm(x * 0.05, y * 0.05, seed + 29, 4);
      const h = U.hash2(x, y, seed + 5);
      let tc = 0.012;
      if (edge < 2) tc = 1; else if (edge < 5) tc = 0.75 - (edge - 2) * 0.14;
      if (f > 0.6) tc = Math.max(tc, 0.82); else if (f > 0.555) tc = Math.max(tc, 0.3);
      let t = T.GRASS;
      if (h < tc) t = T.TREE;
      else if (y < 95) {
        const d = U.fbm(x * 0.07 + 50, y * 0.07, seed + 71, 3);
        if (d > 0.565) t = T.DRYGRASS;
      }
      tiles[y * W + x] = t;
    }

    /* 2) Gümüşsu Nehri */
    const yc = w.riverYc, hw = w.riverHw;
    for (let x = 0; x < W; x++) {
      yc[x] = 101 + 3.2 * Math.sin((x + 0.5) * 0.055 + 0.4) + 1.6 * Math.sin((x + 0.5) * 0.13 + 1.7);
      hw[x] = 2.6 + 0.5 * Math.sin((x + 0.5) * 0.09 + 0.3);
    }
    for (let x = 0; x < W; x++) {
      for (let y = Math.floor(yc[x] - hw[x] - 5); y <= Math.ceil(yc[x] + hw[x] + 5); y++) {
        if (!inMap(x, y)) continue;
        const d = Math.abs(y + 0.5 - yc[x]);
        const sandW = 1.4 + U.noise2(x * 0.3, y * 0.3, seed + 3) * 0.9;
        if (d < hw[x]) set(x, y, T.WATER);
        else if (d < hw[x] + sandW) set(x, y, T.SAND);
        else if (d < hw[x] + 4) { const t = get(x, y); if (t === T.TREE && U.hash2(x, y, seed + 8) > 0.15) set(x, y, T.GRASS); else if (t === T.DRYGRASS) set(x, y, T.GRASS); }
      }
    }

    /* 3) Nehir ile kasaba arası çayır: seyrek ağaç + tarlalar */
    for (let y = 108; y <= 119; y++) for (let x = 20; x <= 140; x++) {
      if (get(x, y) === T.TREE && U.hash2(x, y, seed + 19) > 0.22) set(x, y, T.GRASS);
    }
    const plots = [[30, 110, 10, 5], [42, 109, 9, 6], [56, 111, 8, 4], [93, 111, 9, 4], [104, 110, 10, 5], [117, 111, 9, 5]];
    for (const p of plots) for (let y = p[1]; y < p[1] + p[3]; y++) for (let x = p[0]; x < p[0] + p[2]; x++) {
      const t = get(x, y); if (t === T.GRASS || t === T.TREE) set(x, y, T.FIELD);
    }

    /* 4) Yollar */
    const road = (x, y) => { const t = get(x, y); if (t === T.WATER || t === T.BRIDGE) return; set(x, y, T.ROAD); };
    const clearTree = (x, y) => { if (get(x, y) === T.TREE) set(x, y, T.GRASS); };
    const dryBand = (x, y, d) => {
      const t = get(x, y);
      if ((t === T.GRASS || t === T.TREE) && U.fbm(x * 0.22, y * 0.22, seed + 61, 2) > 0.36) set(x, y, T.DRYGRASS);
    };
    const R_N = [[80, 121], [80, 114], [76, 111.5]];
    const R_W = [[76, 111.5], [66, 110], [57.5, 108.6], [54, 106], [54, 96]];
    const R_WN = [[54, 96], [52.5, 88], [48.5, 76], [45, 64], [41.5, 52], [38.5, 42]];
    const R_E = [[80, 114], [85, 111.5], [96, 110.6], [107, 109.2], [114, 106], [114, 96]];
    const R_EN = [[114, 96], [116.5, 86], [120.5, 74], [125, 62], [124, 51], [122.5, 41]];
    const R_TR = [[45, 64], [58, 60.5], [74, 58], [92, 61], [107, 67], [120.5, 74]];
    const R_WG = [[25, 158], [12, 158.5], [0, 159.5]];
    const R_EG = [[135, 158], [148, 157.5], [160, 156.5]];
    polyline(R_EN, 4.8, dryBand, 1.2);
    polyline(R_E.slice(3), 3.5, (x, y) => { if (y < 95) dryBand(x, y); });
    for (const R of [R_N, R_W, R_WN, R_E, R_EN, R_WG, R_EG]) { polyline(R, 2.9, clearTree, 0.8); polyline(R, 1.55, road, 0.6); }
    polyline(R_TR, 1.9, clearTree, 0.5); polyline(R_TR, 1.0, road, 0.5);

    /* 5) Köprüler (x≈52 ve x≈112, 4 karo) */
    w.bridges = [];
    for (const bx0 of [52, 112]) {
      let by0 = 1e9, by1 = -1e9;
      for (let x = bx0; x < bx0 + 4; x++) {
        for (let y = Math.floor(yc[x] - hw[x] - 3); y <= Math.ceil(yc[x] + hw[x] + 3); y++) {
          if (Math.abs(y + 0.5 - yc[x]) < hw[x] + 1.25) { set(x, y, T.BRIDGE); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
        }
      }
      // köprü uçlarından yola bağla
      for (let x = bx0; x < bx0 + 4; x++) {
        for (let y = by0 - 2; y < by0; y++) if (get(x, y) !== T.BRIDGE) set(x, y, T.ROAD);
        for (let y = by1 + 1; y <= by1 + 2; y++) if (get(x, y) !== T.BRIDGE) set(x, y, T.ROAD);
      }
      w.bridges.push({ x0: bx0, x1: bx0 + 3, y0: by0, y1: by1 });
    }

    /* 6) Kadim Harabeler (merkez karo 36,32) */
    const RX = 36.5, RY = 32.5;
    disc(RX, RY, 13.5, (x, y, d) => { clearTree(x, y); if (d < 11.5 && get(x, y) === T.DRYGRASS) set(x, y, T.GRASS); });
    disc(RX, RY, 9.6, (x, y, d) => {
      const n = U.fbm(x * 0.3, y * 0.3, seed + 91, 2);
      if (d < 5.9 || n > 0.36 + (d - 5.9) * 0.06) set(x, y, T.RUINFLOOR);
    });
    const ENTR = Math.atan2(42 - RY, 38.5 - RX); // yolun geldiği yön
    for (let k = 0; k < 14; k++) {
      if (k % 5 === 3) continue;
      const a = (k / 14) * TAU + 0.11;
      if (Math.abs(U.angleDiff(a, ENTR)) < 0.38) continue;
      set(Math.floor(RX + Math.cos(a) * 7.7), Math.floor(RY + Math.sin(a) * 7.7), T.RUINWALL);
    }
    const arcs = [[-0.45, 0.55], [1.95, 2.85], [3.35, 4.35], [4.85, 5.5]];
    for (const [a0, a1] of arcs) for (let a = a0; a <= a1; a += 0.07) {
      const x = Math.floor(RX + Math.cos(a) * 10.3), y = Math.floor(RY + Math.sin(a) * 10.3);
      if (U.hash2(x, y, seed + 33) > 0.22) set(x, y, T.RUINWALL);
    }
    disc(RX, RY, 6.6, (x, y) => { if (get(x, y) === T.RUINWALL) set(x, y, T.RUINFLOOR); });

    /* 7) Haydut Kampı (merkez karo 122,30) */
    const CX = 122.5, CY = 30.5;
    disc(CX, CY, 21.5, (x, y, d) => {
      if (d < 17) clearTree(x, y);
      if (d > 9.5 && d < 20.5 && get(x, y) !== T.ROAD && get(x, y) !== T.TREE) {
        if (U.fbm(x * 0.2, y * 0.2, seed + 13, 2) > 0.3) set(x, y, T.DRYGRASS);
      }
    });
    disc(CX, CY, 11.5, (x, y, d) => {
      const n = U.noise2(x * 0.4, y * 0.4, seed + 17);
      if (d < 9.3 + (n - 0.5) * 2.6) set(x, y, T.DIRT);
    });

    /* 8) Oakhaven Kasabası */
    for (let y = 117; y < H; y++) for (let x = 22; x <= 138; x++) {
      const inside = x > 26 && x < 134 && y > 120 && y < 196;
      const t = get(x, y);
      if (inside) { if (t !== T.ROAD) set(x, y, T.GRASS); }
      else if ((x <= 26 && x >= 23) || (x >= 134 && x <= 137) || (y <= 120 && y >= 117) || (y >= 196 && y <= 197)) {
        if (t === T.TREE || t === T.FIELD) set(x, y, T.GRASS);
      }
    }
    for (let x = 26; x <= 134; x++) { set(x, 120, T.FENCE); set(x, 196, T.FENCE); }
    for (let y = 120; y <= 196; y++) { set(26, y, T.FENCE); set(134, y, T.FENCE); }
    for (let y = 120; y <= 196; y++) for (let x = 26; x <= 134; x += 108) under[y * W + x] = 0;
    // kapılar + caddeler + meydan
    rect(78, 113, 81, 192, T.COBBLE);    // K-G ana cadde (kuzey kapısından dışarı biraz taşar)
    rect(22, 156, 138, 159, T.COBBLE);   // D-B ana cadde
    rect(70, 149, 91, 168, T.COBBLE);    // meydan
    for (const [x, y] of [[70, 149], [91, 149], [70, 168], [91, 168]]) set(x, y, T.GRASS); // köşe yuvarlama

    w.buildings = [];
    const decors = w.decors = [];
    const decorAt = w.decorAt;
    const addDecor = (kind, tx, ty, tw, th, o) => {
      o = o || {};
      const d = { kind, tx, ty, tw, th, x: tx * TS, y: ty * TS, w: tw * TS, h: th * TS, o, layer: o.ground ? 0 : 1, id: decors.length };
      decors.push(d);
      for (let y = ty; y < ty + th; y++) for (let x = tx; x < tx + tw; x++) {
        if (!inMap(x, y)) continue;
        const i = y * W + x;
        if (o.solid) { if (tiles[i] !== T.PROP) under[i] = tiles[i]; tiles[i] = T.PROP; decorAt[i] = d.id; }
        else if (o.mark) decorAt[i] = d.id;
      }
      return d;
    };
    w.flames = [];
    w.staticLights = [];

    const addBuilding = (o) => {
      const { tx, ty, tw, th } = o;
      const wallT = o.mat === 'wood' ? T.WOODWALL : T.WALL;
      const floorT = o.floor !== undefined ? o.floor : T.FLOOR;
      for (let y = ty; y < ty + th; y++) for (let x = tx; x < tx + tw; x++) {
        const edge = x === tx || y === ty || x === tx + tw - 1 || y === ty + th - 1;
        set(x, y, edge ? wallT : floorT);
      }
      if (o.open === 'W') for (let y = ty + 1; y < ty + th - 1; y++) set(tx, y, floorT);
      const horizDoor = o.door === 'S' || o.door === 'N';
      const off = o.doorAt !== undefined ? o.doorAt : ((horizDoor ? tw : th) >> 1) - 1;
      let d0x, d0y, ox = 0, oy = 0;
      if (o.door === 'S') { d0x = tx + off; d0y = ty + th - 1; oy = 1; }
      else if (o.door === 'N') { d0x = tx + off; d0y = ty; oy = -1; }
      else if (o.door === 'E') { d0x = tx + tw - 1; d0y = ty + off; ox = 1; }
      else { d0x = tx; d0y = ty + off; ox = -1; }
      const sx = horizDoor ? 1 : 0, sy = horizDoor ? 0 : 1;
      set(d0x, d0y, floorT); set(d0x + sx, d0y + sy, floorT);
      const pathT = o.pathT !== undefined ? o.pathT : T.ROAD, maxLen = o.pathLen !== undefined ? o.pathLen : 3;
      const soft = (t) => t === T.GRASS || t === T.DRYGRASS || t === T.FIELD;
      for (let s = 1; s <= maxLen; s++) {
        const ax = d0x + ox * s, ay = d0y + oy * s;
        if (!soft(get(ax, ay)) && !soft(get(ax + sx, ay + sy))) break;
        if (soft(get(ax, ay))) set(ax, ay, pathT);
        if (soft(get(ax + sx, ay + sy))) set(ax + sx, ay + sy, pathT);
      }
      const door = { x: (d0x + 0.5 + sx * 0.5) * TS, y: (d0y + 0.5 + sy * 0.5) * TS };
      const b = {
        x: tx * TS, y: ty * TS, w: tw * TS, h: th * TS, name: o.name, roof: o.roof, door,
        doorSide: o.door, tx, ty, tw, th, mat: o.mat || 'stone', style: o.style || 'shingle',
        chimney: !!o.chimney, kind: o.kind || 'house', open: o.open || null, windows: [],
        _alpha: 1, sprite: null, phase: rnd(), chimneyPos: null,
      };
      if (o.windows !== false) {
        const n = Math.max(1, Math.floor(tw / 4));
        for (let k = 0; k < n; k++) {
          const wx = b.x + ((k + 0.5) * b.w) / n;
          if (o.door === 'S' && Math.abs(wx - door.x) < 44) continue;
          if (b.open === 'W' && wx < b.x + TS * 2.6) continue;
          b.windows.push({ x: wx, y: b.y + b.h - 8 });
          w.staticLights.push({ x: wx, y: b.y + b.h - 2, radius: 78, color: [255, 186, 105], intensity: 0.55, flicker: 0.12 });
        }
      }
      w.buildings.push(b);
      return b;
    };

    // Kızıl Han
    const inn = addBuilding({ tx: 58, ty: 132, tw: 18, th: 14, name: 'Kızıl Han', roof: '#9b2a22', door: 'S', doorAt: 8, mat: 'stone', kind: 'inn', chimney: true, pathT: T.COBBLE, pathLen: 10 });
    addDecor('rug', 63, 138, 7, 5, { ground: true, color: '#7a2228' });
    addDecor('counter', 60, 135, 6, 1, { solid: true });
    addDecor('shelf', 60, 133, 5, 1, { solid: true });
    addDecor('barrels', 74, 133, 1, 2, { solid: true });
    addDecor('fireplace', 59, 139, 1, 2, { solid: true });
    for (const [x, y] of [[64, 139], [68, 139], [64, 142], [68, 142], [73, 143], [72, 136]]) addDecor('table', x, y, 1, 1, { solid: true });
    w.flames.push({ x: 59 * TS + 18, y: 140 * TS + 4, s: 0.9 });
    w.staticLights.push({ x: 60 * TS + 8, y: 140 * TS, radius: 210, color: [255, 150, 70], intensity: 0.9, flicker: 0.45 });
    w.staticLights.push({ x: 66 * TS, y: 138 * TS, radius: 150, color: [255, 190, 120], intensity: 0.6, flicker: 0.2 });

    // Demirhane (batı tarafı açık)
    addBuilding({ tx: 84, ty: 127, tw: 10, th: 8, name: 'Demirhane', roof: '#4d4843', door: 'W', mat: 'stone', kind: 'smithy', open: 'W', floor: T.COBBLE, style: 'slate', chimney: true, pathT: T.COBBLE, pathLen: 2 });
    rect(82, 127, 83, 134, T.COBBLE);
    addDecor('forge', 91, 128, 2, 2, { solid: true });
    addDecor('anvil', 88, 131, 1, 1, { solid: true });
    addDecor('rack', 92, 132, 1, 2, { solid: true });
    addDecor('quench', 90, 133, 1, 1, { solid: true });
    w.flames.push({ x: 92 * TS, y: 129 * TS + 2, s: 1.0 });
    w.staticLights.push({ x: 92 * TS, y: 129 * TS, radius: 200, color: [255, 120, 50], intensity: 0.95, flicker: 0.5 });

    // Şapel
    addBuilding({ tx: 110, ty: 125, tw: 12, th: 14, name: 'Şapel', roof: '#566070', door: 'S', doorAt: 5, mat: 'stone', kind: 'chapel', floor: T.RUINFLOOR, style: 'slate', pathT: T.COBBLE, pathLen: 17 });
    addDecor('runner', 115, 128, 2, 10, { ground: true, color: '#6e1c22' });
    addDecor('altar', 115, 126, 2, 1, { solid: true });
    for (const [x, y] of [[112, 130], [117, 130], [112, 133], [117, 133]]) addDecor('pew', x, y, 3, 1, { solid: true });
    w.flames.push({ x: 115 * TS + 6, y: 126 * TS + 8, s: 0.28 }, { x: 117 * TS - 6, y: 126 * TS + 8, s: 0.28 });
    w.staticLights.push({ x: 116 * TS, y: 127 * TS, radius: 120, color: [255, 210, 140], intensity: 0.6, flicker: 0.2 });

    // Ahır + padok
    addBuilding({ tx: 34, ty: 163, tw: 13, th: 9, name: 'Ahır', roof: '#8a6a38', door: 'E', doorAt: 3, mat: 'wood', kind: 'stable', style: 'thatch', windows: false, pathLen: 1 });
    addDecor('straw', 35, 164, 11, 7, { ground: true });
    addDecor('trough', 36, 164, 3, 1, { solid: true });
    addDecor('haypile', 43, 169, 2, 2, { solid: true });
    for (let x = 48; x <= 62; x++) { set(x, 162, T.FENCE); set(x, 176, T.FENCE); }
    for (let y = 162; y <= 176; y++) { set(48, y, T.FENCE); set(62, y, T.FENCE); }
    for (let y = 162; y <= 176; y++) for (let x = 48; x <= 62; x++) if (get(x, y) === T.FENCE) under[y * W + x] = 1;
    set(47, 166, T.ROAD); set(47, 167, T.ROAD); set(48, 166, T.ROAD); set(48, 167, T.ROAD);
    rect(54, 160, 56, 162, T.ROAD);
    addDecor('trough', 58, 174, 3, 1, { solid: true });

    // Depo
    addBuilding({ tx: 112, ty: 172, tw: 10, th: 8, name: 'Kasaba Deposu', roof: '#6b4a2e', door: 'N', doorAt: 4, mat: 'wood', kind: 'depot', windows: false, pathLen: 12 });
    for (const [x, y] of [[113, 173], [113, 174], [120, 177], [120, 178], [119, 178]]) addDecor('crate', x, y, 1, 1, { solid: true });

    // Evler
    const HOUSES = [
      [30, 124, 9, 7, 'S', '#7a4a30', 'shingle'], [42, 124, 9, 7, 'S', '#8a6a38', 'thatch'], [30, 140, 9, 7, 'E', '#6e3a2a', 'shingle'],
      [44, 141, 8, 7, 'S', '#8a6a38', 'thatch'], [98, 124, 8, 7, 'S', '#7d3a28', 'shingle'], [96, 138, 9, 7, 'W', '#5e4636', 'shingle'],
      [124, 126, 8, 8, 'S', '#8a6a38', 'thatch'], [124, 141, 8, 7, 'W', '#7a4a30', 'shingle'], [30, 180, 9, 7, 'N', '#6e3a2a', 'shingle'],
      [46, 182, 9, 7, 'N', '#8a6a38', 'thatch'], [62, 178, 9, 7, 'E', '#7d3a28', 'shingle'], [86, 172, 9, 7, 'W', '#5e4636', 'shingle'],
      [96, 184, 9, 7, 'N', '#8a6a38', 'thatch'], [124, 184, 8, 8, 'N', '#7a4a30', 'shingle'], [84, 184, 8, 7, 'N', '#6e3a2a', 'shingle'],
    ];
    const bedColors = ['#7a3a2a', '#3a5a7a', '#5a6a3a', '#6a4a7a'];
    HOUSES.forEach((h, k) => {
      const [tx, ty, tw, th, door, roof, style] = h;
      addBuilding({ tx, ty, tw, th, name: 'Ev', roof, door, mat: 'timber', kind: 'house', style, chimney: k % 3 !== 1, pathLen: door === 'E' || door === 'W' ? 14 : 3 });
      const ix0 = tx + 1, iy0 = ty + 1, ix1 = tx + tw - 2, iy1 = ty + th - 2;
      let bx = ix0, by = iy0;
      if (door === 'N') { bx = ix1; by = iy1 - 1; } else if (door === 'W') { bx = ix1; by = iy0; } else if (door === 'E') { bx = ix0; by = iy1 - 1; }
      addDecor('bed', bx, by, 1, 2, { solid: true, color: bedColors[k % 4] });
      const cx = Math.floor((ix0 + ix1) / 2) + (door === 'E' ? -1 : 1), cy = Math.floor((iy0 + iy1) / 2);
      addDecor('table', cx, cy, 1, 1, { solid: true });
      addDecor('rug', cx - 1, cy - 1, 3, 3, { ground: true, color: k % 2 ? '#5a3a5e' : '#2f4f5e' });
      if (k % 2 === 0) {
        const gy = door === 'N' ? ty + th + 1 : ty - 3;
        if (gy > 121 && gy + 1 < 195) addDecor('garden', tx + 1, gy, 4, 2, { ground: true });
      }
    });

    // Meydan kuyusu + pazar tezgâhları
    addDecor('well', 86, 152, 2, 2, { solid: true });
    const stallCols = [['#9b2a22', '#e8d8b0'], ['#2a5a8a', '#e8d8b0'], ['#3a6a2a', '#e0c870'], ['#7a3a7a', '#e8d8b0'], ['#b06a1a', '#f0e0b8']];
    [[94, 151], [99, 151], [104, 151], [94, 161], [100, 161]].forEach((p, k) => addDecor('stall', p[0], p[1], 3, 2, { solid: true, c1: stallCols[k][0], c2: stallCols[k][1], goods: k }));

    // Kasaba içi süs ağaçları
    for (const [x, y] of [[52, 135], [106, 134], [92, 169], [60, 189], [123, 151], [36, 151], [70, 127], [128, 170]]) if (get(x, y) === T.GRASS) set(x, y, T.TREE);

    // Kamp yapıları
    const tentCols = ['#8b7355', '#6e5a44', '#7d3b2a', '#857560', '#5f5440'];
    [-2.55, -1.6, -0.55, 0.55, 2.6].forEach((a, k) => {
      const tx = Math.round(CX + Math.cos(a) * 6.6 - 1.5), ty = Math.round(CY + Math.sin(a) * 6.6 - 1);
      rect(tx, ty, tx + 2, ty + 1, T.TENT);
      addDecor('tent', tx, ty, 3, 2, { mark: true, color: tentCols[k], flap: Math.cos(a) > 0 ? -1 : 1 });
    });
    addDecor('rack', 125, 24, 1, 1, { solid: true });
    addDecor('crate', 119, 36, 1, 1, { solid: true });
    addDecor('crate', 130, 30, 1, 1, { solid: true });
    const fires = [[122, 30], [118, 29], [126, 31]];
    for (const [x, y] of fires) addDecor('campfire', x, y, 1, 1, { solid: true });

    // Harabe zemin süsü (rün çemberi)
    addDecor('runes', 33, 29, 7, 7, { ground: true });

    // Gölge/derinlik için su kıyı mesafesi
    const shore = w.shore;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (tiles[y * W + x] !== T.WATER) continue;
      let s = 3;
      for (let r = 1; r <= 2 && s === 3; r++) {
        for (let dy = -r; dy <= r && s === 3; dy++) for (let dx = -r; dx <= r; dx++) {
          const t = get(x + dx, y + dy);
          if (t !== T.WATER && t !== T.BRIDGE) { s = r; break; }
        }
      }
      shore[y * W + x] = s;
    }
    // ağaç varyantları
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const h = U.hash2(x, y, seed + 123);
      let v = (h * 4) | 0;
      if ((y < 60 || y > 186) && U.hash2(x, y, seed + 7) < 0.4) v = 4 + (h < 0.5 ? 0 : 1);
      else if (h > 0.94) v = 3;
      else v = (h * 3) | 0;
      w.treeVar[y * W + x] = v;
    }

    /* ---------------- Doğurma noktaları ---------------- */
    const solidT = (x, y) => !inMap(x, y) || SOLID[tiles[y * W + x]] === 1;
    const solidPx = (x, y) => solidT(Math.floor(x / TS), Math.floor(y / TS));
    const freeSq = (tx, ty, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (solidT(tx + dx, ty + dy)) return false; return true; };
    const C = (tx, ty) => ({ x: tx * TS + TS / 2, y: ty * TS + TS / 2 });
    const Pt = (ux, uy) => ({ x: ux * TS, y: uy * TS });
    const fixPt = (p, r) => {
      r = r || 0;
      const tx = Math.floor(p.x / TS), ty = Math.floor(p.y / TS);
      if (freeSq(tx, ty, r)) return { x: p.x, y: p.y };
      for (let rr = 1; rr < 16; rr++) {
        let best = null, bd = 1e9;
        for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rr) continue;
          if (!freeSq(tx + dx, ty + dy, r)) continue;
          const d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = C(tx + dx, ty + dy); }
        }
        if (best) return best;
      }
      return { x: p.x, y: p.y };
    };
    const segOK = (a, b, r) => {
      r = r === undefined ? 10 : r;
      const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(d / 8));
      for (let i = 0; i <= n; i++) {
        const x = a.x + ((b.x - a.x) * i) / n, y = a.y + ((b.y - a.y) * i) / n;
        if (solidPx(x, y) || solidPx(x - r, y) || solidPx(x + r, y) || solidPx(x, y - r) || solidPx(x, y + r)) return false;
      }
      return true;
    };
    const fixRoute = (pts) => {
      const p = pts.map((q) => fixPt(q, 0));
      const out = [p[0]];
      for (let k = 1; k < p.length; k++) if (segOK(out[out.length - 1], p[k])) out.push(p[k]);
      while (out.length > 2 && !segOK(out[out.length - 1], out[0])) out.pop();
      if (out.length < 2) out.push({ x: out[0].x + 1, y: out[0].y });
      return out;
    };
    w._segOK = segOK; // doğrulama/test için
    const occ = [];
    const farFromOcc = (p, d) => { for (let i = 0; i < occ.length; i++) if (U.dist2(occ[i].x, occ[i].y, p.x, p.y) < d * d) return false; return true; };
    const place = (list, p, rad, extra) => { const q = fixPt(p, rad || 0); if (extra) Object.assign(q, extra); list.push(q); occ.push(q); return q; };
    const nearRoad = (tx, ty, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const t = get(tx + dx, ty + dy); if (t === T.ROAD || t === T.COBBLE || t === T.BRIDGE) return true; } return false; };
    const scatter = (list, n, gen, test, rad, minD, extra) => {
      for (let k = 0; k < n * 60 && list.length < n; k++) {
        const p = gen();
        const tx = Math.floor(p.x / TS), ty = Math.floor(p.y / TS);
        if (!freeSq(tx, ty, rad)) continue;
        if (test && !test(tx, ty)) continue;
        const q = C(tx, ty);
        if (!farFromOcc(q, minD)) continue;
        if (extra) Object.assign(q, typeof extra === 'function' ? extra() : extra);
        list.push(q); occ.push(q);
      }
    };
    const dCamp = (tx, ty) => Math.hypot(tx + 0.5 - CX, ty + 0.5 - CY);
    const dRuin = (tx, ty) => Math.hypot(tx + 0.5 - RX, ty + 0.5 - RY);

    const sp = {
      player: fixPt(Pt(80.5, 162.5), 1),
      blacksmith: fixPt(C(86, 130), 0),
      traveler: fixPt(C(72, 143), 0),
      guards: [], villagers: [], horses: [], carts: [], bandits: [], banditLeader: null,
      rocks: [], barrels: [], barricades: [], bushes: [], hay: [], torches: [], campfires: [], obelisks: [], starStone: null,
    };
    occ.push(sp.player, sp.blacksmith, sp.traveler);

    // Muhafızlar
    const guardRoutes = [
      [Pt(78.7, 122.6), Pt(78.7, 126)],
      [Pt(81.3, 122.6), Pt(81.3, 126)],
      [Pt(28.6, 157), Pt(31, 157), Pt(31, 159), Pt(28.6, 159)],
      [Pt(132.4, 157), Pt(130, 157), Pt(130, 159), Pt(132.4, 159)],
      [Pt(80, 124), Pt(80, 138), Pt(80, 150.5), Pt(80, 166.5), Pt(80, 189), Pt(80, 166.5), Pt(80, 150.5), Pt(80, 138)],
      [Pt(30, 158), Pt(50, 158), Pt(71, 158), Pt(90, 158), Pt(110, 158), Pt(130, 158), Pt(110, 158), Pt(90, 158), Pt(71, 158), Pt(50, 158)],
      [Pt(72.5, 150.5), Pt(89.5, 150.5), Pt(89.5, 166.5), Pt(72.5, 166.5)],
      [Pt(93, 157), Pt(121, 157), Pt(121, 166), Pt(93, 166)],
    ];
    for (const r of guardRoutes) { const patrol = fixRoute(r); sp.guards.push({ x: patrol[0].x, y: patrol[0].y, patrol }); occ.push(patrol[0]); }

    // Köylüler: cadde düğüm grafiğinde rastgele yürüyüş (gidiş + dönüş)
    const NODES = {
      A: Pt(80, 123.5), B: Pt(80, 138), C: Pt(80, 150.5), D: Pt(80, 158), E: Pt(80, 166.5), F: Pt(80, 190),
      G: Pt(29, 158), H: Pt(50, 158), X: Pt(67, 158), I: Pt(71, 158), J: Pt(90, 158), K: Pt(105, 158),
      R: Pt(116.5, 158), L: Pt(131, 158), M: Pt(67, 150), Q: Pt(116, 147), S: Pt(117, 169),
      P1: Pt(55.5, 158), P2: Pt(55.5, 161),
    };
    const EDGES = [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'E'], ['E', 'F'], ['G', 'H'], ['H', 'P1'], ['P1', 'X'], ['X', 'I'], ['I', 'D'],
      ['D', 'J'], ['J', 'K'], ['K', 'R'], ['R', 'L'], ['X', 'M'], ['R', 'Q'], ['R', 'S'], ['C', 'I'], ['I', 'E'], ['C', 'J'], ['J', 'E'], ['P1', 'P2']];
    const adj = {};
    for (const k in NODES) adj[k] = [];
    for (const [a, b] of EDGES) if (segOK(NODES[a], NODES[b])) { adj[a].push(b); adj[b].push(a); }
    const nodeKeys = Object.keys(NODES).filter((k) => adj[k].length > 0);
    for (let v = 0; v < 12; v++) {
      let cur = nodeKeys[(rnd() * nodeKeys.length) | 0], prev = null;
      const walk = [cur];
      const len = 4 + ((rnd() * 3) | 0);
      for (let s = 0; s < len; s++) {
        let opts = adj[cur].filter((n) => n !== prev);
        if (!opts.length) opts = adj[cur];
        if (!opts.length) break;
        prev = cur; cur = opts[(rnd() * opts.length) | 0]; walk.push(cur);
      }
      const keys = walk.concat(walk.slice(1, -1).reverse());
      const pts = keys.map((k) => {
        const p = NODES[k], j = { x: p.x + (rnd() - 0.5) * 22, y: p.y + (rnd() - 0.5) * 22 };
        return j;
      });
      // titreşimli nokta geçersiz kalırsa düğümün kendisini kullan
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
        if (!segOK(a, pts[i]) || !segOK(pts[i], b)) pts[i] = { x: NODES[keys[i]].x, y: NODES[keys[i]].y };
      }
      const path = fixRoute(pts);
      sp.villagers.push({ x: path[0].x, y: path[0].y, path });
    }

    // Atlar: padok (sahipli), han önü (sahipli), kuzey kapısı dışı + vadi (sahipsiz)
    for (const [x, y] of [[51, 166], [55, 170], [59, 165], [52, 173]]) place(sp.horses, C(x, y), 1, { angle: 0, owned: true });
    place(sp.horses, C(63, 151), 1, { angle: Math.PI / 2, owned: true });
    place(sp.horses, C(73, 116), 1, { angle: -Math.PI / 2, owned: false });
    place(sp.horses, C(70, 66), 1, { angle: 0.4, owned: false });
    // Yük arabaları
    place(sp.carts, C(98, 165), 1, { angle: 0, owned: true });
    place(sp.carts, C(105, 165), 1, { angle: 0, owned: true });

    // Kamp ateşleri, haydutlar, lider
    for (const [x, y] of fires) { const p = C(x, y); sp.campfires.push(p); occ.push(p); }
    sp.banditLeader = place([], C(122, 26), 0);
    scatter(sp.bandits, 7, () => { const a = rnd() * TAU, r = 2.6 + rnd() * 3.4; return Pt(CX + Math.cos(a) * r, CY + Math.sin(a) * r); },
      (tx, ty) => get(tx, ty) === T.DIRT, 0, 44);
    // Fıçılar: önce kamp (açık alan), sonra kasaba deposu
    scatter(sp.barrels, 6, () => { const a = rnd() * TAU, r = 3 + rnd() * 5.5; return Pt(CX + Math.cos(a) * r, CY + Math.sin(a) * r); },
      (tx, ty) => get(tx, ty) === T.DIRT && freeSq(tx, ty, 1), 0, 46);
    for (const [x, y] of [[115, 176], [118, 175], [114, 177], [119, 174], [116, 178], [111, 170]]) place(sp.barrels, C(x, y), 0);
    // Barikatlar: kamp çevresi (giriş iki yanı dahil)
    for (const a of [1.12, 2.02, 0.25, -0.75, -1.9, -2.75, 2.85, 1.57 + 0.95]) {
      const p = Pt(CX + Math.cos(a) * 11.2, CY + Math.sin(a) * 11.2);
      const q = fixPt(p, 0);
      if (!farFromOcc(q, 40)) continue;
      q.angle = a + Math.PI / 2; sp.barricades.push(q); occ.push(q);
    }

    // Kayalar: ilki açık çayırda (TK testi için), sonra nehir kıyısı, vadi, harabeler
    place(sp.rocks, C(89, 116), 2, { r: 16 });
    for (const x of [38, 68, 95, 132, 20]) {
      let best = null;
      for (let y = Math.floor(yc[x] + hw[x]); y < Math.floor(yc[x] + hw[x] + 4); y++) if (get(x, y) === T.SAND && freeSq(x, y, 1)) { best = C(x, y); break; }
      if (!best) for (let y = Math.ceil(yc[x] - hw[x]) - 1; y > yc[x] - hw[x] - 4; y--) if (get(x, y) === T.SAND && freeSq(x, y, 1)) { best = C(x, y); break; }
      if (best && farFromOcc(best, 40)) { best.r = 13 + ((rnd() * 7) | 0); sp.rocks.push(best); occ.push(best); }
    }
    scatter(sp.rocks, sp.rocks.length + 6, () => C(8 + ((rnd() * 144) | 0), 8 + ((rnd() * 82) | 0)),
      (tx, ty) => { const t = get(tx, ty); return (t === T.GRASS || t === T.DRYGRASS) && dCamp(tx, ty) > 15 && dRuin(tx, ty) > 13 && !nearRoad(tx, ty, 1); },
      1, 120, () => ({ r: 13 + ((rnd() * 8) | 0) }));
    const nR = sp.rocks.length;
    scatter(sp.rocks, nR + 3, () => { const a = rnd() * TAU, r = 8.4 + rnd() * 1.4; return Pt(RX + Math.cos(a) * r, RY + Math.sin(a) * r); },
      null, 0, 60, () => ({ r: 13 + ((rnd() * 6) | 0) }));
    for (let g = 0; g < 30 && sp.rocks.length < 12; g++) scatter(sp.rocks, sp.rocks.length + 1, () => C(8 + ((rnd() * 144) | 0), 8 + ((rnd() * 84) | 0)), null, 1, 60, () => ({ r: 15 }));

    // Çalılar: kamp çevresi kuru otluk, doğu yolu kenarı, vadi, kasaba dışı
    scatter(sp.bushes, 11, () => { const a = rnd() * TAU, r = 11.5 + rnd() * 8; return Pt(CX + Math.cos(a) * r, CY + Math.sin(a) * r); },
      (tx, ty) => get(tx, ty) === T.DRYGRASS || get(tx, ty) === T.GRASS, 0, 52);
    for (let k = 0; k < R_EN.length - 1; k++) {
      const a = R_EN[k], b = R_EN[k + 1];
      const nx = -(b[1] - a[1]), ny = b[0] - a[0], nl = Math.hypot(nx, ny) || 1;
      for (const side of [-1, 1]) {
        const p = Pt(a[0] + (b[0] - a[0]) * 0.5 + (nx / nl) * 3.3 * side, a[1] + (b[1] - a[1]) * 0.5 + (ny / nl) * 3.3 * side);
        const q = fixPt(p, 0);
        if (farFromOcc(q, 44) && !nearRoad(Math.floor(q.x / TS), Math.floor(q.y / TS), 0)) { sp.bushes.push(q); occ.push(q); }
      }
    }
    const nb = sp.bushes.length;
    scatter(sp.bushes, nb + 10, () => C(6 + ((rnd() * 148) | 0), 6 + ((rnd() * 86) | 0)),
      (tx, ty) => { const t = get(tx, ty); return (t === T.GRASS || t === T.DRYGRASS) && dRuin(tx, ty) > 10 && !nearRoad(tx, ty, 0); }, 0, 90);
    const nb2 = sp.bushes.length;
    scatter(sp.bushes, nb2 + 5, () => C(6 + ((rnd() * 148) | 0), 108 + ((rnd() * 90) | 0)),
      (tx, ty) => get(tx, ty) === T.GRASS && !(tx >= 25 && tx <= 135 && ty >= 119 && ty <= 197), 0, 90);
    for (let g = 0; g < 30 && sp.bushes.length < 26; g++) scatter(sp.bushes, sp.bushes.length + 1, () => C(6 + ((rnd() * 148) | 0), 6 + ((rnd() * 86) | 0)), null, 0, 40);

    // Saman balyaları (ahır yanında)
    for (const [x, y] of [[36, 173], [38, 173], [40, 173], [37, 175], [39, 175], [42, 174], [44, 173]]) place(sp.hay, C(x, y), 0);

    // Meşaleler
    const torchT = [
      [77, 118], [82, 118], [77, 122], [82, 122],
      [77, 128], [82, 128], [77, 136], [82, 136], [77, 145], [82, 145],
      [69, 148], [92, 148], [69, 169], [92, 169],
      [34, 155], [46, 155], [58, 155], [100, 155], [110, 155], [122, 155],
      [34, 160], [46, 160], [62, 160], [100, 160], [110, 160], [122, 160],
      [25, 155], [25, 160], [135, 155], [135, 160],
      [65, 146], [68, 146], [77, 176], [82, 176], [77, 186], [82, 186],
      [114, 139], [117, 139], [83, 128],
    ];
    for (const b of w.bridges) torchT.push([b.x0 - 1, b.y0], [b.x1 + 1, b.y0], [b.x0 - 1, b.y1], [b.x1 + 1, b.y1]);
    for (const [x, y] of torchT) {
      const q = fixPt(C(x, y), 0);
      if (sp.torches.some((t) => U.dist2(t.x, t.y, q.x, q.y) < 20 * 20)) continue;
      sp.torches.push(q);
      addDecor('torch', Math.floor(q.x / TS), Math.floor(q.y / TS), 1, 1, { px: q.x, py: q.y });
    }

    // Kadim taş: merkez + 5 dikilitaş halkası (150 px)
    const sc = { x: RX * TS, y: RY * TS };
    sp.starStone = { x: sc.x, y: sc.y };
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * TAU) / 5;
      const p = { x: sc.x + Math.cos(a) * 150, y: sc.y + Math.sin(a) * 150 };
      const tx = Math.floor(p.x / TS), ty = Math.floor(p.y / TS);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solidT(tx + dx, ty + dy)) set(tx + dx, ty + dy, T.RUINFLOOR);
      sp.obelisks.push(p);
    }
    { const tx = Math.floor(sc.x / TS), ty = Math.floor(sc.y / TS); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solidT(tx + dx, ty + dy)) set(tx + dx, ty + dy, T.RUINFLOOR); }

    /* 6b) Harabe bulmaca odaları (P2.4): harabe diskinin dışında; puzzleMask eski kayıt karo farklarından korunur */
    const mask = new Uint8Array(W * H);
    const P2 = (tx, ty) => ({ x: tx * TS, y: ty * TS });
    const area = (x0, y0, x1, y1) => {           // ağaç/su/çit temizle, kuru otu söndür, maskele
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (!inMap(x, y)) continue;
        const t = get(x, y);
        if (t !== T.RUINWALL && t !== T.RUINFLOOR && (solidT(x, y) || t === T.DRYGRASS)) set(x, y, T.GRASS);
        mask[y * W + x] = 1;
      }
    };
    const room = (x0, y0, x1, y1) => {
      area(x0 - 2, y0 - 2, x1 + 2, y1 + 2);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, (x === x0 || x === x1 || y === y0 || y === y1) ? T.RUINWALL : T.RUINFLOOR);
    };
    const path = (x0, y0, x1, y1) => {           // kapıdan harabeye 3 karo geniş açıklık
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
      for (let i = 0; i <= n; i++) { const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n); area(x - 1, y - 1, x + 1, y + 1); }
    };
    // Kor Kapısı (batı): kök perdeli doğu kapısı → iki mangal → iç taş kapı → hazine nişi
    room(13, 28, 22, 36);
    for (let y = 29; y <= 35; y++) set(17, y, T.RUINWALL);
    set(22, 32, T.RUINFLOOR); set(22, 33, T.RUINFLOOR);
    set(19, 30, T.ASH); set(19, 34, T.ASH); set(20, 30, T.ASH); set(20, 34, T.ASH);   // eski ocak külü
    path(24, 33, 27, 33);
    // Batık Kapı (kuzey): güney duvarında kapalı kapı, önünde iki plaka, yanlarda iki oyma blok
    room(32, 9, 41, 16);
    area(29, 17, 45, 21);
    // Yıldız Mahzeni (doğu): sarmaşıklı batı kapısı → plaka → parmaklık → üç mangal → çatlak duvar → hazine
    room(51, 26, 63, 37);
    set(51, 31, T.RUINFLOOR); set(51, 32, T.RUINFLOOR);
    for (let y = 27; y <= 36; y++) { set(55, y, T.FENCE); set(59, y, T.RUINWALL); }
    path(48, 32, 49, 34); area(47, 33, 50, 37);
    sp.puzzles = {
      kor: { curtain: P2(22.5, 33), braziers: [P2(19.6, 30.4), P2(19.6, 34.6)], gate: [[17, 32], [17, 33]], glyph: P2(17.5, 34.05), chest: P2(15.5, 32.5) },
      batik: { plates: [P2(34.5, 19.5), P2(39.5, 19.5)], blocks: [P2(30.5, 20), P2(43.5, 20)], gate: [[36, 16], [37, 16]], glyph: P2(37, 17.02), chest: P2(36.5, 12.5) },
      mahzen: { vines: P2(51.5, 32), plate: P2(53.5, 28.6), block: P2(48.5, 35.5),
        grate: [27, 28, 29, 30, 31, 32, 33, 34, 35, 36].map((y) => [55, y]),
        braziers: [{ ...P2(57.5, 28.6), n: 2 }, { ...P2(57.5, 32), n: 3 }, { ...P2(57.5, 35.4), n: 1 }],
        crack: [[59, 31], [59, 32]], crackPx: P2(59.5, 33.02), chest: P2(61.5, 32) },
    };
    // odalara düşen nesne noktalarını dışarı taşı (silmek kayıt anahtarlarını kaydırır: eski kayıtlar bozulur)
    const inMask = (tx, ty) => inMap(tx, ty) && mask[ty * W + tx] === 1;
    for (const k of ['rocks', 'barrels', 'barricades', 'bushes', 'hay']) for (const p of sp[k]) {
      const tx = Math.floor(p.x / TS), ty = Math.floor(p.y / TS);
      if (!inMask(tx, ty)) continue;
      let done = false;
      for (let r = 1; r < 14 && !done; r++) for (let dy = -r; dy <= r && !done; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = tx + dx, y = ty + dy;
        if (inMask(x, y) || solidT(x, y) || solidT(x + 1, y) || solidT(x - 1, y) || solidT(x, y + 1) || solidT(x, y - 1)) continue;
        p.x = x * TS + TS / 2; p.y = y * TS + TS / 2; done = true; break;
      }
    }
    w.puzzleMask = mask;

    w.spawns = sp;
    // sık orman içi ağaçlar (8 komşusu da ağaç)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (tiles[y * W + x] !== T.TREE) continue;
      let inner = 1;
      for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1; dx++) if (get(x + dx, y + dy) !== T.TREE) { inner = 0; break; }
      w.treeInner[y * W + x] = inner;
    }
    w.decors.sort((a, b) => (a.y + a.h) - (b.y + b.h));
    // sıralama id'leri bozdu: decorAt'ı yeniden kur
    decorAt.fill(-1);
    w.decors.forEach((d, k) => {
      d.id = k;
      if (!d.o.solid && !d.o.mark) return;
      for (let y = d.ty; y < d.ty + d.th; y++) for (let x = d.tx; x < d.tx + d.tw; x++) if (inMap(x, y)) decorAt[y * W + x] = k;
    });

    // Bölgeler (piksel)
    w.zones = {
      town: { x: 26 * TS, y: 120 * TS, w: 109 * TS, h: 77 * TS },
      camp: { x: (CX - 16) * TS, y: (CY - 16) * TS, w: 32 * TS, h: 32 * TS },
      ruins: { x: (RX - 12) * TS, y: (RY - 12) * TS, w: 24 * TS, h: 24 * TS },
      valley: { x: 0, y: 0, w: W * TS, h: 95 * TS },
      inn: { x: inn.x, y: inn.y, w: inn.w, h: inn.h },
      river: { x: 0, y: 93 * TS, w: W * TS, h: 16 * TS },
    };
    w._campC = { x: CX * TS, y: CY * TS };
    w._ruinC = { x: RX * TS, y: RY * TS };
  }

  /* ================================================================
     ZEMİN ÇİZİMİ (parça önbelleği)
     ================================================================ */
  function baseOf(w, t, i) {
    switch (t) {
      case T.FENCE: case T.TREE: return T.GRASS;
      case T.TENT: return T.DIRT;
      case T.WALL: case T.WOODWALL: return T.FLOOR;
      case T.RUINWALL: return T.RUINFLOOR;
      case T.PROP: { const u = w.under[i]; return (u === T.PROP || SOLID[u]) ? T.FLOOR : u; }
      default: return t;
    }
  }

  function baseColor(w, tx, ty, b, i) {
    const n = U.fbm(tx * 0.11, ty * 0.11, w.seed + 3, 3);
    const v = U.clamp((n - 0.3) / 0.4, 0, 1);
    const j = U.hash2(tx, ty, w.seed + 9) * 0.12;
    switch (b) {
      case T.GRASS: return U.mixHex(ty < 95 ? '#3d6a2b' : '#426f2f', '#62903e', U.clamp(v * 0.9 + j - 0.04, 0, 1));
      case T.DRYGRASS: return U.mixHex('#a0823a', '#c6a655', U.clamp(v * 0.8 + j, 0, 1));
      case T.DIRT: return U.mixHex('#67503a', '#7f6448', U.clamp(v * 0.8 + j, 0, 1));
      case T.ROAD: return U.mixHex('#83694b', '#9a7f5f', U.clamp(v * 0.7 + j, 0, 1));
      case T.COBBLE: return '#46423c';
      case T.WATER: { const s = w.shore[i] || 3; return s === 1 ? '#2f6f98' : s === 2 ? '#245a84' : '#1b4770'; }
      case T.BRIDGE: return '#17242b';
      case T.FLOOR: return '#36271b';
      case T.ASH: return U.mixHex('#2c2826', '#433d38', U.clamp(v * 0.8 + j, 0, 1));
      case T.SAND: return U.mixHex('#c1aa7b', '#d9c79c', U.clamp(v * 0.8 + j, 0, 1));
      case T.RUINFLOOR: return U.mixHex('#736f66', '#928d84', U.clamp(v * 0.8 + j, 0, 1));
      case T.FIELD: return U.mixHex('#5b4330', '#705436', U.clamp(v * 0.7 + j, 0, 1));
    }
    return '#4b7a36';
  }

  /* L1: tek karo lekeleri */
  function paintBlotch(g, w, tx, ty, t, b) {
    const x = tx * TS, y = ty * TS;
    if (t === T.TREE) {
      g.fillStyle = 'rgba(14,28,10,0.32)';
      g.beginPath(); g.arc(x + 16, y + 17, 19, 0, TAU); g.fill();
      return;
    }
    if (b === T.GRASS || b === T.DRYGRASS || b === T.ASH || b === T.DIRT || b === T.SAND) {
      const r = trng(w, tx, ty, 1);
      for (let k = 0; k < 2; k++) {
        const dark = r() < 0.55;
        if (b === T.GRASS) g.fillStyle = dark ? 'rgba(18,42,12,0.16)' : 'rgba(160,200,90,0.09)';
        else if (b === T.DRYGRASS) g.fillStyle = dark ? 'rgba(100,66,20,0.16)' : 'rgba(255,232,140,0.10)';
        else if (b === T.ASH) g.fillStyle = dark ? 'rgba(10,8,8,0.35)' : 'rgba(120,112,104,0.12)';
        else g.fillStyle = dark ? 'rgba(40,28,16,0.12)' : 'rgba(255,240,200,0.07)';
        g.beginPath(); g.ellipse(x + r() * 32, y + r() * 32, 6 + r() * 9, 4 + r() * 6, r() * 3, 0, TAU); g.fill();
      }
    }
  }

  /* L2: karo detayları */
  function paintDetail(g, w, tx, ty, t, b) {
    const x = tx * TS, y = ty * TS;
    const r = trng(w, tx, ty, 2);
    g.lineWidth = 1;
    switch (b) {
      case T.GRASS: {
        if (t === T.TREE) {
          for (let k = 0; k < 6; k++) { g.fillStyle = r() < 0.5 ? 'rgba(70,52,28,0.5)' : 'rgba(40,70,28,0.6)'; g.fillRect(x + r() * 30, y + r() * 30, 2, 1.5); }
          break;
        }
        g.strokeStyle = 'rgba(22,48,16,0.55)'; g.beginPath();
        for (let k = 0; k < 6; k++) { const bx = x + r() * 32, by = y + 4 + r() * 28, l = 3 + r() * 4; g.moveTo(bx, by); g.lineTo(bx + (r() - 0.5) * 3, by - l); }
        g.stroke();
        g.strokeStyle = 'rgba(150,200,95,0.42)'; g.beginPath();
        for (let k = 0; k < 4; k++) { const bx = x + r() * 32, by = y + 4 + r() * 28, l = 3 + r() * 3; g.moveTo(bx, by); g.lineTo(bx + (r() - 0.5) * 3, by - l); }
        g.stroke();
        if (t === T.GRASS && r() < (ty < 95 ? 0.13 : 0.06)) {
          const fc = FLOWERS[(r() * FLOWERS.length) | 0], fx = x + 7 + r() * 18, fy = y + 7 + r() * 18;
          for (let k = 0; k < 4; k++) {
            const px = fx + (r() - 0.5) * 12, py = fy + (r() - 0.5) * 12;
            g.fillStyle = 'rgba(30,60,20,0.6)'; g.fillRect(px - 0.5, py, 1, 3);
            g.fillStyle = fc; g.beginPath(); g.arc(px, py, 1.6, 0, TAU); g.fill();
            g.fillStyle = '#ffe680'; g.fillRect(px - 0.5, py - 0.5, 1, 1);
          }
        } else if (r() < 0.05) {
          g.fillStyle = '#8d877c'; g.beginPath(); g.ellipse(x + 6 + r() * 20, y + 6 + r() * 20, 2.5, 1.8, 0, 0, TAU); g.fill();
        }
        break;
      }
      case T.DRYGRASS: {
        for (let pass = 0; pass < 2; pass++) {
          g.strokeStyle = pass ? 'rgba(240,214,120,0.75)' : 'rgba(118,88,34,0.7)';
          g.beginPath();
          for (let k = 0; k < 7; k++) {
            const bx = x + r() * 32, by = y + 5 + r() * 27, l = 5 + r() * 6, lean = (r() - 0.5) * 5;
            g.moveTo(bx, by); g.quadraticCurveTo(bx + lean * 0.3, by - l * 0.6, bx + lean, by - l);
          }
          g.stroke();
        }
        g.fillStyle = 'rgba(250,228,150,0.8)';
        for (let k = 0; k < 3; k++) g.fillRect(x + r() * 30, y + r() * 26, 1.5, 2.5);
        break;
      }
      case T.DIRT: case T.ROAD: {
        const isRoad = b === T.ROAD;
        if (isRoad) {
          const n = w.tiles, W = w.w;
          const vert = ty > 0 && ty < w.h - 1 && n[(ty - 1) * W + tx] === T.ROAD && n[(ty + 1) * W + tx] === T.ROAD;
          const hor = tx > 0 && tx < W - 1 && n[ty * W + tx - 1] === T.ROAD && n[ty * W + tx + 1] === T.ROAD;
          g.fillStyle = 'rgba(60,42,24,0.14)';
          if (vert && !hor) { g.fillRect(x + 9, y, 3, 32); g.fillRect(x + 21, y, 3, 32); }
          else if (hor && !vert) { g.fillRect(x, y + 9, 32, 3); g.fillRect(x, y + 21, 32, 3); }
        }
        for (let k = 0; k < 5; k++) { g.fillStyle = r() < 0.5 ? 'rgba(50,36,22,0.45)' : 'rgba(200,180,150,0.35)'; g.fillRect(x + r() * 31, y + r() * 31, 1.5, 1.5); }
        for (let k = 0; k < 2; k++) {
          if (r() < 0.6) {
            const px = x + 3 + r() * 26, py = y + 3 + r() * 26;
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(px + 0.8, py + 1, 2.6, 1.8, 0, 0, TAU); g.fill();
            g.fillStyle = r() < 0.5 ? '#9a9184' : '#7f776b'; g.beginPath(); g.ellipse(px, py, 2.4, 1.7, 0, 0, TAU); g.fill();
          }
        }
        break;
      }
      case T.COBBLE: {
        const rows = 3, rh = TS / rows;
        for (let ry = 0; ry < rows; ry++) {
          let cx = ((ty * rows + ry) & 1) ? -6 : 0;
          while (cx < TS) {
            const sw = 10 + r() * 5, sx = Math.max(0, cx), ex = Math.min(TS, cx + sw);
            if (ex - sx > 3) {
              const yy = y + ry * rh;
              g.fillStyle = COBS[(r() * COBS.length) | 0];
              g.fillRect(x + sx + 1, yy + 1, ex - sx - 2, rh - 2);
              g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + sx + 1, yy + 1, ex - sx - 2, 2);
              g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x + sx + 1, yy + rh - 3, ex - sx - 2, 2);
              if (r() < 0.15) { g.fillStyle = 'rgba(60,90,40,0.5)'; g.fillRect(x + sx, yy + rh - 2, 3, 2); }
            }
            cx += sw;
          }
        }
        break;
      }
      case T.WATER: {
        g.strokeStyle = 'rgba(150,200,230,0.11)'; g.lineWidth = 1.2; g.beginPath();
        for (let k = 0; k < 2; k++) { const px = x + 4 + r() * 22, py = y + 6 + r() * 22; g.moveTo(px, py); g.quadraticCurveTo(px + 4, py - 2.5, px + 8, py); }
        g.stroke();
        break;
      }
      case T.BRIDGE: {
        for (let k = 0; k < 4; k++) {
          const py = y + k * 8;
          g.fillStyle = PLANKS[(r() * PLANKS.length) | 0]; g.fillRect(x, py, 32, 7);
          g.fillStyle = 'rgba(255,230,190,0.10)'; g.fillRect(x, py, 32, 1.5);
          g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + r() * 28, py + 3, 4 + r() * 6, 1);
          g.fillStyle = '#2b2520'; g.fillRect(x + 3, py + 3, 1.5, 1.5); g.fillRect(x + 28, py + 3, 1.5, 1.5);
        }
        break;
      }
      case T.FLOOR: {
        for (let k = 0; k < 4; k++) {
          const py = y + k * 8;
          g.fillStyle = PLANKS[(r() * PLANKS.length) | 0]; g.fillRect(x, py, 32, 7);
          g.fillStyle = 'rgba(255,220,170,0.08)'; g.fillRect(x, py, 32, 1);
          const jx = x + ((tx * 11 + k * 13 + ty * 5) % 28) + 2;
          g.fillStyle = '#2e2117'; g.fillRect(jx, py, 1, 7);
          g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + r() * 24, py + 3, 6 + r() * 6, 1);
        }
        break;
      }
      case T.ASH: {
        for (let k = 0; k < 6; k++) { g.fillStyle = r() < 0.6 ? 'rgba(15,12,11,0.7)' : 'rgba(120,112,104,0.45)'; g.fillRect(x + r() * 30, y + r() * 30, 1.5 + r() * 2, 1.5); }
        g.strokeStyle = 'rgba(12,10,9,0.8)'; g.beginPath();
        for (let k = 0; k < 3; k++) { const bx = x + r() * 30, by = y + 4 + r() * 26; g.moveTo(bx, by); g.lineTo(bx + (r() - 0.5) * 4, by - 3 - r() * 3); }
        g.stroke();
        if (r() < 0.25) { g.fillStyle = 'rgba(140,50,20,0.55)'; g.fillRect(x + r() * 28, y + r() * 28, 1.5, 1.5); }
        break;
      }
      case T.SAND: {
        for (let k = 0; k < 8; k++) { g.fillStyle = r() < 0.5 ? 'rgba(120,100,70,0.35)' : 'rgba(255,250,235,0.4)'; g.fillRect(x + r() * 31, y + r() * 31, 1, 1); }
        if (r() < 0.12) { g.fillStyle = '#efe6d6'; g.beginPath(); g.arc(x + 5 + r() * 22, y + 5 + r() * 22, 1.8, 0, TAU); g.fill(); }
        break;
      }
      case T.RUINFLOOR: {
        g.strokeStyle = 'rgba(38,36,32,0.55)'; g.lineWidth = 1; g.beginPath();
        const ox = (r() * 6) | 0;
        g.moveTo(x + 16 + ox - 3, y); g.lineTo(x + 16 + ox - 3, y + 32);
        g.moveTo(x, y + 16); g.lineTo(x + 32, y + 16);
        g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 1, y + 1, 30, 1); g.fillRect(x + 1, y + 17, 30, 1);
        if (r() < 0.45) {
          g.strokeStyle = 'rgba(30,28,25,0.6)'; g.beginPath();
          let cx = x + r() * 32, cy = y + r() * 32; g.moveTo(cx, cy);
          for (let k = 0; k < 3; k++) { cx += (r() - 0.5) * 12; cy += (r() - 0.5) * 12; g.lineTo(cx, cy); }
          g.stroke();
        }
        if (ty < 95 && r() < 0.6) {
          g.fillStyle = 'rgba(72,110,48,0.55)';
          const mx = x + r() * 28, my = y + r() * 28;
          for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(mx + (r() - 0.5) * 8, my + (r() - 0.5) * 8, 1.5 + r() * 2.5, 0, TAU); g.fill(); }
        }
        break;
      }
      case T.FIELD: {
        for (let k = 0; k < 4; k++) {
          const py = y + k * 8 + 6;
          g.fillStyle = 'rgba(38,26,16,0.55)'; g.fillRect(x, py, 32, 2);
          g.strokeStyle = 'rgba(200,168,80,0.9)'; g.beginPath();
          for (let s = 0; s < 6; s++) { const sx = x + s * 5.3 + r() * 3; g.moveTo(sx, py); g.lineTo(sx + (r() - 0.5) * 2, py - 5); }
          g.stroke();
          g.fillStyle = '#e2c46a';
          for (let s = 0; s < 3; s++) g.fillRect(x + r() * 30, py - 6, 1.5, 2);
        }
        break;
      }
    }
  }

  /* L3: karo geçişleri (saçaklar, kıyı köpüğü) */
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  function paintTransition(g, w, tx, ty, t, b) {
    const W = w.w, H = w.h, x = tx * TS, y = ty * TS;
    const ra = RANK[b];
    if (b === T.WATER) {
      for (let k = 0; k < 4; k++) {
        const nx = tx + DIRS[k][0], ny = ty + DIRS[k][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nt = w.tiles[ny * W + nx];
        if (nt === T.WATER || nt === T.BRIDGE) continue;
        const r = trng(w, tx, ty, 10 + k);
        g.fillStyle = 'rgba(40,30,20,0.25)';
        if (k === 0) g.fillRect(x, y, 32, 4); else if (k === 2) g.fillRect(x, y + 28, 32, 4); else if (k === 1) g.fillRect(x + 28, y, 4, 32); else g.fillRect(x, y, 4, 32);
        g.fillStyle = 'rgba(225,240,245,0.42)';
        for (let s = 0; s < 5; s++) {
          const u = s * 7 + r() * 4, rad = 1.4 + r() * 1.8, inset = 4 + r() * 2;
          let fx, fy;
          if (k === 0) { fx = x + u; fy = y + inset; } else if (k === 2) { fx = x + u; fy = y + 32 - inset; }
          else if (k === 1) { fx = x + 32 - inset; fy = y + u; } else { fx = x + inset; fy = y + u; }
          g.beginPath(); g.arc(fx, fy, rad, 0, TAU); g.fill();
        }
      }
      return;
    }
    if (ra < 1) return;
    let col = null;
    for (let k = 0; k < 4; k++) {
      const nx = tx + DIRS[k][0], ny = ty + DIRS[k][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx, nt = w.tiles[ni];
      if (SOLID[nt] && nt !== T.FENCE && nt !== T.TREE && nt !== T.PROP) continue;
      const nb = baseOf(w, nt, ni), rb = RANK[nb];
      if (rb < 0 || rb >= ra) continue;
      if (!col) col = baseColor(w, tx, ty, b, ty * W + tx);
      const r = trng(w, tx, ty, 20 + k);
      g.fillStyle = col;
      g.beginPath();
      for (let s = 0; s < 5; s++) {
        const u = s * 6.6 + r() * 4, rad = 2.2 + r() * 3.2, out = r() * 2.5;
        let fx, fy;
        if (k === 0) { fx = x + u; fy = y - out; } else if (k === 2) { fx = x + u; fy = y + 32 + out; }
        else if (k === 1) { fx = x + 32 + out; fy = y + u; } else { fx = x - out; fy = y + u; }
        g.moveTo(fx + rad, fy); g.arc(fx, fy, rad, 0, TAU);
      }
      g.fill();
      if (b === T.GRASS || b === T.DRYGRASS) {
        g.strokeStyle = b === T.GRASS ? 'rgba(30,60,20,0.6)' : 'rgba(130,98,40,0.7)';
        g.beginPath();
        for (let s = 0; s < 4; s++) {
          const u = 3 + s * 8 + r() * 4, l = 3 + r() * 3;
          let fx, fy;
          if (k === 0) { fx = x + u; fy = y + 1; } else if (k === 2) { fx = x + u; fy = y + 34; }
          else if (k === 1) { fx = x + 33; fy = y + u; } else { fx = x - 1; fy = y + u; }
          g.moveTo(fx, fy); g.lineTo(fx + (r() - 0.5) * 3, fy - l);
        }
        g.stroke();
      }
    }
  }

  /* L5: gölgeler */
  function paintShadow(g, w, tx, ty, t) {
    const x = tx * TS, y = ty * TS;
    if (t === T.WALL || t === T.WOODWALL) { g.fillStyle = 'rgba(0,0,0,0.26)'; g.fillRect(x + 4, y + 6, 32, 32); }
    else if (t === T.RUINWALL) { g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(x + 21, y + 24, 15, 11, 0, 0, TAU); g.fill(); }
    else if (t === T.TREE) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(x + 23, y + 24, 27, 20, 0, 0, TAU); g.fill(); }
    else if (t === T.FENCE) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x + 3, y + 5, 32, 30); }
  }

  /* L6: katı karo nesneleri */
  function paintObject(g, w, tx, ty, t) {
    const x = tx * TS, y = ty * TS, W = w.w, tiles = w.tiles;
    const at = (dx, dy) => { const nx = tx + dx, ny = ty + dy; return (nx < 0 || ny < 0 || nx >= W || ny >= w.h) ? -1 : tiles[ny * W + nx]; };
    const r = trng(w, tx, ty, 4);
    if (t === T.WALL) {
      g.fillStyle = '#57534c'; g.fillRect(x, y, 32, 32);
      for (let row = 0; row < 2; row++) {
        let cx = (ty + row) & 1 ? -8 : 0;
        while (cx < 32) {
          const sw = 14 + r() * 6, sx = Math.max(0, cx), ex = Math.min(32, cx + sw), yy = y + row * 16;
          if (ex - sx > 3) {
            g.fillStyle = r() < 0.5 ? '#76716a' : (r() < 0.5 ? '#6a655e' : '#807a71');
            g.fillRect(x + sx + 1, yy + 1, ex - sx - 2, 14);
            g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x + sx + 1, yy + 1, ex - sx - 2, 2);
            g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + sx + 1, yy + 13, ex - sx - 2, 2);
          }
          cx += sw;
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.4)';
      if (at(0, -1) !== T.WALL) g.fillRect(x, y, 32, 2);
      if (at(0, 1) !== T.WALL) g.fillRect(x, y + 30, 32, 2);
      if (at(-1, 0) !== T.WALL) g.fillRect(x, y, 2, 32);
      if (at(1, 0) !== T.WALL) g.fillRect(x + 30, y, 2, 32);
    } else if (t === T.WOODWALL) {
      const isW = (v) => v === T.WOODWALL;
      const hor = isW(at(-1, 0)) || isW(at(1, 0)), ver = isW(at(0, -1)) || isW(at(0, 1));
      g.fillStyle = '#2f2014'; g.fillRect(x, y, 32, 32);
      for (let k = 0; k < 3; k++) {
        if (hor || !ver) {
          const yy = y + 1 + k * 10.3;
          g.fillStyle = k === 1 ? '#6a4729' : '#734e2e'; g.fillRect(x, yy, 32, 9);
          g.fillStyle = 'rgba(255,220,170,0.14)'; g.fillRect(x, yy, 32, 2);
          g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, yy + 7, 32, 2);
        } else {
          const xx = x + 1 + k * 10.3;
          g.fillStyle = k === 1 ? '#6a4729' : '#734e2e'; g.fillRect(xx, y, 9, 32);
          g.fillStyle = 'rgba(255,220,170,0.14)'; g.fillRect(xx, y, 2, 32);
          g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(xx + 7, y, 2, 32);
        }
      }
      if (hor && ver) {
        g.fillStyle = '#4f3520'; g.beginPath(); g.arc(x + 16, y + 16, 9, 0, TAU); g.fill();
        g.strokeStyle = '#7a5634'; g.lineWidth = 1; g.beginPath(); g.arc(x + 16, y + 16, 5.5, 0, TAU); g.stroke();
        g.beginPath(); g.arc(x + 16, y + 16, 2.5, 0, TAU); g.stroke();
      }
    } else if (t === T.RUINWALL) {
      const cx = x + 16, cy = y + 16;
      g.fillStyle = '#5e5a52';
      g.beginPath();
      for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU + r() * 0.3, rr = 11 + r() * 5; if (k === 0) g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); else g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.fillStyle = '#8c877c';
      g.beginPath();
      for (let k = 0; k < 7; k++) { const a = (k / 7) * TAU + r() * 0.3, rr = 9 + r() * 4; if (k === 0) g.moveTo(cx - 2 + Math.cos(a) * rr, cy - 3 + Math.sin(a) * rr); else g.lineTo(cx - 2 + Math.cos(a) * rr, cy - 3 + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(40,38,34,0.7)'; g.lineWidth = 1; g.beginPath();
      g.moveTo(cx - 6, cy - 8); g.lineTo(cx - 1, cy - 2); g.lineTo(cx + 4, cy - 5); g.stroke();
      g.fillStyle = 'rgba(80,120,52,0.7)';
      for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(cx - 6 + r() * 10, cy - 9 + r() * 6, 1.5 + r() * 2, 0, TAU); g.fill(); }
      g.fillStyle = '#7a756b';
      for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(x + r() * 32, y + 26 + r() * 8, 1.5 + r() * 2, 0, TAU); g.fill(); }
    } else if (t === T.FENCE) {
      const isF = (v) => v === T.FENCE;
      const L = isF(at(-1, 0)), R = isF(at(1, 0)), Up = isF(at(0, -1)), D = isF(at(0, 1));
      const rail = w.under[ty * W + tx] === 1;
      if (rail) {
        g.fillStyle = '#8a6a44'; g.strokeStyle = '#5a4128'; g.lineWidth = 1;
        if (L) { g.fillRect(x, y + 11, 16, 3); g.fillRect(x, y + 19, 16, 3); }
        if (R) { g.fillRect(x + 16, y + 11, 16, 3); g.fillRect(x + 16, y + 19, 16, 3); }
        if (Up) { g.fillRect(x + 11, y, 3, 16); g.fillRect(x + 19, y, 3, 16); }
        if (D) { g.fillRect(x + 11, y + 16, 3, 16); g.fillRect(x + 19, y + 16, 3, 16); }
        g.fillStyle = '#5e4428'; g.fillRect(x + 12, y + 12, 8, 8);
        g.fillStyle = '#7d5c3a'; g.fillRect(x + 13, y + 13, 6, 3);
      } else {
        const stake = (sx, sy, rad) => {
          g.fillStyle = '#4a321d'; g.beginPath(); g.arc(sx, sy, rad + 1, 0, TAU); g.fill();
          g.fillStyle = '#7a5432'; g.beginPath(); g.arc(sx, sy, rad, 0, TAU); g.fill();
          g.fillStyle = '#9a7048'; g.beginPath(); g.arc(sx - 1, sy - 1, rad * 0.55, 0, TAU); g.fill();
          g.fillStyle = '#3e2a18'; g.beginPath(); g.arc(sx, sy, 1.2, 0, TAU); g.fill();
        };
        const hor = L || R || (!Up && !D);
        if (hor) { for (let k = 0; k < 3; k++) stake(x + 5.5 + k * 10.5, y + 16 + (r() - 0.5) * 1.5, 4.6 + r() * 0.8); }
        if (Up || D) { for (let k = 0; k < 3; k++) stake(x + 16 + (r() - 0.5) * 1.5, y + 5.5 + k * 10.5, 4.6 + r() * 0.8); }
        g.strokeStyle = 'rgba(190,160,110,0.6)'; g.lineWidth = 1; g.beginPath();
        if (hor) { g.moveTo(x, y + 16); g.lineTo(x + 32, y + 16); } else { g.moveTo(x + 16, y); g.lineTo(x + 16, y + 32); }
        g.stroke();
      }
    } else if (t === T.TREE) {
      const cx = x + 16, cy = y + 18;
      g.strokeStyle = '#4a321e'; g.lineWidth = 2.5; g.beginPath();
      for (let k = 0; k < 3; k++) { const a = r() * TAU; g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 9, cy + Math.sin(a) * 7); }
      g.stroke();
      g.fillStyle = '#4e3520'; g.beginPath(); g.arc(cx, cy, 7, 0, TAU); g.fill();
      g.fillStyle = '#6e4c2e'; g.beginPath(); g.arc(cx - 1.5, cy - 1.5, 4.5, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(40,26,14,0.7)'; g.lineWidth = 1; g.beginPath(); g.arc(cx - 1, cy - 1, 2.4, 0, TAU); g.stroke();
    }
  }

  /* ---------------- Süs (decor) çizimleri ---------------- */
  function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function shadowEl(g, x, y, rx, ry, a) { g.fillStyle = 'rgba(0,0,0,' + (a || 0.3) + ')'; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill(); }
  function barrelTop(g, x, y, r) {
    shadowEl(g, x + 3, y + 4, r + 1, r * 0.8, 0.3);
    g.fillStyle = '#4a2f18'; circle(g, x, y, r + 1);
    g.fillStyle = '#7a5130'; circle(g, x, y, r);
    g.strokeStyle = '#3a3a3c'; g.lineWidth = 1.6; g.beginPath(); g.arc(x, y, r - 1.5, 0, TAU); g.stroke();
    g.fillStyle = '#8f6238'; circle(g, x, y, r - 4);
    g.strokeStyle = 'rgba(40,24,12,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x - r + 4, y); g.lineTo(x + r - 4, y); g.stroke();
  }

  const DECOR = {
    well(g, d) {
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      shadowEl(g, cx + 5, cy + 7, 30, 24, 0.3);
      g.fillStyle = '#5c574f'; circle(g, cx, cy, 27);
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * TAU;
        g.fillStyle = k & 1 ? '#8a847a' : '#77716a';
        g.beginPath(); g.arc(cx + Math.cos(a) * 21, cy + Math.sin(a) * 21, 6.2, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.arc(cx + Math.cos(a) * 21 - 1.5, cy + Math.sin(a) * 21 - 1.5, 2.5, 0, TAU); g.fill();
      }
      g.fillStyle = '#0d2133'; circle(g, cx, cy, 15);
      g.strokeStyle = 'rgba(130,190,230,0.35)'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx - 2, cy - 2, 9, 3.6, 5.2); g.stroke();
      g.fillStyle = '#4a3220'; g.fillRect(cx - 27, cy - 4, 6, 8); g.fillRect(cx + 21, cy - 4, 6, 8);
      g.fillStyle = '#6e4a2c'; g.fillRect(cx - 25, cy - 3, 50, 5);
      g.fillStyle = 'rgba(255,220,170,0.2)'; g.fillRect(cx - 25, cy - 3, 50, 1.5);
      g.strokeStyle = '#c8b48a'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx + 2, cy); g.lineTo(cx + 2, cy + 6); g.stroke();
      g.fillStyle = '#5a4030'; circle(g, cx + 2, cy + 8, 3.5);
      g.strokeStyle = '#2a2a2a'; g.beginPath(); g.arc(cx + 2, cy + 8, 3.5, 0, TAU); g.stroke();
    },
    counter(g, d) {
      shadowEl(g, d.x + d.w / 2 + 3, d.y + 26, d.w / 2, 6, 0.3);
      g.fillStyle = '#3e2816'; g.fillRect(d.x + 1, d.y + 6, d.w - 2, 22);
      g.fillStyle = '#7a5534'; g.fillRect(d.x + 2, d.y + 7, d.w - 4, 14);
      g.fillStyle = 'rgba(255,220,170,0.18)'; g.fillRect(d.x + 2, d.y + 7, d.w - 4, 2);
      g.fillStyle = '#5a3b22'; for (let k = 0; k < d.tw; k++) g.fillRect(d.x + k * 32 + 31, d.y + 7, 1, 14);
      for (let k = 0; k < d.tw; k++) { g.fillStyle = '#c9c1ae'; circle(g, d.x + 10 + k * 32, d.y + 13, 3); g.fillStyle = '#6a4a20'; circle(g, d.x + 10 + k * 32, d.y + 13, 1.8); }
    },
    shelf(g, d) {
      g.fillStyle = '#4a3220'; g.fillRect(d.x, d.y + 2, d.w, 20);
      g.fillStyle = '#6e4a2c'; g.fillRect(d.x, d.y + 2, d.w, 3);
      const cols = ['#3a6a4a', '#7a3a2a', '#c9a050', '#4a4a7a', '#9a9a9a'];
      for (let k = 0; k < d.tw * 4; k++) { g.fillStyle = cols[k % cols.length]; g.fillRect(d.x + 3 + k * 8, d.y + 8, 4, 8); }
    },
    barrels(g, d) { for (let k = 0; k < d.th; k++) for (let j = 0; j < d.tw; j++) barrelTop(g, d.x + j * 32 + 16, d.y + k * 32 + 16, 11); },
    fireplace(g, d) {
      g.fillStyle = '#5a554d'; g.fillRect(d.x, d.y + 2, d.w - 4, d.h - 4);
      g.fillStyle = '#77726a'; for (let k = 0; k < 4; k++) g.fillRect(d.x + 1, d.y + 3 + k * 15, d.w - 7, 13);
      g.fillStyle = '#140d09'; g.fillRect(d.x + 6, d.y + 14, d.w - 12, d.h - 28);
      g.fillStyle = '#4a2e1a'; g.fillRect(d.x + 9, d.y + 26, 12, 4); g.fillRect(d.x + 9, d.y + 34, 12, 4);
      g.fillStyle = '#ff7a2a'; for (let k = 0; k < 5; k++) g.fillRect(d.x + 10 + (k * 7) % 10, d.y + 24 + k * 3, 2, 2);
    },
    forge(g, d) {
      shadowEl(g, d.x + d.w / 2 + 4, d.y + d.h / 2 + 6, 32, 26, 0.3);
      g.fillStyle = '#4c4842'; g.fillRect(d.x + 2, d.y + 2, d.w - 4, d.h - 4);
      g.fillStyle = '#67625a'; g.fillRect(d.x + 4, d.y + 4, d.w - 8, 10);
      g.fillStyle = '#3a3632'; g.fillRect(d.x + 6, d.y + 4, d.w - 12, 8);
      g.fillStyle = '#1a100b'; g.fillRect(d.x + 12, d.y + 22, d.w - 24, d.h - 34);
      const cs = ['#ff5a14', '#ffa03a', '#c8320c', '#ffd070'];
      for (let k = 0; k < 18; k++) { g.fillStyle = cs[k % 4]; circle(g, d.x + 15 + ((k * 7) % 34), d.y + 25 + ((k * 11) % 16), 1.8 + (k % 3) * 0.6); }
      g.fillStyle = '#6a4a2c'; g.beginPath(); g.ellipse(d.x + 6, d.y + d.h - 10, 9, 6, -0.4, 0, TAU); g.fill();
      g.fillStyle = '#4a3220'; g.fillRect(d.x - 2, d.y + d.h - 12, 8, 3);
    },
    anvil(g, d) {
      const cx = d.x + 16, cy = d.y + 16;
      shadowEl(g, cx + 3, cy + 5, 13, 9, 0.35);
      g.fillStyle = '#5a3d24'; circle(g, cx, cy + 2, 11);
      g.strokeStyle = '#7a5634'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy + 2, 7, 0, TAU); g.stroke();
      g.fillStyle = '#2e3035';
      g.beginPath(); g.moveTo(cx - 10, cy - 5); g.lineTo(cx + 6, cy - 5); g.lineTo(cx + 14, cy - 1); g.lineTo(cx + 6, cy + 3); g.lineTo(cx - 10, cy + 3); g.closePath(); g.fill();
      g.fillStyle = '#6d7178'; g.fillRect(cx - 9, cy - 5, 14, 2);
      g.fillStyle = '#3a2616'; g.fillRect(cx - 8, cy + 7, 12, 2.5);
      g.fillStyle = '#55585e'; g.fillRect(cx + 3, cy + 5, 5, 6);
    },
    rack(g, d) {
      g.fillStyle = '#4a3220'; g.fillRect(d.x + 12, d.y + 2, 6, d.h - 4);
      for (let k = 0; k < d.th * 2; k++) {
        const yy = d.y + 6 + k * 14;
        g.strokeStyle = '#c8ccd2'; g.lineWidth = 2; g.beginPath(); g.moveTo(d.x + 4, yy); g.lineTo(d.x + 27, yy + 2); g.stroke();
        g.fillStyle = '#6a4a20'; g.fillRect(d.x + 2, yy - 2, 4, 5);
      }
      g.fillStyle = '#7a2a22'; circle(g, d.x + 22, d.y + d.h - 9, 6);
      g.fillStyle = '#c9a050'; circle(g, d.x + 22, d.y + d.h - 9, 2);
    },
    quench(g, d) { barrelTop(g, d.x + 16, d.y + 16, 11); g.fillStyle = '#1e3e55'; circle(g, d.x + 16, d.y + 16, 7); },
    table(g, d) {
      const cx = d.x + 16, cy = d.y + 16;
      g.fillStyle = '#4e3520';
      for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.6; circle(g, cx + Math.cos(a) * 19, cy + Math.sin(a) * 19, 4.5); }
      shadowEl(g, cx + 3, cy + 4, 13, 10, 0.32);
      g.fillStyle = '#5a3b22'; circle(g, cx, cy, 12.5);
      g.fillStyle = '#80593a'; circle(g, cx, cy, 11);
      g.fillStyle = 'rgba(255,220,170,0.15)'; circle(g, cx - 3, cy - 3, 5);
      g.fillStyle = '#d8d0c0'; circle(g, cx - 4, cy + 2, 3); circle(g, cx + 5, cy - 3, 2.6);
      g.fillStyle = '#7a2a22'; circle(g, cx + 3, cy + 5, 1.8);
    },
    rug(g, d) {
      const c = d.o.color || '#7a2228';
      g.fillStyle = c; g.fillRect(d.x + 4, d.y + 4, d.w - 8, d.h - 8);
      g.strokeStyle = '#c9a050'; g.lineWidth = 2; g.strokeRect(d.x + 7, d.y + 7, d.w - 14, d.h - 14);
      g.fillStyle = 'rgba(201,160,80,0.45)';
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2, s = Math.min(d.w, d.h) * 0.25;
      g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx + s, cy); g.lineTo(cx, cy + s); g.lineTo(cx - s, cy); g.closePath(); g.fill();
    },
    runner(g, d) {
      g.fillStyle = d.o.color || '#6e1c22'; g.fillRect(d.x + 6, d.y, d.w - 12, d.h);
      g.fillStyle = '#c9a050'; g.fillRect(d.x + 8, d.y, 2, d.h); g.fillRect(d.x + d.w - 10, d.y, 2, d.h);
    },
    altar(g, d) {
      shadowEl(g, d.x + d.w / 2 + 3, d.y + 22, d.w / 2, 8, 0.3);
      g.fillStyle = '#8f8a80'; g.fillRect(d.x + 2, d.y + 6, d.w - 4, 20);
      g.fillStyle = '#a8a397'; g.fillRect(d.x + 2, d.y + 6, d.w - 4, 3);
      g.fillStyle = '#7a1f22'; g.fillRect(d.x + 18, d.y + 6, d.w - 36, 20);
      g.fillStyle = '#e0b54a'; g.fillRect(d.x + d.w / 2 - 1.5, d.y + 10, 3, 11); g.fillRect(d.x + d.w / 2 - 5, d.y + 13, 10, 3);
      g.fillStyle = '#efe6d0'; g.fillRect(d.x + 5, d.y + 8, 3, 7); g.fillRect(d.x + d.w - 8, d.y + 8, 3, 7);
    },
    pew(g, d) {
      shadowEl(g, d.x + d.w / 2 + 3, d.y + 22, d.w / 2, 6, 0.28);
      g.fillStyle = '#4a3020'; g.fillRect(d.x + 2, d.y + 8, d.w - 4, 16);
      g.fillStyle = '#6e4a2c'; g.fillRect(d.x + 2, d.y + 10, d.w - 4, 10);
      g.fillStyle = '#3a2416'; g.fillRect(d.x + 2, d.y + 20, d.w - 4, 4);
    },
    straw(g, d) {
      const r = U.rng(d.tx * 31 + d.ty * 17);
      g.strokeStyle = 'rgba(220,190,100,0.55)'; g.lineWidth = 1; g.beginPath();
      for (let k = 0; k < d.tw * d.th * 6; k++) { const x = d.x + r() * d.w, y = d.y + r() * d.h, a = r() * TAU; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); }
      g.stroke();
    },
    trough(g, d) {
      shadowEl(g, d.x + d.w / 2 + 3, d.y + 22, d.w / 2, 7, 0.3);
      g.fillStyle = '#5a3d24'; g.fillRect(d.x + 2, d.y + 6, d.w - 4, 20);
      g.fillStyle = '#2f5f80'; g.fillRect(d.x + 5, d.y + 9, d.w - 10, 14);
      g.fillStyle = 'rgba(200,230,255,0.3)'; g.fillRect(d.x + 7, d.y + 11, d.w - 20, 2);
    },
    haypile(g, d) {
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      shadowEl(g, cx + 4, cy + 6, 28, 20, 0.3);
      g.fillStyle = '#a8883a'; circle(g, cx, cy, 25);
      g.fillStyle = '#c9a64e'; circle(g, cx - 4, cy - 4, 19);
      g.strokeStyle = 'rgba(240,215,130,0.8)'; g.lineWidth = 1; g.beginPath();
      for (let k = 0; k < 30; k++) { const a = k * 2.4, rr = (k * 7) % 20; g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); g.lineTo(cx + Math.cos(a + 0.5) * (rr + 5), cy + Math.sin(a + 0.5) * (rr + 5)); }
      g.stroke();
    },
    crate(g, d) {
      shadowEl(g, d.x + 19, d.y + 22, 14, 10, 0.32);
      g.fillStyle = '#5a3e22'; g.fillRect(d.x + 3, d.y + 3, 26, 26);
      g.fillStyle = '#8a6a40'; g.fillRect(d.x + 5, d.y + 5, 22, 22);
      g.strokeStyle = '#5a3e22'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(d.x + 6, d.y + 6); g.lineTo(d.x + 26, d.y + 26); g.moveTo(d.x + 26, d.y + 6); g.lineTo(d.x + 6, d.y + 26); g.stroke();
      g.fillStyle = 'rgba(255,230,180,0.15)'; g.fillRect(d.x + 5, d.y + 5, 22, 2);
    },
    garden(g, d) {
      g.fillStyle = '#4e3826'; g.fillRect(d.x + 2, d.y + 2, d.w - 4, d.h - 4);
      g.strokeStyle = '#6a4a2c'; g.lineWidth = 2; g.strokeRect(d.x + 2, d.y + 2, d.w - 4, d.h - 4);
      for (let row = 0; row < 3; row++) for (let k = 0; k < d.tw * 3; k++) {
        const x = d.x + 8 + k * 10, y = d.y + 12 + row * 18;
        if (x > d.x + d.w - 6) continue;
        g.fillStyle = (row + k) % 4 === 0 ? '#86b84e' : '#4f8a36'; circle(g, x, y, (row + k) % 4 === 0 ? 4 : 2.6);
      }
    },
    bed(g, d) {
      shadowEl(g, d.x + 19, d.y + d.h / 2 + 4, 15, d.h / 2 - 4, 0.3);
      g.fillStyle = '#4a3020'; g.fillRect(d.x + 3, d.y + 3, d.w - 6, d.h - 6);
      g.fillStyle = '#e6dccb'; g.fillRect(d.x + 6, d.y + 6, d.w - 12, 12);
      g.fillStyle = d.o.color || '#7a3a2a'; g.fillRect(d.x + 5, d.y + 20, d.w - 10, d.h - 25);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(d.x + 5, d.y + 20, d.w - 10, 3);
    },
    stall(g, d) {
      const x = d.x, y = d.y, w = d.w, h = d.h;
      shadowEl(g, x + w / 2 + 5, y + h - 6, w / 2 + 2, 9, 0.3);
      g.fillStyle = '#4a3220'; g.fillRect(x + 3, y + h - 22, w - 6, 18);
      g.fillStyle = '#7a5534'; g.fillRect(x + 4, y + h - 21, w - 8, 10);
      const goods = d.o.goods | 0;
      for (let k = 0; k < 7; k++) {
        const gx = x + 12 + k * 11, gy = y + h - 16;
        if (goods === 0) { g.fillStyle = k & 1 ? '#c43a2a' : '#d8a030'; circle(g, gx, gy, 3.2); }
        else if (goods === 1) { g.fillStyle = '#d8b878'; g.beginPath(); g.ellipse(gx, gy, 4.5, 2.8, 0.3, 0, TAU); g.fill(); }
        else if (goods === 2) { g.fillStyle = k & 1 ? '#5a9a3a' : '#a0c050'; circle(g, gx, gy, 3.4); }
        else if (goods === 3) { g.fillStyle = ['#7a3a7a', '#3a5a8a', '#c9a050'][k % 3]; g.fillRect(gx - 3, gy - 4, 6, 8); }
        else { g.fillStyle = '#c8ccd2'; g.fillRect(gx - 1, gy - 5, 2, 9); g.fillStyle = '#6a4a20'; g.fillRect(gx - 2, gy + 2, 4, 2); }
      }
      // tente (çizgili)
      const ch = h * 0.55;
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 2, y + 4, w - 2, ch);
      for (let k = 0; k * 10 < w; k++) { g.fillStyle = k & 1 ? d.o.c2 : d.o.c1; g.fillRect(x + k * 10, y, Math.min(10, w - k * 10), ch); }
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x, y, w, 3);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, y + ch / 2, w, ch / 2);
      for (let k = 0; k * 10 < w; k++) { g.fillStyle = k & 1 ? d.o.c2 : d.o.c1; g.beginPath(); g.arc(x + k * 10 + 5, y + ch, 5, 0, Math.PI); g.fill(); }
      g.fillStyle = '#3a2616'; g.fillRect(x + 1, y + ch - 2, 3, h - ch - 2); g.fillRect(x + w - 4, y + ch - 2, 3, h - ch - 2);
    },
    tent(g, d, w) {
      let n = 0;
      for (let y = d.ty; y < d.ty + d.th; y++) for (let x = d.tx; x < d.tx + d.tw; x++) if (w.tiles[y * w.w + x] === T.TENT) n++;
      const x = d.x, y = d.y, W2 = d.w, H2 = d.h;
      if (n * 2 < d.tw * d.th) {
        g.strokeStyle = '#141110'; g.lineWidth = 3; g.beginPath();
        g.moveTo(x + 8, y + H2 / 2); g.lineTo(x + W2 - 8, y + H2 / 2 + 3); g.moveTo(x + 14, y + 10); g.lineTo(x + 20, y + H2 - 8); g.stroke();
        g.fillStyle = 'rgba(20,16,14,0.6)'; circle(g, x + W2 / 2, y + H2 / 2, 14);
        return;
      }
      // ip ve kazıklar
      g.strokeStyle = 'rgba(200,180,140,0.6)'; g.lineWidth = 1; g.beginPath();
      g.moveTo(x + 4, y + 4); g.lineTo(x - 6, y - 6); g.moveTo(x + W2 - 4, y + 4); g.lineTo(x + W2 + 6, y - 6);
      g.moveTo(x + 4, y + H2 - 4); g.lineTo(x - 6, y + H2 + 6); g.moveTo(x + W2 - 4, y + H2 - 4); g.lineTo(x + W2 + 6, y + H2 + 6);
      g.stroke();
      g.fillStyle = '#3a2616'; for (const [px, py] of [[x - 6, y - 6], [x + W2 + 6, y - 6], [x - 6, y + H2 + 6], [x + W2 + 6, y + H2 + 6]]) g.fillRect(px - 1.5, py - 1.5, 3, 3);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 6, y + 8, W2 - 4, H2 - 6);
      const c = d.o.color || '#8b7355';
      g.fillStyle = U.mixHex(c, '#ffffff', 0.15); g.fillRect(x + 2, y + 3, W2 - 4, H2 / 2 - 3);
      g.fillStyle = U.mixHex(c, '#000000', 0.2); g.fillRect(x + 2, y + H2 / 2, W2 - 4, H2 / 2 - 3);
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; g.beginPath();
      for (let k = 1; k < 6; k++) { g.moveTo(x + 2 + (k * (W2 - 4)) / 6, y + 3); g.lineTo(x + 2 + (k * (W2 - 4)) / 6, y + H2 - 3); }
      g.stroke();
      g.fillStyle = U.mixHex(c, '#000000', 0.45); g.fillRect(x + 2, y + H2 / 2 - 1.5, W2 - 4, 3);
      g.fillStyle = 'rgba(120,80,50,0.5)'; g.fillRect(x + W2 * 0.6, y + 6, 10, 8);
      const fx = d.o.flap > 0 ? x + W2 - 2 : x + 2, dir = d.o.flap > 0 ? -1 : 1;
      g.fillStyle = '#1a120c'; g.beginPath(); g.moveTo(fx, y + H2 / 2 - 8); g.lineTo(fx + dir * 12, y + H2 / 2); g.lineTo(fx, y + H2 / 2 + 8); g.closePath(); g.fill();
      g.fillStyle = '#3a2616'; circle(g, x + 3, y + H2 / 2, 2.5); circle(g, x + W2 - 3, y + H2 / 2, 2.5);
    },
    campfire(g, d) {
      const cx = d.x + 16, cy = d.y + 16;
      g.fillStyle = 'rgba(20,14,10,0.45)'; circle(g, cx, cy, 16);
      g.fillStyle = '#2a2420'; circle(g, cx, cy, 9);
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU;
        g.fillStyle = k & 1 ? '#77726a' : '#8a847a'; circle(g, cx + Math.cos(a) * 12, cy + Math.sin(a) * 12, 3.8);
        g.fillStyle = 'rgba(0,0,0,0.25)'; circle(g, cx + Math.cos(a) * 12 + 1, cy + Math.sin(a) * 12 + 1.5, 1.6);
      }
      g.strokeStyle = '#3e2614'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath();
      g.moveTo(cx - 8, cy - 5); g.lineTo(cx + 8, cy + 5); g.moveTo(cx - 8, cy + 5); g.lineTo(cx + 8, cy - 5); g.stroke();
      g.lineCap = 'butt';
      // kütük oturaklar
      g.fillStyle = '#5a3d24'; g.fillRect(cx - 30, cy - 6, 8, 14); g.fillRect(cx + 22, cy - 8, 8, 14);
      g.fillStyle = '#7a5634'; g.fillRect(cx - 30, cy - 6, 8, 3); g.fillRect(cx + 22, cy - 8, 8, 3);
    },
    runes(g, d) {
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      g.strokeStyle = 'rgba(36,32,28,0.55)'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, 96, 0, TAU); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 72, 0, TAU); g.stroke();
      g.beginPath(); g.arc(cx, cy, 40, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(120,210,255,0.16)'; g.lineWidth = 1.5;
      g.beginPath();
      for (let k = 0; k <= 5; k++) { const a = -Math.PI / 2 + ((k * 2) % 5) * (TAU / 5); const px = cx + Math.cos(a) * 72, py = cy + Math.sin(a) * 72; if (k === 0) g.moveTo(px, py); else g.lineTo(px, py); }
      g.stroke();
      g.strokeStyle = 'rgba(36,32,28,0.6)'; g.lineWidth = 1.5; g.beginPath();
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * TAU, rx = cx + Math.cos(a) * 84, ry = cy + Math.sin(a) * 84;
        g.moveTo(rx - 3, ry - 3); g.lineTo(rx + 3, ry - 3); g.lineTo(rx + (k % 3) - 1, ry + 4);
      }
      g.stroke();
    },
    torch(g, d) {
      const x = d.o.px, y = d.o.py;
      shadowEl(g, x + 6, y + 3, 7, 3.5, 0.3);
      g.fillStyle = '#2a2a2e'; circle(g, x, y, 4);
      g.fillStyle = '#4a3420'; g.fillRect(x - 2, y - 19, 4, 19);
      g.fillStyle = 'rgba(255,220,170,0.18)'; g.fillRect(x - 2, y - 19, 1.5, 19);
      g.fillStyle = '#3a3a40'; g.fillRect(x - 4.5, y - 21, 9, 3);
      g.fillStyle = '#1e1814'; circle(g, x, y - 22, 3.2);
    },
  };

  function paintDecor(g, w, d) { const f = DECOR[d.kind]; if (f) f(g, d, w); }

  /** Bir karo aralığını (kenar taşmaları için ±2 karo dahil) tüm katmanlarıyla çizer. */
  function paintTiles(w, g, ax0, ay0, ax1, ay1) {
    const W = w.w, H = w.h, tiles = w.tiles;
    ax0 = Math.max(0, ax0); ay0 = Math.max(0, ay0); ax1 = Math.min(W - 1, ax1); ay1 = Math.min(H - 1, ay1);
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) {
      const i = ty * W + tx, t = tiles[i], b = baseOf(w, t, i);
      g.fillStyle = baseColor(w, tx, ty, b, i); g.fillRect(tx * TS, ty * TS, TS, TS);
    }
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) { const i = ty * W + tx, t = tiles[i]; paintBlotch(g, w, tx, ty, t, baseOf(w, t, i)); }
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) { const i = ty * W + tx, t = tiles[i]; paintDetail(g, w, tx, ty, t, baseOf(w, t, i)); }
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) { const i = ty * W + tx, t = tiles[i]; paintTransition(g, w, tx, ty, t, baseOf(w, t, i)); }
    const px0 = ax0 * TS - 2 * TS, py0 = ay0 * TS - 2 * TS, px1 = (ax1 + 1) * TS + 2 * TS, py1 = (ay1 + 1) * TS + 2 * TS;
    const D = w.decors;
    for (let k = 0; k < D.length; k++) { const d = D[k]; if (d.layer === 0 && d.x < px1 && d.x + d.w > px0 && d.y < py1 && d.y + d.h > py0) paintDecor(g, w, d); }
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) paintShadow(g, w, tx, ty, tiles[ty * W + tx]);
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) { const t = tiles[ty * W + tx]; if (SOLID[t] && t !== T.WATER && t !== T.PROP && t !== T.TENT) paintObject(g, w, tx, ty, t); }
    for (let k = 0; k < D.length; k++) { const d = D[k]; if (d.layer === 1 && d.x < px1 && d.x + d.w > px0 && d.y < py1 && d.y + d.h > py0) paintDecor(g, w, d); }
    // sık orman içi ağaç tepeleri (8 komşusu da ağaç: erişilemez) zemine pişirilir; kenar ağaçlar üst katmanda canlı çizilir
    if (CANOPY) {
      const zr = CANOPY_Z;
      for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) {
        const i = ty * W + tx;
        if (tiles[i] !== T.TREE || !w.treeInner[i]) continue;
        const hs = U.hash2(tx, ty, 55);
        const spr = CANOPY[w.treeVar[i] * 3 + (hs < 0.5 ? 0 : 1)] || CANOPY[0];
        const sz = spr.width / zr, cx = tx * TS + 16 + (hs - 0.5) * 6, cy = ty * TS + 3;
        g.drawImage(spr, cx - sz / 2, cy - sz / 2, sz, sz);
      }
    }
    // köprü korkulukları (doğu/batı kenarları)
    for (let ty = ay0; ty <= ay1; ty++) for (let tx = ax0; tx <= ax1; tx++) {
      if (tiles[ty * W + tx] !== T.BRIDGE) continue;
      const x = tx * TS, y = ty * TS;
      for (const side of [-1, 1]) {
        const nx = tx + side;
        if (nx >= 0 && nx < W && tiles[ty * W + nx] === T.BRIDGE) continue;
        const rx = side < 0 ? x : x + 26;
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(rx + 3, y, 6, 32);
        g.fillStyle = '#5a3d24'; g.fillRect(rx, y, 6, 32);
        g.fillStyle = '#7d5835'; g.fillRect(rx + 1, y, 2, 32);
        g.fillStyle = '#3e2a18'; g.fillRect(rx - 1, y + 12, 8, 8);
        g.fillStyle = '#6a4a2c'; g.fillRect(rx, y + 13, 6, 3);
      }
    }
  }

  function createCanvas(wd, ht) { const c = document.createElement('canvas'); c.width = wd; c.height = ht; return c; }

  function chunkOf(w, cx, cy) { return w.chunks[cy * w.cw + cx]; }

  function paintChunkRect(w, c, cx, cy, tx0, ty0, tx1, ty1) {
    const g = c.ctx, res = w._res;
    g.save();
    g.setTransform(res, 0, 0, res, -cx * CPX * res, -cy * CPX * res);
    g.beginPath(); g.rect(tx0 * TS, ty0 * TS, (tx1 - tx0 + 1) * TS, (ty1 - ty0 + 1) * TS); g.clip();
    paintTiles(w, g, tx0 - 2, ty0 - 2, tx1 + 2, ty1 + 2);
    g.restore();
  }

  function buildChunk(w, cx, cy) {
    const size = Math.round(CPX * w._res);
    let c = w._pool.pop();
    if (!c || c.canvas.width !== size) { const cv = createCanvas(size, size); c = { canvas: cv, ctx: cv.getContext('2d'), used: 0 }; }
    else { c.ctx.setTransform(1, 0, 0, 1, 0, 0); c.ctx.clearRect(0, 0, size, size); }
    paintChunkRect(w, c, cx, cy, cx * CH, cy * CH, cx * CH + CH - 1, cy * CH + CH - 1);
    w.chunks[cy * w.cw + cx] = c; w._built++;
    return c;
  }

  function processDirty(w, budget) {
    const q = w.dirty;
    let n = 0, k = 0;
    for (; k < q.length && n < budget; k++) {
      const r = q[k];
      const cx0 = Math.max(0, Math.floor(r.x0 / CH)), cx1 = Math.min(w.cw - 1, Math.floor(r.x1 / CH));
      const cy0 = Math.max(0, Math.floor(r.y0 / CH)), cy1 = Math.min(w.ch - 1, Math.floor(r.y1 / CH));
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = chunkOf(w, cx, cy);
        if (!c) continue;
        paintChunkRect(w, c, cx, cy, Math.max(r.x0, cx * CH), Math.max(r.y0, cy * CH), Math.min(r.x1, cx * CH + CH - 1), Math.min(r.y1, cy * CH + CH - 1));
      }
      n++;
    }
    if (k > 0) q.splice(0, k);
  }

  function maxChunks(w) { return w._res > 1.4 ? 26 : MAX_CHUNKS; }
  function evict(w, cx0, cy0, cx1, cy1) {
    while (w._built > maxChunks(w)) {
      let best = -1, bu = Infinity;
      for (let i = 0; i < w.chunks.length; i++) {
        const c = w.chunks[i];
        if (!c) continue;
        const cx = i % w.cw, cy = (i / w.cw) | 0;
        if (cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1) continue;
        if (c.used < bu) { bu = c.used; best = i; }
      }
      if (best < 0) break;
      w._pool.push(w.chunks[best]); w.chunks[best] = null; w._built--;
    }
  }

  /* ================================================================
     ÜST KATMAN SPRITE'LARI (ağaç tepeleri, çatılar)
     ================================================================ */
  /* Ağaç tepeleri: 6 varyant × 3 boy; kamera zoom'unda (≈1:1 basım için) önbelleklenir. */
  const CAN_S = [0.88, 1.0, 1.12];
  let CANOPY = null, CANOPY_Z = 0;
  function makeCanopies(zoom) {
    const out = [];
    for (let v = 0; v < 6; v++) for (let k = 0; k < 3; k++) {
      const n = Math.max(8, Math.ceil(96 * CAN_S[k] * zoom));
      const c = createCanvas(n, n), g = c.getContext('2d');
      g.scale(n / 96, n / 96);
      paintCanopy(g, v);
      out.push(c);
    }
    return out;
  }
  function paintCanopy(g, v) {
    const pals = [
      ['#1d3a1a', '#2e5a25', '#467f38', '#6ea350'],
      ['#203f1f', '#336029', '#4e8a3d', '#7aae57'],
      ['#283a19', '#41552a', '#5f7a37', '#88a454'],
      ['#4a2a14', '#7a4420', '#b0652c', '#e0a050'],
    ];
    {
      const r = U.rng(v * 977 + 13);
      if (v < 4) {
        const p = pals[v];
        g.fillStyle = 'rgba(0,0,0,0.25)'; circle(g, 50, 53, 33);
        g.fillStyle = p[0];
        for (let k = 0; k < 11; k++) { const a = (k / 11) * TAU + r() * 0.4, dd = 14 + r() * 9; circle(g, 48 + Math.cos(a) * dd, 50 + Math.sin(a) * dd, 12 + r() * 6); }
        circle(g, 48, 50, 23);
        g.fillStyle = p[1];
        for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU + r() * 0.5, dd = 9 + r() * 9; circle(g, 46 + Math.cos(a) * dd, 46 + Math.sin(a) * dd, 10 + r() * 5); }
        circle(g, 46, 46, 18);
        g.fillStyle = p[2];
        for (let k = 0; k < 8; k++) { const a = -Math.PI * 0.75 + (r() - 0.5) * 2.4, dd = 4 + r() * 12; circle(g, 42 + Math.cos(a) * dd, 42 + Math.sin(a) * dd, 6 + r() * 5); }
        g.fillStyle = p[3];
        for (let k = 0; k < 28; k++) { const a = -Math.PI * 0.75 + (r() - 0.5) * 2.6, dd = r() * 22; circle(g, 42 + Math.cos(a) * dd, 42 + Math.sin(a) * dd, 0.9 + r() * 1.3); }
        g.fillStyle = 'rgba(0,0,0,0.2)';
        for (let k = 0; k < 18; k++) { const a = Math.PI * 0.25 + (r() - 0.5) * 2.4, dd = 8 + r() * 18; circle(g, 50 + Math.cos(a) * dd, 52 + Math.sin(a) * dd, 1 + r() * 2); }
      } else {
        const p = v === 4 ? ['#132c1c', '#1d4029', '#2b5a37', '#4a7c50'] : ['#16301a', '#224a27', '#336a36', '#5a8f52'];
        g.fillStyle = 'rgba(0,0,0,0.25)'; circle(g, 51, 53, 30);
        for (let L = 0; L < 4; L++) {
          const rad = 38 - L * 8.5, pts = 11, rot = L * 0.33 + r() * 0.2;
          g.fillStyle = p[L];
          g.beginPath();
          for (let k = 0; k < pts * 2; k++) {
            const a = rot + (k / (pts * 2)) * TAU, rr = k & 1 ? rad * 0.68 : rad;
            const px = 48 - L * 1.2 + Math.cos(a) * rr, py = 48 - L * 1.2 + Math.sin(a) * rr;
            if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.closePath(); g.fill();
        }
        g.fillStyle = '#6a9a60'; circle(g, 44, 44, 2.5);
      }
    }
  }

  function drawFacade(g, b, fy, face) {
    const x0 = b.x, wd = b.w;
    if (b.mat === 'stone') {
      g.fillStyle = '#857e72'; g.fillRect(x0, fy, wd, face);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x0, fy + face / 2, wd, 1);
      for (let row = 0; row < 2; row++) for (let xx = (row ? 7 : 0); xx < wd; xx += 14) g.fillRect(x0 + xx, fy + row * (face / 2), 1, face / 2);
    } else if (b.mat === 'timber') {
      g.fillStyle = '#d7c8a6'; g.fillRect(x0, fy, wd, face);
      g.fillStyle = '#4a3220';
      g.fillRect(x0, fy, wd, 3); g.fillRect(x0, fy + face - 3, wd, 3);
      for (let xx = 0; xx <= wd; xx += 32) g.fillRect(x0 + Math.min(xx, wd - 3), fy, 3, face);
      g.strokeStyle = '#4a3220'; g.lineWidth = 2; g.beginPath();
      for (let xx = 0; xx + 32 <= wd; xx += 64) { g.moveTo(x0 + xx + 3, fy + face - 3); g.lineTo(x0 + xx + 32, fy + 3); }
      g.stroke();
    } else {
      g.fillStyle = '#6b4a2e'; g.fillRect(x0, fy, wd, face);
      g.fillStyle = 'rgba(0,0,0,0.22)';
      for (let xx = 0; xx < wd; xx += 7) g.fillRect(x0 + xx, fy, 1, face);
    }
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(x0, fy, wd, 3);
    for (const win of b.windows) {
      const wx = win.x;
      g.fillStyle = '#3a2616'; g.fillRect(wx - 7, fy + 4, 14, 10);
      g.fillStyle = '#e2b25a'; g.fillRect(wx - 5, fy + 5.5, 10, 7);
      g.fillStyle = 'rgba(255,240,190,0.5)'; g.fillRect(wx - 5, fy + 5.5, 4, 2);
      g.fillStyle = '#3a2616'; g.fillRect(wx - 0.5, fy + 5, 1, 8);
      g.fillStyle = '#5e3c22'; g.fillRect(wx - 11, fy + 4, 3.5, 10); g.fillRect(wx + 7.5, fy + 4, 3.5, 10);
    }
    if (b.doorSide === 'S') {
      const dx = b.door.x;
      g.fillStyle = '#3a2414'; g.fillRect(dx - 14, fy + 2, 28, face - 2);
      g.fillStyle = '#1a100a'; g.fillRect(dx - 11, fy + 4, 22, face - 4);
      g.fillStyle = '#5a3a20'; for (let k = -1; k <= 1; k++) g.fillRect(dx + k * 7 - 0.5, fy + 5, 1, face - 5);
      g.fillStyle = '#8a8a8a'; g.fillRect(dx - 13, fy + face - 2, 26, 2);
    }
  }

  function drawRoofShape(g, b, rx, ry, rw, rh, r) {
    const base = b.roof || '#7a4a30';
    const light = U.mixHex(base, '#ffffff', 0.16), dark = U.mixHex(base, '#000000', 0.25), line = U.mixHex(base, '#000000', 0.5);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(rx + 4, ry + 5, rw, rh);
    g.save();
    let X = rx, Y = ry, Wd = rw, Hd = rh;
    if (rw < rh) { g.translate(rx + rw / 2, ry + rh / 2); g.rotate(-Math.PI / 2); X = -rh / 2; Y = -rw / 2; Wd = rh; Hd = rw; }
    const mid = Y + Hd / 2;
    g.fillStyle = light; g.fillRect(X, Y, Wd, Hd / 2);
    g.fillStyle = base; g.fillRect(X, mid, Wd, Hd / 2);
    // doku
    if (b.style === 'thatch') {
      for (let yy = Y + 2; yy < Y + Hd; yy += 5) {
        g.strokeStyle = 'rgba(60,40,14,0.35)'; g.lineWidth = 1; g.beginPath();
        for (let xx = X; xx < X + Wd; xx += 2.5 + r() * 2) { g.moveTo(xx, yy); g.lineTo(xx + (r() - 0.5) * 1.5, yy + 5); }
        g.stroke();
        g.strokeStyle = 'rgba(255,235,170,0.22)'; g.beginPath();
        for (let xx = X + 1; xx < X + Wd; xx += 4 + r() * 3) { g.moveTo(xx, yy); g.lineTo(xx, yy + 3); }
        g.stroke();
      }
    } else {
      const step = b.style === 'slate' ? 5 : 6, tick = b.style === 'slate' ? 7 : 10;
      g.strokeStyle = 'rgba(0,0,0,0.32)'; g.lineWidth = 1; g.beginPath();
      let row = 0;
      for (let yy = Y + step; yy < Y + Hd; yy += step, row++) {
        g.moveTo(X, yy); g.lineTo(X + Wd, yy);
        for (let xx = X + (row & 1 ? tick / 2 : 0); xx < X + Wd; xx += tick) { g.moveTo(xx, yy - step); g.lineTo(xx, yy); }
      }
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.07)';
      for (let k = 0; k < (Wd * Hd) / 400; k++) g.fillRect(X + r() * Wd, Y + r() * Hd, tick - 2, step - 2);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      for (let k = 0; k < (Wd * Hd) / 500; k++) g.fillRect(X + r() * Wd, Y + r() * Hd, tick - 2, step - 2);
    }
    // kalça uçları
    const hip = Math.min(Hd / 2, Wd / 2);
    g.fillStyle = 'rgba(0,0,0,0.13)';
    g.beginPath(); g.moveTo(X, Y); g.lineTo(X + hip, mid); g.lineTo(X, Y + Hd); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath(); g.moveTo(X + Wd, Y); g.lineTo(X + Wd - hip, mid); g.lineTo(X + Wd, Y + Hd); g.closePath(); g.fill();
    g.strokeStyle = line; g.lineWidth = 2; g.beginPath();
    g.moveTo(X, Y); g.lineTo(X + hip, mid); g.lineTo(X, Y + Hd);
    g.moveTo(X + Wd, Y); g.lineTo(X + Wd - hip, mid); g.lineTo(X + Wd, Y + Hd);
    g.stroke();
    // mahya
    g.fillStyle = dark; g.fillRect(X + hip - 1, mid - 2.5, Wd - hip * 2 + 2, 5);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(X + hip, mid - 2.5, Wd - hip * 2, 1.5);
    g.strokeStyle = line; g.lineWidth = 2; g.strokeRect(X + 1, Y + 1, Wd - 2, Hd - 2);
    g.restore();
  }

  function makeRoof(b, zoom) {
    const pad = 7, lift = 12, face = 16;
    const sx = b.x - pad, sy = b.y - lift - pad, sw = b.w + pad * 2, sh = b.h + lift + pad + 8;
    const S = Math.min(zoom, 2048 / Math.max(sw, sh));
    b._spriteZ = zoom;
    const c = createCanvas(Math.ceil(sw * S), Math.ceil(sh * S)), g = c.getContext('2d');
    g.scale(S, S); g.translate(-sx, -sy);
    const r = U.rng(b.tx * 131 + b.ty * 7 + 3);
    const fy = b.y + b.h - face;
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(b.x + 3, b.y + b.h, b.w, 5);
    drawFacade(g, b, fy, face);
    let rx = b.x - pad, rw = b.w + pad * 2;
    const ry = b.y - lift - pad, rh = fy - ry;
    if (b.open === 'W') { const cut = TS * 2 + pad; rx += cut; rw -= cut; }
    drawRoofShape(g, b, rx, ry, rw, rh, r);
    if (b.chimney) {
      const cx = rx + rw * 0.74, cy = ry + rh * 0.24;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(cx + 3, cy + 4, 14, 14);
      g.fillStyle = '#6b655c'; g.fillRect(cx, cy, 14, 14);
      g.fillStyle = '#857e72'; g.fillRect(cx, cy, 14, 3);
      g.fillStyle = '#16110e'; g.fillRect(cx + 3.5, cy + 4, 7, 7);
      b.chimneyPos = { x: cx + 7, y: cy + 7 };
    }
    if (b.kind === 'chapel') {
      const tx = rx + rw / 2 - 18, ty = ry + 6, s = 36;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(tx + 5, ty + 6, s, s);
      g.fillStyle = '#7f786c'; g.fillRect(tx, ty, s, s);
      const cx = tx + s / 2, cy = ty + s / 2;
      const tri = (c, ax, ay, bx2, by2) => { g.fillStyle = c; g.beginPath(); g.moveTo(cx, cy); g.lineTo(ax, ay); g.lineTo(bx2, by2); g.closePath(); g.fill(); };
      tri('#6a7486', tx, ty, tx + s, ty); tri('#4a5262', tx + s, ty, tx + s, ty + s); tri('#3c4352', tx, ty + s, tx + s, ty + s); tri('#5a6476', tx, ty, tx, ty + s);
      g.fillStyle = '#e0b54a'; g.fillRect(cx - 1.5, cy - 7, 3, 14); g.fillRect(cx - 5, cy - 3, 10, 3);
    }
    if (b.kind === 'inn' || b.kind === 'smithy') {
      const label = b.kind === 'inn' ? 'KIZIL HAN' : 'DEMİRHANE';
      const bx = b.kind === 'inn' ? b.door.x + 40 : b.x + TS * 2 + 30, by = fy - 6;
      g.strokeStyle = '#2a2a2a'; g.lineWidth = 1; g.beginPath(); g.moveTo(bx - 20, by - 4); g.lineTo(bx - 20, by); g.moveTo(bx + 20, by - 4); g.lineTo(bx + 20, by); g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(bx - 29, by + 2, 60, 15);
      g.fillStyle = '#4a2c16'; g.fillRect(bx - 31, by, 62, 15);
      g.strokeStyle = '#c9a050'; g.strokeRect(bx - 30.5, by + 0.5, 61, 14);
      g.fillStyle = '#f0cf72'; g.font = 'bold 8.5px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(label, bx, by + 8);
    }
    b.sprite = c; b.sx = sx; b.sy = sy; b.sw = sw; b.sh = sh;
  }

  /* ================================================================
     DÜNYA NESNESİ
     ================================================================ */
  function create(seed) {
    const W = CFG.MAP_W, H = CFG.MAP_H;
    const w = {
      seed: (seed >>> 0) || 1, w: W, h: H, T,
      tiles: new Uint8Array(W * H), under: new Uint8Array(W * H), decorAt: new Int16Array(W * H).fill(-1),
      shore: new Uint8Array(W * H), treeVar: new Uint8Array(W * H), treeInner: new Uint8Array(W * H),
      riverYc: new Float32Array(W), riverHw: new Float32Array(W),
      version: 0, buildings: [], decors: [], zones: null, spawns: null, bridges: [],
      flames: [], staticLights: [],
      fireflies: [], fireflyCount: 0,
      cw: Math.ceil(W / CH), ch: Math.ceil(H / CH), chunks: null, dirty: [], _pool: [], _built: 0, _res: 1,
      _frame: 0, _lastVX: -1e9, _lastVY: -1e9, _lastOverlay: 0,

      tileAt(tx, ty) { return (tx < 0 || ty < 0 || tx >= W || ty >= H) ? -1 : this.tiles[(ty | 0) * W + (tx | 0)]; },
      tileAtPx(x, y) { return this.tileAt(Math.floor(x / TS), Math.floor(y / TS)); },
      setTile(tx, ty, t) {
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) return;
        tx |= 0; ty |= 0;
        const i = ty * W + tx;
        if (this.tiles[i] === t) return;
        this.tiles[i] = t;
        this.version++;
        let x0 = tx - 2, y0 = ty - 2, x1 = tx + 2, y1 = ty + 2;
        const di = this.decorAt[i];
        if (di >= 0) { const d = this.decors[di]; if (d) { x0 = Math.min(x0, d.tx - 1); y0 = Math.min(y0, d.ty - 1); x1 = Math.max(x1, d.tx + d.tw); y1 = Math.max(y1, d.ty + d.th); } }
        const q = this.dirty;
        for (let k = q.length - 1; k >= Math.max(0, q.length - 6); k--) {
          const r = q[k];
          if (x0 >= r.x0 && y0 >= r.y0 && x1 <= r.x1 && y1 <= r.y1) return;
        }
        if (q.length < 4000) q.push({ x0, y0, x1, y1 });
      },
      isSolid(tx, ty) { if (tx < 0 || ty < 0 || tx >= W || ty >= H) return true; return SOLID[this.tiles[(ty | 0) * W + (tx | 0)]] === 1; },
      blocksProjectile(tx, ty) { if (tx < 0 || ty < 0 || tx >= W || ty >= H) return true; return BLOCK[this.tiles[(ty | 0) * W + (tx | 0)]] === 1; },
      isWater(tx, ty) { if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false; return this.tiles[(ty | 0) * W + (tx | 0)] === T.WATER; },
      isFlammable(tx, ty) { if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false; return FLAM[this.tiles[(ty | 0) * W + (tx | 0)]] === 1; },
      burnTile(tx, ty) { if (!this.isFlammable(tx, ty)) return false; this.setTile(tx, ty, T.ASH); return true; },
      tileColor(t) { return MINI[t] || '#000000'; },
      isSolidPx(x, y) { return this.isSolid(Math.floor(x / TS), Math.floor(y / TS)); },

      regionAt(x, y) {
        const z = this.zones;
        if (!z) return 'Fısıldayan Vadi';
        if (U.pointInRect(x, y, z.inn)) return 'Kızıl Han';
        if (U.dist2(x, y, this._campC.x, this._campC.y) < (16 * TS) * (16 * TS)) return 'Haydut Kampı';
        if (U.dist2(x, y, this._ruinC.x, this._ruinC.y) < (12 * TS) * (12 * TS)) return 'Kadim Harabeler';
        if (U.pointInRect(x, y, z.town)) return 'Oakhaven Kasabası';
        const tx = U.clamp(Math.floor(x / TS), 0, W - 1), ty = y / TS;
        if (Math.abs(ty - this.riverYc[tx]) < this.riverHw[tx] + 2.5) return 'Gümüşsu Nehri';
        if (y < 95 * TS) return 'Fısıldayan Vadi';
        return 'Oakhaven Çayırları';
      },

      drawGround(ctx, cam) { drawGround(this, ctx, cam); },
      drawDynamic(ctx, cam, game) { drawDynamic(this, ctx, cam, game); },
      drawOverlay(ctx, cam, game) { drawOverlay(this, ctx, cam, game); },
    };
    generate(w);
    w.chunks = new Array(w.cw * w.ch).fill(null);
    return w;
  }

  /* ---------------- Zemin ---------------- */
  /** Önbellek çözünürlüğü: kamera zoom'u (0.05 adımlı), böylece basımlar ≈1:1 olur. */
  function zoomRes(z) { return U.clamp(Math.round((z || 1) * 20) / 20, 0.5, 2); }

  function drawGround(w, ctx, cam) {
    const res = zoomRes(cam.zoom);
    if (res !== w._res) {
      for (let i = 0; i < w.chunks.length; i++) w.chunks[i] = null;
      w._pool.length = 0; w._built = 0; w.dirty.length = 0; w._res = res;
    }
    if (!CANOPY || CANOPY_Z !== res) { CANOPY = makeCanopies(res); CANOPY_Z = res; }
    const vx = cam.x + cam.ox, vy = cam.y + cam.oy;
    const cx0 = U.clamp(Math.floor(vx / CPX), 0, w.cw - 1), cx1 = U.clamp(Math.floor((vx + cam.w) / CPX), 0, w.cw - 1);
    const cy0 = U.clamp(Math.floor(vy / CPX), 0, w.ch - 1), cy1 = U.clamp(Math.floor((vy + cam.h) / CPX), 0, w.ch - 1);
    const jump = Math.abs(vx - w._lastVX) > 360 || Math.abs(vy - w._lastVY) > 360;
    w._lastVX = vx; w._lastVY = vy;
    w._frame++;
    if (w.dirty.length) processDirty(w, 10);
    let built = 0;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      let c = chunkOf(w, cx, cy);
      if (!c && (jump || built < 2)) { c = buildChunk(w, cx, cy); built++; }
      if (c) { c.used = w._frame; ctx.drawImage(c.canvas, cx * CPX, cy * CPX, CPX + 0.75, CPX + 0.75); }
      else { ctx.fillStyle = '#3f6a2e'; ctx.fillRect(cx * CPX, cy * CPX, CPX + 0.75, CPX + 0.75); }
    }
    if (built === 0) {
      // görüş kenarındaki bir parçayı önceden hazırla
      outer:
      for (let cy = Math.max(0, cy0 - 1); cy <= Math.min(w.ch - 1, cy1 + 1); cy++) for (let cx = Math.max(0, cx0 - 1); cx <= Math.min(w.cw - 1, cx1 + 1); cx++) {
        if (!chunkOf(w, cx, cy)) { buildChunk(w, cx, cy).used = w._frame; break outer; }
      }
    }
    if (w._built > maxChunks(w)) evict(w, cx0 - 1, cy0 - 1, cx1 + 1, cy1 + 1);
  }

  /* ---------------- Dinamik süsler ---------------- */
  function drawFlame(ctx, x, y, s, t, ph) {
    const f1 = Math.sin(t * 9 + ph) * 0.5 + 0.5, f2 = Math.sin(t * 13.7 + ph * 2.3) * 0.5 + 0.5;
    const hgt = (10 + f1 * 4) * s, sway = (f2 - 0.5) * 3.5 * s;
    ctx.fillStyle = 'rgba(255,120,30,0.2)';
    ctx.beginPath(); ctx.arc(x, y - hgt * 0.3, (8 + f1 * 2.5) * s, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff5e14';
    ctx.beginPath(); ctx.moveTo(x - 4.2 * s, y);
    ctx.quadraticCurveTo(x - 3.6 * s, y - hgt * 0.6, x + sway, y - hgt);
    ctx.quadraticCurveTo(x + 3.6 * s, y - hgt * 0.6, x + 4.2 * s, y);
    ctx.arc(x, y, 4.2 * s, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#ffb236';
    ctx.beginPath(); ctx.moveTo(x - 2.6 * s, y);
    ctx.quadraticCurveTo(x - 2.2 * s, y - hgt * 0.45, x + sway * 0.7, y - hgt * 0.72);
    ctx.quadraticCurveTo(x + 2.2 * s, y - hgt * 0.45, x + 2.6 * s, y);
    ctx.arc(x, y, 2.6 * s, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#fff1bf';
    ctx.beginPath(); ctx.arc(x, y - 1 * s, 1.5 * s, 0, TAU); ctx.fill();
  }

  function drawDynamic(w, ctx, cam, game) {
    const t = now();
    const dark = (LV.Lighting && LV.Lighting.darkness && game) ? LV.Lighting.darkness(game) : 0;
    const vx = cam.x + cam.ox, vy = cam.y + cam.oy;
    const x0 = vx - 64, y0 = vy - 64, x1 = vx + cam.w + 64, y1 = vy + cam.h + 64;
    const W = w.w, tiles = w.tiles;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    // su parıltısı
    const tx0 = Math.max(0, Math.floor(vx / TS)), tx1 = Math.min(W - 1, Math.floor((vx + cam.w) / TS));
    const ty0 = Math.max(0, Math.floor(vy / TS)), ty1 = Math.min(w.h - 1, Math.floor((vy + cam.h) / TS));
    if (ty1 >= 90 && ty0 <= 112) {
      ctx.fillStyle = '#e4f4ff';
      for (let ty = Math.max(ty0, 90); ty <= Math.min(ty1, 112); ty++) for (let tx = tx0; tx <= tx1; tx++) {
        if (tiles[ty * W + tx] !== T.WATER) continue;
        const h = U.hash2(tx, ty, 991);
        if (h > 0.45) continue;
        const a = Math.sin(t * (1.4 + h * 2) + h * 40);
        if (a < 0.35) continue;
        ctx.globalAlpha = (a - 0.35) * 0.55;
        const ox = ((t * (10 + h * 14) + h * 320) % 30);
        ctx.fillRect(tx * TS + ox, ty * TS + 6 + h * 20, 5 + h * 5, 1.5);
      }
      ctx.globalAlpha = 1;
    }

    // meşaleler
    const sp = w.spawns;
    if (sp && dark > 0.04) {
      const k = U.clamp((dark - 0.04) * 4, 0, 1);
      for (let i = 0; i < sp.torches.length; i++) {
        const p = sp.torches[i];
        if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
        drawFlame(ctx, p.x, p.y - 23, 0.55 + 0.45 * k, t, i * 1.7);
      }
    }
    // ocak/demirhane/mum alevleri
    for (let i = 0; i < w.flames.length; i++) {
      const f = w.flames[i];
      if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
      drawFlame(ctx, f.x, f.y, f.s, t, i * 2.9 + 1);
    }
    // kamp ateşleri
    if (sp) for (let i = 0; i < sp.campfires.length; i++) {
      const p = sp.campfires[i];
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      drawFlame(ctx, p.x - 4, p.y + 3, 1.15, t, i * 3.1);
      drawFlame(ctx, p.x + 4, p.y + 4, 1.0, t * 1.1, i * 3.1 + 2);
      drawFlame(ctx, p.x, p.y + 5, 1.55, t * 0.9, i * 3.1 + 4);
      ctx.fillStyle = '#ffb040';
      for (let k = 0; k < 6; k++) {
        const pp = (t * 0.7 + k / 6 + i * 0.37) % 1;
        ctx.globalAlpha = 1 - pp;
        ctx.fillRect(p.x + Math.sin(k * 2.1 + t * 2.3) * 9 * pp - 1, p.y - 8 - pp * 46, 2, 2);
      }
      ctx.globalAlpha = 1;
    }

    // ateş böcekleri (gece) / kelebekler (gündüz)
    w.fireflyCount = 0;
    const zt = w.zones && w.zones.town;
    if (dark > 0.3) {
      const cell = 192;
      const a0 = Math.floor(vx / cell), a1 = Math.floor((vx + cam.w) / cell), b0 = Math.floor(vy / cell), b1 = Math.floor((vy + cam.h) / cell);
      ctx.globalCompositeOperation = 'lighter';
      for (let cy = b0; cy <= b1; cy++) for (let cx = a0; cx <= a1; cx++) {
        const h = U.hash2(cx, cy, 4242);
        if (h > 0.34) continue;
        const bx = cx * cell + U.hash2(cx, cy, 11) * cell, by = cy * cell + U.hash2(cx, cy, 12) * cell;
        if (zt && U.pointInRect(bx, by, zt)) continue;
        const ph = h * 60;
        const fx = bx + Math.sin(t * 0.7 + ph) * 34 + Math.sin(t * 1.9 + ph * 2) * 8;
        const fy = by + Math.cos(t * 0.53 + ph) * 26;
        const a = U.clamp(Math.sin(t * 2.3 + ph * 3) * 0.6 + 0.5, 0, 1) * U.clamp((dark - 0.3) * 3, 0, 1);
        if (a < 0.05) continue;
        ctx.globalAlpha = a * 0.35; ctx.fillStyle = '#c8ff70'; ctx.beginPath(); ctx.arc(fx, fy, 5, 0, TAU); ctx.fill();
        ctx.globalAlpha = a; ctx.fillStyle = '#f4ffc0'; ctx.fillRect(fx - 1, fy - 1, 2, 2);
        if (w.fireflyCount < 40) {
          let o = w.fireflies[w.fireflyCount];
          if (!o) { o = { x: 0, y: 0, a: 0 }; w.fireflies[w.fireflyCount] = o; }
          o.x = fx; o.y = fy; o.a = a; w.fireflyCount++;
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } else if (dark < 0.08 && vy < 95 * TS) {
      const cell = 256;
      const a0 = Math.floor(vx / cell), a1 = Math.floor((vx + cam.w) / cell), b0 = Math.floor(vy / cell), b1 = Math.floor((vy + cam.h) / cell);
      const BF = ['#f2d24b', '#f4f0e6', '#e88a3a', '#8fb8f0'];
      for (let cy = b0; cy <= b1; cy++) for (let cx = a0; cx <= a1; cx++) {
        const h = U.hash2(cx, cy, 777);
        if (h > 0.14) continue;
        const bx = cx * cell + U.hash2(cx, cy, 21) * cell, by = cy * cell + U.hash2(cx, cy, 22) * cell;
        if (by > 94 * TS) continue;
        const tt = tiles[U.clamp(Math.floor(by / TS), 0, w.h - 1) * W + U.clamp(Math.floor(bx / TS), 0, W - 1)];
        if (tt !== T.GRASS && tt !== T.DRYGRASS) continue;
        const ph = h * 90;
        const fx = bx + Math.sin(t * 0.6 + ph) * 40, fy = by + Math.sin(t * 0.9 + ph * 1.3) * 22 - 6;
        const flap = Math.abs(Math.sin(t * 16 + ph));
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(fx - 2, fy + 12, 4, 2);
        ctx.fillStyle = BF[(h * 1000 | 0) % 4];
        ctx.beginPath(); ctx.ellipse(fx - 2.2 * flap, fy, 2.4 * flap + 0.4, 2, 0, 0, TAU); ctx.ellipse(fx + 2.2 * flap, fy, 2.4 * flap + 0.4, 2, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2a2018'; ctx.fillRect(fx - 0.5, fy - 2, 1, 4);
      }
    }
    ctx.restore();
  }

  /* ---------------- Üst katman ---------------- */
  function drawOverlay(w, ctx, cam, game) {
    const t = now();
    const dt = U.clamp(t - (w._lastOverlay || t), 0, 0.1);
    w._lastOverlay = t;
    const p = game && game.player;
    const body = p ? (p.mount || p) : null;
    const vx = cam.x + cam.ox, vy = cam.y + cam.oy;
    const zr = zoomRes(cam.zoom);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    // çatılar
    const B = w.buildings;
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      const inside = !!body && body.x > b.x + 4 && body.x < b.x + b.w - 4 && body.y > b.y + 4 && body.y < b.y + b.h - 4;
      const target = inside ? 0.12 : 1;
      b._alpha = U.damp(b._alpha, target, 9, dt);
      if (Math.abs(b._alpha - target) < 0.005) b._alpha = target;
      if (b.x + b.w + 20 < vx || b.x - 20 > vx + cam.w || b.y + b.h + 20 < vy || b.y - 40 > vy + cam.h) continue;
      if (!b.sprite || b._spriteZ !== zr) makeRoof(b, zr);
      ctx.globalAlpha = b._alpha;
      ctx.drawImage(b.sprite, b.sx, b.sy, b.sw, b.sh);
      if (b.chimneyPos && b._alpha > 0.4) {
        const c = b.chimneyPos;
        ctx.fillStyle = '#c8c8cc';
        for (let k = 0; k < 4; k++) {
          const pp = (t * 0.28 + k / 4 + b.phase) % 1;
          ctx.globalAlpha = 0.3 * (1 - pp) * b._alpha;
          ctx.beginPath();
          ctx.arc(c.x + pp * 16 + Math.sin(t * 1.3 + k + b.phase * 9) * 3, c.y - pp * 44, 3 + pp * 8, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;

    // ağaç tepeleri
    if (!CANOPY || CANOPY_Z !== zr) { CANOPY = makeCanopies(zr); CANOPY_Z = zr; }
    const W = w.w, tiles = w.tiles;
    const tx0 = Math.max(0, Math.floor(vx / TS) - 2), tx1 = Math.min(W - 1, Math.floor((vx + cam.w) / TS) + 2);
    const ty0 = Math.max(0, Math.floor(vy / TS) - 2), ty1 = Math.min(w.h - 1, Math.floor((vy + cam.h) / TS) + 3);
    const bx = body ? body.x : -1e9, by = body ? body.y : -1e9;
    let curA = 1;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const i = ty * W + tx;
        if (tiles[i] !== T.TREE || w.treeInner[i]) continue;
        const v = w.treeVar[i];
        const hs = U.hash2(tx, ty, 55);
        const sb = hs < 0.33 ? 0 : hs < 0.66 ? 1 : 2;
        const sway = Math.sin(t * 1.1 + tx * 0.7 + ty * 0.31) * 1.6;
        const cx = tx * TS + 16 + sway + (hs - 0.5) * 6, cy = ty * TS + 3;
        const dx = bx - cx, dy = by - (cy + 6);
        const a = dx * dx + dy * dy < 1900 ? 0.38 : 1;
        if (a !== curA) { ctx.globalAlpha = a; curA = a; }
        const spr = CANOPY[v * 3 + sb] || CANOPY[0];
        const sz = spr.width / zr;
        ctx.drawImage(spr, cx - sz / 2, cy - sz / 2, sz, sz);
      }
    }
    ctx.restore();
  }

  LV.World = { create, T };
})();

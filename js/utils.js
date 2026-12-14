/* Ortak yardımcılar: matematik, rastgelelik, gürültü, olay yayıcı, uzamsal ızgara. */
(function () {
  'use strict';
  const TAU = Math.PI * 2;

  const U = {
    TAU,
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    smooth: (t) => t * t * (3 - 2 * t),
    dist: (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay),
    dist2: (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; },
    angle: (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax),
    // [-PI, PI] aralığında en kısa açı farkı (b - a)
    angleDiff: (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; },
    lerpAngle: (a, b, t) => a + U.angleDiff(a, b) * t,
    // Kare-hız-bağımsız yumuşatma: rate = saniyedeki yakınsama katsayısı
    damp: (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt),
    rnd: (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a)),
    rndi: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
    chance: (p) => Math.random() < p,
    choice: (arr) => arr[(Math.random() * arr.length) | 0],
    // Deterministik RNG (mulberry32)
    rng(seed) {
      let s = seed >>> 0;
      const f = function () {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      f.range = (a, b) => a + f() * (b - a);
      f.int = (a, b) => Math.floor(a + f() * (b - a + 1));
      f.pick = (arr) => arr[Math.floor(f() * arr.length)];
      return f;
    },
    // Tamsayı hash -> [0,1)
    hash2(x, y, seed = 0) {
      let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    },
    // Değer gürültüsü [0,1)
    noise2(x, y, seed = 0) {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const a = U.hash2(xi, yi, seed), b = U.hash2(xi + 1, yi, seed);
      const c = U.hash2(xi, yi + 1, seed), d = U.hash2(xi + 1, yi + 1, seed);
      const u = U.smooth(xf), v = U.smooth(yf);
      return U.lerp(U.lerp(a, b, u), U.lerp(c, d, u), v);
    },
    fbm(x, y, seed = 0, oct = 4) {
      let sum = 0, amp = 0.5, f = 1, norm = 0;
      for (let i = 0; i < oct; i++) { sum += U.noise2(x * f, y * f, seed + i * 17) * amp; norm += amp; amp *= 0.5; f *= 2; }
      return sum / norm;
    },
    pointInRect: (x, y, r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h,
    rgba: (r, g, b, a) => `rgba(${r | 0},${g | 0},${b | 0},${a})`,
    // '#rrggbb' karışımı
    mixHex(h1, h2, t) {
      const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
      const r = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * t);
      const g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * t);
      const bl = (a & 255) + (((b & 255) - (a & 255)) * t);
      return '#' + ((1 << 24) | ((r | 0) << 16) | ((g | 0) << 8) | (bl | 0)).toString(16).slice(1);
    },
  };

  /* Basit olay yayıcı */
  class Events {
    constructor() { this.map = Object.create(null); }
    on(name, fn) { (this.map[name] || (this.map[name] = [])).push(fn); return fn; }
    off(name, fn) { const l = this.map[name]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
    emit(name, data) {
      const l = this.map[name]; if (!l) return;
      for (let i = 0; i < l.length; i++) {
        try { l[i](data); } catch (err) { console.error('[olay:' + name + ']', err); }
      }
    }
  }

  /* Tekdüze uzamsal ızgara — her adımda yeniden kurulur. */
  class SpatialGrid {
    constructor(worldW, worldH, cell = 128) {
      this.cell = cell;
      this.cols = Math.ceil(worldW / cell);
      this.rows = Math.ceil(worldH / cell);
      this.cells = new Array(this.cols * this.rows);
      for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
      this.used = [];
      this.stamp = 0;
    }
    clear() { for (let i = 0; i < this.used.length; i++) this.cells[this.used[i]].length = 0; this.used.length = 0; }
    insert(e) {
      const c = this.cell;
      const x0 = U.clamp(Math.floor((e.x - e.r) / c), 0, this.cols - 1), x1 = U.clamp(Math.floor((e.x + e.r) / c), 0, this.cols - 1);
      const y0 = U.clamp(Math.floor((e.y - e.r) / c), 0, this.rows - 1), y1 = U.clamp(Math.floor((e.y + e.r) / c), 0, this.rows - 1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * this.cols + x, cl = this.cells[i];
        if (cl.length === 0) this.used.push(i);
        cl.push(e);
      }
    }
    /* (x,y) merkezli r yarıçaplı daireye kabaca değen varlıkları out dizisine yazar (tekrarsız). */
    query(x, y, r, out = []) {
      out.length = 0;
      const c = this.cell, st = ++this.stamp;
      const x0 = U.clamp(Math.floor((x - r) / c), 0, this.cols - 1), x1 = U.clamp(Math.floor((x + r) / c), 0, this.cols - 1);
      const y0 = U.clamp(Math.floor((y - r) / c), 0, this.rows - 1), y1 = U.clamp(Math.floor((y + r) / c), 0, this.rows - 1);
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
        const cl = this.cells[gy * this.cols + gx];
        for (let k = 0; k < cl.length; k++) {
          const e = cl[k];
          if (e._qs === st) continue;
          e._qs = st;
          const rr = r + e.r, dx = e.x - x, dy = e.y - y;
          if (dx * dx + dy * dy <= rr * rr) out.push(e);
        }
      }
      return out;
    }
  }

  LV.U = U;
  LV.Events = Events;
  LV.SpatialGrid = SpatialGrid;
})();

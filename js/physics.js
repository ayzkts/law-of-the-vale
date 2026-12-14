/* Paylaşılan fizik: karo çarpışması, varlık ayrıştırması, görüş hattı, uzamsal sorgu. */
(function () {
  'use strict';
  const T = () => LV.CFG.TILE;
  const tmp = [];

  function blocked(world, tx, ty, mode) {
    if (mode === 'none') return false;
    if (mode === 'fly') return world.blocksProjectile(tx, ty);
    return world.isSolid(tx, ty);
  }

  /** Daireyi katı karolardan dışarı iter. {hit, nx, ny} döner. */
  function resolveTiles(world, e) {
    const ts = T();
    let hit = false, nx = 0, ny = 0;
    const tx0 = Math.floor((e.x - e.r) / ts), tx1 = Math.floor((e.x + e.r) / ts);
    const ty0 = Math.floor((e.y - e.r) / ts), ty1 = Math.floor((e.y + e.r) / ts);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!blocked(world, tx, ty, e.collideMode)) continue;
        const rx = tx * ts, ry = ty * ts;
        const cx = Math.max(rx, Math.min(e.x, rx + ts));
        const cy = Math.max(ry, Math.min(e.y, ry + ts));
        let dx = e.x - cx, dy = e.y - cy;
        let d2 = dx * dx + dy * dy;
        if (d2 >= e.r * e.r) continue;
        let d = Math.sqrt(d2);
        if (d < 0.0001) {
          // merkez karonun içinde: en yakın kenardan dışarı it
          const l = e.x - rx, r = rx + ts - e.x, t = e.y - ry, b = ry + ts - e.y;
          const m = Math.min(l, r, t, b);
          if (m === l) { dx = -1; dy = 0; d = -l; } else if (m === r) { dx = 1; dy = 0; d = -r; }
          else if (m === t) { dx = 0; dy = -1; d = -t; } else { dx = 0; dy = 1; d = -b; }
          const push = e.r - d;
          e.x += dx * push; e.y += dy * push;
          nx += dx; ny += dy; hit = true;
          continue;
        }
        dx /= d; dy /= d;
        const push = e.r - d;
        e.x += dx * push; e.y += dy * push;
        nx += dx; ny += dy; hit = true;
      }
    }
    return { hit, nx, ny };
  }

  const Physics = {
    /**
     * Hızı uygular, karo çarpışmasını çözer. Hızlı nesneler için alt adımlar.
     * Duvara çarpınca normal yönündeki hız bileşenini (bounce katsayısıyla) yansıtır.
     * Dönüş: {hitWall, nx, ny, impactSpeed}
     */
    move(game, e, dt, bounce = 0) {
      const world = game.world;
      const sp = Math.hypot(e.vx, e.vy);
      const steps = Math.max(1, Math.ceil((sp * dt) / Math.max(4, e.r * 0.6)));
      const sdt = dt / steps;
      let hitWall = false, nx = 0, ny = 0, impactSpeed = 0;
      for (let i = 0; i < steps; i++) {
        e.x += e.vx * sdt; e.y += e.vy * sdt;
        if (e.collideMode === 'none') continue;
        const res = resolveTiles(world, e);
        if (res.hit) {
          const l = Math.hypot(res.nx, res.ny) || 1;
          const nnx = res.nx / l, nny = res.ny / l;
          const vn = e.vx * nnx + e.vy * nny;
          if (vn < 0) {
            impactSpeed = Math.max(impactSpeed, -vn);
            e.vx -= (1 + bounce) * vn * nnx;
            e.vy -= (1 + bounce) * vn * nny;
          }
          hitWall = true; nx = nnx; ny = nny;
        }
      }
      // dünya sınırları
      const W = world.w * T(), H = world.h * T();
      if (e.x < e.r) { e.x = e.r; e.vx = Math.abs(e.vx) * bounce; hitWall = true; }
      if (e.y < e.r) { e.y = e.r; e.vy = Math.abs(e.vy) * bounce; hitWall = true; }
      if (e.x > W - e.r) { e.x = W - e.r; e.vx = -Math.abs(e.vx) * bounce; hitWall = true; }
      if (e.y > H - e.r) { e.y = H - e.r; e.vy = -Math.abs(e.vy) * bounce; hitWall = true; }
      return { hitWall, nx, ny, impactSpeed };
    },

    /** Sürtünme (e.friction) + move. Basit nesneler için. */
    integrate(game, e, dt, bounce = 0.2) {
      const k = Math.exp(-e.friction * dt);
      e.vx *= k; e.vy *= k;
      if (Math.abs(e.vx) < 0.5) e.vx = 0;
      if (Math.abs(e.vy) < 0.5) e.vy = 0;
      if (e.vx === 0 && e.vy === 0) return { hitWall: false, nx: 0, ny: 0, impactSpeed: 0 };
      return Physics.move(game, e, dt, bounce);
    },

    /** Bir varlığa anlık itki uygular (kütleye göre). */
    impulse(e, ix, iy) {
      if (e.static) return;
      const m = e.mass || 1;
      e.vx += ix / m; e.vy += iy / m;
    },

    /** Katı varlıkları birbirinden ayırır. main.js her adımda, ızgara kurulduktan sonra çağırır.
        Çarpışmada a.onCollide?.(game, b, relSpeed) ve b.onCollide?.(game, a, relSpeed) çağrılır. */
    separate(game) {
      const list = game.entities;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (!a.solid || a.dead || a.lifted || a.remove) continue;
        game.grid.query(a.x, a.y, a.r + 24, tmp);
        for (let k = 0; k < tmp.length; k++) {
          const b = tmp[k];
          if (b.id <= a.id || !b.solid || b.dead || b.lifted || b.remove) continue;
          if (a.static && b.static) continue;
          if (a.rider === b || b.rider === a) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const rr = a.r + b.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          let d = Math.sqrt(d2);
          let nx, ny;
          if (d < 0.001) { nx = 1; ny = 0; d = 0; } else { nx = dx / d; ny = dy / d; }
          const overlap = rr - d;
          const ia = a.static ? 0 : 1 / (a.mass || 1), ib = b.static ? 0 : 1 / (b.mass || 1);
          const sum = ia + ib || 1;
          a.x -= nx * overlap * (ia / sum); a.y -= ny * overlap * (ia / sum);
          b.x += nx * overlap * (ib / sum); b.y += ny * overlap * (ib / sum);
          // yaklaşma hızı
          const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const j = -(1.15) * vn / sum;   // hafif esnek
            a.vx -= j * nx * ia; a.vy -= j * ny * ia;
            b.vx += j * nx * ib; b.vy += j * ny * ib;
            const rel = -vn;
            if (a.onCollide) a.onCollide(game, b, rel);
            if (b.onCollide) b.onCollide(game, a, rel);
          }
        }
      }
    },

    /** Görüş hattı: duvar/ağaç gibi mermi-engelleyen karolar görüşü keser. */
    los(game, x0, y0, x1, y1) {
      const world = game.world, ts = T();
      const d = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.ceil(d / (ts * 0.5));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const tx = Math.floor((x0 + (x1 - x0) * t) / ts), ty = Math.floor((y0 + (y1 - y0) * t) / ts);
        if (world.blocksProjectile(tx, ty)) return false;
      }
      return true;
    },

    /** Izgara sorgusu + isteğe bağlı filtre. Yeni dizi döner (güvenle saklanabilir). */
    queryCircle(game, x, y, r, filter) {
      const out = [];
      game.grid.query(x, y, r, tmp);
      for (let i = 0; i < tmp.length; i++) {
        const e = tmp[i];
        if (e.remove) continue;
        if (!filter || filter(e)) out.push(e);
      }
      return out;
    },

    /** En yakın varlık (filtreye uyan), yoksa null. */
    nearest(game, x, y, r, filter) {
      let best = null, bd = Infinity;
      game.grid.query(x, y, r, tmp);
      for (let i = 0; i < tmp.length; i++) {
        const e = tmp[i];
        if (e.remove || (filter && !filter(e))) continue;
        const d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
        if (d < bd) { bd = d; best = e; }
      }
      return best;
    },
  };

  LV.Physics = Physics;
})();

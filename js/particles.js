/* Havuzlu parçacık sistemi + yüzen metinler (hasar sayıları vb.). */
(function () {
  'use strict';
  const MAX = 1600;

  function make() {
    return { alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 2, size1: 0, color: '#fff', drag: 2, gravity: 0, glow: false, shape: 0 };
  }

  const Particles = {
    init(game) {
      const pool = new Array(MAX);
      for (let i = 0; i < MAX; i++) pool[i] = make();
      game.particles = { pool, cursor: 0, count: 0, texts: [] };
    },

    /**
     * o: {x,y, z?, vx?,vy?, vz?, life=0.6, size=3, size1? (bitiş boyutu, vars. 0),
     *     color='#fff', drag=2, gravity=0 (vz için, +aşağı), glow=false (additive), shape: 0=daire 1=kare}
     */
    spawn(game, o) {
      const P = game.particles;
      let p = null;
      for (let n = 0; n < MAX; n++) {
        const c = P.pool[P.cursor];
        P.cursor = (P.cursor + 1) % MAX;
        if (!c.alive) { p = c; break; }
      }
      if (!p) { p = P.pool[P.cursor]; P.cursor = (P.cursor + 1) % MAX; }
      p.alive = true;
      p.x = o.x; p.y = o.y; p.z = o.z || 0;
      p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
      p.life = p.max = o.life || 0.6;
      p.size = o.size ?? 3; p.size1 = o.size1 ?? 0;
      p.color = o.color || '#fff';
      p.drag = o.drag ?? 2; p.gravity = o.gravity || 0;
      p.glow = !!o.glow; p.shape = o.shape || 0;
      return p;
    },

    /** n parçacık; o.speed (vars. 120) rastgele yönlerde, o.spread açı aralığı, o.angle merkez açı */
    burst(game, x, y, n, o = {}) {
      const sp = o.speed ?? 120, ang = o.angle ?? 0, spread = o.spread ?? Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = ang + (Math.random() - 0.5) * spread;
        const s = sp * (0.35 + Math.random() * 0.65);
        Particles.spawn(game, Object.assign({}, o, {
          x: x + (Math.random() - 0.5) * (o.jitter || 0),
          y: y + (Math.random() - 0.5) * (o.jitter || 0),
          vx: Math.cos(a) * s, vy: Math.sin(a) * s,
          life: (o.life || 0.6) * (0.6 + Math.random() * 0.6),
        }));
      }
    },

    /** Yüzen metin (dünya koordinatı) */
    text(game, x, y, str, color = '#fff', size = 15) {
      const T = game.particles.texts;
      if (T.length > 60) T.shift();
      T.push({ x: x + (Math.random() - 0.5) * 10, y, str: String(str), color, size, t: 0, max: 0.95 });
    },

    update(game, dt) {
      const P = game.particles;
      let count = 0;
      for (let i = 0; i < MAX; i++) {
        const p = P.pool[i];
        if (!p.alive) continue;
        p.life -= dt;
        if (p.life <= 0) { p.alive = false; continue; }
        const k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy *= k;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.gravity) {
          p.vz -= p.gravity * dt;
          p.z += p.vz * dt;
          if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.6; p.vy *= 0.6; }
        } else if (p.vz) {
          p.z += p.vz * dt;
        }
        count++;
      }
      P.count = count;
      const T = P.texts;
      for (let i = T.length - 1; i >= 0; i--) { T[i].t += dt; if (T[i].t >= T[i].max) T.splice(i, 1); }
    },

    /** Dünya uzayında çizer (kamera dönüşümü uygulanmış ctx). cam: {x,y,w,h} kırpma için */
    draw(ctx, game) {
      const P = game.particles, cam = game.camera;
      const x0 = cam.x - 40, y0 = cam.y - 40, x1 = cam.x + cam.w + 40, y1 = cam.y + cam.h + 40;
      // önce normal, sonra parlayan (additive) parçacıklar
      for (let pass = 0; pass < 2; pass++) {
        if (pass === 1) ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < MAX; i++) {
          const p = P.pool[i];
          if (!p.alive || p.glow !== (pass === 1)) continue;
          if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
          const t = p.life / p.max;
          const s = p.size1 + (p.size - p.size1) * t;
          if (s <= 0.2) continue;
          ctx.globalAlpha = Math.min(1, t * 1.6);
          ctx.fillStyle = p.color;
          if (p.shape === 1) ctx.fillRect(p.x - s, p.y - p.z - s, s * 2, s * 2);
          else { ctx.beginPath(); ctx.arc(p.x, p.y - p.z, s, 0, Math.PI * 2); ctx.fill(); }
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },

    /** Yüzen metinler — ışıklandırmadan SONRA çizilir ki gece de okunsun. */
    drawTexts(ctx, game) {
      const T = game.particles.texts;
      if (!T.length) return;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const t of T) {
        const k = t.t / t.max;
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.font = `bold ${t.size}px Georgia, serif`;
        const y = t.y - 18 - k * 34;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(t.str, t.x, y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.str, t.x, y);
      }
      ctx.globalAlpha = 1;
    },
  };

  LV.Particles = Particles;
})();

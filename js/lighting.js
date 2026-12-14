/* Vadi'nin Yasası — Işıklandırma (LV.Lighting)
   Gece-gündüz döngüsü + yarı çözünürlüklü karanlık maskesi ('destination-out' ile ışık delikleri)
   + renkli sıcak hale ('lighter') + şafak/alacakaranlık renk tonu. */
(function () {
  'use strict';
  const U = LV.U, CFG = LV.CFG;
  const NIGHT = 0.82;          // gece karanlığı
  const MAXL = 90;             // kare başına en fazla ışık
  const TAU = Math.PI * 2;

  // Havuzlu ışık kayıtları (sıcak döngüde tahsis yok)
  const pool = [];
  for (let i = 0; i < MAXL; i++) pool.push({ x: 0, y: 0, radius: 0, r: 255, g: 255, b: 255, intensity: 0, flicker: 0, glow: 1, _ie: 0, _sx: 0, _sy: 0, _rx: 0, _ry: 0 });
  let count = 0;
  const ext = [];              // Elements.collectLights çıktısı

  let lc = null, lctx = null;  // karanlık maskesi + renkli hale (yarı çözünürlük)
  let white = null;
  const colorSprites = new Map();

  // kare başına görünürlük/ölçek bilgileri
  const V = { x0: 0, y0: 0, x1: 0, y1: 0, camx: 0, camy: 0, zoom: 1, sx: 0.5, sy: 0.5 };

  function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  function makeWhite() {
    const c = mk(128, 128), g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.3, 'rgba(255,255,255,0.88)');
    gr.addColorStop(0.62, 'rgba(255,255,255,0.4)');
    gr.addColorStop(0.85, 'rgba(255,255,255,0.1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return c;
  }

  function colorSprite(r, g, b) {
    // 16'lık adımlara kuantize ederek önbellek boyutunu sınırla
    const qr = (r >> 4) << 4, qg = (g >> 4) << 4, qb = (b >> 4) << 4;
    const key = (qr << 16) | (qg << 8) | qb;
    let c = colorSprites.get(key);
    if (c) return c;
    c = mk(96, 96);
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(48, 48, 0, 48, 48, 48);
    gr.addColorStop(0, 'rgba(' + qr + ',' + qg + ',' + qb + ',0.9)');
    gr.addColorStop(0.4, 'rgba(' + qr + ',' + qg + ',' + qb + ',0.38)');
    gr.addColorStop(1, 'rgba(' + qr + ',' + qg + ',' + qb + ',0)');
    x.fillStyle = gr; x.fillRect(0, 0, 96, 96);
    if (colorSprites.size > 64) colorSprites.clear();
    colorSprites.set(key, c);
    return c;
  }

  function hoursOf(game) { return game && game.time ? game.time.hours : CFG.START_HOUR; }

  function darkAt(h) {
    if (h < 5 || h >= 20.5) return NIGHT;
    if (h < 7) return NIGHT * (1 - U.smooth((h - 5) / 2));
    if (h < 18) return 0;
    return NIGHT * U.smooth((h - 18) / 2.5);
  }

  function push(x, y, radius, r, g, b, intensity, flicker, glow) {
    if (count >= MAXL || !(intensity > 0.01) || !(radius > 0)) return;
    if (x + radius < V.x0 || x - radius > V.x1 || y + radius < V.y0 || y - radius > V.y1) return;
    const L = pool[count++];
    L.x = x; L.y = y; L.radius = radius; L.r = r; L.g = g; L.b = b;
    L.intensity = intensity; L.flicker = flicker || 0; L.glow = glow === undefined ? 1 : glow;
  }

  function collect(game, d) {
    count = 0;
    const w = game.world, vis = U.clamp((d / NIGHT) * 1.15, 0, 1);
    const p = game.player;

    // 1) oyuncu feneri (her zaman öncelikli)
    if (p && !p.dead && d > 0.12) {
      const body = p.mount || p;
      push(body.x, body.y - 4, 170, 255, 196, 130, 0.88 * U.clamp((d - 0.12) * 2.2, 0, 1), 0.22, 0.8);
    }
    // 2) ışık taşıyan varlıklar (büyüler, dikilitaşlar, yanan nesneler…)
    const list = game.entities;
    if (list) for (let i = 0; i < list.length; i++) {
      const e = list[i], l = e.light;
      if (!l || e.remove) continue;
      const c = Array.isArray(l.color) ? l.color : null;
      push(e.x, e.y - (e.z || 0), l.radius || 80, c ? c[0] : 255, c ? c[1] : 200, c ? c[2] : 140, (l.intensity === undefined ? 1 : l.intensity), l.flicker || 0, 1);
    }
    // 3) elementler (ateş hücreleri, ateş topları, patlamalar)
    if (LV.Elements && LV.Elements.collectLights) {
      ext.length = 0;
      try { LV.Elements.collectLights(game, ext); } catch (err) { ext.length = 0; }
      for (let i = 0; i < ext.length; i++) {
        const l = ext[i];
        if (!l) continue;
        const c = Array.isArray(l.color) ? l.color : null;
        push(l.x, l.y, l.radius || 90, c ? c[0] : 255, c ? c[1] : 140, c ? c[2] : 60, l.intensity === undefined ? 1 : l.intensity, l.flicker === undefined ? 0.4 : l.flicker, 1);
      }
    }
    if (!w) return vis;
    const sp = w.spawns;
    // 4) kamp ateşleri
    if (sp && sp.campfires) for (let i = 0; i < sp.campfires.length; i++) {
      const c = sp.campfires[i]; push(c.x, c.y, 300, 255, 140, 60, 1, 0.5, 1);
    }
    // 5) meşaleler (gece yanar)
    if (sp && sp.torches && d > 0.04) {
      const k = U.clamp((d - 0.04) * 3, 0, 1);
      for (let i = 0; i < sp.torches.length; i++) { const t = sp.torches[i]; push(t.x, t.y - 22, 215, 255, 168, 88, 0.95 * k, 0.35, 0.9); }
    }
    // 6) pencere, ocak, demirhane, mumlar
    if (w.staticLights) for (let i = 0; i < w.staticLights.length; i++) {
      const s = w.staticLights[i], c = s.color;
      push(s.x, s.y, s.radius, c[0], c[1], c[2], s.intensity, s.flicker, 0.7);
    }
    // 7) ateş böcekleri
    if (w.fireflies) for (let i = 0; i < w.fireflyCount; i++) {
      const f = w.fireflies[i]; push(f.x, f.y, 30, 200, 255, 120, 0.75 * f.a, 0, 0.6);
    }
    return vis;
  }

  function tint(h) {
    // şafak: pembe-turuncu, alacakaranlık: turuncu → mor
    if (h >= 4.5 && h < 7.5) {
      const a = 0.13 * Math.sin((Math.PI * (h - 4.5)) / 3);
      return a > 0.003 ? 'rgba(255,148,110,' + a.toFixed(3) + ')' : null;
    }
    if (h >= 17.3 && h < 21) {
      const p = (h - 17.3) / 3.7, a = 0.17 * Math.sin(Math.PI * p);
      if (a <= 0.003) return null;
      const r = U.lerp(255, 118, p) | 0, g = U.lerp(122, 60, p) | 0, b = U.lerp(60, 160, p) | 0;
      return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
    }
    return null;
  }

  const Lighting = {
    init(game) {
      game.time = { hours: CFG.START_HOUR, day: 1 };
    },

    update(game, dt) {
      const t = game.time || (game.time = { hours: CFG.START_HOUR, day: 1 });
      t.hours += (dt * 24) / CFG.DAY_LENGTH;
      while (t.hours >= 24) { t.hours -= 24; t.day++; }
      while (t.hours < 0) { t.hours += 24; t.day = Math.max(1, t.day - 1); }
      if (LV.Weather) LV.Weather.update(game, dt);   // P4.12 hava durumu
    },

    darkness(game) { return darkAt(hoursOf(game)); },
    isNight(game) { return darkAt(hoursOf(game)) > 0.45; },

    timeString(game) {
      const h = hoursOf(game);
      const hh = Math.floor(h) % 24, mm = Math.floor((h - Math.floor(h)) * 60);
      return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    },

    phaseName(game) {
      const h = hoursOf(game);
      if (h >= 5 && h < 7) return 'Şafak';
      if (h >= 7 && h < 18) return 'Gündüz';
      if (h >= 18 && h < 20.5) return 'Alacakaranlık';
      return 'Gece';
    },

    /** Ekran uzayında çağrılır (ctx dönüşümü birim). */
    render(ctx, game) {
      if (!game || !game.camera) return;
      const cv = ctx.canvas, W = cv.width, H = cv.height;
      if (!W || !H) return;
      const h = hoursOf(game), d = darkAt(h), tintStr = tint(h);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      if (d > 0.01) {
        const lw = Math.max(1, Math.ceil(W / 2)), lh = Math.max(1, Math.ceil(H / 2));
        if (!lc || lc.width !== lw || lc.height !== lh) { lc = mk(lw, lh); lctx = lc.getContext('2d'); }
        if (!white) white = makeWhite();
        const cam = game.camera, z = cam.zoom || 1;
        V.camx = cam.x + (cam.ox || 0); V.camy = cam.y + (cam.oy || 0); V.zoom = z;
        V.x0 = V.camx; V.y0 = V.camy; V.x1 = V.camx + W / z; V.y1 = V.camy + H / z;
        V.sx = (z * lw) / W; V.sy = (z * lh) / H;
        const vis = collect(game, d);
        const t = game.t || 0;

        // ortam rengi: gece laciverti, geçişlerde moru andıran alacakaranlık
        const m = U.clamp(1 - d / NIGHT, 0, 1);
        const ar = U.lerp(6, 40, m) | 0, ag = U.lerp(10, 22, m) | 0, ab = U.lerp(30, 58, m) | 0;
        // 1) ortam karanlığı ('copy' = temizle + doldur tek geçişte)
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.globalAlpha = 1;
        lctx.globalCompositeOperation = 'copy';
        lctx.fillStyle = 'rgba(' + ar + ',' + ag + ',' + ab + ',' + d.toFixed(3) + ')';
        lctx.fillRect(0, 0, lw, lh);

        // 2) ışık delikleri
        lctx.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < count; i++) {
          const L = pool[i];
          const ph = L.x * 0.017 + L.y * 0.031;
          const fl = L.flicker > 0 ? 1 - L.flicker * 0.55 * (0.5 + 0.5 * Math.sin(t * 11 + ph) * Math.sin(t * 6.3 + ph * 1.7)) : 1;
          const ie = L.intensity * fl * vis;
          L._ie = ie;
          if (ie <= 0.01) continue;
          const rr = L.radius * (0.94 + 0.06 * fl);
          const rx = rr * V.sx, ry = rr * V.sy;
          L._sx = (L.x - V.camx) * V.sx; L._sy = (L.y - V.camy) * V.sy; L._rx = rx; L._ry = ry;
          lctx.globalAlpha = ie > 1 ? 1 : ie;
          lctx.drawImage(white, L._sx - rx, L._sy - ry, rx * 2, ry * 2);
        }
        // 3) renkli sıcak hale ('lighter', renk başına önbellekli sprite) — aynı maske üzerinde
        lctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < count; i++) {
          const L = pool[i];
          if (L._ie <= 0.01 || L.glow <= 0) continue;
          const gx = L._rx * 0.72, gy = L._ry * 0.72;
          lctx.globalAlpha = U.clamp(L._ie * 0.3 * L.glow, 0, 1);
          lctx.drawImage(colorSprite(L.r, L.g, L.b), L._sx - gx, L._sy - gy, gx * 2, gy * 2);
        }
        lctx.globalAlpha = 1; lctx.globalCompositeOperation = 'source-over';

        // 4) ana tuvale tek tam ekran basım
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(lc, 0, 0, lw, lh, 0, 0, W, H);
      } else {
        count = 0;
      }

      if (tintStr) { ctx.fillStyle = tintStr; ctx.fillRect(0, 0, W, H); }
      if (LV.Weather) LV.Weather.render(ctx, game, W, H);   // P4.12: bulut kararması, yağmur, şimşek
      ctx.restore();
    },

    /** Hata ayıklama: son karede çizilen ışık sayısı */
    lightCount() { return count; },
  };

  LV.Lighting = Lighting;
})();

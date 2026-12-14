/* Hava durumu (LV.Weather, P4.12/1): açık → bulutlu → yağmur → fırtına. Kayıt bölümü 'weather' (order 44).
   Quests.init → Weather.init; Lighting.update → Weather.update; Lighting.render (karanlıktan sonra) → Weather.render.
   Değerler (cloud, rain, wind) hedefe üstel yaklaşır: geçişler ~30 sn sürer, ani değişim yok.
   Ateş etkisi elements.js'te `wet(game)` ile: karo ateşi daha az yayılır ve çabuk söner, canlıların yanması kısalır.
   Yanıcı nesneler (bulmaca mangalı, diken, barikat, fıçı) ve tutuşma etkilenmez → bulmaca/görev/gizli alan kilitlenmez. */
(function () {
  'use strict';
  const STATES = {
    clear: { cloud: 0, rain: 0, wind: 0.2, hours: [4, 8] },
    cloudy: { cloud: 0.6, rain: 0, wind: 0.45, hours: [2, 5] },
    rain: { cloud: 0.85, rain: 0.6, wind: 0.55, hours: [2, 4] },
    storm: { cloud: 1, rain: 1, wind: 1, hours: [1, 2.5] },
  };
  const NEXT = {   // [durum, ağırlık]
    clear: [['clear', 0.35], ['cloudy', 0.65]],
    cloudy: [['clear', 0.35], ['rain', 0.45], ['cloudy', 0.2]],
    rain: [['cloudy', 0.5], ['storm', 0.25], ['rain', 0.25]],
    storm: [['rain', 1]],
  };
  const TAU_S = 10;          // yaklaşma sabiti (gerçek sn) → ~%95 için ~30 sn
  const MAX_DROPS = 170;     // ekran başına en çok çizgi (tek path, tek stroke)
  const DIM = { cloud: 0.12, rain: 0.1 };   // gündüz kararması (toplam ≤ 0.22)
  const U = LV.U;
  const clock = { t: 0, flash: 0, nextFlash: 8 };

  function W(game) { return game && game.weather; }
  function absH(game) { const t = game.time; return t ? (t.day - 1) * 24 + t.hours : 0; }
  function fresh(game) { return { state: 'clear', cloud: 0, rain: 0, wind: STATES.clear.wind, nextAt: absH(game) + 5 }; }
  function pick(state) {
    let r = Math.random();
    for (const [s, w] of NEXT[state]) { if ((r -= w) <= 0) return s; }
    return NEXT[state][0][0];
  }
  function schedule(game, w, s) {
    const h = STATES[s].hours;
    w.state = s; w.nextAt = absH(game) + h[0] + Math.random() * (h[1] - h[0]);
  }
  function toast(game, text) { if (game.events) game.events.emit('toast', { text, kind: 'info' }); }
  const SAY = { rain: 'Bulutlar ağırlaştı; yağmur başlıyor.', storm: 'Gök gürlüyor. Fırtına yaklaşıyor.', clear: 'Gökyüzü açıldı.' };

  const Weather = {
    STATES, MAX_DROPS,
    init(game) {
      game.weather = fresh(game);
      if (LV.Save && LV.Save.register) LV.Save.register('weather', {
        save: (g) => { const w = W(g); return { state: w.state, cloud: +w.cloud.toFixed(3), rain: +w.rain.toFixed(3), wind: +w.wind.toFixed(3), left: +(w.nextAt - absH(g)).toFixed(2) }; },
        load: (g, d) => {
          const w = fresh(g);
          if (d && STATES[d.state]) {
            w.state = d.state;
            for (const k of ['cloud', 'rain', 'wind']) if (typeof d[k] === 'number') w[k] = U.clamp(d[k], 0, 1);
            w.nextAt = absH(g) + U.clamp(+d.left || 1, 0.1, 12);
          }
          g.weather = w;
        },
      }, 44);
    },
    update(game, dt) {
      const w = W(game);
      if (!w || !(dt > 0)) return;
      if (absH(game) >= w.nextAt) {
        const prev = w.state, s = pick(prev);
        schedule(game, w, s);
        if (s !== prev && SAY[s] && game.state === 'play') toast(game, SAY[s]);
      }
      const T = STATES[w.state], k = 1 - Math.exp(-dt / TAU_S);
      w.cloud += (T.cloud - w.cloud) * k;
      w.rain += (T.rain - w.rain) * k;
      w.wind += (T.wind - w.wind) * k;
      clock.t += dt;
      if (clock.flash > 0) clock.flash = Math.max(0, clock.flash - dt * 3);
      if (w.rain > 0.75 && w.state === 'storm') {
        if ((clock.nextFlash -= dt) <= 0) { clock.flash = 1; clock.nextFlash = 7 + Math.random() * 12; if (LV.Audio && LV.Audio.play) LV.Audio.play('explode', { volume: 0.12 }); }
      }
    },
    /** Ekran uzayı; Lighting.render içinden, ctx dönüşümü birim. */
    render(ctx, game, Wd, Hd) {
      const w = W(game);
      // duraklat/diyalog/ölüm: update durur ama çizim sürer → şimşek parlaması ekranda donmasın, gerçek zamanla söner (final D7)
      const now = performance.now();
      if (clock.flash > 0 && game.state !== 'play' && clock.rt) clock.flash = Math.max(0, clock.flash - Math.min(0.1, (now - clock.rt) / 1000) * 3);
      clock.rt = now;
      if (!w || (w.cloud < 0.02 && w.rain < 0.02 && clock.flash <= 0)) return;
      const day = 1 - (LV.Lighting ? U.clamp(LV.Lighting.darkness(game) / 0.6, 0, 1) : 0);
      const dim = (DIM.cloud * w.cloud + DIM.rain * w.rain) * (0.4 + 0.6 * day);
      if (dim > 0.005) { ctx.fillStyle = 'rgba(46,54,66,' + dim.toFixed(3) + ')'; ctx.fillRect(0, 0, Wd, Hd); }
      if (w.rain > 0.03) {
        const n = Math.min(MAX_DROPS, Math.round(MAX_DROPS * w.rain * Math.min(1, (Wd * Hd) / (1600 * 900))));
        const slant = 0.18 + 0.35 * w.wind, len = 14 + 10 * w.rain, sp = 900 + 300 * w.rain, t = clock.t;
        const cam = game.camera || { x: 0, y: 0 };
        ctx.strokeStyle = 'rgba(200,214,232,' + (0.22 + 0.23 * w.rain).toFixed(3) + ')';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const hx = ((i * 7919) % 1000) / 1000, hy = ((i * 104729) % 1000) / 1000, hs = 0.75 + ((i * 31) % 10) / 40;
          let y = (hy * (Hd + 60) + t * sp * hs) % (Hd + 60) - 30;
          let x = (hx * (Wd + 120) - cam.x * 0.15 + y * slant) % (Wd + 120);
          if (x < -60) x += Wd + 120;
          x -= 60;
          ctx.moveTo(x, y); ctx.lineTo(x - slant * len, y - len);
        }
        ctx.stroke();
      }
      if (clock.flash > 0) { ctx.fillStyle = 'rgba(225,232,255,' + (0.28 * clock.flash).toFixed(3) + ')'; ctx.fillRect(0, 0, Wd, Hd); }
    },
    /** 0..1: ateşe etkisi olan ıslaklık (yağmur yoğunluğu). */
    wet(game) { const w = W(game); return w ? w.rain : 0; },
    state(game) { return W(game || LV.game); },
    /** Test/hata ayıklama: durumu değiştir; instant ise değerler hemen hedefe atlar. */
    set(game, s, instant) {
      const w = W(game);
      if (!w || !STATES[s]) return false;
      schedule(game, w, s);
      if (instant) { const T = STATES[s]; w.cloud = T.cloud; w.rain = T.rain; w.wind = T.wind; }
      return true;
    },
    drops(game) { const w = W(game); return w && w.rain > 0.03 ? Math.min(MAX_DROPS, Math.round(MAX_DROPS * w.rain)) : 0; },
  };
  LV.Weather = Weather;
})();

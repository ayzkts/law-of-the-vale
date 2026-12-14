/* Oyun nesnesi, döngü, kamera ve çizim sırası. Tüm modülleri birbirine bağlar. */
(function () {
  'use strict';
  const CFG = LV.CFG, U = LV.U, Input = LV.Input;
  const MAX_SUBSTEP = 1 / 60;

  const game = {
    state: 'title',            // 'title' | 'play' | 'dialog' | 'paused' | 'dead'
    t: 0,                      // simülasyon süresi (sn)
    frame: 0,
    fps: 60,
    world: null,
    entities: [],
    player: null,
    grid: null,
    events: new LV.Events(),
    camera: { x: 0, y: 0, w: 0, h: 0, zoom: 1, dpr: 1, shake: 0, ox: 0, oy: 0 },
    hitstop: 0,
    deathTimer: 0,
    time: null, wanted: null, quests: null, particles: null,
    canvas: null, ctx: null,

    add(e) { this.entities.push(e); return e; },

    setState(s) {
      if (s === this.state) return;
      const from = this.state;
      this.state = s;
      Input.reset();
      this.events.emit('state', { from, to: s });
    },

    start() {
      if (LV.Audio && LV.Audio.init) LV.Audio.init();
      this.setState('play');
      this.events.emit('start', {});
    },

    respawn() {
      const p = this.player, s = this.world.spawns.player;
      const lost = Math.floor((p.gold || 0) * 0.1);
      p.gold = (p.gold || 0) - lost;
      p.respawn(this, s.x, s.y);
      if (LV.Wanted.reset) LV.Wanted.reset(this);
      this.deathTimer = 0;
      this.snapCamera();
      this.setState('play');
      this.events.emit('respawn', { lost });
    },

    /** Tek simülasyon adımı. Hitstop sırasında false döner (girdi kenarları korunur). */
    step(dt) {
      if (this.hitstop > 0) { this.hitstop -= dt; return false; }
      this.t += dt;
      const list = this.entities;

      rebuildGrid(this);
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.remove) e.update(dt, this);
      }
      rebuildGrid(this);
      LV.Physics.separate(this);

      LV.Elements.update(this, dt);
      LV.Combat.update(this, dt);
      LV.Wanted.update(this, dt);
      LV.Quests.update(this, dt);
      if (LV.Progression) LV.Progression.update(this, dt);
      if (LV.Inventory) LV.Inventory.update(this, dt);
      if (LV.Wildlife) LV.Wildlife.update(this, dt);
      if (LV.Save) LV.Save.update(this, dt);
      LV.Particles.update(this, dt);
      LV.Lighting.update(this, dt);

      // silinecekleri ayıkla
      let w = 0;
      for (let i = 0; i < list.length; i++) if (!list[i].remove) list[w++] = list[i];
      list.length = w;

      // ölüm
      if (this.player.dead && this.state === 'play') {
        this.deathTimer += dt;
        if (this.deathTimer > 1.4) this.setState('dead');
      }
      return true;
    },

    snapCamera() {
      const cam = this.camera, f = cameraFocus(this);
      cam.x = f.x - cam.w / 2; cam.y = f.y - cam.h / 2;
      clampCamera(this);
    },

    render() { render(this); },
  };

  function rebuildGrid(g) {
    g.grid.clear();
    const list = g.entities;
    for (let i = 0; i < list.length; i++) if (!list[i].remove) g.grid.insert(list[i]);
  }

  /* ---------------- Kamera ---------------- */
  function cameraFocus(g) {
    const p = g.player;
    const body = p.mount || p;
    let x = body.x, y = body.y;
    // hız yönünde hafif öngörü (binekte daha fazla)
    const lead = p.mount ? 0.45 : 0.18;
    x += body.vx * lead; y += body.vy * lead;
    // imlece doğru hafif bakış
    if (g.state === 'play') {
      const m = Input.mouse;
      x += U.clamp(m.wx - body.x, -300, 300) * 0.12;
      y += U.clamp(m.wy - body.y, -300, 300) * 0.12;
    }
    return { x, y };
  }

  function clampCamera(g) {
    const cam = g.camera, W = g.world.w * CFG.TILE, H = g.world.h * CFG.TILE;
    cam.x = U.clamp(cam.x, 0, Math.max(0, W - cam.w));
    cam.y = U.clamp(cam.y, 0, Math.max(0, H - cam.h));
  }

  function updateCamera(g, dt) {
    const cam = g.camera, f = cameraFocus(g);
    cam.x = U.damp(cam.x, f.x - cam.w / 2, 6, dt);
    cam.y = U.damp(cam.y, f.y - cam.h / 2, 6, dt);
    clampCamera(g);
    if (cam.shake > 0) {
      const s = cam.shake;
      cam.ox = (Math.random() - 0.5) * 2 * s;
      cam.oy = (Math.random() - 0.5) * 2 * s;
      cam.shake = Math.max(0, cam.shake - dt * Math.max(18, cam.shake * 6));
    } else { cam.ox = 0; cam.oy = 0; }
  }

  function resize() {
    const cv = game.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth || 1280, h = window.innerHeight || 720;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const cam = game.camera;
    cam.dpr = dpr;
    cam.zoom = dpr * U.clamp(h / 820, 0.85, 1.35);
    cam.w = cv.width / cam.zoom; cam.h = cv.height / cam.zoom;
    if (game.world) clampCamera(game);
  }

  /* ---------------- Çizim ---------------- */
  const visible = [];
  function render(g) {
    const ctx = g.ctx, cam = g.camera, z = cam.zoom;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, g.canvas.width, g.canvas.height);

    const tx = Math.round((cam.x + cam.ox) * z), ty = Math.round((cam.y + cam.oy) * z);
    ctx.setTransform(z, 0, 0, z, -tx, -ty);

    g.world.drawGround(ctx, cam);
    g.world.drawDynamic(ctx, cam, g);
    LV.Elements.drawGround(ctx, g);

    // görünür varlıklar, y'ye göre sıralı
    visible.length = 0;
    const m = 96, x0 = cam.x - m, y0 = cam.y - m, x1 = cam.x + cam.w + m, y1 = cam.y + cam.h + m;
    const list = g.entities;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.remove || e.x < x0 || e.x > x1 || e.y < y0 || e.y > y1) continue;
      visible.push(e);
    }
    visible.sort((a, b) => (a.y + (a.sortBias || 0)) - (b.y + (b.sortBias || 0)));
    for (let i = 0; i < visible.length; i++) visible[i].draw(ctx, g);

    LV.Combat.draw(ctx, g);
    LV.Elements.draw(ctx, g);
    LV.Particles.draw(ctx, g);
    g.world.drawOverlay(ctx, cam, g);

    // ışık katmanı ekran uzayında
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    LV.Lighting.render(ctx, g);

    // ışıktan etkilenmeyen dünya-uzayı öğeleri: balonlar ve yüzen metinler
    ctx.setTransform(z, 0, 0, z, -tx, -ty);
    for (let i = 0; i < visible.length; i++) if (visible[i].bubble) visible[i].drawBubble(ctx);
    LV.Particles.drawTexts(ctx, g);
    if (LV.UI.drawWorld) LV.UI.drawWorld(ctx, g);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (LV.UI.drawScreen) LV.UI.drawScreen(ctx, g);
  }

  /* ---------------- Döngü ---------------- */
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt > 0) game.fps = U.lerp(game.fps, 1 / dt, 0.05);
    tick(dt);
  }

  function tick(dt) {
    game.frame++;
    const cam = game.camera, m = Input.mouse;
    m.wx = cam.x + cam.ox + (m.x * cam.dpr) / cam.zoom;
    m.wy = cam.y + cam.oy + (m.y * cam.dpr) / cam.zoom;

    if (game.state === 'play') {
      let rem = dt;
      while (rem > 1e-6) {
        const h = Math.min(rem, MAX_SUBSTEP);
        if (game.step(h)) Input.endFrame();
        rem -= h;
      }
    } else {
      Input.endFrame();
    }
    updateCamera(game, dt);
    render(game);
    LV.UI.update(game, dt);
  }

  function showFatal(err) {
    console.error(err);
    let box = document.getElementById('fatal');
    if (!box) {
      box = document.createElement('pre');
      box.id = 'fatal';
      box.style.cssText = 'position:fixed;left:12px;bottom:12px;max-width:70vw;max-height:40vh;overflow:auto;z-index:9999;background:#2a0d0d;color:#ffb4a8;border:1px solid #a33;padding:10px;font:12px monospace;white-space:pre-wrap';
      document.body.appendChild(box);
    }
    box.textContent += (err && err.stack ? err.stack : String(err)) + '\n';
  }

  function boot() {
    try {
      const cv = document.getElementById('game');
      game.canvas = cv;
      game.ctx = cv.getContext('2d', { alpha: false });
      Input.attach(cv);

      game.world = LV.World.create(20261212);
      game.grid = new LV.SpatialGrid(game.world.w * CFG.TILE, game.world.h * CFG.TILE, 128);

      LV.Particles.init(game);
      LV.Lighting.init(game);
      LV.Combat.init(game);
      LV.Elements.init(game);
      LV.Wanted.init(game);
      LV.Quests.init(game);

      LV.Entities.populate(game, game.world.spawns);
      LV.Elements.populate(game, game.world.spawns);
      LV.Quests.populate(game, game.world.spawns);
      if (!game.player) throw new Error('Entities.populate game.player atamadı');

      resize();
      window.addEventListener('resize', resize);
      rebuildGrid(game);
      LV.UI.init(game);
      game.snapCamera();
      if (LV.Progression) LV.Progression.init(game);   // UI DOM'u hazır; kayıt bölümünü Save.init'ten önce ekler
      if (LV.Inventory) LV.Inventory.init(game);       // sandık/hancı varlıkları kayıt anahtarlarından önce eklenir
      if (LV.Wildlife) LV.Wildlife.init(game);         // hayvan bölgeleri + başlangıç nüfusu (anahtarsız)
      if (LV.Save) LV.Save.init(game);   // yeni dünyaya bekleyen kaydı uygulayabilir

      if (!window.LV_TEST) requestAnimationFrame(frame);
    } catch (err) {
      showFatal(err);
      throw err;
    }
  }

  window.addEventListener('error', (e) => showFatal(e.error || e.message));

  game.tick = tick;          // test kancası
  LV.game = game;
  LV.boot = boot;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* Tüm dinamik dünya nesnelerinin tabanı. Alanların anlamı CONTRACT.md'de. */
(function () {
  'use strict';
  let NEXT_ID = 1;

  class Entity {
    constructor(x, y, o = {}) {
      this.id = NEXT_ID++;
      this.x = x; this.y = y;
      this.vx = 0; this.vy = 0;
      this.z = 0;                       // yerden yükseklik (px) — çizimde y'den düşülür, gölge yerde kalır
      this.r = o.r ?? 12;               // çarpışma yarıçapı
      this.mass = o.mass ?? 1;
      this.friction = o.friction ?? 8;  // hız sönümleme katsayısı (/sn), Physics.integrate kullanır
      this.angle = o.angle ?? 0;        // bakış yönü (radyan)
      this.type = o.type ?? 'entity';   // 'player','villager','guard','bandit','banditLeader','horse','cart','npc','rock','barrel','barricade','bush','coin','obelisk','starStone' ...
      this.kind = o.kind ?? 'prop';     // 'actor' | 'mount' | 'prop' | 'pickup'
      this.team = o.team ?? 'neutral';  // 'player' | 'town' | 'guard' | 'bandit' | 'neutral'
      this.name = o.name ?? '';
      this.maxHp = o.hp ?? 0; this.hp = this.maxHp;   // 0 => hasar almaz
      this.solid = o.solid ?? true;     // varlık-varlık ayrıştırmasına katılır
      this.static = o.static ?? false;  // itilemez (sonsuz kütle)
      this.collideMode = o.collideMode ?? 'walk'; // 'walk' (duvar+su+ağaç) | 'fly' (sadece mermi-engelleyen karolar) | 'none'
      this.dead = false;                // öldü/yok edildi (ceset kalabilir)
      this.remove = false;              // true => main.js listeden siler
      this.hurtTimer = 0;               // >0 iken beyaz/kırmızı parlama
      this.invuln = 0;                  // >0 iken hasar almaz
      this.stun = 0;                    // >0 iken AI/hareket kontrolü devre dışı (geri savrulma)
      this.burning = 0;                 // >0 iken yanıyor (saniye) — Elements yönetir
      this.flammable = o.flammable ?? false;
      this.liftable = o.liftable ?? false;   // telekinezi ile kaldırılabilir
      this.explosive = o.explosive ?? false;
      this.lifted = false;              // telekinezi tutuyor
      this.thrown = 0;                  // >0 iken fırlatılmış (saniye)
      this.light = null;                // {radius, color:[r,g,b], intensity:0..1, flicker:0..1} — Lighting okur
      this.interactLabel = null;        // örn. 'Konuş: Demirci Borin' — null ise etkileşim yok
      this.bubble = null;               // {text, t} — kafa üstü balon ('!' vb.)
    }

    /** Varsayılan: sürtünmeli fizik. Alt sınıflar override eder. */
    update(dt, game) {
      LV.Physics.integrate(game, this, dt);
    }

    /** Dünya koordinatlarında çizim (ctx zaten kameraya göre dönüştürülmüş). */
    draw(ctx, game) {
      ctx.fillStyle = '#f0f';
      ctx.beginPath(); ctx.arc(this.x, this.y - this.z, this.r, 0, Math.PI * 2); ctx.fill();
    }

    /** Etkileşim (E). interactLabel doluysa çağrılır. */
    onInteract(game) {}

    /** Yardımcılar */
    drawShadow(ctx, scale = 1, alpha = 0.28) {
      ctx.fillStyle = `rgba(0,0,0,${alpha})`;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y + this.r * 0.55, this.r * 1.05 * scale, this.r * 0.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    /** Hasar parlaması: hurtTimer>0 ise renk yerine beyaz döndürür */
    tint(color) { return this.hurtTimer > 0 ? '#ffffff' : color; }
    tickTimers(dt) {
      if (this.hurtTimer > 0) this.hurtTimer -= dt;
      if (this.invuln > 0) this.invuln -= dt;
      if (this.stun > 0) this.stun -= dt;
      if (this.thrown > 0) this.thrown -= dt;
      if (this.bubble) { this.bubble.t -= dt; if (this.bubble.t <= 0) this.bubble = null; }
    }
    drawBubble(ctx) {
      if (!this.bubble) return;
      const y = this.y - this.z - this.r - 22;
      ctx.font = 'bold 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = Math.max(18, ctx.measureText(this.bubble.text).width + 10);
      ctx.fillStyle = 'rgba(25,18,10,0.85)';
      ctx.fillRect(this.x - w / 2, y - 10, w, 20);
      ctx.fillStyle = this.bubble.color || '#ffd75e';
      ctx.fillText(this.bubble.text, this.x, y + 1);
    }
    say(text, t = 1.6, color) { this.bubble = { text, t, color }; }
  }

  LV.Entity = Entity;
})();

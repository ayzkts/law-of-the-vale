/* Vadi'nin Yasası: Kül ve Taç — global sabitler.
   Tüm dosyalar klasik <script> olarak yüklenir ve tek bir global ad alanı (window.LV) paylaşır. */
window.LV = window.LV || {};

LV.CFG = {
  TILE: 32,            // piksel / karo
  MAP_W: 160,          // karo (5120 px)
  MAP_H: 200,          // karo (6400 px)
  CHUNK: 16,           // karo / zemin parçası (512 px)

  DAY_LENGTH: 360,     // saniye: tam bir gün (24 oyun saati)
  START_HOUR: 8.5,

  FIXED_DT: 1 / 60,

  PLAYER: {
    r: 11,
    speed: 165,
    hp: 100, stamina: 100, mana: 100,
    staminaRegen: 24,   // /sn
    manaRegen: 5,       // /sn
    dashSpeed: 640, dashTime: 0.17, dashCost: 28, dashCooldown: 0.35,
    attackCooldown: 0.36, attackStamina: 6,
    swordDamage: 18, swordRange: 58, swordArc: 2.0, swordKnock: 430,
    interactRange: 34,  // oyuncu kenarından hedef kenarına ek mesafe
  },

  FIREBALL: { cost: 14, speed: 520, life: 1.3, damage: 16, radius: 9, burnTime: 3 },

  TK: { grabRange: 230, holdDist: 150, manaPerSec: 8, throwSpeed: 950, grabCost: 6 },

  FIRE: { spreadInterval: 0.22, burnTimeMin: 3.5, burnTimeMax: 6.0, maxCells: 700, dps: 9 },

  WANTED: { maxLevel: 5, sightRange: 380, cooldownBase: 8, cooldownPerLevel: 2.5, townSlowFactor: 0.35 },

  HORSE: { r: 15, maxSpeed: 430, accel: 520, brake: 900, reverse: 110, turnRate: 3.3, drag: 1.3 },
  CART:  { r: 20, maxSpeed: 290, accel: 300, brake: 650, reverse: 80,  turnRate: 1.9, drag: 1.6 },
};

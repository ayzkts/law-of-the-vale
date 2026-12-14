# Modül Sözleşmesi — Vadi'nin Yasası: Kül ve Taç

Bu belge, paralel yazılan modüllerin birbirine nasıl bağlandığını tanımlar. **Buradaki adlar ve imzalar bağlayıcıdır.**
Çekirdek dosyalar (DEĞİŞTİRMEYİN, sadece kullanın): `js/config.js`, `js/utils.js`, `js/input.js`, `js/entity.js`,
`js/physics.js`, `js/particles.js`, `js/main.js`, `index.html`. Önce bunları okuyun.

## Genel kurallar
- ES module YOK. Her dosya `(function(){ 'use strict'; ... LV.Modul = {...}; })();` kalıbında, global `window.LV` ad alanını kullanır.
  Oyun `index.html` dosyasına çift tıklanarak (file://) açılır.
- Harici kütüphane, görsel, ses ya da font dosyası YOK. Her şey Canvas 2D ile prosedürel çizilir, sesler WebAudio ile sentezlenir.
- Yükleme sırası: config, utils, input, entity, physics, particles, audio, world, lighting, combat, elements, nav, entities, wanted, puzzles, quests, story, sidequests, explore, weather, progression, inventory, wildlife, ui, save, main.
  Dosyalar yüklenirken birbirini ÇAĞIRMAZ; çapraz çağrılar yalnızca çalışma zamanında (init/update/draw içinde) yapılır.
- Arayüz metinleri **Türkçe**. Estetik: atmosferik ortaçağ-fantezi (toprak tonları, altın vurgular, sıcak meşale ışığı).
- 60 FPS hedefi: her karede gradyan/yol nesnesi yaratmayı en aza indirin, statik şeyleri offscreen canvas'ta önbellekleyin,
  dizi tahsisini sıcak döngülerden çıkarın, ekran dışını çizmeyin.
- Hiçbir modül `requestAnimationFrame` veya `setInterval` ile kendi döngüsünü kurmaz; zaman yalnızca update(dt) ile ilerler.
- `Math.random()` serbest. Dünya üretimi için `LV.U.rng(seed)` kullanın (deterministik).
- Koordinatlar: dünya pikseli (x sağa, y aşağı/güney). Karo = `LV.CFG.TILE` (32px). Harita 160×200 karo.
  Kuzey = küçük y. Dünya çizimi kamera dönüşümlü ctx'e (dünya koordinatları) yapılır.

## `game` nesnesi (main.js oluşturur, `LV.game`)
```
game.state        'title' | 'play' | 'dialog' | 'paused' | 'skills' | 'inventory' | 'dead'   (simülasyon yalnızca 'play'de; 'skills' = yetenek paneli, 'inventory' = heybe/ticaret paneli açık)
game.progress     Progression.init oluşturur: {level, xp, points, skills:{id:kademe}, regions:{ad:1}}
game.playTime     Save.update biriktirir (sn)
game.setState(s)  durum değiştirir; Input.reset() çağırır; 'state' olayı yayar
game.start()      başlık ekranından oyuna geçiş (UI'daki Başla düğmesi çağırır)
game.respawn()    ölüm ekranındaki düğme çağırır (altın %10 ceza, player.respawn, Wanted.reset)
game.t            simülasyon saniyesi
game.fps          ölçülen FPS
game.world        LV.World.create() çıktısı
game.entities     tüm dinamik varlıklar (LV.Entity örnekleri) — ekleme: game.add(e)
game.player       Player örneği (Entities.populate atar)
game.grid         LV.SpatialGrid — main her adımda yeniden kurar; sorgu için LV.Physics.queryCircle/nearest
game.events       LV.Events — on(name, fn) / emit(name, data)
game.camera       {x, y, w, h, zoom, dpr, shake, ox, oy}  (x,y,w,h dünya pikseli; ekran pikseli = (dünya - cam.x - cam.ox) * zoom)
game.hitstop      >0 iken simülasyon donar (Combat ayarlar)
game.time         Lighting.init oluşturur: {hours: 0..24 (ondalıklı), day: 1..}
game.wanted       Wanted.init oluşturur (aşağıda)
game.quests       Quests.init oluşturur (aşağıda)
game.particles    Particles.init oluşturur
```
### Adım sırası (main.step)
ızgara kur → her varlık `e.update(dt, game)` → ızgara kur → `Physics.separate` → `Elements.update` → `Combat.update` →
`Wanted.update` → `Quests.update` → `Progression.update` → `Inventory.update` → `Wildlife.update` → `Save.update` → `Particles.update` → `Lighting.update` → `remove===true` varlıkları sil → ölüm kontrolü.

### Çizim sırası (main.render)
`world.drawGround(ctx,cam)` → `world.drawDynamic(ctx,cam,game)` → `Elements.drawGround(ctx,game)` →
görünür varlıklar `(y + (e.sortBias||0))`'a göre sıralı `e.draw(ctx,game)` → `Combat.draw` → `Elements.draw` → `Particles.draw` →
`world.drawOverlay(ctx,cam,game)` (çatılar, ağaç tepeleri) → **[ekran uzayı]** `Lighting.render(ctx,game)` →
**[dünya uzayı]** varlık balonları (`e.drawBubble`) + yüzen metinler + `UI.drawWorld?(ctx,game)` → **[ekran uzayı]** `UI.drawScreen?(ctx,game)`.
Varlıklar `draw` içinde `drawBubble` ÇAĞIRMAZ (main çağırır). Çizim sonunda ctx durumunu (globalAlpha, composite, transform) geri bırakın — `save/restore` kullanın.
Sonra her karede `UI.update(game, dt)` (her durumda) çağrılır.

## Çekirdek yardımcılar (hazır)
- `LV.U` — clamp, lerp, damp, dist, dist2, angle, angleDiff, lerpAngle, rnd, rndi, chance, choice, rng(seed), noise2, fbm, pointInRect, rgba, mixHex, TAU
- `LV.Events`, `LV.SpatialGrid`
- `LV.Input` — `down(code)`, `pressed(code)`, `released(code)`, `axis()`, `interactPressed()`, `dashPressed()` (Shift/Space),
  `firePressed()` ('1'), `tkDown()/tkPressed()/tkReleased()` ('2'), `mouse {x,y, wx,wy (dünya), down, pressed, released}`, `reset()`, `simulateKey`, `simulateMouse`.
  Kenar bayrakları her simülasyon adımı sonrası temizlenir; yalnızca `update` içinde okuyun.
- `LV.Entity` — taban sınıf (alanlar entity.js'de belgelendi). `tickTimers(dt)`, `drawShadow(ctx)`, `tint(color)`, `say(text,t,color)`.
- `LV.Physics` — `move(game,e,dt,bounce)` → `{hitWall,nx,ny,impactSpeed}`, `integrate(game,e,dt,bounce)` (sürtünme+move),
  `impulse(e,ix,iy)`, `separate(game)` (çarpışmada `onCollide(game, other, relSpeed)` çağırır), `los(game,x0,y0,x1,y1)`,
  `queryCircle(game,x,y,r,filter)` (yeni dizi), `nearest(game,x,y,r,filter)`.
- `LV.Particles` — `spawn(game,o)`, `burst(game,x,y,n,o)`, `text(game,x,y,str,color,size)`.

## Varlık alan sözleşmesi (LV.Entity üzerinde)
`x,y,vx,vy,z,r,mass,friction,angle,type,kind,team,name,hp,maxHp,solid,static,collideMode,dead,remove,hurtTimer,invuln,stun,
burning,flammable,liftable,explosive,lifted,thrown,light,interactLabel,bubble,sortBias`
- `team`: 'player' | 'town' (köylü, NPC) | 'guard' | 'bandit' | 'wild' (kurt, domuz — birbirine dost) | 'neutral' (geyik, at, nesne).
- `kind`: 'actor' (canlı) | 'mount' (at/araba) | 'prop' (nesne, sandık, hancı) | 'pickup' (altın, ganimet kesesi).
- `light`: `{radius, color:[r,g,b], intensity:0..1, flicker:0..1}` — Lighting her karede tüm varlıkları tarayıp bunu kullanır.
- `interactLabel` doluysa ve `dead` değilse oyuncu `E` ile `onInteract(game)` çağırabilir. Etiket UI istemi olarak gösterilir.
- İsteğe bağlı kancalar: `onHurt(game, info)`, `onDeath(game, info)`, `onCollide(game, other, relSpeed)`, `onIgnite(game)`,
  `defend(game, amount, info) → çarpan` (P2.1: 1 = etkisiz, (0,1) = blokla azaldı, ≤0 = tamamen karşılandı; efekti varlık çizer).
- Ölü canlılar `dead=true`, `solid=false` olur; ceset birkaç saniye solup `remove=true` yapılabilir.

## Olaylar (game.events)
| ad | veri | yayan |
|---|---|---|
| `damage` | `{target, amount, source, kind}` kind: 'slash'\|'fire'\|'blast'\|'impact'\|'trample'\|'arrow' | Combat.applyDamage |
| `kill` | `{target, source, kind}` | Combat.applyDamage |
| `mount` | `{mount, rider, owned}` (owned: sahipli bir binek mi) | Entities (Player binince) |
| `dismount` | `{mount, rider}` | Entities |
| `ignite` | `{x, y, source, target?}` (tutuşan karo/nesne) | Elements |
| `explode` | `{x, y, radius, source}` | Elements |
| `crime` | `{type: 'assault'\|'murder'\|'theft'\|'arson', x, y, witnessed}` | Wanted (bilgi amaçlı, UI toast için) |
| `wanted` | `{level, prev}` | Wanted |
| `toast` | `{text, kind?: 'info'\|'good'\|'bad'\|'quest'}` | herkes → UI gösterir |
| `quest` | `{id, state}` | Quests |
| `gold` | `{amount}` | Entities/Combat (altın kazanıldığında) |
| `xp` | `{amount, x?, y?, reason?}` — tecrübe ver (görev, keşif, ileride envanter/ekonomi) | herkes → Progression |
| `xpgain` / `levelup` / `skill` | `{amount, level}` / `{level, points}` / `{id, rank}` | Progression |
| `equip` / `use` / `trade` / `chest` | `{slot, id}` / `{id}` / `{shop, id, gold}` / `{id}` | Inventory |
| `saved` | `{slot}` | Save |
| `parry` / `guardbreak` | `{source, arrow?}` / `{source}` (oyuncu savuşturdu / savunması kırıldı) | Entities (Player.defend) |
| `state` / `start` / `respawn` | | main |

`source` her zaman varlık nesnesidir (örn. `game.player`) veya null. Oyuncunun ateş topu/fırlattığı kaya/patlattığı fıçı ile verdiği hasarda
`source = game.player` olmalıdır (suç ve görev takibi bunu kullanır).

## Modül API'leri

### LV.World (world.js) — ajan A
`LV.World.create(seed) → world` ; world nesnesi:
- `w, h` (karo), `tiles: Uint8Array`, `T` (karo enum'u, en az: GRASS, DRYGRASS, DIRT, ROAD, COBBLE, WATER, BRIDGE, FLOOR, WALL, ASH, SAND, RUINFLOOR, FENCE, TREE, ROOF? vb.)
- `tileAt(tx,ty)`, `tileAtPx(x,y)`, `setTile(tx,ty,t)` (ilgili zemin parçasını kirli işaretler, `world.version++`)
- `isSolid(tx,ty)` yürüyüş engeli (duvar, su, ağaç, çit, harita dışı) ; `blocksProjectile(tx,ty)` (duvar, ağaç; su/çit HAYIR) ; `isWater(tx,ty)` ;
  `isFlammable(tx,ty)` (DRYGRASS, ayrıca isterseniz saman) ; `burnTile(tx,ty)` → karoyu ASH yapar
- `tileColor(t)` → minimap için '#rrggbb'
- `regionAt(x,y)` → 'Oakhaven Kasabası' | 'Fısıldayan Vadi' | 'Haydut Kampı' | 'Kadim Harabeler' | 'Gümüşsu Nehri' | 'Kızıl Han' ...
- `zones: {town, camp, ruins, valley, inn}` her biri `{x,y,w,h}` piksel
- `buildings: [{x,y,w,h (piksel), name, roof:'#hex', door:{x,y}}]` — çatı, oyuncu içerideyken solar
- `spawns` (piksel koordinatları):
```
{
  player:{x,y},
  blacksmith:{x,y}, traveler:{x,y} (Kızıl Han içinde),
  guards:[{x,y,patrol:[{x,y},...]}]        // ≥6
  villagers:[{x,y,path:[{x,y},...]}]       // ≥10, taş yollarda dolaşan rotalar
  horses:[{x,y,angle,owned:bool}]          // ≥5; ahırdakiler owned:true, 1-2 sahipsiz (owned:false) kasaba dışı/çayırda
  carts:[{x,y,angle,owned:bool}]           // ≥2
  bandits:[{x,y}], banditLeader:{x,y}      // kamp çevresi, 7 haydut
  rocks:[{x,y,r}], barrels:[{x,y}], barricades:[{x,y,angle}], bushes:[{x,y}], hay:[{x,y}]
  torches:[{x,y}], campfires:[{x,y}]       // statik ışık kaynakları (world çizer, Lighting aydınlatır)
  obelisks:[{x,y}] (5 adet halka), starStone:{x,y}
}
```
- Çizim: `drawGround(ctx,cam)`, `drawDynamic(ctx,cam,game)` (su parıltısı, meşale alevleri, kamp ateşi), `drawOverlay(ctx,cam,game)` (çatılar, ağaç tepeleri).

### LV.Lighting (lighting.js) — ajan A
`init(game)` (game.time kurar, START_HOUR), `update(game,dt)` (saat ilerler, DAY_LENGTH), `render(ctx,game)` (ekran uzayı),
`darkness(game) → 0..1`, `isNight(game) → bool`, `timeString(game) → 'SS:DD'`, `phaseName(game)` → 'Şafak'|'Gündüz'|'Alacakaranlık'|'Gece'.
Işık kaynakları: `world.spawns.torches/campfires` + `e.light` taşıyan tüm varlıklar + `LV.Elements.collectLights(game, out)` (out dizisine `{x,y,radius,color:[r,g,b],intensity}` ekler) +
karanlıkta oyuncu feneri (oyuncunun etrafında titreşen sıcak hale; binekteyken de).

### LV.Entities (entities.js) — ajan B
`populate(game, spawns)` → Player, Villager, Guard, Bandit (+lider), Horse, Cart, quest NPC'leri (Demirci, Gezgin) oluşturur, `game.player` atar.
Sınıflar `LV.Player, LV.Villager, LV.Guard, LV.Bandit, LV.Horse, LV.Cart, LV.QuestNPC` olarak dışa açılır.
- Quest NPC: `type:'npc'`, `npcId:'blacksmith'|'traveler'`, `team:'town'`, `interactLabel:'Konuş: Demirci Borin'` vb., `onInteract → LV.Quests.talk(game, npcId)`.
- Player alanları: `hp,maxHp,stamina,maxStamina,mana,maxMana,gold,mount (null|varlık),swordDamage,fireballPower (1=temel),facing`,
  `respawn(game,x,y)` metodu, `isBusy()` (dash/binek vb.). Player: hareket (WASD), dash (Shift/Space), kılıç (sol tık → `LV.Combat.swordAttack`),
  `E` ile etkileşim (en yakın `interactLabel` taşıyan varlık; binekteyse `E` = in), en yakın etkileşim etiketini her adımda `game.interactTarget` alanına yazar (UI istemi için).
  Telekinezi taşırken (`LV.Elements.isCarrying(game)`) sol tık kılıç SALLAMAZ. Binekteyken kılıç/yetenek yok.
  **Savunma (P2.1):** sağ tık basılı (`Input.mouse.rdown`) = blok: fare yönünde önden 130°, darbe ×0,25, dayanıklılık = hasar × 1,1 × `blockCost` (ağır ×1,5),
  kaldırış 5 dayanıklılık, yürüyüş ×0,45, kılıç yok. Dayanıklılık yetmezse ya da `guardBreak` ise savunma kırılır (darbe ×0,6, 0,45 sn sersemleme, 0,9 sn blok yok).
  Savuşturma penceresi: kaldırışın ilk 0,18 × `parryWin` sn'si; pencere yalnız son kaldırıştan 0,65 sn sonra açılır (art arda tıklama pencere vermez),
  başarılı savuşturma bekleme süresini sıfırlar. Savuşturma: darbe 0, saldıran 1,1 sn sendeler (lider 0,6), ok geri döner (×1,5); 1,4 sn içindeki ilk kılıç
  "karşı darbe" (×1,8 × `riposte`, `heavy`). Bloklanmaz: ateş, patlama, çiğneme, `unblockable`. Alanlar: `blocking, parryT, parryCD, guardBreakT, riposteT`, `defend()`.
  Giriş önceliği: atılma bloğu bırakır; blok sırasında Ateş Kıvılcımı ve telekinezi kavrama yok (Elements kontrol eder); telekinezi taşırken ve binekteyken blok yok.
  `'1'` ve `'2'` tuşlarını Player OKUMAZ — Elements kendisi okur.
- Binek: `kind:'mount'`, `rider`, `owned`, gerçekçi sürüş: ivme, fren, geri vites, hıza bağlı dönüş, kayma (yanal sürtünme), yük arabası daha ağır.
  Binerken `mount` olayı (owned bilgisiyle). Hızla çarptığı canlılara `kind:'trample'` hasar + savrulma (source=player).
  Ezilme eşiği (P4 kapanış D1): bineğin KENDİ yaklaşma hızı (itme öncesi) > `LV.Entities.TRAMPLE_MIN` (140); at, araba ve erzak arabası ortak kural.
  Yavaş/duran bineğe yürüyen NPC ezilmez; hasar formülü (göreli hız × 0,06 × `trample`) değişmedi.
- AI: köylüler rotada yürür, saldırıya uğrayınca/ateş görünce panikle kaçar; muhafızlar devriye gezer, `game.wanted.level>0` iken oyuncuyu görürse kovalar ve saldırır
  (Wanted modülü görüş/düdük mantığını yönetir; Guard'ın `alert(game, x, y)` ve `state` alanı vardır); haydutlar kampta oyalanır, oyuncu yaklaşınca saldırır.
- **Haydut türleri (P2.1):** `new LV.Bandit(x, y, {variant: null|'archer'|'shield', leader})`, `e.variant`. Kamp dizilimi populate indeksiyle sabit
  (2, 5 → okçu; 4 → kalkanlı; 4 baltalı + Kara Doruk; kayıt anahtarı `bandit#i` değişmez). Tecrübe: okçu 30, kalkanlı 35 (`xpValue`); altın tür tablosundan (değişmedi).
  - Okçu (34 can): 135–330 px mesafe korur, görüş hattı yoksa yer değiştirir; 0,85 sn nişan (sarı çizgi, nişan döner), bırakışta yeniden görüş kontrolü
    (yoksa atmaz); bırakışta çizgi hedefe 0,35 rad yakınsa oyuncunun o anki konumuna atar (öngörü yok → yana kaçan kurtulur). Ok 6 (dönen 5) hasar, 470 px/sn, 2,6–3,1 sn ara.
  - Kalkanlı (62 can, 7 hasar, 1,6 sn ara): önden 143° gelen 'slash'/'arrow'u tutar; arkadan, `heavy`/`guardBreak` ile (kalkan 1,6 sn düşer), ateş/darbe/patlama ile ve
    kendi hazırlığında + vuruştan sonraki 0,6 sn açık. Her ikinci saldırısı kalkan vuruşu ('impact', 6, güçlü itki).
  - Kara Doruk (240 can): normal vuruş sersemletmez; ağır vuruş/karşı darbe ≤0,3 sn, savuşturma tam sendeletir; özel saldırı hazırlığında zırhlı.
    Kül Yarması (yakın, 1 sn kızıl daire r 96, bloklanamaz 24 hasar, ardından 1,1 sn açık), Hücum (150–380 px + görüş, 0,75 sn turuncu çizgi; nişan ilk %60'ta izler
    sonra kilitlenir; 18 hasar `guardBreak`; duvara çarparsa 1 sn sersem), Savaş Narası (can %50 altında bir kez: 420 px içindeki haydutlara 6 sn hız ×1,25 / bekleme ×0,8,
    lider öfkeli: bekleme ×0,8). Özel bekleme 7,5 sn (öfkede ×0,8), ilk 2,5 sn. Her 3. savuruş turuncu güçlü savuruş (bloklanır/savuşturulur).
- **Savaş yapay zekâsı (P2.2):** haydut/muhafız takibi `LV.Nav.navTo` (görüş hattı açıksa düz). Jetonsuz haydut boşta beklemez: kalkanlı yakındaki okçu ile oyuncunun arasına girer,
  diğerleri yandan kuşatır (`support`; jeton almaz/bırakmaz). Lider dışı haydut canı %30 altına inince bir kez 2,5 sn geri çekilir (`state 'retreat'`, lidere ya da eve;
  `aggro`/`attack` iken; jeton+gösterge bırakılır). Okçu: mesafe/görüş bozulunca saniyede bir 10 aday nokta puanlar (`archerSpot`: yürünür + görüş hattı + diğer okçulardan
  ≥70 px, en yakın) ve A* ile gider; geri geri ×0,75 hız; toplam 3 sn kaçınca hançerle dövüşür (sarı gösterge, jetonlu, 5 hasar). Çit/su üstünden atabilir (görüş hattı).
- **Muhafız duruşu (P2.2):** kovalamada, kendi vuruşundan sonra (`attackCD > 0,25`) ve 1,4 sn'lik karar penceresinde %35 (yüzbaşı %60) olasılıkla 1,2 sn duruş:
  0,3 sn kaldırma (görünür, blok yok) → 0,3 sn parıltı (ağız beyaz-mavi; önden kılıç savuşturulur: oyuncu 0,6 sn sendeler, "Savuşturuldu!", `guardparry` olayı) →
  0,6 sn blok (×0,3). Ağır vuruş/karşı darbe duruşu kırar (×0,7, 0,5 sn sersem). Duruşta saldırmaz; bitince 2,5 sn bekler. Karar oyuncu girdisine bakmaz.
- **Kasaba düzeni (P2.2):** köylüler populate sırasıyla sabit meslek alır (`job`: farmer, smith, groom, depot, chapel, server, market) ve ilk güncellemede
  `townPlaces(game)` (dünyadan bir kez, deterministik: ev yatağı + kapı önü, tarla, demirhane, ahır/padok, depo, şapel, han, meydan) ile ev/iş noktası seçer.
  Saat: uyku 21,5–5,5 (+kişisel 0–0,8 sa), iş 5,5–17, akşam han (çift indeks) ya da ev önü; garson 10–23,5 handa, 1,5–8,5 uyur. Uyuyan `asleep=true` (Wanted tanık saymaz).
  Kamera dışı ve oyuncudan >1100 px köylü/devriye muhafızı 5 Hz, fiziksiz `farStep` ile yalnız doğrulanmış yol parçalarında ilerler. İlk güncelleme ya da >1,5 saatlik
  sıçrama (handa uyku, kayıt yükleme) sonrası görünmeyen köylü doğrudan yerine konur. Konum kaydedilmez (şema değişmedi).
  Muhafız 4 ve 5 gece han önü / meydan rotasına geçer (`nightPatrol`); devriye noktaları arası A*.
- **At (P2.2):** otlama hedefi yalnız at kalınlığında yürünür düz hattın sonunda ve ötesinde 50 px açık alanla seçilir; ilerleme 1,5 sn durursa vazgeçer;
  otlarken yüzünü 8 yönden en uzun açık hatta döner (`openAngle`, ≤240 px; önü kapalıysa hızlı döner).

Animasyon (P4.12/3, yalnız çizim): `Entities.installHitFx(game, classes)` (UI.update bağlar) sınıfların kendi `draw`'unu sarar: `hurtTimer>0` ve ölü değilken
darbe yönüne (`_hitA`, 'damage' olayından) 2,6 px kayma + %10 basılma (`HIT_T` 0,14 sn). `drawCorpse` ilk `DEATH_FALL` 0,45 sn'de devrilir, 0,18 sn sekip oturur.
Konum, hız, çarpışma, hasar, geri itilme ve zamanlayıcılar değişmez; ölüm/yeniden doğma akışı aynı.

### LV.Nav (nav.js) — yol bulma (P2.2)
- Izgara: `world.isSolid` → yürünebilirlik; `world.version` değişince yeniden taranır, yalnız yürünebilirlik değiştiyse önbellek temizlenir.
- A*: 8 yön, köşe kesme yok. Adım = (1 | √2) × hedef karo maliyeti (yol/taş/köprü 0,7 · zemin 0,85 · toprak 0,95 · çimen 1 · tarla 1,3; duvar dibi +0,15).
  Sezgisel = octile × 0,7 (en ucuz karo) → kabul edilebilir + tutarlı. Arama ≤12.000 düğüm; adım başına ≤1.600 düğüm VE ≤0,35 ms (her 32 düğümde süre kontrolü).
- `request(game, sx, sy, gx, gy, {r, avoid}) → {done, ok, pts: Float32Array [x,y,…]}` (önbellekteyse hemen; hedef/başlangıç katıysa en yakın yürünür karo),
  `cancel(t)`, `pump(game)`, `tick(game)` (adım başına bir kez; ilk Nav çağrısı tetikler).
- Yumuşatma: NPC yarıçapı (≤14) kalınlığında görüş hattı (`clearLine`) ile ara nokta atlanır; `avoid` karoları yumuşatmada da engel.
- Önbellek: (başlangıç karosu, hedef karosu, yarıçap) → yol, 256 giriş (en eski atılır). `avoid`'li istek önbelleği okumaz/yazmaz.
- `navTo(game, e, x, y, speed, dt, {arrive, direct}) → 1 vardı | 0 yolda | -1 ulaşılamaz`: kısa ve görüş hattı açıksa A*'sız; değilse yol izler (0,3 sn'de bir ileri bakış).
  1 sn'de <6 px ilerleme → önde canlı varsa küçük `id` geçiş hakkı alır, diğeri 0,7 sn sağa çekilir (kapı/köprü kilidi yok); yoksa önündeki 2×3 karo bu NPC için
  4 sn +6 maliyet (`avoid`) ve yeniden yol (bu sürede düz mod yok).
- `farStep(game, e, x, y, speed, dt)` uzak NPC: fiziksiz, yalnız yol parçaları üzerinde (duvar/çit/su içinden geçmez); yol yoksa bekler.
- `isFar(game, e, dist=1100)`, `clearLine(x0,y0,x1,y1,r)`, `walkable(x,y)`, `reset(e)`, `init(game)`, `stats()`.
- **Final denetimi (D2):** bağlı bölge etiketi (4-komşu; yürünebilirlik değişince yeniden) → başlangıç ile hedef farklı bölgedeyse istek aramadan `done, ok:false`
  (`stats().unreach`); hedef karosu seçilirken önce başlangıcın bölgesindeki en yakın karo (≤4 karo) aranır. `regionOf(x, y)` (yürünmezse −1).
  Kuyruktan alınan isteğin anahtarı önbellekteyse arama yapılmaz (yinelenen istek). `retarget(t, sx, sy, gx, gy)`: henüz başlamamış isteğin hedefi
  yerinde güncellenir, kuyruk sırası korunur (`navTo` hareketli hedefte bunu kullanır). `queueIndex(t)` (test). Geniş arama: `{wide: true, r ≤ 22}` duvar/çit
  dibindeki karolardan geçmez (araba botu). Önbellek anahtarı `(s·N + g)·64 + 2r`.

### LV.Wanted (wanted.js) — ajan B
`init(game)` → `game.wanted = {level:0, cooldown:0, cooldownMax, seen:false, lastSeen:{x,y}|null, heat:0}`,
`update(game,dt)`, `reset(game)`, `addCrime(game, type, x, y)`. `damage`/`kill`/`mount`/`ignite` olaylarını dinler.
Muhafızlar görünce düdük (`LV.Audio.play('whistle',{x,y})`) + `'!'` balonu, çevredeki muhafızlara `alert`. Seviye ≥3'te kasaba kenarından takviye muhafız (üst sınırlı).
Görüşten çıkınca soğuma; kasaba bölgesi dışındayken hızlı, içindeyken yavaş (`WANTED.townSlowFactor`). Soğuma dolunca seviye 1 düşer.

**Adalet (P2.3).** `game.justice = {bounty, rep (−100..100), crimes, jailed, repQ, bribeLock, resistLock, demandCD, demand}`; kayıt bölümü `justice` (order 45; eksikse varsayılan).
`addCrime(game, type, x, y, heat?, witnessed?, target?)`: ısı > 0 ise `fine(game, type, target)` borç + itibar yazar (saldırı 40/−5, hırsızlık 80/−10, kundaklama 60/−8,
cinayet 150 (muhafız 250)/−25). Tekilleştirme: hedef başına cinayet/hırsızlık bir kez, saldırı 30 sn'de bir; öldüren vuruşun saldırısı cinayete dahil. Tanıklık/ısı kuralları değişmedi.
`reset` (ölüm) seviyeyi siler, borç/itibar kalır. Muhafız etiketi `guardLabel` → `'Teslim ol'` (seviye > 0, `resistLock` yoksa) / `'Konuş: Ödenmemiş ceza'`; `Guard.onInteract` → `talk`.
`talk` seçenekleri: `pay` (borç ya da seviye×20, itibar +5; final D5'te 2→5), `bribe` (seviye 1–2, yüzbaşı hariç, %60, şans 0,55+rep/200 ∈ [0,2; 0,85]; her denemede 300 sn kilit,
başarısızsa altın gider + ısı +30), `jail` (6 + borç/25 saat, en çok 48; borç/aranma silinir, çalınan binekler ahırdaki değişmez yerine (Mount.stable) döner, yüzbaşının nöbet yerinde serbest, otomatik kayıt; can en az %35'e çıkar — D5'te %60'tı),
`resist` (30 sn teslim kilidi). Seviye ≥4: yalnız zindan. Seviye 0 + borç + kasabada gören muhafız (≤160 px) → 12 sn ödeme talebi; süre/ret → seviye 1 (borç eklemez).
Olaylar: `bounty {type, amount, bounty, rep}`, `justice {how:'pay'|'bribe'|'jail', rep}`. `questRep(game, id)` görev başına bir kez (+15 haydut, +10 yıldız taşı).
`priceMul(game, sell)`: |rep| < 20 → 1, yoksa alış 1 − rep/1000, satış 1 + rep/1000 (Inventory buy/sellPrice). `repName(rep)`. Köylü: rep ≤ −30 soğuk, ≥ 30 övgü replikleri.

### LV.Combat (combat.js) — ajan C
`init(game)`, `update(game,dt)`, `draw(ctx,game)`,
`swordAttack(game, attacker, angle, opts?) → vurulan varlık sayısı` — opts: `{damage, range, arc, knock}`; varsayılanlar attacker'dan/CFG.PLAYER'dan.
  Saldırganın kendisi, bineği ve dostları (`isFriendly`) vurulmaz. Kılıç yayı efekti, kıvılcım, hit-stop, sarsıntı.
`applyDamage(game, target, amount, info) → bool` — info: `{source, kind, kx, ky}` (kx,ky = itki). invuln/hp yoksa false.
  hp düşer, `hurtTimer`, itki (`Physics.impulse`), `stun`, kırmızı hasar sayısı, kan/kıvılcım parçacıkları, `damage` olayı, `target.onHurt?.()`;
  hp≤0 → `dead=true`, `solid=false`, `target.onDeath?.()`, `kill` olayı, haydut/köylü için altın düşürme.
`isFriendly(a,b)` (aynı takım; 'guard' ve 'town' dost), `hitstop(game,t)`, `shake(game,amount)`, `dropGold(game,x,y,amount)` (oyuncuya mıknatıslanan Coin varlıkları, toplanınca `gold` olayı).

**Gelişmiş dövüş (P2.1)**
- `swordAttack` opts ek: `kind` (varsayılan 'slash'), `heavy` (ağır vuruş/karşı darbe: kalkanı düşürür, blok bedeli ×1,5), `guardBreak` (bloğu kırar, savuşturulamaz), `unblockable` (blok etkisiz).
  Bu bayraklar `applyDamage` info'suna geçer; info ayrıca `arrow` (ok nesnesi) taşıyabilir. `applyDamage` dirençten sonra `target.defend` kancasını çağırır;
  azaltılan darbe sersemletmez, kan çıkarmaz, itkisi ×0,4.
- Hazırlık göstergesi: `telegraph(game, owner, {shape:'arc'|'line'|'circle', range, arc, w, t, danger, ang?, follow?, track?})`, `clearTelegraph(owner)`, `telegraphOf(owner)`, `telegraphs()`.
  Yalnız oyuncuya yönelen saldırılar. `danger`: 0 sarı (bloklanır/savuşturulur), 1 turuncu (ağır: bloğu kırar ya da çok yorar → yana kaç), 2 kızıl (bloklanamaz → alandan çık).
  Sahibi ölünce/silinince/sersemleyince (stun > 0,12) kendiliğinden söner. Havuz 20.
- Saldırı jetonu: `token(game, e, 'melee'|'ranged', ttl, force) → bool`, `releaseToken(e)`, `tokens(kind?)`, `hasToken(e)`. Sınır: yakın 2, menzilli 2 (lider `force`).
  Jeton; sahibi ölünce/silinince/sersemleyince, süresi dolunca (`ttl`) ya da oyuncu ölünce bırakılır; kayıt yüklemesi taze sayfada `init` ile sıfırlar.
  Kullananlar: haydut (yakın + okçu), muhafız, kurt (yalnız oyuncuya ısırırken).
- Oklar: `fireArrow(game, owner, angle, {speed, dmg}) → bool`, `reflectArrow(a, by)`, `arrows()`, `arrowList()`. Havuz 24; adım ≤8 px (tünelleme yok);
  `world.blocksProjectile` karosuna (duvar/ağaç) ve katı nesneye saplanır; boş bineği geçer, binicili bineğe çarparsa biniciyi vurur; sahibinin dostlarını vurmaz.
- `guardFx(game, x, y, ang, 'block'|'parry'|'break')` — blok kıvılcımları.

### LV.Elements (elements.js) — ajan C
`init(game)`, `populate(game, spawns)` (Rock, Barrel, Barricade, Bush, Hay varlıkları), `update(game,dt)`, `drawGround(ctx,game)`, `draw(ctx,game)`,
`collectLights(game,out)`, `isCarrying(game) → bool`, `castFireball(game, caster, angle) → bool`, `ignite(game, x, y, source)`,
`explode(game, x, y, radius, damage, source)`, `stats(game) → {fireCells, projectiles, carrying}`.
- '1' (Input.firePressed) → oyuncu (`!dead`, binekte değil, blokta değil, `state==='play'`) yeterli manası varsa imlece ateş topu. Blok sırasında telekinezi kavrama başlamaz. Güç `player.fireballPower` ile ölçeklenir.
- Ateş: karo tabanlı yayılım (world.isFlammable), yanan hücreler ışık/duman/kıvılcım, süre bitince `world.burnTile`. Yanıcı varlıklar (`flammable`) tutuşur;
  canlılara `burning` durumu → saniyelik `fire` hasarı. Yağ fıçısı (`explosive`) ateş/darbe ile patlar → zincirleme.
- Telekinezi ('2' basılı): imlece yakın, oyuncunun `TK.grabRange` menzilindeki `liftable` nesneyi kaldırır (`lifted=true`, `solid=false`, `z>0`),
  imleç yönünde oyuncudan en fazla `TK.holdDist` uzakta yaylı-sönümlü süzülür, mana tüketir; '2' bırakılınca (veya sol tık) imleç yönüne `TK.throwSpeed` ile fırlar
  (`thrown`>0). Fırlatılan nesne canlıya çarparsa hıza bağlı `impact` hasarı + itki; fıçı çarpışmada patlar. Manyetik ışın efekti.

### LV.Puzzles (puzzles.js) — harabe bulmacaları (P2.4)
`Quests.init` → `Puzzles.init(game)` (`game.puzzles`, kayıt bölümü `puzzles`, order 36); `Quests.populate` → `Puzzles.populate(game)`. main.js değişmedi:
mantık görünmez `puzzlectl` varlığının update'inde (`Puzzles.tick`). Yerler `world.spawns.puzzles` (world.js, harabe diskinin dışında üç oda).
- Kor Kapısı: `Overgrowth` kök perdesi (Elements.Barricade; yanar, kılıçla kesilmez) → iki `Brazier` (Elements.Prop, yanıcı; tutuşma = yakma) → iç kapı.
- Batık Kapı: iki `Plate` yalnız ağır taşı sayar (liftable, mass ≥3; oyuncu hafif). Plakaya bırakılan ya da 30 px içinden alçaktan geçen taş yuvaya oturur.
  İkisi 0,6 sn basılı → kapı kalıcı açık. `PBlock` (Elements.Rock, tür `pblock`, KEYED + MOVABLE).
- Yıldız Mahzeni: sarmaşık yanar → plaka (0,6 sn) parmaklığı (FENCE) kalıcı açar → üç mangal yıldız sayısı sırasıyla (1-2-3); yanlışta 1,6 sn sonra hepsi söner → çatlak duvar açılır.
- Blok batarsa, kökenden 480 px uzakta ya da duvar içinde 15 sn kalırsa kökene/yakınına döner; oyuncu, katı varlık, duvar ve oda içi seçilmez, yer yoksa bekler.
- Ödül: `xp` olayı (60/60/100) + yazıt, `rewarded` ile bir kez; hazine Inventory sandıkları `kor`/`batik`/`mahzen` (kilit = `Puzzles.solved`), tek açılış.
- Kayıt: `apply(game, d)` karoları iki yöne eşitler; geçersiz sıra sıfırlanır. `world.puzzleMask` odaları eski kayıtların karo farklarından korur (Save world yükü atlar).
  Save player yükü: konum duvar içindeyse en yakın boş karo. Yıldız Taşı görevi, dikilitaş ve Mühürlü Sandık yerleri değişmedi.
Olay: `puzzle {id, stage?}`. API: `solved(game, id)`, `light`, `solve`, `reward`, `returnBlock`, `apply`, `refs()`, `state(game)`.

### LV.Quests (quests.js) — ajan D
`init(game)` → `game.quests = {list:[...]}` ; `populate(game, spawns)` (Obelisk ×5 ve StarStone varlıkları, `interactLabel` ile);
`update(game,dt)`, `talk(game, npcId)` (diyalog açar), `accept(game, questId)`, `active(game) → aktif görev dizisi`.
Görev nesnesi: `{id, title, giver, state:'available'|'active'|'ready'|'done', objectives:[{text, done, progress?, total?}], target:{x,y}|null, desc}`.
- `bandits` (Demirci Borin): "Kuzeydeki Haydut Belası" — kamptaki tüm haydutlar (team 'bandit') ölünce 'ready'; dönünce ödül: 150 altın + `player.swordDamage += taban × 0,5` (+9; bilenmiş kılıçta da sabit artış — bildirim metni final D6'da buna uyduruldu).
- `starstone` (Sessiz Yolcu, Kızıl Han): "Yıldız Taşı'nın Uyanışı" — 5 dikilitaşa dokun (E), sonra Yıldız Taşı'na dokun → uyanış efekti; dönünce 120 altın + `maxMana += 40` + `fireballPower = 1.6`.
Diyaloglar dallı, karakterli, atmosferik; görev öncesi dikilitaşlar sessiz.
Görev durumu ayrıca `'locked'` olabilir (hikâye görevleri; HUD/işaret göstermez). `Quests.talk` önce `Story.talk(game, npcId, fb)`'ye sorar; `refresh` sonunda `Story.refresh` çağrılır.

### LV.Story (story.js) — "Kül ve Taç" ana hikâyesi (P3.9)
`Quests.init` → `Story.init(game)` (`game.story`, görevleri `game.quests.list`'e `'locked'` ekler, kayıt bölümü `story` order 41, `kill` dinler);
`Quests.populate` → `Story.populate(game)` (harita + 2. parça `Relic` varlıkları, anahtarsız). main.js değişmedi.
- Görevler: `story_muhur` (Yolcu; `starstone` bitince açılır) → `story_mahzen` (Borin) → `story_bedel` (Yolcu; seçim) → `story_final`. Görev durumu `quests` bölümünde, hikâye verisi `story` bölümünde:
  `{shards:{a,b}, spent, mapRead, choice: null|'kral'|'vadi'|'borin', paid:{id:1, ending}, leaderPos, told, reached, ended}`.
- Adım 1: Kara Doruk düşmüşse (önceden de olsa) parça cesedin/kampın yanında yürünür noktada belirir (`Relic 'a'`, kaydedilmez, durumdan yeniden kurulur). Hazır olunca teslim Borin'e (`giver` değişir).
- Adım 2: mahzendeki harita (`Relic 'map'`, mahzen hazine odası) okunmadan Batık odadaki parça alınmaz. Bulmaca çözülmemişse hedef bulmaca girişidir. Teslim Yolcu'ya.
- Adım 3: Yolcu (vadi), Borin (borin), Yüzbaşı Varol (kral; `Wanted.guardLabel/talk` yüzbaşıya yönlendirir, yüzbaşı ölmüşse ilk muhafız). Önizleme diyaloğu sonucu anlatır, "Kesin karar" geri alınmaz.
  Kral yolu: aranma yok, borç yok, itibar > −20 (`canKral`). Bağış 50 altın = +5 itibar, en çok −19'a kadar (`donate`; kasma değil, yalnız kapıyı açar).
- Adım ödülleri `paid` ile bir kez: 40 altın + 120 XP, 60 altın + 150 XP, 60 XP, final 250 XP.
- Adım 4 `story_final` (Kül Gecesi): seçimle açılır (`giver` seçilen kişi). Gece (`Lighting.isNight`) Yıldız Taşı'na 300 px yaklaşınca dövüş başlar;
  başladıktan sonra gündüz olması etkilemez. Görünmez `storyctl` varlığı her karede `tick` yürütür. `R.fight = {wave, alive, gap, endT, boss, called}` kaydedilmez.
  Dalgalar (`WAVES`): 2 baltalı + okçu → kalkanlı + okçu + 2 baltalı → Kül Yeminlisi + baltalı; her dalga öncekinin tamamı ölünce 3 sn sonra, taşın 520 px kuzeyinden.
  Final düşmanları `LV.Bandit`, `oath/respawned/noLoot`, `group 'final'`, `xpValue 0`, `goldMul 0` (Inventory `noLoot` kese vermez); `home` = taş. Jeton sınırları Bandit'te değişmedi.
  Başlarken taş çevresine eksikse 4 yağ fıçısı + 2 kaya konur (`R.props`, kaydedilmez, birikmez).
  Sıfırlama: oyuncu ölür ya da taştan > 1000 px uzaklaşırsa düşmanlar silinir, görev `active` kalır; yükleme de dövüşü siler. Yeniden gece gelince baştan başlar.
- **Kül Yeminlisi** (`Story.AshSworn extends LV.Bandit`, 300 can, 14 hasar, type `bandit`): Kül Zırhı kılıç/oku ×0,25 alır, sersemlemez; ateş/patlama/darbe ya da yanma zırhı
  7 sn kırar (0,7 sn sersem), sonra 1,4 sn görünür toplanır. Kor Yağmuru (ilk 4 sn, sonra 9 sn ara; ≤430 px + görüş): oyuncunun o anki yerine sırayla 3 kızıl daire
  (`telegraph circle danger 2, follow:false`, r 62, 1,0/0,85/0,85 sn) → yalnız oyuncuya 18 `fire` (bloklanamaz) + içindeki fıçıları patlatır; sonra 1,2 sn `recover`.
  Sersemleme ya da zırh kırılması yağmuru keser. Can %50 altında bir kez iki baltalı çağırır. Geri çekilmez (`retreated`).
  Duruş (D5): zırh kırıkken hafif vuruş sersemletmez, ağır vuruş en çok 0,3 sn; kırılma sersemliği (ilk 0,7 sn) ve savuşturma sendelemesi korunur.
- Sonlar (`ENDING`, `paid.ending` ile bir kez, zaferde): Kral → Kraliyet Beratı + 200 altın + itibar +20, meydanda iki sancak, Yolcu gider (QuestNPC silinir);
  Vadi → Taç Halkası + azami mana +30 + itibar −10, taşın üstünde ışıklı taç; Borin → Kül ve Taç kılıcı + azami can +15 + itibar −5, Borin'in örsünde yıldız alevi.
  Parçalar harcanır (`spent`). Dünya etkileri `applyWorld` ile `choice + ended`'den türetilir (yüklemede yeniden kurulur). Yolcu/Borin/Yüzbaşı son sonrası birer kez kendi sözünü söyler.
- Yüzbaşı ölüyse taç konusunu captainOf muhafızı sürdürür; konuşmacı 'Kraliyet Muhafızı', etiket 'Konuş: Muhafız (taç)' (final denetim: Varol adıyla konuşuyordu).
- Görev eşyaları `tac_kara`, `tac_yildiz` (Inventory `quest:true`: satılmaz/kullanılmaz). Sayıları `Story.sync` ile her refresh'te hikâye durumundan eşitlenir (kaybolmaz, çoğalmaz).
- Tutarlılık onarımı: ileri görev durumu önceki parçayı ima eder; seçimsiz bitmiş `story_bedel` yeniden açılır; seçimsiz final kilitlenir, `ended`'siz bitmiş final yeniden açılır.
  Eski kayıt: bölüm yoksa zincir durumdan türetilir.
API: `talk, guardLabel, captainTalk, canKral, donate, choose, captainOf, refresh, sync, reset, tick, fight, refs, state` + `AshSworn, ASH, ENDING, WAVES, FIGHT`.

### LV.Side (sidequests.js) — yan görevler (P3.10)
`Quests.init` → `Side.init` (`game.side`, görevleri listeye ekler, kayıt bölümü `side` order 42); `Quests.populate` → `Side.populate` (3 ipucu `sideClue` + Ilgın);
`Quests.refresh` → `Side.refresh`; `Quests.talk` Story'den sonra `Side.talk` (Borin). Köylü kancası (entities.js): `Villager.update` etiketi `Side.villagerLabel`,
`Villager.onInteract` → `Side.talkVillager` (görev konusu yoksa etiket yok). Han: `Inventory.innMenu` önce `Side.innTalk`, fiyat `innCost` → `Side.innCost`.
- Durum: `{saman:{clues, seen, choice: null|'teslim'|'sir'|'ikna'|'yok', horse: saveKey}, kadeh:{cup, borin, choice: null|'hediye'|'sat'|'sakla'|'soyle'}, inn, paid, told}`.
- **Kül Kokan Saman** (Seyis Hıdır = `villager jobIdx 3`; uyanıkken konuşulur): 3 ipucu (saman, çit lifi, kül halkası) → Depocu (`jobIdx 4`) yanlış izi şapele çevirir →
  gece 22:00–01:30 ahırda Ilgın (`Side.Ilgin extends LV.Villager`, kayıtta `villager#13`; gündüz şapel kapısı, 01:30–06 uyur) 240 px içinde görülür → karar:
  teslim (itibar +5), sır (Ilgın: 2 Mana Özü + 30 altın), ikna (yalnız `story_muhur` bittiyse). Seyis'e dön: 90 XP; teslim/ikna → ahırdaki sahipli bir at `owned=false` olur
  (Save `r.o` + `side.saman.horse` ile korunur, binmek suç değil; at yoksa 60 altın). Kaçırılan gece ertesi gece tekrarlanır; Ilgın görünmüyorsa ya da 8 sn takılırsa yerine konur.
  Seyis ölürse ödül karar anında; Ilgın ölürse görev `yok` kararıyla tamamlanır.
- **Kadehteki Arma** (Hancı Mera): heybede Gümüş Kadeh varsa ya da nehir/mahzen sandığı açıldıysa açılır → Borin'in dedesinin anlattığı → Mera'nın büyükannesinin anlattığı
  (ocak devrilen masayla tutuştu; kimse bilerek yakmadı — iki taraf da yanılıyordu). Kadehle: hediye (han oda 18, ocak 7, kalıcı) / Mera'ya sat (60 altın) / sakla.
  Kadeh satılmışsa: "tüccara gitti" → Mera kendi parasıyla geri alır, aynı indirim; eşya üretilmez. 70 XP.
- **Gümüşsu Seferi** (Ambarcı Sevim = `villager jobIdx 4`; ölürse ambar kapısındaki not): kabulde anahtarsız `SupplyCart` (sahipsiz, binmek suç değil) ambarın önünde,
  doğu köprüsünün kuzey ucuna 2 barikat + 2 kaya (kütle 60: itilmez, telekinezi taşır). 4 engel yerinden çıkınca `sefer.road` (araba başka köprüden geçerse de).
  Araba Tilki'nin yerine (köprü +12 karo kuzey) yaklaşınca pusu diyaloğu: pay ver (45 altın, savaş yok) / savaş / fıçı (arabadan 2 yağ fıçısı iner) → 80 altın.
  Pusu düşmanları ödülsüz (`xpValue 0, goldMul 0, noLoot, respawned`). Kuzey Ağılı'nda "Boşalt" → Sevim'e dön: 100 XP. Güvenlik: araba ölür/kaybolursa
  (1600 px uzakta 20 sn) ya da Sevim'den "Yeni araba" istenirse ambarda yenisi; oyuncu ölür/1300 px uzaklaşırsa çözülmemiş pusu kaldırılır, yeniden kurulur.
  Kayıtta yalnız `road/ambush/choice/delivered`; araba ve pusu kaydedilmez (yüklemede araba ambarda, çözülmemiş pusu yeniden). Ezilme kuralı tüm bineklerle ortak (`TRAMPLE_MIN`, Entities).
- **Dönmeyen Nöbetçi** (Yüzbaşı Varol; ölürse herhangi bir muhafız teklif eder, raporu Deniz alır): Deniz'in ini (60,40; SABİT, vadinin ortası — gerçek kurt bölgelerinden bağımsız, eskort kurtları bu inden gelir) ile batı köprüsü arasında Deniz
  (`Side.Deniz extends LV.Villager`, tür `sideGuard`, anahtarsız). 3 iz (mızrak, kan, hanın feneri). Eşlik: Nav ile izler, eşlikte katı değildir; hız 1,45× (yakın),
  2,25× (>140 px), 2,6× (>300 px, ≈161 < oyuncu 165). 650 px'ten uzak ya da 4 sn ilerleyemezse `rescueSpot`: oyuncunun Deniz tarafında 300 (takılmada 160)..610 px,
  aynı yürünür bölge, tercihen kamera dışı (yoksa en uzak aday; o da yoksa 70 px arka). `refs().recovered / recoveredSeen`. Eşlikte 2 ödülsüz kurt Deniz'i avlar
  (bölge `id: 97`; D2'ye dek id yoktu ve kurtlar yaklaşamıyordu). Deniz ölmez: canı biterse düşer → merhem (%60) ya da 3 sn "yarasını sar" (%35);
  oyuncunun vuruşu ona işlemez (suç yok). Kasabaya girince itiraf → yüzbaşıya rapor: doğru (itibar +5) / yalan (Muhafız Pelerini) / araya gir (itibar ≥ 20, +2).
  Hepsi 100 XP + 50 altın. Eşlik kaydedilmez (yüklemede Deniz bulunduğu yerde bekler). Muhafız konuşması (wanted.js): yan görev teklifi hikâye konusunun arkasında bekler,
  rapor adımı önce gelir ("(Başka bir konu)" hikâyeye döner).
- Ana hikâye sonuna göre Ilgın, Mera, Sevim ve Varol'un birer cümlesi değişir (`game.story.ended/choice`); akış aynı. Etkileşimler suç üretmez.
API: `villagerLabel, talkVillager, guardLabel, guardTalk, guardUrgent, talk, innTalk, innCost, chooseSaman, chooseKadeh, turnInSaman, chooseAmbush, deliver, chooseNobet,
newCart, seyis, depot, captain, places, places2, refs, state, reset` + `XP, INN, KADEH_PRICE, RIT, SEFER, NOBET, SupplyCart, Deniz`. Yeni eşya: `muhafiz_pelerini` (tılsım, ok direnci 0.15).

### LV.Explore (explore.js) — keşif (P3.11)
`Quests.init` → `Explore.init` (`game.explore = {notes, places, paid}`, kayıt bölümü `explore` order 43); `Quests.populate` (Side'dan sonra) → 8 `loreNote` + 6 `landmark` varlığı.
- Notlar: her yerde bir kez +15 XP (`paid['note:id']`), hep yeniden okunabilir; görev işareti yok. Yerler: oyuncu (ya da bineği) 140 px'e girince +20 XP, bir kez.
- Not Defteri (`not_defteri`, `quest: true, read: true`): heybede her zaman tam 1 (`syncBook`; satılmaz, kaybolmaz, çoğalmaz). Envanterde "Oku" → `openJournal`:
  sayı, okunan notların listesi, keşfedilen yerler; okunmamış notların yeri/başlığı gösterilmez.
- Konumlar dünyadan türetilir (`spots`): kamp, harabe, doğu köprüsü, avcının ini (Deniz'in ininin 30 karo doğusu/8 kuzeyi, sabit), Kızıl Han, şapel, Kuzey Ağılı, Yıldız Taşı; yerler Deniz'in ini, kule (92,57), sal iskelesi, Tilki'nin geçidi, kül halkası (28,82), ilk dikilitaş.
- Gizli alanlar (`HID`): taş halka (12 `hideStone`, açıklık 1) + engel + `hideCache` sandığı. `ates` = 3 yanıcı `thornBush` (Bush, solid),
  `tas` = kütle 60 kaldırılabilir Rock, `gece` = `moonVine` (gündüz solid; gece oyuncu 600 px içindeyse açılır). Açılma `open[id]` kalıcıdır, kayıtta tutulur;
  yüklemede `applyOpen` dikenleri siler, kayayı kenara alır. Oyuncu halkanın içindeyse sarmaşık hemen açılır (mahsur kalma yok). `site()` halka ve giriş önünü yürünebilir seçer.
  Sandıklar `paid['cache:id']` ile bir kez: ateş 70 altın + 2 iksir, taş 60 altın + 3 mana özü, gece 40 altın; her biri +25 XP.
- `kronikci_muhru` (tılsım, mana yenilenmesi ×1.25, Yıldız Kıymığı'ndan zayıf): sekiz notun hepsi okununca bir kez (`checkSeal`, `paid.seal`; yüklemede de denetlenir,
  mühür heybede/kuşanılıysa ikinci kopya verilmez). Takılıyken yeni not/yer/sandık XP'si ×1.25 (`scaled`); ödenmişler geri gelmez.
API: `readNote, discover, openJournal, openCache, checkSeal, checkHidden, applyOpen, scaled, syncBook, spots, refs, state, reset` + `NOTES, PLACES, HID, XP, BOOK, SEAL, SEAL_XP`.

### LV.Weather (weather.js) — hava durumu (P4.12)
`Quests.init` → `Weather.init` (`game.weather = {state, cloud, rain, wind, nextAt}`, kayıt bölümü `weather` order 44; bölüm yoksa açık hava).
`Lighting.update` → `Weather.update(game, dt)`; `Lighting.render` (karanlık + ton sonrası, ekran uzayı) → `Weather.render(ctx, game, W, H)`.
- Durumlar `clear → cloudy → rain → storm` (Markov, oyun saatiyle 1–8 sa). Değerler hedefe üstel yaklaşır (τ 10 sn, ~30 sn geçiş). Fırtınada 7–19 sn'de bir şimşek.
- Çizim: tek path'li yağmur çizgileri (en çok `MAX_DROPS` 170, ekran alanına göre), gündüz kararması ≤ 0.22. Karanlık maskesine/`isNight`'a dokunmaz.
- Ateş (`wet(game)` = rain): elements.js karo ateşi yayılımı ×(1−0.75·wet), karo yanma süresi ÷(1+1.4·wet), canlıların `burning` sönümü ×(1+1.5·wet).
  Tutuşma ve yanıcı nesneler (mangal, diken, barikat, fıçı, saman) etkilenmez → bulmaca, gizli alan, görev kilitlenmez; Kül Zırhı ateş hasarı/yanma ile yine kırılır.
API: `init, update, render, wet, state, set(game, s, instant), drops` + `STATES, MAX_DROPS`.

### LV.UI (ui.js) — ajan D  (+ style.css sahibi)
`init(game)` (#hud içine DOM kurar; başlık ekranı), `update(game,dt)` (her karede; DOM'u yalnızca değer değişince günceller),
`showDialog({speaker, role?, text, options:[{label, action:fn}]})`, `closeDialog()`, `toast(text, kind)`, `drawWorld?(ctx,game)`, `drawScreen?(ctx,game)`.
- Ayarlar (P4.12/3): Esc ekranında "Ayarlar" paneli. `UI.settings = {KEY:'lv.settings', DEFAULTS, PQ, get, set(k,v), reset, reload, sanitize}`.
  Alanlar `master/music/sfx` (0..1, `LV.Audio.setVolume/setMusicVolume/setSfxVolume` ile anında), `particles` ('low' %30 | 'medium' %60 | 'high'), `shake` (bool).
  Oyun kaydından ayrı anahtar; yeni oyun/yükleme dokunmaz; bozuk/eksik veri → varsayılan. Korumalı dosyaya dokunmadan: `LV.Particles.spawn` sarmalanır
  (atlanan çağrı sahte `{alive:false}` döner), `game.camera.shake` erişimcisi kapalıyken 0. Panel içindeki tuşlar (Esc hariç) oyuna geçmez; duraklatmadan çıkınca `Input.reset()` + odak bırakılır.
HUD: sol üst can/dayanıklılık/mana barları + altın + saat/evre + bölge adı; sağ üst Kraliyet Aranma Seviyesi (5 kılıç, 5. seviyede taç, soğumada yanıp sönme) + Aktif Görevler;
sağ alt canlı minimap (karo önbelleği tek sefer, varlık noktaları, oyuncu oku, görev hedef işaretleri, `world.version` değişince yeniden kur); alt orta kontrol barı.
Etkileşim istemi: `game.interactTarget?.interactLabel` → "[E] ...". Esc: duraklat menüsü ('paused'), M: büyük harita kaplaması
(durum 'play' kalır; açıkken `Digit1/2`, `Numpad1/2`, `KeyE` ve tuvale fare basışı pencere yakalama aşamasında durdurulur, hareket serbest).
Diyalog/envanter/yetenek/duraklatma kapanışında girdi `game.setState` → `Input.reset()` ile temizlenir (Input dinleyicisi UI'dan önce bağlanır). Ölüm ekranı ('dead') → "Yeniden Doğ" → `game.respawn()`.
Diyalog açıkken `game.setState('dialog')`, kapanınca `'play'`. Diyalog seçenekleri tıklama ve 1-4 tuşlarıyla; Space/E ile ilerleme.

### LV.Audio (audio.js) — ajan D
`init()` (kullanıcı hareketiyle AudioContext), `play(name, opts?)` — opts `{x,y}` verilirse oyuncuya uzaklığa göre zayıflatma (game = LV.game).
Adlar: 'swing','hit','hurt','whistle','fireball','ignite','explode','dash','coin','quest','telekinesis','throw','horse','death','ui','stone'.
Init edilmeden çağrılırsa sessizce hiçbir şey yapmaz. `setAmbience(game)` (isteğe bağlı: gece cırcır böceği, rüzgâr).
- Veri yolları (P4.12/2): efekt + ortam → `sfxBus`; müzik → `musicBus`; ikisi `master` → kompresör. `setVolume(v)` genel, `setMusicVolume(v)`, `setSfxVolume(v)`, `volumes()`.
  Değerler bağlam kurulmadan da saklanır (3. parti ayarlar menüsü yazar/okur).
- Prosedürel müzik: ayrı zamanlayıcı yok; `setAmbience` (~0,5 sn) ölçüleri 1,6 sn önden planlar. Üç sabit katman (gündüz D dorian 80 bpm, gece A aeolian 58 bpm,
  çatışma D frigyen 112 bpm + davul + alt ostinato); katman kazancı `setTargetAtTime` ile ~4–5 sn çapraz geçer. Telli çalgı: Karplus-Strong tamponları (nota başına önbellekli).
  Cümle: motif, çeşitleme, çeşitleme, kalış + 0–3 ölçü sessizlik; her cümlede %40 yeni motif. Durum seçimi histerezisli: çatışma 1 sn tehditle başlar, 8 sn sükûnetle biter;
  gece karanlık 0,5 üstü / 0,4 altı. Oyun durumu: oyun/diyalog 1, duraklatma ve menüler 0,35, ölüm ve başlık 0. Notalar `onended` ile ayrılır.
  `musicStats()`, `Music: {MODES, layerState, planPhrase, genBar, pickMode, hostileNear, degToMidi, newState}` (testler için saf üretici).

### LV.Progression (progression.js) — karakter gelişimi
`init(game)` (main boot: UI.init'ten sonra, Save.init'ten önce), `update(game,dt)` (bölge keşfi, 0,5 sn'de bir),
`grant(game, xp, {x,y,reason}) → kazanılan seviye`, `learn(game, id) → {ok, reason}`, `canLearn(game, id)`, `rank(game, id)`, `recalc(game)`,
`open()/close()/isOpen()` (yetenek paneli; K tuşu, Duraklat → Yetenekler), `xpToNext(L) = 40 + 25(L−1) + 5(L−1)²`, `fromLegacy(sections)` (kayıt göçü v1→v2), `MAX_LEVEL` 20, `TREE`.
- Tecrübe: oyuncunun öldürdüğü düşman `e.xpValue` (yoksa tablo: bandit 25, banditLeader 90; köylü/muhafız 0), `xp` olayı
  (görev: bandits 150, starstone 200; dikilitaş 15, Yıldız Taşı 60), yeni bölge 25.
- Seviye: +1 yetenek puanı, azami can +8 / dayanıklılık +4 / mana +5 (doğrudan oyuncuya yazılır; kayıtta `player` bölümüyle gelir), tam iyileşme.
- Ağaç: 4 dal × 4 yetenek (kılıç, ateş, telekinezi, binicilik); 2. kademe yetenekler seviye 3 + ön koşul ister. Toplam 28 kademe.
- **Yetenek etkileri yalnızca `player.mods` üzerinden okunur.** Okuyan modül yerel `md(e, k, varsayılan)` yardımcısı kullanır; `mods` yoksa davranış değişmez.
  Anahtarlar: `sword, attackCd, attackSt, heavy, heavyArc, killHeal` (Entities/Progression) · `firePower, fireCost, burnTime` · `throwSpeed, tkMana, grabRange, holdDist, impact` (Elements) ·
  `mountSpeed, mountAccel, spurCost, spurTime, trample` (Entities) · `resist: {kind: 0..1}` (Combat.applyDamage) ·
  donanım (P1.3): `range, arc, knock, moveSpeed, dashSt, staminaRegen, manaRegen` (Entities) · `goldFind` (Combat altın düşürme) · `sellBonus, burnOnHit` (Inventory) ·
  savunma (P2.1, Entities tavanla okur): `blockCost` [0,5–1,3], `parryWin` [0,6–1,5], `riposte` [1–1,5]. Kaynaklar: Akıcı Duruş (blok −%15/kademe), Kesen Rüzgâr (karşı darbe ×1,25),
  Haydut Palası (pencere ×1,25), Demirci Uzun Kılıcı (blok ×0,9), Savaş Baltası (pencere ×0,75, karşı darbe ×1,15), Zincir Zırh (blok ×0,85, ok direnci 0,2), Deri Yelek (ok direnci 0,1).
- `addModSource(fn(game, mods))` — ek çarpan kaynağı (envanter); `recalc` yeteneklerden sonra çağırır. Durum değişince `recalc(game)` çağırın.
- Kayıt bölümü `progress` (order 35): `{level, xp, points, skills, regions[]}`. Eski kayıtlarda yoksa seviye 1 ile başlar.


### LV.Inventory (inventory.js) — envanter ve ekonomi (P1.3)
`init(game)` (main boot: Progression.init'ten sonra, Save.init'ten önce — sandık/kaya/hancı varlıkları kayıt anahtarından önce eklenir), `update(game,dt)` (3/4 hızlı yuvalar, iksir beklemesi 1,2 sn, Yol Azığı, Dinç süresi, günlük stok).
- `game.inventory = {items:{id:adet}, equip:{weapon, armor, charm}, chests:{id:1}, stock:{borin:{}, inn:{}}, stockDay, rested}`. Başlangıç: Gezgin Kılıcı (kuşanılı) + 2 merhem.
- Katalog `ITEMS` (cat: weapon | gear | use | loot). Donanım etkisi **yalnızca** `player.mods` üzerinden (addModSource): çarpanlar çarpılır, `resist` toplanır (tavan 0,75), `burnOnHit` en büyüğü.
- API: `count, add, take, equip(id), unequip(slot), use(id), buy(shop,id), sell(shop,id), canBuy, canSell, canEquip, buyPrice, sellPrice, open(), openTrade('borin'|'inn'), close(), isOpen(), innMenu(game), rest(game,'room'|'hearth'), chests(), keeper()`.
- Fiyat: satış = fiyat × (donanım/tüketilebilir 0,4 · değerli 1,0) × `mods.sellBonus`; değerli ganimet her satışta %18 ucuzlar (taban %30, `inventory.sold`; oynanışla 60 sn'de bir satış erir, gün/uyku sıfırlamaz). `dropLoot(game,x,y,id)` yere kese bırakır. Seviye şartlı eşya o seviyeden önce alınamaz/kuşanılamaz. Satılan donanım tezgâha geri döner; tüketilebilirler her gün yenilenir.
- Çalışma saatleri (P2.2): `shopOpen(game, 'borin'|'inn')`, `HOURS` — Borin 06–21, han tezgâhı 06–24. Yalnız ticaret seçeneği kapanır (diyalogda kapalı etiketi);
  görev, bileme, diyalog, oda ve ocak her saat açık; `buy/sell/openTrade` API'si saat denetlemez. Borin ve Yolcu yerinden ayrılmaz (gece Borin "Zzz").
- Kızıl Han (Hancı Mera): oda 25 altın (tam iyileşme, sabah 07:00, 240 sn Dinç: dayanıklılık/mana yenilenmesi ×1,3, otomatik kayıt), ocak başı 10 altın (%50 can, +1 saat). Aranırken kapalı. Yolcu'nun dinlen seçeneği buraya yönlendirir.
- Sandıklar (5): açılınca altın + eşya + 20 tecrübe; kamp sandığı lider ölene dek, harabe sandığı Yıldız Taşı uyanana dek kilitli; vadi sandığı kaya ile örtülü (telekinezi). Haydutlar %35 ganimet kesesi düşürür (kayda girmez, 90 sn).
- Kayıt bölümü `inventory` (order 36). Eski kayıtlarda yoksa başlangıç heybesi verilir.
- UI: `I` heybe paneli (sekmeler, kuşanılanlar, özellik tablosu, kıyaslı ayrıntı), ticaret modu (tezgâh + heybe), HUD hızlı yuvalar (`.qslots`).
### LV.Wildlife (wildlife.js) — yaşayan dünya (P1.4)
`init(game)` (main boot: Inventory.init'ten sonra, Save.init'ten önce; varlıkları anahtarsızdır), `update(game,dt)` (saniyede bir yönetici).
- Hayvanlar `Animal extends LV.Entities.NPC`, `e.wild = true`, türler `wolf` / `boar` / `deer` (`SPECIES`). Bölgeler dünya karolarından deterministik seçilir (kurt: kuzey ağaçlığı 2×3, geyik: çayır 3 sürü, domuz: 3 bölge), kasaba/kamp/harabe/nehir dışında.
  Kurt: sürü saldırısı, gece daha uzaktan fark eder ve sert ısırır, can %30'un altında kaçar, geyik avlar; kovalamada `Nav.navTo` (düz görüşte doğrudan,
  ağaç/kaya arkasındaki hedefe dolanır — final denetimi D3). Domuz: bölgesine girene uyarır → hücum (darbe) → toparlanır; kaçmaz. Geyik: sürüce kaçar (atlıya daha erken), kurttan da kaçar.
- Av: oyuncunun öldürdüğü hayvan `Inventory.dropLoot` ile kese bırakır (kurt postu, domuz dişi, geyik boynuzu yalnızca erkekte, av eti). Ateşle öldürülen kurdun postu yanar.
- Yeniden doğma, yönetici saati `worldH` ile ölçülür: takvim saatinin artışı, ama tek seferde en çok 3 saat sayılır (handa uyku zamanlayıcıları atlatmaz). bölge, ölümden sonra türe göre 9–14 saat geçince ve **yalnızca görüş dışında** (kamera + 160 px dışı, oyuncudan ≥620 px) dolar.
  Kamp tamamen boşaldıktan 36 saat sonra 3 haydut + 1 çavuşla dolar (lider `banditLeader` asla dönmez). Yol kesici grubu (2–3) en erken 20 saatte bir, kasaba dışında, görüş dışında; 30 saat rastlanmazsa dağılır.
- Yeniden doğan haydut: `e.respawned = true` (görev sayacı yok sayar), `xpValue` 12 (çavuş 26), `goldMul` 0,6. Azalan ödül: çarpan ×max(0,3, 1 − 0,05·k); k her öldürmede `baseXp/12` artar, oynanışta 40 sn'de 1 erir (`onDeath`, `kill` olayından önce). Başkasının öldürdüğü yeniden doğan haydut altın/kese bırakmaz.
- Sınırlar: yönetilen hayvan + haydut ≤ 26; oyuncudan 1900 px ötesi uyur (AI yok).
- Kayıt bölümü `wildlife` (order 37): zamanlayıcılar, bölge `nextAt`, canlı hayvan ve yeniden doğan haydut konumları. Eski kayıtlarda yoksa başlangıç nüfusu kalır, kamp sayacı ilk güncellemede başlar.
  Haydut kaydı P2.1'den beri `v: 'a'|'s'|0` (tür) taşır; `v` yoksa çavuş → kalkanlı, diğerleri baltalı (şema değişmedi). Dönen kamp: çavuş (kalkanlı) + okçu + 2 baltalı; yol kesici grubunun 3. üyesi okçu.
- Kurt ısırığı oyuncuya jeton + sarı gösterge ile; domuz hücumu turuncu çizgi ile önceden gösterilir ve `guardBreak` taşır (bloklanırsa savunma kırılır).
- Olaylarla değil `LV.Combat.applyDamage` ile saldırır; `Combat` `target.goldMul`'u altın düşürmede çarpan olarak kullanır.
### LV.Save (save.js) — kayıt sistemi
Kayıt = `{v: SCHEMA, meta: {savedAt, day, time, region, gold, quests, done, playTime}, sections: {id: veri}}`, localStorage `lv.save.<yuva>`.
Yuvalar: `auto` (otomatik), `quick` (F5/F9), `1`–`3` (Duraklat → Kaydet/Yükle). Başlıkta "Devam Et" en yeni kaydı açar.
- `init(game)` (main boot sonunda) — anahtar atar, temel karoları saklar, UI düğmelerini ekler, bekleyen yüklemeyi uygular.
- `update(game, dt)` (main.step, Quests.update'ten sonra) — `game.playTime`, 120 sn'de bir ve `quest` olayından 1 sn sonra otomatik kayıt; sayfa kapanırken (`pagehide`) `auto` yazılır.
- `register(id, {save(game) → JSON, load(game, data, v)}, order=50)` — **yeni sistemler (envanter, ekonomi, ilerleme) kendi bölümlerini `init` içinde böyle ekler.**
  Çekirdek bölümler: `time` 10, `world` 20 (üretilmiş haritadan farklı karolar), `entities` 30, `progress` 35 (Progression), `inventory` 36 (Inventory), `wildlife` 37 (Wildlife), `quests` 40 (Quests), `player` 90 (en son; bineğe geri bindirir).
- `save(slot) → bool`, `load(slot)`, `apply(game, data)` (yalnızca TAZE oyuna), `serialize(game)`, `canSave(game) → {ok, reason}`, `read(slot)`, `list()`, `latest()`, `remove(slot)`.
- Kurallar: aranırken, ölüyken ve başlıkta kayıt yok. Oyun içi yükleme sayfayı yeniler (`sessionStorage lv.pendingLoad`) ve kaydı yeni dünyaya uygular.
  Varlıklar `e.saveKey = 'tür#sıra'` ile eşlenir (populate sırası deterministik olmalı; yeni spawn türü eklerken `KEYED` listesine ekleyin).
  Kayıt dışı (bilinçli): aranma, yanan ateş hücreleri, yerdeki altınlar, takviye muhafızlar, AI anlık durumları.
- Şema v2 (P1.2): `MIGRATE[1]` ilerleme bölümü olmayan kayda `Progression.fromLegacy` ile tecrübe/seviye ekler. F5, yetenek paneli açıkken de çalışır.
- Şema değişince `SCHEMA`'yı artırın ve `MIGRATE[eskiSürüm] = (data) => yeniData` ekleyin; bilinmeyen bölümler yok sayılır.
- Bozuk veri (final denetimi D4): nesne olmayan bölüm atlanır (varsayılan kalır); çekirdek sayı alanları sonlu ve aralıkta değilse yok sayılır (konum harita içinde,
  gün ≥ 1, saat 0–24, max değerler > 0, altın ≥ 0); eşya adedi bilinen eşya ve 1–999; dizi beklenen alanlar dizi değilse atlanır. Uygulanamayan kayıt
  ("Devam Et"/yükleme) "Bu kayıt bozuk; açılamadı." uyarısı verir. Yeni bölüm yazarken `load` bu kurala uymalı (try/catch bölüm hatasını yalnızca yalıtır).
- Uyumluluk doğrulaması (final): P1, P2, P3 ve Pre-Final yedeklerinin gerçek kayıtları güncel sürümde hatasız açıldı (altın, XP, eşya, görev, konum, saat aynı).

## Test
`tools/smoke.ps1` başsız Chrome ile `tools/smoke.html` senaryosunu çalıştırır ve rapor basar (hatalar, kontrol listesi, kare süresi).
P4 kapanış D1'den beri 143 kontrol (sonda `input:` 1 + `mount:` 1; `justice:` önekli 9 adalet, `puzzle:` önekli 8 bulmaca, `story:` önekli 9 hikâye + `story-final:` önekli 6 final, `side:` önekli 17 yan görev, `explore:` önekli 8 keşif, `weather:` önekli 3 hava, `music:` önekli 3 müzik, `settings:` 2 + `anim:` 1 testi — listenin sonunda, `Story.reset`/`Side.reset` ile başlar; son kontrol yüzbaşıyı öldürür; envanter testi 8 sandık bekler). Yan görev testleri Sevim'i ve yüzbaşıyı (`KEEP`) gerekirse diriltir, Deniz testleri inin kurtlarını kaldırır. `check` her adalet dışı testten önce `justice.bounty/rep`'i sıfırlar (kalıcı durum sızmasın). Kurt/domuz testleri önceki yangın testlerinin rastgele ateşine karşı korunur; nadir rastlantısal başarısızlıkta `info.wolfBite`/`info.boar` izine bakın.
Performans ölçümü (Playwright): `game.tick` sarmalamak gerçek döngüyü ölçmez (main kendi kapanımındaki `tick`'i çağırır); sayfa yüklenmeden
`requestAnimationFrame` sarılıp yalnızca adı `frame` olan geri çağrı süresi ölçülür. Aynı oturumda boş sayfa FPS'i de alınır (makine yenileme hızı sınırı).
Kendi modülünüzü yazdıktan sonra çalıştırın; diğer modüller henüz yoksa ilgili kontroller başarısız olur — **yalnızca kendi alanınızdaki hatalara bakın**.

# Law of the Vale — Vadi'nin Yasası: Kül ve Taç

**v1.0.0** · Tarayıcıda çalışan, tamamen vanilla JavaScript ile yazılmış, yukarıdan bakışlı 2D orta çağ açık dünya aksiyon RPG'si.
A top-down 2D medieval open-world action RPG, written entirely in vanilla JavaScript and played in the browser.

![Başlık ekranı / Title screen](docs/screenshots/01-title.jpg)

[Türkçe](#türkçe) · [English](#english)

---

## Türkçe

### Tanıtım
Taç altmış yıl önce bir yangında ikiye bölündü. O günden beri Fısıldayan Vadi'de yasa bir kâğıt parçasından ibaret: kasabada Kral'ın muhafızları nöbet tutuyor, kuzeyde haydutlar yolu kesiyor, harabelerdeki kadim dikilitaşlar da geceleri yeniden parlamaya başladı. Oakhaven'a tam o gece gelen bir yolcu olarak kılıcını, ateşini ve zihnini kullanacak, sonunda tacın kimin olacağına sen karar vereceksin.

Grafikler, sesler ve müzik hazır dosya kullanmıyor; hepsi kodla, prosedürel olarak üretiliyor. Oyun hiçbir kütüphane, motor, yazı tipi ya da dış dosya kullanmaz ve `index.html` çift tıklanarak çalışır.

### Ekran görüntüleri
| | |
|---|---|
| ![Kasaba, gündüz](docs/screenshots/02-town-day.jpg) | ![Kızıl Han önü, gece](docs/screenshots/04-town-night.jpg) |
| Oakhaven Kasabası, gündüz | Kızıl Han önü, gece; fenerler ve görüş halkası |
| ![Diyalog](docs/screenshots/03-dialogue.jpg) | ![Ateş](docs/screenshots/05-fire.jpg) |
| Dallı diyaloglar (Demirci Borin) | Ateş Kıvılcımı kuru otu tutuşturur, yangın rüzgârla yayılır |
| ![Fırtına](docs/screenshots/06-storm-night.jpg) | ![Harita](docs/screenshots/07-map.jpg) |
| Fırtınalı gece, orman | Vadi haritası ve görev işaretleri |

![Yetenekler](docs/screenshots/08-skills.jpg)

Görüntüler oyunun kendisinden alındı. Sahneyi kurmak için konum ve saat test araçlarıyla ayarlandı; görüntüler üzerinde düzenleme yapılmadı.

### Öne çıkan özellikler
- **Açık dünya:** Kasaba, Kızıl Han, Fısıldayan Vadi, Gümüşsu Nehri ve köprüleri, haydut kampı, kadim harabeler. Harita deterministik olarak üretilir.
- **Yaşayan kasaba:** Köylüler meslek ve saatlerine göre işe gider, akşam hana uğrar, gece evlerinde uyur. Muhafızlar gündüz ve gece farklı rotalarda devriye gezer.
- **Savaş:**
  - Kılıç, blok ve zamanlamalı savuşturma, atılma.
  - Okçu, kalkanlı ve baltalı haydutlar, bir de lider. Saldırılar önceden okunur biçimde gösterilir.
- **Element büyüleri:**
  - Ateş Kıvılcımı: karo tabanlı yangın ve rüzgârla yayılma. Yağ fıçısı patlatabilir.
  - Telekinezi: kaya ve fıçı kaldırıp fırlatma.
  - Yağmur ateşi söndürür.
- **Kraliyet aranma sistemi:**
  - Tanıklar ve muhafız görüşü, ısı ve soğuma.
  - Kaçış yolları: teslim olmak, ceza ödemek, rüşvet ya da zindan.
  - Kasaba itibarı.
- **Binekler:** At ve erzak arabası. Sahipli bineği almak hırsızlıktır.
- **Yaşayan vahşi doğa:** Kurt sürüleri, yaban domuzları, geyikler. Haydut kampı zamanla yeniden dolar; doğma her zaman görüş dışında olur.
- **Gelişim:**
  - Tecrübe ve seviye.
  - Dört dallı yetenek ağacı: Çelik, Kor, Zihin, Eyer.
  - Heybe, kuşanma, Borin'in demirhanesi ve han tezgâhı.
- **Bulmacalar:** Harabelerde ateş ve telekinezi gerektiren üç oda.
- **Keşif:** Lore notları, Not Defteri, keşfedilecek yerler, üç gizli alan (ateşle, telekinezi ile ve gece açılan) ve bütün notları okuyana bir ödül.
- **Atmosfer:**
  - Gece-gündüz döngüsü ve dinamik ışık.
  - Hava durumu: açık, bulutlu, yağmurlu, fırtınalı.
  - Prosedürel müzik: gündüz, gece ve dövüş katmanları.
- **Kayıt sistemi:** Otomatik kayıt, hızlı kayıt ve üç elle kayıt yuvası. Kayıtlar sürümlüdür; bozuk kayıtlar güvenle reddedilir.
- **Ayarlar:** Ses kanalları, parçacık kalitesi, ekran sarsıntısı.

### İçerik (sürprizsiz)
- **Ana hikâye "Kül ve Taç":** Birkaç adımdan oluşan bir zincir, geri dönüşü olmayan bir seçim ve gece finali. Üç farklı son var; her biri dünyayı kalıcı olarak değiştirir.
- **Dört yan görev:** Her biri farklı bir sistemi kullanır: soruşturma, ticaret ve diyalog, araba eskortu ve yol açma, iz sürme ve koruma.
- **Hikâye dışında:** Serbest oyun, av, hazine ve keşif.

### Kontroller
| Tuş | İşlev |
|---|---|
| WASD | Hareket |
| Sol tık | Kılıç |
| Sağ tık (basılı) | Blok (doğru anda: savuşturma) |
| Shift | Atılma |
| 1 | Ateş Kıvılcımı |
| 2 (basılı) | Telekinezi |
| E | Etkileşim / bin / in |
| M | Harita |
| I | Heybe |
| K | Yetenekler |
| Esc | Menü (Devam, Kaydet, Yükle, Yetenekler, Ayarlar, Kontroller) |
| F5 / F9 | Hızlı kayıt / hızlı yükleme |

### Çalıştırma
1. Depoyu indir ya da klonla.
2. `index.html` dosyasını Chrome ya da Edge ile aç. Test edilen tarayıcı Chrome; Firefox ve Safari denenmedi.
3. Başlık ekranında **Yolculuğa Başla**'ya bas ya da Enter tuşuna bas.

Kurulum, derleme, sunucu ya da internet bağlantısı gerekmez; oyun `file://` üzerinden çalışır. Kayıtlar tarayıcının yerel deposunda (localStorage) tutulur.

### Teknolojiler
- HTML5 Canvas 2D (çizim tamamen prosedürel, görüntü dosyası yok)
- Vanilla JavaScript (ES2017+), IIFE modüller, tek `window.LV` ad alanı
- Web Audio API (ses efektleri ve müzik gerçek zamanlı sentezlenir)
- CSS3 (arayüz)
- Dış bağımlılık, paket yöneticisi ya da derleme adımı yok

### Mimari
Her modül bir IIFE olarak `window.LV` altına kendi API'sini koyar. Modüller arasındaki sözleşme [`CONTRACT.md`](CONTRACT.md) dosyasında tanımlıdır.

| Dosya | Sorumluluk |
|---|---|
| `js/config.js` | Global sabitler, `window.LV` ad alanı |
| `js/utils.js` | Matematik, rastgelelik, gürültü, olay yayıcı, uzamsal ızgara |
| `js/input.js` | Klavye ve fare girdisi |
| `js/entity.js` | Tüm dünya nesnelerinin taban sınıfı |
| `js/physics.js` | Karo çarpışması, varlık ayrıştırması, görüş hattı |
| `js/particles.js` | Havuzlu parçacıklar ve yüzen metinler |
| `js/world.js` | Deterministik harita üretimi, parça önbellekli zemin çizimi |
| `js/entities.js` | Oyuncu, binekler, köylüler, muhafızlar, haydutlar |
| `js/combat.js` | Hasar, saldırı jetonları, hazırlık göstergeleri |
| `js/elements.js` | Ateş, yangın, rüzgâr, patlama, telekinezi, etkileşimli nesneler |
| `js/nav.js` | 8 yönlü A* yol bulma, bölge etiketleri, istek kuyruğu |
| `js/lighting.js` | Gece-gündüz döngüsü ve ışık maskesi |
| `js/weather.js` | Hava durumu |
| `js/wanted.js` | Aranma seviyesi, adalet sistemi |
| `js/wildlife.js` | Vahşi hayvanlar, yeniden doğan haydutlar |
| `js/progression.js` | Tecrübe, seviye, yetenek ağacı |
| `js/inventory.js` | Eşyalar, ekonomi, dükkânlar, han |
| `js/quests.js` | Görev çatısı, temel görevler, diyaloglar |
| `js/story.js` | Ana hikâye ve final |
| `js/sidequests.js` | Yan görevler |
| `js/puzzles.js` | Harabe bulmacaları |
| `js/explore.js` | Lore notları, yerler, gizli alanlar |
| `js/audio.js` | Ses efekti ve müzik sentezi |
| `js/save.js` | Sürümlü kayıt / yükleme |
| `js/ui.js` | HUD, diyalog, menüler, minimap, büyük harita |
| `js/main.js` | Oyun döngüsü, kamera, çizim sırası |

### Test ve kalite güvencesi
- `tools/smoke.html` dosyası oyunu tarayıcıda sürer ve **148 otomatik kontrol** çalıştırır. Kapsadığı alanlar: savaş, yapay zekâ, yol bulma, aranma sistemi, ekonomi, görevler, üç son, dört yan görev, kayıt bütünlüğü, bozuk kayıt dayanıklılığı, ayarlar, performans bütçeleri.
- Smoke testini başsız (headless) Chrome veya Edge ile çalıştırmak için:
  ```powershell
  powershell -ExecutionPolicy Bypass -File tools\smoke.ps1
  ```
  Çıktı, her kontrolün sonucunu ve tanı izlerini içeren bir JSON raporudur. Testler kullanıcının kayıtlarına dokunmaz; her koşu geçici, boş bir tarayıcı profiliyle yapılır.
- v1.0.0 için son doğrulama: 4 temiz koşunun hepsi 148/148 geçti, konsol hatası 0. Ayrıca Playwright ile uzun oynanış botları koşuldu: ana hikâye, yan görevler, keşif, kayıt akışı. Ayrıntılar [`FINAL_REPORT.md`](FINAL_REPORT.md) dosyasında.
- Performans (masaüstü Chrome): karede ortalama 0,4–1,3 ms JS süresi, p99 ≤ 2,6 ms. JS heap uzun oturumda 14 MB'ta sabit kalıyor.

### Bilinen sınırlamalar
- Yalnız masaüstü tarayıcı ve klavye-fare için tasarlandı; dokunmatik ve gamepad desteği yok.
- Kayıtlar tarayıcıya bağlıdır. Tarayıcı verisini temizlemek kayıtları siler, başka tarayıcıya taşınmaz.
- Bir bölgeye ilk ışınlanma (yükleme, yeniden doğuş) tek karelik kısa bir takılma yapabilir.
- Ses ve müzik kalitesi otomatik testlerle yalnız sayısal olarak doğrulanabilir.
- Arayüz Türkçedir.
- Diğer küçük notlar ve teknik borç: [`ROADMAP.md`](ROADMAP.md).

### Geliştirme durumu
v1.0.0, oyunun tamamlanmış ilk sürümüdür. Geliştirme dört aşamada (P1–P4) yapıldı, ardından final düzeltme partileri (D1–D8) ve bağımsız bir kod denetimi geldi. Değişiklik geçmişi için [`CHANGELOG.md`](CHANGELOG.md) dosyasına bak.

| Dosya | İçerik |
|---|---|
| [`CONTRACT.md`](CONTRACT.md) | Modül sözleşmesi (otoriter teknik referans) |
| [`ROADMAP.md`](ROADMAP.md) | Aşamalar, ölçümler, teknik borç |
| [`FINAL_REPORT.md`](FINAL_REPORT.md) | v1.0.0 final doğrulama raporu |
| [`FINAL_PROGRESS.md`](FINAL_PROGRESS.md) | Final oturumunun ayrıntılı çalışma günlüğü |
| [`CLAUDE.md`](CLAUDE.md) | Yapay zekâ destekli geliştirme için proje kuralları |

**Lisans:** Henüz bir lisans seçilmedi. Lisans eklenene kadar tüm hakları saklıdır.

---

## English

### About
Sixty years ago the crown split in two in a fire. Since then the law of the Whispering Vale has been little more than ink. The King's guards watch the town of Oakhaven, bandits hold the northern road, and the ancient obelisks in the ruins have started to glow again at night. You arrive on exactly that night. With your sword, your fire and your mind you will decide who the crown belongs to.

Nothing in the game comes from asset files: graphics, sound and music are all generated procedurally in code. The game uses no libraries, engines, fonts or external files, and runs by opening `index.html`.

### Highlights
- **Open world:** A town, an inn, the Whispering Vale, the Silverwater river and its bridges, a bandit camp and ancient ruins, generated deterministically.
- **Living town:** Villagers keep daily schedules (work, tavern, sleep). Guards patrol different day and night routes.
- **Combat:**
  - Sword, block with timed parry, dodge.
  - Archer, shield and axe bandits plus a leader, all with readable attack telegraphs.
- **Elemental magic:**
  - Fire Spark: tile-based fire spread with wind; explosive oil barrels.
  - Telekinesis: lift and throw rocks and barrels.
  - Rain puts fires out.
- **Royal wanted system:** Witnesses, guard sight, heat and cool-down. Ways out: surrender, fine, bribe or jail. Town reputation.
- **Mounts:** Horse and supply cart. Taking an owned mount counts as theft.
- **Wildlife and respawn:** Wolf packs, boars and deer. The bandit camp refills over time, always out of sight.
- **Progression:** XP and levels, a four-branch skill tree, inventory, equipment and shops.
- **Puzzles:** Three ruin rooms solved with fire and telekinesis.
- **Exploration:** Lore notes, a journal, discoverable places, three hidden areas (opened by fire, by telekinesis, and only at night) and a reward for reading every note.
- **Atmosphere:** Day/night cycle with dynamic lighting, weather (clear, cloudy, rain, storm), and layered procedural music for day, night and combat.
- **Saving:** Auto, quick and three manual slots. Saves are versioned, and corrupt saves are rejected safely.

### Content (spoiler-free)
- **Main story "Ash and Crown":** A multi-step quest chain with an irreversible choice and a night-time finale. Three distinct endings, each changing the world permanently.
- **Four side quests:** Each built around a different system: investigation, trade and dialogue, cart escort and road clearing, tracking and protection.
- **Beyond the story:** Free roam, hunting, treasure and exploration.

### Controls
WASD move · Left click sword · Right click (hold) block / parry · Shift dodge · 1 Fire Spark · 2 (hold) Telekinesis · E interact / mount · M map · I inventory · K skills · Esc menu · F5 / F9 quick save / quick load.

### Running the game
Download or clone the repository and open `index.html` in Chrome or Edge (tested in Chrome; Firefox and Safari are untested). No install, build step, server or internet connection is needed. Saves live in the browser's localStorage.

### Tech
HTML5 Canvas 2D, vanilla JavaScript with IIFE modules under a single `window.LV` namespace, the Web Audio API for synthesized sound and music, and CSS3. There are no dependencies and no build step. The module contracts are documented in [`CONTRACT.md`](CONTRACT.md), in Turkish; the architecture table above lists each file's role.

### Testing
`tools/smoke.html` drives the game in a browser and runs **148 automated checks**: combat, AI, pathfinding, justice, economy, quests, all three endings, all four side quests, save integrity, corrupt-save robustness, settings and performance budgets. Run it headless:
```powershell
powershell -ExecutionPolicy Bypass -File tools\smoke.ps1
```
v1.0.0 passed 148/148 on four clean runs with zero console errors, plus long Playwright play-through bots. See [`FINAL_REPORT.md`](FINAL_REPORT.md) (Turkish).

### Known limitations
- Built for desktop browsers with keyboard and mouse; no touch or gamepad support.
- The in-game UI is Turkish only.
- Saves are tied to the browser.
- Sound and music quality can only be verified numerically by the automated tests.

### Status
v1.0.0 is the first complete release. History: [`CHANGELOG.md`](CHANGELOG.md).

**License:** No license has been chosen yet. All rights reserved until one is added.

# Değişiklik Günlüğü / Changelog

Bu dosya [Keep a Changelog](https://keepachangelog.com/tr-TR/1.1.0/) biçimini izler. Sürüm numaraları [Anlamsal Sürümleme](https://semver.org/lang/tr/) kurallarına uyar.
Ayrıntılı ölçümler: [`ROADMAP.md`](ROADMAP.md), [`FINAL_REPORT.md`](FINAL_REPORT.md).

## [Yayımlanmamış]
- Geliştirme `develop` dalında sürer.

## [1.0.0] — 2026-12-14
İlk tamamlanmış sürüm. Dört geliştirme aşaması (P1–P4), final düzeltme partileri (D1–D8) ve bağımsız bir kod denetiminden oluşur.

### P1 — Temel oyun döngüsü
- **Kayıt / yükleme:** localStorage tabanlı, sürümlü şema, modül bölümleri, otomatik ve elle kayıt.
- **İlerleme:** Tecrübe, seviye ve dört dallı yetenek ağacı (kılıç, ateş, telekinezi, binicilik). Etkiler yalnız `player.mods` üzerinden işler.
- **Envanter ve ekonomi:** İksirler, silah, zırh ve tılsımlar; Borin'in demirhanesi, Kızıl Han tezgâhı, ganimet sandıkları.
- **Yaşayan dünya:** Haydut kampı zamanla yeniden dolar, yol kesiciler çıkar; kurt, yaban domuzu ve geyik bölgeleri var. Doğma yalnız görüş dışında olur.

### P2 — Oynanış derinliği
- **Savaş:**
  - Blok, savuşturma ve karşı darbe.
  - Okçu ve kalkanlı haydutlar; lider Kara Doruk'un özel saldırısı.
  - Saldırı jetonları ve okunur hazırlık işaretleri.
- **Yapay zekâ:**
  - Karo tabanlı A* yol bulma (`js/nav.js`).
  - 12 köylüde günlük meslek düzeni; muhafızlarda gece rotaları.
  - Haydutlarda kuşatma ve geri çekilme.
- **Aranma sistemi:** Teslim olma, ceza, rüşvet ve zindan; suçun kalıcı itibar etkisi.
- **Harabe bulmacaları:** Kor Kapısı, Batık Kapı ve Yıldız Mahzeni.

### P3 — İçerik ve hikâye
- **Ana hikâye "Kül ve Taç":** Dört adımlık zincir, geri alınamaz seçim, gece finali (dalgalar ve Kül Yeminlisi) ve üç son (Kral, Vadi, Borin).
- **Dört yan görev:** Kül Kokan Saman, Kadehteki Arma, Gümüşsu Seferi, Dönmeyen Nöbetçi.
- **Keşif:** Lore notları, Not Defteri, adlı yerler, üç gizli alan ve Kronikçi Mührü.

### P4 — Cila
- **Prosedürel müzik:** Gündüz, gece ve dövüş katmanları.
- **Hava durumu:** Açık, bulutlu, yağmurlu, fırtınalı. Yağmur ateşi söndürür, şimşek çakar.
- **Ayarlar menüsü:** Ses kanalları, parçacık kalitesi, ekran sarsıntısı.
- **Animasyonlar:** Vurulma ve ölüm animasyonları.

### Final düzeltmeleri (D1–D8)
#### Düzeltildi
- **D1 Girdi:**
  - Harita açıkken `1` tuşu ve tıklama oyuna sızıyordu.
  - Yavaş ya da duran bineğe yürüyen NPC ezilme hasarı alıyor, suç yazılıyordu.
- **D2 Yol bulma ve eskort:**
  - Ulaşılamaz hedefler A* kuyruğunu tıkıyordu (170 → 11 adım).
  - Eskort kurtları hiç saldırmıyordu (NaN hedef).
  - Deniz'in kurtarılması görünür biçimde oluyordu.
  - Erzak arabası için geniş rota eklendi.
- **D3 Kurt kovalaması:** Kurtlar ağaç perdesinin arkasındaki oyuncuya ulaşamıyordu; artık yol bulmayla kovalıyorlar.
- **D4 Kayıt dayanıklılığı:**
  - Bozuk kayıt değerleri NaN konum, negatif altın ve eşya taşması üretiyordu.
  - Bozuk yuva artık açık bir uyarı veriyor.
- **D6 Görev ve içerik akışı:**
  - Kilitlenme ve akış hataları: Kadehteki Arma adımı yutuluyordu, Saman görevi verenin ölümüyle kilitleniyordu, final hedefi yanlış görünüyordu, parça yanlış yerde beliriyordu.
  - Eskortta görev işareti yanlış yeri gösteriyordu.
  - 13 metin tutarlılığı düzeltmesi.
- **D7 Görsel ve arayüz:**
  - Duraklatma menüsünde "NaN%" düğmeleri.
  - Duraklatma ya da diyalogda şimşek parlaması donuyordu.
  - Harita etiketi görev işaretiyle çakışıyordu.
  - Sessiz müzik katmanlarına otomasyon olayları birikiyordu.
- **Bağımsız denetim:**
  - Zindan çalınan bineği ahırına döndürmüyordu.
  - Yerinden edilen köylü sokakta uyuyor, suçlara tanık olmuyordu.
  - Atlıyken yükleme ve bozuk hayvan/haydut konumları güvenli değildi.
  - Yalnız metni değişen görev hedefi HUD'da güncellenmiyordu.
  - Yüzbaşının yerine bakan muhafız onun adıyla konuşuyordu.
  - Üç metin hatası.

#### Değişti (denge, D5)
| Ayar | Önce | Sonra |
|---|---|---|
| Kül Yeminlisi hafif vuruşla sersemleme | %76 | %11 |
| Kül Yeminlisi %30 canda kaçma | Var | Kaldırıldı |
| Ceza ödeme itibarı | +2 | +5 |
| Zindan can tabanı | %60 | %35 |
| Kor Yüreği yetenek kademesi | +%12 | +%15 |

#### Doğrulandı
- **D8 Performans ve bellek:** Karede ortalama 0,4–1,3 ms JS süresi, p99 ≤ 2,6 ms. JS heap 14 MB'ta sabit kaldı; optimizasyon gerekmedi.
- **Smoke:** 148 otomatik kontrol, 4 temiz koşuda 148/148, konsol hatası 0.
- **Uzun oynanış:** Ana hikâye (Vadi sonu), yan görevler, keşif ve kayıt akışı Playwright botlarıyla oynandı.

#### Test altyapısı
- Smoke testleri birbirinden yalıtıldı: güvenli nokta, yangının sönmesini bekleme, aktörsüz atış hattı.
- Kalıcı tanı izleri eklendi: oyuncu hasar izi, görev veren hasar izi, LOD ve eskort izleri.
- Yeni kontroller: nav regresyonu, ağaç perdesindeki kurt, bozuk kayıt, ayar etiketleri, denetim regresyonları.

[Yayımlanmamış]: https://github.com/ayzkts/law-of-the-vale/compare/v1.0.0...develop
[1.0.0]: https://github.com/ayzkts/law-of-the-vale/releases/tag/v1.0.0

# FINAL_PROGRESS — Otonom final geliştirmesi (başlangıç 2026-12-14 01:57)

Bağlam kaybolursa: CLAUDE.md, CONTRACT.md, ROADMAP.md ve bu dosyayı oku, "Sonraki adım"dan devam et.
Yetki (kullanıcı, 2026-12-14): süre sınırı yok, parti onayı yok; küçük gerekçeli denge düzenlemesi serbest; büyük tasarım/kapsam değişikliği yok;
korumalı dosyada yalnız doğrulanmış hata için minimal değişiklik (önce yedek `tools/_protected_bak/`, gerekçe buraya).
Araçlar (geçici, scratchpad): `multi_smoke.ps1 -N 4 -Tag x -root <proje>` paralel smoke; Playwright betikleri scratchpad'de.

## Görev listesi
| # | İş | Durum |
|---|---|---|
| 0 | Yedek `<Masaüstü>\Law of the Vale - Pre Final Backup` (47 dosya, 0 hash farkı) | ✅ |
| 1 | D1 sonrası 4'lü smoke hatası | ✅ kök neden + test düzeltmesi |
| 2 | D2 nav / binek / araba / eskort | ✅ |
| 3 | D3 aralıklı smoke kök nedenleri | ✅ (köylü LOD üremedi, iz kalıcı) |
| 4 | D4 kayıt/yükleme bütünlüğü | ✅ |
| 5 | D5 denge | ✅ (smoke h doğruluyor) |
| 6 | D6 hikâye, yan görev, içerik | ✅ 20 bulgu uygulandı |
| 7 | D7 entegrasyon + görsel cila | ✅ 3 gerçek hata (NaN% düğme, şimşek donması, harita etiketi) + müzik borcu |
| 8 | D8 performans/bellek | ✅ |
| 9 | Bağımsız final denetimi | ✅ 9/10 bulgu onaylandı ve uygulandı; botlar + final smoke N 4×148/148 |
| 10 | Final sürümü (<Masaüstü>\Law of the Vale - Final Release), başlatıcı, FINAL_REPORT.md | ✅ |

## Bulunan hatalar ve kök nedenler
### Gerçek oyun hataları (düzeltildi)
- (D1) Harita açıkken `1` büyü + tuval tıklaması saldırı — ui.js.
- (D1) Yavaş/duran bineğe yürüyen NPC ezilme hasarı + suç — entities.js.
- (D2) **Nav açlığı:** ulaşılamaz hedef A*'ta 12.000 düğüm yakıyor (≈8 adım), FIFO kuyrukta arkadakileri bekletiyordu; kovalayan NPC'ler her 0,35 sn
  isteğini iptal edip kuyruğun sonuna ekliyordu; aynı istekler yinelenen arama yapıyordu. Ölçüm (gerçek Chrome, 20 ulaşılamaz + 1 normal istek):
  önce 170 adım / 240.020 düğüm, sonra 11 adım / 6.882 düğüm. Düzeltme (nav.js): bağlı bölge etiketi (farklı bölge → anında red),
  hedef çitin/suyun öte yakasındaysa aynı bölgedeki en yakın karo, bekleyen isteği yerinde yeniden hedefleme (`retarget`), kuyruktan alırken önbellek.
  Smoke `nav: per-step…` hatasının yolu: (30,30) isteği kuyrukta oyun NPC'lerinin uzun/başarısız aramalarının arkasında 200 kareyi aşıyordu.
- (D2) **Eskort kurtları hiç saldırmıyordu (P3.10'dan beri):** `spawnWolves` bölgesinde `id` yok → `engage` yayılma açısı NaN → hedef NaN, kurtlar
  yerinde sayıyordu (40 sn mesafe sabit 388/338 px). Düzeltme: sidequests.js bölgeye `id: 97`, wildlife.js `(terr.id || 0)`.
- (D2) Deniz geride kalıyor, kurtarma oyuncunun 70 px arkasına (görünür): hız kademeleri (1,45× / 2,25× / 2,6× ≈ 90/140/161 px/sn) +
  `rescueSpot` (oyuncunun Deniz tarafında, aynı yürünür bölge, kamera dışı). Ölçüm (aynı bot, beklemeyen oyuncu): eski 4 kurtarma (hepsi görünür),
  yeni 1 kurtarma (görüş dışı). Tehdit altında: kurtlar gerçekten saldırdı, gerçek savaşla öldürüldü; sargı bir kez kurt saldırısıyla kesildi, ikinci denemede
  2 kurt yakındayken tamamlandı; merhem yolu da tehdit altında çalıştı; oyuncuya bağışıklık yok.
- (D2) Araba için geniş rota: `Nav.request(..., {wide: true, r ≤ 22})` duvar/çit dibindeki karolardan geçmez (oyunda yalnız bot/AI kullanır).
  Sürüş testi (depo → Kuzey Ağılı, köprü): araba eski rota 2 takılma / 42 sn, geniş rota 1 / 38,6 sn; at 0 takılma ikisinde de.

- (D3) **Kurt ağaç arkasındaki oyuncuya ulaşamıyordu:** `engage` yalnız yönelme (steerTo) kullanıyordu; 5 karoluk ağaç perdesinin arkasındaki
  oyuncuyu 10 sn (600 kare) boyunca ısıramadı (eski kod, kontrollü sahne). Düzeltme (wildlife.js): kovalamada `Nav.navTo` (düz görüşte A*'sız, yoksa dolanır).
  Sonra: 3/5 karo perde, ofsetli/ofsetsiz 4 sahnede 88–116 karede ısırma. Smoke `f-2` hatasının izi (kurt aggro, 60 px, bekleme 0, 240 karede ısırık yok) buna uyuyor.
  Yeni smoke kontrolü: `wild: aggroed wolf paths around a tree screen…`.
- (D4) **Bozuk kayıt dayanıklılığı:** fuzz (14 bölüm × 7 bozuk değer + alanlar + envanter adetleri): önce 23 bozuk durum (NaN konum, gün −1,
  maxHp −1, altın −1, `1e12` merhem → `|0` taşmasıyla −727.379.968 adet) + 38 konsol hatası; sonra 0 bozuk durum, 0 hata (bozuk bölüm atlanır,
  sayı alanları sonlu/aralık denetimli, eşya adedi ≤ 999). save.js, inventory.js, progression.js, wildlife.js, quests.js. Bozuk yuvadan "Devam Et" artık
  sessiz kalmıyor: "Bu kayıt bozuk; açılamadı." Yuva bilgisi HTML kaçışlı. Yeni smoke kontrolü: `save: corrupt values keep safe state…`.

### Test otomasyonu hataları (düzeltildi)
- Nöbetçi smoke kontrolü eski "kurtarma 160 px içinde" varsayımını kullanıyordu → yeni sözleşme: kurtarma sayılır, kayıp eşiğinin içinde, aynı bölgede, görünmez.
- Nav bütçe kontrolü (f-1 izi): 8 istek bitti, ama aynı istek önbellekte yoktu (kuyrukta 1). Önceki testlerin yangını ağaç yakınca yürünebilirlik değişir ve
  önbellek (doğru olarak) boşalır. Düzeltme: kontrol başında yangının sönmesini bekle; iz alanları (`navBudgetPre`: sürüm değişimi, yeniden kurma, önbellek).
- Han dinlenmesi: önceki testlerin ateş topu/yangın suçu aranma bırakabiliyor; aranan oyuncuyu han tasarım gereği çevirir → kontrol başında aranma sıfırlanır (iz `innPre`).
- Kamp yeniden dolması: yeniden dolan kampın kalkanlı çavuşu önden 'slash' öldürmeyi savuşturabiliyor (tasarım) → 'blast' (diğer kamp kontrolüyle aynı kural).
- Domuz hücumu: oyuncu ağaçlı hatta konursa hücum ağaca çarpar (tasarım) → hücum hattı açık yön seçilir. Kurt seçimi 'return' (koku almayan) sürüyü atlar.
- Uzak köylüler: oyuncu (80,40)'ta 10 sn hareketsiz; yakın vahşi hayvan/haydut çekilir, iz eklendi (`lod.still/st/pDead`). Bu oturumda ~30 koşuda yeniden üremedi.
- Görev verenlere (Sevim, yüzbaşı) hasar izi: `keepHits/keepDied` (hangi test, tür, kaynak, LOD); keepAlive artık yanmayı/sersemlemeyi de temizler.
  **Sonuç (g-1..g-4):** Sevim 2/4 koşuda `attack villager → wanted` testinde oyuncu kılıcıyla ölüyor (test o saatte en yakın köylüye vuruyor; 8.6–8.7 sa,
  kasabada, 20+28,7 slash). Oyun hatası değil, test kirliliği; yan görev testleri onu bilerek diriltiyor. Yüzbaşı yalnız kendi "yüzbaşı ölür" testinde ölüyor (beklenen).
- (Kendi test hatam, g koşuları) Yeni `wolf tree` kontrolü 900 px içindeki TÜM canlıları +5000 px kaydırıyordu → bir muhafız yürünemez yere düştü, devriye
  kontrolü 4/4 düştü (bad 100). Düzeltildi: yalnız vahşi hayvan/haydut kaldırılır.
- Nöbetçi kurtarma g-2'de bir kez gecikti (Deniz 4 karede kurtarılmadı, rd 899). İz eklendi (`sideN1.dz`: mod, düşmüş, sersem, yakın kurtlar); inceleniyor.
- **D1 sonrası 4'lü zincir** (hava + müzik + input + mount): kök neden — hava testi oyuncuyu `spots[0] − 700 px`'e ışınlıyordu; `spots[0]` önceki testlerin
  rastgele yaktığı karolara göre değişiyor, bazen haydut kampının içine (3624,1007) düşüyordu; hareketsiz oyuncu ~30 sn'lik bekleyişte haydutlarca öldürülüyor,
  sonraki 4 kontrol ölü oyuncuyla koşuyordu. İz: smoke `ptrace` (yeni, kalıcı) → b-1 koşusunda 4 'slash/impact' haydut vuruşu, 243 → 0.
  Kontrollü yeniden üretim: temiz oyunda aynı noktada hareketsiz oyuncu 1164 karede öldü (900 px içinde 8 haydut). D1 koduyla ilgisi yok.
  Düzeltme (yalnız smoke.html): deterministik yanmaz güvenli nokta (`safeSpot`) + çevredeki düşmanların kaldırılması (`calmAround`); başarı koşulları aynı.
- Smoke'a kalıcı iz: her kontrol sonrası oyuncu durumu (ölü/yanıyor/düşük can/aranıyor ise) + son 4 hasar (`info.ptrace`).
- Eskort/sürüş botları: 8 yönlü tuşla rota izlerken araziye saplanma (bot sorunu; geniş rota ile azaldı), sahipli arabayı çalma (kurulum hatası).

## Değiştirilen dosyalar
- D1: js/entities.js, js/ui.js, js/sidequests.js, tools/smoke.html, CONTRACT.md, ROADMAP.md
- Final: tools/smoke.html (ptrace, hava testi yalıtımı, nav regresyon kontrolü, yeni kontroller), js/nav.js, js/sidequests.js, js/wildlife.js,
  js/save.js, js/inventory.js, js/progression.js, js/quests.js, js/story.js, js/wanted.js, js/ui.js, js/entities.js, js/explore.js, js/audio.js, js/weather.js,
  CONTRACT.md, ROADMAP.md. Korumalı dosyaların hiçbiri değişmedi.

## Kararlar
- Korumalı dosya değişikliği: henüz yok.
- Nav: bölge etiketi 4-komşu (köşe kesmesiz 8 yönlü A* ile aynı erişim); 509 bölge. Etiket yalnız yürünebilirlik değişince yeniden kurulur.

## Test sonuçları
- D1 smoke: 139, 142, 139, 143 (/143).
- Teşhis koşuları (eski kod, 143): 13 koşu → 4'lü zincir 1 (b-1), nav bütçe 2 (a-2, c-3), diğerleri 143/143.
- Düzeltmeler sonrası (144 kontrol): d-1..d-4 144/144.
- e (144): 142,143,143,143 — Nöbetçi (eski kurtarma varsayımı, test) 4/4, nav bütçe 1.
- f (144): 143,143,144,144 — nav bütçe 1 (yangın → önbellek boşalması izi), kurt 1 (ağaç perdesi; oyun hatası).
- g (146): 145,144,145,145 — devriye 4/4 (kendi yeni testimin yan etkisi, düzeltildi), Nöbetçi 1. Yeni kontroller: kurt ağaç perdesi 4/4 (108 kare), bozuk kayıt 4/4.
- D4 gerçek tarayıcı: bozuk yuva → uyarı, F5/F9 5× tekrar 0 fark/0 çoğalma, ölümde kayıt engeli, Devam Et en yeni yuva, kayıtlar dururken Yeni Oyun temiz,
  ayarlar yüklemeden bağımsız; P1/P2/P3/Pre-Final kayıtları güncel sürümde açıldı. 0 konsol hatası.

## D5 denge (analiz iş akışı + çürütme doğrulaması + simülasyon)
Bir kerelik içerik ≈2580 XP → ~Sv10 (9 puan). Melee ve ateş yapıları ikisi de oynanabilir (orta seviye: melee ≈110 kâğıt DPS, ateş tek topla 75 toplam; final 11 düşman / 745 can).
| Değişiklik | Önce → sonra | Kanıt |
|---|---|---|
| Kül Yeminlisi duruşu (story.js `onHurt`) | zırh kırıkken hafif vuruş yağmurunda boss %76 sersem, oyuncuya 0 hasar → %11, 69 hasar | ash_lock.js (eski/yeni aynı sahne); ağır vuruşta sendeleme aynı (%31) |
| Kül Yeminlisi %30'da kaçma | 2,5 sn kaçıyordu (yağmur yok, vuruş yok) → kaçmaz | `retreated = true` |
| Ceza ödeme itibarı `payRep` | +2 → +5 | zindan (0 altın, anında, iyileştirir) ödeme/rüşvetten hep üstündü |
| Zindan can tabanı | %60 → %35 | altınsız iyileşme yolu (ROADMAP borcu) |
| Kor Yüreği | +%12/kademe → +%15 | yanma güçten etkilenmez; kademe toplamın yalnız %5,8'iydi |
Reddedilen: Göktaşı ×1,5 → 1,3 (çürütüldü: tek atış temel TK'nın sonucu). Kadeh 'söyle' > 'hediye' (anlatı kararı; değişmedi). Yorum: progression.js XP notu güncellendi.

## D6 içerik denetimi (statik iş akışı: 4 alan + her alan için çürütme doğrulayıcısı; 20 bulgunun 20'si onaylandı, hepsi uygulandı)
Gerçek oyun hataları:
- Kadehteki Arma: hikâye Borin diyaloğunu devralınca "(Başka bir konu)" yan görev adımını atlıyordu (Borin yolunda final gecesine dek kilit) → quests.js geri dönüş zinciri.
- Kül Kokan Saman: Seyis görevi vermeden ölürse görev kalıcı açılamıyordu → ahırdaki ipucu görevi başlatır (teslim zaten Seyis'siz çalışıyor).
- Final: dövüş sıfırlanınca/yüklenince "Gece Yıldız Taşı'na git" tamamlanmış görünüyordu → hedef dövüşe bağlı.
- Kara Doruk parçası yüklemeden sonra ceset yerine kamp başlangıcında beliriyordu → yüklemede yeniden kurulur.
- Borin "parça hazır" diyaloğunda "(Başka bir konu)" yoktu → eklendi.
- Gizli alan sandıkları Tüccar Mührü altın bonusunu yok sayıyordu → `goldFind` uygulanır.
- Eskortta Deniz düşünce görev işareti kapıyı gösteriyordu → Deniz'i gösterir.
Metin/tutarlılık: HUD "Ödülün için Demirci Borin dön" → "Ödülünü almak için dön: Demirci Borin"; Mera'nın Yolcu repliği Kral sonunda atlanır ve
"Sessiz Yolcu" der; araba çalınınca "Arabayı çalıyorlar!", suç adı "Binek hırsızlığı"; Yolcu etkileşim adı "Sessiz Yolcu" (diyalogla aynı); aranma bitince
çift bildirim kaldırıldı; erzak arabasından inişte "İn: Erzak Arabası"; Borin bileme fiyatı repliği 50; haydut ödülü bildirimi "+9" (gerçek düz artış);
yüzbaşı ölüyse Ilgın/Deniz replikleri yüzbaşıya atıf yapmaz.
Dosyalar: quests.js, story.js, sidequests.js, explore.js, ui.js, inventory.js, wanted.js, entities.js, CONTRACT.md. Doğrulama: smoke i (aşağıda).

## D7 görsel + arayüz
- Bölge panoları (8 bölge × gündüz/gece/yağmur/fırtına gece; scratchpad d7/sheet0-3.png): kasaba, Kızıl Han, haydut kampı, harabe/Yıldız Taşı, kurt ini ormanı,
  nehir/köprü, Kuzey Ağılı, güney çiftlik. Işık, fener, yağmur çizgileri, gece görüş halkası tutarlı; sanat tarzı korunuyor. Gündüz yağmurda bulut kararması
  bilinçli olarak hafif (P4 sınırı ≤ 0,22) — değiştirilmedi.
- **Gerçek arayüz hatası:** Ayarlar açılınca duraklatma menüsündeki "Kaydet"/"Yükle" düğmeleri "NaN%" oluyordu (ayar etiketleri ile save.js düğmeleri aynı
  `data-sv` özniteliği; `syncSettingsUI` hepsine yüzde yazıyordu; düğmeler çalışıyor ama adları kayboluyordu). Düzeltme ui.js: yalnız `.s-val[data-sv]`.
  Yeni smoke kontrolü: `settings: value labels never overwrite pause menu Save/Load buttons`.
- Büyük harita: görev hedefi (◆) "Haydut Kampı" yazısının üstüne biniyordu → kamp/harabe adları 3,2 karo yukarı.
- Ekranlar (d7/ui_*.png): başlık, HUD, görev listesi, heybe, yetenekler, harita, Borin diyaloğu, dükkân, duraklat, ayarlar, kayıt paneli, ölüm. DOM taşma
  taraması: yalnız iki süs `<i>` (başlık çizgisi, yetenek çubuğu parıltısı) dışarı taşıyor — görünür bozulma yok. 0 konsol hatası.
- **Gerçek görsel hata:** duraklat/diyalog bir şimşek anına denk gelirse ekran soluk beyaz parlamada donuyordu (hava `update` yalnız oyunda çalışır,
  çizim her durumda sürer). weather.js: oyun dışı durumda parlama gerçek zamanla söner. Ölçüm: duraklatma sonrası parlaklık 89 (donuk) → 50 (taban 58).
- Fırtına entegrasyonu (gerçek fare nişanı, Playwright): yağmurda ateş topu haydudu vurur (21 hasar, yanma 1,3 sn — ıslaklık kısaltır); fırtınada
  ateş topu Kül Zırhı'nı kırar (zırh 1→0, açık kalma 6,5 sn); fırtınada ölüm → Yeniden Doğ → oyun, can dolu. 0 konsol hatası.
- Müzik: etkin olmayan katman kazancı sabit okunuyordu (ROADMAP borcu) → setTargetAtTime yalnız hedef değişince (audio.js). Gerçek zaman ölçümü:
  gündüz→gece→gündüz geçişleri 0,14→0,999 ve 1→0,004; duraklatmada durum kazancı 0,35.
- Ses/müzik kalitesi dinlenerek doğrulanamaz (bu ortamda ses duyulamaz); yalnız sayısal durum testleri var.

## Performans (D8, başlıklı Chrome 158, dpr 1, ekran ~120–165 Hz; FPS farklı yenileme hızları arasında kıyaslanmadı)
Ölçüm: rAF geri çağrısı sayfa başında sarıldı → her karenin gerçek JS süresi (frame→tick→render→UI). GPU raster dahil değil.
| Senaryo | JS ort | p95 | p99 | en kötü | >16,7 ms |
|---|---|---|---|---|---|
| Boş sayfa rAF aralığı | 9,1 (aralık) | 14,5 | 14,6 | 14,6 | 0 |
| Başlık | 0,4 | 0,6 | 0,6 | 0,9 | 0 |
| Kasaba gündüz | 0,65 | 1,0 | 1,1 | 1,6 | 0 |
| Kasaba gece | 0,79 | 1,1 | 1,2 | 1,4 | 0 |
| Fırtına gece orman | 0,66 | 1,0 | 1,1 | 1,7 | 0 |
| Büyük yangın | 0,56 | 0,8 | 0,9 | 1,4 | 0 |
| Ağır dövüş (kamp + ateş topları, 908 parçacık, 128 ateş hücresi) | 1,28 | 1,8 | 2,6 | 19,0 | 1 |
| At sürüşü | 0,94 | 1,5 | 2,2 | 11,4 | 0 |
| Uzun gezinti 120 sn (12 ışınlanma) | 0,66 | 1,0 | 1,5 | 17,0 | 1 |
Tekil sıçramalar: 19 ms (ağır dövüş ilk karesi, kurulum ışınlanmasından hemen sonra) ve 17 ms (gezintide 5. ışınlanma karesi, kare 8249 ≈ 5×1650). Sürekli sorun yok;
eski 32,6 ms sıçraması yeniden görülmedi, ışınlanma/kamera atlaması türü tekil kare. Bellek: JS heap 14 MB sabit (gezinti + 6 kayıt/yükleme), varlık 237→203
(ölen hayvan/ceset temizliği; büyüme yok), nav kuyruğu 0–2, önbellek ≤ 256, parçacık gezintide 0'a döner. Kayıt boyutu ~9,6 KB (quick), ~7,8 KB (auto). 0 konsol hatası.
Başlık/fırtına/yangında rAF p99 ~27 ms görülür ama JS ≤ 1,7 ms ve başlıkta da var → tarayıcı/kompozitör kaynaklı, oyun döngüsü değil. Optimizasyona gerek görülmedi.

## Çözülemeyenler
- (yok, henüz)

## Smoke i (D6 + D7 arayüz/ses, 147 kontrol)
i-1/2/3 147/147, i-4 146/147 (`wild: wolf pack aggroes and bites`). İz: seçilen kurt sınama sırasında tutuştu (burning 1,7, hp 17,7/42), 93 px'te kaldı;
yanan hayvan tasarım gereği rastgele kaçar (wildlife.js:172) → önceki testlerin yangını = TEST kirliliği. Test başına yangının sönmesini bekleme eklendi.
(Kullanım sınırı nedeniyle ~08:15–18:00 arası çalışma durdu; 18:08'de devam.)

## Uzun oynanış botları (güncel kod, 2026-12-14 ~18:20; KISAYOLLAR: ışınlanma, can/mana doldurma, saat ayarı, +300 XP — bot raporunda listeli)
- Ana hikâye (final_play.js): Yolcu → 5 dikilitaş → Yıldız Taşı → Kara Doruk parçası → Borin/mühür → Yıldız Haritası → mahzen → Bedel → final gecesi
  gerçek dövüş (41 sn, 52 kılıç, 3 ateş topu, 9 atılma, 0 ölüm, en düşük can %53) → Vadi sonu, kitabe metni, serbest oyun. 0 hata. JS ort 1,63 ms, maks 4,8.
- Yan görevler (side_play.js): Sefer (araba sürüşü 3370 px 0 takılma, köprü yangını sonrası yol, pusu → savaş, boşaltma) + Nöbetçi (3 ipucu, eskort,
  1 kurt dövüşü, rapor 'doğru'). 0 hata. Eskortta 4 kurtarma: bot Deniz'e/ipuçlarına ışınlanıyor (kısayol), oyuncu davranışı değil.
- Keşif (explore_play.js): Ateş kovuğu (diken yalnız ateşle açılır, 3 atış) + telekinezi taşı (233 px itildi) → sandıklar 70/60 altın. Suç 0. 0 hata.
- Kare sıçraması incelemesi: keşif botunda 72 ms tek kare → ölçüm (tp_spike.js): bir bölgeye İLK ışınlanma 72/19/15 ms, aynı yerlere ikinci tur 4/8/11 ms
  → bölgenin ilk çizim önbelleği + soğuk JIT. Yürüyerek/at sürerek oynarken görülmez (D8: maks 11,4 ms). Yalnız yükleme/yeniden doğuş gibi tekil anlarda; düzeltilmedi.

## Bağımsız final denetimi (iş akışı wf_209e3195-b1a: 2 salt okunur denetçi + 2 çürütmeye çalışan doğrulayıcı; 10 bulgu → 9 onay, 1 red)
Uygulananlar (hepsi gerçek oyun hatası; korumalı dosya yok):
- CORE-1 (major) Zindan çalınan bineği ahırına döndürmüyordu: iniş `home`'u indiği yere kaydırıyor → binek kırda kalıyor, yeniden binmek yine hırsızlık.
  Düzeltme: `Mount.stable` (değişmez ahır yeri, entities.js) + jail onu kullanır (wanted.js). Smoke zindan testi artık gerçek inişi (`releaseRider`) taklit ediyor
  (eski test `home`'u elle ahırda bıraktığı için hatayı görmüyordu).
- CORE-2 Panik/yanma ile yerinden edilen köylü "vardım" sanıp kaçtığı sokakta sabaha kadar uyuyor, bu sürede suça tanık olmuyordu → plan noktasından
  64 px uzaksa yeniden yürür (entities.js `brain`). Yeni smoke kontrolü `audit: displaced sleeping villager…`.
- CORE-3 Atlıyken yüklemede binek ham `d.x/d.y`'ye konuyordu (duvar düzeltmesi boşa; bozuk kayıtta NaN) → doğrulanmış oyuncu konumu (save.js);
  wildlife yüklemesi sonlu/harita içi olmayan hayvan/haydut konumunu atlar. Doğrulama: atlı kayıt + bozuk player.x + bozuk hayvan/haydut konumu → atlı, aynı
  konum, 0 NaN varlık, 0 hata.
- F1 (major, CONTRACT uyumsuzluğu) Deniz'in ini/ipuçları/"Kurt İni"/avcı notu kurt bölgelerini okuyordu ama populate Wildlife.init'ten ÖNCE koştuğu için
  her zaman yedek (60,40) kullanılıyordu; `Side.reset` sonradan çağrılırsa gerçek ine (9,89) kayabiliyordu. KARAR: yerleşim P3'ten beri (60,40)'ta oynanıp
  test edildi, eskort kurtları anlatıda bu inden geliyor; taşımak seviye tasarımı değişikliği olur (yetki dışı) → konum açık sabit yapıldı (davranış aynı,
  oturumdan bağımsız), CONTRACT gerçek tasarıma göre düzeltildi. Gerçek kurt bölgeleri (93,13) ve (9,89) ayrı kalır.
- F3 HUD görev imzası hedef metnini içermiyordu → final "(gece olmasını bekle)" notu gece/gündüz değişince güncellenmiyordu (ui.js).
- F4 Yüzbaşı ölüyse taç konusunu süren sıradan muhafız "Yüzbaşı Varol" adıyla konuşuyordu → konuşmacı "Kraliyet Muhafızı", etiket "Konuş: Muhafız (taç)",
  sahne/hitap metinleri buna göre (story.js). Smoke kontrolünde.
- F5 Seyis ödülü: ahırda at kalmadıysa altın veriliyor ama replik "kır at artık senin" diyordu → replik altına göre (sidequests.js).
- F6 Bileme bildirimi çarpansız hasarı gösteriyordu (heybe paneli çarpanlı) → aynı değer (quests.js).
- F7 Kuşanılı silah satışı "önce çıkar" diyordu ama silahın çıkar düğmesi yok → "önce başka bir silah kuşan" (inventory.js). Doğrulandı.
Reddedilen: F2 (yüklemede eskortun sürmemesi) — tasarım, CONTRACT'ta yazılı ("Eşlik kaydedilmez").

## Denetim sonrası smoke (148 kontrol)
- j ×2: 147/148 — yeni `audit:` kontrolü TEST hatası (yüzbaşı önceki testte ölmüş → `cap` tanımsız). Köylü kısmı geçti.
- k ×4 (temiz profiller): 147,146,147,147. `audit:` yine TEST hatası (uyku durumunu saat geri alındıktan sonra okuyordum; köylü ~330 karede yatağına
  döndü, 11 px, uyudu). k-2: `side: Deniz never dies` — sargı Deniz'i diriltti ama sonra can 35→19 (başka kaynaktan hasar). Kaynak kesinleşmedi;
  yangın bekleme + iz (`sideN2.wrapEnv`: yanma, 400 px içi düşman, oyuncu mesafesi) eklendi.
- L ×4: 147/148 ×4 — tek düşüş yine benim test hatam (`sleptAgain` tanımı yerine konmamıştı; ReferenceError). Deniz 4/4 geçti; L-2'de 300–375 px'te
  3 haydut vardı ama Deniz'e ulaşmadı (k-2'deki hasarın olası kaynağı yakın haydut; iz kalıcı).
- Oyun kodu k'den beri değişmedi; yalnız smoke.html düzeltildi. Final smoke M ×4 bu son test dosyasıyla.
- Son kodla oynanış botları: hikâye (Vadi sonu, 0 ölüm, min can %43), Sefer + Nöbetçi, kayıt akışı (ölümde kayıt engeli doğrulandı; ilk denemede bot yükleme
  sonrası 1,5 sn korumasına vurmuştu — bot hatası) — hepsi 0 konsol hatası.
- Final Release: masaüstüne kopyalandı (30 dosya, kaynakla 0 hash farkı); sürüm klasöründen başlık → Yeni Oyun → F5 → yeniden aç → Devam Et (altın 77 korundu),
  0 dış istek, 0 hata. Başlatıcı Türkçe/boşluklu yolu çözüyor (yankı testi).

## Final smoke N (son oyun kodu + son test dosyası, 4 temiz profil): 148/148 ×4, 0 hata. M-4'teki varil düşüşü: atış hattında haydut (test) → aktörsüz hat seçimi.

## Durum (2026-12-14 19:05): TAMAMLANDI
Tüm partiler, bağımsız denetim, final smoke, Final Release ve FINAL_REPORT.md bitti. Yeni iş yok; kalan notlar FINAL_REPORT.md §16–17 ve ROADMAP teknik borç.

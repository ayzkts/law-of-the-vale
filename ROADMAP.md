# Yol Haritası — Vadi'nin Yasası: Kül ve Taç

Hedef: özgün kimliği olan, derinlikli bir açık dünya aksiyon-RPG. Durum: ✅ bitti · 🔄 sürüyor · ⏳ bekliyor.
Her adım CONTRACT.md'yi genişletir, smoke testine yeni kontrol ekler ve Playwright ile oynanarak doğrulanır.

## P1 — Temel oyun döngüsü
| # | İş | Durum |
|---|---|---|
| 1 | Kayıt/yükleme (localStorage, sürümlü şema, modül bölümleri, otomatik + elle kayıt) | ✅ 2026-12-13 |
| 2 | İlerleme: XP, seviye, küçük yetenek ağacı (kılıç / ateş / telekinezi / binicilik) | ✅ 2026-12-13 |
| 3 | Envanter + ekonomi: iksirler, silah/zırh, Borin'in dükkânı, han, ganimet sandıkları | ✅ 2026-12-13 |
| 4 | Yaşayan dünya: haydutların zamanla dönmesi, vahşi hayvanlar (kurt, yaban domuzu) | ✅ 2026-12-13 |

## P2 — Oynanış derinliği
| # | İş | Durum |
|---|---|---|
| 5 | Savaş: blok/parry, okçu + kalkanlı düşman, lider özel saldırısı, net hazırlık işaretleri | ✅ 2026-12-13 |
| 6 | Yapay zekâ: karo A* yol bulma, köylü gün-gece düzeni | ✅ 2026-12-13 |
| 7 | Aranma çıkışları: teslim ol / ceza / rüşvet, suçun kalıcı itibar etkisi | ✅ 2026-12-13 |
| 8 | Elemental bulmacalar: harabelerde ateş + telekinezi gerektiren 2–3 bulmaca | ✅ 2026-12-13 |

## P3 — İçerik ve hikâye
| # | İş | Durum |
|---|---|---|
| 9 | "Kül ve Taç" ana hikâye zinciri (3–4 adım, seçim, final) | ✅ 2026-12-13 |
| 10 | 4–6 yan görev, her biri farklı bir sistemi kullanır | ✅ 2026-12-13 (4 görev) |
| 11 | Keşif: lore notları, gizli alanlar, yer keşfi ödülleri | ✅ 2026-12-13 |

## P4 — Cila
| # | İş | Durum |
|---|---|---|
| 12 | Prosedürel müzik, hava durumu (yağmur ateşi söndürür), ayarlar menüsü, vurulma/ölüm animasyonları | ✅ 2026-12-14 (3 parti) |

## Notlar
- Kayıt sistemi: `js/save.js` (LV.Save). Yeni sistemler kendi verisini `LV.Save.register(id, {save, load}, order)` ile ekler — envanter, ekonomi, ilerleme bu yolla kaydedilecek.
  Şema değişikliğinde `SCHEMA` artırılır + `MIGRATE` adımı yazılır. Bilinçli olarak kaydedilmeyenler: aranma, yanan ateş, yerdeki altın, AI anlık durumu.
- İlerleme: `js/progression.js` (LV.Progression). Yetenekler yalnızca `player.mods` çarpanlarıyla etki eder; ileride envanter/zırh da
  `mods.resist` ve aynı anahtarları kullanabilir. Tecrübe vermek için `xp` olayı yayın; yeni düşman türüne `xpValue` verin.
  Denge: mevcut içerik ≈900 tecrübe → Sv 7 / 6 puan (28 kademenin ~%20'si). P1.4 (dönen haydutlar, vahşi hayvanlar) tecrübe kaynağı ekleyecek; eğri o zaman yeniden ölçülmeli.
  Kayıt şeması v2: v1 kayıtları yapılmış görev/öldürmelerden tecrübe hesaplanarak taşınır.
- Envanter/ekonomi: `js/inventory.js` (LV.Inventory). Donanım `Progression.addModSource` ile yalnızca `player.mods` yazar (yetenekle aynı yol).
  Altın kaynakları: haydut 8–20 (×goldFind; takviye muhafız altın düşürmez), lider 60, görevler, 5 sandık (toplam 245 altın + eşya), değerli ganimet satışı. Giderler: dükkân donanımı (60–230),
  iksirler (12–55, ortak bekleme 3 sn), han (10/25), bileme (+3 hasar; 50, 70, 90… en çok 5 kez; görev ödülü düz +9). Kamp sonrası düşman eksikliği P1.4 ile kapandı (dönen kamp, yol kesiciler, av).- Yaşayan dünya: `js/wildlife.js` (LV.Wildlife). Kurt (2 sürü × 3), geyik (3 sürü), yaban domuzu (3 bölge); bölgeler dünyadan deterministik seçilir.
  Yeniden doğma yalnızca görüş dışında; kamp boşaldıktan 36 oyun saati sonra liderliksiz döner, yol kesiciler ≥20 saatte bir. Tavan 26 yönetilen varlık, 1900 px ötesi uyur.
  Kasma sınırları: yeniden doğanlar az tecrübe/altın (haydut 12 XP, ×0,6 altın), değer ağırlıklı azalan ödül (oynanışla erir), handa uyku sayaçlara en çok 3 saat sayılır,
  ganimet satışında doygunluk (her satış −%18, taban %30, 60 sn'de bir satış erir), başkasının öldürdüğü yeniden doğan haydut altın/kese bırakmaz.
  Av geliri kabaca dakikada 15–20 altın; P2'de yeni harcama kalemleri (onarım, ev, bulmaca ödülleri) gelince yeniden ölçülmeli.
- P1 tamamlandı (2026-12-13). P2 tamamlandı (2026-12-13, kapanış denetimi aşağıda). P3'e kullanıcı onayıyla geçilecek.
- Performans tabanı (2026-12-13, Playwright, gerçek Chrome): ~100 FPS, JS ≈1 ms/kare, gerçek en kötü kare 30 ms.
- P1 kapanışı (2026-12-13): gündüz/gece aynı konumda dönüşümlü ölçüm (kasaba + kurt ini, 3×4 sn): ~100 FPS her ikisinde, JS 0,5–0,8 ms (gece +0,1), ışık katmanı ≤0,2 ms, 33 ms üstü kare 0.
  Önceki 45 FPS ölçümü makine yüküydü. Kamp görev alınmadan temizlenip dolarsa görev yeni işgalcileri hedefler (`quests.reoccupied`). Smoke 53/53.
- Dövüş (P2.1, 2026-12-13): `combat.js` (gösterge, saldırı jetonu, ok havuzu, `defend` kancası) + `entities.js` (blok/savuşturma/karşı darbe, haydut türleri, Kara Doruk).
  Kamp 4 baltalı / 2 okçu / 1 kalkanlı + lider; görev sayacı 8, altın aynı, kamp tecrübesi 265 → 285. Lider 150 → 240 can ama normal vuruşla sersemlemez; savuşturma ve
  ağır vuruş açar. Ölçüm (Playwright, bot oyuncu, Sv 5): kamp baskını ~30–50 sn, en düşük can 47, ölüm yok; tek başına lider ~12–16 sn.
  Kalabalık savaş (16 haydut, oklar, gece/gündüz): ~100 FPS, JS ≈0,9 ms, eşzamanlı ok ≤2, gösterge ≤5. Smoke 63/63.
  Açık: kalkanlı ve okçu yalnız haydutlarda.
- Yapay zekâ (P2.2, 2026-12-13): yeni `js/nav.js` (A*, adım başına ≤1.600 düğüm ve ≤0,35 ms, önbellek, kalın yumuşatma, takılma çözümü, uzak NPC 5 Hz).
  `index.html` +1 satır (onaylı). 12 köylü 7 meslekte günlük düzen; Borin 06–21, han tezgâhı 06–24; muhafız gece rotaları + okunur duruş (kaldır → parıltı → blok);
  haydut A* takibi, kuşatma, okçu atış noktası, geri çekilme. At: çite yürümez, açık alana döner.
  Ölçüm (Playwright, aynı koşullar): kasaba gündüz/gece ~101 FPS, JS 0,51/0,58 ms; kurt ini 0,80/0,85 ms; kalabalık savaş ~101 FPS, JS ≈0,9 ms; Nav en kötü adım 0,5 ms.
  Kamp, yol bulan bot, Sv 1 ve 2 başlangıç donanımı: 8/8 tamam, 20–28 sn, ölüm yok, en düşük can 27–84, 0–2 merhem.
  At testi: taze dünyada 20/20; sert tekrar senaryosu (at padok kenarında bırakılıp yeniden binilir) 60'ta 3.
  Açık: smoke'ta kurt/domuz testi ~10 çalıştırmada 1 rastlantısal başarısız (iz eklendi, kök neden yakalanamadı); okçular çit/su üstünden ateş edebilir (tasarım gereği).
- Adalet (P2.3, 2026-12-13): `wanted.js` kalıcı borç + itibar, muhafızla teslim ol / öde / rüşvet / zindan, kasabada ödeme talebi; itibar fiyat (±%10, |rep|<20 etkisiz) ve köylü repliklerine yansır.
  Korumalı dosya değişmedi. Smoke 84/84. Playwright: fareyle suç → E → "Cezayı öde" ve "Zindana gir" akışları gerçek DOM'da çalıştı (12 saat atlandı, otomatik kayıt yazıldı); kasaba ~100–102 FPS.
  Not: eski kayıtlar itibar 0 ile açılır (önceden bitirilmiş görevler geriye dönük itibar vermez).
- Bulmacalar (P2.4, 2026-12-13): yeni `js/puzzles.js`, `index.html` +1 satır (onaylı). Harabe çevresinde üç oda: Kor Kapısı (ateş), Batık Kapı (TK + plaka),
  Yıldız Mahzeni (sarmaşık → plaka → parmaklık → sıralı mangal → gizli geçit). Ödüller 190 altın + 3 eşya + 220 XP, bir kez. Smoke 92/92.
  Playwright, Sv 1 yeni oyun, gerçek fare/klavye: üç bulmaca + üç sandık çözüldü (yolculuk ışınlamayla kısaltıldı), harabede ~101 FPS, konsol hatası yok.
  TK bırakınca hep fırlattığı için plakalara yuva yakalaması eklendi. Not: harabe duvar karoları alçak moloz gibi çiziliyor; odalar açık görünür ama katıdır (P4 cilasında yükseltilebilir).
- P2 kapanışı (2026-12-13): smoke 92/92. Gerçek yeniden yüklemeyle entegrasyon (tecrübe/seviye, altın, eşya, itibar/borç, görev itibarı, yarım bulmaca,
  blok konumu, çalınmış at) birebir döndü. Eski kayıt/oda maskesi, bulmaca yarısı kayıt testleri smoke'ta. Kod değişikliği yok.
  JS ölçümü düzeltildi: `game.tick` sarmalaması gerçek döngüyü görmüyordu (main kendi kapanımındaki tick'i çağırır); artık oyunun rAF `frame` geri çağrısı ölçülür.
  Ölçüm (aynı oturum, makine o an ~30 Hz'de: boş sayfa da 28,8 FPS — mutlak FPS önceki ~100 ile kıyaslanamaz): JS ort./p95 ms — kasaba gündüz 1,7/2,8,
  gece 2,15/3,0; kurt ini 2,6/3,5 – 2,66/3,9; harabe 1,79/2,6 – 2,28/3,3; kalabalık savaş (16 haydut) 2,74/4,2; en kötü kare 9 ms. Hepsi 16,7 ms bütçesinin çok altında.
  404: test sunucusunda tarayıcının otomatik `/favicon.ico` isteği (index.html'de ikon yok); file:// açılışta istek yok — oyun hatası değil.
  Kötüye kullanım taraması: muhafız/köylü tecrübe vermez (takviye kasması yok), ödüller tekil, satış < alış her itibarda, rüşvet beklenen maliyeti ≥ ceza, itibar kasılamaz.
- Kül ve Taç 1. parti (P3.9, 2026-12-13): yeni `js/story.js`, `index.html` +1 satır (onaylı). Yanık Mühür → Mahzenin Sırrı → Yasanın Bedeli (Kral / Vadi / Borin).
  Lore: Tolun Bey'in salonu 60 yıl önce yandı, taç ikiye çatladı; yarısı Kül Yeminlileri'nde (Kara Doruk), yarısı yıldız bekçilerinde. Yangını kimin çıkardığı açık bırakıldı.
  Ödüller 100 altın + 330 XP (bir kez); seçim ödülleri finalde. Smoke 101/101.
- Kül ve Taç 2. parti (P3.9, 2026-12-13): Kül Gecesi finali (gece, Yıldız Taşı, 3 dalga, Kül Yeminlisi: Kül Zırhı + Kor Yağmuru + çağrı), üç son.
  Son paketleri (eşit ağırlık hedefi: bir eşsiz eşya + bir kalıcı kazanç + itibar): Kral = Kraliyet Beratı (ticaret/dayanıklılık tılsımı) + 200 altın + itibar +20, sancaklar, Yolcu gider;
  Vadi = Taç Halkası (büyü tılsımı) + azami mana +30 + itibar −10, taçlı taş ışığı; Borin = Kül ve Taç kılıcı (hasar/sn 1,40; balta 1,35) + azami can +15 + itibar −5, yıldız ocağı.
  Final düşmanları tecrübe/altın/kese vermez (tekrar kasılamaz); final 250 XP bir kez. Korumalı dosya değişmedi. Smoke 107/107.
  Playwright (gerçek Chrome, 1600×900): yeni oyundan Vadi sonuna. Gerçek klavye/fare ile başlık, tüm diyaloglar, dikilitaşlar, Yıldız Taşı, parçalar, harita, seçim önizlemesi ve final dövüşü.
  Kısayollar: ışınlanma, Kara Doruk'u API ile öldürme, Kor/Batık bulmacalarını `solve` ile açma (P2.4'te oynanarak doğrulandı), atlanan kamp için 435 XP, 3 iksir, gece saati.
  Bot (Sv 8, kılıç + 3 ateş topu, 11 kaçış): final 42 sn, ölüm 0, en düşük can %54, iksir 0, melee jeton ≤2. Sonda serbest oyun sürdü, konsol hatası yok.
  JS ölçümü (rAF `frame`, aynı oturum; boş sayfa 165,6 FPS): final boyunca 162,3 FPS, ort. 1,06 ms, p95 1,40 ms, en kötü 3,4 ms, 16,7 ms üstü kare 0.
  Not: bot savaşı Sv 8'de rahat geçti; daha düşük seviyede ya da gerçek oyuncuyla zorluk P4 denge gözden geçirmesinde ölçülebilir.
- Yan görevler 1. parti (P3.10, 2026-12-13): yeni `js/sidequests.js`, `index.html` +1 satır ve `entities.js` köylü kancası (onaylı).
  Kül Kokan Saman (araştırma + gece düzeni + ahlaki seçim) ve Kadehteki Arma (diyalog + Kül Gecesi'nin üçüncü tanığı). Ödüller: 90 + 70 XP, en çok 60 altın, at ya da han indirimi.
  Smoke 116 kontrol; son çalıştırma 115/116 (düşen: bilinen `inn room rest`).
- Yan görevler 2. parti (P3.10, 2026-12-13): Gümüşsu Seferi (araba sürüşü + ateş/telekinezi engeli + pusu seçimi) ve Dönmeyen Nöbetçi (iz + Nav eşliği + vicdan).
  `wanted.js` muhafız konuşmasına `Side` bağlantısı, `inventory.js`'e Muhafız Pelerini. Ödüller: 100 + 100 XP, 80/45 + 50 altın, itibar ya da pelerin.
  Oynanışta bulunup düzeltilenler: yavaş erzak arabasına yürüyen muhafız "ezilme" suçu sayılıyordu; eşlikte Deniz oyuncunun yolunu tıkıyordu; varış hedef işareti 0,2 sn gecikiyordu.
  Smoke 124/124 (yeni 8 `side:` kontrolü). Playwright (yeni oyun, gerçek tuşlar): depodan köprüye kasaba içi sürüş 3379 px / 36 sn / takılma 0,
  barikatlar ateş topuyla yandı, kayalar telekineziyle taşındı (köprü karoları sağlam), pusu diyaloğu → savaş (6 ateş topu, 7 kılıç, ölüm 0) → ödül sızıntısı 0 XP / 0 altın / 0 ganimet,
  ağıla teslim, +80 altın, suç 0. Eşlik: Deniz 22 sn'de kapıya ulaştı, en büyük ara 272 px, güvenli kurtarma 4 kez, yüzbaşı raporu → itibar +5.
  Kısayollar: +300 XP ve 2 iksir (oyun ortası seviye), engel öncesi mana, Sevim'e dönüş ve ipuçlarına/Deniz'e ışınlanma, köprüden sonra elle ara noktalar.
  JS ölçümü (rAF `frame`): sürüş + pusu 163,1 FPS, ort. 0,88 ms, p95 1,4 ms, en kötü 6,3 ms; eşlik 162,3 FPS, ort. 0,75 ms, p95 1,1 ms, en kötü 3,7 ms; 16,7 ms üstü kare 0.
- Keşif 1. parti (P3.11, 2026-12-13): yeni `js/explore.js`, `index.html` +1 satır (onaylı), `quests.js` 2 kanca, `inventory.js` Not Defteri + "Oku" düğmesi.
  8 lore notu (8 ayrı ses: haydut kâhyası, taş bekçisi, köprü ustası, avcı, yün tüccarı, rahip, çoban çocuğu, Tolun'un yeminlisi) + 6 adlı yer. Ödül: 120 + 120 XP.
  Smoke 128/128 (4 yeni `explore:` kontrolü). Test yalıtımı: Deniz sargı testinde oyuncu hasara kapalı (inin yeniden doğan kurtları sargıyı keser — tasarım gereği).
  Test kısayolu (kayıtlı): `side:` Deniz sargı kontrolünde sargı süresince `P().invuln = 99` + `noWolves()`.
- Keşif 2. parti (P3.11, 2026-12-13): 3 gizli kovuk (Kömürcü: kuru diken + ateş; Bekçinin Mahzeni: ağır kaya + telekinezi; Ay Sarmaşığı: gece açılır),
  ipuçları çevresel (kül/yanık kütük, sürüklenme izi, gece parlayan çiçekler, "İncele" metinleri). Kronikçi Mührü (mana ×1.25, yeni keşif XP ×1.25).
  Düzeltme (onay sonrası): mühür ay kovuğu sandığından değil 8 notun tamamı okununca veriliyor; sandık yalnız 40 altın. Eski kayıt: 8 not okunmuşsa yüklemede verilir, varsa çoğalmaz.
  Smoke 132/132 (4 yeni). Kısayollar: smoke'ta `Elements.ignite`, kayayı elle kaydırma, `setH`; Playwright'ta ışınlanma, mana/can doldurma, saat 13.
  Playwright: ateş kovuğu girişi kapalı (en yakın 88 px), 3 ateş topuyla açıldı, içeri girildi, sandık +70 altın; TK ile kaya 237 px taşındı, sandık +60 altın; suç 0, konsol hatası 0.
  Bulunan oyun hatası: ateş kovuğunun girişi ağaç/araziye bakıyordu (erişilemez) → `site()` giriş önünü de denetliyor.
  JS ölçümü (rAF `frame`): 163,3 FPS, ort. 0,79 ms, p95 1,1 ms, en kötü 32,6 ms (1 kare; muhtemelen ışınlanma anı, araştırılmadı); 16,7 ms üstü kare 1.
- Hava durumu (P4.12/1, 2026-12-14): yeni `js/weather.js`, `index.html` +1 satır (onaylı), `quests.js` 1 kanca, `lighting.js` 2 kanca (update/render), `elements.js` 3 çarpan.
  Smoke 135/135 (3 yeni `weather:`). Fırtınada kuru ot yangını tepe 1–4 hücre (açık havada 11–30), canlı yanması 73 kare (açık 181); barikat yandı, Kül Zırhı kırıldı.
  Kısayollar: `Weather.set(…, instant)`, `Weather.update(G, 1)` ile hızlı geçiş, `Elements.ignite`; Kül Zırhı `applyDamage(kind:'fire')` ve `burning=2` ile
  (smoke'ta doğrudan ateş topu isabet etmedi, açık havada da — test kurulumu, yağmurla ilgisiz).
  Playwright: fırtına geçişi 12 sn'de yağmur 0,10 → 0,70 kademeli; kayıt → yenile → "Devam Et" sonrası fırtına korundu; konsol hatası 0. Gündüz/gece ekran görüntüsü: görüş açık.
  JS ölçümü (rAF `frame`, bu oturumda ekran ~99 Hz): açık 0,71 ms ort. / p95 1,1; geçiş 0,60 / 0,9; gece fırtınası 0,76 / 1,1, en kötü 2,3 ms; 16,7 ms üstü kare 0.
  Görsel ayar (ölçümden sonra): yağmur opaklığı ve gündüz kararması biraz artırıldı; yalnız sabit değişti, ekran görüntüsüyle bakıldı, yeniden ölçülmedi.
- Müzik (P4.12/2, 2026-12-14): yalnız `js/audio.js` (efekt/müzik veri yolları, Karplus-Strong telli çalgı, 3 katman, histerezisli durum seçimi). Smoke 138/138 (3 yeni `music:`).
  Smoke başsız tarayıcıda ses çalmaz → üretici ve durum mantığı saf olarak sınandı. Playwright (gerçek tarayıcı, Enter = kullanıcı hareketi):
  başlıkta bağlam yok; gündüz → gece → çatışma (tehditten 0,6 sn sonra hâlâ gece, 4 sn'de çatışma; tehdit gidince 4 sn'de hâlâ çatışma, 10 sn'de gece);
  müzik 0 → efekt 1 kaldı; duraklatma 0,35; ölüm 0,03'e söndü; yeniden doğunca 1; katman sayısı hep 3; çalan düğüm 3–6 (çatışmada tepe 48), birikme yok; konsol hatası 0.
  JS ölçümü (rAF `frame`, ~99 Hz ekran): ort. 0,71 ms, p95 1,1, en kötü 2,7; 16,7 ms üstü kare 0.
  İşitsel kalite dinlenmedi: yalnız işlevsel doğrulama yapıldı. Ton, denge ve "bip" etkisi insan kulağıyla değerlendirilmeli.
  Not: etkin olmayan katmanın `gain.value` okuması (0,018 / 0,094) sabit kaldı; o katmana nota planlanmadığı için ses çıkmaz. Chrome'un girişsiz düğümde
  otomasyonu ilerletmemesi olabilir, doğrulanmadı.
- Ayarlar + animasyonlar (P4.12/3, 2026-12-14): `ui.js` (ayarlar paneli, ayrı `lv.settings` anahtarı, çalışma anı parçacık/sarsıntı kancaları), `style.css`,
  `entities.js` (vurulma sarmalayıcısı, ceset devrilmesi). Korumalı dosya değişmedi. Smoke son koşu 141/141 (3 yeni); bu partide 6 koşudan 4'ünde 1 aralıklı hata (2'si kendi test hatam, düzeltildi; 2'si kayıtlı borç).
  Playwright: Esc → Ayarlar; kaydırıcı klavyeyle müziği 0,30 yaptı (ses anında 0,30); panelde `1` ateş girdisi oluşturmadı, devamdan sonra mermi 0;
  parçacık "Düşük" + sarsıntı kapalı → `camera.shake` 0; sayfa yenilenince ayarlar korunup uygulandı; vurulma/devrilme/ceset kareleri görüntülendi; konsol hatası 0.
  JS ölçümü (rAF `frame`, 6 haydut 120 ms'de bir vuruluyor): 164 FPS, ort. 0,97 ms, p95 1,4, en kötü 5,1; 16,7 ms üstü kare 0.
  Test düzeltmeleri (otomasyon): hava testinde tek tutuşma erken sönebiliyordu → durum başına 3 noktanın toplamı; barikat aynı karede eklenip tutuşturuluyordu
  (uzamsal ızgarada yok) → 1 kare bekleme. Kısayollar: `UI.settings` API, `Particles.burst` sayımı, `Combat.shake`/`applyDamage` doğrudan.

- P4 kapanış denetimi (2026-12-14, onaylı plan, 8 parti): D1 girdi + ezilme · D2 nav/binek/araba/eskort · D3 aralıklı smoke kök nedenleri ·
  D4 kayıt/eski kayıt · D5 denge · D6 üç son + dört yan görev (kullanılan oynanış kısayolları açıkça raporlanır) · D7 P4 sistemleri birlikte + görsel ·
  D8 performans/bellek/son QA (tekil kare sıçramaları ile sürekli performans sorunu ayrı değerlendirilir; mutlak sıfır sıçrama şartı yok).
- D1 girdi + ezilme (2026-12-14): `entities.js` (ezilme eşiği), `ui.js` (harita girdi engeli), `sidequests.js` (erzak arabası istisnası kaldırıldı). Korumalı dosya değişmedi.
  Girdi, gerçek Chrome + gerçek klavye: diyalog (2 seçenek, yazı sürerken, zincirleme, `1` basılı tutma), envanter, yetenek, dükkân, duraklatma kapanışında mana harcaması 0 —
  sızıntı yeniden üretilemedi; `setState` → `Input.reset()` ve dinleyici sırası (Input önce) zaten koruyor. Klavye tekrarı Input ve UI'da yok sayılıyor; basılı tuş kapanışta bırakılır.
  P3.10/2'deki "diyalogda `1` → ateş topu" büyük olasılıkla test botu hatası: diyaloğu olmayan köylüye E basınca diyalog açılmıyor, ardından basılan `1` normal büyü (aynı zincir Playwright'ta görüldü).
  Gerçek sızıntı bulundu ve düzeltildi: büyük harita 'play' durumunda açık kaldığı için `1` ateş topu atıyordu (mana 12) ve tuvale basış saldırı girdisi oluyordu → harita açıkken
  `Digit1/2`, `Numpad1/2`, `KeyE`, tuval fare basışı engellenir; hareket serbest (W basılı: 300 ms'de 48 px).
  Ezilme yeniden üretildi (düzeltme öncesi): at 50 px/sn + muhafız 120 → 9,1 hasar + 40 borç; duran ata 200 ile koşan köylü → 10,3 hasar + suç; araba 50 + köylü 120 → suç.
  Düzeltme: eşik bineğin kendi yaklaşma hızına (itme öncesi, geri hesaplanır) bakar. Aynı koşullarda sonra: yavaş/duran 4 durum 0 hasar/0 borç; hızlı 4 durum hasar birebir aynı
  (at→muhafız 15,3, at→yürüyen köylü 19,4, araba 13,4, erzak arabası 13,4) + suç. Üç binek tek kural.
  Smoke 143 kontrol (2 yeni). 4 koşu: 139, 142 (kendi test hatam: haritada hareket konuma bağlıydı → `Input.axis` ile ölçülüyor), 139, 143.
  Kısayollar: binek testinde varlıkları elle yerleştirip hız atama (duraklatılmış oyunda `G.step`), girdi testinde `UI.showDialog` ile sahte diyalog.

## Teknik borç
- ~~4'lü smoke zinciri (D1 sonrası)~~ — final denetimi: KÖK NEDEN test yalıtımı. Hava testi oyuncuyu `spots[0]−700 px`'e ışınlıyordu; `spots[0]` önceki rastgele yangınlara
  göre değişiyor ve bazen haydut kampına (3624,1007) düşüyordu; hareketsiz oyuncu ~30 sn'de haydutlarca öldürülüyor, sonraki 4 kontrol ölü oyuncuyla koşuyordu (iz: `ptrace`, 243→0).
  Kontrollü üretim: aynı noktada 1164 karede ölüm. Düzeltme: deterministik güvenli nokta (`safeSpot`) + çevre temizliği; başarı koşulları aynı. Ayrıntı: FINAL_PROGRESS.md.
- ~~Müzik katmanı kazanç okuması~~ (final D7): gerçek zamanlı ölçümde sessiz katman 0,109–0,169'da donuk okunuyor — Chrome girdisi olmayan GainNode'u işlemez, değer bayatlar;
  o katmana nota gitmediği için duyulmaz, yeniden açılınca geçiş doğru (0,14→0,999). Asıl sorun: 0,5 sn'de bir her katmana yeni `setTargetAtTime` ekleniyordu (işlenmeyen
  düğümde olay birikimi) → olay yalnız hedef değişince eklenir (audio.js). Ses kalitesi bu ortamda dinlenerek doğrulanamaz.
- ~~Nav `per-step node/time budget` aralıklı~~ — iki ayrı neden: (1) OYUN: ulaşılamaz hedef 12.000 düğüm yakıp FIFO kuyruğu tıkıyordu → bölge etiketi + yerinde
  yeniden hedefleme + kuyrukta önbellek (20 ulaşılamaz+1 istek: 170→11 adım, 240.020→6.882 düğüm). (2) TEST: önceki yangın ağaç yakınca önbellek doğru olarak boşalıyordu →
  kontrol başında yangının sönmesi beklenir (iz `navBudgetPre`).
- ~~Girdi çakışması (P3.10/2)~~ ve ~~genel binek ezilme suçu~~: D1'de kapandı (yukarıda).
- Küçük not (D1): diyaloğu olmayan köylüye E basınca hiçbir şey olmuyor; oyuncu da ardından `1` ile istemeden büyü atabilir. Tasarım konusu, düzeltilmedi.
- ~~Nav yolları araba için dar~~: `{wide: true}` (r ≤ 22, duvar dibinden geçmez). Araba botu: 2→1 takılma.
- `town: far villagers walk` (P3.10/2 1/7, P4.12/3 1/5): final denetiminde ~30 koşuda yeniden üremedi. Kontrolde oyuncu (80,40)'da 10 sn hareketsiz; yakındaki vahşi
  hayvan/haydut çekilir (hava testi kök nedeniyle aynı risk), iz `info.lod.still/st/pDead`. Neden doğrulanmadı; tekrarlarsa iz yeterli.
- Sevim'in smoke'ta ölümü: kalıcı iz eklendi (`info.keepHits/keepDied`: test, tür, kaynak, LOD). keepAlive yanmayı/sersemlemeyi de temizler. Sonuç FINAL_PROGRESS.md'de.
- ~~Deniz kurtarması görünür ve sık~~: hız kademeleri + görüş dışı, aynı bölgede kurtarma (4 görünür → 1 görünmez). Ayrıca eskort kurtları P3.10'dan beri hiç
  saldırmıyordu (bölge `id` yok → NaN); düzeltildi, sargı/merhem tehdit altında doğrulandı.
- ~~`wild: camp refills`~~: yeniden dolan kampın kalkanlı çavuşu önden 'slash' öldürmeyi savuşturuyordu (tasarım) → test 'blast' kullanır.
- ~~`inv: inn room rest`~~: önceki testlerin ateş topu/yangın suçu aranma bırakıyordu; han aranan oyuncuyu (para almadan) çevirir → test başında aranma sıfırlanır. Oyuncu etkisi yok.
- ~~Kurt/domuz aralıklı~~: kurt için OYUN hatası — kovalama yalnız yönelmeydi, ağaç perdesi arkasındaki oyuncuya takılıyordu (5 karo perde: eski 600 karede ısıramadı, yeni
  105–116 kare) → `Nav.navTo`. Domuz hücumu ağaca çarpar (tasarım) → test açık hücum hattı seçer; kurt seçimi koku almayan 'return' sürüyü atlar.
- At sert senaryo: 60'ta 3. İnceleme: at otlarken yönü rastgele kalabiliyor; senaryo dönmeden yalnız ileri bastığı için çite çarpar. Oyun hatası değil, düşük öncelik.
- ~~Zindan altınsız iyileşme~~: final D5'te can tabanı %60→%35, ceza ödeme itibarı +2→+5 (ödemek yine anlamlı).
- Harabe duvar karoları alçak moloz gibi çizilir (P4). Final D7'de 4 hava/saat panosunda incelendi: harabe temasıyla uyumlu, çarpışmayla tutarlı (moloz
  da geçilmez); değiştirilmedi (sanat tarzı kararı, kapsam dışı).
- Aralıklı (1/12 koşu, final k-2): `side: Deniz never dies` — sargı diriltti, ardından Deniz başka kaynaktan hasar aldı (35→19). Muhtemel kaynak yakın
  haydut (L-2'de 300–375 px'te 3 haydut görüldü). Test başında yangın bekleme + iz `info.sideN2.wrapEnv`. Oyun davranışı doğru (Deniz ölmez, yeniden düşer).
- Deniz'in ini (60,40) sabit; gerçek kurt sürüleri (93,13)/(9,89). İstenirse Nöbetçi'yi gerçek ine taşımak ayrı bir tasarım işi (final denetim F1).
- ~~Duraklatmada şimşek donması~~ ve ~~Ayarlar → Kaydet/Yükle "NaN%"~~: final D7'de bulundu ve düzeltildi (FINAL_PROGRESS.md).

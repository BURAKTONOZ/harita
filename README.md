# Saha Harita — Uydu, Yol & TKGM Parsel

Saha ekiplerinin telefon ve tablet üzerinden mevcut konumlarını kolayca bulması, uydu görüntüsü üzerinde yüksek belirginlikli **TKGM parsel sınırlarını** incelemesi ve tek dokunuşla **tarih, saat ve koordinat damgalı ekran görüntüsü** kaydetmesi için tasarlanmış mobil uyumlu harita uygulaması.

**Canlı Adres:** [https://buraktonoz.com/harita/](https://buraktonoz.com/harita/)

## Özellikler

- **Yüksek Belirginlikli TKGM Parsel Katmanı:** `512px` karo boyutu, `zoomOffset: -1`, yüksek DPI (`dpi:180`) ve uydu görüntüsü üzerinde kontrast/gölge belirginleştirme filtresi ile ada/parsel yazıları net okunur.
- **Tek Tıkla Uydu / Yol Geçişi:** Google Hybrid uydu görünümü ile OpenStreetMap yol haritası arasında tek dokunuşla geçiş.
- **Konum Bulma (GPS):** Yüksek hassasiyetli konum tespiti, doğruluk çemberi, canlı koordinat göstergesi ve tek tıkla koordinat kopyalama.
- **Ergonomik Yakınlaştırma (`+` / `-`):** Telefon ve tablette tek elle kolay kullanım için büyük dokunma alanları ve canlı zoom göstergesi.
- **Tek Tıkla Ekran Görüntüsü:** Tarih, saat, GPS koordinatı, ölçek çubuğu ve kuzey işareti eklenmiş yüksek çözünürlüklü PNG oluşturma; mobil cihazlarda WhatsApp/Galeri için doğrudan **Paylaş** desteği ve WMS sunucusu CORS kısıtı uyguladığında otomatik **Temiz Çekim Modu**.
- **Harita Üzerine Not Ekleme:** Şeffaf arka planlı, kalın parlak turuncu notlar ekleyip sürükleyerek taşıma, iki parmakla veya `A−`/`A+`/köşe tutamacı ile büyütüp küçültme, tekrar dokunup düzenleme ve notlarla birlikte ekran görüntüsü alma (sayfa yenilendiğinde harita otomatik temizlenir).
- **Ana Ekrana Ekleme (PWA):** Telefon ve tabletlerde tarayıcı menüsünden "Ana Ekrana Ekle" ile tam ekran uygulama gibi kullanılabilir.

## Dosya Yapısı

- `index.html` — Semantik HTML5 arayüzü ve PWA/mobil meta etiketleri
- `styles.css` — Mobil öncelikli, yüksek kontrastlı saha haritası tasarımı
- `app.js` — Leaflet harita motoru, TKGM WMS katmanı, GPS ve Canvas ekran görüntüsü oluşturucu
- `manifest.webmanifest` & `icon.svg` — Mobil uygulama manifesti ve vektör simge

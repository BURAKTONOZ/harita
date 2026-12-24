# Saha Harita — Uydu, Yol & TKGM Parsel

Saha ekiplerinin telefon ve tablet üzerinden mevcut konumlarını bulması, uydu görüntüsü üzerinde yüksek belirginlikli **TKGM parsel sınırlarını** incelemesi, haritaya **sabit not ve özel nokta** eklemesi ve tek dokunuşla **tarih, saat ve koordinat damgalı ekran görüntüsü** kaydetmesi için tasarlanmış mobil uyumlu harita uygulaması.

**Canlı Adres:** [https://buraktonoz.com/harita/](https://buraktonoz.com/harita/)

## Özellikler

- **Mobil Alt Kontrol Menüsü:** Tek elle kolay erişilen 6 ana araç — **Uydu/Yol**, **Parsel**, **Kaydet**, **Konum**, **Not** ve **Nokta** (sağda kompakt **`+` / `−`** yakınlaştırma).
- **Yüksek Belirginlikli TKGM Parsel Katmanı:** `512px` karo boyutu, `zoomOffset: -1`, yüksek DPI (`dpi:180`) ve uydu görüntüsü üzerinde kontrast/gölge belirginleştirme filtresi.
- **Konuma Sabit Şeffaf Notlar (`Not`):** Arka planı şeffaf, kalın parlak turuncu notlar eklendiği coğrafi koordinata sabitlenir; harita kaydırıldığında veya yakınlaştırıldığında yerinde kalır. Sürüklenebilir, iki parmakla / köşe tutamacıyla / `A−` `A+` ile boyutlandırılabilir ve tekrar dokunularak düzenlenebilir.
- **Özel Nokta İşaretleme (`Nokta`):** Mevcut GPS konumundan farklı noktaları haritada dokunarak işaretleyebilir, sürükleyerek yerini değiştirebilir, adlandırabilir, koordinatını kopyalayabilir veya silebilirsiniz.
- **Cihaz Hafızasına Otomatik Kayıt:** Eklenen tüm notlar ve noktalar tarayıcının yerel hafızasında (`localStorage`) saklanır; sayfayı kapatıp tekrar girdiğinizde haritada yerli yerinde kalır. İstenirse üstteki **Temizle** butonuyla tek dokunuşta silinebilir.
- **Tek Tıkla Ekran Görüntüsü (`Kaydet`):** Harita, TKGM parseller, GPS noktası, özel noktalar, turuncu notlar, kuzey işareti, ölçek çubuğu ve tarih/saat/koordinat damgası tek yüksek çözünürlüklü PNG olarak hazırlanır; mobilde **Paylaş** (WhatsApp/Galeri) desteklenir.

## Dosya Yapısı

- `index.html` — Semantik HTML5 arayüzü ve PWA/mobil meta etiketleri
- `styles.css` — Mobil öncelikli, yüksek kontrastlı saha haritası tasarımı
- `app.js` — Leaflet harita motoru, TKGM WMS, GPS, coğrafi sabit notlar, özel noktalar, `localStorage` kalıcılığı ve Canvas ekran görüntüsü oluşturucu
- `manifest.webmanifest` & `icon.svg` — Mobil uygulama manifesti ve vektör simge

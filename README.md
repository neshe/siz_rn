# SİZ (Saha İz) — Saha Veri Toplama, Konum ve Telemetri Sistemi

**SİZ (Saha İz)**, saha ekiplerinin çevrimdışı (offline-first) olarak geo-etiketli fotoğraf çekmesi, Oracle veritabanından dinamik olarak yönetilen çok seviyeli (N-seviye) üst-alt açılır listelerden arıza/katman seçmesi, miktar ve maliyet tahmini girmesi, harita üzerinde konumu doğrulayıp gerekirse düzeltmesi ve ağ kalitesi uygun olduğunda kayıtları **.NET 10 Oracle REST API** üzerinden Oracle veritabanına aktarması için tasarlanmış uçtan uca bir çözümdür.

---

## 1. Monorepo Klasör Yapısı

```text
info_track_app/
├── README.md                                  # Bu doküman
├── database/                                  # Oracle 19c/21c/23ai DDL, DML, View ve Migration scriptleri
│   ├── 01_ddl_schema.sql                      # Tüm ana tablolar, kısıtlar (PK/FK/UK/CK) ve indeksler
│   ├── 02_dml_seed_data.sql                   # Varsayılan IT_APP_CONFIG ayarları ve 2/3 seviyeli örnek ağaçlar
│   ├── 03_views.sql                           # Raporlama görünümü (VW_IT_FIELD_RECORDS_DETAIL)
│   ├── 04_migration_gps_fallback.sql          # İdempotent migration: GPS fallback & recovery kolonları
│   ├── 05_migration_user_debug_tabs.sql       # İdempotent migration: Kullanıcı bazlı IT_USER_CONFIG (GNSS/Ağ)
│   ├── 06_migration_soft_delete.sql           # İdempotent migration: Soft-delete (IS_DELETED / DELETED_AT)
│   ├── 07_migration_amount.sql                # İdempotent migration: AMOUNT (Miktar) kolonu
│   ├── 08_migration_manual_location_and_theme.sql # İdempotent migration: MANUAL_ADJUSTED kısıt güncellemesi
│   ├── 09_migration_orig_gps_upstream_photo_quality.sql # İdempotent migration: ORIG_* GPS yedeği, UPSTREAM_KBPS, PHOTO_QUALITY_LEVEL
│   ├── 10_migration_operational_configs.sql   # İdempotent migration: OTP limit, harita URL/merkez, GPS tazelik/saklama, HTTP timeout, sync floor
│   └── 11_migration_system_log.sql            # İdempotent migration: Birleşik IT_SYSTEM_LOG tablosu ve telemetri ayarları
├── backend/
│   └── InfoTrack.Api/                         # .NET 10 ASP.NET Core Minimal REST API
│       ├── InfoTrack.Api.csproj               # .NET 10, Dapper, Oracle.ManagedDataAccess.Core, JWT, LDAP
│       ├── appsettings.json                   # Oracle bağlantı dizesi, Urls (0.0.0.0:5000), Auth ve FileUpload ayarları
│       ├── Properties/launchSettings.json     # Geliştirme çalışma profili (http://0.0.0.0:5000)
│       ├── Program.cs                         # DI, JWT/koşullu kimlik doğrulama middleware ve tüm REST uçları
│       ├── Models/Dtos.cs                     # Tüm istek/yanıt veri transfer nesneleri (DTO)
│       ├── Services/ConfigMapper.cs           # IT_APP_CONFIG + IT_USER_CONFIG -> TypedAppConfigDto eşleyici
│       ├── Services/AuthServices.cs           # LDAP bind doğrulama, SMS OTP üretimi/doğrulama ve 16 saatlik JWT
│       └── Repositories/
│           ├── IFieldRepository.cs            # Veri erişim sözleşmesi
│           ├── OracleFieldRepository.cs       # Gerçek Oracle SQL (Dapper + MERGE + soft-delete) uygulaması
│           └── InMemoryFieldRepository.cs     # Oracle olmadan yerel test için bellek içi yedek depo
└── android/                                   # Android 7.0 (API 24) – Android 17 uyumlu Jetpack Compose (Material 3)
    ├── version.properties                     # Her APK derlemesinde otomatik artan sürüm dosyası
    ├── settings.gradle.kts                    # Proje adı (SIZ)
    ├── build.gradle.kts                       # Root Gradle eklentileri
    └── app/
        ├── build.gradle.kts                   # Otomatik sürüm artırma, debug/release ayarları, R8, APK adlandırma
        ├── proguard-rules.pro                 # Release R8 karartma, log temizleme, WebView/JobService koruma kuralları
        └── src/
            ├── debug/res/xml/network_security_config.xml   # Debug: yerel Wi-Fi testleri için HTTP açık
            ├── release/res/xml/network_security_config.xml # Release: yalnızca HTTPS (cleartext kapalı, pinning şablonu)
            └── main/
            ├── AndroidManifest.xml            # İzinler, cleartext dev ayarı ve FieldSyncJobService kaydı
            ├── res/values/strings.xml         # Uygulama adı: "SİZ"
            └── java/com/androsensor/
                ├── MainActivity.kt            # Başlangıç izin akışı, tema sarmalayıcı, alt menü ve sekme yönlendirme
                ├── MainViewModel.kt           # Merkezi durum yönetimi, GPS önbellekleme, kayıt/silme/senkronizasyon
                ├── api/InfoTrackApiClient.kt  # .NET 10 REST API istemcisi (HttpURLConnection + org.json)
                ├── data/
                │   ├── FieldModels.kt         # DropdownItem, AppConfig, ThemeMode, AppColorScheme, Entity modelleri
                │   ├── LocalFieldDataStore.kt # Yerel gömülü veritabanı arayüzü (DuckDB takılabilir mimari)
                │   └── SqliteFieldDataStore.kt# SQLite (DB v3) uygulaması: dropdown, kayıt, fotoğraf, GPS breadcrumb
                ├── camera/
                │   ├── GeoPhotoManager.kt     # EXIF GPS yazma, GUID_<sıra>.jpg adlandırma, Pictures/SIZ kaydı
                │   └── CameraCaptureSheet.kt  # CameraX vizörü, canlı/önbellek GPS rozeti, doğruluk uyarısı/engeli
                ├── location/
                │   ├── LocationModels.kt      # GNSS uydu, takımyıldız ve konum durum modelleri
                │   └── LocationTelemetryManager.kt # AOSP LocationManager + GnssStatus.Callback (GMS bağımsız)
                ├── network/
                │   ├── NetworkModels.kt       # Wi-Fi, Hücresel (5G/4G/3G/2G), RX/TX hız modelleri
                │   └── NetworkTelemetryManager.kt # ConnectivityManager, TrafficStats, TelephonyManager, WifiManager
                ├── sync/
                │   ├── NetworkQualityEvaluator.kt # Oracle kurallarına göre ağ kalitesi uygunluk denetimi
                │   └── FieldSyncJobService.kt # Periyodik JobScheduler arka plan aktarım ve fotoğraf saklama temizliği
                └── ui/
                    ├── Components.kt          # TelemetryCard, SectionCard, SignalBars ortak bileşenleri
                    ├── FieldCaptureTab.kt     # "Kayıt Al" ekranı (fotoğraf, harita, kademeli listeler, not/miktar/maliyet)
                    ├── CaptureLocationMapView.kt # Kayıt ekranı pinch-zoom OSM mini/tam haritası + manuel konum seçimi
                    ├── RecordsTab.kt          # "Kayıtlar" ekranı (arama, harita/liste görünümü, fotoğraf önizleme, silme)
                    ├── RecordsBasemapView.kt  # Kayıtlar sekmesi pinch-zoom OSM altlık haritası ve işaretçiler
                    ├── SettingsTab.kt         # "Ayarlar" ekranı (tema, renk paleti, API URL, politikalar, LDAP/SMS, sürüm)
                    ├── LocationTab.kt         # "GNSS" test/debug sekmesi (uydu C/N0, doğruluk dağılımı)
                    ├── NetworkTab.kt          # "Ağ" test/debug sekmesi (RX/TX grafiği, sinyal kalitesi)
                    └── theme/Theme.kt         # Sistem/Açık/Koyu tema ve 5 renk paleti (Okyanus, Zümrüt, Kehribar, Yakut, Mor)
```

---

## 2. Veritabanı Mimarisi (`/database` — Oracle 19c+)

### Tablolar
| Tablo | Amaç | Önemli Kolonlar ve Kurallar |
|---|---|---|
| **`IT_DROPDOWN_ITEM`** | Dinamik N-seviyeli üst-alt açılır liste kataloğu | `ID`, `PARENT_ID` (self-FK), `LEVEL_NO`, `CODE` (UK), `NAME`, `SORT_ORDER`, `IS_ACTIVE`, `DEFAULT_UNIT_COST`, `CURRENCY_CODE`, yedek alanlar (`SPARE_STR_1..3`, `SPARE_NUM_1..3`, `SPARE_FLAG_1..2`, `EXTRA_JSON`). |
| **`IT_APP_CONFIG`** | Sunucudan cihaza aktarılan global politikalar | `CONFIG_KEY` (PK), `CONFIG_VALUE`, `VALUE_TYPE`, `CATEGORY`, `DESCRIPTION`. |
| **`IT_USER_CONFIG`** | Kullanıcı bazlı test/debug yetkisi | `USERNAME` (PK), `SHOW_DEBUG_TABS` (`0`/`1`), `NOTES`. Global `SHOW_DEBUG_TABS` ayarını kullanıcı bazında ezer. |
| **`IT_FIELD_RECORD`** | Saha kayıtları ana tablosu | `RECORD_GUID` (PK), `LEVEL1_ITEM_ID` (zorunlu), `LEVEL2_ITEM_ID`, `LEVEL3_ITEM_ID`, `SELECTED_ITEM_ID`, `DROPDOWN_PATH_JSON`, `NOTES`, `AMOUNT` (varsayılan `1`), `ESTIMATED_COST`, birincil konum (`LATITUDE`, `LONGITUDE`, `ACCURACY_METERS`, `LOCATION_SOURCE`, `LOCATION_FIX_AGE_SECONDS`), manuel düzeltmede orijinal sistem GPS yedeği (`ORIG_LATITUDE`, `ORIG_LONGITUDE`, `ORIG_ACCURACY_METERS`, `ORIG_LOCATION_PROVIDER`, `ORIG_LOCATION_SOURCE`), çıkış telafi konumu (`RECOVERY_LATITUDE`, `RECOVERY_LONGITUDE`, `RECOVERY_ACCURACY_METERS`, `RECOVERY_CAPTURED_AT`), ağ telemetrisi (`DOWNSTREAM_KBPS`, `UPSTREAM_KBPS`), soft-delete (`IS_DELETED` `0`/`1`, `DELETED_AT`). |
| **`IT_FIELD_PHOTO`** | Kayda bağlı fotoğraf üstverileri | `PHOTO_GUID` (PK), `RECORD_GUID` (FK), `SEQUENCE_NO`, `FILE_NAME` (`<recordGuid>_<seq>.jpg`), `LOCAL_DEVICE_PATH`, fotoğrafın kendi GPS/doğruluk/kaynak bilgileri, `IS_PRIMARY_LOCATION`, `UPLOAD_STATUS` (`LOCAL_ONLY`), `IS_DELETED`. `(RECORD_GUID, SEQUENCE_NO)` üzerinde `UK_IT_PHOTO_REC_SEQ` benzersiz indeksi vardır. |
| **`IT_SMS_OTP`** | LDAP sonrası SMS doğrulama kodları | `OTP_ID`, `USERNAME`, `PHONE_NUMBER`, `OTP_HASH` (SHA-256), `EXPIRES_AT`, `VERIFIED_AT`, `ATTEMPT_COUNT`. |
| **`IT_AUTH_SESSION`** | 16 saatlik oturum denetim tablosu | `SESSION_GUID`, `USERNAME`, `PHONE_NUMBER`, `DEVICE_ID`, `ISSUED_AT`, `EXPIRES_AT`, `REVOKED_AT`. |
| **`IT_SYSTEM_LOG`** | Birleşik 3 katmanlı Android telemetri + .NET 10 API log tablosu | `LOG_GUID` (PK), `SOURCE` (`ANDROID`/`API`), `LAYER` (`CRASH`/`OPERATIONAL`/`ANALYTICS`/`API`), `LOG_LEVEL`, `CATEGORY`, `EVENT_NAME`, `MESSAGE`, `STACK_TRACE`, `PAYLOAD_JSON`, `USERNAME`, `DEVICE_ID`, `APP_VERSION`, `OS_VERSION`, `SCREEN_NAME`, `CORRELATION_ID`, `HTTP_METHOD`, `HTTP_PATH`, `HTTP_STATUS_CODE`, `DURATION_MS`, `OCCURRED_AT`, `RECEIVED_AT`. |

### `IT_APP_CONFIG` Varsayılan Politikaları
| Anahtar | Varsayılan | Açıklama |
|---|---|---|
| `AUTH_ENABLED` | `false` | LDAP + SMS kimlik doğrulaması (ilk test sürümünde kapalı). |
| `AUTH_SESSION_VALIDITY_HOURS` | `16` | Oturumun yeniden doğrulama gerektirmeden geçerli olacağı saat. |
| `AUTH_SMS_OTP_EXPIRY_MINUTES` | `5` | SMS doğrulama kodunun geçerlilik süresi (dakika). |
| `AUTH_MAX_OTP_ATTEMPTS` | `5` | Hatalı SMS OTP deneme üst limiti. |
| `PHOTO_RETENTION_DAYS` | `30` | Senkronize edilmiş yerel fotoğrafların cihazda tutulma süresi (gün). |
| `PHOTO_QUALITY_LEVEL` | `BALANCED` | Fotoğraf kayıt kalitesi: `MAXIMUM` (cihazın tam sensör çözünürlüğü, %100 kayıpsız yeniden sıkıştırmasız), `HIGH` (%90, 2560px), `BALANCED` (%82, 1920px), `COMPACT` (%72, 1280px). |
| `CAMERA_AF_TIMEOUT_MS` | `900` | Deklanşör sonrası otomatik odaklanma (AF) için maks. bekleme süresi (ms, `0..5000`; `0` ise beklemeden çeker; UI'da gösterilmez, DB'den yönetilir). |
| `GPS_REQUIRED_ACCURACY_METERS` | `15.0` | Hedef yatay GPS doğruluğu (metre). |
| `GPS_BLOCK_ON_POOR_ACCURACY` | `false` | `true` ise düşük doğrulukta fotoğraf çekimini engeller; `false` ise uyarır. |
| `GPS_BREADCRUMB_INTERVAL_SECONDS` | `10` | İyi GPS konumlarının yerel önbelleğe kaydedilme aralığı (sn). |
| `GPS_LIVE_FRESHNESS_SECONDS` | `30` | Canlı GPS konumunun taze sayılacağı maks. süre (sn). |
| `GPS_BREADCRUMB_RETENTION_MINUTES` | `60` | Yerel SQLite `gps_breadcrumbs` iz geçmişinin saklama süresi (dk). |
| `GPS_CACHE_FALLBACK_ENABLED` | `true` | Kapalı alan/bodrumda canlı GPS yokken son iyi önbellek konumuna düşmeyi açar/kapatır. |
| `GPS_CACHE_MAX_AGE_MINUTES` | `15` | Kapalı alan/bodrum fallback için önbellekteki konumun maks. yaşı (dk). |
| `GPS_RECOVERY_ENABLED` | `true` | GPS geri geldiğinde son çevrimdışı kayıtlara `RECOVERY_*` çıkış konumu eklemeyi açar/kapatır. |
| `GPS_RECOVERY_WINDOW_MINUTES` | `10` | GPS geri geldiğinde son çevrimdışı kayıtlara çıkış konumu ekleme penceresi (dk). |
| `SYNC_MIN_NETWORK_TYPE` | `CELLULAR_4G` | Arka plan aktarımı için minimum ağ türü (`ANY`, `CELLULAR_3G`, `CELLULAR_4G`, `WIFI_ONLY`). |
| `SYNC_REQUIRE_VALIDATED_INTERNET` | `true` | `NET_CAPABILITY_VALIDATED` zorunluluğu. |
| `SYNC_MIN_SIGNAL_LEVEL` | `2` | Minimum sinyal çubuğu (`0..4`). |
| `SYNC_MIN_DOWNSTREAM_KBPS` | `500` | Minimum indirme bant genişliği (Kbps). |
| `SYNC_MIN_UPSTREAM_KBPS` | `250` | Minimum yükleme (upload) bant genişliği (Kbps). |
| `SYNC_INTERVAL_MINUTES` | `15` | Periyodik `JobScheduler` senkronizasyon aralığı (dk). |
| `SYNC_MIN_PERIODIC_INTERVAL_MINUTES` | `15` | Periyodik senkronizasyon alt sınır sınırı (dk; Android OS alt limiti 15 dk). |
| `HTTP_CONNECT_TIMEOUT_MS` | `8000` | Android API istekleri için HTTP bağlantı zaman aşımı (ms). |
| `HTTP_READ_TIMEOUT_MS` | `15000` | Android API istekleri için HTTP okuma zaman aşımı (ms). |
| `MAP_TILE_URL_TEMPLATE` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Kayıtlar ve Kayıt Al haritalarında kullanılan XYZ altlık harita URL şablonu. |
| `MAP_DEFAULT_CENTER_LAT` / `LON` | `39.9208` / `32.8541` | GPS veya kayıt yokken haritanın açılacağı varsayılan merkez koordinatı. |
| `FILE_UPLOAD_ENABLED` | `false` | v1 test sürümünde kapalı; fotoğraf ikili verisi yüklenmez, yalnızca üstveri Oracle'a yazılır. |
| `FILE_UPLOAD_API_URL` | `https://files.example.local/api/v1/fileupload` | Gelecekte bağlanacak harici dosya yükleme servisi adresi. |
| `SHOW_DEBUG_TABS` | `false` | Global varsayılan olarak GNSS/Ağ test sekmeleri gizlidir; `IT_USER_CONFIG` ile kullanıcı bazında açılır. |
| `TELEMETRY_ENABLED` | `true` | Android çökme ve operasyonel telemetri toplama ana anahtarı. |
| `TELEMETRY_MIN_LOG_LEVEL` | `INFO` | Kaydedilecek minimum operasyonel log seviyesi (`DEBUG`, `INFO`, `WARN`, `ERROR`). |
| `TELEMETRY_ANALYTICS_ENABLED` | `true` | Katman 3 kullanıcı davranış analitiği (ekran geçişi, form süresi, GPS pin sürükleme mesafesi). |
| `TELEMETRY_BATCH_SIZE` | `100` | GZIP toplu aktarımda tek seferde gönderilecek maks. log satırı. |
| `TELEMETRY_LOCAL_MAX_ROWS` | `2000` | Yerel SQLite `app_telemetry_logs` tablosu halka tampon (ring-buffer) sınırı. |
| `API_LOG_ENABLED` | `true` | .NET 10 arka uç HTTP istek ve hata loglarının `IT_SYSTEM_LOG` tablosuna asenkron yazımı. |

### Görünüm & Migration Sırası
- Yeni kurulumda sırasıyla: `01_ddl_schema.sql` → `02_dml_seed_data.sql` → `03_views.sql` (ve test kullanıcısına debug sekmesi için `05_migration_user_debug_tabs.sql`).
- Mevcut veritabanını güncellemek için tüm migration scriptleri (`04`–`08`) **idempotent** (tekrar çalıştırılabilir) olarak yazılmıştır.

---

## 3. .NET 10 Oracle REST API (`/backend/InfoTrack.Api`)

### Yapılandırma (`appsettings.json`)
- `Urls`: `http://0.0.0.0:5000` (aynı Wi-Fi üzerindeki Android cihazlardan erişim için).
- `Database:UseInMemoryFallback`: `false` (Oracle'a bağlanır: `127.0.0.1:1521/FREEPDB1`, kullanıcı/şema `app_user`). `true` yapılırsa Oracle olmadan bellek içi test deposu kullanılır.
- `Auth:Enabled`: `false` (ilk test sürümünde tüm uçlar `TEST_USER` kimliğiyle çalışır; `true` yapıldığında 16 saatlik JWT Bearer zorunlu olur).

### REST API Uç Noktaları (`Program.cs`)
| Metot & Yol | İşlev ve Mantık Akışı |
|---|---|
| `GET /health` | Servis sağlık durumu, aktif depo modu (`oracle` / `in-memory-test`) ve `authEnabled` bilgisini döner. |
| `GET /api/v1/auth/status` | Kimlik doğrulamanın açık/kapalı olduğunu ve oturum süresini (16 saat) bildirir. |
| `POST /api/v1/auth/login` | **1. Adım**: `LdapAuthService.AuthenticateAsync` ile LDAP bind doğrular, kullanıcının telefonunu okur, 6 haneli OTP üretir, SHA-256 özetini `IT_SMS_OTP` tablosuna yazar ve `ISmsSender` üzerinden SMS gönderir. |
| `POST /api/v1/auth/verify-sms` | **2. Adım**: OTP kodunu, süresini ve deneme sayısını doğrular; `IT_AUTH_SESSION` kaydı açar ve 16 saat geçerli HS256 JWT döner. |
| `GET /api/v1/bootstrap?username=` | Android uygulamasının yerel veritabanını besleyen ana uç: aktif `IT_DROPDOWN_ITEM` ağacını, ham `IT_APP_CONFIG` satırlarını ve kullanıcı bazlı `IT_USER_CONFIG.SHOW_DEBUG_TABS` çözümlemesi yapılmış `TypedAppConfigDto` nesnesini döner. |
| `GET /api/v1/dropdowns` | Aktif tüm açılır liste öğelerini (yedek alanlar ve birim maliyetlerle) döner. |
| `GET /api/v1/config?username=` | Çözümlenmiş ayarları ve ham config satırlarını döner. |
| `POST /api/v1/records` | Tekil saha kaydı + fotoğraf üstverilerini `RECORD_GUID` üzerinden idempotent `MERGE INTO IT_FIELD_RECORD` ve `IT_FIELD_PHOTO` içine yazar. |
| `POST /api/v1/records/batch` | Android çevrimdışı kuyruğundan gelen toplu kayıtları tek tek işler, başarılı `syncedRecordGuids` listesini ve varsa hataları döner. |
| `GET /api/v1/records?limit=50` | `IS_DELETED = 0` olan son kayıtları fotoğraf sayılarıyla listeler. |
| `DELETE /api/v1/records/{recordGuid}` | **Soft-Delete**: Transaction içinde `IT_FIELD_RECORD.IS_DELETED = 1, DELETED_AT = SYSTIMESTAMP` ve `IT_FIELD_PHOTO.IS_DELETED = 1` olarak günceller. |
| `POST /api/v1/telemetry/batch` | GZIP sıkıştırmalı (`Content-Encoding: gzip`) Android 3 katmanlı telemetri (`CRASH`, `OPERATIONAL`, `ANALYTICS`) kayıtlarını idempotent olarak `IT_SYSTEM_LOG` tablosuna yazar. |
| `GET /api/v1/telemetry/recent?layer=&level=&limit=` | `IT_SYSTEM_LOG` tablosundan son Android ve API loglarını katman/seviye filtresiyle listeler. |
| `POST /api/v1/fileupload/stub` | İleride bağlanacak harici `fileupload` API için varsayılan/stub uç. |

---

## 4. Android Uygulaması — SİZ (Saha İz) (`/android`)

### Otomatik Sürümleme (`version.properties` & `app/build.gradle.kts`)
- Her `./gradlew assembleDebug`, `assembleRelease`, `bundleDebug` veya `bundleRelease` çalıştırıldığında `android/version.properties` içindeki `VERSION_PATCH` ve `VERSION_CODE` otomatik olarak **+1** artırılır.
- Üretilen APK adı otomatik olarak **`SIZ-v<MAJOR>.<MINOR>.<PATCH>-debug.apk`** olur (ör. `SIZ-v1.0.1-debug.apk`).
- `BuildConfig.VERSION_NAME` ve `BuildConfig.VERSION_CODE` değerleri **Ayarlar → Uygulama Bilgisi** kartında canlı gösterilir.

### Başlangıç İzin Akışı (`MainActivity.kt`)
- Uygulama ilk açıldığında (`LaunchedEffect(Unit)`) eksik olan **Kamera**, **Hassas/Yaklaşık Konum**, **Telefon Durumu** (hücresel ağ kalitesi için) ve Android 7–9 cihazlarda **Depolama** izinlerini otomatik olarak ister.
- Konum izni verilir verilmez `viewModel.ensureLocationTrackingStarted()` çağrılarak GNSS takibi hemen başlatılır.

### Alt Menü (NavigationBar) ve Yetkilendirme
- **Normal Kullanıcılar (`showDebugTabs = false`)**: `Kayıt Al` | `Kayıtlar` | `Ayarlar`.
- **Test / Admin Kullanıcıları (`showDebugTabs = true`, `IT_USER_CONFIG` ile açılır)**: `Kayıt Al` | `Kayıtlar` | `GNSS` | `Ağ` | `Ayarlar`.

---

### Sekme 1: `Kayıt Al` (`FieldCaptureTab.kt`, `CameraCaptureSheet.kt`, `CaptureLocationMapView.kt`)

| UI Elemanı / Buton | Davranış ve Mantık Akışı |
|---|---|
| **Canlı GNSS Başlık Şeridi** | Düzeltilmiş konum varsa onu, yoksa Silinmeyen Foto #1 konumunu, yoksa canlı GNSS koordinatlarını, doğruluk (`±m`), hedef doğruluk ve uydu sayısını (`kullanılan/toplam`) gösterir. |
| **İlk Konumlu Fotoğrafı Çek / Fotoğraf Ekle** | `CameraCaptureDialog` (CameraX) açar. Her fotoğraf çekiminde benzersiz `photoGuid` ve `<recordGuid>_<sıra>.jpg` dosya adı üretilir, EXIF GPS etiketleri yazılır ve `Pictures/SIZ` altına kaydedilir. |
| **Kamera Vizörü & Doğruluk Kuralı** | Canlı GPS doğruluk ≤ hedef ise yeşil (`CANLI`), bodrum/kapalı alanda canlı GPS yok veya bozuksa son 15 dk içindeki 10sn önbellek konumunu mavi (`ÖNBELLEK GPS`) olarak kullanır. `GPS_BLOCK_ON_POOR_ACCURACY=true` ve ne canlı ne önbellek iyi konum yoksa deklanşörü kilitler. |
| **Fotoğraf Galerisi & `×` Sil Butonu** | Çekilen fotoğraflar yatay şeritte listelenir. İlk silinmeyen fotoğraf her zaman **`ANA KONUM`** rozeti taşır; ilk fotoğraf silinirse 2. fotoğraf otomatik olarak yeni `ANA KONUM` olur. |
| **Konum Doğrulama Haritası (`CaptureLocationMapView`)** | OpenStreetMap altlığı (çevrimdışıyken koordinat ızgarası), iki parmakla yakınlaştırma (**pinch-to-zoom**), sürükleme ve sağ altta `+`/`−`/`⌖` butonları. Mavi nokta+daire = canlı GPS, yeşil pin = Foto #1, turuncu pin = Foto #2+, kırmızı pin = manuel seçilen konum. |
| **Konumu Düzelt → Tamam / Vazgeç / Orijinal GPS** | **Konumu Düzelt** butonuna basıldığında düzenleme modu açılır; haritaya dokunularak nokta seçilir ve üst çubuk **Tamam** / **Vazgeç** butonlarına dönüşür. **Tamam** seçilen noktayı `LOCATION_SOURCE = 'MANUAL_ADJUSTED'` olarak onaylar; **Orijinal GPS** ham fotoğraf konumuna döndürür. **Büyüt** ikonu haritayı tam ekran açar (`×` kapatma butonu sağ üstte, zoom butonları sağ altta çakışmaz). |
| **Dinamik Kademeli Açılır Listeler (`1. Seviye`, `2. Seviye`, `3. Seviye`...)** | Yerel SQLite'daki `IT_DROPDOWN_ITEM` ağacından üst seçime göre alt seviyeleri dinamik üretir. Her seçili kutunun sağındaki **`×` Temizle** butonu o seviyeyi ve altındaki tüm alt seviyeleri tek dokunuşla temizler. `DEFAULT_UNIT_COST` tanımlı öğe seçildiğinde maliyeti otomatik önerir. |
| **Notlar, Miktar (`−` / Elle Giriş / `+`) ve Maliyet** | Her zaman görünürdür. **Miktar** hem `−`/`+` butonlarıyla hem de ortadaki sayı kutusuna dokunarak doğrudan klavyeden düzenlenebilir. Miktar değiştiğinde katalogdan gelen birim maliyet varsa `Maliyet = birim maliyet × miktar` otomatik güncellenir; kullanıcı maliyeti elle değiştirebilir. |
| **Temizle / Kaydet Butonları** | **Kaydet** en az 1 fotoğraf ve en az 1. seviye seçimi yapıldığında aktif olur. Kayıt SQLite'a (`PENDING`) yazılır; ağ kalitesi uygunsa anında Oracle API'ye aktarılır, değilse kuyruğa alınır. |

---

### Sekme 2: `Kayıtlar` (`RecordsTab.kt`, `RecordsBasemapView.kt`)

| UI Elemanı / Buton | Davranış ve Mantık Akışı |
|---|---|
| **Arama Çubuğu** | Kayıtları kategori yolu, not, kayıt GUID, aktarım durumu veya fotoğraf dosya adına göre anlık filtreler (`×` ile temizlenir). |
| **Görünüm Seçici (`Liste` / `Harita+Liste` / `Tam Harita`)** | Kayıtları salt liste, üstte altlık harita + altta liste veya tam ekran harita olarak gösterir. |
| **Altlık Harita (`RecordsBasemapView`)** | Pinch-zoom ve sürükleme destekli OSM haritasında tüm konumlu kayıtları (yeşil = aktarıldı, amber = bekliyor, kırmızı = seçili) ve varsa kesikli çizgiyle çıkış/recovery GPS noktasını gösterir. İşaretçiye dokununca bilgi kartı açılır. |
| **Aktar (`N`) / Tanımları Çek / Şimdi Zorla Aktar** | `NetworkQualityEvaluator` ile ağ kalitesini kontrol ederek bekleyen kayıtları `/api/v1/records/batch` ucuna gönderir. **Tanımları Çek** `/api/v1/bootstrap` üzerinden en güncel dropdown ve politikaları indirir. |
| **Kayıt Kartı Fotoğraf Şeridi** | Her kaydın çekilmiş fotoğraflarını küçük resimler halinde gösterir; dokunulduğunda **tam ekran fotoğraf önizleme** (dosya adı, koordinat, doğruluk, kaynak) açılır. |
| **Haritada Gör & Sil (`Çöp Kutusu`)** | **Haritada Gör** haritayı o kayda odaklar. **Sil** onay penceresi açar; onaylanınca cihazdaki fotoğrafları ve SQLite kaydını siler, kayıt aktarılmışsa Oracle API'ye `DELETE /api/v1/records/{guid}` göndererek `IS_DELETED = 1` yapar. |

---

### Sekme 3 & 4 (Test / Debug): `GNSS` (`LocationTab.kt`) ve `Ağ` (`NetworkTab.kt`)
- Yalnızca `showDebugTabs = true` yetkisine sahip kullanıcılarda görünür.
- **GNSS**: Canlı enlem/boylam/yükseklik/hız/yön, yatay/dikey doğruluk, kullanılan/görünen uydu sayısı, takımyıldız dağılımı (GPS, GLONASS, Galileo, BeiDou, QZSS, SBAS, NavIC) ve uydu başına `C/N0` sinyal çubukları.
- **Ağ**: Aktif taşıyıcı (Wi-Fi/Hücresel/Ethernet), doğrulanmış internet, ölçülü bağlantı, 24 saniyelik canlı RX/TX hız grafiği, operatör, 5G/4G/3G nesli, dBm/ASU/çubuk seviyesi ve Wi-Fi RSSI/frekans/bağlantı hızı.

---

### Sekme 5: `Ayarlar` (`SettingsTab.kt`)

| Kart / Eleman | İşlev |
|---|---|
| **Görünüm ve Tema Ayarları** | **Tema Modu** (`Sistem` / `Açık` / `Koyu`) ve **5 Renk Paleti** (`Okyanus`, `Zümrüt`, `Kehribar`, `Yakut`, `Mor`) seçimi anında uygulanır ve cihazda saklanır. |
| **Oracle REST API (.NET 10)** | API Base URL girişi (ör. `http://192.168.1.107:5000`), **Adresi Kaydet** ve **Ayarları Çek** (`/api/v1/bootstrap`). |
| **Saha, GPS ve Senkronizasyon Politikaları** | GPS doğruluğu (m), fotoğraf saklama süresi (gün), oturum süresi (saat), düşük doğrulukta çekimi engelleme anahtarı, aktif debug sekme durumu, kapalı alan GPS önbellek özeti, ağ kalitesi kuralları ve **Eski Fotoğrafları Şimdi Temizle** butonu. |
| **LDAP + SMS Doğrulama** | Kimlik doğrulama aç/kapa anahtarı, LDAP kullanıcı/şifre girişi (**1. Adım**), 6 haneli SMS OTP doğrulama (**2. Adım**), 16 saatlik oturum bitiş bilgisi ve **Oturumu Kapat**. |
| **Uygulama Bilgisi** | `SİZ — Saha İz`, otomatik artan sürüm (`Sürüm: vX.Y.Z (Derleme N)`) ve cihaz Android sürüm/API bilgisi. |

---

## 5. Çevrimdışı ve Kapalı Alan (Bodrum) GPS Mantık Akışı

1. **10 Saniyelik Önbellekleme (`MainViewModel.observeLocationForBreadcrumbsAndRecovery`)**: GNSS doğruluğu hedef eşiğin altındayken her `10` saniyede bir SQLite `gps_breadcrumbs` tablosuna konum kaydedilir (60 dk'dan eski izler otomatik temizlenir).
2. **Bodrum / GPS Yokken Çekim**: Canlı GPS yoksa veya 30 saniyeden eskiyse/düşük doğruluktaysa, kamera otomatik olarak son 15 dakika içindeki en güncel iyi önbellek konumunu (`CACHED_LAST_GOOD` + kaç saniye önce alındığı bilgisiyle) fotoğrafa ve kayda ekler.
3. **Dışarı Çıkınca GPS Geri Gelmesi**: Kullanıcı binadan çıkıp iyi bir GNSS konumu yakalandığında, son `10` dakika içinde `CACHED_LAST_GOOD` veya `NONE` olarak kaydedilmiş kayıtlara otomatik olarak `RECOVERY_LATITUDE / RECOVERY_LONGITUDE / RECOVERY_ACCURACY_METERS / RECOVERY_CAPTURED_AT` eklenir ve kayıt yeniden `PENDING` işaretlenerek Oracle'a güncellenir.
4. **Yaşam Döngüsü Uyumlu GNSS & Ağ Kurtarma (`MainActivity` + `LocationTelemetryManager`)**:
   - Uygulama arka plana geçtiğinde (`ON_STOP`) GNSS dinleyicileri temiz şekilde durdurulur (gece boyunca Android Doze'un dinleyiciyi askıda/zombi bırakmasını ve pil tüketimini önler).
   - Uygulama tekrar öne geldiğinde (`ON_RESUME`) `restartTracking()` ile `GPS_PROVIDER`, `NETWORK_PROVIDER` ve Android 12+ `FUSED_PROVIDER` taze olarak yeniden kaydedilir, ağ telemetrisi yenilenir ve bekleyen çevrimdışı kayıtlar uygunsa otomatik aktarılır.
   - `onProviderEnabled()` konum servisi sonradan açıldığında takibi otomatik yeniden başlatır; kaba ağ konumlarının taze (<10 sn) ve daha hassas GPS konumunu ezmesi engellenir.
5. **Arka Plan Senkronizasyonu (`FieldSyncJobService` — `JobScheduler`)**:
   - **Periyodik Görev (`JOB_ID_PERIODIC = 4102`)** ve çevrimdışı kayıt alındığında tetiklenen **Anlık Ağ-Bağımlı Görev (`JOB_ID_IMMEDIATE = 4103`, üstel backoff)** birlikte çalışır.
   - Her iki görev de `RECEIVE_BOOT_COMPLETED` + `setPersisted(true)` ile cihaz yeniden başlatılsa bile korunur.
6. **Üç Katmanlı Telemetri ve Birleşik Loglama (`TelemetryManager.kt` + `ApiLogBackgroundQueue.cs` → `IT_SYSTEM_LOG`)**:
   - **Katman 1 — Çökmeler ve Sistem Hataları (`CRASH`)**: `UncaughtExceptionHandler` çökme anında son 25 eylem izini (breadcrumb) ve stack trace'i `filesDir/crashes/` içine yazar; Android 11+ (API 30+) cihazlarda `ActivityManager.getHistoricalProcessExitReasons` ile **ANR**, **Native JNI çökmesi** ve **Low-Memory Kill** olayları da yakalanır. Çökme logları herhangi bir internet bağlantısında **anında** Oracle'a gönderilir.
   - **Katman 2 — Operasyonel ve Senkronizasyon Logları (`OPERATIONAL`)**: HTTP durum/süreleri, arka plan `JobScheduler` sonuçları ve GPS kurtarma olayları yerel SQLite `app_telemetry_logs` tablosunda tutulur ve ağ kalitesi uygun olduğunda **GZIP sıkıştırmalı** toplu paketle aktarılır.
   - **Katman 3 — Kullanıcı Davranışı Analitiği (`ANALYTICS`)**: Ekran geçişleri (`screen_view`), form tamamlama süresi (`record_saved`), liste temizleme (`dropdown_cleared`), fotoğraf silme (`photo_deleted`) ve manuel GPS düzeltme mesafesi (`gps_pin_adjusted`, Haversine metre) yapılandırılmış JSON olarak kuyruklanır ve GZIP ile aktarılır.
   - **Katman 4 — .NET 10 Arka Uç API Logları (`API`)**: `ApiRequestLoggingMiddleware` ve sınırlı `Channel<SystemLogItemDto>` kullanan `ApiLogBackgroundQueue`, API yanıt süresini etkilemeden her HTTP isteğini ve yakalanmayan sunucu hatasını `IT_SYSTEM_LOG` tablosuna asenkron yazar.

---

## 6. Debug vs. Sertleştirilmiş (Hardened) Release APK Güvenlik Farkları

| Özellik | Debug APK (`assembleDebug`) | Sertleştirilmiş Release APK (`assembleRelease`) |
|---|---|---|
| **R8 Kod Karartma (Obfuscation)** | Kapalı (`isMinifyEnabled = false`) | Açık (`isMinifyEnabled = true`, `-repackageclasses 'o'`, kaynak dosya adları gizli) |
| **Kaynak Küçültme (Resource Shrinking)** | Kapalı (~18 MB) | Açık (`isShrinkResources = true`, ~2.6 MB) |
| **Log Temizleme** | Loglar açık | `Log.v/d/i/w` çağrıları derlemede silinir (`proguard-rules.pro`) |
| **Ağ Güvenliği (`network_security_config.xml`)** | Cleartext HTTP açık (yerel Wi-Fi `http://192.168.1.107:5000` testi için) | Yalnızca HTTPS (`cleartextTrafficPermitted="false"`, isteğe bağlı TLS certificate pinning şablonu) |
| **Android Yedekleme (`allowBackup`)** | `false` (SQLite ve oturum verisi `adb backup` ile alınamaz) | `false` |
| **Debuggable** | `true` | `false` |
| **Varsayılan GNSS/Ağ Sekmeleri** | `true` (test için açık) | `false` (yalnızca Oracle `IT_USER_CONFIG` ile kullanıcı bazlı açılır) |

### Release APK İmzalamak İçin (Üretim)
1. Bir kez imza anahtarı (keystore) oluşturun:
   ```bash
   cd android
   keytool -genkey -v -keystore siz-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias siz
   ```
2. `android/keystore.properties` dosyasını oluşturun *(Git'e eklemeyin)*:
   ```properties
   storeFile=siz-release.jks
   storePassword=SIFRENIZ
   keyAlias=siz
   keyPassword=SIFRENIZ
   ```
   Bu dosya mevcut olduğunda `./gradlew assembleRelease` otomatik olarak imzalı `SIZ-vX.Y.Z-release.apk` üretir.

---

## 7. Manuel Derleme ve Çalıştırma Komutları

### Tek Komutla Tüm Projeyi Derleme (Backend + Debug APK + Release APK)
```bash
./scripts/build_all.sh
```

### Adım Adım Manuel Derleme

#### 1. Oracle Veritabanı (`127.0.0.1:1521/FREEPDB1`, `app_user`)
SQL Developer / DBeaver / SQL*Plus ile `database/` altındaki `01_ddl_schema.sql`, `02_dml_seed_data.sql`, `03_views.sql` (mevcut DB ise ilgili `04`–`09` migration scriptlerini) çalıştırın.

#### 2. .NET 10 Backend API Derleme ve Çalıştırma
```bash
cd backend/InfoTrack.Api
dotnet build -c Release
dotnet run
```
*(Aynı Wi-Fi'deki telefondan erişim için güvenlik duvarında `sudo ufw allow 5000/tcp` açın ve Android **Ayarlar** ekranında `http://<PC-WIFI-IP>:5000` adresini girin.)*

#### 3. Android APK Derleme (Her Derlemede Otomatik Sürüm Artar)
```bash
cd android

# Yalnızca Debug APK (test / yerel HTTP):
./gradlew assembleDebug

# Yalnızca Sertleştirilmiş Release APK (R8 + HTTPS-only):
./gradlew assembleRelease

# İki APK'yı aynı sürüm numarasıyla tek seferde üretme:
./gradlew assembleDebug assembleRelease
```

**Çıktı APK Yolları:**
- Debug: `android/app/build/outputs/apk/debug/SIZ-v<MAJOR>.<MINOR>.<PATCH>-debug.apk`
- Release: `android/app/build/outputs/apk/release/SIZ-v<MAJOR>.<MINOR>.<PATCH>-release.apk` *(keystore yoksa `-release-unsigned.apk`)*


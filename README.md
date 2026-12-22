# SİZ (Sahanın İzi) — Çapraz Platform Saha Veri Toplama, Dinamik Görev ve Konum Sistemi

**SİZ (Sahanın İzi)**, saha ekiplerinin **Android ve iOS** (telefon ve tablet uyumlu) cihazlarda **çevrimdışı öncelikli (offline-first)** olarak geo-etiketli fotoğraf çekmesi, Oracle veritabanından dinamik olarak yönetilen **görev türleri (`İş Emri`, `Bilgi`, `Denetim`, `Acil Arıza`, `Kazı / Çalışma`, ...)** ve **esnek form alanları** (kademeli açılır liste, tekli açılır liste, radyo buton, metin, çok satırlı metin, sayı, tarih, onay kutusu ve koşullu alanlar) ile veri toplaması, harita üzerinde görev türüne özel vektör ikonlarla kendi ve yetkili kapsamındaki diğer kullanıcıların kayıtlarını katman bazlı görüntülemesi ve verileri **.NET 10 Oracle REST API** üzerinden Oracle veritabanına aktarması için tasarlanmış uçtan uca bir çözümdür.

---

## İçindekiler
1. [Monorepo Klasör Yapısı](#1-monorepo-klasör-yapısı)
2. [Mimari, Dosya ve Fonksiyon Referansı](#2-mimari-dosya-ve-fonksiyon-referansı)
3. [Uygulama Mantığı ve Temel İş Akışları](#3-uygulama-mantığı-ve-temel-iş-akışları)
4. [Örnek Kullanım Senaryoları (Use Cases)](#4-örnek-kullanım-senaryoları-use-cases)
5. [Oracle Veritabanı Mimarisi, Tablolar ve Migration Sırası](#5-oracle-veritabanı-mimarisi-tablolar-ve-migration-sırası)
6. [Veritabanı Konfigürasyon Örnekleri (`SIZ_APP_CONFIG` & `SIZ_USER_CONFIG`)](#6-veritabanı-konfigürasyon-örnekleri-it_app_config--it_user_config)
7. [Dinamik Görev, Form Alanı, İkon ve Rol/Kapsam SQL Örnekleri](#7-dinamik-görev-form-alanı-ikon-ve-rolkapsam-sql-örnekleri)
8. [.NET 10 Oracle REST API Referansı ve `curl` Test Örnekleri](#8-net-10-oracle-rest-api-referansı-ve-curl-test-örnekleri)
9. [Mobil Arayüz (UI/UX) Detayları — Telefon ve Tablet](#9-mobil-arayüz-uiux-detayları--telefon-ve-tablet)
10. [Derleme, Çalıştırma ve Test Komutları (Backend, Android APK, iOS / iPhone)](#10-derleme-çalıştırma-ve-test-komutları-backend-android-apk-ios--iphone)

---

## 1. Monorepo Klasör Yapısı

```text
info_track_app_rn/
├── README.md                                          # Bu doküman (uçtan uca teknik ve operasyonel kılavuz)
├── icon.jpeg / icon_koyu.jpeg / splash_screen.jpeg    # SİZ marka görselleri
├── scripts/
│   ├── build_rn_android.sh                            # React Native Debug / Release / Both APK derleme scripti (Node 20 shim + otomatik versiyon)
│   └── build_all.sh                                   # Eski Kotlin + Backend toplu derleme scripti
├── database/                                          # Oracle 19c/21c/23ai DDL, DML, View ve idempotent Migration scriptleri
│   ├── 01_ddl_schema.sql                              # Ana tablolar, PK/FK/UK/CK kısıtları ve indeksler
│   ├── 02_dml_seed_data.sql                           # Varsayılan SIZ_APP_CONFIG ayarları ve 2/3 seviyeli örnek ağaçlar
│   ├── 03_views.sql                                   # Raporlama görünümü (VW_SIZ_FIELD_RECORDS_DETAIL)
│   ├── 04_migration_gps_fallback.sql                  # GPS önbellek (CACHED_LAST_GOOD) & çıkış kurtarma (RECOVERY_*) kolonları
│   ├── 05_migration_user_debug_tabs.sql               # Kullanıcı bazlı SIZ_USER_CONFIG (GNSS/Ağ debug sekmeleri)
│   ├── 06_migration_soft_delete.sql                   # Soft-delete (IS_DELETED / DELETED_AT)
│   ├── 07_migration_amount.sql                        # AMOUNT (Miktar) kolonu
│   ├── 08_migration_manual_location_and_theme.sql     # MANUAL_ADJUSTED konum kaynağı kısıt güncellemesi
│   ├── 09_migration_orig_gps_upstream_photo_quality.sql # ORIG_* GPS yedeği, UPSTREAM_KBPS, PHOTO_QUALITY_LEVEL
│   ├── 10_migration_operational_configs.sql           # OTP limit, harita URL/merkez, GPS tazelik/saklama, HTTP timeout
│   ├── 11_migration_system_log.sql                    # Birleşik SIZ_SYSTEM_LOG tablosu ve telemetri politikaları
│   ├── 12_migration_map_nearby_config.sql             # MAP_NEARBY_RADIUS_METERS & MAP_NEARBY_MAX_RECORDS ayarları
│   ├── 13_migration_dynamic_tasks_and_roles.sql       # Dinamik Görev/Form motoru + Konum bazlı Rol/Yetki tabloları
│   ├── 14_migration_telemetry_ios_source.sql          # SIZ_SYSTEM_LOG.SOURCE için 'IOS' kısıt güncellemesi
│   ├── 15_migration_wkt_geometry.sql                  # GEOMETRY_TYPE + GEOMETRY_WKT (OGC WKT CLOB) kolonları ve mevcut X/Y göçü
│   ├── 16_seed_test_roles_users_tasks.sql             # Genişletilmiş test rolleri, konum birimleri, test kullanıcıları ve görevler
│   ├── 17_migration_task_type_icons.sql               # SIZ_TASK_TYPE.ICON_CODE kolonu ve 16 ikonluk harita ikon seti seed'i
│   ├── 18_migration_pkg_infotrack.sql                 # Oracle PL/SQL paketi (PKG_SIZ: nearby, soft-delete, bootstrap, OTP, telemetry JSON_TABLE, server validation)
│   └── 19_migration_geojson_status_version.sql        # GeoJSON göçü, SIZ_RECORD_STATUS lookup tablosu, CAN_CHANGE_RECORD_STATUS, MAP_NEARBY_DAYS_WINDOW, sürüm kontrolü ve güncel PKG_SIZ
├── backend/
│   └── InfoTrack.Api/                                 # .NET 10 ASP.NET Core Minimal REST API
│       ├── InfoTrack.Api.csproj                       # .NET 10, Dapper, Oracle.ManagedDataAccess.Core, JWT, LDAP
│       ├── appsettings.json                           # Oracle bağlantı dizesi, Urls (0.0.0.0:5000), Auth ve FileUpload ayarları
│       ├── Properties/launchSettings.json             # Yerel geliştirme profilleri
│       ├── Program.cs                                 # DI, JWT/koşullu auth & X-Test-Username middleware, API loglama, tüm REST uçları
│       ├── Models/Dtos.cs                             # Bootstrap, Task, Role, Nearby, FieldRecord, WKT ve Telemetry DTO'ları
│       ├── Services/
│       │   ├── ConfigMapper.cs                        # SIZ_APP_CONFIG + SIZ_USER_CONFIG -> TypedAppConfigDto dönüştürücü
│       │   ├── AuthServices.cs                        # LDAP bind, SHA-256 SMS OTP ve 16 saatlik HS256 JWT üretimi
│       │   └── ApiLogBackgroundQueue.cs               # Asenkron API istek/yanıt loglama kuyruğu (SIZ_SYSTEM_LOG)
│       └── Repositories/
│           ├── IFieldRepository.cs                    # Veri erişim arayüzü
│           ├── OracleFieldRepository.cs               # Gerçek Oracle SQL (Dapper, MERGE, CONNECT BY hiyerarşi, ORA-00904 fallback)
│           └── InMemoryFieldRepository.cs             # Oracle olmadan hızlı yerel test için bellek içi depo
├── mobile/                                            # Aktif React Native + Expo (SDK 58, TypeScript) — Android & iOS (Telefon + Tablet)
│   ├── app.json                                       # Expo yapılandırması (supportsTablet: true, iOS/Android izinleri, ATS)
│   ├── package.json                                   # Bağımlılıklar ve npm run apk:debug / apk:release / apk:both
│   ├── App.tsx                                        # Kök kabuk: Telefon alt menü / Tablet sol ray, üst bildirim çubuğu, canlı GNSS rozeti
│   ├── assets/                                        # siz-icon.jpeg, siz-icon-dark.jpeg, siz-splash.jpeg
│   ├── android/                                       # Expo prebuild ile üretilmiş yerel Gradle 9 projesi (version.properties, keystore)
│   └── src/
│       ├── types/
│       │   ├── field.ts                               # Domain modelleri (AppConfig, TaskType, TaskDefinition, TaskField, UserAccessProfile, UnifiedMapRecord, WKT yardımcısı)
│       │   ├── location.ts                            # LocationUiState (koordinat, doğruluk, sağlayıcı, GNSS/Fused bilgisi)
│       │   └── network.ts                             # NetworkUiState (Wi-Fi/Hücresel, sinyal, bant genişliği)
│       ├── constants/
│       │   └── mapTaskIcons.ts                        # 16 çevrimdışı vektör SVG harita ikonu + MaterialIcons eşleştirmesi ve çözümleyici
│       ├── data/
│       │   ├── sqliteStore.ts                         # expo-sqlite + AsyncStorage çevrimdışı depo, seri işlem kuyruğu (runExclusive), otomatik şema göçü
│       │   ├── seedDropdowns.ts                       # Çevrimdışı varsayılan kademeli açılır liste ağacı
│       │   └── seedTasks.ts                           # Çevrimdışı varsayılan görev türleri (IS_EMRI, BILGI) ve örnek görevler
│       ├── api/
│       │   └── infoTrackApiClient.ts                  # .NET 10 REST API istemcisi (bootstrap, nearby, batch sync, delete, telemetry, LDAP/SMS)
│       ├── services/
│       │   ├── locationService.ts                     # expo-location (Fused/CoreLocation) canlı takip, soğuk başlangıç yeniden deneme, mesafe hesabı
│       │   ├── networkService.ts                      # expo-network + NetInfo ağ türü, sinyal ve bağlantı kalitesi izleyici
│       │   └── geoPhotoService.ts                     # expo-image-manipulator sıkıştırma, yerel klasör + SIZ galeri kaydı, saklama temizliği
│       ├── sync/
│       │   └── networkQualityEvaluator.ts             # SIZ_APP_CONFIG kurallarına göre otomatik/manuel senkronizasyon uygunluk denetimi
│       ├── telemetry/
│       │   └── telemetryManager.ts                    # 3 katmanlı telemetri (CRASH / OPERATIONAL / ANALYTICS), yerel tampon ve toplu gönderim
│       ├── utils/
│       │   └── friendlyError.ts                       # Teknik ağ/HTTP/Oracle hatalarını kullanıcı dostu Türkçe mesajlara çevirir
│       ├── context/
│       │   └── AppContext.tsx                         # Merkezi durum yönetimi, başlangıç izinleri, görev hatırlama, GPS önbellek/kurtarma, 10dk bildirim geçmişi
│       ├── hooks/
│       │   └── useResponsive.ts                       # Telefon vs Tablet (shortestSide >= 600dp, isWideLayout >= 768dp) ekran ölçüm hook'u
│       ├── theme/
│       │   ├── palettes.ts                            # 5 renk paleti (OCEAN, EMERALD, AMBER, CRIMSON, VIOLET) × Açık/Koyu tema
│       │   └── ThemeContext.tsx                       # Sistem/Açık/Koyu tema sağlayıcısı
│       ├── components/
│       │   ├── CaptureLocationMap.tsx                 # Tam ekran Leaflet/OSM WebView harita, SVG görev ikon pinleri, liveGpsTopPane, sağ üst zoom
│       │   ├── DynamicTaskForm.tsx                    # DB tabanlı dinamik form motoru (8 alan türü + koşullu görünürlük + IS_REQUIRED + klavye odaklama)
│       │   ├── CameraCaptureModal.tsx                 # expo-camera vizörü, canlı/önbellek GPS rozeti, doğruluk uyarısı/engeli
│       │   ├── CommonUI.tsx                           # SectionCard, ActionButton, TelemetryTile, SignalBars, PillBadge, StatusSnackbar
│       │   └── RecordsBasemap.tsx                     # Yardımcı kayıt harita bileşeni
│       └── screens/
│           ├── FieldCaptureScreen.tsx                 # Birleşik Harita + Ekle + Bilgi Getir/Listele + Satır İçi Detay ekranı (Telefon & Tablet uyumlu)
│           ├── LocationScreen.tsx                     # GNSS / Konum test ve debug sekmesi
│           ├── NetworkScreen.tsx                      # Ağ kalitesi ve senkronizasyon test/debug sekmesi
│           ├── SettingsScreen.tsx                     # Tema, API URL, Test Kullanıcısı değiştirici, Rol/Kapsam kartı, Politikalar, LDAP/SMS
│           └── RecordsScreen.tsx                      # Bağımsız kayıt listesi bileşeni (referans/yardımcı)
└── android/                                           # Eski Kotlin Jetpack Compose referans uygulaması (arşiv / karşılaştırma amaçlı)
```

---

## 2. Mimari, Dosya ve Fonksiyon Referansı

### 2.1 Mobil Uygulama (`mobile/`)
| Dosya | Temel Fonksiyonlar / Bileşenler ve Görevleri |
|---|---|
| `mobile/App.tsx` | `AppShell` (kök düzen, telefon alt bar / tablet sol ray, açılış splash fade-out), üst başlıkta dokunulabilir canlı GNSS doğruluk rozeti, persistent **Üst Bildirim & İlerleme Çubuğu** (son 10 dk bildirim geçmişi modalı) ve `CameraCaptureModal` tetikleyicisi. |
| `mobile/src/context/AppContext.tsx` | `AppProvider`, `useApp`: Tüm uygulama durumunu yönetir. `requestStartupPermissions` (Konum → Kamera → Galeri sırayla), `refreshFromOracleApi` (`GET /bootstrap`), `refreshNearbyRecords` (manuel `GET /records/nearby`), `saveCurrentFieldRecord` (doğrulama + WKT üretimi + SQLite kayıt), `syncPendingRecords` (ağ kalitesi kontrolü + toplu aktarım), `deleteUnifiedRecord` (sahiplik/admin kontrollü yerel + Oracle silme), `selectTask` (son seçilen görevi kalıcı hatırlar), `pushNotification` (10 dk TTL geçmişi). |
| `mobile/src/data/sqliteStore.ts` | `getDb` (tekil `dbPromise`), `runExclusive` (seri işlem kuyruğu — `cannot start a transaction within a transaction` hatasını tamamen önler), `ensureSchema` (idempotent kolon ekleme, eski `NOT NULL` tablo yeniden kurulumu, WKT otomatik backfill), `saveFieldRecord`, `getAllFieldRecords`, `getPendingFieldRecords`, `updateRecordSyncStatus`, `deleteFieldRecord`, `saveGpsBreadcrumb`, `getRecentGoodBreadcrumb`, `enqueueTelemetryLog`, `saveTaskDefinitions`, `saveTaskTypes`, `saveUserAccessProfile`. |
| `mobile/src/api/infoTrackApiClient.ts` | `fetchBootstrap`, `fetchNearbyRecords`, `uploadRecordsBatch`, `deleteRecord`, `uploadTelemetryBatch` (plain JSON), `startLdapLogin`, `verifySmsOtp`. Oturum kapalıyken `X-Test-Username` başlığını otomatik ekler; açıkken `Authorization: Bearer <JWT>` gönderir. |
| `mobile/src/constants/mapTaskIcons.ts` | `MAP_TASK_ICON_CATALOG` (16 vektör SVG + `MaterialIcons` haritası), `resolveTaskIconCode(iconCode, taskTypeCode)` (akıllı varsayılan çözümleyici), `getTaskIconDef`, `LEAFLET_SVG_ICON_MAP` (WebView'a çevrimdışı enjekte edilir). |
| `mobile/src/components/CaptureLocationMap.tsx` | `CaptureLocationMap`, `buildCaptureMapHtml`: Çevrimdışı ızgara yedekli OpenStreetMap Leaflet haritası. `liveGpsTopPane` (`zIndex: 750`) canlı GPS imlecini daima en üstte tutar. `makeRecordPin` görev türüne özel SVG ikonu + sahiplik/durum rengi ile damla pin çizer. Sağ üstte `+`/`−`/`⌖` butonları, harici tarayıcıda (`Linking.openURL`) Leaflet/OSM link açma, `bottomOcclusionFraction` ile açık panel üstüne ortalama. |
| `mobile/src/components/DynamicTaskForm.tsx` | `DynamicTaskForm`, `isFieldVisible`, `buildDefaultDynamicValues`: DB'den gelen `SIZ_TASK_FIELD` listesini `sortOrder` sırasıyla çizer (`TEXT`, `TEXTAREA`, `NUMBER`, `DATE`, `DROPDOWN`, `CASCADING_DROPDOWN`, `RADIO`, `CHECKBOX`). `parentFieldId` + `visibleWhenValue` ile koşullu alanları anlık açar/gizler; `onInputFocus` ile klavye açıldığında aktif alanı klavye üstüne kaydırır. |
| `mobile/src/screens/FieldCaptureScreen.tsx` | Birleşik `Harita` ekranı. Sol üstte koordinat rozeti + 4 katman anahtarı (`Konumum`, `Benim`, `Diğer DB`, `Bekleyen`). Sağ altta `+ Ekle` ve `Bilgi Getir` / `Listele (N)`. Hem telefon hem tablette **alttan açılan** birleşik paneller, dışarı dokunarak önce klavyeyi sonra paneli kapatma, kompakt fotoğraf+bilgi satır içi genişleyen kayıt kartları ve `canDelete` (sahibi veya kapsam içi Admin) yetki kontrolü. |
| `mobile/src/screens/SettingsScreen.tsx` | Tema (3 mod × 5 palet), Oracle API URL + `Ayarları Çek`, **Test Kullanıcısı** değiştirici (`Auth:Enabled = false` modunda rol/kapsam testi), aktif Rol & Konum Kapsamı özeti, fotoğraf kalitesi/saklama temizliği, LDAP + SMS OTP girişi. |
| `mobile/src/services/locationService.ts` | `startLocationWatch`, `getCurrentLocationSnapshot`, `haversineDistanceMeters`. Android'de Google Fused Location Provider (`watchPositionAsync(Highest)`), iOS'ta CoreLocation kullanır. Soğuk başlangıçta GPS fix gelmezse otomatik yeniden deneme yapar. |
| `mobile/src/services/geoPhotoService.ts` | `captureAndSaveGeoPhoto` (`expo-image-manipulator` ile `PHOTO_QUALITY_LEVEL` boyut/kalite sıkıştırması + cihaz klasörü + `SIZ` galeri albümü), `deleteLocalPhoto`, `cleanupExpiredLocalPhotos`. |
| `mobile/src/sync/networkQualityEvaluator.ts` | `evaluateNetworkQuality(networkState, config)`: `SYNC_MIN_NETWORK_TYPE`, `SYNC_REQUIRE_VALIDATED_INTERNET`, `SYNC_MIN_SIGNAL_LEVEL`, `SYNC_MIN_DOWNSTREAM_KBPS`, `SYNC_MIN_UPSTREAM_KBPS` kurallarını denetler. |
| `mobile/src/telemetry/telemetryManager.ts` | `logOperational`, `logAnalytics`, `logCrash`, `flushQueuedTelemetry`: `TELEMETRY_ENABLED` ve `TELEMETRY_MIN_LOG_LEVEL` politikalarına göre yerel SQLite'ta tamponlar ve uygun ağda `/api/v1/telemetry/batch` ucuna gönderir. |
| `mobile/src/utils/friendlyError.ts` | `formatFriendlyError(err, fallback)`: Timeout, DNS, Cleartext, 401/403/500 gibi teknik hataları saha personelinin anlayacağı net Türkçe mesajlara çevirir. |

### 2.2 .NET 10 Backend API (`backend/InfoTrack.Api/`)
| Dosya | Temel Sınıflar / Metotlar ve Görevleri |
|---|---|
| `Program.cs` | Kestrel `0.0.0.0:5000`, Swagger/OpenAPI, `UseAuthentication` / koşullu JWT + `X-Test-Username` çözümleyici (`ResolveEffectiveUsername`), API istek loglama middleware'i ve tüm `/api/v1/*` Minimal API uçları. |
| `Models/Dtos.cs` | `BootstrapResponseDto`, `TypedAppConfigDto`, `TaskTypeDto` (`IconCode`), `TaskDefinitionDto` (`TaskTypeIconCode`), `TaskFieldDto`, `UserAccessProfileDto`, `FieldRecordRequestDto` (`GeometryType`, `GeometryWkt`), `NearbyFieldRecordDto`, `TelemetryBatchRequestDto`. |
| `Repositories/OracleFieldRepository.cs` | `GetActiveDropdownItemsAsync`, `GetAppConfigEntriesAsync`, `GetTaskTypesAsync` (`ORA-00904` fallback'li), `GetTasksForUserAsync`, `GetUserAccessProfileAsync` (`CONNECT BY PRIOR ID = PARENT_ID` ile konum alt ağacı), `UpsertFieldRecordAsync` (idempotent `MERGE` + `SIZ_FIELD_PHOTO` + `SIZ_FIELD_RECORD_VALUE`), `GetNearbyRecordsAsync` (yarıçap + rol + konum kapsamı + görev yetki filtresi), `DeleteFieldRecordAsync` (sahibi veya kapsam içi `CAN_DELETE_ANY_IN_SCOPE = 1` admin soft-delete), `InsertTelemetryLogsAsync`. |
| `Repositories/InMemoryFieldRepository.cs` | `ConnectionStrings:Oracle` boş bırakıldığında veya test modunda Oracle olmadan aynı API sözleşmesini bellek içinde çalıştırır. |
| `Services/ConfigMapper.cs` | `SIZ_APP_CONFIG` satırlarını ve kullanıcıya özel `SIZ_USER_CONFIG` / `SIZ_ROLE.SHOW_DEBUG_TABS` değerlerini güçlü tipli `TypedAppConfigDto` nesnesine eşler. |
| `Services/AuthServices.cs` | `LdapAuthService` (LDAP bind), `SmsOtpService` (6 haneli SHA-256 OTP), `JwtTokenService` (16 saatlik HS256 JWT). |
| `Services/ApiLogBackgroundQueue.cs` | `BackgroundService` ile API HTTP erişim/hata loglarını isteği yavaşlatmadan `SIZ_SYSTEM_LOG` tablosuna yazar. |

---

## 3. Uygulama Mantığı ve Temel İş Akışları

1. **Çevrimdışı Öncelikli (Offline-First) Kayıt ve Seri SQLite Kuyruğu**
   - Tüm görev tanımları, açılır listeler, ayarlar, saha kayıtları, fotoğraf üstverileri, GPS izleri ve telemetri kayıtları cihazdaki yerel `expo-sqlite` veritabanında saklanır.
   - `sqliteStore.ts` içindeki `runExclusive` kilidi tüm yazma işlemlerini sıraya dizerek eşzamanlı işlemlerde transaction çakışmasını önler.
   - İnternet yokken alınan kayıtlar `PENDING` olarak saklanır; ağ kalitesi `SIZ_APP_CONFIG` eşiklerini sağladığında otomatik veya `Aktar` / `Zorla` ile Oracle'a `MERGE` edilir.

2. **Konum (GPS/GNSS), Önbellek Fallback, Kurtarma ve WKT Geometri**
   - İlk çekilen (ve silinmeyen) fotoğrafın konumu kaydın ana konumunu belirler.
   - Kapalı alan/bodrumda canlı GPS alınamazsa `GPS_CACHE_FALLBACK_ENABLED = true` ise son `15 dk` içindeki iyi doğruluklu breadcrumb (`CACHED_LAST_GOOD`) kullanılır.
   - Kullanıcı haritada **Konumu Düzelt** ile pini taşırsa orijinal sistem GPS'i `ORIG_*` kolonlarında yedeklenir, yeni konum `MANUAL_ADJUSTED` olarak kaydedilir.
   - Açık alana çıkıldığında son `10 dk` içinde alınan zayıf/önbellek kayıtlarına `RECOVERY_*` çıkış konumu eklenir.
   - Tüm konumlar hem `LATITUDE`/`LONGITUDE` hem de geleceğe dönük çizgi/poligon desteği için OGC **WKT** (`GEOMETRY_TYPE = 'POINT'`, `GEOMETRY_WKT = 'POINT (lon lat)'`) olarak saklanır.

3. **Dinamik Görev Motoru ve Koşullu Form Doğrulaması**
   - Her görevde **Saha Fotoğrafları** (minimum sayısı `MIN_PHOTO_COUNT`, varsayılan `1`, `0` ile isteğe bağlı) ve **Notlar** her zaman gösterilir.
   - Göreve tanımlı `SIZ_TASK_FIELD` satırları `SORT_ORDER` sırasıyla ekrana gelir.
   - `PARENT_FIELD_ID` + `VISIBLE_WHEN_VALUE` tanımlı alanlar yalnızca üst alan eşleştiğinde görünür; `IS_REQUIRED = 1` kontrolü yalnızca görünür alanlar için uygulanır.
   - Son seçilen görev cihazda hatırlanır; aynı görev tipinde art arda hızlı kayıt alınabilir.

4. **Konum Bazlı Rol ve Yetki Modeli (`GENEL → BOLGE → IL → MUDURLUK`)**
   - `OracleFieldRepository.GetUserAccessProfileAsync`, kullanıcının `SIZ_USER_ROLE_SCOPE` kaydından rolünü ve `SIZ_ORG_UNIT` düğümünü bulur, ardından Oracle `START WITH ID = :OrgUnitId CONNECT BY PRIOR ID = PARENT_ID` sorgusuyla alt birimlerin tamamını `AllowedOrgUnitIds` listesine ekler.
   - `GET /api/v1/records/nearby` sonucunda diğer kullanıcıların kayıtlarının görünürlüğü **3 kuralın kesişimi (VE / AND)** ile belirlenir *(kullanıcı kendi kayıtlarını her zaman görür)*:
     1. **Rol Görünürlük Bayrağı:** `SIZ_ROLE.CAN_VIEW_ALL_IN_SCOPE = 1` olmalıdır (`0` ise — ör. `saha.gizli` — yalnızca kendi kayıtlarını görür).
     2. **Görev Görme Yetkisi:** `SIZ_TASK_ROLE_ACCESS.CAN_VIEW = 1` (**Gör = true**) olmalıdır.
     3. **Aşağı Yönlü Konum Hiyerarşisi (`CONNECT BY`):** Kaydın `ORG_UNIT_ID` değeri kullanıcının kendi konum birimi veya **alt birimlerinden** biri olmalıdır (`GENEL → BOLGE → IL → MUDURLUK`).
     > **Örnek Senaryo:** `il.ankara` (`IL = 101`) veya `mud.cankaya` (`MUDURLUK = 1011`) bir **Vatandaş Saha Bildirimi** (`TASK_ID = 1006`) eklediğinde hem `bolge.icanadolu` (`BOLGE = 10`) hem de `TEST_USER` (`GENEL = 1`) bu kaydı görür. Ancak `TEST_USER` (`GENEL = 1`) bir kayıt eklediğinde kaydın `ORG_UNIT_ID` değeri `1` (`GENEL`) olduğu ve `1` birimi `bolge.icanadolu` (`10`) biriminin *üstünde* (alt ağacında değil) yer aldığı için `bolge.icanadolu` bu kaydı görmez; `Gör (CAN_VIEW = 1)` yetkisi yalnızca kullanıcının hiyerarşik kapsamı dahilindeki kayıtlar için geçerlidir.
   - `DELETE /api/v1/records/{guid}` işleminde yalnızca **kaydı oluşturan kullanıcı** veya **kapsam içi Admin (`CAN_DELETE_ANY_IN_SCOPE = 1`)** kaydı silebilir; diğer kullanıcılar için mobil arayüzde `Kaydı Sil` butonu devre dışı/gizlidir ve sunucu da `403 Forbidden` döner.

5. **Harita İkon Sistemi ve Katman Filtreleme**
   - Harita üzerindeki her kayıt pininin **ikonu** görev türünden (`SIZ_TASK_TYPE.ICON_CODE` — ör. `BILGI` → `i`, `IS_EMRI` → anahtar/arıza), **rengi** ise sahiplik/durumdan gelir (`Benim` = Turkuaz, `Diğer DB` = Mor, `Bekleyen` = Sarı, `Seçili` = Kırmızı).
   - Veritabanından yakın kayıt çekimi yalnızca kullanıcının manuel **`Bilgi Getir`** veya `Listele` içindeki yenile butonuyla tetiklenir.

---

## 4. Örnek Kullanım Senaryoları (Use Cases)

| Senaryo | Adım Adım Akış |
|---|---|
| **1. Çevrimdışı Arıza İş Emri Kaydı** | Saha personeli `+ Ekle` butonuna basar → Aktif görev `Altyapı Arıza İş Emri` seçilidir → En az 1 geo-etiketli fotoğraf çeker → Kademeli açılır listeden arızayı ve `Aciliyet = Acil` seçeneğini seçer → Koşullu `Acil Müdahale Nedeni` alanı otomatik açılır ve zorunlu olur → Notu yazıp `Kaydet` der → Kayıt `PENDING` olarak haritada sarı anahtar piniyle görünür → 4G/Wi-Fi sağlandığında `Aktar` ile Oracle'a gönderilir ve rengi turkuaza döner. |
| **2. Hızlı Bilgi Girişi (`Bilgi` Türü)** | Kullanıcı `Değiştir` ile `Hızlı Saha Bilgi Girişi` görevini seçer → Fotoğraf çeker → Başlık, bilgi türü (`Kazı Çalışması` vb.), opsiyonel ölçüm (`m`) ve takip onay kutusunu doldurur → Kaydeder → Haritada `i` (bilgi) ikonuyla görünür. |
| **3. Haritadan Çevre Kayıtlarını İnceleme ve Silme** | Kullanıcı sağ alttaki **`Bilgi Getir`** butonuna basar → Yarıçap (`MAP_NEARBY_RADIUS_METERS`) ve rol/konum kapsamındaki tüm `IS_DELETED = 0` kayıtlar haritaya yüklenir → Haritada bir pine dokunulduğunda `Listele` alttan açılır, ilgili kompakt kart satır içi detaylarıyla genişler → Kullanıcı kendi kaydını (veya Admin ise kapsamındaki kaydı) `Kaydı Sil` ile soft-delete edebilir. |
| **4. Kimlik Doğrulama Olmadan Rol & Kapsam Testi** | `Auth:Enabled = false` iken **Ayarlar → Test Kullanıcısı** alanına `il.ankara`, `saha.gizli`, `denetci.marmara` veya `TEST_USER` yazılır ve **"Kullanıcıyı Uygula ve Yetkileri Çek"** butonuna basılır → Görev listesi, harita görünürlüğü, silme yetkisi ve debug sekmeleri anında seçilen personanın yetkilerine göre güncellenir. |
| **5. Zayıf GPS / Manuel Pin Düzeltme** | Bodrum veya dar sokakta fotoğraf çekildiğinde önbellek GPS (`ÖNBELLEK XXsn`) kullanılır → Kullanıcı `Konumu Düzelt` ile haritada tam noktaya dokunup `Tamam` der → Orijinal GPS `ORIG_*` kolonlarında saklanır, düzeltilmiş konum `POINT (lon lat)` WKT olarak kaydedilir. |

---

## 5. Oracle Veritabanı Mimarisi, Tablolar ve Migration Sırası

### 5.1 Tüm Tablolar ve Görevleri
| Tablo | Amaç | Önemli Kolonlar ve Kurallar |
|---|---|---|
| **`SIZ_DROPDOWN_ITEM`** | Dinamik N-seviyeli kademeli açılır liste kataloğu | `ID` (PK), `PARENT_ID` (self-FK), `LEVEL_NO`, `CODE` (UK), `NAME`, `SORT_ORDER`, `IS_ACTIVE`, `DEFAULT_UNIT_COST`, `CURRENCY_CODE`, `SPARE_STR_1..3`, `SPARE_NUM_1..3`, `SPARE_FLAG_1..2`, `EXTRA_JSON`. |
| **`SIZ_APP_CONFIG`** | Global uygulama ve senkronizasyon politikaları | `CONFIG_KEY` (PK), `CONFIG_VALUE`, `VALUE_TYPE`, `CATEGORY`, `DESCRIPTION`. |
| **`SIZ_USER_CONFIG`** | Kullanıcı bazlı debug/test sekmesi yetkisi | `USERNAME` (PK), `SHOW_DEBUG_TABS` (`0`/`1`), `NOTES`. |
| **`SIZ_ORG_UNIT`** | Konum hiyerarşisi (`GENEL` → `BOLGE` → `IL` → `MUDURLUK`) | `ID` (PK), `PARENT_ID` (self-FK), `SCOPE_TYPE`, `CODE` (UK), `NAME`, `IS_ACTIVE`. |
| **`SIZ_ROLE`** | Rol tanımları (`ADMIN`, `GENERAL_USER`, `NORMAL_USER`, `FIELD_PRIVATE`, `AUDITOR`, ...) | `ID` (PK), `CODE` (UK), `NAME`, `CAN_VIEW_ALL_IN_SCOPE` (`0`/`1`), `CAN_DELETE_ANY_IN_SCOPE` (`0`/`1`), **`CAN_CHANGE_RECORD_STATUS`** (`0`/`1`), `SHOW_DEBUG_TABS` (`0`/`1`). |
| **`SIZ_RECORD_STATUS`** | Kayıt iş akışı durumları lookup tablosu (`ACIK`, `ISLEMDE`, `TAMAMLANDI`, `IPTAL`) | `CODE` (PK), `NAME`, `COLOR_HEX`, **`INCLUDE_IN_MOBILE_SYNC`** (`0`/`1` — mobilde indirilip indirilmeyeceği), `SORT_ORDER`, `IS_ACTIVE`. |
| **`SIZ_USER_ROLE_SCOPE`** | Kullanıcı ↔ Rol + Konum Kapsamı eşleştirmesi | `ID` (PK), `USERNAME`, `ROLE_ID` (FK), `ORG_UNIT_ID` (FK), `IS_ACTIVE`. |
| **`SIZ_TASK_TYPE`** | Görev türleri ve harita ikonları | `ID` (PK), `CODE` (UK), `NAME`, `COLOR_HEX`, **`ICON_CODE`** (`FAULT_WRENCH`, `INFO_CIRCLE`, ...), `SORT_ORDER`, `IS_ACTIVE`. |
| **`SIZ_TASK_DEFINITION`** | Görev başlıkları ve fotoğraf/maliyet politikaları | `ID` (PK), `TASK_TYPE_ID` (FK), `CODE` (UK), `NAME`, `DESCRIPTION`, `MIN_PHOTO_COUNT` (varsayılan `1`), `SHOW_AMOUNT_COST` (`0`/`1`), `SORT_ORDER`, `IS_ACTIVE`. |
| **`SIZ_TASK_FIELD`** | Göreve bağlı sıralı dinamik form alanları | `ID` (PK), `TASK_ID` (FK), `CODE`, `LABEL`, `FIELD_TYPE` (8 tür), `SORT_ORDER`, `IS_REQUIRED` (`0`/`1`), `PLACEHOLDER`, `DEFAULT_VALUE`, `UNIT_LABEL`, `DROPDOWN_ROOT_ID`, `OPTIONS_JSON`, `PARENT_FIELD_ID` (self-FK), `VISIBLE_WHEN_VALUE`, `MIN_VALUE`, `MAX_VALUE`. |
| **`SIZ_TASK_ROLE_ACCESS`** | Görev ↔ Rol (+ opsiyonel `ORG_UNIT_ID`) yetkisi | `TASK_ID` (FK), `ROLE_ID` (FK), `ORG_UNIT_ID` (opsiyonel FK), `CAN_CREATE` (`0`/`1`), `CAN_VIEW` (`0`/`1`). |
| **`SIZ_FIELD_RECORD`** | Saha kayıtları ana tablosu | `RECORD_GUID` (PK), `USERNAME`, `TASK_ID`, `TASK_TYPE_CODE`, `TASK_NAME`, `ORG_UNIT_ID`, `DYNAMIC_VALUES_JSON`, **`GEOMETRY_TYPE`**, **`GEOMETRY_WKT`** (`CLOB` — RFC 7946 **GeoJSON**, ör. `{"type":"Point","coordinates":[32.8541,39.9208]}`), **`RECORD_STATUS`** (FK → `SIZ_RECORD_STATUS.CODE`, varsayılan `'ACIK'`), `LATITUDE`, `LONGITUDE`, `LEVEL1..3_ITEM_ID` (nullable), `SELECTED_ITEM_ID` (nullable), `DROPDOWN_PATH_JSON`, `NOTES`, `AMOUNT`, `ESTIMATED_COST`, `ORIG_*`, `RECOVERY_*`, ağ telemetrisi, `IS_DELETED`, `DELETED_AT`. |
| **`SIZ_FIELD_RECORD_VALUE`** | Dinamik alan değerleri (normalize raporlama/BI tablosu) | `RECORD_GUID` (FK), `FIELD_ID`, `FIELD_CODE`, `FIELD_LABEL`, `FIELD_TYPE`, `VALUE_TEXT`, `VALUE_NUM`, `VALUE_DATE`, `SELECTED_ITEM_ID`, `VALUE_JSON`. |
| **`SIZ_FIELD_PHOTO`** | Kayda bağlı fotoğraf üstverileri | `PHOTO_GUID` (PK), `RECORD_GUID` (FK), `SEQUENCE_NO`, `FILE_NAME`, `LOCAL_DEVICE_PATH`, `FILE_SIZE_BYTES`, GPS/doğruluk, `IS_PRIMARY_LOCATION`, `UPLOAD_STATUS`, `IS_DELETED`. |
| **`SIZ_SMS_OTP`** / **`SIZ_AUTH_SESSION`** | LDAP + SMS OTP ve 16 saatlik JWT oturumları | `OTP_HASH` (SHA-256), `EXPIRES_AT`, `ATTEMPT_COUNT`, `SESSION_GUID`. |
| **`SIZ_SYSTEM_LOG`** | Birleşik mobil (`ANDROID`/`IOS`) + `.NET 10 API` log tablosu | `LOG_GUID` (PK), `SOURCE`, `LAYER` (`CRASH`/`OPERATIONAL`/`ANALYTICS`/`API`), `LOG_LEVEL`, `EVENT_NAME`, `MESSAGE`, `STACK_TRACE`, `HTTP_PATH`, `HTTP_STATUS_CODE`, `DURATION_MS`. |

### 5.2 Migration Çalıştırma Sırası
- **Sıfırdan Kurulum:**
  `01_ddl_schema.sql` → `02_dml_seed_data.sql` → `03_views.sql` → `11_migration_system_log.sql` → `12_migration_map_nearby_config.sql` → `13_migration_dynamic_tasks_and_roles.sql` → `14_migration_telemetry_ios_source.sql` → `15_migration_wkt_geometry.sql` → `16_seed_test_roles_users_tasks.sql` *(opsiyonel test verisi)* → `17_migration_task_type_icons.sql` → `18_migration_pkg_infotrack.sql` → `19_migration_geojson_status_version.sql`.
- **Mevcut Veritabanı Güncelleme:**
  `04`–`19` arası tüm scriptler **idempotent** (tekrar çalıştırılabilir) olarak yazılmıştır. `19_migration_geojson_status_version.sql` mevcut WKT geometrilerini RFC 7946 GeoJSON formatına dönüştürür, `SIZ_RECORD_STATUS` lookup tablosunu ve sürüm/zaman penceresi ayarlarını ekler ve `PKG_SIZ` paketini günceller.

---

## 6. Veritabanı Konfigürasyon Örnekleri (`SIZ_APP_CONFIG` & `SIZ_USER_CONFIG`)

### 6.1 Temel `SIZ_APP_CONFIG` Anahtarları
| Anahtar | Varsayılan | Kategori | Açıklama |
|---|---|---|---|
| `AUTH_ENABLED` | `false` | AUTH | `true` = LDAP + SMS OTP + JWT zorunlu; `false` = `X-Test-Username` test modu açık. |
| `AUTH_SESSION_VALIDITY_HOURS` | `16` | AUTH | JWT oturum geçerlilik süresi (saat). |
| `AUTH_SMS_OTP_EXPIRY_MINUTES` | `5` | AUTH | SMS doğrulama kodu geçerlilik süresi. |
| `AUTH_MAX_OTP_ATTEMPTS` | `5` | AUTH | Maksimum hatalı OTP denemesi. |
| `MAP_TILE_URL_TEMPLATE` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | MAP | Altlık harita karo URL şablonu. |
| `MAP_DEFAULT_CENTER_LAT` / `LON` | `39.9208` / `32.8541` | MAP | GPS yokken açılış harita merkezi (Ankara). |
| `MAP_NEARBY_RADIUS_METERS` | `5000` | MAP | `Bilgi Getir` sorgusunun yarıçapı (metre). |
| `MAP_NEARBY_MAX_RECORDS` | `200` | MAP | Tek sorguda haritaya yüklenecek maksimum DB kaydı. |
| `MAP_NEARBY_DAYS_WINDOW` | `30` | MAP | Haritada listelenecek son kaç günlük kayıtlar (`0` = sınırsız, varsayılan `30` gün). |
| `APP_MIN_REQUIRED_VERSION` | `1.0.0` | VERSION | Uygulama için gereken minimum sürüm (SemVer). Yüklü sürüm bundan küçükse giriş/bootstrap sonrası uyarı gösterilir. |
| `APP_FORCE_UPDATE` | `false` | VERSION | `false` = uyarı penceresi + kalıcı üst şerit; `true` = uygulamayı engelleyen zorunlu güncelleme ekranı. |
| `APP_UPDATE_MESSAGE` | *(Türkçe)* | VERSION | Eski sürüm tespit edildiğinde kullanıcıya gösterilen mesaj. |
| `APP_UPDATE_URL` | `NONE` | VERSION | `http://` veya `https://` APK/mağaza linki girilirse `Güncelle` butonu açılır (`NONE` = gizli). |
| `PHOTO_QUALITY_LEVEL` | `BALANCED` | PHOTO | `MAXIMUM` (%100), `HIGH` (%90, 2560px), `BALANCED` (%82, 1920px), `COMPACT` (%72, 1280px). |
| `PHOTO_RETENTION_DAYS` | `30` | PHOTO | Yerel fotoğraf saklama süresi (gün). |
| `GPS_REQUIRED_ACCURACY_METERS` | `15.0` | GPS | Hedef yatay GPS doğruluğu (metre). |
| `GPS_BLOCK_ON_POOR_ACCURACY` | `false` | GPS | `true` ise düşük doğrulukta fotoğraf çekimini engeller. |
| `GPS_CACHE_FALLBACK_ENABLED` / `MAX_AGE_MINUTES` | `true` / `15` | GPS | Kapalı alanda son 15 dk içindeki iyi GPS önbelleği. |
| `GPS_RECOVERY_ENABLED` / `WINDOW_MINUTES` | `true` / `10` | GPS | Açık alana çıkıldığında son 10 dk'lık kayıtlara `RECOVERY_*` ekler. |
| `SYNC_MIN_NETWORK_TYPE` | `CELLULAR_4G` | SYNC | Otomatik aktarım eşiği (`ANY`, `CELLULAR_3G`, `CELLULAR_4G`, `WIFI_ONLY`). |
| `SYNC_MIN_SIGNAL_LEVEL` / `DOWNSTREAM_KBPS` / `UPSTREAM_KBPS` | `2` / `500` / `250` | SYNC | Otomatik aktarım sinyal ve bant genişliği alt sınırları. |
| `TELEMETRY_ENABLED` / `MIN_LOG_LEVEL` | `true` / `INFO` | TELEMETRY | Mobil 3 katmanlı telemetri açık/kapalı ve minimum seviye (`DEBUG`..`FATAL`). |
| `SERVER_VALIDATION_MODE` | `WARN` | VALIDATION | `PKG_SIZ.VALIDATE_FIELD_RECORD` modu: `WARN` (kabul edip `SIZ_SYSTEM_LOG`'a uyarı yazar) veya `STRICT` (`400 Bad Request` ile reddeder). |
| `SHOW_DEBUG_TABS` | `false` | DEBUG | `GNSS` ve `Ağ` test sekmeleri (`SIZ_USER_CONFIG` / `SIZ_ROLE` ile ezilebilir). |

### 6.2 Hızlı SQL Konfigürasyon Güncelleme Örnekleri
```sql
-- 1. Harita yakın kayıt yarıçapını 10 km, maksimum kayıt sayısını 500 yap
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '10000' WHERE CONFIG_KEY = 'MAP_NEARBY_RADIUS_METERS';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '500'   WHERE CONFIG_KEY = 'MAP_NEARBY_MAX_RECORDS';

-- 2. Fotoğraf kalitesini HIGH (%90, 2560px) yap
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'HIGH'  WHERE CONFIG_KEY = 'PHOTO_QUALITY_LEVEL';

-- 3. Belirli bir kullanıcı için GNSS & Ağ debug sekmelerini aç
MERGE INTO SIZ_USER_CONFIG t USING (
    SELECT 'il.ankara' AS USERNAME, 1 AS SHOW_DEBUG_TABS, 'Saha GPS testi' AS NOTES FROM DUAL
) s ON (UPPER(t.USERNAME) = UPPER(s.USERNAME))
WHEN MATCHED THEN UPDATE SET t.SHOW_DEBUG_TABS = s.SHOW_DEBUG_TABS, t.NOTES = s.NOTES
WHEN NOT MATCHED THEN INSERT (USERNAME, SHOW_DEBUG_TABS, NOTES) VALUES (s.USERNAME, s.SHOW_DEBUG_TABS, s.NOTES);

COMMIT;
```

### 6.3 Sürüm Güncelleme Test Örnekleri (`APP_MIN_REQUIRED_VERSION` & `APP_FORCE_UPDATE`)
```sql
-- Örnek A: Uyarı Modu (Uygulama kullanılabilir; giriş/Ayarları Çek sonrası uyarı penceresi + kalıcı sarı üst şerit açılır)
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '9.9.0' WHERE CONFIG_KEY = 'APP_MIN_REQUIRED_VERSION';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'false' WHERE CONFIG_KEY = 'APP_FORCE_UPDATE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'SİZ v9.9.0 yayınlandı. Yeni özellikler için lütfen güncelleyin.' WHERE CONFIG_KEY = 'APP_UPDATE_MESSAGE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'https://example.com/siz-latest.apk' WHERE CONFIG_KEY = 'APP_UPDATE_URL';
COMMIT;

-- Örnek B: Zorunlu Güncelleme Modu (Eski sürümde ekranı kilitleyen zorunlu güncelleme penceresi açılır)
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '9.9.0' WHERE CONFIG_KEY = 'APP_MIN_REQUIRED_VERSION';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'true'  WHERE CONFIG_KEY = 'APP_FORCE_UPDATE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'Kritik güncelleme gerekli. Devam etmek için lütfen SİZ uygulamasını güncelleyin.' WHERE CONFIG_KEY = 'APP_UPDATE_MESSAGE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'https://example.com/siz-latest.apk' WHERE CONFIG_KEY = 'APP_UPDATE_URL';
COMMIT;

-- Test Sonrası Normale Döndürme
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '1.0.0' WHERE CONFIG_KEY = 'APP_MIN_REQUIRED_VERSION';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'false' WHERE CONFIG_KEY = 'APP_FORCE_UPDATE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'NONE'  WHERE CONFIG_KEY = 'APP_UPDATE_URL';
COMMIT;
```
> Değişiklikler mobil uygulamada giriş yapıldığında veya **Ayarlar → Ayarları Çek** butonuna basıldığında anında tetiklenir.

---

## 7. Dinamik Görev, Form Alanı, İkon ve Rol/Kapsam SQL Örnekleri

### 7.1 Harita İkon Kataloğu (`SIZ_TASK_TYPE.ICON_CODE` — 16 Çevrimdışı Vektör İkon)
| `ICON_CODE` | Kullanım / Anlam | Varsayılan / Örnek Görev Türü |
|---|---|---|
| **`INFO_CIRCLE`** | Bilgi (`i` ikonu) | `BILGI` (varsayılan) |
| **`FAULT_WRENCH`** | Arıza / İş Emri (anahtar ikonu) | `IS_EMRI` (varsayılan) |
| **`WARNING_TRIANGLE`** | Uyarı / Risk / Tehlike | Risk Bildirimi |
| **`BROKEN_BOLT`** | Enerji / Elektrik Arızası | `ACIL_ARIZA` |
| **`CONSTRUCTION_CONE`** | Kazı / Yol / Saha Çalışması | `KAZI_SAHA` |
| **`AUDIT_CHECK`** | Denetim / Kontrol / Onay | `DENETIM` |
| **`CABINET_BOX`** | Saha Dolabı / Pano / Ekipman | Dolap Envanteri |
| **`POLE_TOWER`** | Direk / Anten / Baz İstasyonu | Direk Bakımı |
| **`FIBER_CABLE`** | Kablo / Fiber Hat Güzergahı | Fiber Arıza |
| **`WATER_DROP`** | Su / Boru Hattı | Altyapı Su |
| **`FIRE_ALERT`** | Acil Durum / Yangın | Acil Müdahale |
| **`CAMERA_SURVEY`** | Keşif / Saha Ölçüm | Saha Keşfi |
| **`PIN_STAR`** | Önemli Nokta / Öncelikli Lokasyon | VIP / Öncelik |
| **`SHIELD_SAFE`** | Güvenlik / İSG Kontrolü | İSG Denetimi |
| **`TRUCK_CREW`** | Saha Ekibi / Lojistik | Ekip Sevkiyat |
| **`COMMENT_NOTE`** | Saha Notu / Gözlem | Genel Gözlem |

### 7.2 Yeni Görev Türü, Görev ve Dinamik Alanlar Ekleme
```sql
-- 1. Yeni Görev Türü (ikon seçimi dahil)
INSERT INTO SIZ_TASK_TYPE (ID, CODE, NAME, COLOR_HEX, ICON_CODE, SORT_ORDER, IS_ACTIVE)
VALUES (6, 'FIBER_ARIZA', 'Fiber Hat Arızası', '#EA580C', 'FIBER_CABLE', 60, 1);

-- 2. Yeni Görev Tanımı (Fotoğraf & Notlar her zaman açıktır; MIN_PHOTO_COUNT zorunlu fotoğraf sayısını belirler)
INSERT INTO SIZ_TASK_DEFINITION (
    ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION,
    MIN_PHOTO_COUNT, SHOW_AMOUNT_COST, SORT_ORDER, IS_ACTIVE
) VALUES (
    2001, 6, 'TASK_CABLE_INSPECTION', 'Kablo Hattı Kontrolü',
    'Kademeli kategori sonrası koşullu metin kutusu, radyo ve sayısal ölçüm.',
    2,   -- En az 2 fotoğraf zorunlu (0 ile isteğe bağlı yapılabilir)
    0,   -- Miktar/Maliyet kutularını gizle (Notlar her zaman görünür)
    40, 1
);

-- 3. Üst Alanlar (PARENT_FIELD_ID IS NULL)
-- Desteklenen FIELD_TYPE: CASCADING_DROPDOWN | DROPDOWN | RADIO | TEXT | TEXTAREA | NUMBER | DATE | CHECKBOX
INSERT INTO SIZ_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, DROPDOWN_ROOT_ID
) VALUES (
    20011, 2001, 'CABLE_TREE', 'Kablo Arıza Katmanı', 'CASCADING_DROPDOWN', 10, 1, 400
);

INSERT INTO SIZ_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, PLACEHOLDER, UNIT_LABEL
) VALUES (
    20012, 2001, 'SPAN_LENGTH', 'Hasarlı Hat Uzunluğu', 'NUMBER', 20, 1, 'Örn: 25', 'm'
);

INSERT INTO SIZ_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, DEFAULT_VALUE, OPTIONS_JSON
) VALUES (
    20013, 2001, 'SAFETY_RISK', 'Güvenlik Riski Var mı?', 'RADIO', 30, 1, 'Hayır', '["Hayır","Orta Risk","Yüksek Risk"]'
);

INSERT INTO SIZ_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, PLACEHOLDER
) VALUES (
    20014, 2001, 'TARGET_DATE', 'Planlanan Müdahale Tarihi', 'DATE', 40, 0, 'YYYY-AA-GG'
);

-- 4. Koşullu Alanlar (PARENT_FIELD_ID + VISIBLE_WHEN_VALUE; yalnızca görünürken IS_REQUIRED uygulanır)
INSERT INTO SIZ_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED,
    PLACEHOLDER, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE
) VALUES (
    20015, 2001, 'RISK_ACTION', 'Alınan Acil Önlem', 'TEXTAREA',
    35, 1, 'Şerit çekildi, ekip bilgilendirildi...', 20013, 'Yüksek Risk'
);

-- 5. Görevi Rollere Ata (ORG_UNIT_ID = NULL -> tüm lokasyonlar)
INSERT INTO SIZ_TASK_ROLE_ACCESS (TASK_ID, ROLE_ID, ORG_UNIT_ID, CAN_CREATE, CAN_VIEW)
VALUES (2001, 1, NULL, 1, 1); -- ADMIN
INSERT INTO SIZ_TASK_ROLE_ACCESS (TASK_ID, ROLE_ID, ORG_UNIT_ID, CAN_CREATE, CAN_VIEW)
VALUES (2001, 3, NULL, 1, 1); -- NORMAL_USER
COMMIT;
```

### 7.3 Hazır Test Kullanıcıları ve Yetki Matrisi (`16_seed_test_roles_users_tasks.sql`)
`Auth:Enabled = false` modunda **Ayarlar → Test Kullanıcısı** üzerinden aşağıdaki kullanıcılarla tüm yetki kombinasyonlarını test edebilirsiniz:

| Test Kullanıcısı | Rol (`SIZ_ROLE`) | Konum Kapsamı (`SIZ_ORG_UNIT`) | Haritada Görebildiği Kayıtlar | Silme Yetkisi | Atanan Görevler | Debug Sekmeleri |
|---|---|---|---|---|---|---|
| **`TEST_USER`** | `ADMIN` | `Genel Merkez` (`GENEL`) | Tüm Türkiye | Kendi + Kapsam içi tüm kayıtlar | Tümü (`1001`–`1006`) | Açık |
| **`bolge.icanadolu`** | `GENERAL_USER` | `İç Anadolu Bölgesi` (`BOLGE`) | Ankara + Konya + alt Müdürlükler | Yalnızca kendi kayıtları | Tümü (`1001`–`1006`) | Kapalı |
| **`il.ankara`** | `NORMAL_USER` | `Ankara İli` (`IL`) | Ankara + Çankaya + Keçiören | Yalnızca kendi kayıtları | `1001, 1003, 1005, 1006` | Kapalı |
| **`mud.cankaya`** | `NORMAL_USER` | `Çankaya İşletme Müd.` (`MUDURLUK`) | Yalnızca Çankaya | Yalnızca kendi kayıtları | `1001, 1003, 1005, 1006` | Kapalı |
| **`saha.gizli`** | `FIELD_PRIVATE` | `Ankara İli` (`IL`, `CAN_VIEW_ALL=0`) | **Yalnızca kendi kayıtları** | Yalnızca kendi kayıtları | `1001, 1003, 1005, 1006` | Kapalı |
| **`denetci.marmara`** | `AUDITOR` | `Marmara Bölgesi` (`BOLGE`) | İstanbul + Bursa + alt Müdürlükler | Yalnızca kendi kayıtları | Denetim & Bilgi (`1002, 1003, 1004, 1006`) | Açık |
| **`mud.kadikoy`** | `NORMAL_USER` | `Kadıköy İşletme Müd.` (`MUDURLUK`) | Yalnızca Kadıköy | Yalnızca kendi kayıtları | `1001, 1003, 1005, 1006` | Kapalı |

---

## 8. .NET 10 Oracle REST API Referansı ve `curl` Test Örnekleri

### 8.1 Tüm Uç Noktalar
| Metot & Yol | İşlev ve Yetki Kuralı |
|---|---|
| `GET /health` | Servis sağlığı, aktif depo modu (`oracle` / `in-memory-test`) ve `authEnabled` durumu. |
| `GET /api/v1/auth/status` | Kimlik doğrulama durumu ve oturum geçerlilik süresi (saat). |
| `POST /api/v1/auth/login` | **1. Adım**: LDAP bind doğrular, 6 haneli SMS OTP üretip `SIZ_SMS_OTP` tablosuna yazar. |
| `POST /api/v1/auth/verify-sms` | **2. Adım**: OTP doğrular, `SIZ_AUTH_SESSION` açar ve 16 saatlik HS256 JWT döner. |
| `GET /api/v1/bootstrap?username=` | `dropdownItems`, `config` (`TypedAppConfigDto`), `taskTypes` (`iconCode` dahil), kullanıcı rolüne göre filtrelenmiş `tasks` (`fields` ile) ve `userAccess` (`CONNECT BY` kapsamı) döner. |
| `POST /api/v1/records` & `/records/batch` | Tekil/toplu kayıt + fotoğraf üstverileri + WKT geometri + normalize `SIZ_FIELD_RECORD_VALUE` satırlarını `RECORD_GUID` üzerinden idempotent `MERGE` ile kaydeder. |
| `GET /api/v1/records/nearby?lat=&lon=&radiusMeters=&limit=` | `IS_DELETED = 0` kayıtlarını yarıçap, `CAN_VIEW_ALL_IN_SCOPE`, konum alt ağacı ve görev `CAN_VIEW` yetkisine göre filtreleyerek döner. |
| `DELETE /api/v1/records/{recordGuid}` | **Sahiplik / Admin Kontrollü Soft-Delete**: Kaydı oluşturan kullanıcı veya kapsam içi `CAN_DELETE_ANY_IN_SCOPE = 1` Admin (aksi halde `403 Forbidden`) kaydı ve bağlı fotoğrafları `IS_DELETED = 1` yapar. |
| `PATCH /api/v1/records/{recordGuid}/status` | **Kayıt Durumu Güncelleme (`PKG_SIZ.UPDATE_RECORD_STATUS`)**: Yalnızca `SIZ_ROLE.CAN_CHANGE_RECORD_STATUS = 1` yetkisine sahip (varsayılan `ADMIN`) ve kapsam içi kullanıcılar kaydın `RECORD_STATUS` (`ACIK` / `ISLEMDE` / `TAMAMLANDI` / `IPTAL`) değerini değiştirebilir. |
| `POST /api/v1/telemetry/batch` | Düz JSON (`application/json`) veya GZIP (`Content-Encoding: gzip`) 3 katmanlı mobil telemetri (`ANDROID` / `IOS`) kayıtlarını `SIZ_SYSTEM_LOG` tablosuna yazar. |
| `GET /admin` & `/api/v1/admin/*` | **SİZ Yönetim & Konfigürasyon Stüdyosu**: `wwwroot/admin/index.html` web arayüzü ve canlı CRUD uçları (`snapshot`, `configs`, `org-units`, `roles`, `user-scopes`, `user-configs`, `task-types`, `tasks`, `roles/{id}/task-access`, `dropdowns`). |

### 8.2 Hızlı `curl` Smoke Testleri
```bash
# 1. Sağlık kontrolü
curl -s http://localhost:5000/health | jq

# 2. Belirli bir test kullanıcısı için Bootstrap (görevler, ikonlar, rol kapsamı)
curl -s -H "X-Test-Username: il.ankara" "http://localhost:5000/api/v1/bootstrap?username=il.ankara" | jq '{userAccess, taskTypes, taskCount: (.tasks | length)}'

# 3. Yakındaki DB kayıtlarını sorgula (Ankara merkez, 5 km)
curl -s -H "X-Test-Username: TEST_USER" "http://localhost:5000/api/v1/records/nearby?lat=39.9208&lon=32.8541&radiusMeters=5000&limit=50" | jq

# 4. Sahiplik kontrollü silme testi (yetkisiz kullanıcı -> 403 Forbidden)
curl -i -X DELETE -H "X-Test-Username: il.ankara" "http://localhost:5000/api/v1/records/<RECORD_GUID>"
```

---

## 9. Mobil Arayüz (UI/UX) Detayları — Telefon ve Tablet

### Uyarlanabilir ve Birleşik Deneyim
- **Telefonlar (`shortestSide < 600dp`)**: Alt gezinme çubuğu (`Harita` | `Ayarlar`, debug yetkisi varsa `Harita` | `GNSS` | `Ağ` | `Ayarlar`) ve alttan açılan yarı saydam paneller.
- **Tabletler (`shortestSide >= 600dp`, iPad / Android Tablet — Dikey & Yatay)**: Sol gezinme rayı + **telefonlarla aynı deneyimde alttan açılan** (yatayda hafif yan boşluklu, dışarı dokunarak önce klavyeyi sonra paneli kapatabilen) yüzen paneller.
- **Klavye Odaklama & Dışarı Dokunma**: Metin kutusuna dokunulduğunda panel otomatik genişler ve aktif alan klavyenin hemen üstüne kaydırılır; panel dışına veya başlığa dokunulduğunda ya da liste kaydırıldığında (`on-drag`) klavye kapanır.
- **İlk Açılış İzinleri**: Eksik olan **Konum**, **Kamera** ve **Galeri (`SIZ` albümü)** izinleri sırayla istenir; konum izni verilir verilmez takip başlar.

### Birleşik `Harita` Sekmesi Bileşenleri
| UI Bileşeni | Davranış |
|---|---|
| **Üst Bildirim ve İlerleme Çubuğu** | Üst başlığın hemen altında sabit konumlanır (alt butonları kapatmaz). Canlı işlem spinner'ı gösterir; dokunulduğunda **son 10 dakikalık bildirim geçmişini** açar. |
| **Tam Ekran Altlık Harita & Vektör Görev Pinleri** | OpenStreetMap (çevrimdışı ızgara yedekli). Canlı mavi GPS imleci `liveGpsTopPane` (`zIndex: 750`) üzerinde daima en üsttedir. Her kayıt pininin içinde görev türüne ait vektör SVG ikon (`i`, anahtar, şimşek, kontrol vb.) yer alır. `+`/`−`/`⌖` kontrolleri yalnızca **sağ üst** köşededir. |
| **Sol Üst Koordinat & Katman Anahtarları** | Canlı koordinat rozeti + tek dokunuşla aç/kapa katmanları: **`Konumum`** (Mavi), **`Benim`** (Turkuaz), **`Diğer DB`** (Mor), **`Bekleyen`** (Sarı). |
| **Sağ Alt `+ Ekle` ve `Bilgi Getir` / `Listele`** | **`+ Ekle`** kayıt panelini açar (üstte hatırlamalı Görev Seçici, 1. Fotoğraflar, 2. Dinamik Alanlar, 3. Notlar). Başlangıçta **`Bilgi Getir`** (manuel DB çekimi), kayıt varken **`Listele (N)`** görünür. |
| **Kompakt `Listele` & Satır İçi Detay** | Üst başlıkta `[↑ Aktar(N)]`, açılır-kapanır arama (`🔍`), yenile (`↻`) ve kapat (`⌄`) yer alır; altında tek satır filtre şeridi bulunur (kartlara maksimum alan açılır). Kartta durum rozeti (`Açık`/`İşlemde`/`Tamamlandı`) görünür; karta dokunulduğunda yerinde genişleyerek tüm dinamik değerleri, **GeoJSON** konumu, kopyalanabilir **Kayıt GUID**, **Kayıt Durumu** açılır listesini (Admin için düzenlenebilir, diğer roller için salt okunur) ve yetkili kullanıcılar için `Kaydı Sil` butonunu gösterir. |

---

## 10. Derleme, Çalıştırma ve Test Komutları (Backend, Android APK, iOS / iPhone)

### Ön Gereksinimler
- **Node.js 22+** (`nvm install 22 && nvm use 22` önerilir; `build_rn_android.sh` Node 20'de de `Promise.withResolvers` uyumluluk katmanıyla çalışır).
- **.NET 10 SDK** (Backend API için).
- **Android SDK** (`mobile/android/local.properties` içinde `sdk.dir` tanımlı).

### 10.1 .NET 10 Backend API Derleme ve Çalıştırma
```bash
cd backend/InfoTrack.Api
dotnet build -c Release
dotnet run
```
> Aynı Wi-Fi'deki telefon/tabletten erişmek için güvenlik duvarında `5000/tcp` portunu açın ve uygulamada **Ayarlar → Oracle REST API** alanına `http://<PC-WIFI-IP>:5000` yazıp **Ayarları Çek**'e dokunun.

### 10.2 React Native TypeScript Kontrolü ve Geliştirme Sunucusu
```bash
cd mobile
npx tsc --noEmit   # Sıfır hata doğrulaması
npm start          # Metro / Expo geliştirme sunucusu
npm run android    # Bağlı Android cihaz veya emülatör
npm run ios        # macOS üzerinde iOS Simulator
```

### 10.3 Android APK Derleme (Otomatik Sürüm Artırmalı — `mobile/android/version.properties`)
Her APK derlemesinde `VERSION_PATCH` ve `VERSION_CODE` otomatik **+1** artar ve dosya `SIZ-v<MAJOR>.<MINOR>.<PATCH>-<debug|release>.apk` adıyla üretilir.

```bash
# Kök dizinden:
./scripts/build_rn_android.sh release   # Bağımsız (Metro gerektirmez) Release APK
./scripts/build_rn_android.sh debug     # Metro bağlantılı Debug APK
./scripts/build_rn_android.sh both      # Her ikisi aynı sürüm numarasıyla

# Veya mobile/ dizininden:
cd mobile
npm run apk:release
npm run apk:debug
npm run apk:both
```

**Çıktı APK Yolları:**
- Release (önerilen): `mobile/android/app/build/outputs/apk/release/SIZ-v<MAJOR>.<MINOR>.<PATCH>-release.apk`
- Debug: `mobile/android/app/build/outputs/apk/debug/SIZ-v<MAJOR>.<MINOR>.<PATCH>-debug.apk`

#### Üretim Release APK İmzalama ve HTTPS
1. `mobile/android/siz-release.jks` dosyasını ekleyip `mobile/android/keystore.properties` oluşturun *(Git'e eklemeyin)*:
   ```properties
   storeFile=siz-release.jks
   storePassword=SIFRENIZ
   keyAlias=siz
   keyPassword=SIFRENIZ
   ```
2. Yerel Wi-Fi HTTP testleri için `mobile/android/app/src/main/AndroidManifest.xml` içinde `android:usesCleartextTraffic="true"` açıktır; üretim yayınından önce HTTPS'e geçip `false` yapın.

#### Sorun Giderme: Gradle Daemon Çökmesi veya `0% INITIALIZING` Takılması
Gradle 9.4.1 daemon'ı JVM çökmesi (`Gradle build daemon disappeared unexpectedly`) yaşadığında takılı kalan daemon `~/.gradle/caches` kilidini tutabilir. `mobile/android/gradle.properties` içinde bellek `-Xmx4096m -XX:MaxMetaspaceSize=1024m` olarak ayarlanmıştır; takılma olursa:
```bash
cd mobile
./android/gradlew -p ./android --stop
pkill -f GradleDaemon   # --stop yanıt vermezse
npm run apk:release
```

### 10.4 iOS Derleme ve Gerçek iPhone'da Test Etme
iOS `.ipa` derlemesi Apple tarafından yalnızca **macOS + Xcode** üzerinde desteklenir.

- **Yöntem A — En Hızlı Test (Mac/Apple Developer Hesabı Gerekmez): Expo Go**
  1. iPhone'a App Store'dan **Expo Go** kurun (aynı Wi-Fi).
  2. Bilgisayarda `nvm use 22 && cd mobile && npm start` çalıştırın.
  3. iPhone kamerasıyla QR kodu okutup açın; **Ayarlar**'dan `http://<PC-WIFI-IP>:5000` girip **Ayarları Çek**'e dokunun.
- **Yöntem B — Linux/Windows'tan Bağımsız `.ipa` (EAS Build)**
  *(Ücretsiz Expo hesabı + ücretli Apple Developer Program $99/yıl gerekir)*
  ```bash
  npm install -g eas-cli
  eas login
  cd mobile
  eas build:configure
  eas device:create                   # iPhone UDID kaydı (Ad-Hoc için)
  eas build -p ios --profile preview  # Bulutta imzalı .ipa -> QR ile iPhone'a kurulum
  # TestFlight için:
  eas build -p ios --profile production && eas submit -p ios
  ```
- **Yöntem C — macOS + Xcode ile USB Üzerinden Doğrudan iPhone'a**
  ```bash
  cd mobile
  npx expo prebuild --platform ios
  cd ios && pod install && cd ..
  npx expo run:ios --device --configuration Release
  ```
  *(iPhone'da **Ayarlar → Gizlilik ve Güvenlik → Geliştirici Modu** açık olmalı, Xcode'da **Signing & Capabilities → Team** seçilmeli ve App Store öncesi `mobile/app.json` içindeki `NSAllowsArbitraryLoads` kaldırılıp HTTPS'e geçilmelidir.)*

---

## 11. Active Directory (LDAPS) + OAuth 2.0 + PKCE (OpenIddict) ve Güvenlik Sertleştirme (`feature/ldap-auth`)

Bu branch, kurumsal **Active Directory** kimlik doğrulamasını modern **OAuth 2.0 Authorization Code + PKCE + Rotating Refresh Token** standardı ile ekler ve hem API hem mobil uygulama tarafını sertleştirir.

### 11.1 Veritabanı Şema Parametresi, `SIZ_*` Tablo Adları ve Kurumsal Kullanıcılar
- **Tüm Oracle tabloları `SIZ_` önekiyle adlandırılmıştır** (`SIZ_FIELD_RECORD`, `SIZ_FIELD_PHOTO`, `SIZ_APP_CONFIG`, `SIZ_ROLE`, `SIZ_USER_ROLE_SCOPE`, `SIZ_OPENIDDICT_*` vb.) ve PL/SQL paketi **`PKG_SIZ`** adını taşır.
- **Kurulum Anında Şema Seçimi (`&&SIZ_SCHEMA`)**: Tüm `database/01..21*.sql` dosyaları başında `ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;` çalıştırır.
  - **Sıfırdan tek seferde final kurulum (Önerilen — geçişleri tek tek çalıştırmaz):**
    ```sql
    DEFINE SIZ_SCHEMA = SIZ_PROD
    @database/00_deploy_final_schema.sql
    ```
    *(21 tablonun tamamını, `VW_SIZ_FIELD_RECORDS_DETAIL`, `PKG_SIZ` paketini ve tüm başlangıç verilerini tek dosyada idempotent olarak kurar; `DEFINE` yazmadan çalıştırıldığında şema adını interaktif sorar. Bireysel geçişler `04..21` ve `00_deploy_all.sql` mevcut ortamları artımlı yükseltmek için korunur.)*
  - **Mevcut eski `IT_*` veritabanını yükseltme:**
    ```sql
    DEFINE SIZ_SCHEMA = APP_USER
    @database/21_migration_rename_it_to_siz_and_users.sql
    @database/03_views.sql
    @database/19_migration_geojson_status_version.sql
    @database/20_migration_openiddict_and_security.sql
    ```
  - **API tarafında farklı şema hedefleme:** `appsettings.json` içindeki `Database:SchemaName` (veya `Database__SchemaName` ortam değişkeni) dolu ise hem Dapper bağlantıları (`ALTER SESSION SET CURRENT_SCHEMA`) hem `OpenIddictDbContext` (`HasDefaultSchema`) o şemayı kullanır; boş bırakılırsa bağlantı dizesindeki `User Id` şeması kullanılır.
- **Öntanımlı Kurumsal Sicil Kullanıcıları** (`16_seed_test_roles_users_tasks.sql`, `21_migration_rename_it_to_siz_and_users.sql`, `22_migration_user_active_status.sql` & `00_deploy_final_schema.sql`):
  - **`184575`**: `ADMIN` — Genel Merkez (tüm yetkiler, kayıt durumu değiştirme, Admin Studio ve debug açık)
  - **`184844`**: `GENERAL_USER` — Genel Merkez
  - **`062850`**: `NORMAL_USER` — Ankara İli
- **Kullanıcı Aktif / Pasif & Allowlist Politikası (`SIZ_USER_CONFIG.IS_ACTIVE` & `AUTH_REQUIRE_REGISTERED_USER`)**:
  - `AUTH_REQUIRE_REGISTERED_USER = 'true'` (varsayılan, Allowlist): Kullanıcı Active Directory (`ldapcheckservice`) doğrulamasını geçse bile SİZ'de aktif bir `SIZ_USER_ROLE_SCOPE` (`IS_ACTIVE = 1`) kaydına sahip olmalı ve `SIZ_USER_CONFIG.IS_ACTIVE = 0` (Pasif) olmamalıdır.
  - Admin Studio (`/admin/` → Birimler & Kullanıcılar) üzerinden bir kullanıcı **Pasif** yapıldığında mevcut tüm OpenIddict token'ları ve `SIZ_AUTH_SESSION` satırları anında iptal edilir.

### 11.2 Backend Yapılandırması — Option B (`ldapcheckservice`) + `cbsUploadAPI`
- **Test modu (`"Auth": { "Enabled": false }`)**: Şifresiz test kullanıcıları (`TEST_USER`, `184575`, `il.ankara` vb.) mevcut haliyle çalışmaya devam eder.
- **Üretim / Kurumsal Giriş (`"Auth": { "Enabled": true }`)**:
  - **Option B (`Auth:Ldap:Provider = "HttpCheckService"`, varsayılan)**: SİZ API, dahili Windows `ldapcheckservice` servisine (`POST /api/CheckUser`, Basic Auth, Base64 şifre, 10 sn timeout) bağlanır; `ldapcheckservice` hiçbir zaman internete veya mobil cihaza açılmaz. Sağlık kontrolü: `GET /api/v1/auth/ldap-status`.
  - **Direct LDAPS (`Auth:Ldap:Provider = "DirectLdap"`)**: Alternatif olarak doğrudan Active Directory LDAPS (port 636) bağlantısı da desteklenir.
  - `Auth:SingleActiveDevice: true`: Kullanıcı yeni bir cihazdan giriş yaptığında önceki cihazın tüm OpenIddict token'ları ve `SIZ_AUTH_SESSION` satırları otomatik iptal edilir.
  - **Uç Noktalar**: `GET/POST /connect/authorize`, `POST /connect/token`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/ldap-status`.
  - **API Güvenlik Sertleştirmeleri**: `/api/v1/admin/*` yalnızca `ADMIN` rolüne açık (`403 Forbidden`), Rate Limiting (`auth`: 10/dk, `sync`: 60/dk → `429`), koordinat & batch boyut limitleri.

### 11.3 Fotoğraf Yükleme & Talep Bazlı İndirme Proxy'si (`cbsUploadAPI`)
- **Yükleme (`POST /api/v1/photos/upload`)**: Boyut (≤ 25 MB / `MaxUploadMb`), gerçek JPEG/PNG **magic bytes** ve **SHA-256** doğrulaması sonrası `FileUpload:Enabled = true` ise `cbsUploadAPI/UploadFile` (`appName: "siz"`, Basic Auth, tek satır Base64 JSON) servisine iletilir ve dönen göreli yol (`siz/{photoGuid}.jpg`) `SIZ_FIELD_PHOTO.REMOTE_FILE_URL` alanına kaydedilir (`FileUpload:Enabled = false` iken `App_Data/verified_photos/` dizinine kaydedilir). Sağlık kontrolü: `GET /api/v1/photos/service-status`.
- **Talep Bazlı İndirme (5000m yarıçapta toplu indirme YOK)**:
  - `GET /api/v1/records/{recordGuid}/photos`: Yalnızca tek bir kaydın fotoğraf üst verisini döner.
  - `GET /api/v1/photos/{photoGuid}/content`: `cbsUploadAPI/DownloadFileWithUrl` (Path A) üzerinden Base64'ü **sunucu tarafında** çözüp ham görüntü akışı (`image/jpeg` / `image/png`) döner. Mobil uygulama bunu yalnızca kullanıcı ilgili kayıtta **Fotoğrafları İndir** butonuna bastığında indirir ve cihaz disk önbelleğinde (`siz_remote_photos/`) saklar.

### 11.4 Mobil Güvenlik Sertleştirmeleri (`mobile/`)
- **OAuth 2.0 + PKCE (`oauthPkceService.ts`)**: `Auth:Enabled = true` olduğunda `LoginScreen` işletim sistemi güvenli tarayıcısını (Android Chrome Custom Tabs / iOS `ASWebAuthenticationSession`) açar; `siz://callback` deep-link ile döner ve şifre hiçbir zaman uygulama belleğinde tutulmaz.
- **Donanım Destekli Token Saklama (`secureAuthStorage.ts`)**: Access + Refresh token'lar `expo-secure-store` (Android Keystore / iOS Keychain) içinde saklanır; eski `AsyncStorage` oturumları otomatik temizlenir.
- **Şifreli Yerel SQLite (`SQLCipher`)**:
  - `mobile/app.json` içinde `["expo-sqlite", { "useSQLCipher": true }]` eklentisi native derlemeye **SQLCipher (AES-256-CBC)** motorunu dahil eder.
  - İlk açılışta `mobile/src/services/secureAuthStorage.ts` (`getOrCreateDbEncryptionKey`), `expo-crypto.getRandomBytesAsync(32)` ile cihaza özel **256-bit (64 hex karakter) rastgele anahtar** üretir ve bunu yalnızca donanım destekli **Android Keystore / iOS Keychain** (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`) içinde `siz_sqlite_enc_key_v1` anahtarıyla saklar (asla kodda, `AsyncStorage`'da veya loglarda tutulmaz).
  - `mobile/src/data/sqliteStore.ts` (`getDb`), `siz_field_track.db` dosyasını açar açmaz ilk komut olarak `PRAGMA key = "x'<64-hex-key>'";` çalıştırır. Tüm SQLite sayfaları (saha kayıtları, notlar, koordinatlar, telemetri, önbellekler) diskte **AES-256** ile şifreli tutulur; dosya cihazdan kopyalansa bile anahtar olmadan okunamaz.
  - Uygulama kaldırıldığında işletim sistemi Keystore/Keychain anahtarını siler; `android:allowBackup="false"` sayesinde şifreli DB bulut/ADB yedeğine de çıkmaz.
- **APK/IPA Sertleştirme**: `android:allowBackup="false"`, `android.enableMinifyInReleaseBuilds=true`, `android.enableShrinkResourcesInReleaseBuilds=true` (üretim dağıtımı öncesi `usesCleartextTraffic` ve iOS `NSAllowsArbitraryLoads` kaldırılıp HTTPS'e geçilmelidir).

### 11.5 Adım Adım Doğrulama Kontrol Listesi
1. `database/20_migration_openiddict_and_security.sql` scriptini Oracle'da çalıştırın.
2. `backend/InfoTrack.Api/appsettings.json` içinde `Auth:Enabled = true`, `Auth:Ldap` bilgilerini girip `dotnet run` ile başlatın.
3. Tarayıcıdan `http://<API-IP>:5000/connect/authorize?client_id=siz-mobile&response_type=code&redirect_uri=siz://callback&scope=openid%20profile%20offline_access%20siz_api&code_challenge=TEST&code_challenge_method=S256` adresini açarak markalı SİZ AD giriş sayfasını doğrulayın.
4. Mobil APK'yı `cd mobile && npm run apk:release` ile derleyip cihazda **Active Directory ile Giriş Yap (OAuth 2.0 + PKCE)** akışını, ardından ikinci bir cihazda aynı kullanıcıyla giriş yaparak ilk cihazın oturumunun iptal edildiğini (tek aktif cihaz) test edin.
5. `POST /api/v1/photos/upload` uç noktasına sahte bir `.txt` dosyasını `.jpg` adıyla göndererek `400 Bad Request` ile reddedildiğini ve gerçek bir JPEG dosyasının `200 OK` + `sha256` ile kabul edildiğini doğrulayın.

### 11.6 Uçtan Uca Kimlik Doğrulama Akışı (`Auth:Ldap:Provider = "HttpCheckService"` — Dosya ve Fonksiyon Detayı)

`Auth:Enabled = true` ve `Auth:Ldap:Provider = "HttpCheckService"` (Option B) aktifken mobil uygulamanın giriş, yenileme ve çıkış adımları şu sırayla çalışır:

1. **Giriş Başlatma (Mobil UI → Context)**
   - `mobile/src/screens/LoginScreen.tsx` (`handleSignIn`): `appConfig.authEnabled === true` olduğunda uygulama içinde şifre almaz; `loginWithOAuthPkce(rememberMe, apiUrl.trim())` çağırır.
   - `mobile/src/context/AppContext.tsx` (`loginWithOAuthPkce`): `apiBaseUrl` ve `rememberMe` ayarlarını kaydeder ve `oauthPkceService.loginWithPkce(effectiveBaseUrl, getDeviceIdLabel())` başlatır.
2. **Sistem Tarayıcısı + PKCE (`GET /connect/authorize`)**
   - `mobile/src/services/oauthPkceService.ts` (`loginWithPkce`): `expo-auth-session` ile rastgele `code_verifier` ve `S256` `code_challenge` üretir (`clientId: 'siz-mobile'`, `scopes: ['openid', 'profile', 'offline_access', 'siz_api']`, `redirectUri: 'siz://callback'`, `extraParams: { device_id }`) ve OS güvenli tarayıcısını (Android Chrome Custom Tabs / iOS `ASWebAuthenticationSession`) açar.
   - `backend/InfoTrack.Api/Auth/OpenIddictEndpoints.cs` (`MapGet("/connect/authorize")` → `RenderBrandedLoginHtml`): Markalı **SİZ — Sahanın İzi** HTML giriş sayfasını (Sicil No / Kullanıcı Adı + Şifre + gizli `device_id`) döner.
3. **`ldapcheckservice` Üzerinden Doğrulama (Option B Gateway)**
   - `backend/InfoTrack.Api/Auth/OpenIddictEndpoints.cs` (`MapPost("/connect/authorize")`, `"auth"` rate-limit = 10 istek/dk/IP): Formdan `username`, `password`, `device_id` alır ve `ILdapAuthService.AuthenticateAsync(...)` çağırır.
   - `backend/InfoTrack.Api/Program.cs` DI kaydı `Auth:Ldap:Provider = "HttpCheckService"` için `backend/InfoTrack.Api/Services/HttpLdapCheckAuthService.cs` (`AuthenticateAsync`) sınıfını enjekte eder:
     - `identity` değerini `Trim()` eder, şifreyi UTF-8 Base64 kodlar (`DTOUser.EncodedPassword` gereksinimi).
     - Sunucu tarafındaki `Authorization: Basic` başlığını (`Auth:LdapCheck:UserName` / `Password`) ekler; bu kimlik bilgileri hiçbir zaman mobil cihaza gönderilmez.
     - 10 sn zaman aşımına sahip `"LdapCheck"` `HttpClient` ile `POST {Auth:LdapCheck:BaseUrl}/api/CheckUser` çağrısı yapar.
     - Yanıt HTTP 200 dönse bile JSON içindeki `code` alanını kontrol eder: `code != 200` ise ham AD/doğrulama mesajını yalnızca sunucu loguna yazar, tarayıcıya genel `"Sicil veya şifre hatalı."` mesajını döner; `code == 200` ise doğrulamayı onaylar.
4. **Tek Aktif Cihaz İptali, Oracle Rol Çözümleme ve Yetki Kodu**
   - `OpenIddictEndpoints.cs` (`MapPost("/connect/authorize")`):
     - `Auth:SingleActiveDevice = true` ise kullanıcının `SIZ_OPENIDDICT_TOKENS` tablosundaki önceki token'larını (`tokenManager.TryRevokeAsync`) ve `SIZ_AUTH_SESSION` kayıtlarını (`repo.RevokeUserAuthSessionsAsync`) iptal eder.
     - `OracleFieldRepository.GetUserAccessProfileAsync(username)` ile kullanıcının Oracle rolünü ve birim kapsamını (`RoleCode`, `OrgUnitId`) çeker.
     - Yeni cihaz oturumunu `SIZ_AUTH_SESSION` tablosuna kaydeder (`repo.SaveAuthSessionAsync`).
     - `sub`, `name`, `role`, `org_unit_id`, `device_id`, `sid` claim'leriyle `Results.SignIn(...)` çağırır; OpenIddict tek kullanımlık `code` üretip tarayıcıyı `siz://callback?code=...&state=...` adresine yönlendirir.
5. **PKCE Kod Değişimi (`POST /connect/token`) ve Donanım Destekli Token Saklama**
   - `oauthPkceService.ts` (`loginWithPkce`): `siz://callback` deep-link dönüşünü yakalar (`AndroidManifest.xml` intent-filter / `app.json` `"scheme": "siz"`) ve `POST {apiBaseUrl}/connect/token` ucuna `grant_type=authorization_code`, `code`, `code_verifier` gönderir.
   - `OpenIddictEndpoints.cs` (`MapPost("/connect/token")`): OpenIddict `SHA256(code_verifier) == code_challenge` doğrulamasını otomatik yapar, `repo.IsAuthSessionRevokedAsync(sid)` kontrolünden geçirir, güncel Oracle rolünü claim'lere işler ve `access_token` (varsayılan 30 dk) + dönen `refresh_token` (varsayılan 16 saat) döner.
   - `mobile/src/services/secureAuthStorage.ts` (`saveAuthSession`) / `sqliteStore.ts`: Token'ları **Android Keystore / iOS Keychain** (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`) içine yazar; `AppContext.tsx` `isLoggedIn = true` yapıp `refreshFromOracleApi()` ile görevleri ve ayarları yükler.
6. **Yetkili API İstekleri, Sessiz Yenileme ve Çıkış**
   - **API Çağrıları**: `mobile/src/api/infoTrackApiClient.ts` her istekte `Authorization: Bearer <access_token>` gönderir; `Program.cs` OpenIddict Validation ile doğrular ve `/api/v1/admin/*` uçlarında `ADMIN` rolünü zorunlu tutar.
   - **Sessiz Token Yenileme**: Uygulama açılışında veya senkronizasyon öncesinde (`AppContext.tsx`) `access_token` süresi dolmuşsa `oauthPkceService.refreshAccessToken` (`POST /connect/token`, `grant_type=refresh_token`) çalışır. Başka bir cihazdan giriş yapıldıysa `IsAuthSessionRevokedAsync` yenilemeyi reddeder ve kullanıcıyı tekrar giriş ekranına yönlendirir.
   - **Çıkış**: `AppContext.tsx` (`logout`) önce `POST /api/v1/auth/logout` ile sunucu tarafındaki OpenIddict token'larını ve `SIZ_AUTH_SESSION` satırını iptal eder, ardından cihazdaki `expo-secure-store` oturumunu temizler.

---

## 12. Test ve Üretim (Release) Geçiş Kontrol Listesi & Ortam Değişkenleri

Uygulamayı yerel test ortamından üretim (Production) ortamına geçirirken **Backend API**, **Oracle DB** ve **Mobil (Android APK / iOS IPA)** tarafında yapılması gereken tüm yapılandırma değişiklikleri aşağıda özetlenmiştir.

### 12.1 Test vs. Üretim Karşılaştırma Tablosu

| Alan | Ayar / Dosya | Test / Geliştirme | Üretim (Release) |
|---|---|---|---|
| **API Auth** | `Auth:Enabled` | `false` (şifresiz rol testi) | **`true`** (OAuth 2.0 + PKCE + AD) |
| **Tek Aktif Cihaz** | `Auth:SingleActiveDevice` | `true` | **`true`** |
| **OpenIddict HTTPS** | `Auth:OpenIddict:AllowHttpDev` | `true` (yerel HTTP için) | **`false`** (HTTPS zorunlu) |
| **LDAP Sağlayıcı** | `Auth:Ldap:Provider` | `HttpCheckService` | **`HttpCheckService`** (`ldapcheckservice` API) |
| **LDAP API Servisi** | `Auth:LdapCheck:BaseUrl` / `UserName` / `Password` | `https://localhost:7128` (test servis) | **`https://ldapcheck.kurum.local`** (gerçek Basic Auth) |
| **Dosya Yükleme (API)** | `FileUpload:Enabled` | `false` (`App_Data/verified_photos`) | **`true`** (`cbsUploadAPI`) |
| **Dosya Yükleme (DB)** | `SIZ_APP_CONFIG.FILE_UPLOAD_ENABLED` | `'false'` | **`'true'`** |
| **Debug Sekmeleri (DB)** | `SIZ_APP_CONFIG.SHOW_DEBUG_TABS` | `'true'` | **`'false'`** |
| **Mobil API URL** | `EXPO_PUBLIC_API_URL` | `http://192.168.x.y:5000` | **`https://siz-api.kurum.com`** |
| **Mobil Auth Modu** | `EXPO_PUBLIC_AUTH_ENABLED` | `false` (sunucu kutusu görünür) | **`true`** (sunucu kutusu gizli) |
| **Android Cleartext** | `mobile/android/.../AndroidManifest.xml` | `usesCleartextTraffic="true"` | **`false`** (veya özniteliği kaldır) |
| **iOS Cleartext** | `mobile/app.json` (`NSAllowsArbitraryLoads`) | `true` | **Kaldır** (sadece HTTPS) |

### 12.2 Backend API Üretim Ortam Değişkenleri (`.NET 10` — `.env` veya OS Env)
Gerçek şifreleri **asla** `appsettings.json` içine yazıp Git'e commit etmeyin. `Program.cs` açılışta `backend/InfoTrack.Api/.env` dosyasını otomatik okur (`.gitignore` kapsamındadır; gerçek OS ortam değişkenleri `.env` değerlerini ezer):

```bash
cp backend/InfoTrack.Api/.env.example backend/InfoTrack.Api/.env
# .env dosyasındaki şifre ve URL alanlarını düzenleyip `dotnet run` veya `dotnet InfoTrack.Api.dll` çalıştırın.
```

Alternatif olarak Linux / systemd / Docker ortam değişkenleri (`:` yerine `__`) ile de verilebilir:

```bash
# Oracle Veritabanı
export Database__UseInMemoryFallback="false"
export Database__SchemaName="SIZ_PROD"   # Boş bırakılırsa bağlantı dizesindeki User Id şeması kullanılır
export Database__OracleConnectionString="User Id=app_user;Password=GERCEK_ORACLE_SIFRE;Data Source=(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=oracle-prod.kurum.local)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=PRODPDB)))"

# Active Directory (Option B: ldapcheckservice HTTP Gateway veya DirectLdap) & OpenIddict
export Auth__Enabled="true"
export Auth__SingleActiveDevice="true"
export Auth__SessionValidityHours="16"
export Auth__OpenIddict__AccessTokenMinutes="30"
export Auth__OpenIddict__RefreshTokenHours="16"
export Auth__OpenIddict__AllowHttpDev="false"
export Auth__Ldap__Provider="HttpCheckService"          # "HttpCheckService" (Option B) veya "DirectLdap"
export Auth__LdapCheck__BaseUrl="https://ldapcheck.kurum.local"
export Auth__LdapCheck__CheckUserPath="/api/CheckUser"
export Auth__LdapCheck__ServiceIsUpPath="/api/ServiceIsUp"
export Auth__LdapCheck__UserName="usrLDAPService"
export Auth__LdapCheck__Password="GERCEK_LDAPCHECK_SIFRE"

# Harici Fotoğraf Yükleme / İndirme Servisi (cbsUploadAPI)
export FileUpload__Enabled="true"
export FileUpload__MaxUploadMb="10"
export FileUpload__BaseUrl="https://cbsprod.kurum.com.tr:7174"
export FileUpload__UploadPath="/cbsUploadAPI/UploadFile"
export FileUpload__DownloadWithUrlPath="/cbsUploadAPI/DownloadFileWithUrl"
export FileUpload__ServiceIsUpPath="/cbsUploadAPI/ServiceIsUp"
export FileUpload__AppName="siz"
export FileUpload__Username="usrFileUploader"
export FileUpload__Password="GERCEK_FILEUPLOADER_SIFRE"
```

> **Üretim Sunucu Notları:**
> - API'yi TLS sertifikalı bir reverse proxy (Nginx / IIS / F5) arkasında HTTPS üzerinden yayınlayın.
> - Çoklu sunucu (load-balanced) kurulumunda `Program.cs` içindeki `AddEphemeralEncryptionKey()` / `AddEphemeralSigningKey()` satırlarını kalıcı X.509 sertifikaları (`AddEncryptionCertificate` / `AddSigningCertificate`) ile değiştirin; aksi hâlde API yeniden başlatıldığında mevcut token'lar geçersiz olur.

### 12.3 Oracle `SIZ_APP_CONFIG` Üretim Ayarları
Üretime çıkarken tüm geçiş scriptlerinin (`01` → `20`) çalıştırıldığını doğrulayın ve aşağıdaki temel parametreleri güncelleyin:

```sql
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'true'  WHERE CONFIG_KEY = 'FILE_UPLOAD_ENABLED';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'true'  WHERE CONFIG_KEY = 'AUTH_SINGLE_ACTIVE_DEVICE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '30'    WHERE CONFIG_KEY = 'AUTH_ACCESS_TOKEN_MINUTES';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '16'    WHERE CONFIG_KEY = 'AUTH_REFRESH_TOKEN_HOURS';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'false' WHERE CONFIG_KEY = 'SHOW_DEBUG_TABS';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '1.0.0' WHERE CONFIG_KEY = 'APP_MIN_REQUIRED_VERSION';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = 'false' WHERE CONFIG_KEY = 'APP_FORCE_UPDATE';
UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '30'    WHERE CONFIG_KEY = 'MAP_NEARBY_DAYS_WINDOW';
COMMIT;
```

### 12.4 Mobil Release Derleme (Android APK & iOS IPA)

1. **HTTPS & Cleartext Temizliği (Release öncesi):**
   - `mobile/android/app/src/main/AndroidManifest.xml`: `android:usesCleartextTraffic="true"` ifadesini `false` yapın (veya kaldırın).
   - `mobile/app.json`: `ios.infoPlist.NSAppTransportSecurity.NSAllowsArbitraryLoads` bloğunu kaldırın.
   - `mobile/app.json`: `version` değerini (örn. `"1.0.1"`) ve Android `versionCode` / iOS `buildNumber` değerlerini artırın.
   - Android Play Store / kurumsal dağıtım için `mobile/android/app/build.gradle` içinde debug keystore yerine kendi **release keystore**'unuzu tanımlayın.
2. **Android Release APK Derleme (API URL ve Auth Modu gömülü):**
   ```bash
   cd mobile
   EXPO_PUBLIC_API_URL=https://siz-api.kurum.com \
   EXPO_PUBLIC_AUTH_ENABLED=true \
   npm run apk:release
   ```
   *(Üretilen APK `mobile/android/app/build/outputs/apk/release/` altında oluşur; `EXPO_PUBLIC_AUTH_ENABLED=true` olduğu için giriş ekranındaki sunucu URL değiştirme kutusu otomatik gizlenir.)*
3. **iOS Release IPA Derleme:**
   - **EAS Build (`mobile/eas.json`)**:
     ```json
     "production": {
       "env": {
         "EXPO_PUBLIC_API_URL": "https://siz-api.kurum.com",
         "EXPO_PUBLIC_AUTH_ENABLED": "true"
       }
     }
     ```
     ardından `cd mobile && eas build -p ios --profile production`.
   - **Mac + Xcode**:
     ```bash
     cd mobile
     EXPO_PUBLIC_API_URL=https://siz-api.kurum.com \
     EXPO_PUBLIC_AUTH_ENABLED=true \
     npx expo run:ios --device --configuration Release
     ```

### 12.5 Yayın Sonrası Hızlı Doğrulama
1. `curl https://siz-api.kurum.com/health` → `"mode": "oracle"`, `"authEnabled": true`.
2. `curl https://siz-api.kurum.com/api/v1/photos/service-status` (Bearer token ile) → `"isUp": true`.
3. Telefonda **Active Directory ile Giriş Yap (OAuth 2.0 + PKCE)** ile oturum açın; ikinci bir cihazda aynı kullanıcıyla giriş yapıldığında ilk cihazın oturumunun iptal edildiğini doğrulayın.
4. Yeni kayıt + fotoğraf ekleyin → kaydın Oracle'a, fotoğrafın `cbsUploadAPI` altında `siz/{photoGuid}.jpg` olarak yüklendiğini doğrulayın.
5. Başka bir cihazda (veya yerel önbelleği olmayan bir kayıtta) kartı genişletip **Fotoğrafları İndir** butonuna basarak fotoğrafın yalnızca talep edildiğinde indiğini ve ikinci açılışta cihaz önbelleğinden anında geldiğini doğrulayın.

---

> **Not (`/android` Klasörü):** Kök dizindeki `android/` klasörü orijinal Kotlin (Jetpack Compose) referans uygulamasını içerir ve yalnızca karşılaştırma/arşiv amacıyla korunmaktadır; aktif geliştirme `mobile/` altında sürdürülmektedir.

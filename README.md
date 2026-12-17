# SİZ (Saha İz) — Çapraz Platform Saha Veri Toplama, Dinamik Görev ve Konum Sistemi

**SİZ (Saha İz)**, saha ekiplerinin **Android ve iOS** (telefon ve tablet uyumlu) cihazlarda çevrimdışı (offline-first) olarak geo-etiketli fotoğraf çekmesi, Oracle veritabanından dinamik olarak yönetilen **görev türleri (`İş Emri`, `Bilgi`, ...)** ve **esnek form alanları** (kademeli açılır liste, tekli açılır liste, radyo buton, metin, sayı, tarih, onay kutusu ve koşullu alanlar) ile veri toplaması, harita üzerinde kendi ve yetkili kapsamındaki diğer kullanıcıların kayıtlarını katman bazlı görüntülemesi ve kayıtları **.NET 10 Oracle REST API** üzerinden Oracle veritabanına aktarması için tasarlanmış uçtan uca bir çözümdür.

---

## 1. Monorepo Klasör Yapısı

```text
info_track_app_rn/
├── README.md                                  # Bu doküman
├── icon.jpeg / icon_koyu.jpeg / splash_screen.jpeg # SİZ marka görselleri
├── scripts/
│   ├── build_rn_android.sh                    # React Native Debug / Release / Both APK derleme scripti
│   └── build_all.sh                           # Eski Kotlin + Backend toplu derleme scripti
├── database/                                  # Oracle 19c/21c/23ai DDL, DML, View ve idempotent Migration scriptleri
│   ├── 01_ddl_schema.sql                      # Ana tablolar, kısıtlar (PK/FK/UK/CK) ve indeksler
│   ├── 02_dml_seed_data.sql                   # Varsayılan IT_APP_CONFIG ayarları ve 2/3 seviyeli örnek ağaçlar
│   ├── 03_views.sql                           # Raporlama görünümü (VW_IT_FIELD_RECORDS_DETAIL)
│   ├── 04_migration_gps_fallback.sql          # GPS fallback & recovery kolonları
│   ├── 05_migration_user_debug_tabs.sql       # Kullanıcı bazlı IT_USER_CONFIG (GNSS/Ağ)
│   ├── 06_migration_soft_delete.sql           # Soft-delete (IS_DELETED / DELETED_AT)
│   ├── 07_migration_amount.sql                # AMOUNT (Miktar) kolonu
│   ├── 08_migration_manual_location_and_theme.sql # MANUAL_ADJUSTED kısıt güncellemesi
│   ├── 09_migration_orig_gps_upstream_photo_quality.sql # ORIG_* GPS yedeği, UPSTREAM_KBPS, PHOTO_QUALITY_LEVEL
│   ├── 10_migration_operational_configs.sql   # OTP limit, harita URL/merkez, GPS tazelik/saklama, HTTP timeout
│   ├── 11_migration_system_log.sql            # Birleşik IT_SYSTEM_LOG tablosu ve telemetri ayarları
│   ├── 12_migration_map_nearby_config.sql     # MAP_NEARBY_RADIUS_METERS & MAP_NEARBY_MAX_RECORDS ayarları
│   ├── 13_migration_dynamic_tasks_and_roles.sql # Dinamik Görev/Form motoru + Konum bazlı Rol/Yetki tabloları
│   ├── 14_migration_telemetry_ios_source.sql  # IT_SYSTEM_LOG.SOURCE için 'IOS' kısıt güncellemesi
│   ├── 15_migration_wkt_geometry.sql          # GEOMETRY_TYPE + GEOMETRY_WKT (OGC WKT) kolonları ve X/Y göçü
│   └── 16_seed_test_roles_users_tasks.sql     # Genişletilmiş test rolleri, konum birimleri, kullanıcılar ve görevler
├── backend/
│   └── InfoTrack.Api/                         # .NET 10 ASP.NET Core Minimal REST API
│       ├── InfoTrack.Api.csproj               # .NET 10, Dapper, Oracle.ManagedDataAccess.Core, JWT, LDAP
│       ├── appsettings.json                   # Oracle bağlantı dizesi, Urls (0.0.0.0:5000), Auth ve FileUpload
│       ├── Program.cs                         # DI, JWT/koşullu auth middleware, loglama ve tüm REST uçları
│       ├── Models/Dtos.cs                     # Bootstrap, Task, Role, Nearby, Record ve Telemetry DTO'ları
│       ├── Services/ConfigMapper.cs           # IT_APP_CONFIG + IT_USER_CONFIG -> TypedAppConfigDto
│       ├── Services/AuthServices.cs           # LDAP bind, SMS OTP ve 16 saatlik JWT
│       └── Repositories/
│           ├── IFieldRepository.cs            # Veri erişim sözleşmesi
│           ├── OracleFieldRepository.cs       # Gerçek Oracle SQL (Dapper + MERGE + CONNECT BY kapsam filtresi)
│           └── InMemoryFieldRepository.cs     # Oracle olmadan yerel test için bellek içi depo
├── mobile/                                    # Aktif React Native + Expo (SDK 58, TypeScript) — Android & iOS (Telefon + Tablet)
│   ├── app.json                               # Expo yapılandırması (supportsTablet: true, iOS/Android izinleri)
│   ├── package.json                           # Bağımlılıklar ve npm run apk:debug / apk:release / apk:both
│   ├── App.tsx                                # Kök kabuk: Telefon alt menü / Tablet sol ray, açılış ekranı, canlı GNSS rozeti
│   ├── assets/                                # siz-icon.jpeg, siz-icon-dark.jpeg, siz-splash.jpeg
│   ├── android/                               # Expo prebuild ile üretilmiş yerel Gradle projesi (version.properties, keystore desteği)
│   └── src/
│       ├── types/                             # field.ts (Task, Field, Role, UnifiedMapRecord), location.ts, network.ts
│       ├── data/                              # sqliteStore.ts (expo-sqlite + AsyncStorage), seedDropdowns.ts, seedTasks.ts
│       ├── api/infoTrackApiClient.ts          # .NET 10 REST API istemcisi (GZIP telemetri, nearby, bootstrap, auth)
│       ├── sync/networkQualityEvaluator.ts    # Oracle ağ kalitesi kuralları denetleyicisi
│       ├── telemetry/telemetryManager.ts      # 3 katmanlı telemetri (CRASH / OPERATIONAL / ANALYTICS)
│       ├── services/                          # locationService.ts, networkService.ts, geoPhotoService.ts
│       ├── context/AppContext.tsx             # Merkezi durum yönetimi, başlangıç izinleri, görev hatırlama, GPS önbellek/kurtarma
│       ├── hooks/useResponsive.ts             # Telefon (dikey/yatay) vs Tablet (shortestSide >= 600dp) düzen ayrımı
│       ├── theme/                             # palettes.ts (5 palet × Açık/Koyu), ThemeContext.tsx
│       ├── components/
│       │   ├── CaptureLocationMap.tsx         # Tam ekran OSM haritası, üst katman canlı GPS, renkli DB pinleri, katman aç/kapa
│       │   ├── DynamicTaskForm.tsx            # DB tabanlı dinamik form motoru (8 alan türü + koşullu görünürlük + zorunluluk)
│       │   ├── CameraCaptureModal.tsx         # expo-camera vizörü, canlı/önbellek GPS rozeti, doğruluk uyarısı/engeli
│       │   └── CommonUI.tsx                   # SectionCard, TelemetryTile, SignalBars, PillBadge, StatusSnackbar
│       └── screens/
│           ├── FieldCaptureScreen.tsx         # Birleşik Harita + Ekle + Bilgi Getir/Listele + Nokta Detay ekranı
│           ├── LocationScreen.tsx             # GNSS test/debug sekmesi
│           ├── NetworkScreen.tsx              # Ağ kalitesi test/debug sekmesi
│           └── SettingsScreen.tsx             # Tema, API URL, Rol/Konum Kapsamı, Politikalar, LDAP/SMS
└── android/                                   # Eski Kotlin Jetpack Compose referans uygulaması (arşiv / referans)
```

---

## 2. Veritabanı Mimarisi (`/database` — Oracle 19c+)

### Ana Tablolar
| Tablo | Amaç | Önemli Kolonlar ve Kurallar |
|---|---|---|
| **`IT_DROPDOWN_ITEM`** | Dinamik N-seviyeli üst-alt açılır liste kataloğu | `ID`, `PARENT_ID` (self-FK), `LEVEL_NO`, `CODE` (UK), `NAME`, `SORT_ORDER`, `IS_ACTIVE`, `DEFAULT_UNIT_COST`, `CURRENCY_CODE`, yedek alanlar (`SPARE_STR_1..3`, `SPARE_NUM_1..3`, `SPARE_FLAG_1..2`, `EXTRA_JSON`). |
| **`IT_APP_CONFIG`** | Sunucudan cihaza aktarılan global politikalar | `CONFIG_KEY` (PK), `CONFIG_VALUE`, `VALUE_TYPE`, `CATEGORY`, `DESCRIPTION`. |
| **`IT_USER_CONFIG`** | Kullanıcı bazlı test/debug yetkisi | `USERNAME` (PK), `SHOW_DEBUG_TABS` (`0`/`1`), `NOTES`. |
| **`IT_ORG_UNIT`** | Konum hiyerarşisi (`GENEL` → `BOLGE` → `IL` → `MUDURLUK`) | `ID` (PK), `PARENT_ID` (self-FK), `SCOPE_TYPE`, `CODE` (UK), `NAME`, `IS_ACTIVE`. |
| **`IT_ROLE`** | Rol tanımları (`ADMIN`, `GENERAL_USER`, `NORMAL_USER`, ...) | `ID` (PK), `CODE` (UK), `NAME`, `CAN_VIEW_ALL_IN_SCOPE` (`0`/`1`), `CAN_DELETE_ANY_IN_SCOPE` (`0`/`1`), `SHOW_DEBUG_TABS` (`0`/`1`). |
| **`IT_USER_ROLE_SCOPE`** | Kullanıcı ↔ Rol + Konum Kapsamı ataması | `USERNAME`, `ROLE_ID` (FK), `ORG_UNIT_ID` (FK), `IS_ACTIVE`. |
| **`IT_TASK_TYPE`** | Girdi/Görev kategorileri (`İş Emri`, `Bilgi`, ...) | `ID` (PK), `CODE` (UK), `NAME`, `COLOR_HEX`, `SORT_ORDER`, `IS_ACTIVE`. |
| **`IT_TASK_DEFINITION`** | Görev başlıkları ve fotoğraf/form kuralları | `ID` (PK), `TASK_TYPE_ID` (FK), `CODE` (UK), `NAME`, `DESCRIPTION`, `MIN_PHOTO_COUNT` (varsayılan `1`), `SHOW_AMOUNT_COST` (`0`/`1`), `SORT_ORDER`, `IS_ACTIVE`. |
| **`IT_TASK_FIELD`** | Görev içi sıralı dinamik form alanları | `ID` (PK), `TASK_ID` (FK), `CODE`, `LABEL`, `FIELD_TYPE` (`TEXT`, `TEXTAREA`, `NUMBER`, `DATE`, `DROPDOWN`, `CASCADING_DROPDOWN`, `RADIO`, `CHECKBOX`), `SORT_ORDER`, `IS_REQUIRED` (`0`/`1`), `PLACEHOLDER`, `DEFAULT_VALUE`, `UNIT_LABEL`, `DROPDOWN_ROOT_ID`, `OPTIONS_JSON`, `PARENT_FIELD_ID` (self-FK), `VISIBLE_WHEN_VALUE`, `MIN_VALUE`, `MAX_VALUE`. |
| **`IT_TASK_ROLE_ACCESS`** | Görev ↔ Rol (+ opsiyonel `ORG_UNIT_ID`) yetkisi | `TASK_ID` (FK), `ROLE_ID` (FK), `ORG_UNIT_ID` (opsiyonel FK), `CAN_CREATE` (`0`/`1`), `CAN_VIEW` (`0`/`1`). |
| **`IT_FIELD_RECORD`** | Saha kayıtları ana tablosu | `RECORD_GUID` (PK), `USERNAME`, `TASK_ID`, `TASK_TYPE_CODE`, `TASK_NAME`, `ORG_UNIT_ID`, `DYNAMIC_VALUES_JSON`, `GEOMETRY_TYPE` (`POINT`/`LINESTRING`/`POLYGON`...), `GEOMETRY_WKT` (`CLOB`, ör. `POINT (32.8541 39.9208)`), `LEVEL1_ITEM_ID`..`LEVEL3_ITEM_ID`, `SELECTED_ITEM_ID`, `DROPDOWN_PATH_JSON`, `NOTES`, `AMOUNT`, `ESTIMATED_COST`, birincil/orijinal/çıkış GPS kolonları, ağ telemetrisi, `IS_DELETED` (`0`/`1`), `DELETED_AT`. |
| **`IT_FIELD_RECORD_VALUE`** | Dinamik alan değerleri (normalize SQL/BI tablosu) | `RECORD_GUID` (FK), `FIELD_ID`, `FIELD_CODE`, `FIELD_LABEL`, `FIELD_TYPE`, `VALUE_TEXT`, `VALUE_NUM`, `VALUE_DATE`, `SELECTED_ITEM_ID`, `VALUE_JSON`. |
| **`IT_FIELD_PHOTO`** | Kayda bağlı fotoğraf üstverileri | `PHOTO_GUID` (PK), `RECORD_GUID` (FK), `SEQUENCE_NO`, `FILE_NAME` (`<recordGuid>_<seq>.jpg`), `LOCAL_DEVICE_PATH`, GPS/doğruluk bilgileri, `IS_PRIMARY_LOCATION`, `UPLOAD_STATUS`, `IS_DELETED`. |
| **`IT_SMS_OTP`** / **`IT_AUTH_SESSION`** | LDAP + SMS OTP ve 16 saatlik oturum tabloları | `OTP_HASH` (SHA-256), `EXPIRES_AT`, `ATTEMPT_COUNT`, `SESSION_GUID`. |
| **`IT_SYSTEM_LOG`** | Birleşik mobil + .NET 10 API log tablosu | `LOG_GUID` (PK), `SOURCE` (`ANDROID`/`IOS`/`API`), `LAYER` (`CRASH`/`OPERATIONAL`/`ANALYTICS`/`API`), `LOG_LEVEL`, `EVENT_NAME`, `STACK_TRACE`, `DURATION_MS`. |

### Yeni Kurulum / Migration Sırası
- Yeni kurulumda: `01_ddl_schema.sql` → `02_dml_seed_data.sql` → `03_views.sql` → `11_migration_system_log.sql` → `12_migration_map_nearby_config.sql` → `13_migration_dynamic_tasks_and_roles.sql` → `14_migration_telemetry_ios_source.sql` → `15_migration_wkt_geometry.sql` → *(test verileri için)* `16_seed_test_roles_users_tasks.sql`.
- Mevcut veritabanında: `04`–`16` arası tüm migration/seed scriptleri **idempotent** (tekrar çalıştırılabilir) olarak yazılmıştır. `15_migration_wkt_geometry.sql` mevcut tüm `LATITUDE`/`LONGITUDE` satırlarını otomatik olarak `POINT (lon lat)` WKT formatına taşır.

### Öne Çıkan `IT_APP_CONFIG` Politikaları
| Anahtar | Varsayılan | Açıklama |
|---|---|---|
| `MAP_NEARBY_RADIUS_METERS` | `5000` | Haritada cihaz konumu etrafında gösterilecek `IS_DELETED = 0` DB kayıtlarının yarıçapı (metre). |
| `MAP_NEARBY_MAX_RECORDS` | `200` | Harita sorgusunda tek seferde dönecek maksimum yakın DB kaydı sayısı. |
| `PHOTO_QUALITY_LEVEL` | `BALANCED` | `MAXIMUM` (%100 tam çöz.), `HIGH` (%90, 2560px), `BALANCED` (%82, 1920px), `COMPACT` (%72, 1280px). |
| `GPS_REQUIRED_ACCURACY_METERS` | `15.0` | Hedef yatay GPS doğruluğu (metre). |
| `GPS_BLOCK_ON_POOR_ACCURACY` | `false` | `true` ise düşük doğrulukta fotoğraf çekimini engeller. |
| `GPS_CACHE_FALLBACK_ENABLED` / `MAX_AGE_MINUTES` | `true` / `15` | Kapalı alan/bodrumda son 15 dk içindeki iyi GPS önbelleğini kullanır. |
| `GPS_RECOVERY_ENABLED` / `WINDOW_MINUTES` | `true` / `10` | Dışarı çıkıldığında son 10 dk'daki kayıtlara `RECOVERY_*` çıkış konumu ekler. |
| `SYNC_MIN_NETWORK_TYPE` | `CELLULAR_4G` | Arka plan/otomatik aktarım için min. ağ türü (`ANY`, `CELLULAR_3G`, `CELLULAR_4G`, `WIFI_ONLY`). |
| `SHOW_DEBUG_TABS` | `false` | `GNSS` ve `Ağ` test sekmeleri (kullanıcı bazında `IT_USER_CONFIG` ile ezilebilir). |

---

## 3. Veritabanından Örnek Görev, Dinamik Alan ve Rol Tanımlama (SQL)

Aşağıdaki örnekler Oracle'da yeni bir görev türü, esnek form alanları (kademeli liste + koşullu metin kutusu + radyo + sayı + tarih) ve rol/kapsam atamalarını doğrudan veritabanından nasıl ekleyeceğinizi gösterir. Mobil uygulama **Ayarlar → Ayarları Çek** (veya `Listele → Tanımları Çek`) yapıldığında yeni görevler kod değişikliği olmadan anında görünür.

### Örnek 1: Yeni Görev Türü Ekleme (`IT_TASK_TYPE`)
```sql
INSERT INTO IT_TASK_TYPE (ID, CODE, NAME, COLOR_HEX, SORT_ORDER, IS_ACTIVE)
VALUES (3, 'DENETIM', 'Periyodik Denetim', '#8B5CF6', 30, 1);
COMMIT;
```

### Örnek 2: Yeni Görev Oluşturma (`IT_TASK_DEFINITION`)
> **Not:** Fotoğraf ve Notlar alanı her görevde otomatik olarak gösterilir. `MIN_PHOTO_COUNT` ile bu görev için zorunlu minimum fotoğraf sayısını (`0`, `1`, `2`, `3`...) belirleyebilirsiniz (varsayılan `1`).
```sql
INSERT INTO IT_TASK_DEFINITION (
    ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION,
    MIN_PHOTO_COUNT, SHOW_AMOUNT_COST, SORT_ORDER, IS_ACTIVE
) VALUES (
    2001, 1, 'TASK_CABLE_INSPECTION', 'Kablo Hattı Kontrolü',
    'Kademeli kategori sonrası koşullu metin kutusu, radyo ve sayısal ölçüm örneği.',
    2,   -- En az 2 fotoğraf zorunlu
    0,   -- Miktar/Maliyet kutularını gizle (Notlar her zaman açık)
    40, 1
);
COMMIT;
```

### Örnek 3: Göreve Dinamik Alanlar Ekleme (`IT_TASK_FIELD`)
Desteklenen `FIELD_TYPE` değerleri:
- `CASCADING_DROPDOWN` (Mevcut `IT_DROPDOWN_ITEM` ağacını kullanır; isteğe bağlı `DROPDOWN_ROOT_ID` ile yalnızca belirli bir dal gösterilebilir, ör. `400` = sadece `Cable` alt dalları)
- `DROPDOWN` (Tek seviyeli seçim — seçenekler `OPTIONS_JSON` içinde JSON dizisi olarak verilir)
- `RADIO` (Radyo buton grubu — seçenekler `OPTIONS_JSON` içinde)
- `TEXT` (Tek satır metin kutusu)
- `TEXTAREA` (Çok satır metin kutusu)
- `NUMBER` (Sayısal giriş, isteğe bağlı `UNIT_LABEL`, `MIN_VALUE`, `MAX_VALUE`)
- `DATE` (Tarih girişi + hızlı "Bugün" butonu)
- `CHECKBOX` (Evet/Hayır anahtarı)

> **Zorunluluk (`IS_REQUIRED`):** `1` = zorunlu (`*` ile gösterilir, dolmadan Kaydet aktif olmaz), `0` = isteğe bağlı.  
> **Koşullu Alanlar (`PARENT_FIELD_ID` + `VISIBLE_WHEN_VALUE`):** Önce ana alanları (`PARENT_FIELD_ID IS NULL`), ardından onlara bağlı koşullu alanları ekleyin. Koşullu bir alan yalnızca üst alanı eşleştiğinde görünür ve yalnızca görünürken `IS_REQUIRED = 1` kontrolü uygulanır.

```sql
-- 1. Adım: Ana (üst) alanlar
INSERT INTO IT_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED,
    PLACEHOLDER, DEFAULT_VALUE, UNIT_LABEL, DROPDOWN_ROOT_ID, OPTIONS_JSON
) VALUES (
    20011, 2001, 'CABLE_TREE', 'Kablo Arıza Katmanı', 'CASCADING_DROPDOWN',
    10, 1, NULL, NULL, NULL, 400, NULL   -- DROPDOWN_ROOT_ID = 400 -> sadece Cable ağacı
);

INSERT INTO IT_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED,
    PLACEHOLDER, DEFAULT_VALUE, UNIT_LABEL, DROPDOWN_ROOT_ID, OPTIONS_JSON
) VALUES (
    20012, 2001, 'SPAN_LENGTH', 'Hasarlı Hat Uzunluğu', 'NUMBER',
    20, 1, 'Örn: 25', NULL, 'm', NULL, NULL
);

INSERT INTO IT_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED,
    PLACEHOLDER, DEFAULT_VALUE, UNIT_LABEL, DROPDOWN_ROOT_ID, OPTIONS_JSON
) VALUES (
    20013, 2001, 'SAFETY_RISK', 'Güvenlik Riski Var mı?', 'RADIO',
    30, 1, NULL, 'Hayır', NULL, NULL, '["Hayır","Orta Risk","Yüksek Risk"]'
);

INSERT INTO IT_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, PLACEHOLDER
) VALUES (
    20014, 2001, 'TARGET_DATE', 'Planlanan Müdahale Tarihi', 'DATE',
    40, 0, 'YYYY-AA-GG'
);

-- 2. Adım: Koşullu alanlar (PARENT_FIELD_ID ile üst alana bağlı)
-- Örnek A: Kademeli dropdown'da "Outer Jacket Torn" (veya CODE: CABLE_OH_JACKET) seçilirse metin kutusu açılır
INSERT INTO IT_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED,
    PLACEHOLDER, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE
) VALUES (
    20015, 2001, 'SHEATH_DETAIL', 'Kılıf Hasar Detayı', 'TEXT',
    15, 1, 'Yırtık boyutunu / ek ihtiyacını yazın...', 20011, 'CABLE_OH_JACKET'
);

-- Örnek B: Radyo butonda "Yüksek Risk" seçilirse zorunlu açıklama kutusu açılır
INSERT INTO IT_TASK_FIELD (
    ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED,
    PLACEHOLDER, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE
) VALUES (
    20016, 2001, 'RISK_ACTION', 'Alınan Acil Önlem', 'TEXTAREA',
    35, 1, 'Şerit çekildi, ekip bilgilendirildi...', 20013, 'Yüksek Risk'
);
COMMIT;
```

### Örnek 4: Görevi Rollere Atama ve Kullanıcıya Konum Kapsamı Verme
```sql
-- Görevi ADMIN (1) ve NORMAL_USER (3) rollerine ata (ORG_UNIT_ID = NULL -> tüm lokasyonlar)
INSERT INTO IT_TASK_ROLE_ACCESS (TASK_ID, ROLE_ID, ORG_UNIT_ID, CAN_CREATE, CAN_VIEW)
VALUES (2001, 1, NULL, 1, 1);

INSERT INTO IT_TASK_ROLE_ACCESS (TASK_ID, ROLE_ID, ORG_UNIT_ID, CAN_CREATE, CAN_VIEW)
VALUES (2001, 3, NULL, 1, 1);

-- Örnek kullanıcıya "Ankara İli" (ID=101) kapsamında NORMAL_USER (ID=3) rolü ata
-- Bu kullanıcı Ankara İli ve altındaki Çankaya İşletme Müd. (ID=1011) kayıtlarını görebilir;
-- İstanbul Bölgesi kayıtlarını göremez ve yalnızca kendi oluşturduğu kayıtları silebilir.
INSERT INTO IT_USER_ROLE_SCOPE (USERNAME, ROLE_ID, ORG_UNIT_ID, IS_ACTIVE)
VALUES ('ahmet.yilmaz', 3, 101, 1);
COMMIT;
```

### Örnek 5: Özel Rol & Konum Birimi Oluşturma Scripti
```sql
-- 1. Yeni Konum Birimi (ör. Karadeniz Bölgesi -> Trabzon İli -> Ortahisar Müd.)
INSERT INTO IT_ORG_UNIT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME)
VALUES (40, 1, 'BOLGE', 'BOLGE_KARADENIZ', 'Karadeniz Bölgesi');
INSERT INTO IT_ORG_UNIT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME)
VALUES (401, 40, 'IL', 'IL_TRABZON', 'Trabzon İli');
INSERT INTO IT_ORG_UNIT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME)
VALUES (4011, 401, 'MUDURLUK', 'MUD_TRABZON_ORTAHISAR', 'Ortahisar İşletme Müd.');

-- 2. Yeni Rol (ör. yalnızca kendi kayıtlarını görebilen taşeron ekibi)
INSERT INTO IT_ROLE (ID, CODE, NAME, DESCRIPTION, CAN_VIEW_ALL_IN_SCOPE, CAN_DELETE_ANY_IN_SCOPE, SHOW_DEBUG_TABS)
VALUES (6, 'CONTRACTOR', 'Taşeron Ekip', 'Sadece kendi kayıtlarını görür ve atanan bakım görevlerini girer.', 0, 0, 0);

-- 3. Kullanıcıya Rol + Konum Atama
INSERT INTO IT_USER_ROLE_SCOPE (USERNAME, ROLE_ID, ORG_UNIT_ID, IS_ACTIVE)
VALUES ('taseron.trabzon', 6, 4011, 1);

-- 4. Role Görev Atama
INSERT INTO IT_TASK_ROLE_ACCESS (TASK_ID, ROLE_ID, ORG_UNIT_ID, CAN_CREATE, CAN_VIEW)
VALUES (1005, 6, NULL, 1, 1);
COMMIT;
```

### Hazır Test Kullanıcıları ve Yetki Matrisi (`16_seed_test_roles_users_tasks.sql`)
`Auth:Enabled = false` test modunda **Ayarlar → Test Kullanıcısı** alanına aşağıdaki kullanıcı adlarından birini yazıp **"Kullanıcıyı Uygula ve Yetkileri Çek"** butonuna basarak kimlik doğrulama olmadan tüm rol, konum kapsamı ve görev kombinasyonlarını anında test edebilirsiniz *(isteklere otomatik `X-Test-Username` başlığı eklenir; `Auth:Enabled = true` yapıldığında bu başlık tamamen yok sayılır ve JWT zorunlu olur)*:

| Test Kullanıcısı | Rol (`IT_ROLE`) | Konum Kapsamı (`IT_ORG_UNIT`) | Haritada Görebildiği Kayıtlar | Atanan Görevler | Debug Sekmeleri |
|---|---|---|---|---|---|
| **`TEST_USER`** | `ADMIN` | `Genel Merkez` (`GENEL`) | Tüm Türkiye kayıtları | Tümü (`1001`–`1006`) | Açık |
| **`bolge.icanadolu`** | `GENERAL_USER` | `İç Anadolu Bölgesi` (`BOLGE`) | Ankara + Konya + alt Müdürlükler | Tümü (`1001`–`1006`) | Kapalı |
| **`il.ankara`** | `NORMAL_USER` | `Ankara İli` (`IL`) | Ankara + Çankaya + Keçiören | `1001, 1003, 1005, 1006` | Kapalı |
| **`mud.cankaya`** | `NORMAL_USER` | `Çankaya İşletme Müd.` (`MUDURLUK`) | Yalnızca Çankaya | `1001, 1003, 1005, 1006` | Kapalı |
| **`saha.gizli`** | `FIELD_PRIVATE` | `Ankara İli` (`IL`, `CAN_VIEW_ALL_IN_SCOPE=0`) | **Yalnızca kendi kayıtları** | `1001, 1003, 1005, 1006` | Kapalı |
| **`denetci.marmara`** | `AUDITOR` | `Marmara Bölgesi` (`BOLGE`) | İstanbul + Bursa + alt Müdürlükler | Denetim & Bilgi (`1002, 1003, 1004, 1006`) | Açık |
| **`mud.kadikoy`** | `NORMAL_USER` | `Kadıköy İşletme Müd.` (`MUDURLUK`) | Yalnızca Kadıköy | `1001, 1003, 1005, 1006` | Kapalı |

---

## 4. .NET 10 Oracle REST API (`/backend/InfoTrack.Api`)

| Metot & Yol | İşlev ve Mantık Akışı |
|---|---|
| `GET /health` | Servis sağlık durumu, aktif depo modu (`oracle` / `in-memory-test`) ve `authEnabled` bilgisini döner. |
| `GET /api/v1/auth/status` | Kimlik doğrulamanın açık/kapalı olduğunu ve oturum süresini (16 saat) bildirir. |
| `POST /api/v1/auth/login` | **1. Adım**: LDAP bind doğrular, 6 haneli SMS OTP üretir ve `IT_SMS_OTP` tablosuna yazar. |
| `POST /api/v1/auth/verify-sms` | **2. Adım**: OTP doğrular, `IT_AUTH_SESSION` açar ve 16 saatlik HS256 JWT döner. |
| `GET /api/v1/bootstrap?username=` | Mobil uygulamanın yerel önbelleğini besler: `dropdownItems`, `config` (`TypedAppConfigDto`), `taskTypes`, kullanıcı rolüne göre filtrelenmiş `tasks` (sıralı `fields` ile) ve `userAccess` (rol + `CONNECT BY` konum kapsamı). |
| `POST /api/v1/records` & `/records/batch` | Tekil/toplu kayıt + fotoğraf üstverileri + normalize `IT_FIELD_RECORD_VALUE` satırlarını `RECORD_GUID` üzerinden idempotent `MERGE` ile kaydeder. |
| `GET /api/v1/records/nearby?lat=&lon=&radiusMeters=&limit=` | `IS_DELETED = 0` kayıtlarını `MAP_NEARBY_RADIUS_METERS` yarıçapı, kullanıcının rolü (`CAN_VIEW_ALL_IN_SCOPE`), konum kapsamı (`GENEL`/`BOLGE`/`IL`/`MUDURLUK` alt ağacı) ve görev yetkilerine göre filtreleyerek döner. |
| `DELETE /api/v1/records/{recordGuid}` | **Sahiplik Kontrollü Soft-Delete**: Yalnızca kaydı oluşturan kullanıcı (aksi halde `403 Forbidden`) kaydı ve bağlı fotoğrafları `IS_DELETED = 1` olarak işaretler. |
| `POST /api/v1/telemetry/batch` | GZIP sıkıştırmalı (`Content-Encoding: gzip`) 3 katmanlı mobil telemetri (`ANDROID` / `IOS`) kayıtlarını `IT_SYSTEM_LOG` tablosuna yazar. |

---

## 5. React Native + Expo Uygulaması (`/mobile`) — Android & iOS (Telefon & Tablet)

### Uyarlanabilir Arayüz (Telefon & Tablet)
- **Telefonlar (Dikey ve Yatay — `shortestSide < 600dp`)**: Alt gezinme çubuğu (`Harita` | `Ayarlar`, debug yetkisi varsa `Harita` | `GNSS` | `Ağ` | `Ayarlar`) ve alttan yukarı açılan yarı saydam katmanlı paneller.
- **Tabletler (`shortestSide >= 600dp`, iPad / Android Tablet)**: Sol gezinme rayı (geniş yatay ekranlarda etiketli geniş ray) ve haritanın sağında yüzen 420dp paneller.
- **Başlangıç İzin Akışı (`AppContext.tsx`)**: İlk açılışta eksik olan **Konum**, **Kamera** ve **Galeri (SIZ albümü)** izinlerini sırayla ister; konum izni verilir verilmez takip başlar.

### Birleşik `Harita` Sekmesi (`FieldCaptureScreen.tsx` & `CaptureLocationMap.tsx`)
| UI Elemanı / Özellik | Davranış |
|---|---|
| **Üst Bildirim ve İlerleme Çubuğu** | Üst başlığın hemen altında yer alır (alt butonları asla kapatmaz). Aktarım/sorgulama sırasında canlı ilerleme metni + spinner gösterir; dokunulduğunda **son 10 dakikalık bildirim geçmişini** zaman damgasıyla açar. Tüm ağ/sunucu hataları kullanıcı dostu Türkçe mesajlara çevrilir. |
| **Tam Ekran Altlık Harita & Sağ Üst Kontroller** | OpenStreetMap (çevrimdışı koordinat ızgarası yedekli). Canlı mavi GPS imleci özel `liveGpsTopPane` (`zIndex: 750`) katmanında her zaman tüm pinlerin **en üstünde** görünür. `+` / `−` / `⌖` yakınlaştırma butonları yalnızca haritanın **sağ üst** köşesindedir. Leaflet/OSM bağlantıları harita içinde değil cihazın varsayılan tarayıcısında açılır. |
| **Sol Üst Katman Anahtarları** | Canlı koordinat rozeti + tek dokunuşla açılıp kapanabilen harita katmanları: **`Konumum`** (Mavi), **`Benim`** (Turkuaz — kendi DB kayıtları), **`Diğer DB`** (Mor — diğer kullanıcıların DB kayıtları), **`Bekleyen`** (Sarı — yerel bekleyen kayıtlar). |
| **Sağ Alt `+ Ekle` & `Bilgi Getir` / `Listele`** | **`+ Ekle`** kayıt panelini açar (klavye açıldığında panel otomatik genişler ve kaydırma alanı klavye yüksekliği kadar boşluk bırakır, metin kutuları klavye arkasında kalmaz). Başlangıçta hiç kayıt yokken altında **`Bilgi Getir`** butonu görünür (manuel DB çekimi). Kayıt yüklendiğinde buton **`Listele (N)`** olur. |
| **Görev Seçici (Hatırlama Özellikli)** | `Ekle` panelinin en üstünde aktif görev (`İş Emri` / `Bilgi` / `Periyodik Denetim` / `Planlı Bakım` rozeti, `Min N Foto` rozeti ve **Değiştir** butonu) yer alır. Son seçilen görev cihazda saklanır; aynı türde art arda hızlı kayıt alınabilir. |
| **Esnek Form + Her Zaman Açık Fotoğraf & Notlar** | 1) **Saha Fotoğrafları** (görevin `minPhotoCount` kuralını uygular, varsayılan `1`, `0` ile isteğe bağlı yapılabilir), 2) **Dinamik Görev Alanları** (`DynamicTaskForm` — DB sırasına göre 8 alan türü + koşullu alanlar + `IS_REQUIRED` kontrolü), 3) **Notlar** (her zaman görünür; `showAmountCost = true` ise Miktar/Maliyet ile birlikte). Konumlar OGC **WKT** (`POINT (lon lat)`) + `GEOMETRY_TYPE` olarak kaydedilir. |
| **Birleşik Kompakt `Listele` & Satır İçi Detay** | Ayrı bir detay penceresi yoktur. Haritadaki bir noktaya tıklandığında veya `Listele` içindeki kompakt karta (sol: fotoğraf küçük resmi, sağ: çok satırlı başlık ve özet bilgi) dokunulduğunda harita o noktaya odaklanır ve kartın altında **satır içi detay** (notlar, tüm dinamik form değerleri, WKT konum, galeri ve yalnızca oluşturan için `Kaydı Sil`) açılır. |

### `Ayarlar`, `GNSS` ve `Ağ` Sekmeleri
- **Ayarlar (`SettingsScreen.tsx`)**: Tema modu (`Sistem` / `Açık` / `Koyu`), 5 renk paleti (`Okyanus`, `Zümrüt`, `Kehribar`, `Yakut`, `Mor`), Oracle API adresi + **Ayarları Çek**, fotoğraf kalitesi, aktif **Rol / Konum Kapsamı** ve atanan görev sayısı, `Yakın DB Kayıt Yarıçapı`, eski fotoğraf temizliği ve 2 adımlı **LDAP + SMS OTP** girişi.
- **GNSS (`LocationScreen.tsx`) & Ağ (`NetworkScreen.tsx`)**: Yalnızca `showDebugTabs = true` iken görünür. iOS'ta CoreLocation ham uydu listesini (C/N0) paylaşmadığı için çapraz platform konum/doğruluk metrikleri ve bilgilendirici platform notu gösterilir.

---

## 6. Derleme ve Çalıştırma Komutları

### Ön Gereksinimler
- **Node.js 22+** (Expo SDK 58 / React Native 0.88 için önerilir: `nvm install 22 && nvm use 22`; `build_rn_android.sh` scripti Node 20 üzerinde de uyumluluk katmanı ile çalışır).
- **.NET 10 SDK** (Backend API için).
- **Android SDK** (`mobile/android/local.properties` içinde `sdk.dir` tanımlı).

### 1. .NET 10 Backend API Çalıştırma
```bash
cd backend/InfoTrack.Api
dotnet build -c Release
dotnet run
```
*(Aynı Wi-Fi'deki telefon/tabletten erişim için güvenlik duvarında `5000/tcp` portunu açın ve uygulamada **Ayarlar** ekranından `http://<PC-WIFI-IP>:5000` adresini girip **Ayarları Çek** butonuna basın.)*

### 2. React Native Geliştirme Sunucusu (Android & iOS)
```bash
cd mobile
npm start          # Metro / Expo geliştirme sunucusu
npm run android    # Bağlı Android cihaz veya emülatörde çalıştır
npm run ios        # macOS üzerinde iOS Simulator'da çalıştır
```

### 3. Android APK Derleme (Otomatik Sürüm Artırmalı — `mobile/android/version.properties`)
Her APK derlemesinde `VERSION_PATCH` ve `VERSION_CODE` otomatik **+1** artar ve dosya `SIZ-v<MAJOR>.<MINOR>.<PATCH>-<debug|release>.apk` olarak adlandırılır.

```bash
# Kök dizinden:
./scripts/build_rn_android.sh release   # Bağımsız (standalone, Metro gerektirmez) Release APK
./scripts/build_rn_android.sh debug     # Metro bağlantılı Debug APK
./scripts/build_rn_android.sh both      # Her ikisi aynı sürüm numarasıyla

# Veya mobile/ dizininden:
cd mobile
npm run apk:release
npm run apk:debug
npm run apk:both
```

**Çıktı APK Yolları:**
- Release (bağımsız kurulum için önerilen): `mobile/android/app/build/outputs/apk/release/SIZ-v<MAJOR>.<MINOR>.<PATCH>-release.apk`
- Debug (canlı Metro geliştirme): `mobile/android/app/build/outputs/apk/debug/SIZ-v<MAJOR>.<MINOR>.<PATCH>-debug.apk`

#### Üretim Release APK İmzalamak İçin
1. `mobile/android/` içine imza anahtarınızı (`siz-release.jks`) yerleştirin ve `mobile/android/keystore.properties` dosyasını oluşturun *(Git'e eklemeyin)*:
   ```properties
   storeFile=siz-release.jks
   storePassword=SIFRENIZ
   keyAlias=siz
   keyPassword=SIFRENIZ
   ```
   Bu dosya mevcut olduğunda `./scripts/build_rn_android.sh release` otomatik olarak üretim anahtarınızla imzalar; dosya yoksa yerel testler için debug anahtarıyla imzalar.
2. **Üretim HTTPS Güvenliği:** Yerel Wi-Fi HTTP testleri için [AndroidManifest.xml](file:///home/neshe/Documents/info_track_app_rn/mobile/android/app/src/main/AndroidManifest.xml) içinde `android:usesCleartextTraffic="true"` açıktır; mağaza/üretim yayınından önce HTTPS'e geçip `false` yapın.

#### Sorun Giderme: Gradle Daemon Çökmesi veya `0% INITIALIZING` Takılması
Uzun süre çalışan bir Gradle 9.4.1 daemon'ı JVM çökmesi (`Gradle build daemon disappeared unexpectedly` / `hs_err_pid*.log`) yaşadığında arka planda takılı kalan daemon `~/.gradle/caches` kilidini tutabilir ve sonraki derlemeler `0% INITIALIZING` adımında bekleyebilir.
- `mobile/android/gradle.properties` içinde bellek sınırı `-Xmx4096m -XX:MaxMetaspaceSize=1024m` olarak artırılmıştır.
- Takılma yaşandığında eski daemon'ları temizleyip derlemeyi yeniden başlatın:
  ```bash
  cd mobile
  ./android/gradlew -p ./android --stop
  # --stop yanıt vermezse:
  pkill -f GradleDaemon
  npm run apk:release
  ```

### 4. iOS Derleme ve Gerçek iPhone'da Test Etme

iOS `.ipa` derlemesi Apple tarafından yalnızca **macOS + Xcode** üzerinde desteklenir. Linux/Windows kullanıyorsanız **Expo Go** (anında test) veya **EAS Build** (bulut macOS derlemesi) ile Mac olmadan iPhone'da test edebilirsiniz.

#### Yöntem A — En Hızlı Test (Mac Gerekmez, Apple Developer Hesabı Gerekmez): Expo Go
1. iPhone'a App Store'dan **Expo Go** uygulamasını yükleyin (iPhone ve geliştirme bilgisayarı aynı Wi-Fi ağında olmalıdır).
2. Bilgisayarda Node 22+ ile Metro sunucusunu başlatın:
   ```bash
   nvm use 22
   cd mobile
   npm start
   ```
3. iPhone kamerasıyla terminaldeki QR kodu okutup **Expo Go** içinde açın.
4. Uygulamada **Ayarlar → Oracle REST API** alanına `http://<PC-WIFI-IP>:5000` yazıp **Ayarları Çek**'e dokunun.

#### Yöntem B — Bağımsız `.ipa` Derleme ve iPhone'a Yükleme (Linux/Windows'tan — EAS Build)
> **Gereksinimler:** Ücretsiz [Expo hesabı](https://expo.dev) ve ücretli **Apple Developer Program** hesabı ($99/yıl — gerçek iPhone'a imzalı Ad-Hoc veya TestFlight kurulumu için Apple zorunlu tutar).

1. EAS CLI kurun ve giriş yapın:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. `mobile/` içinde EAS yapılandırmasını oluşturun (`eas.json`):
   ```bash
   cd mobile
   eas build:configure
   ```
   Örnek `mobile/eas.json`:
   ```json
   {
     "build": {
       "preview": {
         "distribution": "internal",
         "ios": { "simulator": false }
       },
       "production": {
         "ios": { "simulator": false }
       }
     }
   }
   ```
3. **Ad-Hoc (doğrudan iPhone'a QR ile kurulum):**
   ```bash
   eas device:create                      # iPhone UDID kaydı (telefonla QR okutulur)
   eas build -p ios --profile preview     # Bulutta imzalı .ipa üretir
   ```
   Derleme bitince Expo'nun verdiği QR kodu iPhone ile okutup uygulamayı doğrudan kurabilirsiniz.
4. **TestFlight (ekip içi dağıtım):**
   ```bash
   eas build -p ios --profile production
   eas submit -p ios                      # App Store Connect -> TestFlight'a gönderir
   ```

#### Yöntem C — macOS + Xcode Üzerinde Yerel Derleme (USB ile Doğrudan iPhone'a)
> **Gereksinimler:** macOS, **Xcode**, **CocoaPods** (`sudo gem install cocoapods`) ve ücretsiz Apple ID (7 günlük kişisel imza) veya Apple Developer hesabı.

1. `mobile/ios/` yerel Xcode projesini oluşturun ve CocoaPods bağımlılıklarını kurun:
   ```bash
   cd mobile
   npx expo prebuild --platform ios
   cd ios && pod install && cd ..
   ```
2. **USB bağlı iPhone'da doğrudan çalıştırma:**
   - iPhone'da **Ayarlar → Gizlilik ve Güvenlik → Geliştirici Modu (Developer Mode)** seçeneğini açın.
   - `mobile/ios/SZ.xcworkspace` (veya `.xcworkspace`) dosyasını **Xcode** ile açın → **Signing & Capabilities** sekmesinde **Team** (Apple ID) seçin ve benzersiz bir **Bundle Identifier** doğrulayın (`com.androsensor.siz`).
   - Xcode üst çubuğundan bağlı iPhone'u seçip **Run (▶)** veya terminalden:
     ```bash
     npx expo run:ios --device --configuration Release
     ```
   - İlk kurulumda iPhone'da **Ayarlar → Genel → VPN ve Aygıt Yönetimi** altından geliştirici sertifikasına güvenin.
3. **Not:** Yerel Wi-Fi HTTP testi için [app.json](file:///home/neshe/Documents/info_track_app_rn/mobile/app.json) içinde `NSAppTransportSecurity.NSAllowsArbitraryLoads = true` tanımlıdır; App Store yayını öncesi HTTPS'e geçip bu ayarı kaldırın.

---

> **Not (`/android` Klasörü):** Kök dizindeki `android/` klasörü orijinal Kotlin (Jetpack Compose) referans uygulamasını içerir ve yalnızca karşılaştırma/arşiv amacıyla korunmaktadır; aktif geliştirme `mobile/` altında sürdürülmektedir.

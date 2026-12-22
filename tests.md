# SİZ (Sahanın İzi) — Full System Test Scenarios & Checkpoints

Bu doküman; **Oracle DB (`SIZ_*` / `PKG_SIZ`)**, **`.NET 10` Backend API**, **Active Directory (`ldapcheckservice` + OpenIddict OAuth 2.0 + PKCE)**, **Rol & Yetki Matrisi**, **Fotoğraf Yükleme/İndirme (`cbsUploadAPI`)**, **Admin Web Studio (`/admin/`)** ve **React Native Mobil Uygulama (Android & iOS, Telefon & Tablet)** için uçtan uca test senaryolarını ve doğrulama kontrol noktalarını içerir.

---

## 0. Ön Hazırlık ve Test Ortamı Kontrol Noktaları

- [ ] **Oracle DB Kurulumu (Tek Seferde Final Kurulum veya Artımlı Yükseltme)**:
  - Sıfırdan (tek dosya): `DEFINE SIZ_SCHEMA = APP_USER` → `@database/00_deploy_final_schema.sql` hatasız tamamlandı.
  - Mevcut `IT_*` DB yükseltme: `21_migration_rename_it_to_siz_and_users.sql` → `03_views.sql` → `19_migration_geojson_status_version.sql` → `20_migration_openiddict_and_security.sql` hatasız tamamlandı.
- [ ] **Backend API Derleme & Başlatma**:
  - `backend/InfoTrack.Api/.env` dosyası `.env.example` şablonundan oluşturuldu.
  - `dotnet build backend/InfoTrack.Api/InfoTrack.Api.csproj -c Release` → **0 hata**.
  - `cd backend/InfoTrack.Api && dotnet run` → `http://0.0.0.0:5000` dinliyor.
- [ ] **Mobil Derleme & Tip Kontrolü**:
  - `cd mobile && npx tsc --noEmit` → **0 hata**.
  - Test APK: `cd mobile && npm run apk:release` (veya üretim testi için `EXPO_PUBLIC_API_URL=https://... EXPO_PUBLIC_AUTH_ENABLED=true npm run apk:release`).
- [ ] **Test Kullanıcıları Hazır**:
  - Kurumsal Siciller: `184575` (`ADMIN`, Genel Merkez), `184844` (`GENERAL_USER`, Genel Merkez), `062850` (`NORMAL_USER`, Ankara İli).
  - Test Personaları: `TEST_USER` (`ADMIN`), `bolge.icanadolu` (`GENERAL_USER`, Bölge), `il.ankara` (`NORMAL_USER`, İl), `mud.cankaya` (`NORMAL_USER`, Müdürlük), `saha.gizli` (`FIELD_PRIVATE`), `denetci.marmara` (`AUDITOR`, Marmara).

---

## 1. Veritabanı (Oracle `SIZ_*` & `PKG_SIZ`) Test Senaryoları

### DB-01: Şema Parametresi & Tablo Adlandırma
```sql
SELECT table_name FROM all_tables
WHERE owner = UPPER('&SIZ_SCHEMA') AND table_name LIKE 'SIZ_%'
ORDER BY table_name;
```
- [ ] Tüm 17 iş tablosu (`SIZ_APP_CONFIG`, `SIZ_AUTH_SESSION`, `SIZ_DROPDOWN_ITEM`, `SIZ_FIELD_PHOTO`, `SIZ_FIELD_RECORD`, `SIZ_FIELD_RECORD_VALUE`, `SIZ_ORG_UNIT`, `SIZ_RECORD_STATUS`, `SIZ_ROLE`, `SIZ_SMS_OTP`, `SIZ_SYSTEM_LOG`, `SIZ_TASK_DEFINITION`, `SIZ_TASK_FIELD`, `SIZ_TASK_ROLE_ACCESS`, `SIZ_TASK_TYPE`, `SIZ_USER_CONFIG`, `SIZ_USER_ROLE_SCOPE`) mevcut.
- [ ] 4 OpenIddict tablosu (`SIZ_OPENIDDICT_APPLICATIONS`, `SIZ_OPENIDDICT_AUTHORIZATIONS`, `SIZ_OPENIDDICT_SCOPES`, `SIZ_OPENIDDICT_TOKENS`) mevcut.
- [ ] `VW_SIZ_FIELD_RECORDS_DETAIL` görünümü ve `PKG_SIZ` paketi `VALID` durumda (`SELECT object_name, status FROM all_objects WHERE owner = UPPER('&SIZ_SCHEMA') AND object_name IN ('PKG_SIZ','VW_SIZ_FIELD_RECORDS_DETAIL')`).

### DB-02: `SIZ_APP_CONFIG` Kritik Anahtarlar
```sql
SELECT CONFIG_KEY, CONFIG_VALUE, VALUE_TYPE, CATEGORY
FROM SIZ_APP_CONFIG
WHERE CONFIG_KEY IN (
  'AUTH_SINGLE_ACTIVE_DEVICE','AUTH_ACCESS_TOKEN_MINUTES','AUTH_REFRESH_TOKEN_HOURS',
  'MAP_NEARBY_RADIUS_METERS','MAP_NEARBY_DAYS_WINDOW','FILE_UPLOAD_ENABLED','PHOTO_MAX_UPLOAD_MB',
  'APP_MIN_REQUIRED_VERSION','APP_FORCE_UPDATE','APP_UPDATE_URL','SHOW_DEBUG_TABS'
)
ORDER BY CONFIG_KEY;
```
- [ ] Tüm anahtarlar mevcut, `VALUE_TYPE` yalnızca `INT`, `DECIMAL`, `BOOL`, `STRING` değerlerini içeriyor ve `CONFIG_VALUE` hiçbir satırda `NULL` değil (`APP_UPDATE_URL` boşken `'NONE'`).

### DB-03: GeoJSON & Kayıt Durumları (`SIZ_RECORD_STATUS`)
- [ ] `SIZ_RECORD_STATUS` içinde `ACIK` (`INCLUDE_IN_MOBILE_SYNC=1`), `ISLEMDE` (`1`), `TAMAMLANDI` (`1`), `IPTAL` (`0`) mevcut.
- [ ] `SIZ_FIELD_RECORD.GEOMETRY_WKT` kolonu RFC 7946 GeoJSON formatında saklanıyor (`{"type":"Point","coordinates":[lon,lat]}` — önce boylam, sonra enlem).

### DB-04: Backend Farklı Şema Desteği (`Database:SchemaName`)
- [ ] `Database__SchemaName=HEDEF_SEMA` verildiğinde API bağlantıları `ALTER SESSION SET CURRENT_SCHEMA = HEDEF_SEMA` çalıştırıyor ve `OpenIddictDbContext` aynı şemaya yazıyor.

---

## 2. Kimlik Doğrulama (OAuth 2.0 + PKCE + `ldapcheckservice`) Test Senaryoları

### AUTH-01: Test Modu (`Auth:Enabled = false`)
- [ ] Uygulama açıldığında `LoginScreen` şifresiz kullanıcı adı + hızlı test kullanıcı çipleri + collapsible **Sunucu URL** kutusunu gösterir.
- [ ] `184575` veya `il.ankara` ile giriş yapıldığında `X-Test-Username` başlığıyla bootstrap çekilir ve ilgili rol/yetkiler yüklenir.

### AUTH-02: `ldapcheckservice` Bağlantı Kontrolü (`Auth:Ldap:Provider = "HttpCheckService"`)
```bash
curl http://localhost:5000/api/v1/auth/ldap-status
```
- [ ] `{"provider":"HttpCheckService","isUp":true,"response":"\"Service is up!\""}` döner.

### AUTH-03: Başarılı OAuth 2.0 + PKCE Girişi (`Auth:Enabled = true`)
- [ ] `LoginScreen` şifre alanı ve sunucu URL kutusunu **göstermez**; **Active Directory ile Giriş Yap (OAuth 2.0 + PKCE)** butonunu gösterir.
- [ ] Butona basıldığında işletim sistemi tarayıcısı (Chrome Custom Tabs / Safari `ASWebAuthenticationSession`) `GET /connect/authorize?...&code_challenge=...&code_challenge_method=S256&device_id=...` adresini açar.
- [ ] Markalı **SİZ — Sahanın İzi** HTML giriş formu görünür.
- [ ] Geçerli sicil (`184575`) ve AD şifresi girildiğinde:
  - API `POST /api/CheckUser` ucuna Base64 şifre + Basic Auth ile istek atar.
  - Tarayıcı `siz://callback?code=...&state=...` ile uygulamaya geri döner.
  - Uygulama `POST /connect/token` (`code` + `code_verifier`) ile `access_token` + `refresh_token` alır ve `expo-secure-store`'a kaydeder.
- [ ] **DB Doğrulama**:
  - `SIZ_AUTH_SESSION` tablosunda `USERNAME = '184575'`, `DEVICE_ID`, `IS_REVOKED = 0` satırı oluştu.
  - `SIZ_OPENIDDICT_TOKENS` tablosunda token kayıtları oluştu.
  - `SIZ_SYSTEM_LOG` tablosunda `CATEGORY = 'AUTH_SUCCESS'`, `EVENT_NAME = 'LDAP_LOGIN_SUCCESS'` satırı oluştu (şifre loglanmadı).

### AUTH-04: Hatalı Giriş & Audit Log
- [ ] Yanlış sicil veya şifre girildiğinde tarayıcıda yalnızca genel Türkçe mesaj (`"Sicil veya şifre hatalı."`) görünür — ham AD `COMException` metni **sızdırılmaz**.
- [ ] `SIZ_SYSTEM_LOG` tablosunda `LOG_LEVEL = 'WARN'`, `CATEGORY = 'AUTH_FAILED'`, `EVENT_NAME = 'LDAP_LOGIN_FAILED'`, `USERNAME`, `DEVICE_ID`, `remoteIp` kaydedildi (şifre yok).

### AUTH-05: Tek Aktif Cihaz Politikası (`AUTH_SINGLE_ACTIVE_DEVICE = 'true'`)
- [ ] **Cihaz A**'da `184575` ile giriş yapın.
- [ ] **Cihaz B**'de aynı sicil (`184575`) ile giriş yapın.
- [ ] **DB Doğrulama**: Cihaz A'nın `SIZ_AUTH_SESSION` satırı `IS_REVOKED = 1`, `REVOKED_AT` dolu; eski `SIZ_OPENIDDICT_TOKENS` satırları `revoked`.
- [ ] **Cihaz A**'da access token yenileme tetiklendiğinde `/connect/token` `invalid_grant` döner, Cihaz A'nın oturumu temizlenir ve tekrar giriş ekranına düşer.

### AUTH-06: Çevrimdışı (Offline) Token Süresi Dolumu & Yeniden Açma
- [ ] Giriş yapıldıktan sonra cihazı **Uçak Moduna** alın.
- [ ] 30 dk `access_token` süresi dolduktan sonra (test için `AUTH_ACCESS_TOKEN_MINUTES = '5'` yapıp 5 dk bekleyebilirsiniz):
  - **Açıkken çevrimdışı**: Yeni kayıt + fotoğraf eklenebilir, `PENDING` olarak şifreli SQLite'a yazılır, kullanıcı login ekranına atılmaz.
  - **Tamamen kapatıp çevrimdışı yeniden açma**: `refreshAccessToken` → `OFFLINE_ERROR` döner; `expo-secure-store` **silinmez**, uygulama çevrimdışı mod bildirimiyle açılır ve saha kaydı alınmaya devam edilir.
  - **İnternet açıldığında**: Senkronizasyon tetiklendiğinde `refresh_token` ile sessizce yeni `access_token` alınır ve bekleyen kayıtlar otomatik aktarılır.

### AUTH-07: Dinamik Oracle Token Süreleri (Restart Gerektirmez)
- [ ] Oracle'da `UPDATE SIZ_APP_CONFIG SET CONFIG_VALUE = '10' WHERE CONFIG_KEY = 'AUTH_ACCESS_TOKEN_MINUTES'; COMMIT;` çalıştırın (API'yi yeniden başlatmayın).
- [ ] Yeni giriş veya token yenileme yanıtındaki `expires_in` değerinin `600` (10 dk) olduğunu doğrulayın.

### AUTH-08: Rate Limiting & Çıkış (Logout)
- [ ] `/connect/authorize` ucuna 1 dakika içinde 11 kez `POST` atıldığında 11. istek **`429 Too Many Requests`** döner.
- [ ] Uygulamada SİZ logosuna dokunup **Çıkış Yap** seçildiğinde:
  - Bekleyen (`PENDING`) kayıt varsa Türkçe uyarı gösterilir.
  - Onaylandığında `POST /api/v1/auth/logout` çağrılır, sunucu token'ları + `SIZ_AUTH_SESSION` iptal edilir ve `expo-secure-store` temizlenir.

### AUTH-09: Kullanıcı Aktif / Pasif & Allowlist (`AUTH_REQUIRE_REGISTERED_USER = 'true'`)
- [ ] **Kayıtsız AD kullanıcısı engeli**: AD şifresi doğru olsa bile `SIZ_USER_ROLE_SCOPE` tablosunda aktif kaydı olmayan bir sicil giriş yapmaya çalıştığında `"Bu sicil için SİZ uygulama erişim yetkisi tanımlı değil..."` hatası döner ve `SIZ_SYSTEM_LOG` içine `USER_PASSIVE_OR_UNREGISTERED` (`WARN`) yazılır.
- [ ] **Pasif kullanıcı anında iptal**: `184844` aktif oturumdayken Admin Studio (`/admin/` → Birimler & Kullanıcılar → **Pasif Yap**) üzerinden `IS_ACTIVE = 0` yapıldığında:
  - Kullanıcının tüm `SIZ_OPENIDDICT_TOKENS` ve `SIZ_AUTH_SESSION` kayıtları anında iptal edilir.
  - Yeni giriş denemesi `"SİZ hesabınız pasif durumdadır..."` ile reddedilir; mevcut cihazdaki sonraki refresh isteği `invalid_grant` alır.
  - Tekrar **Aktif Yap** seçildiğinde giriş yeniden açılır.

---

## 3. Rol, Hiyerarşi Kapsamı ve Kullanıcı Yetkileri Matrisi

Aşağıdaki her kullanıcıyla giriş yapıp (test modunda hızlı geçişle veya AD ile) beklenen davranışı doğrulayın:

| Kullanıcı | Rol | Birim Kapsamı | Başkalarının Kayıtlarını Görür mü? | Silme Yetkisi | `Kayıt Durumu` Değiştirme | Debug / Admin API |
|---|---|---|---|---|---|---|
| `184575` / `TEST_USER` | `ADMIN` | Genel Merkez (`GENEL`) | Evet (tüm birimler) | Kapsam içi tüm kayıtlar | **Düzenlenebilir** | Açık (`200 OK`) |
| `184844` | `GENERAL_USER` | Genel Merkez (`GENEL`) | Evet (tüm birimler) | Yalnızca kendi kayıtları | Salt Okunur | Kapalı (`403`) |
| `bolge.icanadolu` | `GENERAL_USER` | İç Anadolu Bölgesi (`BOLGE`) | Evet (Bölge + Ankara + Çankaya) | Yalnızca kendi kayıtları | Salt Okunur | Kapalı (`403`) |
| `062850` / `il.ankara` | `NORMAL_USER` | Ankara İli (`IL`) | Evet (Ankara + Çankaya; İstanbul/Genel **hariç**) | Yalnızca kendi kayıtları | Salt Okunur | Kapalı (`403`) |
| `mud.cankaya` | `NORMAL_USER` | Çankaya Müd. (`MUDURLUK`) | Evet (yalnızca Çankaya) | Yalnızca kendi kayıtları | Salt Okunur | Kapalı (`403`) |
| `saha.gizli` | `FIELD_PRIVATE` | Ankara İli | **Hayır** (yalnızca kendi kayıtları) | Yalnızca kendi kayıtları | Salt Okunur | Kapalı (`403`) |
| `denetci.marmara` | `AUDITOR` | Marmara Bölgesi (`BOLGE`) | Evet (Marmara + İstanbul + Kadıköy, yalnızca yetkili görevler) | Yalnızca kendi kayıtları | Salt Okunur | Debug açık, Admin API `403` |

### ROLE-01: Çapraz Kullanıcı Yerel SQLite İzolasyonu
- [ ] `il.ankara` ile çevrimdışı (`PENDING`) bir kayıt oluşturun (senkronize etmeden).
- [ ] `saha.gizli` kullanıcısına geçin.
- [ ] `saha.gizli` haritada ve `Listele` ekranında `il.ankara`'nın yerel kaydını **görmez**; `Aktar` tuşuna bassa bile `il.ankara`'nın kaydı `saha.gizli` adına sunucuya **gönderilmez**.

### ROLE-02: Görev Erişim Kısıtı (`SIZ_TASK_ROLE_ACCESS`)
- [ ] `062850` (`NORMAL_USER`) `Ekle` ekranında `1002` (Saha Dolabı Denetimi) ve `1004` (Kablo Hattı Güvenlik Denetimi) görevlerini **görmez**; `1001`, `1003`, `1005`, `1006` görevlerini görür.
- [ ] `denetci.marmara` (`AUDITOR`) yalnızca denetim ve bilgi görevlerini (`1002`, `1003`, `1004`, `1006`) görür.

### ROLE-03: Silme & Durum Değiştirme Kısıtları
- [ ] `il.ankara`, `mud.cankaya`'nın kaydını açtığında **Sil** butonu **pasiftir** (tıklanamaz). Aynı istek `DELETE /api/v1/records/{guid}` ile manuel atılırsa API **`403 Forbidden`** döner.
- [ ] `184575` (`ADMIN`) bir kaydın durumunu `Kayıt Durumu` açılır listesinden `IPTAL` yaptığında API `200 OK` döner; ardından `Bilgi Getir` yapıldığında (`INCLUDE_IN_MOBILE_SYNC = 0` olduğu için) kayıt mobil harita/listeden kalkar.
- [ ] `062850` aynı kaydı açtığında `Kayıt Durumu` kilitli (salt okunur) görünür; manuel `PATCH /api/v1/records/{guid}/status` isteği API'den **`403 Forbidden`** alır.

---

## 4. Backend API & Fotoğraf Yükleme / Talep Bazlı İndirme (`cbsUploadAPI`)

### API-01: Sağlık & Veri Doğrulama Limitleri
- [ ] `GET /health` → `200 OK`, `"mode": "oracle"`, `"authEnabled": true/false`.
- [ ] `POST /api/v1/records` içine `latitude: 95` veya `longitude: 200` gönderildiğinde → **`400 Bad Request`**.
- [ ] `POST /api/v1/records/batch` içine 51 kayıt gönderildiğinde → **`400 Bad Request`** (maks 50).
- [ ] `POST /api/v1/telemetry/batch` içine 201 log gönderildiğinde → **`400 Bad Request`** (maks 200).
- [ ] `GET /api/v1/records/nearby`: Yalnızca `MAP_NEARBY_RADIUS_METERS` yarıçapı, `MAP_NEARBY_DAYS_WINDOW` son N gün ve `INCLUDE_IN_MOBILE_SYNC = 1` koşullarını sağlayan kayıtlar döner; **hiçbir fotoğraf byte'ı dönmez**.

### PHOTO-01: `cbsUploadAPI` Sağlık Kontrolü
```bash
curl http://localhost:5000/api/v1/photos/service-status
```
- [ ] `isUp: true` ve `cbsUploadAPI/ServiceIsUp` yanıtı döner.

### PHOTO-02: Güvenli Fotoğraf Yükleme Doğrulamaları (`POST /api/v1/photos/upload`)
- [ ] **Sahte dosya reddi**: Bir `.txt` dosyasının adını `fake.jpg` yapıp gönderin → **`400 Bad Request`** (`"Desteklenmeyen dosya imzası..."`).
- [ ] **Boyut limiti reddi**: `MaxUploadMb` (varsayılan 10 MB) üzeri dosya gönderin → **`400 Bad Request`**.
- [ ] **SHA-256 uyuşmazlığı**: Yanlış `sha256` parametresiyle geçerli JPEG gönderin → **`400 Bad Request`**.
- [ ] **Geçerli JPEG (Local Staging, `FileUpload:Enabled = false`)**:
  - `200 OK` döner, dosya `backend/InfoTrack.Api/App_Data/verified_photos/{photoGuid}.jpg` altına yazılır, `SIZ_FIELD_PHOTO.FILE_SHA256` ve `REMOTE_FILE_URL = 'local-staging://{photoGuid}.jpg'`, `UPLOAD_STATUS = 'UPLOADED'` güncellenir.
- [ ] **Geçerli JPEG (`cbsUploadAPI`, `FileUpload:Enabled = true`)**:
  - `200 OK` döner, `forwardedToExternal: true`, `cbsUploadAPI` altında `siz/{photoGuid}.jpg` oluşur ve `SIZ_FIELD_PHOTO.REMOTE_FILE_URL` bu göreli yolu saklar.
  - `cbsUploadAPI` `code == 100` (HTTP 200 içinde hata) dönerse SİZ API bunu **`502 Bad Gateway`** olarak yakalar ve `UPLOADED` işaretlemez.

### PHOTO-03: Talep Bazlı (Lazy) Fotoğraf İndirme & Disk Önbelleği
- [ ] Yakındaki kayıtlar (`Bilgi Getir`) çekildiğinde ağ trafiğinde `/photos/.../content` isteği **hiç oluşmaz** (5000m yarıçapta toplu indirme yok).
- [ ] Cihazda fotoğrafı olmayan uzak bir kaydı `Listele` içinde genişletin → **`Fotoğrafları İndir (N)`** butonu görünür.
- [ ] Butona dokunun:
  - Önce `GET /api/v1/records/{recordGuid}/photos` (yalnızca o kayıt), sonra her fotoğraf için `GET /api/v1/photos/{photoGuid}/content` çağrılır.
  - SİZ API `cbsUploadAPI/DownloadFileWithUrl?fileUrl=...` (Path A) üzerinden Base64'ü sunucuda çözüp `image/jpeg` akışı döner.
  - Mobil uygulama dosyayı `${cacheDirectory}siz_remote_photos/{photoGuid}.jpg` yoluna indirir, küçük resimleri gösterir ve dokununca tam ekran önizleme açar.
- [ ] Kartı kapatıp tekrar açtığınızda (veya aynı fotoğrafa tekrar baktığınızda) önbellekten anında yüklenir, **yeni ağ isteği atılmaz**.

---

## 5. Mobil UI / UX, Harita, GPS, Form ve Cihaz Güvenliği (Telefon & Tablet)

### UI-01: Açılış, İzinler ve Görünüm
- [ ] İlk kurulum açılışında Kamera, Konum (GPS) ve Galeri izinleri istenir.
- [ ] Açılış (splash) görseli kırpılmadan/zoom olmadan tam ekran (`contain`) görünür.
- [ ] Bildirim çubuğu üst panelin altında görünür, alt butonları (`Ekle`, `Listele`) kapatmaz ve 10 dakikalık geçmiş tutar.
- [ ] Android sistem alt navigasyon çubuğu uygulama butonlarının üstüne binmez (safe-area uyumlu).

### UI-02: Harita & Katmanlar
- [ ] Kullanıcının canlı konum işareti diğer kayıt işaretçilerinin **üstünde** görünür.
- [ ] Sol üstteki katman etiketlerine dokunarak **Konumum**, **Kayıtlarım**, **Diğer Kayıtlar**, **Bekleyen** katmanları açılıp kapatılabilir.
- [ ] Harita zoom (`+`/`-`) butonları sağ üstte durur, logo veya katman butonlarıyla çakışmaz.
- [ ] Harita altındaki Leaflet bağlantısına dokunulduğunda uygulama içinde sayfa açmaz, cihazın varsayılan harici tarayıcısında açar.
- [ ] `Bilgi` görevleri `INFO_CIRCLE` (i), `İş Emri` görevleri `FAULT_WRENCH` ve diğer görevler kendi SVG ikon + rengiyle haritada görünür.
- [ ] Haritada bir kayıt işaretçisine dokunulduğunda `Listele` paneli açılır ve ilgili kayıt kartı doğrudan genişletilir (tek birleşik detay görünümü).

### UI-03: GPS / Konum Servisi
- [ ] Uygulama tamamen kapatılıp yeniden açıldığında konum otomatik başlar (üstteki doğruluk butonuna basmaya gerek kalmaz).
- [ ] Android konum (GPS) servisi kapatıldığında uyarı gösterilir; GPS tekrar açıldığında konum otomatik olarak yeniden yakalanır.
- [ ] Haritada konum elle düzeltildiğinde (`MANUAL_ADJUSTED`) hem orijinal (`ORIG_*`) hem düzeltilmiş konum kaydedilir.

### UI-04: `Ekle` Paneli, Dinamik Formlar & Klavye (Telefon & Tablet)
- [ ] Görev türü başlığı büyük puntoda görünür; `(i)` bilgi ikonuna dokunulunca görev açıklaması/detayı açılır-kapanır.
- [ ] Seçilen son görev türü hatırlanır.
- [ ] Kademeli dropdown (`CASCADING_DROPDOWN`), `TEXT`, `NUMBER`, `DATE`, `DROPDOWN`, `RADIO`, `CHECKBOX`, `TEXTAREA` alanları doğru render edilir; koşullu alanlar (`PARENT_FIELD_ID` + `VISIBLE_WHEN_VALUE`) yalnızca eşleşen değerde görünür.
- [ ] Zorunlu (`IS_REQUIRED = 1`) alan veya `MIN_PHOTO_COUNT` eksikse kaydetme engellenir ve anlaşılır Türkçe uyarı verilir. `1006` (Min 0 Foto) fotoğrafsız kaydedilebilir.
- [ ] Alt alanlara metin yazarken klavye açıldığında odaklanılan kutu otomatik olarak klavyenin üzerine kaydırılır; klavye dışına dokunulduğunda (hem telefon hem yatay tablette) klavye kapanır.
- [ ] **Tablet Yatay Mod**: `Ekle` ve `Listele` panelleri alttan açılır ve panel dışına dokunarak kapanır (telefon ile aynı deneyim).

### UI-05: `Listele` Paneli
- [ ] Üstte kompakt arama/filtre/yenileme çubuğu yer alır, kayıt kartlarına geniş alan kalır.
- [ ] Kartlar yatay kompakt düzendedir (sol tarafta küçük fotoğraf/ikon, sağda çok satırlı başlık, durum rozetleri, tarih/miktar).
- [ ] Genişletilmiş kartta `Kayıt GUID` alanı uzun basarak seçilip kopyalanabilir (kartı kapatmaz).

### UI-06: `Ayarlar` & Uygulama Sürüm Kontrolü
- [ ] `Auth:Enabled = true` iken normal kullanıcılar `Ayarlar` ekranında **Saha GPS/Senkronizasyon Politikaları**, **Oturum Kimlik Doğrulama** ve **REST API** bölümlerini **görmez**; `ADMIN` görür.
- [ ] **Sürüm Uyarısı (`APP_FORCE_UPDATE = false`)**: Oracle'da `APP_MIN_REQUIRED_VERSION = '9.9.9'` yapıp `Tanımları Çek` → uyarı diyaloğu + kalıcı güncelleme bandı görünür, uygulama kullanılabilir.
- [ ] **Zorunlu Güncelleme (`APP_FORCE_UPDATE = true`)**: Uygulama kullanımını engelleyen zorunlu güncelleme ekranı görünür (`APP_UPDATE_URL` doluysa **Güncelle** butonu açılır).

### SEC-01: Cihaz Güvenliği & SQLCipher
- [ ] Release APK'da `android:allowBackup="false"` ve R8 + resource shrinking aktiftir.
- [ ] `siz_field_track.db` dosyası düz metin SQLite okuyucu ile açılmaya çalışıldığında şifreli olduğu için okunamaz (`SQLCipher` AES-256 + `expo-secure-store` 256-bit anahtar).
- [ ] `AsyncStorage` içinde hiçbir `accessToken` veya `refreshToken` tutulmaz (yalnızca `expo-secure-store`).

---

## 6. Admin Web Studio (`/admin/`) Kontrol Noktaları

- [ ] Aynı Wi-Fi ağındaki başka bir cihazdan `http://<API-IP>:5000/admin/` açılır.
- [ ] Her 6 sekmede (Genel Ayarlar, Birimler, Roller, Kullanıcı-Rol Atamaları, Görev Türleri, Görev & Form Tasarımcısı) açıklama kutuları görünür.
- [ ] **Genel Ayarlar**: `AUTH_ACCESS_TOKEN_MINUTES`, `AUTH_REFRESH_TOKEN_HOURS`, `MAP_NEARBY_DAYS_WINDOW`, `APP_MIN_REQUIRED_VERSION` güncellenip kaydedilir.
- [ ] **Görev Türleri**: Renk seçici ve 16 ikonluk seçici çalışır.
- [ ] **Görev & Form Tasarımcısı**: Sürükle-bırak (drag & drop) ile alan sıralaması değiştirilir, yeni dinamik alan eklenir ve kaydedilir; mobil uygulamada `Tanımları Çek` sonrası anında görünür.
- [ ] **Rol-Görev Atamaları**: Seç-taşı (select-move) arayüzü ile bir role görev eklenir/çıkarılır; `Auth:Enabled = true` iken `/api/v1/admin/*` çağrıları `ADMIN` olmayan kullanıcılara `403` döner.

---

## 7. Yayın Öncesi (Release) Son Onay Kontrol Listesi

- [ ] `Auth:Enabled = true`, `Auth:OpenIddict:AllowHttpDev = false`, `Auth:Ldap:Provider = "HttpCheckService"`.
- [ ] `FileUpload:Enabled = true` (API) ve `FILE_UPLOAD_ENABLED = 'true'` (Oracle `SIZ_APP_CONFIG`).
- [ ] `SHOW_DEBUG_TABS = 'false'` (Oracle `SIZ_APP_CONFIG`).
- [ ] Gerçek şifreler yalnızca `.env` veya OS ortam değişkenlerinde; Git deposunda gerçek şifre yok.
- [ ] Android `AndroidManifest.xml` içinden `usesCleartextTraffic="true"` ve iOS `app.json` içinden `NSAllowsArbitraryLoads: true` kaldırıldı, API HTTPS üzerinden sunuluyor.
- [ ] Android release keystore ve iOS Apple Team imzalaması tamamlandı.

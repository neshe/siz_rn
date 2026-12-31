# ROTA — Feature Parity & Architecture Manifest

> **Scope**: This manifest is the canonical design contract for all **current and future tabs, record types, modules, and features** in the ROTA platform (`database/`, `backend/InfoTrack.Auth/`, `backend/InfoTrack.Api/`, `admin-web/`, `mobile/`).
> **Rule**: Every new feature, tab, or record module **MUST** conform to all applicable parity rules below unless the user explicitly specifies an exception.

---

## 1. Corporate RBAC & Organizational Scoping (`APPLICATIONID = 89999`)

All authentication, role, permission, and organizational scope checks MUST operate directly against the corporate Oracle tables:
- `GISMASTER.USER_DEFINITIONS` (`USERNAME`, `NAME`, `SURNAME`, `ACC_STATE`)
- `GISMASTER.CITY_ATTRIBUTES` (`BOLGEID`, `BOLGEADI`, `CITYID`, `CITYNAME`)
- `WEB_REPORT.MUDURLUK_LISTE` (`MUDURLUKID`, `MUDURLUKADI`, `CITYID`)
- `WEB_REPORT.TTROLE` (`ROLEID`, `ROLENAME`, `APPLICATIONID = 89999`)
- `WEB_REPORT.TTUSERROLE` (`USERROLEID`, `ROLEID`, `USERNAME`, `SCOPETYPE`, `SUBID`)
  - `SCOPETYPE`: `4 = ALL (SUBID=0)`, `3 = BOLGE (SUBID=BOLGEID)`, `2 = IL (SUBID=CITYID)`, `1 = MUDURLUK (SUBID=MUDURLUKID)`
- `WEB_REPORT.TTRESOURCE` (`RESOURCEID`, `APPLICATIONID = 89999`, `RESOURCETYPEID`, `NAME_IN_APP`)
  - `RESOURCETYPEID = 1`: App Modules / Tabs (`ROTA_FIELD_RECORD`, `ROTA_FIBER`, `ROTA_DEBUG_TABS`, and any future module)
  - `RESOURCETYPEID = 2`: Individual Field Tasks (`TASK_<ID>`)
- `WEB_REPORT.TTRESOURCEACTION` (`ROLEID`, `RESOURCEID`, `READTT`, `INSERTT`, `UPDATETT`, `DELETETT`, `EXECUTETT`, `APPROVAL`)

### Standard Action Column Semantics (Never Repurpose Arbitrarily)
| Column | Standard Meaning Across All Modules |
|---|---|
| `READTT` | Module/Tab access & view scope records (`CanViewAllInScope`, `CanAccessFiber`, `ShowDebugTabs`, per-task `CanView`) |
| `INSERTT` | Create new records (`CanCreate`) |
| `EXECUTETT` | **`Konum Düzelt`** — manual map pin adjustment during **new record capture** (`CanEditLocation`, `CanEditFiberLocation`, per-task `CanEditLocation`) |
| `UPDATETT` | **`Kayıtlı Konum Düzenle`** — updating an **already-saved** record's coordinates/location (`CanEditSavedLocation`, `CanEditSavedFiberLocation`) |
| `DELETETT` | Delete records in scope (`CanDeleteAnyInScope`) |
| `APPROVAL` | **`Kayıt Durumu Değiştirme`** — changing a record's `RECORD_STATUS` (`CanChangeRecordStatus`, dual-use across Harita, Fiber, and future record modules) |

### Oracle Schema Grants Rule
- Any new corporate table referenced by `ROTA.PKG_FIELD_TRACK` (Definer's Rights) MUST have a direct `GRANT SELECT ON <SCHEMA>.<TABLE> TO ROTA;` added to both the migration script and `database/00_create_schema_oracle19c.sql`.

---

## 2. Map & Location Parity

Every map-enabled module MUST:
1. Reuse `mobile/src/components/CaptureLocationMap.tsx` with identical layer toggles, GPS indicator, and bottom-right FAB stack (`+ Ekle`, `Listele`, `Konumundakileri Getir` refresh icon under locate-me).
2. Gate **new-capture manual pin selection** (`Konum Düzelt`) via `EXECUTETT`. When `EXECUTETT = 0`, new captures lock directly to current GPS.
3. Gate **relocating an already-saved record** (`Kayıtlı Konum Düzenle`) via `UPDATETT`.
4. Render the **Vivid Orange (`#F97316`) dashed line** (`dashArray: '7, 5'`) with midpoint distance badge (`↔ XX m`) between current GPS and the manually adjusted (`M`) pin — visually distinct from the sky-blue (`#38BDF8`) GPS-recovery dash.
5. Support `Konumundakileri Getir` using `appConfig.mapNearbyRadiusMeters` and org-scope filtering.

---

## 3. Record Status (`Durum`) Parity

Every user-captured record entity (`FIELD_RECORD`, `FIBER_ENCLOSURE`, and any future record table) MUST:
1. Store `RECORD_STATUS VARCHAR2(30) DEFAULT 'ACIK' NOT NULL` referencing `ROTA.RECORD_STATUS(CODE)`.
2. Return `recordStatus`, `recordStatusName`, and `recordStatusColor` in list/nearby API responses.
3. Expose a `PATCH /api/v1/<module>/{guid}/status` endpoint backed by a `PKG_FIELD_TRACK.UPDATE_*_STATUS` procedure enforcing `APPROVAL` (`CanChangeRecordStatus`) + org scope.
4. Display a colored `Durum` pill in **Listele**, **Map Pin Card**, and **Detail/Workspace Header**. Tapping the pill opens the shared status picker modal when `userAccess.canChangeRecordStatus` is true.

---

## 4. Photo Attachment Parity

Every record module supporting photos MUST:
1. Store photo metadata in the shared `ROTA.FIELD_PHOTO` table and upload binaries via the shared `POST /api/v1/photos/upload` endpoint (respecting `FileUploadEnabled`).
2. Read minimum required photo count from DB configuration (`ROTA.APP_CONFIG`, e.g., `FIBER_MIN_PHOTO_COUNT` / task `MIN_PHOTO_COUNT`).
3. Use `GeoPhotoCameraModal` with silent camera shutter and show photo thumbnails + count badge in `Listele`.

---

## 5. Offline Storage & Background Sync Parity

Every record module MUST:
1. Persist records locally with `syncStatus: 'PENDING' | 'SYNCED'` so field work never depends on live connectivity.
2. Participate in `AppContext.syncPendingRecordsInternal` background sync:
   - Incomplete drafts that fail minimum entry validation are **silently skipped** until valid.
   - Valid `PENDING` records and their photos upload automatically after save and on connectivity/foreground resume, obeying `evaluateNetworkQuality` and upload-speed cooldown (`SYNC_MIN_UPSTREAM_KBPS`, `SYNC_RETRY_COOLDOWN_MIN`).
3. **Hide all manual `Aktar` buttons** (list header bulk button, per-card `Aktar` chip, map pin upload icon, and workspace header `Aktar` button) whenever a record is `SYNCED` (and not dirty) or when `pendingCount === 0`. Never leave a stale `"Tamam"` upload button visible.
4. Show clear, user-friendly Turkish error messages (never raw HTTP/stack errors).

---

## 6. Standalone Admin Panel (`admin-web/`) Parity

- `InfoTrack.Api` (`:30500`) is a **pure JSON resource server** (zero HTML, zero `wwwroot/`, zero LDAP).
- `InfoTrack.Auth` (`:30501`) hosts OAuth2/OIDC PKCE login + token issuance (pure PEM RSA-2048 keys, strict absolute `session_exp` expiry).
- `admin-web/` (`:30502`) is a standalone static SPA authenticated via `rota-admin` PKCE.
- Every new module, permission column, and DB-configurable dropdown/option list MUST be manageable from `admin-web/` using corporate tables (one row per option value, never comma-separated strings).

---

## 7. UI/UX & Security Parity

- Support both **Light & Dark themes** with accessible border contrast (e.g., black/white fiber color borders).
- Keep the primary bottom navigation bar **always at the bottom** on both phones and tablets.
- **No technical jargon** (`Active Directory`, `LDAP`, `OAuth`, `PKCE`, `OpenIddict`) on end-user login or app screens.
- Keep `mobile/.env.test` and `mobile/.env.production` in sync for `./mobile/build-apk.sh test|release`.

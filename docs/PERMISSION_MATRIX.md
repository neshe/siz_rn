# ROTA — Corporate RBAC Permission Matrix (`APPLICATIONID = 89999`)

All permissions are stored in `WEB_REPORT.TTRESOURCEACTION` (`APPLICATIONID = 89999`) and evaluated centrally by `ROTA.PKG_FIELD_TRACK.CHECK_USER_ACCESS` & `GET_USER_BOOTSTRAP`.

## Resource IDs (`WEB_REPORT.TTRESOURCE`)
- `89901` (`RESOURCETYPEID = 1`): `ROTA_FIELD_RECORD` — Harita / Saha Kayıtları
- `89902` (`RESOURCETYPEID = 1`): `ROTA_FIBER` — Fiber Ek / OFDC-OFSD
- `89903` (`RESOURCETYPEID = 1`): `ROTA_DEBUG_TABS` — GNSS & Ağ Test Sekmeleri
- `RESOURCETYPEID = 2`: Per-Task resources (`NAME_IN_APP = TASK_DEFINITION.CODE`)

## Action Column Mapping

| Column | `ROTA_FIELD_RECORD` (89901) | `ROTA_FIBER` (89902) | Per-Task (`TYPE=2`) | `ROTA_DEBUG_TABS` (89903) |
|---|---|---|---|---|
| `READTT` | `canViewAllInScope` — View all records in org scope | `canAccessFiber` — Show Fiber tab & view in scope | `task.canView` | `showDebugTabs` |
| `INSERTT` | Create new Harita records | Create new Fiber records | `task.canCreate` | — |
| `EXECUTETT` | `canEditLocation` — **Konum Düzelt** during new capture | `canEditFiberLocation` — **Konum Düzelt** during new `+ Ekle` | `task.canEditLocation` — Per-task **Konum Düzelt** | — |
| `UPDATETT` | `canEditSavedLocation` — **Kayıtlı Konum Düzenle** on saved records | `canEditSavedFiberLocation` — **Kayıtlı Konum Düzenle** on saved Fiber records | *(Reserved)* | — |
| `DELETETT` | `canDeleteAnyInScope` — Delete any record in scope | `canDeleteAnyInScope` — Delete any Fiber record in scope | — | — |
| `APPROVAL` | `canChangeRecordStatus` — **Kayıt Durumu Değiştirme (Harita & Fiber)** | Synced with Harita `APPROVAL` (dual-use) | — | — |

## Scope Types (`WEB_REPORT.TTUSERROLE.SCOPETYPE` + `SUBID`)
- `4` (`GENEL`): Türkiye Geneli (`SUBID = 0`)
- `3` (`BOLGE`): Bölge (`SUBID = GISMASTER.CITY_ATTRIBUTES.COUNTY_ID`)
- `2` (`IL`): İl (`SUBID = GISMASTER.CITY_ATTRIBUTES.CITY_ID`)
- `5` (`MUDURLUK`): Telekom Müdürlüğü (`SUBID = WEB_REPORT.MUDURLUK_LISTE.MUDURLUK_ID`)

## Admin Default (`ROTA_ADMIN`, `ROLEID = 89901`)
- Users `184575`, `184844`, `062850` are assigned `ROLEID = 89901`, `SCOPETYPE = 4`, `SUBID = 0`.
- All flags (`READTT`, `INSERTT`, `UPDATETT`, `DELETETT`, `EXECUTETT`, `APPROVAL`) = `1` on `89901`, `89902`, `89903`, and all active tasks.

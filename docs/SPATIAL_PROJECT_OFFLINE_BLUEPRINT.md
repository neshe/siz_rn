# ROTA Future Upgrade Blueprint — Composable Multi-Layer Spatial Projects & Transient Staging Architecture

> **Status:** Architecture Blueprint (Pre-Implementation — awaiting corporate Oracle source table definitions)  
> **Scope:** Buildings & BBK (Bağımsız Bölüm Kodu), Manholes, Ducts, Fiber Cables, Splice Points, OFSD/OFDC, Parcels, and full Multi-Layer FTTH Projects.

---

## 1. Core Architectural Principles

1. **Zero Master-Data Duplication in Oracle:**
   - Corporate master tables (Buildings, BBKs, Projects, Ducts, Manholes, etc.) remain the **single source of truth**.
   - ROTA **never duplicates** master tables. Instead, tailored PL/SQL stored procedures (`ROTA.PKG_ROTA_PROJECT`) read live from corporate tables and project them into a standardized GeoJSON/JSON contract for the API & mobile app.
2. **Transient Staging Pattern (`ROTA` Schema → Desktop/Corporate Processor):**
   - Mobile field changes (new objects, attribute updates, geometry edits, newly generated draft BBKs, photos) are written **only** to transient staging tables in the `ROTA` schema (`ROTA.STG_SPATIAL_CHANGE` & `ROTA.STG_SPATIAL_CHILD`).
   - The corporate desktop / integration application polls or consumes `PROCESSING_STATUS = 'PENDING'` rows from `ROTA`, validates & commits them into the master corporate Oracle tables, mints authoritative Oracle IDs, and marks the staging rows `PROCESSED` (or `REJECTED` / `CONFLICT`).
3. **Dual Identity (`CLIENT_GUID` + Authoritative Oracle `SOURCE_ENTITY_ID`):**
   - **Device-created records:** Always receive a UUID v4 `CLIENT_GUID` on mobile (`SOURCE_ENTITY_ID = NULL`). All offline parent–child links (e.g., new offline `BBK` → new offline `BUILDING`) reference `PARENT_CLIENT_GUID`.
   - **Oracle-originated records:** Preserve their existing `SOURCE_ENTITY_ID` (and `SOURCE_TABLE`) untouched; `CLIENT_GUID` is used strictly for idempotent upsert (`MERGE ON CLIENT_GUID`).
   - **Authoritative ID generation:** Final numeric/official IDs (e.g., official `BBK_ID`, `BUILDING_ID`) are minted strictly by Oracle / the corporate desktop processor, never permanently invented offline.
4. **Atomic Configuration Manifest (No Comma-Separated Values):**
   - Every limit and layer permission is stored as an individual atomic column or `ROTA.APP_CONFIG` row (`INT` / `BOOL` / `STRING`), never comma-separated strings.

---

## 2. End-to-End Data Flow

```mermaid
flowchart LR
  subgraph CORP["Corporate Oracle Schemas (Master SoT)"]
    M1["Projects / Buildings / BBK / Ducts / Manholes / Parcels"]
  end

  subgraph ROTA["ROTA Schema (Zero Duplication)"]
    PKG["ROTA.PKG_ROTA_PROJECT\n(Tailored Read Procedures)"]
    META["ROTA.SPATIAL_LAYER_DEF\n& PROJECT_PROFILE"]
    STG["ROTA.STG_SPATIAL_CHANGE\nROTA.STG_SPATIAL_CHILD\n(Transient Inbox)"]
  end

  subgraph API["InfoTrack.Api (.NET 10)"]
    EP1["GET /api/v1/projects\nGET /api/v1/projects/{id}/package\nGET /api/v1/projects/{id}/nearby"]
    EP2["POST /api/v1/projects/{id}/changes/sync"]
  end

  subgraph MOB["ROTA Mobile (SQLite + Leaflet)"]
    SQ["Local SQLite\n(BBox Indexed Cache + Pending Queue)"]
    MAP["Leaflet Viewport Windowing\n(<= 500 Rendered Features)"]
  end

  subgraph DESK["Corporate Desktop App"]
    PROC["Reconciles STG -> Master Tables\nMints Official IDs -> Marks PROCESSED"]
  end

  M1 -->|Live Read Only| PKG
  PKG --> EP1
  META --> EP1
  EP1 -->|Gzipped GeoJSON / Delta| SQ
  SQ <--> MAP
  SQ -->|Idempotent Batch (CLIENT_GUID)| EP2
  EP2 -->|MERGE Pending Rows| STG
  STG -->|Poll PENDING| PROC
  PROC -->|Commit & Mint Official IDs| M1
  PROC -->|Update TARGET_ORACLE_ID & PROCESSED| STG
```

---

## 3. Oracle Schema Design (`ROTA` Schema)

### 3.1 Reusable Layer Registry (`ROTA.SPATIAL_LAYER_DEF`)
Allows composing either a **single-layer workflow** (e.g., *Building + BBK*) or a **full multi-layer project** (e.g., *Manhole + Duct + Fiber + Splice + OFSD + Building + BBK*) without mobile code changes.

| Column | Type | Purpose |
| :--- | :--- | :--- |
| `LAYER_CODE` (PK) | `VARCHAR2(40)` | e.g. `BUILDING`, `BBK`, `MANHOLE`, `DUCT`, `FIBER_CABLE`, `SPLICE_POINT`, `OFSD`, `PARCEL` |
| `DISPLAY_NAME` | `VARCHAR2(120)` | Turkish UI label |
| `GEOMETRY_TYPE` | `VARCHAR2(20)` | `POINT`, `LINESTRING`, `POLYGON`, or `NONE` (non-spatial child table like `BBK`) |
| `PARENT_LAYER_CODE` | `VARCHAR2(40)` | Optional hierarchy (e.g. `BBK` → `BUILDING`, `SPLICE_POINT` → `MANHOLE`) |
| `COLOR_HEX` | `VARCHAR2(16)` | Map stroke/fill color |
| `ICON_CODE` | `VARCHAR2(40)` | Built-in SVG map icon for points/centroids |
| `Z_ORDER` | `NUMBER(4)` | Map rendering order (Polygons bottom, Lines middle, Points top) |
| `ALLOW_CREATE` | `NUMBER(1)` | Atomic boolean (`1`/`0`) |
| `ALLOW_EDIT_ATTR` | `NUMBER(1)` | Atomic boolean (`1`/`0`) |
| `ALLOW_EDIT_GEOM` | `NUMBER(1)` | Atomic boolean (`1`/`0`) |
| `ALLOW_DELETE` | `NUMBER(1)` | Atomic boolean (`1`/`0`) |
| `IS_ACTIVE` | `NUMBER(1)` | Enable/disable layer globally |

### 3.2 Task / Project Profile Binding (`ROTA.TASK_SPATIAL_LAYER`)
Links any `TASK_DEFINITION` to one or more `SPATIAL_LAYER_DEF` rows:
- `(TASK_ID, LAYER_CODE, IS_REQUIRED, SORT_ORDER)`
- Example 1 — **Building & BBK Task:** binds `[BUILDING, BBK]`
- Example 2 — **Full FTTH Project Task:** binds `[MANHOLE, DUCT, FIBER_CABLE, SPLICE_POINT, OFSD, BUILDING, BBK]`

### 3.3 Transient Staging Tables (Read by Corporate Desktop App)

#### `ROTA.STG_SPATIAL_CHANGE` (Parent / Spatial Feature Changes)
| Column | Type | Purpose |
| :--- | :--- | :--- |
| `CHANGE_GUID` (PK) | `VARCHAR2(64)` | Unique mobile change UUID (idempotency key) |
| `CLIENT_GUID` | `VARCHAR2(64)` | Stable device UUID for newly created or edited object |
| `PROJECT_ID` | `NUMBER` | Selected corporate project ID (nullable for standalone radius mode) |
| `TASK_ID` | `NUMBER` | Originating `ROTA.TASK_DEFINITION.ID` |
| `LAYER_CODE` | `VARCHAR2(40)` | e.g. `BUILDING`, `MANHOLE`, `DUCT` |
| `OPERATION_TYPE` | `VARCHAR2(20)` | `INSERT`, `UPDATE`, `DELETE` |
| `SOURCE_ENTITY_ID` | `VARCHAR2(100)` | Original Oracle ID if existing (`NULL` if created on device) |
| `SOURCE_ROW_VERSION` | `NUMBER` | Version/timestamp captured at download time (conflict detection) |
| `PARENT_CLIENT_GUID` | `VARCHAR2(64)` | Links child spatial feature to newly created parent |
| `PARENT_SOURCE_ID` | `VARCHAR2(100)` | Links child spatial feature to existing Oracle parent |
| `GEOMETRY_TYPE` | `VARCHAR2(20)` | `POINT`, `LINESTRING`, `POLYGON`, `NONE` |
| `GEOMETRY_GEOJSON` | `CLOB` | RFC 7946 GeoJSON geometry |
| `ANCHOR_LATITUDE` | `NUMBER(10,7)` | Centroid / primary latitude |
| `ANCHOR_LONGITUDE` | `NUMBER(10,7)` | Centroid / primary longitude |
| `ATTRIBUTES_JSON` | `CLOB` | Dynamic form values / edited attributes |
| `USERNAME` | `VARCHAR2(100)` | Field user (`IDENTITY`) |
| `DEVICE_ID` | `VARCHAR2(120)` | Device identifier |
| `CAPTURED_AT` | `TIMESTAMP WITH TIME ZONE` | Device capture time |
| `SYNCED_AT` | `TIMESTAMP WITH TIME ZONE` | Server arrival time |
| `PROCESSING_STATUS` | `VARCHAR2(20)` | `PENDING` → `PROCESSED` / `REJECTED` / `CONFLICT` |
| `TARGET_ORACLE_ID` | `VARCHAR2(100)` | Written by desktop app after committing to master table |
| `PROCESSED_AT` | `TIMESTAMP WITH TIME ZONE` | Written by desktop app |
| `PROCESSED_BY` | `VARCHAR2(100)` | Desktop user / service |
| `PROCESSOR_MESSAGE` | `VARCHAR2(1000)` | Rejection or conflict explanation |

#### `ROTA.STG_SPATIAL_CHILD` (Non-Spatial Child Items — e.g. BBK / Flats)
| Column | Type | Purpose |
| :--- | :--- | :--- |
| `CHILD_GUID` (PK) | `VARCHAR2(64)` | Unique mobile UUID (idempotency key) |
| `CHANGE_GUID` (FK) | `VARCHAR2(64)` | Links to `STG_SPATIAL_CHANGE.CHANGE_GUID` |
| `PARENT_CLIENT_GUID` | `VARCHAR2(64)` | Links to parent building's `CLIENT_GUID` |
| `PARENT_SOURCE_ID` | `VARCHAR2(100)` | Links to existing Oracle `BUILDING_ID` (if known) |
| `LAYER_CODE` | `VARCHAR2(40)` | e.g. `BBK` |
| `OPERATION_TYPE` | `VARCHAR2(20)` | `INSERT`, `UPDATE`, `DELETE` |
| `SOURCE_CHILD_ID` | `VARCHAR2(100)` | Existing Oracle `BBK_ID` (`NULL` for new device-generated BBK) |
| `ATTRIBUTES_JSON` | `CLOB` | Flat/door/floor/type attributes |
| `PROCESSING_STATUS` | `VARCHAR2(20)` | `PENDING` → `PROCESSED` / `REJECTED` / `CONFLICT` |
| `TARGET_ORACLE_ID` | `VARCHAR2(100)` | Authoritative `BBK_ID` minted by corporate system |

*(Photos attach directly via the existing `ROTA.FIELD_PHOTO` table using `RECORD_GUID = CHANGE_GUID`.)*

---

## 4. Tailored Stored Procedure Contract (`ROTA.PKG_ROTA_PROJECT`)

Once corporate Oracle table names & columns are supplied, `PKG_ROTA_PROJECT` will implement **4 clean procedures**:

1. **`LIST_PROJECTS_FOR_USER(p_username, o_projects)`**
   - Returns org-scoped projects visible to the user (`ProjectId`, `Code`, `Name`, `Status`, `EstimatedFeatureCount`, `BboxMinLat/MaxLat/MinLon/MaxLon`).
2. **`GET_NEARBY_PROJECT_FEATURES(p_username, p_project_id, p_lat, p_lon, p_radius_m, p_max_features, o_features)`**
   - Uses Oracle Spatial (`SDO_WITHIN_DISTANCE` / `SDO_FILTER`) + `SDO_UTIL.SIMPLIFY` to return lightweight GeoJSON features within radius (e.g. `500m`) without child lists.
3. **`GET_FULL_PROJECT_PACKAGE(p_username, p_project_id, p_since_utc, p_max_features, o_features, o_children)`**
   - Supports full offline project download **and** incremental delta refresh (`p_since_utc`).
   - Enforces `OFFLINE_MAX_FEATURES_PER_PROJECT`: if exceeded, returns a flag directing mobile to use radius/area download instead.
4. **`GET_FEATURE_DETAILS(p_username, p_layer_code, p_source_entity_id, o_feature, o_children)`**
   - Lazy-loads full attributes + child list (e.g., all BBKs for a tapped building) in online radius mode.

---

## 5. Mobile Offline Storage, Rendering & Guardrails

### 5.1 Atomic `APP_CONFIG` Limits (All DB-Configurable)
| `CONFIG_KEY` | `VALUE_TYPE` | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `SPATIAL_NEARBY_RADIUS_METERS` | `INT` | `500` | Default online radius for building/project layer fetch |
| `OFFLINE_MAX_PROJECTS_PER_DEVICE` | `INT` | `3` | Max simultaneously cached offline projects on one phone |
| `OFFLINE_MAX_FEATURES_PER_PROJECT` | `INT` | `5000` | Cap per project; larger projects require area/radius download |
| `MAP_MAX_RENDERED_FEATURES` | `INT` | `500` | Max features pushed to Leaflet at once (viewport-windowed) |
| `OFFLINE_PROJECT_TTL_DAYS` | `INT` | `14` | Stale-cache warning threshold |
| `STG_RETENTION_DAYS` | `INT` | `30` | Retention for `PROCESSED` rows in `ROTA.STG_*` before purge |

### 5.2 SQLite & Leaflet Performance Strategy
- **Indexed Bounding-Box Columns in SQLite:** `local_spatial_features (client_guid, project_id, layer_code, source_entity_id, min_lat, max_lat, min_lon, max_lon, geometry_type, geometry_geojson, attributes_json, row_version, sync_status)`.
- **Viewport Windowing:** On Leaflet `moveend` / `zoomend`, mobile queries SQLite for features intersecting the visible map bounds (`min_lat <= viewMaxLat AND max_lat >= viewMinLat ... LIMIT MAP_MAX_RENDERED_FEATURES`). SQLite holds 10,000+ features effortlessly while Leaflet only renders ~200–500 visible geometries.
- **Zoom Thresholds:** Hide dense building polygons below zoom level `15` (show project boundary or clusters instead) to keep pan/zoom at 60 FPS.
- **Gzipped Transfer:** Enable HTTP gzip compression on `/api/v1/projects/{id}/package` (5,000 simplified features compress to ~300–600 KB).
- **Safe Cache Eviction:** Block deleting a locally cached project while any `sync_status = 'PENDING'` changes exist for that `project_id`.
- **Same 250m Location Guard:** All new/edited spatial features and vertices reuse `MAX_MANUAL_LOCATION_DISTANCE_METERS` (250m) automatically.

---

## 6. Conflict & Reconciliation Policy (Desktop Integration)

1. **New Child Items (e.g., new BBK, new photo):** Append-only (`CLIENT_GUID`), safe for automatic acceptance.
2. **Updates to Existing Features:** Desktop processor compares `STG.SOURCE_ROW_VERSION` against master table's current version:
   - Match → apply update to master table, set `PROCESSING_STATUS = 'PROCESSED'`, `TARGET_ORACLE_ID`.
   - Mismatch → set `PROCESSING_STATUS = 'CONFLICT'` with details in `PROCESSOR_MESSAGE` for supervisor review.
3. **Retention / Cleanup:** Scheduled Oracle job purges `PROCESSED` rows older than `STG_RETENTION_DAYS` (e.g. 30 days) so `ROTA.STG_*` remains strictly transient.

---

## 7. Checklist of Inputs Needed When Ready to Implement

When you are ready to implement this upgrade, provide the corporate Oracle schemas/views for:
1. **Projects table/view:** Project ID, name/code, status, org-unit/scope column, and bounding geometry (if any).
2. **Spatial asset tables/views** (Buildings, Manholes, Ducts, Fiber, Splice, OFSD, Parcels): primary key, geometry column (`SDO_GEOMETRY` / SRID), project foreign key, updated timestamp / version column, and editable attributes.
3. **Child tables/views** (e.g., BBK / households): primary key, parent building FK, flat/door/floor columns, and any required validation rules for new BBKs.
4. **Desktop handoff expectations:** Whether the desktop app will poll `ROTA.STG_SPATIAL_CHANGE` directly or call a ROTA status-callback procedure after processing.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import {
  AppConfig,
  AuthSessionState,
  buildPointGeoJson,
  DEFAULT_APP_CONFIG,
  DEFAULT_RECORD_STATUSES,
  DropdownItem,
  FieldPhotoEntity,
  FieldRecordEntity,
  GeometryType,
  GpsBreadcrumb,
  RecordStatusDef,
  SyncStatus,
  TaskDefinition,
  TaskType,
  TelemetryLayer,
  TelemetryLevel,
  TelemetryLogEntity,
  UserAccessProfile,
} from '../types/field';
import { DEFAULT_DROPDOWN_ITEMS } from './seedDropdowns';
import { DEFAULT_TASK_TYPES, DEFAULT_TASKS, DEFAULT_USER_ACCESS } from './seedTasks';
import { secureAuthStorage } from '../services/secureAuthStorage';

const DB_NAME = 'rota_field_track.db';
const KEY_APP_CONFIG = 'siz_app_config_v1';
const KEY_TASKS_CACHE = 'siz_tasks_cache_v1';
const KEY_TASK_TYPES_CACHE = 'siz_task_types_cache_v1';
const KEY_RECORD_STATUSES = 'siz_record_statuses_v1';
const KEY_USER_ACCESS = 'siz_user_access_v1';
const KEY_LAST_TASK_ID = 'siz_last_task_id_v1';

class SqliteFieldDataStore {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private txQueue: Promise<void> = Promise.resolve();

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await SQLite.openDatabaseAsync(DB_NAME);
        // Apply SQLCipher 256-bit key stored in Android Keystore / iOS Keychain
        try {
          const hexKey = await secureAuthStorage.getOrCreateDbEncryptionKey();
          if (hexKey && /^[0-9a-f]{64}$/i.test(hexKey)) {
            await db.execAsync(`PRAGMA key = "x'${hexKey}'";`);
          }
        } catch {
          // Graceful fallback if running on a runtime without SQLCipher compiled in
        }
        await this.initializeSchema(db);
        return db;
      })();
    }
    return this.dbPromise;
  }

  /** Serializes all SQLite transactions so two async callers never nest BEGIN TRANSACTION. */
  private runExclusive<T>(fn: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const db = await this.getDb();
      return fn(db);
    };
    const next = this.txQueue.then(run, run);
    this.txQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async initializeSchema(db: SQLite.SQLiteDatabase): Promise<void> {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS dropdown_items (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER,
        level_no INTEGER NOT NULL,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        default_unit_cost REAL,
        currency_code TEXT NOT NULL DEFAULT 'USD',
        spare_str_1 TEXT,
        spare_str_2 TEXT,
        spare_str_3 TEXT,
        spare_num_1 REAL,
        spare_num_2 REAL,
        spare_num_3 REAL,
        spare_flag_1 INTEGER,
        spare_flag_2 INTEGER,
        extra_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_dd_parent ON dropdown_items(parent_id, sort_order);

      CREATE TABLE IF NOT EXISTS field_records (
        record_guid TEXT PRIMARY KEY,
        created_by TEXT,
        task_id INTEGER,
        task_type_code TEXT,
        task_name TEXT,
        org_unit_id INTEGER,
        dynamic_values_json TEXT,
        level1_item_id INTEGER,
        level2_item_id INTEGER,
        level3_item_id INTEGER,
        selected_item_id INTEGER,
        dropdown_path_label TEXT NOT NULL,
        dropdown_path_json TEXT NOT NULL,
        notes TEXT NOT NULL,
        amount INTEGER NOT NULL DEFAULT 1,
        estimated_cost REAL,
        currency_code TEXT NOT NULL DEFAULT 'USD',
        geometry_type TEXT NOT NULL DEFAULT 'POINT',
        geometry_wkt TEXT,
        latitude REAL,
        longitude REAL,
        altitude_meters REAL,
        accuracy_meters REAL,
        location_provider TEXT,
        location_source TEXT NOT NULL DEFAULT 'LIVE_GPS',
        location_fix_age_seconds INTEGER,
        orig_latitude REAL,
        orig_longitude REAL,
        orig_accuracy_meters REAL,
        orig_location_provider TEXT,
        orig_location_source TEXT,
        used_satellites INTEGER,
        total_satellites INTEGER,
        recovery_latitude REAL,
        recovery_longitude REAL,
        recovery_accuracy_meters REAL,
        recovery_captured_at_millis INTEGER,
        network_transport TEXT,
        network_quality_label TEXT,
        cellular_type TEXT,
        signal_dbm INTEGER,
        signal_level INTEGER,
        downstream_kbps INTEGER,
        upstream_kbps INTEGER,
        captured_at_millis INTEGER NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'PENDING',
        sync_error TEXT
      );

      CREATE TABLE IF NOT EXISTS field_photos (
        photo_guid TEXT PRIMARY KEY,
        record_guid TEXT NOT NULL,
        sequence_no INTEGER NOT NULL,
        file_name TEXT NOT NULL,
        local_uri TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        latitude REAL,
        longitude REAL,
        altitude_meters REAL,
        accuracy_meters REAL,
        location_provider TEXT,
        location_source TEXT NOT NULL DEFAULT 'LIVE_GPS',
        location_fix_age_seconds INTEGER,
        is_primary_location INTEGER NOT NULL DEFAULT 0,
        upload_status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
        captured_at_millis INTEGER NOT NULL,
        local_deleted INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY(record_guid) REFERENCES field_records(record_guid) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_photo_rec ON field_photos(record_guid, sequence_no);

      CREATE TABLE IF NOT EXISTS gps_breadcrumbs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        altitude_meters REAL,
        accuracy_meters REAL NOT NULL,
        provider TEXT,
        captured_at_millis INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_gps_crumb_time ON gps_breadcrumbs(captured_at_millis DESC);

      CREATE TABLE IF NOT EXISTS app_telemetry_logs (
        log_guid TEXT PRIMARY KEY,
        layer TEXT NOT NULL,
        log_level TEXT NOT NULL,
        category TEXT,
        event_name TEXT,
        message TEXT,
        stack_trace TEXT,
        payload_json TEXT,
        username TEXT,
        device_id TEXT,
        app_version TEXT,
        os_version TEXT,
        screen_name TEXT,
        http_method TEXT,
        http_path TEXT,
        http_status_code INTEGER,
        duration_ms INTEGER,
        occurred_at_millis INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tel_layer_time ON app_telemetry_logs(layer, occurred_at_millis ASC);
    `);

    // Safe idempotent column upgrades for existing local SQLite DBs
    const alterCols = [
      'ALTER TABLE field_records ADD COLUMN created_by TEXT',
      'ALTER TABLE field_records ADD COLUMN task_id INTEGER',
      'ALTER TABLE field_records ADD COLUMN task_type_code TEXT',
      'ALTER TABLE field_records ADD COLUMN task_name TEXT',
      'ALTER TABLE field_records ADD COLUMN org_unit_id INTEGER',
      'ALTER TABLE field_records ADD COLUMN dynamic_values_json TEXT',
      "ALTER TABLE field_records ADD COLUMN geometry_type TEXT NOT NULL DEFAULT 'POINT'",
      'ALTER TABLE field_records ADD COLUMN geometry_wkt TEXT',
      "ALTER TABLE field_records ADD COLUMN record_status TEXT NOT NULL DEFAULT 'ACIK'",
    ];
    for (const stmt of alterCols) {
      try {
        await db.execAsync(stmt);
      } catch {
        // Column already exists
      }
    }

    // Migrate any existing local SQLite WKT / x-y coordinates into RFC 7946 GeoJSON: {"type":"Point","coordinates":[lon,lat]}
    try {
      await db.runAsync(
        `UPDATE field_records
         SET geometry_type = COALESCE(geometry_type, 'POINT'),
             geometry_wkt = '{"type":"Point","coordinates":[' || longitude || ',' || latitude || ']}'
         WHERE latitude IS NOT NULL AND longitude IS NOT NULL
           AND (geometry_wkt IS NULL OR geometry_wkt = '' OR substr(trim(geometry_wkt), 1, 1) != '{')`,
      );
    } catch {
      // ignore
    }

    // If an older install created field_records with level1_item_id / selected_item_id NOT NULL,
    // rebuild the table once so non-dropdown tasks (e.g. Bilgi, Denetim) can store NULL cleanly.
    const colInfo = await db.getAllAsync<{ name: string; notnull: number }>(
      'PRAGMA table_info(field_records)',
    );
    const hasStrictLevel1 = colInfo.some(
      (c) => (c.name === 'level1_item_id' || c.name === 'selected_item_id') && c.notnull === 1,
    );
    if (hasStrictLevel1) {
      await db.execAsync(`
        PRAGMA foreign_keys = OFF;
        BEGIN TRANSACTION;
        CREATE TABLE field_records_migrated (
          record_guid TEXT PRIMARY KEY,
          task_id INTEGER,
          task_type_code TEXT,
          task_name TEXT,
          org_unit_id INTEGER,
          dynamic_values_json TEXT,
          level1_item_id INTEGER,
          level2_item_id INTEGER,
          level3_item_id INTEGER,
          selected_item_id INTEGER,
          dropdown_path_label TEXT NOT NULL,
          dropdown_path_json TEXT NOT NULL,
          notes TEXT NOT NULL,
          amount INTEGER NOT NULL DEFAULT 1,
          estimated_cost REAL,
          currency_code TEXT NOT NULL DEFAULT 'USD',
          latitude REAL,
          longitude REAL,
          altitude_meters REAL,
          accuracy_meters REAL,
          location_provider TEXT,
          location_source TEXT NOT NULL DEFAULT 'LIVE_GPS',
          location_fix_age_seconds INTEGER,
          orig_latitude REAL,
          orig_longitude REAL,
          orig_accuracy_meters REAL,
          orig_location_provider TEXT,
          orig_location_source TEXT,
          used_satellites INTEGER,
          total_satellites INTEGER,
          recovery_latitude REAL,
          recovery_longitude REAL,
          recovery_accuracy_meters REAL,
          recovery_captured_at_millis INTEGER,
          network_transport TEXT,
          network_quality_label TEXT,
          cellular_type TEXT,
          signal_dbm INTEGER,
          signal_level INTEGER,
          downstream_kbps INTEGER,
          upstream_kbps INTEGER,
          captured_at_millis INTEGER NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'PENDING',
          sync_error TEXT
        );
        INSERT INTO field_records_migrated (
          record_guid, task_id, task_type_code, task_name, org_unit_id, dynamic_values_json,
          level1_item_id, level2_item_id, level3_item_id, selected_item_id,
          dropdown_path_label, dropdown_path_json, notes, amount, estimated_cost, currency_code,
          latitude, longitude, altitude_meters, accuracy_meters, location_provider, location_source,
          location_fix_age_seconds, orig_latitude, orig_longitude, orig_accuracy_meters,
          orig_location_provider, orig_location_source, used_satellites, total_satellites,
          recovery_latitude, recovery_longitude, recovery_accuracy_meters, recovery_captured_at_millis,
          network_transport, network_quality_label, cellular_type, signal_dbm, signal_level,
          downstream_kbps, upstream_kbps, captured_at_millis, sync_status, sync_error
        )
        SELECT
          record_guid, task_id, task_type_code, task_name, org_unit_id, dynamic_values_json,
          level1_item_id, level2_item_id, level3_item_id, selected_item_id,
          dropdown_path_label, dropdown_path_json, notes, amount, estimated_cost, currency_code,
          latitude, longitude, altitude_meters, accuracy_meters, location_provider, location_source,
          location_fix_age_seconds, orig_latitude, orig_longitude, orig_accuracy_meters,
          orig_location_provider, orig_location_source, used_satellites, total_satellites,
          recovery_latitude, recovery_longitude, recovery_accuracy_meters, recovery_captured_at_millis,
          network_transport, network_quality_label, cellular_type, signal_dbm, signal_level,
          downstream_kbps, upstream_kbps, captured_at_millis, sync_status, sync_error
        FROM field_records;
        DROP TABLE field_records;
        ALTER TABLE field_records_migrated RENAME TO field_records;
        COMMIT;
        PRAGMA foreign_keys = ON;
      `);
    }

    const countRow = await db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM dropdown_items',
    );
    if (!countRow || countRow.cnt === 0) {
      await this.replaceDropdownItemsInternal(db, DEFAULT_DROPDOWN_ITEMS);
    }
  }

  private async replaceDropdownItemsInternal(
    db: SQLite.SQLiteDatabase,
    items: DropdownItem[],
  ): Promise<void> {
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM dropdown_items');
      for (const item of items) {
        await db.runAsync(
          `INSERT OR REPLACE INTO dropdown_items (
            id, parent_id, level_no, code, name, description, sort_order, is_active,
            default_unit_cost, currency_code, spare_str_1, spare_str_2, spare_str_3,
            spare_num_1, spare_num_2, spare_num_3, spare_flag_1, spare_flag_2, extra_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.parentId ?? null,
            item.levelNo,
            item.code,
            item.name,
            item.description ?? null,
            item.sortOrder ?? 0,
            item.isActive ? 1 : 0,
            item.defaultUnitCost ?? null,
            item.currencyCode || 'USD',
            item.spareStr1 ?? null,
            item.spareStr2 ?? null,
            item.spareStr3 ?? null,
            item.spareNum1 ?? null,
            item.spareNum2 ?? null,
            item.spareNum3 ?? null,
            item.spareFlag1 == null ? null : item.spareFlag1 ? 1 : 0,
            item.spareFlag2 == null ? null : item.spareFlag2 ? 1 : 0,
            item.extraJson ?? null,
          ],
        );
      }
    });
  }

  async getAllDropdownItems(): Promise<DropdownItem[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, any>>(
      'SELECT * FROM dropdown_items WHERE is_active = 1 ORDER BY level_no ASC, sort_order ASC, id ASC',
    );
    return rows.map((r) => ({
      id: Number(r.id),
      parentId: r.parent_id == null ? null : Number(r.parent_id),
      levelNo: Number(r.level_no),
      code: String(r.code),
      name: String(r.name),
      description: r.description ?? null,
      sortOrder: Number(r.sort_order ?? 0),
      isActive: Number(r.is_active) === 1,
      defaultUnitCost: r.default_unit_cost == null ? null : Number(r.default_unit_cost),
      currencyCode: String(r.currency_code || 'USD'),
      spareStr1: r.spare_str_1 ?? null,
      spareStr2: r.spare_str_2 ?? null,
      spareStr3: r.spare_str_3 ?? null,
      spareNum1: r.spare_num_1 == null ? null : Number(r.spare_num_1),
      spareNum2: r.spare_num_2 == null ? null : Number(r.spare_num_2),
      spareNum3: r.spare_num_3 == null ? null : Number(r.spare_num_3),
      spareFlag1: r.spare_flag_1 == null ? null : Number(r.spare_flag_1) === 1,
      spareFlag2: r.spare_flag_2 == null ? null : Number(r.spare_flag_2) === 1,
      extraJson: r.extra_json ?? null,
    }));
  }

  async replaceDropdownItems(items: DropdownItem[]): Promise<void> {
    await this.runExclusive(async (db) => {
      await this.replaceDropdownItemsInternal(db, items);
    });
  }

  async getAppConfig(): Promise<AppConfig> {
    try {
      const raw = await AsyncStorage.getItem(KEY_APP_CONFIG);
      if (!raw) return { ...DEFAULT_APP_CONFIG };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_APP_CONFIG,
        ...parsed,
        ...(DEFAULT_APP_CONFIG.authEnabled ? { authEnabled: true } : {}),
      };
    } catch {
      return { ...DEFAULT_APP_CONFIG };
    }
  }

  async saveAppConfig(config: AppConfig): Promise<void> {
    await AsyncStorage.setItem(KEY_APP_CONFIG, JSON.stringify(config));
  }

  async getAuthSession(): Promise<AuthSessionState> {
    return secureAuthStorage.getAuthSession();
  }

  async saveAuthSession(session: AuthSessionState): Promise<void> {
    await secureAuthStorage.saveAuthSession(session);
  }

  async clearAuthSession(): Promise<void> {
    await secureAuthStorage.clearAuthSession();
  }

  async getTaskDefinitions(): Promise<TaskDefinition[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_TASKS_CACHE);
      if (!raw) return DEFAULT_TASKS;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TASKS;
    } catch {
      return DEFAULT_TASKS;
    }
  }

  async saveTaskDefinitions(tasks: TaskDefinition[]): Promise<void> {
    if (tasks.length > 0) {
      await AsyncStorage.setItem(KEY_TASKS_CACHE, JSON.stringify(tasks));
    }
  }

  async getTaskTypes(): Promise<TaskType[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_TASK_TYPES_CACHE);
      if (!raw) return DEFAULT_TASK_TYPES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TASK_TYPES;
    } catch {
      return DEFAULT_TASK_TYPES;
    }
  }

  async saveTaskTypes(types: TaskType[]): Promise<void> {
    if (types.length > 0) {
      await AsyncStorage.setItem(KEY_TASK_TYPES_CACHE, JSON.stringify(types));
    }
  }

  async getRecordStatuses(): Promise<RecordStatusDef[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_RECORD_STATUSES);
      if (!raw) return DEFAULT_RECORD_STATUSES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_RECORD_STATUSES;
    } catch {
      return DEFAULT_RECORD_STATUSES;
    }
  }

  async saveRecordStatuses(statuses: RecordStatusDef[]): Promise<void> {
    if (statuses.length > 0) {
      await AsyncStorage.setItem(KEY_RECORD_STATUSES, JSON.stringify(statuses));
    }
  }

  async getUserAccess(): Promise<UserAccessProfile> {
    try {
      const raw = await AsyncStorage.getItem(KEY_USER_ACCESS);
      if (!raw) return DEFAULT_USER_ACCESS;
      return { ...DEFAULT_USER_ACCESS, ...JSON.parse(raw) };
    } catch {
      return DEFAULT_USER_ACCESS;
    }
  }

  async saveUserAccess(access: UserAccessProfile): Promise<void> {
    await AsyncStorage.setItem(KEY_USER_ACCESS, JSON.stringify(access));
  }

  async getLastSelectedTaskId(): Promise<number | null> {
    try {
      const raw = await AsyncStorage.getItem(KEY_LAST_TASK_ID);
      if (!raw) return null;
      const num = Number(raw);
      return Number.isFinite(num) ? num : null;
    } catch {
      return null;
    }
  }

  async saveLastSelectedTaskId(taskId: number): Promise<void> {
    await AsyncStorage.setItem(KEY_LAST_TASK_ID, String(taskId));
  }

  async saveFieldRecord(record: FieldRecordEntity): Promise<void> {
    await this.runExclusive(async (db) => {
      await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR REPLACE INTO field_records (
          record_guid, created_by, task_id, task_type_code, task_name, org_unit_id, dynamic_values_json,
          level1_item_id, level2_item_id, level3_item_id, selected_item_id,
          dropdown_path_label, dropdown_path_json, notes, record_status, amount, estimated_cost, currency_code,
          geometry_type, geometry_wkt, latitude, longitude, altitude_meters, accuracy_meters, location_provider, location_source,
          location_fix_age_seconds, orig_latitude, orig_longitude, orig_accuracy_meters,
          orig_location_provider, orig_location_source, used_satellites, total_satellites,
          recovery_latitude, recovery_longitude, recovery_accuracy_meters, recovery_captured_at_millis,
          network_transport, network_quality_label, cellular_type, signal_dbm, signal_level,
          downstream_kbps, upstream_kbps, captured_at_millis, sync_status, sync_error
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        )`,
        [
          record.recordGuid,
          record.createdBy ?? null,
          record.taskId ?? null,
          record.taskTypeCode ?? null,
          record.taskName ?? null,
          record.orgUnitId ?? null,
          record.dynamicValuesJson ?? null,
          record.level1ItemId ?? null,
          record.level2ItemId ?? null,
          record.level3ItemId ?? null,
          record.selectedItemId ?? null,
          record.dropdownPathLabel,
          record.dropdownPathJson,
          record.notes,
          record.recordStatus || 'ACIK',
          record.amount,
          record.estimatedCost ?? null,
          record.currencyCode || 'USD',
          record.geometryType || 'POINT',
          record.geometryWkt ?? buildPointGeoJson(record.longitude, record.latitude),
          record.latitude ?? null,
          record.longitude ?? null,
          record.altitudeMeters ?? null,
          record.accuracyMeters ?? null,
          record.locationProvider ?? null,
          record.locationSource || 'LIVE_GPS',
          record.locationFixAgeSeconds ?? null,
          record.origLatitude ?? null,
          record.origLongitude ?? null,
          record.origAccuracyMeters ?? null,
          record.origLocationProvider ?? null,
          record.origLocationSource ?? null,
          record.usedSatellites ?? null,
          record.totalSatellites ?? null,
          record.recoveryLatitude ?? null,
          record.recoveryLongitude ?? null,
          record.recoveryAccuracyMeters ?? null,
          record.recoveryCapturedAtMillis ?? null,
          record.networkTransport ?? null,
          record.networkQualityLabel ?? null,
          record.cellularType ?? null,
          record.signalDbm ?? null,
          record.signalLevel ?? null,
          record.downstreamKbps ?? null,
          record.upstreamKbps ?? null,
          record.capturedAtMillis,
          record.syncStatus,
          record.syncError ?? null,
        ],
      );

      await db.runAsync('DELETE FROM field_photos WHERE record_guid = ?', [record.recordGuid]);
      for (const photo of record.photos) {
        await db.runAsync(
          `INSERT OR REPLACE INTO field_photos (
            photo_guid, record_guid, sequence_no, file_name, local_uri, file_size_bytes,
            latitude, longitude, altitude_meters, accuracy_meters, location_provider,
            location_source, location_fix_age_seconds, is_primary_location, upload_status,
            captured_at_millis, local_deleted
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            photo.photoGuid,
            record.recordGuid,
            photo.sequenceNo,
            photo.fileName,
            photo.localUri,
            photo.fileSizeBytes,
            photo.latitude ?? null,
            photo.longitude ?? null,
            photo.altitudeMeters ?? null,
            photo.accuracyMeters ?? null,
            photo.locationProvider ?? null,
            photo.locationSource || 'LIVE_GPS',
            photo.locationFixAgeSeconds ?? null,
            photo.isPrimaryLocation ? 1 : 0,
            photo.uploadStatus || 'LOCAL_ONLY',
            photo.capturedAtMillis,
          ],
        );
      }
    });
    });
  }

  async deleteFieldRecord(recordGuid: string): Promise<void> {
    await this.runExclusive(async (db) => {
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM field_photos WHERE record_guid = ?', [recordGuid]);
        await db.runAsync('DELETE FROM field_records WHERE record_guid = ?', [recordGuid]);
      });
    });
  }

  async getAllFieldRecords(): Promise<FieldRecordEntity[]> {
    return this.queryRecords(null, []);
  }

  async getPendingFieldRecords(): Promise<FieldRecordEntity[]> {
    return this.queryRecords('sync_status != ?', ['SYNCED']);
  }

  private async queryRecords(
    whereClause: string | null,
    params: (string | number)[],
  ): Promise<FieldRecordEntity[]> {
    const db = await this.getDb();
    const sql = whereClause
      ? `SELECT * FROM field_records WHERE ${whereClause} ORDER BY captured_at_millis DESC`
      : 'SELECT * FROM field_records ORDER BY captured_at_millis DESC';
    const rows = await db.getAllAsync<Record<string, any>>(sql, params);

    const results: FieldRecordEntity[] = [];
    for (const r of rows) {
      const guid = String(r.record_guid);
      const photos = await this.queryPhotosForRecord(db, guid);
      results.push({
        recordGuid: guid,
        createdBy: r.created_by ?? null,
        taskId: r.task_id == null ? null : Number(r.task_id),
        taskTypeCode: r.task_type_code ?? null,
        taskName: r.task_name ?? null,
        orgUnitId: r.org_unit_id == null ? null : Number(r.org_unit_id),
        dynamicValuesJson: r.dynamic_values_json ?? null,
        level1ItemId: r.level1_item_id == null ? null : Number(r.level1_item_id),
        level2ItemId: r.level2_item_id == null ? null : Number(r.level2_item_id),
        level3ItemId: r.level3_item_id == null ? null : Number(r.level3_item_id),
        selectedItemId: r.selected_item_id == null ? null : Number(r.selected_item_id),
        dropdownPathLabel: String(r.dropdown_path_label),
        dropdownPathJson: String(r.dropdown_path_json),
        notes: String(r.notes ?? ''),
        recordStatus: String(r.record_status || 'ACIK'),
        amount: Number(r.amount ?? 1),
        estimatedCost: r.estimated_cost == null ? null : Number(r.estimated_cost),
        currencyCode: String(r.currency_code || 'USD'),
        geometryType: (r.geometry_type as GeometryType) || 'POINT',
        geometryWkt:
          r.geometry_wkt ??
          buildPointGeoJson(
            r.longitude == null ? null : Number(r.longitude),
            r.latitude == null ? null : Number(r.latitude),
          ),
        latitude: r.latitude == null ? null : Number(r.latitude),
        longitude: r.longitude == null ? null : Number(r.longitude),
        altitudeMeters: r.altitude_meters == null ? null : Number(r.altitude_meters),
        accuracyMeters: r.accuracy_meters == null ? null : Number(r.accuracy_meters),
        locationProvider: r.location_provider ?? null,
        locationSource: String(r.location_source || 'LIVE_GPS'),
        locationFixAgeSeconds:
          r.location_fix_age_seconds == null ? null : Number(r.location_fix_age_seconds),
        origLatitude: r.orig_latitude == null ? null : Number(r.orig_latitude),
        origLongitude: r.orig_longitude == null ? null : Number(r.orig_longitude),
        origAccuracyMeters:
          r.orig_accuracy_meters == null ? null : Number(r.orig_accuracy_meters),
        origLocationProvider: r.orig_location_provider ?? null,
        origLocationSource: r.orig_location_source ?? null,
        usedSatellites: r.used_satellites == null ? null : Number(r.used_satellites),
        totalSatellites: r.total_satellites == null ? null : Number(r.total_satellites),
        recoveryLatitude: r.recovery_latitude == null ? null : Number(r.recovery_latitude),
        recoveryLongitude: r.recovery_longitude == null ? null : Number(r.recovery_longitude),
        recoveryAccuracyMeters:
          r.recovery_accuracy_meters == null ? null : Number(r.recovery_accuracy_meters),
        recoveryCapturedAtMillis:
          r.recovery_captured_at_millis == null ? null : Number(r.recovery_captured_at_millis),
        networkTransport: r.network_transport ?? null,
        networkQualityLabel: r.network_quality_label ?? null,
        cellularType: r.cellular_type ?? null,
        signalDbm: r.signal_dbm == null ? null : Number(r.signal_dbm),
        signalLevel: r.signal_level == null ? null : Number(r.signal_level),
        downstreamKbps: r.downstream_kbps == null ? null : Number(r.downstream_kbps),
        upstreamKbps: r.upstream_kbps == null ? null : Number(r.upstream_kbps),
        capturedAtMillis: Number(r.captured_at_millis),
        syncStatus: (r.sync_status as SyncStatus) || 'PENDING',
        syncError: r.sync_error ?? null,
        photos,
      });
    }
    return results;
  }

  private async queryPhotosForRecord(
    db: SQLite.SQLiteDatabase,
    recordGuid: string,
  ): Promise<FieldPhotoEntity[]> {
    const rows = await db.getAllAsync<Record<string, any>>(
      'SELECT * FROM field_photos WHERE record_guid = ? ORDER BY sequence_no ASC',
      [recordGuid],
    );
    return rows.map((p) => ({
      photoGuid: String(p.photo_guid),
      recordGuid,
      sequenceNo: Number(p.sequence_no),
      fileName: String(p.file_name),
      localUri: String(p.local_uri),
      fileSizeBytes: Number(p.file_size_bytes ?? 0),
      latitude: p.latitude == null ? null : Number(p.latitude),
      longitude: p.longitude == null ? null : Number(p.longitude),
      altitudeMeters: p.altitude_meters == null ? null : Number(p.altitude_meters),
      accuracyMeters: p.accuracy_meters == null ? null : Number(p.accuracy_meters),
      locationProvider: p.location_provider ?? null,
      locationSource: String(p.location_source || 'LIVE_GPS'),
      locationFixAgeSeconds:
        p.location_fix_age_seconds == null ? null : Number(p.location_fix_age_seconds),
      isPrimaryLocation: Number(p.is_primary_location) === 1,
      uploadStatus: String(p.upload_status || 'LOCAL_ONLY'),
      capturedAtMillis: Number(p.captured_at_millis),
    }));
  }

  async updateRecordSyncStatus(
    recordGuid: string,
    status: SyncStatus,
    error: string | null,
  ): Promise<void> {
    await this.runExclusive(async (db) => {
      await db.runAsync(
        'UPDATE field_records SET sync_status = ?, sync_error = ? WHERE record_guid = ?',
        [status, error, recordGuid],
      );
    });
  }

  async updateLocalRecordBusinessStatus(recordGuid: string, recordStatus: string): Promise<void> {
    await this.runExclusive(async (db) => {
      await db.runAsync(
        'UPDATE field_records SET record_status = ? WHERE record_guid = ?',
        [recordStatus, recordGuid],
      );
    });
  }

  async getExpiredSyncedPhotos(cutoffMillis: number): Promise<FieldPhotoEntity[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<Record<string, any>>(
      `SELECT p.* FROM field_photos p
       INNER JOIN field_records r ON r.record_guid = p.record_guid
       WHERE r.sync_status = 'SYNCED' AND p.local_deleted = 0 AND p.captured_at_millis < ?`,
      [cutoffMillis],
    );
    return rows.map((p) => ({
      photoGuid: String(p.photo_guid),
      recordGuid: String(p.record_guid),
      sequenceNo: Number(p.sequence_no),
      fileName: String(p.file_name),
      localUri: String(p.local_uri),
      fileSizeBytes: Number(p.file_size_bytes ?? 0),
      latitude: null,
      longitude: null,
      altitudeMeters: null,
      accuracyMeters: null,
      locationProvider: null,
      locationSource: 'LIVE_GPS',
      locationFixAgeSeconds: null,
      isPrimaryLocation: false,
      uploadStatus: String(p.upload_status || 'LOCAL_ONLY'),
      capturedAtMillis: Number(p.captured_at_millis),
    }));
  }

  async markPhotoLocalFileDeleted(photoGuid: string): Promise<void> {
    const db = await this.getDb();
    await db.runAsync('UPDATE field_photos SET local_deleted = 1 WHERE photo_guid = ?', [
      photoGuid,
    ]);
  }

  async saveGpsBreadcrumb(breadcrumb: GpsBreadcrumb, retentionMillis: number): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT INTO gps_breadcrumbs (latitude, longitude, altitude_meters, accuracy_meters, provider, captured_at_millis)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        breadcrumb.latitude,
        breadcrumb.longitude,
        breadcrumb.altitudeMeters ?? null,
        breadcrumb.accuracyMeters,
        breadcrumb.provider ?? null,
        breadcrumb.capturedAtMillis,
      ],
    );
    const pruneBefore = breadcrumb.capturedAtMillis - retentionMillis;
    await db.runAsync('DELETE FROM gps_breadcrumbs WHERE captured_at_millis < ?', [pruneBefore]);
  }

  async getLatestGoodBreadcrumb(
    maxAgeMillis: number,
    nowMillis: number = Date.now(),
  ): Promise<GpsBreadcrumb | null> {
    const db = await this.getDb();
    const minTime = nowMillis - maxAgeMillis;
    const row = await db.getFirstAsync<Record<string, any>>(
      'SELECT * FROM gps_breadcrumbs WHERE captured_at_millis >= ? ORDER BY captured_at_millis DESC LIMIT 1',
      [minTime],
    );
    if (!row) return null;
    return {
      id: Number(row.id),
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      altitudeMeters: row.altitude_meters == null ? null : Number(row.altitude_meters),
      accuracyMeters: Number(row.accuracy_meters),
      provider: row.provider ?? null,
      capturedAtMillis: Number(row.captured_at_millis),
    };
  }

  async attachRecoveryLocationToRecentRecords(
    nowMillis: number,
    windowMillis: number,
    latitude: number,
    longitude: number,
    accuracyMeters: number,
  ): Promise<number> {
    const db = await this.getDb();
    const minCapturedAt = nowMillis - windowMillis;
    const res = await db.runAsync(
      `UPDATE field_records
       SET recovery_latitude = ?,
           recovery_longitude = ?,
           recovery_accuracy_meters = ?,
           recovery_captured_at_millis = ?,
           sync_status = 'PENDING'
       WHERE recovery_latitude IS NULL
         AND location_source IN ('CACHED_LAST_GOOD', 'NONE')
         AND captured_at_millis >= ?`,
      [latitude, longitude, accuracyMeters, nowMillis, minCapturedAt],
    );
    return res.changes ?? 0;
  }

  async insertTelemetryLog(log: TelemetryLogEntity, maxLocalRows: number): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR REPLACE INTO app_telemetry_logs (
        log_guid, layer, log_level, category, event_name, message, stack_trace,
        payload_json, username, device_id, app_version, os_version, screen_name,
        http_method, http_path, http_status_code, duration_ms, occurred_at_millis
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        log.logGuid,
        log.layer,
        log.logLevel,
        log.category ?? null,
        log.eventName ?? null,
        log.message ?? null,
        log.stackTrace ?? null,
        log.payloadJson ?? null,
        log.username ?? null,
        log.deviceId ?? null,
        log.appVersion ?? null,
        log.osVersion ?? null,
        log.screenName ?? null,
        log.httpMethod ?? null,
        log.httpPath ?? null,
        log.httpStatusCode ?? null,
        log.durationMs ?? null,
        log.occurredAtMillis,
      ],
    );

    const limit = Math.max(100, maxLocalRows);
    await db.runAsync(
      `DELETE FROM app_telemetry_logs WHERE log_guid NOT IN (
         SELECT log_guid FROM app_telemetry_logs ORDER BY occurred_at_millis DESC LIMIT ?
       )`,
      [limit],
    );
  }

  async getPendingTelemetryLogs(
    layers: TelemetryLayer[],
    limit: number,
  ): Promise<TelemetryLogEntity[]> {
    if (layers.length === 0) return [];
    const db = await this.getDb();
    const placeholders = layers.map(() => '?').join(', ');
    const rows = await db.getAllAsync<Record<string, any>>(
      `SELECT * FROM app_telemetry_logs WHERE layer IN (${placeholders}) ORDER BY occurred_at_millis ASC LIMIT ?`,
      [...layers, limit],
    );
    return rows.map((r) => ({
      logGuid: String(r.log_guid),
      layer: r.layer as TelemetryLayer,
      logLevel: r.log_level as TelemetryLevel,
      category: r.category ?? null,
      eventName: r.event_name ?? null,
      message: r.message ?? null,
      stackTrace: r.stack_trace ?? null,
      payloadJson: r.payload_json ?? null,
      username: r.username ?? null,
      deviceId: r.device_id ?? null,
      appVersion: r.app_version ?? null,
      osVersion: r.os_version ?? null,
      screenName: r.screen_name ?? null,
      httpMethod: r.http_method ?? null,
      httpPath: r.http_path ?? null,
      httpStatusCode: r.http_status_code == null ? null : Number(r.http_status_code),
      durationMs: r.duration_ms == null ? null : Number(r.duration_ms),
      occurredAtMillis: Number(r.occurred_at_millis),
    }));
  }

  async deleteTelemetryLogsByGuids(guids: string[]): Promise<void> {
    if (guids.length === 0) return;
    const db = await this.getDb();
    const placeholders = guids.map(() => '?').join(', ');
    await db.runAsync(
      `DELETE FROM app_telemetry_logs WHERE log_guid IN (${placeholders})`,
      guids,
    );
  }
}

export const localStore = new SqliteFieldDataStore();

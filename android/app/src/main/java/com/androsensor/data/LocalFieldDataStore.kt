package com.androsensor.data

/**
 * Pluggable local embedded database contract.
 * Default implementation uses Android's built-in SQLite (SqliteFieldDataStore) for full
 * Android 7–17 compatibility. A DuckDB JNI implementation can drop in here without
 * changing ViewModel, UI, or sync logic.
 */
interface LocalFieldDataStore {
    fun getAllDropdownItems(): List<DropdownItem>
    fun replaceDropdownItems(items: List<DropdownItem>)

    fun getAppConfig(): AppConfig
    fun saveAppConfig(config: AppConfig)

    fun saveFieldRecord(record: FieldRecordEntity)
    fun deleteFieldRecord(recordGuid: String)
    fun getAllFieldRecords(): List<FieldRecordEntity>
    fun getPendingFieldRecords(): List<FieldRecordEntity>
    fun updateRecordSyncStatus(recordGuid: String, status: SyncStatus, error: String? = null)

    fun getExpiredSyncedPhotos(cutoffMillis: Long): List<FieldPhotoEntity>
    fun markPhotoLocalFileDeleted(photoGuid: String)

    // GPS breadcrumb cache & recovery backfill for offline/basement captures
    fun saveGpsBreadcrumb(breadcrumb: GpsBreadcrumb, retentionMillis: Long = 60L * 60_000L)
    fun getLatestGoodBreadcrumb(maxAgeMillis: Long, nowMillis: Long = System.currentTimeMillis()): GpsBreadcrumb?
    fun attachRecoveryLocationToRecentRecords(
        nowMillis: Long,
        windowMillis: Long,
        latitude: Double,
        longitude: Double,
        accuracyMeters: Double
    ): Int

    fun getAuthSession(): AuthSessionState
    fun saveAuthSession(session: AuthSessionState)
    fun clearAuthSession()

    // Three-layer telemetry local queue (app_telemetry_logs)
    fun insertTelemetryLog(entry: TelemetryLogEntity, maxRows: Int = 2000)
    fun getPendingTelemetryLogs(layers: List<String>, limit: Int = 100): List<TelemetryLogEntity>
    fun deleteTelemetryLogsByGuids(guids: List<String>)
}

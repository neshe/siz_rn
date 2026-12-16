package com.androsensor

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.androsensor.api.InfoTrackApiClient
import com.androsensor.api.LdapLoginResult
import com.androsensor.camera.GeoPhotoManager
import com.androsensor.camera.GeoPhotoRecord
import com.androsensor.data.AppConfig
import com.androsensor.data.AuthSessionState
import com.androsensor.data.DropdownItem
import com.androsensor.data.FieldPhotoEntity
import com.androsensor.data.FieldRecordEntity
import com.androsensor.data.GpsBreadcrumb
import com.androsensor.data.LocalFieldDataStore
import com.androsensor.data.LocationSource
import com.androsensor.data.SqliteFieldDataStore
import com.androsensor.data.SyncStatus
import com.androsensor.location.LocationTelemetryManager
import com.androsensor.location.LocationUiState
import com.androsensor.network.NetworkTelemetryManager
import com.androsensor.network.NetworkUiState
import com.androsensor.sync.FieldSyncJobService
import com.androsensor.sync.NetworkQualityEvaluator
import com.androsensor.telemetry.TelemetryManager
import com.androsensor.data.TelemetryLevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

data class FieldCaptureDraftState(
    val recordGuid: String = UUID.randomUUID().toString(),
    val startedAtMillis: Long = System.currentTimeMillis(),
    val nextPhotoSequence: Int = 1,
    val photos: List<GeoPhotoRecord> = emptyList(),
    val selectedChain: List<DropdownItem> = emptyList(),
    val notes: String = "",
    val amount: Int = 1,
    val amountText: String = "1",
    val unitCostFromDropdown: Double? = null,
    val estimatedCostText: String = "",
    val costAutoFilledFrom: String? = null,
    val manualLatitude: Double? = null,
    val manualLongitude: Double? = null
) {
    /** The total record's location is derived from the FIRST UNDELETED photo unless manually adjusted. */
    val primaryPhoto: GeoPhotoRecord? get() = photos.firstOrNull()
    val hasManualLocation: Boolean get() = manualLatitude != null && manualLongitude != null
    val canSave: Boolean get() = selectedChain.isNotEmpty() && photos.isNotEmpty()
}

class MainViewModel(application: Application) : AndroidViewModel(application) {

    private val dataStore: LocalFieldDataStore = SqliteFieldDataStore(application)
    private val apiClient = InfoTrackApiClient()
    private val locationManager = LocationTelemetryManager(application)
    private val networkManager = NetworkTelemetryManager(application)

    val locationState: StateFlow<LocationUiState> = locationManager.state
    val networkState: StateFlow<NetworkUiState> = networkManager.state

    private val _dropdownItems = MutableStateFlow<List<DropdownItem>>(emptyList())
    val dropdownItems: StateFlow<List<DropdownItem>> = _dropdownItems.asStateFlow()

    private val _appConfig = MutableStateFlow(AppConfig())
    val appConfig: StateFlow<AppConfig> = _appConfig.asStateFlow()

    private val _draft = MutableStateFlow(FieldCaptureDraftState())
    val draft: StateFlow<FieldCaptureDraftState> = _draft.asStateFlow()

    private val _savedRecords = MutableStateFlow<List<FieldRecordEntity>>(emptyList())
    val savedRecords: StateFlow<List<FieldRecordEntity>> = _savedRecords.asStateFlow()

    private val _capturedPhotos = MutableStateFlow<List<GeoPhotoRecord>>(emptyList())
    val capturedPhotos: StateFlow<List<GeoPhotoRecord>> = _capturedPhotos.asStateFlow()

    private val _authSession = MutableStateFlow(AuthSessionState())
    val authSession: StateFlow<AuthSessionState> = _authSession.asStateFlow()

    private val _pendingOtpChallenge = MutableStateFlow<LdapLoginResult?>(null)
    val pendingOtpChallenge: StateFlow<LdapLoginResult?> = _pendingOtpChallenge.asStateFlow()

    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy.asStateFlow()

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private val _lastGoodBreadcrumb = MutableStateFlow<GpsBreadcrumb?>(null)
    val lastGoodBreadcrumb: StateFlow<GpsBreadcrumb?> = _lastGoodBreadcrumb.asStateFlow()

    private var lastBreadcrumbSavedMillis: Long = 0L
    private var userPausedTracking: Boolean = false

    init {
        networkManager.startMonitoring()
        loadLocalState()
        observeLocationForBreadcrumbsAndRecovery()
    }

    private fun observeLocationForBreadcrumbsAndRecovery() {
        viewModelScope.launch(Dispatchers.IO) {
            locationState.collect { loc ->
                val lat = loc.latitude ?: return@collect
                val lon = loc.longitude ?: return@collect
                val acc = loc.horizontalAccuracyMeters?.toDouble() ?: return@collect
                val cfg = _appConfig.value

                if (acc <= cfg.gpsRequiredAccuracyMeters) {
                    val now = System.currentTimeMillis()
                    val intervalMs = cfg.gpsBreadcrumbIntervalSeconds.coerceAtLeast(3) * 1000L
                    if (now - lastBreadcrumbSavedMillis >= intervalMs) {
                        val crumb = GpsBreadcrumb(
                            latitude = lat,
                            longitude = lon,
                            altitudeMeters = loc.altitudeMeters,
                            accuracyMeters = acc,
                            provider = loc.provider,
                            capturedAtMillis = now
                        )
                        val retentionMs = cfg.gpsBreadcrumbRetentionMinutes.coerceAtLeast(5).toLong() * 60_000L
                        dataStore.saveGpsBreadcrumb(crumb, retentionMs)
                        lastBreadcrumbSavedMillis = now
                        _lastGoodBreadcrumb.value = crumb
                    }

                    // If GNSS just returned after a basement/no-GPS capture, attach recovery coordinates (when enabled in Oracle DB)
                    if (cfg.gpsRecoveryEnabled) {
                        val recoveryWindowMs = cfg.gpsRecoveryWindowMinutes.coerceAtLeast(1) * 60_000L
                        val updatedCount = dataStore.attachRecoveryLocationToRecentRecords(
                            nowMillis = now,
                            windowMillis = recoveryWindowMs,
                            latitude = lat,
                            longitude = lon,
                            accuracyMeters = acc
                        )
                        if (updatedCount > 0) {
                            _savedRecords.value = dataStore.getAllFieldRecords()
                            _statusBanner.value = "GPS geri geldi: $updatedCount çevrimdışı kayda çıkış konumu (±${acc.toInt()}m) eklendi."
                            TelemetryManager.logOperational(
                                level = TelemetryLevel.INFO,
                                category = "GPS",
                                eventName = "gps_recovery_backfill",
                                message = "Attached recovery GPS to $updatedCount recent record(s)",
                                extras = mapOf("updatedCount" to updatedCount, "accuracyMeters" to acc)
                            )
                        }
                    }
                }
            }
        }
    }

    private fun loadLocalState() {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = dataStore.getAppConfig()
            val items = dataStore.getAllDropdownItems()
            val records = dataStore.getAllFieldRecords()
            val session = dataStore.getAuthSession()
            val cachedCrumb = dataStore.getLatestGoodBreadcrumb(cfg.gpsCacheMaxAgeMinutes.toLong() * 60_000L)

            _appConfig.value = cfg
            _dropdownItems.value = items
            _savedRecords.value = records
            _authSession.value = session
            _lastGoodBreadcrumb.value = cachedCrumb

            FieldSyncJobService.schedulePeriodicSync(
                context = getApplication(),
                intervalMinutes = cfg.syncIntervalMinutes,
                wifiOnly = cfg.syncMinNetworkType.equals("WIFI_ONLY", ignoreCase = true),
                minPeriodicIntervalMinutes = cfg.syncMinPeriodicIntervalMinutes
            )
        }
    }

    fun clearStatusBanner() {
        _statusBanner.value = null
    }

    fun ensureLocationTrackingStarted() {
        userPausedTracking = false
        if (!locationState.value.isTracking) {
            locationManager.startTracking()
        }
    }

    fun onAppForegrounded(hasLocationPermission: Boolean) {
        networkManager.startMonitoring()
        if (hasLocationPermission && !userPausedTracking) {
            // Always re-register location & GNSS listeners after background/overnight Doze
            locationManager.restartTracking()
        }
        // Automatically retry any pending offline records & flush telemetry when returning to foreground
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = _appConfig.value
            val pending = dataStore.getPendingFieldRecords()
            if (pending.isNotEmpty()) {
                val eligibility = NetworkQualityEvaluator.evaluate(networkState.value, cfg)
                if (eligibility.isEligible) {
                    syncPendingRecordsInternal(force = false)
                } else {
                    FieldSyncJobService.scheduleImmediateSync(
                        context = getApplication(),
                        wifiOnly = cfg.syncMinNetworkType.equals("WIFI_ONLY", ignoreCase = true)
                    )
                }
            }
            TelemetryManager.flushQueuedTelemetry(getApplication(), networkState.value)
        }
    }

    fun onAppBackgrounded() {
        // Release GNSS cleanly in background so Android Doze cannot leave listeners in a zombie state
        if (locationState.value.isTracking) {
            locationManager.stopTracking()
        }
    }

    fun toggleLocationTracking() {
        if (locationState.value.isTracking) {
            userPausedTracking = true
            locationManager.stopTracking()
        } else {
            userPausedTracking = false
            locationManager.restartTracking()
        }
    }

    fun refreshLocationProviders() {
        locationManager.refreshProviderStatus()
    }

    // --- Draft Photo Management (Photo-first workflow) ---
    fun addCapturedPhoto(record: GeoPhotoRecord) {
        _capturedPhotos.update { listOf(record) + it }
        _draft.update { current ->
            current.copy(
                photos = current.photos + record,
                nextPhotoSequence = current.nextPhotoSequence + 1
            )
        }
    }

    fun removeDraftPhoto(photoGuid: String) {
        val target = _draft.value.photos.firstOrNull { it.photoGuid == photoGuid }
        _draft.update { current ->
            current.copy(photos = current.photos.filterNot { it.photoGuid == photoGuid })
        }
        if (target != null) {
            TelemetryManager.logAnalytics(
                eventName = "photo_deleted",
                screenName = "CAPTURE",
                extras = mapOf("sequenceNo" to target.sequenceNo, "remainingPhotos" to _draft.value.photos.size)
            )
            viewModelScope.launch(Dispatchers.IO) {
                GeoPhotoManager.deleteLocalPhoto(getApplication(), target.uri.toString())
            }
        }
    }

    // --- Dynamic Parent-Child Dropdown Selection ---
    fun childrenForParent(parentId: Long?): List<DropdownItem> {
        return _dropdownItems.value
            .filter { it.parentId == parentId }
            .sortedWith(compareBy<DropdownItem> { it.sortOrder }.thenBy { it.name })
    }

    fun selectDropdownAtLevel(levelIndex: Int, item: DropdownItem) {
        _draft.update { current ->
            val prefix = current.selectedChain.take(levelIndex)
            val newChain = prefix + item
            val suggestedCost = item.defaultUnitCost
            val updatedCostText = if (suggestedCost != null) {
                String.format(Locale.US, "%.2f", suggestedCost * current.amount)
            } else {
                current.estimatedCostText
            }
            current.copy(
                selectedChain = newChain,
                unitCostFromDropdown = suggestedCost ?: current.unitCostFromDropdown,
                estimatedCostText = updatedCostText,
                costAutoFilledFrom = if (suggestedCost != null) item.name else current.costAutoFilledFrom
            )
        }
    }

    fun clearDropdownFromLevel(levelIndex: Int) {
        TelemetryManager.logAnalytics(
            eventName = "dropdown_cleared",
            screenName = "CAPTURE",
            extras = mapOf("clearedLevel" to (levelIndex + 1))
        )
        _draft.update { current ->
            val kept = current.selectedChain.take(levelIndex)
            val fallbackUnitCost = kept.lastOrNull { it.defaultUnitCost != null }?.defaultUnitCost
            val fallbackName = kept.lastOrNull { it.defaultUnitCost != null }?.name
            val updatedCostText = when {
                current.costAutoFilledFrom == null -> current.estimatedCostText
                fallbackUnitCost != null -> String.format(Locale.US, "%.2f", fallbackUnitCost * current.amount)
                else -> ""
            }
            current.copy(
                selectedChain = kept,
                unitCostFromDropdown = fallbackUnitCost,
                estimatedCostText = updatedCostText,
                costAutoFilledFrom = if (current.costAutoFilledFrom != null) fallbackName else null
            )
        }
    }

    fun updateNotes(value: String) {
        _draft.update { it.copy(notes = value) }
    }

    fun updateAmountText(value: String) {
        val digits = value.filter { it.isDigit() }.take(4)
        val parsed = digits.toIntOrNull()?.coerceIn(1, 9999) ?: 1
        _draft.update { current ->
            val newCost = if (current.unitCostFromDropdown != null && current.costAutoFilledFrom != null) {
                String.format(Locale.US, "%.2f", current.unitCostFromDropdown * parsed)
            } else {
                current.estimatedCostText
            }
            current.copy(amount = parsed, amountText = digits, estimatedCostText = newCost)
        }
    }

    fun incrementAmount() {
        _draft.update { current ->
            val newAmount = (current.amount + 1).coerceAtMost(9999)
            val newCost = if (current.unitCostFromDropdown != null && current.costAutoFilledFrom != null) {
                String.format(Locale.US, "%.2f", current.unitCostFromDropdown * newAmount)
            } else {
                current.estimatedCostText
            }
            current.copy(amount = newAmount, amountText = newAmount.toString(), estimatedCostText = newCost)
        }
    }

    fun decrementAmount() {
        _draft.update { current ->
            val newAmount = (current.amount - 1).coerceAtLeast(1)
            val newCost = if (current.unitCostFromDropdown != null && current.costAutoFilledFrom != null) {
                String.format(Locale.US, "%.2f", current.unitCostFromDropdown * newAmount)
            } else {
                current.estimatedCostText
            }
            current.copy(amount = newAmount, amountText = newAmount.toString(), estimatedCostText = newCost)
        }
    }

    fun updateEstimatedCost(value: String) {
        val filtered = value.filter { it.isDigit() || it == '.' }
        _draft.update { it.copy(estimatedCostText = filtered, costAutoFilledFrom = null) }
    }

    fun setManualLocation(lat: Double, lon: Double) {
        val orig = _draft.value.primaryPhoto
        val dragMeters = if (orig?.latitude != null && orig.longitude != null) {
            TelemetryManager.haversineMeters(orig.latitude, orig.longitude, lat, lon)
        } else null
        TelemetryManager.logAnalytics(
            eventName = "gps_pin_adjusted",
            screenName = "CAPTURE",
            extras = mapOf("dragDistanceMeters" to (dragMeters?.let { Math.round(it * 10.0) / 10.0 } ?: -1.0))
        )
        _draft.update { it.copy(manualLatitude = lat, manualLongitude = lon) }
    }

    fun clearManualLocation() {
        _draft.update { it.copy(manualLatitude = null, manualLongitude = null) }
    }

    fun clearDraft() {
        _draft.value = FieldCaptureDraftState()
    }

    // --- Save Field Record to Local Embedded DB & Trigger Sync ---
    fun saveCurrentFieldRecord(onSaved: (String) -> Unit) {
        val d = _draft.value
        val level1 = d.selectedChain.getOrNull(0)
        val primary = d.primaryPhoto

        if (primary == null) {
            onSaved("Lütfen önce en az bir fotoğraf çekin.")
            return
        }
        if (level1 == null) {
            onSaved("Lütfen en az 1. seviye seçimi yapın.")
            return
        }

        val loc = locationState.value
        val net = networkState.value
        val now = System.currentTimeMillis()
        val deepest = d.selectedChain.last()
        val pathLabel = d.selectedChain.joinToString(" > ") { it.name }
        val pathJson = JSONArray().apply {
            d.selectedChain.forEach { item ->
                put(
                    JSONObject().apply {
                        put("id", item.id)
                        put("levelNo", item.levelNo)
                        put("code", item.code)
                        put("name", item.name)
                    }
                )
            }
        }.toString()

        val photoEntities = d.photos.mapIndexed { idx, p ->
            FieldPhotoEntity(
                photoGuid = p.photoGuid,
                recordGuid = d.recordGuid,
                sequenceNo = p.sequenceNo,
                fileName = p.displayName,
                localUri = p.uri.toString(),
                fileSizeBytes = p.fileSizeBytes,
                latitude = p.latitude,
                longitude = p.longitude,
                altitudeMeters = p.altitudeMeters,
                accuracyMeters = p.accuracyMeters?.toDouble(),
                locationProvider = p.provider,
                locationSource = p.locationSource,
                locationFixAgeSeconds = p.locationFixAgeSeconds,
                isPrimaryLocation = (idx == 0),
                uploadStatus = "LOCAL_ONLY",
                capturedAtMillis = p.timestampMillis
            )
        }

        val signalDbm = if (net.transport.name == "WIFI") net.wifiRssiDbm else net.cellularDbm
        val signalLevel = if (net.transport.name == "WIFI") net.wifiSignalLevel else net.cellularLevel

        val record = FieldRecordEntity(
            recordGuid = d.recordGuid,
            level1ItemId = level1.id,
            level2ItemId = d.selectedChain.getOrNull(1)?.id,
            level3ItemId = d.selectedChain.getOrNull(2)?.id,
            selectedItemId = deepest.id,
            dropdownPathLabel = pathLabel,
            dropdownPathJson = pathJson,
            notes = d.notes.trim(),
            amount = d.amount,
            estimatedCost = d.estimatedCostText.toDoubleOrNull(),
            currencyCode = deepest.currencyCode,
            // Record location = Manually adjusted coordinate (Option B) OR FIRST UNDELETED photo's location
            latitude = if (d.hasManualLocation) d.manualLatitude else primary.latitude,
            longitude = if (d.hasManualLocation) d.manualLongitude else primary.longitude,
            altitudeMeters = primary.altitudeMeters,
            accuracyMeters = primary.accuracyMeters?.toDouble(),
            locationProvider = if (d.hasManualLocation) "MANUAL_MAP" else primary.provider,
            locationSource = if (d.hasManualLocation) LocationSource.MANUAL_ADJUSTED.name else primary.locationSource,
            locationFixAgeSeconds = if (d.hasManualLocation) 0 else primary.locationFixAgeSeconds,
            // Backup of original system-provided GPS whenever user manually adjusts location
            origLatitude = if (d.hasManualLocation) primary.latitude else null,
            origLongitude = if (d.hasManualLocation) primary.longitude else null,
            origAccuracyMeters = if (d.hasManualLocation) primary.accuracyMeters?.toDouble() else null,
            origLocationProvider = if (d.hasManualLocation) primary.provider else null,
            origLocationSource = if (d.hasManualLocation) primary.locationSource else null,
            usedSatellites = loc.usedSatelliteCount,
            totalSatellites = loc.totalSatelliteCount,
            networkTransport = net.transport.label,
            networkQualityLabel = net.cellularQualityLabel,
            cellularType = net.cellularNetworkType,
            signalDbm = signalDbm,
            signalLevel = signalLevel,
            downstreamKbps = net.downstreamBandwidthKbps,
            upstreamKbps = net.upstreamBandwidthKbps,
            capturedAtMillis = now,
            syncStatus = SyncStatus.PENDING,
            photos = photoEntities
        )

        viewModelScope.launch(Dispatchers.IO) {
            val formDurationMs = (now - d.startedAtMillis).coerceAtLeast(0L)
            dataStore.saveFieldRecord(record)
            _savedRecords.value = dataStore.getAllFieldRecords()
            _draft.value = FieldCaptureDraftState()

            TelemetryManager.logAnalytics(
                eventName = "record_saved",
                screenName = "CAPTURE",
                durationMs = formDurationMs,
                extras = mapOf(
                    "photoCount" to record.photos.size,
                    "dropdownDepth" to d.selectedChain.size,
                    "amount" to record.amount,
                    "locationSource" to record.locationSource,
                    "accuracyMeters" to (record.accuracyMeters ?: -1.0)
                )
            )

            val cfg = _appConfig.value
            val eligibility = NetworkQualityEvaluator.evaluate(networkState.value, cfg)
            if (eligibility.isEligible) {
                syncPendingRecordsInternal(force = false)
                onSaved("Yerel olarak kaydedildi ve sunucuya aktarıldı (${record.photos.size} fotoğraf).")
            } else {
                FieldSyncJobService.scheduleImmediateSync(
                    context = getApplication(),
                    wifiOnly = cfg.syncMinNetworkType.equals("WIFI_ONLY", ignoreCase = true)
                )
                onSaved("Yerel olarak kaydedildi (${record.photos.size} fotoğraf). Senkronizasyon kuyruğunda: ${eligibility.reason}")
            }
        }
    }

    fun deleteSavedRecord(record: FieldRecordEntity) {
        viewModelScope.launch(Dispatchers.IO) {
            _isBusy.value = true
            // 1. Delete local photo files from device storage
            record.photos.forEach { photo ->
                GeoPhotoManager.deleteLocalPhoto(getApplication(), photo.localUri)
            }
            // 2. Delete from local embedded DB
            dataStore.deleteFieldRecord(record.recordGuid)
            _savedRecords.value = dataStore.getAllFieldRecords()

            // 3. If synced to Oracle, also request remote deletion
            var remoteNote = ""
            if (record.syncStatus == SyncStatus.SYNCED) {
                val cfg = _appConfig.value
                val token = _authSession.value.accessToken
                val res = apiClient.deleteRecord(
                    baseUrl = cfg.apiBaseUrl,
                    bearerToken = token,
                    recordGuid = record.recordGuid,
                    connectTimeoutMs = cfg.httpConnectTimeoutMs,
                    readTimeoutMs = cfg.httpReadTimeoutMs
                )
                remoteNote = if (res.getOrDefault(false)) " ve Oracle sunucusundan silindi" else " (sunucu silme yanıtı alınamadı)"
            }
            _statusBanner.value = "Kayıt cihazdan$remoteNote."
            _isBusy.value = false
        }
    }

    // --- Backend Bootstrap & Sync ---
    fun refreshFromOracleApi() {
        viewModelScope.launch(Dispatchers.IO) {
            _isBusy.value = true
            val cfg = _appConfig.value
            val token = _authSession.value.accessToken
            val user = _authSession.value.username
            val result = apiClient.fetchBootstrap(
                baseUrl = cfg.apiBaseUrl,
                bearerToken = token,
                username = user,
                connectTimeoutMs = cfg.httpConnectTimeoutMs,
                readTimeoutMs = cfg.httpReadTimeoutMs
            )
            result.onSuccess { payload ->
                // Preserve local appearance/theme selections when syncing server policies
                val mergedConfig = payload.config.copy(
                    themeMode = cfg.themeMode,
                    colorScheme = cfg.colorScheme
                )
                dataStore.replaceDropdownItems(payload.dropdownItems)
                dataStore.saveAppConfig(mergedConfig)
                _dropdownItems.value = dataStore.getAllDropdownItems()
                _appConfig.value = mergedConfig
                FieldSyncJobService.schedulePeriodicSync(
                    context = getApplication(),
                    intervalMinutes = mergedConfig.syncIntervalMinutes,
                    wifiOnly = mergedConfig.syncMinNetworkType.equals("WIFI_ONLY", ignoreCase = true),
                    minPeriodicIntervalMinutes = mergedConfig.syncMinPeriodicIntervalMinutes
                )
                _statusBanner.value = "Oracle API'den ${payload.dropdownItems.size} liste öğesi ve ayarlar yüklendi."
            }.onFailure { err ->
                _statusBanner.value = "Bağlantı hatası: ${err.localizedMessage ?: "Sunucuya ulaşılamadı"} (yerel önbellek kullanılıyor)"
            }
            _isBusy.value = false
        }
    }

    fun syncPendingRecords(force: Boolean = false) {
        viewModelScope.launch(Dispatchers.IO) {
            _isBusy.value = true
            syncPendingRecordsInternal(force)
            _isBusy.value = false
        }
    }

    private suspend fun syncPendingRecordsInternal(force: Boolean) {
        val cfg = _appConfig.value
        val session = _authSession.value
        if (cfg.authEnabled && !session.isValidNow()) {
            _statusBanner.value = "Senkronizasyon duraklatıldı: 16 saatlik oturum süresi doldu. Lütfen tekrar giriş yapın."
            return
        }

        val pending = dataStore.getPendingFieldRecords()
        if (pending.isEmpty()) {
            _statusBanner.value = "Tüm kayıtlar zaten senkronize edilmiş."
            return
        }

        if (!force) {
            val eligibility = NetworkQualityEvaluator.evaluate(networkState.value, cfg)
            if (!eligibility.isEligible) {
                _statusBanner.value = "Senkronizasyon ertelendi: ${eligibility.reason}"
                return
            }
        }

        val syncStart = System.currentTimeMillis()
        val result = apiClient.uploadRecordsBatch(
            baseUrl = cfg.apiBaseUrl,
            bearerToken = session.accessToken,
            records = pending,
            connectTimeoutMs = cfg.httpConnectTimeoutMs,
            readTimeoutMs = cfg.httpReadTimeoutMs
        )
        val syncDuration = System.currentTimeMillis() - syncStart
        result.onSuccess { resp ->
            resp.syncedGuids.forEach { guid ->
                dataStore.updateRecordSyncStatus(guid, SyncStatus.SYNCED, null)
            }
            _savedRecords.value = dataStore.getAllFieldRecords()
            _statusBanner.value = "${resp.acceptedCount} kayıt Oracle API'ye aktarıldı (fotoğraflar cihazda saklandı)."
            TelemetryManager.logOperational(
                level = TelemetryLevel.INFO,
                category = "HTTP_SYNC",
                eventName = "records_batch_synced",
                message = "Synced ${resp.acceptedCount} record(s)",
                durationMs = syncDuration,
                httpMethod = "POST",
                httpPath = "/api/v1/records/batch",
                httpStatusCode = 200,
                extras = mapOf("acceptedCount" to resp.acceptedCount, "forced" to force)
            )
            TelemetryManager.flushQueuedTelemetry(getApplication(), networkState.value)
        }.onFailure { err ->
            pending.forEach { rec ->
                dataStore.updateRecordSyncStatus(rec.recordGuid, SyncStatus.FAILED, err.localizedMessage)
            }
            _savedRecords.value = dataStore.getAllFieldRecords()
            _statusBanner.value = "Senkronizasyon başarısız: ${err.localizedMessage ?: "Ağ hatası"}"
            TelemetryManager.logOperational(
                level = TelemetryLevel.ERROR,
                category = "HTTP_SYNC",
                eventName = "records_batch_failed",
                message = err.localizedMessage ?: "Sync error",
                durationMs = syncDuration,
                httpMethod = "POST",
                httpPath = "/api/v1/records/batch",
                extras = mapOf("pendingCount" to pending.size)
            )
        }
    }

    fun runPhotoRetentionCleanupNow() {
        viewModelScope.launch(Dispatchers.IO) {
            val days = _appConfig.value.photoRetentionDays
            val cutoff = System.currentTimeMillis() - (days.toLong() * 24L * 3600_000L)
            val expired = dataStore.getExpiredSyncedPhotos(cutoff)
            var deleted = 0
            expired.forEach { photo ->
                if (GeoPhotoManager.deleteLocalPhoto(getApplication(), photo.localUri)) {
                    deleted++
                }
                dataStore.markPhotoLocalFileDeleted(photo.photoGuid)
            }
            _statusBanner.value = "Temizlik tamamlandı: $deleted eski yerel fotoğraf silindi (saklama süresi: $days gün)."
        }
    }

    // --- Configuration Updates ---
    fun updateConfig(transform: (AppConfig) -> AppConfig) {
        val updated = transform(_appConfig.value)
        _appConfig.value = updated
        viewModelScope.launch(Dispatchers.IO) {
            dataStore.saveAppConfig(updated)
            FieldSyncJobService.schedulePeriodicSync(
                context = getApplication(),
                intervalMinutes = updated.syncIntervalMinutes,
                wifiOnly = updated.syncMinNetworkType.equals("WIFI_ONLY", ignoreCase = true),
                minPeriodicIntervalMinutes = updated.syncMinPeriodicIntervalMinutes
            )
        }
    }

    // --- LDAP + SMS OTP Auth (16h validity, disabled by default for testing) ---
    fun startLdapLogin(username: String, password: String) {
        viewModelScope.launch(Dispatchers.IO) {
            _isBusy.value = true
            val cfg = _appConfig.value
            val res = apiClient.startLdapLogin(
                baseUrl = cfg.apiBaseUrl,
                username = username,
                password = password,
                connectTimeoutMs = cfg.httpConnectTimeoutMs,
                readTimeoutMs = cfg.httpReadTimeoutMs
            )
            res.onSuccess { otp ->
                _pendingOtpChallenge.value = otp
                val hint = if (otp.debugOtpCode != null) " [Test Kodu: ${otp.debugOtpCode}]" else ""
                _statusBanner.value = "SMS doğrulama kodu ${otp.maskedPhone} numarasına gönderildi.$hint"
            }.onFailure { err ->
                _statusBanner.value = "LDAP girişi başarısız: ${err.localizedMessage}"
            }
            _isBusy.value = false
        }
    }

    fun verifySmsOtp(username: String, code: String) {
        val challenge = _pendingOtpChallenge.value ?: return
        viewModelScope.launch(Dispatchers.IO) {
            _isBusy.value = true
            val cfg = _appConfig.value
            val res = apiClient.verifySmsOtp(
                baseUrl = cfg.apiBaseUrl,
                otpId = challenge.otpId,
                username = username,
                code = code,
                connectTimeoutMs = cfg.httpConnectTimeoutMs,
                readTimeoutMs = cfg.httpReadTimeoutMs
            )
            res.onSuccess { verified ->
                val session = AuthSessionState(
                    isAuthenticated = true,
                    username = verified.username,
                    accessToken = verified.accessToken,
                    sessionGuid = verified.sessionGuid,
                    expiresAtMillis = verified.expiresAtMillis
                )
                dataStore.saveAuthSession(session)
                _authSession.value = session
                _pendingOtpChallenge.value = null
                _statusBanner.value = "${verified.username} olarak giriş yapıldı (${_appConfig.value.authSessionValidityHours} saat geçerli)."
            }.onFailure { err ->
                _statusBanner.value = "SMS doğrulama başarısız: ${err.localizedMessage}"
            }
            _isBusy.value = false
        }
    }

    fun logout() {
        viewModelScope.launch(Dispatchers.IO) {
            dataStore.clearAuthSession()
            _authSession.value = AuthSessionState()
            _pendingOtpChallenge.value = null
            _statusBanner.value = "Oturum kapatıldı."
        }
    }

    override fun onCleared() {
        super.onCleared()
        locationManager.stopTracking()
        networkManager.stopMonitoring()
    }
}

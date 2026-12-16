package com.androsensor.sync

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import com.androsensor.api.InfoTrackApiClient
import com.androsensor.camera.GeoPhotoManager
import com.androsensor.data.SqliteFieldDataStore
import com.androsensor.data.SyncStatus
import com.androsensor.data.TelemetryLevel
import com.androsensor.network.NetworkTelemetryManager
import com.androsensor.telemetry.TelemetryManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Periodic Android JobService (API 24+ / Android 7-17 compatible) that:
 * 1. Verifies network quality against Oracle-configured thresholds.
 * 2. Syncs pending field records + photo metadata to the .NET 10 Oracle REST API.
 * 3. Cleans up local device photos older than PHOTO_RETENTION_DAYS once synced.
 */
class FieldSyncJobService : JobService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var runningJob: Job? = null

    override fun onStartJob(params: JobParameters?): Boolean {
        runningJob = serviceScope.launch {
            try {
                val store = SqliteFieldDataStore(applicationContext)
                val config = store.getAppConfig()
                val session = store.getAuthSession()

                // 1. Photo retention cleanup
                val cutoffMillis = System.currentTimeMillis() - (config.photoRetentionDays.toLong() * 24L * 3600_000L)
                val expiredPhotos = store.getExpiredSyncedPhotos(cutoffMillis)
                expiredPhotos.forEach { photo ->
                    GeoPhotoManager.deleteLocalPhoto(applicationContext, photo.localUri)
                    store.markPhotoLocalFileDeleted(photo.photoGuid)
                }

                // 2. Skip upload if auth is enabled and 16-hour session expired
                if (config.authEnabled && !session.isValidNow()) {
                    jobFinished(params, true)
                    return@launch
                }

                // 3. Evaluate live network quality
                val netMgr = NetworkTelemetryManager(applicationContext)
                netMgr.startMonitoring()
                delay(400)
                val netState = netMgr.state.value
                netMgr.stopMonitoring()

                // Always flush Layer 1 crash logs immediately on any network, and Layer 2/3 if quality passes
                TelemetryManager.flushQueuedTelemetry(applicationContext, netState)

                val pending = store.getPendingFieldRecords()
                if (pending.isEmpty()) {
                    jobFinished(params, false)
                    return@launch
                }

                val eligibility = NetworkQualityEvaluator.evaluate(netState, config)
                if (!eligibility.isEligible) {
                    TelemetryManager.logOperational(
                        level = TelemetryLevel.INFO,
                        category = "BG_SYNC",
                        eventName = "job_deferred_network",
                        message = eligibility.reason
                    )
                    jobFinished(params, true)
                    return@launch
                }

                val api = InfoTrackApiClient()
                val result = api.uploadRecordsBatch(
                    baseUrl = config.apiBaseUrl,
                    bearerToken = session.accessToken,
                    records = pending,
                    connectTimeoutMs = config.httpConnectTimeoutMs,
                    readTimeoutMs = config.httpReadTimeoutMs
                )
                result.onSuccess { resp ->
                    resp.syncedGuids.forEach { guid ->
                        store.updateRecordSyncStatus(guid, SyncStatus.SYNCED, null)
                    }
                    TelemetryManager.logOperational(
                        level = TelemetryLevel.INFO,
                        category = "BG_SYNC",
                        eventName = "job_sync_success",
                        message = "Background synced ${resp.acceptedCount} record(s)",
                        httpMethod = "POST",
                        httpPath = "/api/v1/records/batch",
                        httpStatusCode = 200
                    )
                    jobFinished(params, false)
                }.onFailure { err ->
                    pending.forEach { rec ->
                        store.updateRecordSyncStatus(rec.recordGuid, SyncStatus.FAILED, err.localizedMessage)
                    }
                    TelemetryManager.logNonFatal("BG_SYNC", "Background sync failed: ${err.localizedMessage}", err)
                    jobFinished(params, true)
                }
            } catch (_: CancellationException) {
                // Normal JobScheduler stop/reschedule cancellation — not an error.
            } catch (ex: Exception) {
                TelemetryManager.logNonFatal("BG_SYNC", "Unhandled JobService error", ex)
                jobFinished(params, true)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean {
        runningJob?.cancel()
        return true
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceScope.cancel()
    }

    companion object {
        private const val JOB_ID_PERIODIC = 4102
        private const val JOB_ID_IMMEDIATE = 4103

        fun schedulePeriodicSync(
            context: Context,
            intervalMinutes: Int,
            wifiOnly: Boolean,
            minPeriodicIntervalMinutes: Int = 15
        ) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return
            val component = ComponentName(context, FieldSyncJobService::class.java)
            val effectiveFloorMin = minPeriodicIntervalMinutes.coerceAtLeast(15)
            val periodMs = (intervalMinutes.coerceAtLeast(effectiveFloorMin).toLong()) * 60_000L
            val networkType = if (wifiOnly) JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY

            val info = JobInfo.Builder(JOB_ID_PERIODIC, component)
                .setRequiredNetworkType(networkType)
                .setPeriodic(periodMs)
                .setPersisted(true)
                .build()

            scheduler.schedule(info)
        }

        /**
         * One-shot network-triggered sync job scheduled whenever a record is saved offline.
         * Fires automatically as soon as connectivity returns (survives device reboots).
         */
        fun scheduleImmediateSync(context: Context, wifiOnly: Boolean) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return
            val component = ComponentName(context, FieldSyncJobService::class.java)
            val networkType = if (wifiOnly) JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY

            val info = JobInfo.Builder(JOB_ID_IMMEDIATE, component)
                .setRequiredNetworkType(networkType)
                .setBackoffCriteria(30_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setPersisted(true)
                .build()

            scheduler.schedule(info)
        }
    }
}

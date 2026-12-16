package com.androsensor.telemetry

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import com.androsensor.BuildConfig
import com.androsensor.api.InfoTrackApiClient
import com.androsensor.data.SqliteFieldDataStore
import com.androsensor.data.TelemetryLayer
import com.androsensor.data.TelemetryLevel
import com.androsensor.data.TelemetryLogEntity
import com.androsensor.network.NetworkUiState
import com.androsensor.sync.NetworkQualityEvaluator
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.util.ArrayDeque
import java.util.UUID
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Self-hosted, GMS-free Three-Layer Telemetry Manager for SİZ (Android 7–17).
 * - Layer 1 (CRASH): UncaughtExceptionHandler -> crash file cache + Android 11+ ApplicationExitInfo
 *   (ANR, Native JNI crash, Low-Memory kill, System crash) + non-fatal Throwable reports with 25-item breadcrumb trail.
 * - Layer 2 (OPERATIONAL): API HTTP codes/latency, SQLite errors, sync retries, GPS fallback/recovery.
 * - Layer 3 (ANALYTICS): Screen navigation, form completion duration, dropdown clears, GPS pin drag distance (m).
 */
object TelemetryManager {

    private const val CRASH_DIR = "crashes"
    private const val PREF_LAST_EXIT_TS = "last_processed_exit_ts"
    private const val MAX_BREADCRUMBS = 25

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val breadcrumbs = ArrayDeque<String>(MAX_BREADCRUMBS)
    @Volatile
    private var initialized = false
    @Volatile
    private var appContext: Context? = null
    @Volatile
    private var currentScreen: String = "CAPTURE"

    fun initialize(context: Context) {
        if (initialized) return
        synchronized(this) {
            if (initialized) return
            val app = context.applicationContext
            appContext = app
            installUncaughtExceptionHandler(app)
            initialized = true
            scope.launch {
                collectPendingCrashFilesAndSystemExits(app)
                flushCrashLogsImmediately(app)
            }
        }
    }

    fun setCurrentScreen(screenName: String) {
        currentScreen = screenName
        recordBreadcrumb("SCREEN", screenName)
    }

    fun recordBreadcrumb(tag: String, message: String) {
        synchronized(breadcrumbs) {
            if (breadcrumbs.size >= MAX_BREADCRUMBS) {
                breadcrumbs.removeFirst()
            }
            breadcrumbs.addLast("${System.currentTimeMillis()}|$tag|$message")
        }
    }

    private fun snapshotBreadcrumbsJson(): JSONArray {
        val arr = JSONArray()
        synchronized(breadcrumbs) {
            breadcrumbs.forEach { arr.put(it) }
        }
        return arr
    }

    private fun installUncaughtExceptionHandler(app: Context) {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try {
                val crashDir = File(app.filesDir, CRASH_DIR).apply { mkdirs() }
                val sw = StringWriter()
                throwable.printStackTrace(PrintWriter(sw))
                val payload = JSONObject().apply {
                    put("thread", thread.name)
                    put("breadcrumbs", snapshotBreadcrumbsJson())
                }
                val crashObj = JSONObject().apply {
                    put("logGuid", UUID.randomUUID().toString())
                    put("category", "UNCAUGHT_EXCEPTION")
                    put("eventName", throwable.javaClass.name)
                    put("message", throwable.localizedMessage ?: throwable.toString())
                    put("stackTrace", sw.toString())
                    put("payloadJson", payload.toString())
                    put("screenName", currentScreen)
                    put("occurredAtMillis", System.currentTimeMillis())
                }
                File(crashDir, "crash_${System.currentTimeMillis()}.json").writeText(crashObj.toString())
            } catch (_: Throwable) {
                // Never crash inside crash handler
            } finally {
                previous?.uncaughtException(thread, throwable)
            }
        }
    }

    private fun collectPendingCrashFilesAndSystemExits(app: Context) {
        val store = SqliteFieldDataStore(app)
        val cfg = store.getAppConfig()
        val session = store.getAuthSession()
        val username = session.username ?: "TEST_USER"

        // 1. Ingest crash files written synchronously by UncaughtExceptionHandler before process death
        val crashDir = File(app.filesDir, CRASH_DIR)
        crashDir.listFiles()?.forEach { file ->
            runCatching {
                val obj = JSONObject(file.readText())
                store.insertTelemetryLog(
                    TelemetryLogEntity(
                        logGuid = obj.optString("logGuid", UUID.randomUUID().toString()),
                        layer = TelemetryLayer.CRASH.name,
                        logLevel = TelemetryLevel.FATAL.name,
                        category = obj.optString("category", "UNCAUGHT_EXCEPTION"),
                        eventName = obj.optString("eventName", "Crash"),
                        message = obj.optString("message", "Uncaught exception"),
                        stackTrace = obj.optString("stackTrace", ""),
                        payloadJson = obj.optString("payloadJson", null),
                        username = username,
                        deviceId = deviceLabel(),
                        appVersion = appVersionLabel(),
                        osVersion = osVersionLabel(),
                        screenName = obj.optString("screenName", null),
                        httpMethod = null,
                        httpPath = null,
                        httpStatusCode = null,
                        durationMs = null,
                        occurredAtMillis = obj.optLong("occurredAtMillis", System.currentTimeMillis())
                    ),
                    cfg.telemetryLocalMaxRows
                )
                file.delete()
            }
        }

        // 2. Android 11+ (API 30+): Capture OS-level ANRs, Native JNI crashes, Low-Memory kills
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            runCatching {
                val prefs = app.getSharedPreferences("siz_telemetry_prefs", Context.MODE_PRIVATE)
                val lastSeenTs = prefs.getLong(PREF_LAST_EXIT_TS, 0L)
                val am = app.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return@runCatching
                val exits = am.getHistoricalProcessExitReasons(app.packageName, 0, 5)
                var maxTs = lastSeenTs

                exits.forEach { info ->
                    if (info.timestamp <= lastSeenTs) return@forEach
                    if (info.timestamp > maxTs) maxTs = info.timestamp

                    val category = when (info.reason) {
                        ApplicationExitInfo.REASON_ANR -> "SYSTEM_ANR"
                        ApplicationExitInfo.REASON_CRASH_NATIVE -> "SYSTEM_NATIVE_CRASH"
                        ApplicationExitInfo.REASON_LOW_MEMORY -> "SYSTEM_LOW_MEMORY"
                        ApplicationExitInfo.REASON_CRASH -> "SYSTEM_JAVA_CRASH"
                        else -> null
                    } ?: return@forEach

                    val traceExcerpt = runCatching {
                        info.traceInputStream?.bufferedReader()?.use { it.readText().take(8000) }
                    }.getOrNull()

                    val payload = JSONObject().apply {
                        put("reasonCode", info.reason)
                        put("status", info.status)
                        put("pssKb", info.pss)
                        put("rssKb", info.rss)
                        put("importance", info.importance)
                    }.toString()

                    store.insertTelemetryLog(
                        TelemetryLogEntity(
                            logGuid = UUID.randomUUID().toString(),
                            layer = TelemetryLayer.CRASH.name,
                            logLevel = if (info.reason == ApplicationExitInfo.REASON_LOW_MEMORY) TelemetryLevel.WARN.name else TelemetryLevel.FATAL.name,
                            category = category,
                            eventName = "ProcessExit:${category}",
                            message = info.description ?: "Android OS process exit ($category)",
                            stackTrace = traceExcerpt,
                            payloadJson = payload,
                            username = username,
                            deviceId = deviceLabel(),
                            appVersion = appVersionLabel(),
                            osVersion = osVersionLabel(),
                            screenName = null,
                            httpMethod = null,
                            httpPath = null,
                            httpStatusCode = null,
                            durationMs = null,
                            occurredAtMillis = info.timestamp
                        ),
                        cfg.telemetryLocalMaxRows
                    )
                }

                if (maxTs > lastSeenTs) {
                    prefs.edit().putLong(PREF_LAST_EXIT_TS, maxTs).apply()
                }
            }
        }
    }

    fun logNonFatal(
        category: String,
        message: String,
        throwable: Throwable? = null,
        extras: Map<String, Any?> = emptyMap()
    ) {
        recordBreadcrumb("ERROR", "$category: $message")
        val app = appContext ?: return
        scope.launch {
            runCatching {
                val store = SqliteFieldDataStore(app)
                val cfg = store.getAppConfig()
                if (!cfg.telemetryEnabled) return@launch
                val sw = StringWriter()
                throwable?.printStackTrace(PrintWriter(sw))
                val payload = JSONObject().apply {
                    extras.forEach { (k, v) -> put(k, v) }
                    put("breadcrumbs", snapshotBreadcrumbsJson())
                }
                store.insertTelemetryLog(
                    TelemetryLogEntity(
                        logGuid = UUID.randomUUID().toString(),
                        layer = TelemetryLayer.CRASH.name,
                        logLevel = TelemetryLevel.ERROR.name,
                        category = category,
                        eventName = throwable?.javaClass?.simpleName ?: category,
                        message = message.take(1900),
                        stackTrace = sw.toString().ifBlank { null },
                        payloadJson = payload.toString(),
                        username = store.getAuthSession().username ?: "TEST_USER",
                        deviceId = deviceLabel(),
                        appVersion = appVersionLabel(),
                        osVersion = osVersionLabel(),
                        screenName = currentScreen,
                        httpMethod = null,
                        httpPath = null,
                        httpStatusCode = null,
                        durationMs = null,
                        occurredAtMillis = System.currentTimeMillis()
                    ),
                    cfg.telemetryLocalMaxRows
                )
            }
        }
    }

    fun logOperational(
        level: TelemetryLevel,
        category: String,
        eventName: String,
        message: String,
        durationMs: Long? = null,
        httpMethod: String? = null,
        httpPath: String? = null,
        httpStatusCode: Int? = null,
        extras: Map<String, Any?> = emptyMap()
    ) {
        recordBreadcrumb(category, "$eventName: $message")
        val app = appContext ?: return
        scope.launch {
            runCatching {
                val store = SqliteFieldDataStore(app)
                val cfg = store.getAppConfig()
                if (!cfg.telemetryEnabled) return@launch
                val minLevel = TelemetryLevel.fromName(cfg.telemetryMinLogLevel)
                if (level.rank < minLevel.rank) return@launch

                val payload = if (extras.isEmpty()) null else JSONObject().apply {
                    extras.forEach { (k, v) -> put(k, v) }
                }.toString()

                store.insertTelemetryLog(
                    TelemetryLogEntity(
                        logGuid = UUID.randomUUID().toString(),
                        layer = TelemetryLayer.OPERATIONAL.name,
                        logLevel = level.name,
                        category = category,
                        eventName = eventName,
                        message = message.take(1900),
                        stackTrace = null,
                        payloadJson = payload,
                        username = store.getAuthSession().username ?: "TEST_USER",
                        deviceId = deviceLabel(),
                        appVersion = appVersionLabel(),
                        osVersion = osVersionLabel(),
                        screenName = currentScreen,
                        httpMethod = httpMethod,
                        httpPath = httpPath,
                        httpStatusCode = httpStatusCode,
                        durationMs = durationMs,
                        occurredAtMillis = System.currentTimeMillis()
                    ),
                    cfg.telemetryLocalMaxRows
                )
            }
        }
    }

    fun logAnalytics(
        eventName: String,
        screenName: String = currentScreen,
        durationMs: Long? = null,
        extras: Map<String, Any?> = emptyMap()
    ) {
        recordBreadcrumb("UX", "$screenName:$eventName")
        val app = appContext ?: return
        scope.launch {
            runCatching {
                val store = SqliteFieldDataStore(app)
                val cfg = store.getAppConfig()
                if (!cfg.telemetryEnabled || !cfg.telemetryAnalyticsEnabled) return@launch

                val payload = if (extras.isEmpty()) null else JSONObject().apply {
                    extras.forEach { (k, v) -> put(k, v) }
                }.toString()

                store.insertTelemetryLog(
                    TelemetryLogEntity(
                        logGuid = UUID.randomUUID().toString(),
                        layer = TelemetryLayer.ANALYTICS.name,
                        logLevel = TelemetryLevel.INFO.name,
                        category = "USER_BEHAVIOR",
                        eventName = eventName,
                        message = null,
                        stackTrace = null,
                        payloadJson = payload,
                        username = store.getAuthSession().username ?: "TEST_USER",
                        deviceId = deviceLabel(),
                        appVersion = appVersionLabel(),
                        osVersion = osVersionLabel(),
                        screenName = screenName,
                        httpMethod = null,
                        httpPath = null,
                        httpStatusCode = null,
                        durationMs = durationMs,
                        occurredAtMillis = System.currentTimeMillis()
                    ),
                    cfg.telemetryLocalMaxRows
                )
            }
        }
    }

    /**
     * Layer 1 CRASH logs upload immediately on ANY available internet connection.
     */
    suspend fun flushCrashLogsImmediately(context: Context) {
        runCatching {
            val store = SqliteFieldDataStore(context)
            val cfg = store.getAppConfig()
            val session = store.getAuthSession()
            if (cfg.authEnabled && !session.isValidNow()) return
            val crashes = store.getPendingTelemetryLogs(listOf(TelemetryLayer.CRASH.name), cfg.telemetryBatchSize)
            if (crashes.isEmpty()) return

            val api = InfoTrackApiClient()
            val res = api.uploadTelemetryBatch(
                baseUrl = cfg.apiBaseUrl,
                bearerToken = session.accessToken,
                logs = crashes,
                connectTimeoutMs = cfg.httpConnectTimeoutMs,
                readTimeoutMs = cfg.httpReadTimeoutMs
            )
            res.onSuccess { accepted -> store.deleteTelemetryLogsByGuids(accepted) }
        }
    }

    /**
     * Layer 2 (OPERATIONAL) & Layer 3 (ANALYTICS) upload as GZIP batches when network quality meets Oracle rules.
     */
    suspend fun flushQueuedTelemetry(context: Context, networkState: NetworkUiState) {
        runCatching {
            val store = SqliteFieldDataStore(context)
            val cfg = store.getAppConfig()
            val session = store.getAuthSession()
            if (cfg.authEnabled && !session.isValidNow()) return

            // Always try CRASH logs first if connected at all
            if (networkState.isConnected) {
                flushCrashLogsImmediately(context)
            }

            val eligibility = NetworkQualityEvaluator.evaluate(networkState, cfg)
            if (!eligibility.isEligible) return

            val queued = store.getPendingTelemetryLogs(
                listOf(TelemetryLayer.OPERATIONAL.name, TelemetryLayer.ANALYTICS.name),
                cfg.telemetryBatchSize
            )
            if (queued.isEmpty()) return

            val api = InfoTrackApiClient()
            val res = api.uploadTelemetryBatch(
                baseUrl = cfg.apiBaseUrl,
                bearerToken = session.accessToken,
                logs = queued,
                connectTimeoutMs = cfg.httpConnectTimeoutMs,
                readTimeoutMs = cfg.httpReadTimeoutMs
            )
            res.onSuccess { accepted -> store.deleteTelemetryLogsByGuids(accepted) }
        }
    }

    fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLon / 2) * sin(dLon / 2)
        return r * 2.0 * atan2(sqrt(a), sqrt(1.0 - a))
    }

    private fun deviceLabel(): String = "${Build.MANUFACTURER}-${Build.MODEL}"
    private fun appVersionLabel(): String = "v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"
    private fun osVersionLabel(): String = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"
}

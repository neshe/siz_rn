package com.androsensor.api

import android.os.Build
import com.androsensor.BuildConfig
import com.androsensor.data.AppConfig
import com.androsensor.data.DropdownItem
import com.androsensor.data.FieldRecordEntity
import com.androsensor.data.TelemetryLogEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.GZIPOutputStream

data class BootstrapPayload(
    val config: AppConfig,
    val dropdownItems: List<DropdownItem>
)

data class LdapLoginResult(
    val otpId: String,
    val maskedPhone: String,
    val expiresInSeconds: Int,
    val debugOtpCode: String?
)

data class VerifySmsResult(
    val accessToken: String,
    val sessionGuid: String,
    val username: String,
    val expiresAtMillis: Long
)

data class BatchSyncResult(
    val acceptedCount: Int,
    val syncedGuids: List<String>,
    val errors: List<String>
)

class InfoTrackApiClient {

    suspend fun fetchBootstrap(
        baseUrl: String,
        bearerToken: String?,
        username: String? = null,
        connectTimeoutMs: Int = 8000,
        readTimeoutMs: Int = 15000
    ): Result<BootstrapPayload> =
        withContext(Dispatchers.IO) {
            runCatching {
                val query = if (!username.isNullOrBlank()) "?username=${java.net.URLEncoder.encode(username, "UTF-8")}" else ""
                val json = getJson("${baseUrl.trimEnd('/')}/api/v1/bootstrap$query", bearerToken, connectTimeoutMs, readTimeoutMs)
                val cfgObj = json.getJSONObject("config")
                val config = AppConfig(
                    apiBaseUrl = baseUrl.trimEnd('/'),
                    authEnabled = cfgObj.optBoolean("authEnabled", false),
                    authSessionValidityHours = cfgObj.optInt("authSessionValidityHours", 16),
                    authSmsOtpExpiryMinutes = cfgObj.optInt("authSmsOtpExpiryMinutes", 5),
                    authMaxOtpAttempts = cfgObj.optInt("authMaxOtpAttempts", 5),
                    photoRetentionDays = cfgObj.optInt("photoRetentionDays", 30),
                    photoQualityLevel = cfgObj.optString("photoQualityLevel", "BALANCED"),
                    cameraAfTimeoutMs = cfgObj.optInt("cameraAfTimeoutMs", 900),
                    gpsRequiredAccuracyMeters = cfgObj.optDouble("gpsRequiredAccuracyMeters", 15.0),
                    gpsBlockOnPoorAccuracy = cfgObj.optBoolean("gpsBlockOnPoorAccuracy", false),
                    gpsBreadcrumbIntervalSeconds = cfgObj.optInt("gpsBreadcrumbIntervalSeconds", 10),
                    gpsLiveFreshnessSeconds = cfgObj.optInt("gpsLiveFreshnessSeconds", 30),
                    gpsBreadcrumbRetentionMinutes = cfgObj.optInt("gpsBreadcrumbRetentionMinutes", 60),
                    gpsCacheFallbackEnabled = cfgObj.optBoolean("gpsCacheFallbackEnabled", true),
                    gpsCacheMaxAgeMinutes = cfgObj.optInt("gpsCacheMaxAgeMinutes", 15),
                    gpsRecoveryEnabled = cfgObj.optBoolean("gpsRecoveryEnabled", true),
                    gpsRecoveryWindowMinutes = cfgObj.optInt("gpsRecoveryWindowMinutes", 10),
                    syncMinNetworkType = cfgObj.optString("syncMinNetworkType", "CELLULAR_4G"),
                    syncRequireValidatedInternet = cfgObj.optBoolean("syncRequireValidatedInternet", true),
                    syncMinSignalLevel = cfgObj.optInt("syncMinSignalLevel", 2),
                    syncMinDownstreamKbps = cfgObj.optInt("syncMinDownstreamKbps", 500),
                    syncMinUpstreamKbps = cfgObj.optInt("syncMinUpstreamKbps", 250),
                    syncIntervalMinutes = cfgObj.optInt("syncIntervalMinutes", 15),
                    syncMinPeriodicIntervalMinutes = cfgObj.optInt("syncMinPeriodicIntervalMinutes", 15),
                    httpConnectTimeoutMs = cfgObj.optInt("httpConnectTimeoutMs", 8000),
                    httpReadTimeoutMs = cfgObj.optInt("httpReadTimeoutMs", 15000),
                    mapTileUrlTemplate = cfgObj.optString("mapTileUrlTemplate", "https://tile.openstreetmap.org/{z}/{x}/{y}.png"),
                    mapDefaultCenterLat = cfgObj.optDouble("mapDefaultCenterLat", 39.9208),
                    mapDefaultCenterLon = cfgObj.optDouble("mapDefaultCenterLon", 32.8541),
                    fileUploadEnabled = cfgObj.optBoolean("fileUploadEnabled", false),
                    fileUploadApiUrl = cfgObj.optString("fileUploadApiUrl", "https://files.example.local/api/v1/fileupload"),
                    showDebugTabs = cfgObj.optBoolean("showDebugTabs", false),
                    telemetryEnabled = cfgObj.optBoolean("telemetryEnabled", true),
                    telemetryMinLogLevel = cfgObj.optString("telemetryMinLogLevel", "INFO"),
                    telemetryAnalyticsEnabled = cfgObj.optBoolean("telemetryAnalyticsEnabled", true),
                    telemetryBatchSize = cfgObj.optInt("telemetryBatchSize", 100),
                    telemetryLocalMaxRows = cfgObj.optInt("telemetryLocalMaxRows", 2000),
                    apiLogEnabled = cfgObj.optBoolean("apiLogEnabled", true),
                    lastBootstrapSyncMillis = System.currentTimeMillis()
                )

                val itemsArr = json.getJSONArray("dropdownItems")
                val items = buildList {
                    for (i in 0 until itemsArr.length()) {
                        val o = itemsArr.getJSONObject(i)
                        add(
                            DropdownItem(
                                id = o.getLong("id"),
                                parentId = if (o.isNull("parentId")) null else o.getLong("parentId"),
                                levelNo = o.getInt("levelNo"),
                                code = o.getString("code"),
                                name = o.getString("name"),
                                description = o.optString("description", "").ifEmpty { null },
                                sortOrder = o.optInt("sortOrder", 0),
                                isActive = o.optBoolean("isActive", true),
                                defaultUnitCost = if (o.isNull("defaultUnitCost")) null else o.getDouble("defaultUnitCost"),
                                currencyCode = o.optString("currencyCode", "USD"),
                                spareStr1 = o.optString("spareStr1", "").ifEmpty { null },
                                spareStr2 = o.optString("spareStr2", "").ifEmpty { null },
                                spareStr3 = o.optString("spareStr3", "").ifEmpty { null },
                                spareNum1 = if (o.isNull("spareNum1")) null else o.getDouble("spareNum1"),
                                spareNum2 = if (o.isNull("spareNum2")) null else o.getDouble("spareNum2"),
                                spareNum3 = if (o.isNull("spareNum3")) null else o.getDouble("spareNum3"),
                                spareFlag1 = if (o.isNull("spareFlag1")) null else o.getBoolean("spareFlag1"),
                                spareFlag2 = if (o.isNull("spareFlag2")) null else o.getBoolean("spareFlag2"),
                                extraJson = o.optString("extraJson", "").ifEmpty { null }
                            )
                        )
                    }
                }
                BootstrapPayload(config = config, dropdownItems = items)
            }
        }

    suspend fun uploadRecordsBatch(
        baseUrl: String,
        bearerToken: String?,
        records: List<FieldRecordEntity>,
        connectTimeoutMs: Int = 8000,
        readTimeoutMs: Int = 15000
    ): Result<BatchSyncResult> = withContext(Dispatchers.IO) {
        runCatching {
            val arr = JSONArray()
            records.forEach { rec ->
                val photosArr = JSONArray()
                rec.photos.forEach { p ->
                    photosArr.put(
                        JSONObject().apply {
                            put("photoGuid", p.photoGuid)
                            put("sequenceNo", p.sequenceNo)
                            put("fileName", p.fileName)
                            put("localDevicePath", p.localUri)
                            put("fileSizeBytes", p.fileSizeBytes)
                            put("mimeType", "image/jpeg")
                            putOpt("latitude", p.latitude)
                            putOpt("longitude", p.longitude)
                            putOpt("altitudeMeters", p.altitudeMeters)
                            putOpt("accuracyMeters", p.accuracyMeters)
                            putOpt("locationProvider", p.locationProvider)
                            put("locationSource", p.locationSource)
                            putOpt("locationFixAgeSeconds", p.locationFixAgeSeconds)
                            put("isPrimaryLocation", p.isPrimaryLocation)
                            // First test version: metadata only, photo kept locally on device
                            put("uploadStatus", "LOCAL_ONLY")
                            put("capturedAt", formatIsoUtc(p.capturedAtMillis))
                        }
                    )
                }

                arr.put(
                    JSONObject().apply {
                        put("recordGuid", rec.recordGuid)
                        put("deviceId", "${Build.MANUFACTURER}-${Build.MODEL}")
                        put("level1ItemId", rec.level1ItemId)
                        putOpt("level2ItemId", rec.level2ItemId)
                        putOpt("level3ItemId", rec.level3ItemId)
                        put("selectedItemId", rec.selectedItemId)
                        put("dropdownPathJson", rec.dropdownPathJson)
                        put("notes", rec.notes)
                        put("amount", rec.amount)
                        putOpt("estimatedCost", rec.estimatedCost)
                        put("currencyCode", rec.currencyCode)
                        putOpt("latitude", rec.latitude)
                        putOpt("longitude", rec.longitude)
                        putOpt("altitudeMeters", rec.altitudeMeters)
                        putOpt("accuracyMeters", rec.accuracyMeters)
                        putOpt("locationProvider", rec.locationProvider)
                        put("locationSource", rec.locationSource)
                        putOpt("locationFixAgeSeconds", rec.locationFixAgeSeconds)
                        putOpt("origLatitude", rec.origLatitude)
                        putOpt("origLongitude", rec.origLongitude)
                        putOpt("origAccuracyMeters", rec.origAccuracyMeters)
                        putOpt("origLocationProvider", rec.origLocationProvider)
                        putOpt("origLocationSource", rec.origLocationSource)
                        putOpt("usedSatellites", rec.usedSatellites)
                        putOpt("totalSatellites", rec.totalSatellites)
                        putOpt("recoveryLatitude", rec.recoveryLatitude)
                        putOpt("recoveryLongitude", rec.recoveryLongitude)
                        putOpt("recoveryAccuracyMeters", rec.recoveryAccuracyMeters)
                        if (rec.recoveryCapturedAtMillis != null) {
                            put("recoveryCapturedAt", formatIsoUtc(rec.recoveryCapturedAtMillis))
                        }
                        putOpt("networkTransport", rec.networkTransport)
                        putOpt("networkQualityLabel", rec.networkQualityLabel)
                        putOpt("cellularType", rec.cellularType)
                        putOpt("signalDbm", rec.signalDbm)
                        putOpt("signalLevel", rec.signalLevel)
                        putOpt("downstreamKbps", rec.downstreamKbps)
                        putOpt("upstreamKbps", rec.upstreamKbps)
                        put("capturedAt", formatIsoUtc(rec.capturedAtMillis))
                        put("photos", photosArr)
                    }
                )
            }

            val body = JSONObject().put("records", arr)
            val resp = postJson("${baseUrl.trimEnd('/')}/api/v1/records/batch", body, bearerToken, connectTimeoutMs, readTimeoutMs)
            val syncedArr = resp.optJSONArray("syncedRecordGuids") ?: JSONArray()
            val synced = buildList {
                for (i in 0 until syncedArr.length()) add(syncedArr.getString(i))
            }
            val errArr = resp.optJSONArray("errors") ?: JSONArray()
            val errors = buildList {
                for (i in 0 until errArr.length()) add(errArr.getString(i))
            }
            BatchSyncResult(
                acceptedCount = resp.optInt("acceptedCount", synced.size),
                syncedGuids = synced,
                errors = errors
            )
        }
    }

    /**
     * Uploads a GZIP-compressed batch of Android telemetry logs (CRASH / OPERATIONAL / ANALYTICS)
     * into Oracle IT_SYSTEM_LOG via POST /api/v1/telemetry/batch.
     */
    suspend fun uploadTelemetryBatch(
        baseUrl: String,
        bearerToken: String?,
        logs: List<TelemetryLogEntity>,
        connectTimeoutMs: Int = 8000,
        readTimeoutMs: Int = 15000
    ): Result<List<String>> = withContext(Dispatchers.IO) {
        runCatching {
            val arr = JSONArray()
            logs.forEach { log ->
                arr.put(
                    JSONObject().apply {
                        put("logGuid", log.logGuid)
                        put("source", "ANDROID")
                        put("layer", log.layer)
                        put("logLevel", log.logLevel)
                        putOpt("category", log.category)
                        putOpt("eventName", log.eventName)
                        putOpt("message", log.message)
                        putOpt("stackTrace", log.stackTrace)
                        putOpt("payloadJson", log.payloadJson)
                        putOpt("username", log.username)
                        putOpt("deviceId", log.deviceId)
                        putOpt("appVersion", log.appVersion)
                        putOpt("osVersion", log.osVersion)
                        putOpt("screenName", log.screenName)
                        putOpt("httpMethod", log.httpMethod)
                        putOpt("httpPath", log.httpPath)
                        putOpt("httpStatusCode", log.httpStatusCode)
                        putOpt("durationMs", log.durationMs)
                        put("occurredAt", formatIsoUtc(log.occurredAtMillis))
                    }
                )
            }
            val bodyBytes = JSONObject().put("logs", arr).toString().toByteArray(Charsets.UTF_8)
            val gzipBytes = ByteArrayOutputStream().use { bos ->
                GZIPOutputStream(bos).use { gzip -> gzip.write(bodyBytes) }
                bos.toByteArray()
            }

            val conn = (URL("${baseUrl.trimEnd('/')}/api/v1/telemetry/batch").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = connectTimeoutMs.coerceIn(1000, 60000)
                readTimeout = readTimeoutMs.coerceIn(1000, 120000)
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Content-Encoding", "gzip")
                setRequestProperty("Accept", "application/json")
                applyClientHeaders(this)
                if (!bearerToken.isNullOrBlank()) {
                    setRequestProperty("Authorization", "Bearer $bearerToken")
                }
            }
            try {
                conn.outputStream.use { it.write(gzipBytes) }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = if (stream != null) BufferedReader(InputStreamReader(stream)).use { it.readText() } else ""
                if (code !in 200..299) error("HTTP $code: $text")
                val resp = JSONObject(text)
                val acceptedArr = resp.optJSONArray("acceptedGuids") ?: JSONArray()
                buildList {
                    for (i in 0 until acceptedArr.length()) add(acceptedArr.getString(i))
                }
            } finally {
                conn.disconnect()
            }
        }
    }

    suspend fun deleteRecord(
        baseUrl: String,
        bearerToken: String?,
        recordGuid: String,
        connectTimeoutMs: Int = 8000,
        readTimeoutMs: Int = 15000
    ): Result<Boolean> =
        withContext(Dispatchers.IO) {
            runCatching {
                val urlStr = "${baseUrl.trimEnd('/')}/api/v1/records/$recordGuid"
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    requestMethod = "DELETE"
                    connectTimeout = connectTimeoutMs.coerceIn(1000, 60000)
                    readTimeout = readTimeoutMs.coerceIn(1000, 120000)
                    setRequestProperty("Accept", "application/json")
                    if (!bearerToken.isNullOrBlank()) {
                        setRequestProperty("Authorization", "Bearer $bearerToken")
                    }
                }
                try {
                    val code = conn.responseCode
                    code in 200..299
                } finally {
                    conn.disconnect()
                }
            }
        }

    suspend fun startLdapLogin(
        baseUrl: String,
        username: String,
        password: String,
        connectTimeoutMs: Int = 8000,
        readTimeoutMs: Int = 15000
    ): Result<LdapLoginResult> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject().apply {
                    put("username", username)
                    put("password", password)
                    put("deviceId", "${Build.MANUFACTURER}-${Build.MODEL}")
                }
                val resp = postJson("${baseUrl.trimEnd('/')}/api/v1/auth/login", body, null, connectTimeoutMs, readTimeoutMs)
                LdapLoginResult(
                    otpId = resp.getString("otpId"),
                    maskedPhone = resp.optString("maskedPhone", "****"),
                    expiresInSeconds = resp.optInt("expiresInSeconds", 300),
                    debugOtpCode = resp.optString("debugOtpCode", "").ifEmpty { null }
                )
            }
        }

    suspend fun verifySmsOtp(
        baseUrl: String,
        otpId: String,
        username: String,
        code: String,
        connectTimeoutMs: Int = 8000,
        readTimeoutMs: Int = 15000
    ): Result<VerifySmsResult> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject().apply {
                    put("otpId", otpId)
                    put("username", username)
                    put("code", code)
                    put("deviceId", "${Build.MANUFACTURER}-${Build.MODEL}")
                }
                val resp = postJson("${baseUrl.trimEnd('/')}/api/v1/auth/verify-sms", body, null, connectTimeoutMs, readTimeoutMs)
                val expiresAtStr = resp.optString("expiresAtUtc", "")
                val expiresMillis = parseIsoUtcOrDefault(expiresAtStr, System.currentTimeMillis() + 16L * 3600_000L)
                VerifySmsResult(
                    accessToken = resp.getString("accessToken"),
                    sessionGuid = resp.getString("sessionGuid"),
                    username = resp.getString("username"),
                    expiresAtMillis = expiresMillis
                )
            }
        }

    private fun applyClientHeaders(conn: HttpURLConnection) {
        conn.setRequestProperty("X-App-Version", "v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
        conn.setRequestProperty("X-Device-Id", "${Build.MANUFACTURER}-${Build.MODEL}")
        conn.setRequestProperty("X-Os-Version", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
    }

    private fun getJson(urlStr: String, bearerToken: String?, connectTimeoutMs: Int, readTimeoutMs: Int): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = connectTimeoutMs.coerceIn(1000, 60000)
            readTimeout = readTimeoutMs.coerceIn(1000, 120000)
            setRequestProperty("Accept", "application/json")
            applyClientHeaders(this)
            if (!bearerToken.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer $bearerToken")
            }
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = BufferedReader(InputStreamReader(stream)).use { it.readText() }
            if (code !in 200..299) error("HTTP $code: $text")
            return JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }

    private fun postJson(urlStr: String, body: JSONObject, bearerToken: String?, connectTimeoutMs: Int, readTimeoutMs: Int): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = connectTimeoutMs.coerceIn(1000, 60000)
            readTimeout = readTimeoutMs.coerceIn(1000, 120000)
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
            applyClientHeaders(this)
            if (!bearerToken.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer $bearerToken")
            }
        }
        try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(body.toString()) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = if (stream != null) BufferedReader(InputStreamReader(stream)).use { it.readText() } else ""
            if (code !in 200..299) error("HTTP $code: $text")
            return JSONObject(text)
        } finally {
            conn.disconnect()
        }
    }

    private fun formatIsoUtc(millis: Long): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date(millis))
    }

    private fun parseIsoUtcOrDefault(iso: String, fallbackMillis: Long): Long {
        if (iso.isBlank()) return fallbackMillis
        return runCatching {
            val clean = iso.replace("Z", "+0000")
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("UTC")
            }.parse(clean.take(19))?.time ?: fallbackMillis
        }.getOrDefault(fallbackMillis)
    }
}

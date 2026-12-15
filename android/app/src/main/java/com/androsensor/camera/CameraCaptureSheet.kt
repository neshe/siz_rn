package com.androsensor.camera

import android.location.Location
import android.view.MotionEvent
import android.view.ViewGroup
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Cameraswitch
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import com.androsensor.data.GpsBreadcrumb
import com.androsensor.data.LocationSource
import com.androsensor.data.PhotoQualityLevel
import kotlinx.coroutines.launch
import java.io.File
import java.util.Locale
import java.util.UUID

@Composable
fun CameraCaptureDialog(
    currentLocation: Location?,
    lastFixTimeMillis: Long? = null,
    fallbackBreadcrumb: GpsBreadcrumb? = null,
    cacheMaxAgeMinutes: Int = 15,
    liveFreshnessSeconds: Int = 30,
    recordGuid: String = UUID.randomUUID().toString(),
    sequenceNo: Int = 1,
    requiredAccuracyMeters: Double = 15.0,
    blockOnPoorAccuracy: Boolean = false,
    photoQualityLevel: PhotoQualityLevel = PhotoQualityLevel.BALANCED,
    afTimeoutMs: Long = 900L,
    onPhotoSaved: (GeoPhotoRecord) -> Unit,
    onError: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    var lensFacing by remember { mutableIntStateOf(CameraSelector.LENS_FACING_BACK) }
    var isSaving by remember { mutableStateOf(false) }
    var isFocusing by remember { mutableStateOf(false) }
    var imageCapture by remember { mutableStateOf<ImageCapture?>(null) }
    var boundCamera by remember { mutableStateOf<Camera?>(null) }

    val now = System.currentTimeMillis()
    val liveAgeSec = if (lastFixTimeMillis != null) ((now - lastFixTimeMillis) / 1000L).toInt().coerceAtLeast(0) else 0
    val liveAccuracy = if (currentLocation != null && currentLocation.hasAccuracy()) {
        currentLocation.accuracy.toDouble()
    } else {
        null
    }
    val liveIsGoodAndFresh = currentLocation != null &&
        liveAccuracy != null &&
        liveAccuracy <= requiredAccuracyMeters &&
        liveAgeSec <= liveFreshnessSeconds.coerceAtLeast(1)

    val validCachedCrumb = fallbackBreadcrumb?.takeIf {
        (now - it.capturedAtMillis) <= cacheMaxAgeMinutes.toLong() * 60_000L
    }

    val useCachedFallback = !liveIsGoodAndFresh && validCachedCrumb != null
    val effectiveSource = when {
        liveIsGoodAndFresh -> LocationSource.LIVE_GPS.name
        useCachedFallback -> LocationSource.CACHED_LAST_GOOD.name
        currentLocation != null -> LocationSource.LIVE_GPS.name
        else -> LocationSource.NONE.name
    }
    val effectiveFixAgeSec: Int? = when {
        useCachedFallback -> ((now - validCachedCrumb!!.capturedAtMillis) / 1000L).toInt().coerceAtLeast(0)
        currentLocation != null -> liveAgeSec
        else -> null
    }
    val effectiveLocation: Location? = when {
        useCachedFallback -> Location(validCachedCrumb!!.provider ?: "CACHED_GPS").apply {
            latitude = validCachedCrumb.latitude
            longitude = validCachedCrumb.longitude
            validCachedCrumb.altitudeMeters?.let { altitude = it }
            accuracy = validCachedCrumb.accuracyMeters.toFloat()
            time = validCachedCrumb.capturedAtMillis
        }
        else -> currentLocation
    }
    val currentAccuracy = effectiveLocation?.takeIf { it.hasAccuracy() }?.accuracy?.toDouble()
    val meetsAccuracy = liveIsGoodAndFresh || useCachedFallback
    val isCaptureBlocked = blockOnPoorAccuracy && !meetsAccuracy

    val previewView = remember {
        PreviewView(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            scaleType = PreviewView.ScaleType.FILL_CENTER
            setOnTouchListener { view, event ->
                if (event.action == MotionEvent.ACTION_UP) {
                    val cam = boundCamera
                    if (cam != null) {
                        val point = meteringPointFactory.createPoint(event.x, event.y)
                        val action = FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE)
                            .setAutoCancelDuration(3, TimeUnit.SECONDS)
                            .build()
                        if (cam.cameraInfo.isFocusMeteringSupported(action)) {
                            cam.cameraControl.startFocusAndMetering(action)
                        }
                    }
                    view.performClick()
                }
                true
            }
        }
    }

    DisposableEffect(lensFacing, photoQualityLevel) {
        val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
        val executor = ContextCompat.getMainExecutor(context)
        var boundProvider: ProcessCameraProvider? = null

        cameraProviderFuture.addListener({
            runCatching {
                val provider = cameraProviderFuture.get()
                boundProvider = provider
                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }
                val captureMode = if (photoQualityLevel == PhotoQualityLevel.MAXIMUM) {
                    ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY
                } else {
                    ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY
                }
                val capture = ImageCapture.Builder()
                    .setCaptureMode(captureMode)
                    .setJpegQuality(photoQualityLevel.jpegQuality)
                    .build()
                imageCapture = capture

                val selector = CameraSelector.Builder()
                    .requireLensFacing(lensFacing)
                    .build()

                provider.unbindAll()
                boundCamera = provider.bindToLifecycle(lifecycleOwner, selector, preview, capture)
            }.onFailure { err ->
                onError("Kamera başlatılamadı: ${err.localizedMessage ?: "Bilinmeyen hata"}")
            }
        }, executor)

        onDispose {
            boundProvider?.unbindAll()
        }
    }

    Dialog(
        onDismissRequest = { if (!isSaving) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black)
        ) {
            AndroidView(
                factory = { previewView },
                modifier = Modifier.fillMaxSize()
            )

            // Top bar with live GNSS accuracy badge & close button
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp)
                    .align(Alignment.TopCenter),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = Color.Black.copy(alpha = 0.72f)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.LocationOn,
                                contentDescription = null,
                                tint = when {
                                    liveIsGoodAndFresh -> Color(0xFF34D399)
                                    useCachedFallback -> Color(0xFF38BDF8)
                                    currentLocation != null -> Color(0xFFFBBF24)
                                    else -> Color(0xFFF87171)
                                },
                                modifier = Modifier.size(18.dp)
                            )
                            Column {
                                Text(
                                    text = if (effectiveLocation != null) {
                                        String.format(
                                            Locale.US,
                                            "%.5f, %.5f",
                                            effectiveLocation.latitude,
                                            effectiveLocation.longitude
                                        )
                                    } else {
                                        "GNSS veya önbellek konumu yok"
                                    },
                                    color = Color.White,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontFamily = FontFamily.Monospace
                                )
                                Text(
                                    text = when {
                                        useCachedFallback -> String.format(
                                            Locale.US,
                                            "ÖNBELLEK GPS (%dsn önce • ±%.1f m)",
                                            effectiveFixAgeSec ?: 0,
                                            currentAccuracy ?: 0.0
                                        )
                                        currentAccuracy != null -> String.format(
                                            Locale.US,
                                            "CANLI ±%.1f m (hedef ≤ %.0f m)",
                                            currentAccuracy,
                                            requiredAccuracyMeters
                                        )
                                        else -> String.format(Locale.US, "GPS sinyali yok (hedef ≤ %.0f m)", requiredAccuracyMeters)
                                    },
                                    color = when {
                                        liveIsGoodAndFresh -> Color(0xFFA7F3D0)
                                        useCachedFallback -> Color(0xFFBAE6FD)
                                        else -> Color(0xFFFDE68A)
                                    },
                                    style = MaterialTheme.typography.labelSmall
                                )
                            }
                        }
                    }

                    IconButton(
                        onClick = { if (!isSaving) onDismiss() },
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.6f))
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Kamerayı kapat",
                            tint = Color.White
                        )
                    }
                }

                if (!meetsAccuracy) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (isCaptureBlocked) Color(0xCC991B1B) else Color(0xCC78350F)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Warning,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = if (isCaptureBlocked) {
                                    "GPS doğruluğu ≤ ${requiredAccuracyMeters.toInt()} m olana kadar çekim engellendi"
                                } else {
                                    "GPS doğruluğu hedefin altında (≤ ${requiredAccuracyMeters.toInt()} m) — mevcut konum yine de kaydedilecek"
                                },
                                color = Color.White,
                                style = MaterialTheme.typography.labelSmall
                            )
                        }
                    }
                }
            }

            // Bottom shutter controls
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 28.dp, vertical = 32.dp)
                    .align(Alignment.BottomCenter),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = Color.Black.copy(alpha = 0.6f)
                ) {
                    Text(
                        text = "Foto #$sequenceNo",
                        color = Color.White,
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    )
                }

                Surface(
                    onClick = {
                        if (isCaptureBlocked) {
                            onError("Fotoğraf çekmeden önce GPS doğruluğu ≤ ${requiredAccuracyMeters.toInt()} m olmalıdır.")
                            return@Surface
                        }
                        val capture = imageCapture ?: return@Surface
                        if (isSaving) return@Surface
                        isSaving = true

                        scope.launch {
                            // Trigger center auto-focus & auto-exposure on compatible devices before shutter fires
                            val cam = boundCamera
                            val clampedAfTimeout = afTimeoutMs.coerceIn(0L, 5000L)
                            if (clampedAfTimeout > 0L && cam != null && previewView.width > 0 && previewView.height > 0) {
                                val centerPoint = previewView.meteringPointFactory.createPoint(
                                    previewView.width / 2f,
                                    previewView.height / 2f
                                )
                                val afAction = FocusMeteringAction.Builder(
                                    centerPoint,
                                    FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE
                                )
                                    .setAutoCancelDuration(3, TimeUnit.SECONDS)
                                    .build()

                                if (cam.cameraInfo.isFocusMeteringSupported(afAction)) {
                                    isFocusing = true
                                    withTimeoutOrNull(clampedAfTimeout) {
                                        suspendCancellableCoroutine<Unit> { cont ->
                                            val future = cam.cameraControl.startFocusAndMetering(afAction)
                                            future.addListener(
                                                { if (cont.isActive) cont.resume(Unit) },
                                                ContextCompat.getMainExecutor(context)
                                            )
                                        }
                                    }
                                    isFocusing = false
                                }
                            }

                            val tempFile = File(context.cacheDir, "temp_geo_${System.currentTimeMillis()}.jpg")
                            val outputOptions = ImageCapture.OutputFileOptions.Builder(tempFile).build()
                            val locationSnapshot = effectiveLocation
                            val sourceSnapshot = effectiveSource
                            val ageSnapshot = effectiveFixAgeSec

                            capture.takePicture(
                                outputOptions,
                                ContextCompat.getMainExecutor(context),
                                object : ImageCapture.OnImageSavedCallback {
                                    override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                                        scope.launch {
                                            val result = GeoPhotoManager.saveGeoTaggedPhoto(
                                                context = context,
                                                tempJpegFile = tempFile,
                                                location = locationSnapshot,
                                                recordGuid = recordGuid,
                                                sequenceNo = sequenceNo,
                                                locationSource = sourceSnapshot,
                                                locationFixAgeSeconds = ageSnapshot,
                                                photoQualityLevel = photoQualityLevel
                                            )
                                            isSaving = false
                                            result.onSuccess { record ->
                                                onPhotoSaved(record)
                                            }.onFailure { err ->
                                                onError("Kaydetme hatası: ${err.localizedMessage ?: "Bilinmeyen hata"}")
                                            }
                                        }
                                    }

                                    override fun onError(exception: ImageCaptureException) {
                                        isSaving = false
                                        onError("Çekim hatası: ${exception.localizedMessage ?: "Bilinmeyen hata"}")
                                    }
                                }
                            )
                        }
                    },
                    shape = CircleShape,
                    color = Color.White,
                    modifier = Modifier
                        .size(76.dp)
                        .alpha(if (isCaptureBlocked) 0.45f else 1f)
                        .border(
                            4.dp,
                            if (meetsAccuracy) Color(0xFF34D399) else Color(0xFF38BDF8),
                            CircleShape
                        )
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (isSaving) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(30.dp),
                                color = Color(0xFF0F172A),
                                strokeWidth = 3.dp
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Rounded.CameraAlt,
                                contentDescription = "Capture geo-tagged photo",
                                tint = Color(0xFF0F172A),
                                modifier = Modifier.size(32.dp)
                            )
                        }
                    }
                }

                IconButton(
                    onClick = {
                        lensFacing = if (lensFacing == CameraSelector.LENS_FACING_BACK) {
                            CameraSelector.LENS_FACING_FRONT
                        } else {
                            CameraSelector.LENS_FACING_BACK
                        }
                    },
                    modifier = Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.6f))
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Cameraswitch,
                        contentDescription = "Switch camera",
                        tint = Color.White
                    )
                }
            }
        }
    }
}

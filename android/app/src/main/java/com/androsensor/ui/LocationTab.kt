package com.androsensor.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.GpsFixed
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.SatelliteAlt
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.androsensor.camera.GeoPhotoManager
import com.androsensor.camera.GeoPhotoRecord
import com.androsensor.location.LocationUiState
import com.androsensor.location.SatelliteInfo
import com.androsensor.ui.theme.SignalAmber
import com.androsensor.ui.theme.SignalGreen
import com.androsensor.ui.theme.SignalRed
import com.androsensor.ui.theme.SkyAccent
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LocationTab(
    state: LocationUiState,
    capturedPhotos: List<GeoPhotoRecord>,
    hasLocationPermission: Boolean,
    onToggleTracking: () -> Unit,
    onOpenCamera: () -> Unit,
    onRequestPermissions: () -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Control & Action Card
        item {
            TelemetryCard(
                title = "GNSS Telemetry",
                icon = Icons.Rounded.MyLocation,
                trailing = {
                    val pillColor = when {
                        state.isTracking && state.currentLocation != null -> SignalGreen
                        state.isTracking -> SignalAmber
                        else -> MaterialTheme.colorScheme.onSurfaceVariant
                    }
                    val pillText = when {
                        state.isTracking && state.currentLocation != null -> "ACTIVE FIX"
                        state.isTracking -> "SEARCHING"
                        else -> "STOPPED"
                    }
                    StatusPill(text = pillText, color = pillColor)
                }
            ) {
                Text(
                    text = if (hasLocationPermission) state.statusMessage else "Location permission required for GNSS & satellites.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = {
                            if (hasLocationPermission) onToggleTracking() else onRequestPermissions()
                        },
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (state.isTracking) SignalRed else MaterialTheme.colorScheme.primary,
                            contentColor = if (state.isTracking) Color(0xFF1F0909) else MaterialTheme.colorScheme.onPrimary
                        )
                    ) {
                        Icon(
                            imageVector = if (state.isTracking) Icons.Rounded.Stop else Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (state.isTracking) "Stop GNSS" else "Start GNSS",
                            fontWeight = FontWeight.SemiBold
                        )
                    }

                    FilledTonalButton(
                        onClick = onOpenCamera,
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.CameraAlt,
                            contentDescription = null,
                            modifier = Modifier.size(19.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Geo-Photo",
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }

        // Coordinates & Motion Card
        item {
            TelemetryCard(
                title = "Position & Motion",
                icon = Icons.Rounded.GpsFixed,
                trailing = {
                    state.provider?.let {
                        StatusPill(text = it, color = SkyAccent, showDot = false)
                    }
                }
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "LATITUDE",
                        value = state.latitude?.let { String.format(Locale.US, "%.6f°", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "LONGITUDE",
                        value = state.longitude?.let { String.format(Locale.US, "%.6f°", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "ALTITUDE",
                        value = state.altitudeMeters?.let { String.format(Locale.US, "%.1f m", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "SPEED",
                        value = state.speedMps?.let {
                            String.format(Locale.US, "%.1f km/h", it * 3.6f)
                        } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "BEARING",
                        value = state.bearingDeg?.let { String.format(Locale.US, "%.0f°", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                }

                state.lastFixTimeMillis?.let { ts ->
                    val formatted = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(ts))
                    Text(
                        text = "Last fix at $formatted  •  GPS ${if (state.gpsProviderEnabled) "ON" else "OFF"}  •  Network ${if (state.networkProviderEnabled) "ON" else "OFF"}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        // Accuracy Card
        item {
            val hAcc = state.horizontalAccuracyMeters
            val accColor = when {
                hAcc == null -> MaterialTheme.colorScheme.onSurfaceVariant
                hAcc <= 5f -> SignalGreen
                hAcc <= 15f -> SkyAccent
                hAcc <= 40f -> SignalAmber
                else -> SignalRed
            }
            val accLabel = when {
                hAcc == null -> "NO FIX"
                hAcc <= 5f -> "HIGH"
                hAcc <= 15f -> "GOOD"
                hAcc <= 40f -> "FAIR"
                else -> "LOW"
            }

            TelemetryCard(
                title = "Location Accuracy",
                icon = Icons.Rounded.GpsFixed,
                trailing = {
                    StatusPill(text = accLabel, color = accColor, showDot = false)
                }
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "HORIZONTAL (±)",
                        value = hAcc?.let { String.format(Locale.US, "%.1f m", it) } ?: "--",
                        accentColor = accColor,
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "VERTICAL (±)",
                        value = state.verticalAccuracyMeters?.let { String.format(Locale.US, "%.1f m", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "SPEED ACC (±)",
                        value = state.speedAccuracyMps?.let { String.format(Locale.US, "%.2f m/s", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "BEARING ACC (±)",
                        value = state.bearingAccuracyDeg?.let { String.format(Locale.US, "%.1f°", it) } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        // Visible Satellites Card
        item {
            TelemetryCard(
                title = "Visible Satellites",
                icon = Icons.Rounded.SatelliteAlt,
                trailing = {
                    StatusPill(
                        text = "${state.usedSatelliteCount} / ${state.totalSatelliteCount} IN FIX",
                        color = if (state.usedSatelliteCount > 0) SignalGreen else MaterialTheme.colorScheme.onSurfaceVariant,
                        showDot = false
                    )
                }
            ) {
                if (state.constellationCounts.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        state.constellationCounts.entries
                            .sortedByDescending { it.value }
                            .forEach { (constellation, count) ->
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant
                                ) {
                                    Text(
                                        text = "${constellation.label}: $count",
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Medium
                                    )
                                }
                            }
                    }
                }

                if (state.satellites.isEmpty()) {
                    Text(
                        text = if (state.isTracking) {
                            "Waiting for GNSS constellation ephemeris..."
                        } else {
                            "Start GNSS tracking to inspect visible satellites and C/N0 signal levels."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        state.satellites.take(12).forEach { sat ->
                            SatelliteRow(sat = sat)
                        }
                        if (state.satellites.size > 12) {
                            Text(
                                text = "+ ${state.satellites.size - 12} more satellites in view",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }

        // Geo-Tagged Photos Section
        if (capturedPhotos.isNotEmpty()) {
            item {
                TelemetryCard(
                    title = "Geo-Tagged Photos (${capturedPhotos.size})",
                    icon = Icons.Rounded.PhotoLibrary
                ) {
                    Text(
                        text = "Saved to Pictures/AndroSensor with embedded EXIF GPS coordinates.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            items(capturedPhotos, key = { it.uri.toString() }) { photo ->
                GeoPhotoItemCard(photo = photo)
            }
        }
    }
}

@Composable
private fun SatelliteRow(sat: SatelliteInfo) {
    val barColor = when {
        sat.usedInFix && sat.cn0DbHz >= 30f -> SignalGreen
        sat.usedInFix -> SkyAccent
        sat.cn0DbHz >= 20f -> SignalAmber
        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }

    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(8.dp),
                color = barColor.copy(alpha = 0.18f)
            ) {
                Text(
                    text = "${sat.constellation.shortCode}-${sat.svid}",
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = barColor
                )
            }

            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "${sat.constellation.label} • El ${sat.elevationDeg.toInt()}° / Az ${sat.azimuthDeg.toInt()}°",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = String.format(Locale.US, "%.1f dB-Hz", sat.cn0DbHz),
                        style = MaterialTheme.typography.labelSmall,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.SemiBold,
                        color = barColor
                    )
                }
                Spacer(modifier = Modifier.height(4.dp))
                LinearProgressIndicator(
                    progress = { (sat.cn0DbHz / 50f).coerceIn(0f, 1f) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(5.dp)
                        .clip(RoundedCornerShape(4.dp)),
                    color = barColor,
                    trackColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)
                )
            }

            if (sat.usedInFix) {
                StatusPill(text = "FIX", color = SignalGreen, showDot = false)
            }
        }
    }
}

@Composable
private fun GeoPhotoItemCard(photo: GeoPhotoRecord) {
    val context = LocalContext.current
    var bitmap by remember(photo.uri) { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(photo.uri) {
        bitmap = GeoPhotoManager.loadThumbnail(context, photo.uri)
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 2.dp
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(64.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                val bmp = bitmap
                if (bmp != null) {
                    Image(
                        bitmap = bmp.asImageBitmap(),
                        contentDescription = photo.displayName,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    Icon(
                        imageVector = Icons.Rounded.CameraAlt,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                Text(
                    text = photo.displayName,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = if (photo.latitude != null && photo.longitude != null) {
                        String.format(Locale.US, "%.5f°, %.5f°", photo.latitude, photo.longitude)
                    } else {
                        "No GNSS fix attached"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace,
                    color = if (photo.latitude != null) SkyAccent else MaterialTheme.colorScheme.onSurfaceVariant
                )
                val timeStr = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(photo.timestampMillis))
                val accStr = photo.accuracyMeters?.let { String.format(Locale.US, "±%.1f m", it) } ?: "No accuracy"
                Text(
                    text = "$timeStr  •  $accStr",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

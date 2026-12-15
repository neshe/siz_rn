package com.androsensor.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CellTower
import androidx.compose.material.icons.rounded.NetworkCheck
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import com.androsensor.network.ConnectionTransport
import com.androsensor.network.NetworkUiState
import com.androsensor.network.SpeedSample
import com.androsensor.ui.theme.IndigoAccent
import com.androsensor.ui.theme.SignalAmber
import com.androsensor.ui.theme.SignalGreen
import com.androsensor.ui.theme.SignalRed
import com.androsensor.ui.theme.SkyAccent
import java.util.Locale

@Composable
fun NetworkTab(
    state: NetworkUiState,
    hasPhonePermission: Boolean,
    onRequestPermissions: () -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Active Connection & Live Sparkline
        item {
            val statusColor = when {
                state.isConnected && state.isValidated -> SignalGreen
                state.isConnected -> SignalAmber
                else -> SignalRed
            }
            val statusText = when {
                state.isConnected && state.isValidated -> "ONLINE"
                state.isConnected -> "LIMITED"
                else -> "OFFLINE"
            }

            TelemetryCard(
                title = "Network Overview",
                icon = Icons.Rounded.NetworkCheck,
                trailing = {
                    StatusPill(text = statusText, color = statusColor)
                }
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "TRANSPORT",
                        value = state.transportDetails,
                        monospace = false,
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "METERED",
                        value = if (state.isMetered) "Yes" else "Unmetered",
                        monospace = false,
                        modifier = Modifier.weight(1f)
                    )
                }

                Text(
                    text = "Live Throughput (Download: Cyan • Upload: Indigo)",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                ThroughputSparkline(
                    samples = state.speedHistory,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(92.dp)
                )
            }
        }

        // Instantaneous Speed & Link Bandwidth
        item {
            TelemetryCard(
                title = "Instantaneous Speed & Bandwidth",
                icon = Icons.Rounded.Speed
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "INSTANT RX (DOWN)",
                        value = formatKbps(state.instantRxKbps),
                        accentColor = SkyAccent,
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "INSTANT TX (UP)",
                        value = formatKbps(state.instantTxKbps),
                        accentColor = IndigoAccent,
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "LINK DOWNSTREAM",
                        value = if (state.downstreamBandwidthKbps > 0) {
                            formatKbps(state.downstreamBandwidthKbps.toDouble())
                        } else "--",
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "LINK UPSTREAM",
                        value = if (state.upstreamBandwidthKbps > 0) {
                            formatKbps(state.upstreamBandwidthKbps.toDouble())
                        } else "--",
                        modifier = Modifier.weight(1f)
                    )
                }

                Text(
                    text = "Peak observed RX: ${formatKbps(state.peakRxKbps)}  •  Sampled via TrafficStats (1s window) & NetworkCapabilities",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        // Cellular Quality Card
        item {
            val level = state.cellularLevel ?: 0
            val cellColor = when (state.cellularLevel) {
                4, 3 -> SignalGreen
                2 -> SignalAmber
                1, 0 -> SignalRed
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            }

            TelemetryCard(
                title = "Cellular Quality",
                icon = Icons.Rounded.CellTower,
                trailing = {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        SignalBars(level = level, activeColor = cellColor)
                        StatusPill(
                            text = state.cellularQualityLabel.uppercase(),
                            color = cellColor,
                            showDot = false
                        )
                    }
                }
            ) {
                if (!hasPhonePermission) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Grant Phone & Location permissions for full cellular dBm.",
                            style = MaterialTheme.typography.bodySmall,
                            color = SignalAmber,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(onClick = onRequestPermissions) {
                            Text("Grant")
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "CARRIER",
                        value = state.carrierName,
                        monospace = false,
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "RADIO TYPE",
                        value = state.cellularNetworkType,
                        accentColor = if (state.transport == ConnectionTransport.CELLULAR) SkyAccent else MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    MetricCell(
                        label = "SIGNAL (dBm)",
                        value = state.cellularDbm?.let { "$it dBm" } ?: "--",
                        accentColor = cellColor,
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "ASU LEVEL",
                        value = state.cellularAsu?.let { "$it asu" } ?: "--",
                        modifier = Modifier.weight(1f)
                    )
                    MetricCell(
                        label = "MOBILE DATA",
                        value = when (state.isDataEnabled) {
                            true -> "ON"
                            false -> "OFF"
                            null -> "--"
                        },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        // Wi-Fi Quality Card (shown when Wi-Fi metrics are available)
        if (state.wifiRssiDbm != null || state.transport == ConnectionTransport.WIFI) {
            item {
                val wifiLevel = state.wifiSignalLevel ?: 0
                val wifiColor = when (wifiLevel) {
                    4, 3 -> SignalGreen
                    2 -> SignalAmber
                    else -> SignalRed
                }

                TelemetryCard(
                    title = "Wi-Fi Quality",
                    icon = Icons.Rounded.Wifi,
                    trailing = {
                        SignalBars(level = wifiLevel, activeColor = wifiColor)
                    }
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        MetricCell(
                            label = "RSSI",
                            value = state.wifiRssiDbm?.let { "$it dBm" } ?: "--",
                            accentColor = wifiColor,
                            modifier = Modifier.weight(1f)
                        )
                        MetricCell(
                            label = "LINK SPEED",
                            value = state.wifiLinkSpeedMbps?.let { "$it Mbps" } ?: "--",
                            modifier = Modifier.weight(1f)
                        )
                        MetricCell(
                            label = "BAND",
                            value = state.wifiFrequencyMhz?.let { freq ->
                                when {
                                    freq >= 5925 -> "6 GHz"
                                    freq >= 4900 -> "5 GHz"
                                    freq >= 2400 -> "2.4 GHz"
                                    else -> "$freq MHz"
                                }
                            } ?: "--",
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ThroughputSparkline(
    samples: List<SpeedSample>,
    modifier: Modifier = Modifier
) {
    val gridColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)

    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height

        // Subtle horizontal grid lines
        for (i in 1..3) {
            val y = h * (i / 4f)
            drawLine(
                color = gridColor,
                start = Offset(0f, y),
                end = Offset(w, y),
                strokeWidth = 1.dp.toPx()
            )
        }

        if (samples.size < 2) return@Canvas

        val maxVal = samples.maxOf { maxOf(it.rxKbps, it.txKbps) }.coerceAtLeast(100.0)
        val stepX = w / (samples.size - 1).coerceAtLeast(1)

        val rxPath = Path()
        val rxFill = Path()
        val txPath = Path()

        samples.forEachIndexed { idx, sample ->
            val x = idx * stepX
            val rxY = h - ((sample.rxKbps / maxVal).toFloat() * (h - 8.dp.toPx())) - 4.dp.toPx()
            val txY = h - ((sample.txKbps / maxVal).toFloat() * (h - 8.dp.toPx())) - 4.dp.toPx()

            if (idx == 0) {
                rxPath.moveTo(x, rxY)
                rxFill.moveTo(x, h)
                rxFill.lineTo(x, rxY)
                txPath.moveTo(x, txY)
            } else {
                rxPath.lineTo(x, rxY)
                rxFill.lineTo(x, rxY)
                txPath.lineTo(x, txY)
            }
        }
        rxFill.lineTo((samples.size - 1) * stepX, h)
        rxFill.close()

        drawPath(
            path = rxFill,
            brush = Brush.verticalGradient(
                colors = listOf(SkyAccent.copy(alpha = 0.28f), Color.Transparent)
            )
        )
        drawPath(
            path = rxPath,
            color = SkyAccent,
            style = Stroke(width = 2.5.dp.toPx(), cap = StrokeCap.Round)
        )
        drawPath(
            path = txPath,
            color = IndigoAccent,
            style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
        )
    }
}

private fun formatKbps(kbps: Double): String = when {
    kbps >= 1_000_000.0 -> String.format(Locale.US, "%.2f Gbps", kbps / 1_000_000.0)
    kbps >= 1_000.0 -> String.format(Locale.US, "%.2f Mbps", kbps / 1_000.0)
    kbps >= 1.0 -> String.format(Locale.US, "%.0f Kbps", kbps)
    else -> "0 Kbps"
}

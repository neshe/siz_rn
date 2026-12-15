package com.androsensor.ui

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Map
import androidx.compose.material.icons.rounded.Photo
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.ViewAgenda
import androidx.compose.material.icons.rounded.ViewList
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.androsensor.camera.GeoPhotoManager
import com.androsensor.data.AppConfig
import com.androsensor.data.FieldPhotoEntity
import com.androsensor.data.FieldRecordEntity
import com.androsensor.data.SyncStatus
import com.androsensor.network.NetworkUiState
import com.androsensor.sync.NetworkQualityEvaluator
import com.androsensor.ui.theme.SignalAmber
import com.androsensor.ui.theme.SignalGreen
import com.androsensor.ui.theme.SignalRed
import com.androsensor.ui.theme.SkyAccent
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class RecordsViewMode {
    LIST,
    SPLIT,
    FULL_MAP
}

@Composable
fun RecordsTab(
    records: List<FieldRecordEntity>,
    networkState: NetworkUiState,
    appConfig: AppConfig,
    isBusy: Boolean,
    onSyncNow: (Boolean) -> Unit,
    onRefreshCatalog: () -> Unit,
    onDeleteRecord: (FieldRecordEntity) -> Unit
) {
    val eligibility = NetworkQualityEvaluator.evaluate(networkState, appConfig)
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var viewMode by rememberSaveable { mutableStateOf(RecordsViewMode.SPLIT) }
    var selectedRecordGuid by rememberSaveable { mutableStateOf<String?>(null) }
    var recordPendingDelete by remember { mutableStateOf<FieldRecordEntity?>(null) }
    var previewPhoto by remember { mutableStateOf<FieldPhotoEntity?>(null) }

    val filteredRecords = remember(records, searchQuery) {
        val q = searchQuery.trim().lowercase(Locale("tr", "TR"))
        if (q.isEmpty()) {
            records
        } else {
            records.filter { rec ->
                rec.dropdownPathLabel.lowercase(Locale("tr", "TR")).contains(q) ||
                    rec.notes.lowercase(Locale("tr", "TR")).contains(q) ||
                    rec.recordGuid.lowercase(Locale.US).contains(q) ||
                    rec.syncStatus.name.lowercase(Locale.US).contains(q) ||
                    rec.photos.any { it.fileName.lowercase(Locale.US).contains(q) }
            }
        }
    }

    val pendingCount = records.count { it.syncStatus != SyncStatus.SYNCED }

    Column(modifier = Modifier.fillMaxSize()) {
        // Search Bar + View Mode Selector
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                placeholder = { Text("Kayıtlarda ara (kategori, not, dosya adı)...") },
                leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                trailingIcon = {
                    if (searchQuery.isNotEmpty()) {
                        IconButton(onClick = { searchQuery = "" }) {
                            Icon(Icons.Rounded.Close, contentDescription = "Aramayı temizle")
                        }
                    }
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp)
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                FilterChip(
                    selected = viewMode == RecordsViewMode.LIST,
                    onClick = { viewMode = RecordsViewMode.LIST },
                    label = { Text("Liste") },
                    leadingIcon = { Icon(Icons.Rounded.ViewList, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    modifier = Modifier.weight(1f)
                )
                FilterChip(
                    selected = viewMode == RecordsViewMode.SPLIT,
                    onClick = { viewMode = RecordsViewMode.SPLIT },
                    label = { Text("Harita+Liste") },
                    leadingIcon = { Icon(Icons.Rounded.ViewAgenda, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    modifier = Modifier.weight(1.3f)
                )
                FilterChip(
                    selected = viewMode == RecordsViewMode.FULL_MAP,
                    onClick = { viewMode = RecordsViewMode.FULL_MAP },
                    label = { Text("Tam Harita") },
                    leadingIcon = { Icon(Icons.Rounded.Map, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    modifier = Modifier.weight(1.2f)
                )
            }
        }

        // Basemap panel (Split or Full Map)
        if (viewMode == RecordsViewMode.SPLIT || viewMode == RecordsViewMode.FULL_MAP) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .then(
                        if (viewMode == RecordsViewMode.FULL_MAP) Modifier.weight(1f)
                        else Modifier.height(220.dp).padding(horizontal = 16.dp)
                    )
                    .clip(if (viewMode == RecordsViewMode.FULL_MAP) RoundedCornerShape(0.dp) else RoundedCornerShape(16.dp))
                    .border(
                        width = if (viewMode == RecordsViewMode.FULL_MAP) 0.dp else 1.dp,
                        color = MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                        shape = if (viewMode == RecordsViewMode.FULL_MAP) RoundedCornerShape(0.dp) else RoundedCornerShape(16.dp)
                    )
            ) {
                RecordsBasemapView(
                    records = filteredRecords,
                    selectedRecordGuid = selectedRecordGuid,
                    tileUrlTemplate = appConfig.mapTileUrlTemplate,
                    defaultCenterLat = appConfig.mapDefaultCenterLat,
                    defaultCenterLon = appConfig.mapDefaultCenterLon,
                    onMarkerClick = { guid -> selectedRecordGuid = guid }
                )
            }
        }

        // Records List (List or Split)
        if (viewMode != RecordsViewMode.FULL_MAP) {
            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    SectionCard(
                        title = "Çevrimdışı Kuyruk ve Oracle Aktarımı",
                        subtitle = eligibility.reason
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Button(
                                onClick = { onSyncNow(false) },
                                enabled = !isBusy && pendingCount > 0,
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp)
                            ) {
                                Icon(Icons.Rounded.CloudUpload, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Aktar ($pendingCount)")
                            }
                            OutlinedButton(
                                onClick = onRefreshCatalog,
                                enabled = !isBusy,
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp)
                            ) {
                                Icon(Icons.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Tanımları Çek")
                            }
                        }
                        if (!eligibility.isEligible && pendingCount > 0) {
                            Spacer(Modifier.height(6.dp))
                            OutlinedButton(
                                onClick = { onSyncNow(true) },
                                enabled = !isBusy,
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(12.dp)
                            ) {
                                Icon(Icons.Rounded.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Şimdi Zorla Aktar (Ağ Kuralını Geç)")
                            }
                        }
                    }
                }

                if (filteredRecords.isEmpty()) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text(
                                    text = if (records.isEmpty()) "Henüz saha kaydı bulunmuyor" else "Aramayla eşleşen kayıt bulunamadı",
                                    style = MaterialTheme.typography.titleMedium
                                )
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = if (records.isEmpty()) {
                                        "Fotoğraf çekip yeni kayıt eklemek için Kayıt Al sekmesine geçin."
                                    } else {
                                        "Farklı bir arama kelimesi deneyin."
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                } else {
                    items(filteredRecords, key = { it.recordGuid }) { rec ->
                        FieldRecordCard(
                            record = rec,
                            isSelected = rec.recordGuid == selectedRecordGuid,
                            onShowOnMap = {
                                selectedRecordGuid = rec.recordGuid
                                if (viewMode == RecordsViewMode.LIST) {
                                    viewMode = RecordsViewMode.SPLIT
                                }
                            },
                            onPhotoClick = { photo -> previewPhoto = photo },
                            onDeleteClick = { recordPendingDelete = rec }
                        )
                    }
                }
            }
        }
    }

    // Delete Confirmation Dialog
    recordPendingDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { recordPendingDelete = null },
            title = { Text("Kaydı Sil") },
            text = {
                Text(
                    "\"${target.dropdownPathLabel}\" kaydı ve bağlı ${target.photos.size} fotoğrafı silinecek." +
                        if (target.syncStatus == SyncStatus.SYNCED) " Senkronize edilmiş olduğu için Oracle sunucusundan da silinecektir." else ""
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onDeleteRecord(target)
                        if (selectedRecordGuid == target.recordGuid) selectedRecordGuid = null
                        recordPendingDelete = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SignalRed)
                ) {
                    Text("Sil", color = Color.White)
                }
            },
            dismissButton = {
                TextButton(onClick = { recordPendingDelete = null }) {
                    Text("Vazgeç")
                }
            }
        )
    }

    // Full-screen Photo Preview Dialog
    previewPhoto?.let { photo ->
        PhotoPreviewDialog(
            photo = photo,
            onDismiss = { previewPhoto = null }
        )
    }
}

@Composable
private fun FieldRecordCard(
    record: FieldRecordEntity,
    isSelected: Boolean,
    onShowOnMap: () -> Unit,
    onPhotoClick: (FieldPhotoEntity) -> Unit,
    onDeleteClick: () -> Unit
) {
    val statusColor = when (record.syncStatus) {
        SyncStatus.SYNCED -> SignalGreen
        SyncStatus.PENDING -> SignalAmber
        SyncStatus.FAILED -> SignalRed
    }
    val statusLabel = when (record.syncStatus) {
        SyncStatus.SYNCED -> "AKTARILDI"
        SyncStatus.PENDING -> "BEKLİYOR"
        SyncStatus.FAILED -> "HATA"
    }
    val statusIcon = when (record.syncStatus) {
        SyncStatus.SYNCED -> Icons.Rounded.CloudDone
        SyncStatus.PENDING -> Icons.Rounded.CloudUpload
        SyncStatus.FAILED -> Icons.Rounded.CloudOff
    }
    val timeStr = SimpleDateFormat("dd.MM.yyyy HH:mm", Locale("tr", "TR")).format(Date(record.capturedAtMillis))

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = if (isSelected) 5.dp else 2.dp,
        modifier = Modifier
            .fillMaxWidth()
            .border(
                width = if (isSelected) 2.dp else 1.dp,
                color = if (isSelected) SkyAccent else MaterialTheme.colorScheme.outline.copy(alpha = 0.25f),
                shape = RoundedCornerShape(16.dp)
            )
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = record.dropdownPathLabel,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Spacer(Modifier.width(8.dp))
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = statusColor.copy(alpha = 0.16f)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(statusIcon, contentDescription = null, tint = statusColor, modifier = Modifier.size(14.dp))
                        Text(
                            text = statusLabel,
                            color = statusColor,
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            if (record.notes.isNotBlank()) {
                Text(
                    text = record.notes,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
            }

            // Taken Photos Thumbnail Strip
            if (record.photos.isNotEmpty()) {
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    items(record.photos, key = { it.photoGuid }) { photo ->
                        RecordPhotoThumb(
                            photo = photo,
                            onClick = { onPhotoClick(photo) }
                        )
                    }
                }
            }

            // Location + Cost row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (record.latitude != null && record.longitude != null) {
                        val srcTag = when (record.locationSource) {
                            "CACHED_LAST_GOOD" -> " [ÖNBELLEK ${record.locationFixAgeSeconds ?: 0}sn]"
                            "MANUAL_ADJUSTED" -> " [ELLE DÜZELTİLDİ]"
                            else -> ""
                        }
                        String.format(
                            Locale.US,
                            "%.5f, %.5f (±%.1fm)%s",
                            record.latitude,
                            record.longitude,
                            record.accuracyMeters ?: 0.0,
                            srcTag
                        )
                    } else {
                        "GPS konumu yok"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = buildString {
                        append("Miktar: ${record.amount}")
                        if (record.estimatedCost != null) {
                            append(String.format(Locale.US, " • %.2f %s", record.estimatedCost, record.currencyCode))
                        }
                    },
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary
                )
            }

            if (record.origLatitude != null && record.origLongitude != null) {
                Text(
                    text = String.format(
                        Locale.US,
                        "Orijinal Sistem GPS: %.5f, %.5f (±%.1fm)",
                        record.origLatitude,
                        record.origLongitude,
                        record.origAccuracyMeters ?: 0.0
                    ),
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (record.recoveryLatitude != null && record.recoveryLongitude != null) {
                Text(
                    text = String.format(
                        Locale.US,
                        "Çıkış GPS Konumu: %.5f, %.5f (±%.1fm)",
                        record.recoveryLatitude,
                        record.recoveryLongitude,
                        record.recoveryAccuracyMeters ?: 0.0
                    ),
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = FontFamily.Monospace,
                    color = SignalGreen
                )
            }

            // Bottom Actions Row (Date + Show on Map + Delete)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "${record.photos.size} fotoğraf • $timeStr",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (record.latitude != null && record.longitude != null) {
                        TextButton(
                            onClick = onShowOnMap,
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                        ) {
                            Icon(Icons.Rounded.LocationOn, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Haritada Gör", style = MaterialTheme.typography.labelSmall)
                        }
                    }
                    IconButton(
                        onClick = onDeleteClick,
                        modifier = Modifier.size(32.dp)
                    ) {
                        Icon(
                            Icons.Rounded.Delete,
                            contentDescription = "Kaydı sil",
                            tint = SignalRed,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            if (!record.syncError.isNullOrBlank()) {
                Text(
                    text = "Hata: ${record.syncError}",
                    style = MaterialTheme.typography.labelSmall,
                    color = SignalRed,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
private fun RecordPhotoThumb(
    photo: FieldPhotoEntity,
    onClick: () -> Unit
) {
    val context = LocalContext.current
    var bitmap by remember(photo.localUri) { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(photo.localUri) {
        bitmap = runCatching {
            GeoPhotoManager.loadThumbnail(context, Uri.parse(photo.localUri), 200)
        }.getOrNull()
    }

    Box(
        modifier = Modifier
            .size(76.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(
                width = if (photo.isPrimaryLocation) 1.5.dp else 1.dp,
                color = if (photo.isPrimaryLocation) SignalGreen else MaterialTheme.colorScheme.outline.copy(alpha = 0.35f),
                shape = RoundedCornerShape(10.dp)
            )
            .clickable(onClick = onClick)
    ) {
        if (bitmap != null) {
            Image(
                bitmap = bitmap!!.asImageBitmap(),
                contentDescription = photo.fileName,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        } else {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Photo, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }

        Text(
            text = "#${photo.sequenceNo}",
            color = Color.White,
            style = MaterialTheme.typography.labelSmall,
            modifier = Modifier
                .align(Alignment.BottomStart)
                .background(Color.Black.copy(alpha = 0.68f), RoundedCornerShape(topEnd = 6.dp))
                .padding(horizontal = 5.dp, vertical = 1.dp)
        )
    }
}

@Composable
private fun PhotoPreviewDialog(
    photo: FieldPhotoEntity,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var bitmap by remember(photo.localUri) { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(photo.localUri) {
        bitmap = runCatching {
            GeoPhotoManager.loadThumbnail(context, Uri.parse(photo.localUri), 1200)
        }.getOrNull()
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black)
        ) {
            if (bitmap != null) {
                Image(
                    bitmap = bitmap!!.asImageBitmap(),
                    contentDescription = photo.fileName,
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                Text(
                    text = "Fotoğraf cihazda bulunamadı (silinmiş olabilir).",
                    color = Color.White,
                    modifier = Modifier.align(Alignment.Center)
                )
            }

            IconButton(
                onClick = onDismiss,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(16.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.65f))
            ) {
                Icon(Icons.Rounded.Close, contentDescription = "Kapat", tint = Color.White)
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color.Black.copy(alpha = 0.78f))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = photo.fileName,
                    color = Color.White,
                    style = MaterialTheme.typography.labelLarge,
                    fontFamily = FontFamily.Monospace
                )
                val locStr = if (photo.latitude != null && photo.longitude != null) {
                    String.format(
                        Locale.US,
                        "%.5f, %.5f • ±%.1fm (%s)",
                        photo.latitude,
                        photo.longitude,
                        photo.accuracyMeters ?: 0.0,
                        if (photo.locationSource == "CACHED_LAST_GOOD") "Önbellek ${photo.locationFixAgeSeconds ?: 0}sn" else "Canlı GPS"
                    )
                } else {
                    "GPS bilgisi yok"
                }
                Text(
                    text = locStr,
                    color = Color(0xFFBAE6FD),
                    style = MaterialTheme.typography.labelMedium,
                    fontFamily = FontFamily.Monospace
                )
            }
        }
    }
}

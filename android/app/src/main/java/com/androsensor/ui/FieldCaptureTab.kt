package com.androsensor.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AddAPhoto
import androidx.compose.material.icons.rounded.AttachMoney
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.EditLocationAlt
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Notes
import androidx.compose.material.icons.rounded.OpenInFull
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Restore
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilledTonalIconButton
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.androsensor.FieldCaptureDraftState
import com.androsensor.camera.GeoPhotoManager
import com.androsensor.camera.GeoPhotoRecord
import com.androsensor.data.AppConfig
import com.androsensor.data.DropdownItem
import com.androsensor.location.LocationUiState
import com.androsensor.ui.theme.SignalAmber
import com.androsensor.ui.theme.SignalGreen
import com.androsensor.ui.theme.SignalRed
import com.androsensor.ui.theme.SkyAccent
import java.util.Locale

@Composable
fun FieldCaptureTab(
    draft: FieldCaptureDraftState,
    locationState: LocationUiState,
    appConfig: AppConfig,
    childrenForParent: (Long?) -> List<DropdownItem>,
    onTakePhotoClick: () -> Unit,
    onDeletePhoto: (String) -> Unit,
    onSelectDropdown: (Int, DropdownItem) -> Unit,
    onClearDropdownFromLevel: (Int) -> Unit,
    onNotesChange: (String) -> Unit,
    onCostChange: (String) -> Unit,
    onAmountTextChange: (String) -> Unit,
    onIncrementAmount: () -> Unit,
    onDecrementAmount: () -> Unit,
    onManualLocationPicked: (Double, Double) -> Unit,
    onResetManualLocation: () -> Unit,
    onSaveClick: () -> Unit,
    onResetClick: () -> Unit
) {
    var showMiniMap by rememberSaveable { mutableStateOf(true) }
    var editLocationMode by rememberSaveable { mutableStateOf(false) }
    var pendingManualLat by remember { mutableStateOf<Double?>(null) }
    var pendingManualLon by remember { mutableStateOf<Double?>(null) }
    var fullScreenMap by remember { mutableStateOf(false) }

    val displayManualLat = if (editLocationMode && pendingManualLat != null) pendingManualLat else draft.manualLatitude
    val displayManualLon = if (editLocationMode && pendingManualLon != null) pendingManualLon else draft.manualLongitude

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // 1. Live GNSS Status Strip
        item {
            LiveGpsHeaderCard(
                locationState = locationState,
                requiredAccuracy = appConfig.gpsRequiredAccuracyMeters,
                primaryPhoto = draft.primaryPhoto,
                manualLat = draft.manualLatitude,
                manualLon = draft.manualLongitude
            )
        }

        // 2. Photo-First Capture Section
        item {
            SectionCard(
                title = "1. Saha Fotoğrafları (Önce Fotoğraf Çekin)",
                subtitle = "Her fotoğraf kendi GPS konumunu kaydeder. Kaydın ana konumu silinmeyen ilk fotoğraftan alınır."
            ) {
                if (draft.photos.isEmpty()) {
                    Button(
                        onClick = onTakePhotoClick,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(56.dp),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Icon(Icons.Rounded.CameraAlt, contentDescription = null)
                        Spacer(Modifier.width(10.dp))
                        Text("İlk Konumlu Fotoğrafı Çek", fontWeight = FontWeight.SemiBold)
                    }
                } else {
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        itemsIndexed(draft.photos, key = { _, p -> p.photoGuid }) { index, photo ->
                            DraftPhotoCard(
                                photo = photo,
                                isPrimary = index == 0,
                                onDelete = { onDeletePhoto(photo.photoGuid) }
                            )
                        }
                        item {
                            Surface(
                                onClick = onTakePhotoClick,
                                shape = RoundedCornerShape(14.dp),
                                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f),
                                modifier = Modifier
                                    .width(116.dp)
                                    .height(152.dp)
                                    .border(
                                        1.5.dp,
                                        MaterialTheme.colorScheme.primary.copy(alpha = 0.5f),
                                        RoundedCornerShape(14.dp)
                                    )
                            ) {
                                Column(
                                    modifier = Modifier.fillMaxSize(),
                                    verticalArrangement = Arrangement.Center,
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Icon(
                                        Icons.Rounded.AddAPhoto,
                                        contentDescription = "Yeni fotoğraf ekle",
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(30.dp)
                                    )
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        "Fotoğraf Ekle",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.primary,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // 2b. Location Verification Mini-Map + Optional Manual Pin Adjust (Option B)
        item {
            SectionCard(
                title = "Konum Doğrulama Haritası",
                subtitle = if (draft.hasManualLocation) {
                    String.format(Locale.US, "Düzeltilmiş konum: %.5f, %.5f (elle ayarlandı)", draft.manualLatitude, draft.manualLongitude)
                } else {
                    "Canlı GPS konumu ve çekilen fotoğraf noktasını haritada doğrulayın."
                }
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (editLocationMode) {
                        Button(
                            onClick = {
                                if (pendingManualLat != null && pendingManualLon != null) {
                                    onManualLocationPicked(pendingManualLat!!, pendingManualLon!!)
                                }
                                pendingManualLat = null
                                pendingManualLon = null
                                editLocationMode = false
                            },
                            enabled = pendingManualLat != null && pendingManualLon != null,
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Rounded.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Tamam", style = MaterialTheme.typography.labelMedium)
                        }
                        OutlinedButton(
                            onClick = {
                                pendingManualLat = null
                                pendingManualLon = null
                                editLocationMode = false
                            },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Vazgeç", style = MaterialTheme.typography.labelMedium)
                        }
                    } else {
                        FilterChip(
                            selected = false,
                            onClick = {
                                editLocationMode = true
                                pendingManualLat = draft.manualLatitude
                                pendingManualLon = draft.manualLongitude
                                showMiniMap = true
                            },
                            label = { Text("Konumu Düzelt") },
                            leadingIcon = { Icon(Icons.Rounded.EditLocationAlt, contentDescription = null, modifier = Modifier.size(16.dp)) }
                        )
                        if (draft.hasManualLocation) {
                            TextButton(
                                onClick = { onResetManualLocation() },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Icon(Icons.Rounded.Restore, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Orijinal GPS", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    IconButton(onClick = { fullScreenMap = true }, modifier = Modifier.size(32.dp)) {
                        Icon(Icons.Rounded.OpenInFull, contentDescription = "Haritayı büyüt", modifier = Modifier.size(18.dp))
                    }
                    IconButton(onClick = { showMiniMap = !showMiniMap }, modifier = Modifier.size(32.dp)) {
                        Icon(
                            if (showMiniMap) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                            contentDescription = if (showMiniMap) "Gizle" else "Göster",
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }

                if (showMiniMap) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(175.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .border(
                                width = if (editLocationMode) 2.dp else 1.dp,
                                color = if (editLocationMode) SignalRed else MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                                shape = RoundedCornerShape(12.dp)
                            )
                    ) {
                        CaptureLocationMapView(
                            liveLat = locationState.latitude,
                            liveLon = locationState.longitude,
                            liveAccuracyMeters = locationState.horizontalAccuracyMeters?.toDouble(),
                            photos = draft.photos,
                            manualLat = displayManualLat,
                            manualLon = displayManualLon,
                            editMode = editLocationMode,
                            tileUrlTemplate = appConfig.mapTileUrlTemplate,
                            defaultCenterLat = appConfig.mapDefaultCenterLat,
                            defaultCenterLon = appConfig.mapDefaultCenterLon,
                            onManualLocationPicked = { lat, lon ->
                                pendingManualLat = lat
                                pendingManualLon = lon
                            }
                        )
                    }
                }
            }
        }

        // 3. Dynamic Parent-Child Cascading Dropdowns
        item {
            SectionCard(
                title = "2. Katman ve Arıza Seçimi",
                subtitle = "Oracle veritabanından dinamik yüklenir. Kaydetmek için en az 1. seviye seçilmelidir."
            ) {
                DynamicCascadingDropdowns(
                    selectedChain = draft.selectedChain,
                    childrenForParent = childrenForParent,
                    onSelect = onSelectDropdown,
                    onClearFromLevel = onClearDropdownFromLevel
                )
            }
        }

        // 4. Permanently Displayed Notes, Amount Stepper & Cost Estimation Boxes
        item {
            SectionCard(
                title = "3. Saha Notları, Miktar ve Maliyet Tahmini",
                subtitle = draft.costAutoFilledFrom?.let { "Maliyet '$it' × ${draft.amount} üzerinden hesaplandı (düzenlenebilir)" }
                    ?: "Sürekli görünür — gözlem notunu, miktarı ve tahmini onarım maliyetini girin."
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.Top
                ) {
                    OutlinedTextField(
                        value = draft.notes,
                        onValueChange = onNotesChange,
                        label = { Text("Notlar") },
                        placeholder = { Text("Durum, konum detayı...") },
                        leadingIcon = { Icon(Icons.Rounded.Notes, contentDescription = null) },
                        minLines = 3,
                        maxLines = 5,
                        modifier = Modifier.weight(1.35f),
                        shape = RoundedCornerShape(12.dp)
                    )
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        // Amount (Miktar) Stepper Button
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f),
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(
                                    1.dp,
                                    MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                                    RoundedCornerShape(12.dp)
                                )
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text(
                                    text = "Miktar",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    FilledTonalIconButton(
                                        onClick = onDecrementAmount,
                                        enabled = draft.amount > 1,
                                        modifier = Modifier.size(32.dp)
                                    ) {
                                        Icon(Icons.Rounded.Remove, contentDescription = "Azalt", modifier = Modifier.size(16.dp))
                                    }
                                    BasicTextField(
                                        value = draft.amountText,
                                        onValueChange = onAmountTextChange,
                                        singleLine = true,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                        textStyle = TextStyle(
                                            color = MaterialTheme.colorScheme.onSurface,
                                            fontSize = MaterialTheme.typography.titleMedium.fontSize,
                                            fontWeight = FontWeight.Bold,
                                            textAlign = TextAlign.Center
                                        ),
                                        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                                        modifier = Modifier
                                            .weight(1f)
                                            .padding(horizontal = 4.dp)
                                    )
                                    FilledTonalIconButton(
                                        onClick = onIncrementAmount,
                                        modifier = Modifier.size(32.dp)
                                    ) {
                                        Icon(Icons.Rounded.Add, contentDescription = "Artır", modifier = Modifier.size(16.dp))
                                    }
                                }
                            }
                        }

                        OutlinedTextField(
                            value = draft.estimatedCostText,
                            onValueChange = onCostChange,
                            label = { Text("Maliyet") },
                            placeholder = { Text("0.00") },
                            leadingIcon = { Icon(Icons.Rounded.AttachMoney, contentDescription = null) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp)
                        )
                    }
                }
            }
        }

        // 5. Save & Reset Actions
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                OutlinedButton(
                    onClick = onResetClick,
                    modifier = Modifier
                        .weight(0.35f)
                        .height(52.dp),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Temizle")
                }

                Button(
                    onClick = onSaveClick,
                    enabled = draft.canSave,
                    modifier = Modifier
                        .weight(0.65f)
                        .height(52.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary)
                ) {
                    Icon(Icons.Rounded.Save, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (draft.canSave) "Kaydet (${draft.photos.size} Fotoğraf)" else "Fotoğraf Çek ve Katman Seç",
                        fontWeight = FontWeight.Bold
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }

    if (fullScreenMap) {
        Dialog(
            onDismissRequest = { fullScreenMap = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                CaptureLocationMapView(
                    liveLat = locationState.latitude,
                    liveLon = locationState.longitude,
                    liveAccuracyMeters = locationState.horizontalAccuracyMeters?.toDouble(),
                    photos = draft.photos,
                    manualLat = displayManualLat,
                    manualLon = displayManualLon,
                    editMode = editLocationMode,
                    tileUrlTemplate = appConfig.mapTileUrlTemplate,
                    defaultCenterLat = appConfig.mapDefaultCenterLat,
                    defaultCenterLon = appConfig.mapDefaultCenterLon,
                    onManualLocationPicked = { lat, lon ->
                        pendingManualLat = lat
                        pendingManualLon = lon
                    }
                )
                Row(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(start = 14.dp, top = 16.dp, end = 64.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (editLocationMode) {
                        Button(
                            onClick = {
                                if (pendingManualLat != null && pendingManualLon != null) {
                                    onManualLocationPicked(pendingManualLat!!, pendingManualLon!!)
                                }
                                pendingManualLat = null
                                pendingManualLon = null
                                editLocationMode = false
                            },
                            enabled = pendingManualLat != null && pendingManualLon != null,
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Rounded.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Tamam")
                        }
                        OutlinedButton(
                            onClick = {
                                pendingManualLat = null
                                pendingManualLon = null
                                editLocationMode = false
                            },
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("Vazgeç")
                        }
                    } else {
                        Button(
                            onClick = {
                                editLocationMode = true
                                pendingManualLat = draft.manualLatitude
                                pendingManualLon = draft.manualLongitude
                            },
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(Icons.Rounded.EditLocationAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Konumu Düzelt")
                        }
                        if (draft.hasManualLocation) {
                            OutlinedButton(onClick = onResetManualLocation, shape = RoundedCornerShape(10.dp)) {
                                Text("Orijinal GPS")
                            }
                        }
                    }
                }
                IconButton(
                    onClick = { fullScreenMap = false },
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(16.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.65f))
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = "Kapat", tint = Color.White)
                }
            }
        }
    }
}

@Composable
private fun LiveGpsHeaderCard(
    locationState: LocationUiState,
    requiredAccuracy: Double,
    primaryPhoto: GeoPhotoRecord?,
    manualLat: Double? = null,
    manualLon: Double? = null
) {
    val acc = locationState.horizontalAccuracyMeters?.toDouble()
    val badgeColor = when {
        acc == null -> SignalRed
        acc <= requiredAccuracy -> SignalGreen
        else -> SignalAmber
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f)
            ) {
                Icon(
                    imageVector = Icons.Rounded.LocationOn,
                    contentDescription = null,
                    tint = badgeColor,
                    modifier = Modifier.size(24.dp)
                )
                Column {
                    Text(
                        text = if (manualLat != null && manualLon != null) {
                            String.format(
                                Locale.US,
                                "Düzeltilmiş Konum: %.5f, %.5f",
                                manualLat,
                                manualLon
                            )
                        } else if (primaryPhoto?.latitude != null && primaryPhoto.longitude != null) {
                            String.format(
                                Locale.US,
                                "Kayıt Konumu (Foto #1): %.5f, %.5f",
                                primaryPhoto.latitude,
                                primaryPhoto.longitude
                            )
                        } else if (locationState.latitude != null && locationState.longitude != null) {
                            String.format(
                                Locale.US,
                                "Canlı GNSS: %.5f, %.5f",
                                locationState.latitude,
                                locationState.longitude
                            )
                        } else {
                            "GNSS konumu bekleniyor..."
                        },
                        style = MaterialTheme.typography.labelLarge,
                        fontFamily = FontFamily.Monospace,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = buildString {
                            if (acc != null) append(String.format(Locale.US, "Canlı ±%.1fm", acc))
                            else append("Sinyal yok")
                            append(" • Hedef ≤ ${requiredAccuracy.toInt()}m")
                            append(" • Uydu ${locationState.usedSatelliteCount}/${locationState.totalSatelliteCount}")
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}

@Composable
private fun DraftPhotoCard(
    photo: GeoPhotoRecord,
    isPrimary: Boolean,
    onDelete: () -> Unit
) {
    val context = LocalContext.current
    var bitmap by remember(photo.uri) { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(photo.uri) {
        bitmap = GeoPhotoManager.loadThumbnail(context, photo.uri, 256)
    }

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceVariant,
        modifier = Modifier
            .width(132.dp)
            .height(152.dp)
            .border(
                width = if (isPrimary) 2.dp else 1.dp,
                color = if (isPrimary) SignalGreen else MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
                shape = RoundedCornerShape(14.dp)
            )
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            if (bitmap != null) {
                Image(
                    bitmap = bitmap!!.asImageBitmap(),
                    contentDescription = photo.displayName,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Rounded.CameraAlt, contentDescription = null, tint = SkyAccent)
                }
            }

            if (isPrimary) {
                Surface(
                    shape = RoundedCornerShape(bottomEnd = 10.dp),
                    color = SignalGreen.copy(alpha = 0.92f),
                    modifier = Modifier.align(Alignment.TopStart)
                ) {
                    Text(
                        text = "ANA KONUM",
                        color = Color(0xFF052E16),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }
            }

            IconButton(
                onClick = onDelete,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(4.dp)
                    .size(26.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.65f))
            ) {
                Icon(
                    Icons.Rounded.Close,
                    contentDescription = "Fotoğrafı sil",
                    tint = Color.White,
                    modifier = Modifier.size(16.dp)
                )
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color.Black.copy(alpha = 0.72f))
                    .padding(horizontal = 6.dp, vertical = 4.dp)
            ) {
                Text(
                    text = buildString {
                        append("#${photo.sequenceNo}")
                        if (photo.locationSource == "CACHED_LAST_GOOD") {
                            append(" • ÖNBELLEK ${photo.locationFixAgeSeconds ?: 0}sn")
                        } else {
                            append(" • ${photo.accuracyMeters?.let { String.format(Locale.US, "±%.1fm", it) } ?: "GPS Yok"}")
                        }
                    },
                    color = if (photo.locationSource == "CACHED_LAST_GOOD") Color(0xFFBAE6FD) else Color.White,
                    style = MaterialTheme.typography.labelSmall,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1
                )
                Text(
                    text = photo.displayName.takeLast(14),
                    color = Color.White.copy(alpha = 0.75f),
                    style = MaterialTheme.typography.labelSmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DynamicCascadingDropdowns(
    selectedChain: List<DropdownItem>,
    childrenForParent: (Long?) -> List<DropdownItem>,
    onSelect: (Int, DropdownItem) -> Unit,
    onClearFromLevel: (Int) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        var levelIndex = 0
        var currentParentId: Long? = null

        while (true) {
            val options = childrenForParent(currentParentId)
            if (options.isEmpty()) break

            val selected = selectedChain.getOrNull(levelIndex)
            val capturedLevelIndex = levelIndex
            var expanded by remember(capturedLevelIndex, currentParentId) { mutableStateOf(false) }

            val label = when (capturedLevelIndex) {
                0 -> "1. Seviye — Katman (Zorunlu)"
                1 -> "2. Seviye — Kategori / Arıza"
                2 -> "3. Seviye — Alt Detay"
                else -> "${capturedLevelIndex + 1}. Seviye"
            }

            ExposedDropdownMenuBox(
                expanded = expanded,
                onExpandedChange = { expanded = !expanded }
            ) {
                OutlinedTextField(
                    value = selected?.let { item ->
                        val costSuffix = item.defaultUnitCost?.let {
                            String.format(Locale.US, " (%.0f %s)", it, item.currencyCode)
                        } ?: ""
                        "${item.name}$costSuffix"
                    } ?: "",
                    onValueChange = {},
                    readOnly = true,
                    label = { Text(label) },
                    placeholder = { Text("$label seçin") },
                    trailingIcon = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (selected != null) {
                                IconButton(
                                    onClick = {
                                        expanded = false
                                        onClearFromLevel(capturedLevelIndex)
                                    },
                                    modifier = Modifier.size(32.dp)
                                ) {
                                    Icon(
                                        Icons.Rounded.Close,
                                        contentDescription = "Seçimi temizle",
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                            ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded)
                        }
                    },
                    modifier = Modifier
                        .menuAnchor()
                        .fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                )

                ExposedDropdownMenu(
                    expanded = expanded,
                    onDismissRequest = { expanded = false }
                ) {
                    options.forEach { option ->
                        DropdownMenuItem(
                            text = {
                                Column {
                                    Text(option.name, fontWeight = FontWeight.Medium)
                                    val meta = listOfNotNull(
                                        option.description,
                                        option.defaultUnitCost?.let { String.format(Locale.US, "Tahmini %.2f %s", it, option.currencyCode) }
                                    ).joinToString(" • ")
                                    if (meta.isNotEmpty()) {
                                        Text(
                                            text = meta,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                            },
                            onClick = {
                                onSelect(capturedLevelIndex, option)
                                expanded = false
                            }
                        )
                    }
                }
            }

            if (selected == null) break
            currentParentId = selected.id
            levelIndex++
        }

        if (selectedChain.isNotEmpty()) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Icon(
                    Icons.Rounded.CheckCircle,
                    contentDescription = null,
                    tint = SignalGreen,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = selectedChain.joinToString("  ›  ") { it.name },
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }
    }
}

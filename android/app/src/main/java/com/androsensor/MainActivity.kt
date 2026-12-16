package com.androsensor

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeOut
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ListAlt
import androidx.compose.material.icons.rounded.AddAPhoto
import androidx.compose.material.icons.rounded.NetworkCheck
import androidx.compose.material.icons.rounded.SatelliteAlt
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import com.androsensor.camera.CameraCaptureDialog
import com.androsensor.data.PhotoQualityLevel
import com.androsensor.telemetry.TelemetryManager
import com.androsensor.ui.FieldCaptureTab
import com.androsensor.ui.LocationTab
import com.androsensor.ui.NetworkTab
import com.androsensor.ui.RecordsTab
import com.androsensor.ui.SettingsTab
import com.androsensor.ui.theme.AndroSensorTheme
import com.androsensor.ui.theme.SignalAmber
import com.androsensor.ui.theme.SignalGreen
import com.androsensor.ui.theme.SignalRed
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class AppTab(val titleTr: String, val navLabelTr: String) {
    CAPTURE("Saha Kaydı", "Kayıt Al"),
    RECORDS("Kayıtlar ve Harita", "Kayıtlar"),
    GNSS("GNSS Telemetri (Test)", "GNSS"),
    NETWORK("Ağ Kalitesi (Test)", "Ağ"),
    SETTINGS("Ayarlar ve Giriş", "Ayarlar")
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        TelemetryManager.initialize(applicationContext)
        enableEdgeToEdge()
        setContent {
            InfoTrackRoot()
        }
    }
}

@Composable
private fun InfoTrackRoot(viewModel: MainViewModel = viewModel()) {
    val appConfig by viewModel.appConfig.collectAsState()
    var showSplash by rememberSaveable { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        if (showSplash) {
            delay(1100L)
            showSplash = false
        }
    }

    AndroSensorTheme(
        themeModeName = appConfig.themeMode,
        colorSchemeName = appConfig.colorScheme
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            InfoTrackApp(viewModel = viewModel)
            AnimatedVisibility(
                visible = showSplash,
                exit = fadeOut(animationSpec = tween(durationMillis = 350))
            ) {
                Image(
                    painter = painterResource(id = R.drawable.splash_screen),
                    contentDescription = "SİZ Açılış Ekranı",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InfoTrackApp(viewModel: MainViewModel = viewModel()) {
    val context = LocalContext.current
    val focusManager = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    val locationState by viewModel.locationState.collectAsState()
    val networkState by viewModel.networkState.collectAsState()
    val capturedPhotos by viewModel.capturedPhotos.collectAsState()
    val draft by viewModel.draft.collectAsState()
    val appConfig by viewModel.appConfig.collectAsState()
    val savedRecords by viewModel.savedRecords.collectAsState()
    val authSession by viewModel.authSession.collectAsState()
    val pendingOtp by viewModel.pendingOtpChallenge.collectAsState()
    val isBusy by viewModel.isBusy.collectAsState()
    val statusBanner by viewModel.statusBanner.collectAsState()
    val lastGoodBreadcrumb by viewModel.lastGoodBreadcrumb.collectAsState()

    var selectedTab by rememberSaveable { mutableStateOf(AppTab.CAPTURE) }
    var showCameraDialog by remember { mutableStateOf(false) }

    // GNSS & Network tabs are ONLY visible when enabled via Oracle DB / per-user IT_USER_CONFIG
    val visibleTabs = remember(appConfig.showDebugTabs) {
        if (appConfig.showDebugTabs) {
            listOf(AppTab.CAPTURE, AppTab.RECORDS, AppTab.GNSS, AppTab.NETWORK, AppTab.SETTINGS)
        } else {
            listOf(AppTab.CAPTURE, AppTab.RECORDS, AppTab.SETTINGS)
        }
    }

    LaunchedEffect(selectedTab) {
        TelemetryManager.setCurrentScreen(selectedTab.name)
        TelemetryManager.logAnalytics("screen_view", screenName = selectedTab.name)
    }

    LaunchedEffect(appConfig.showDebugTabs) {
        if (!appConfig.showDebugTabs && (selectedTab == AppTab.GNSS || selectedTab == AppTab.NETWORK)) {
            selectedTab = AppTab.CAPTURE
        }
    }

    fun hasPermission(permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    var hasLocationPermission by remember {
        mutableStateOf(
            hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
                hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
        )
    }
    var hasCameraPermission by remember { mutableStateOf(hasPermission(Manifest.permission.CAMERA)) }
    var hasPhoneStatePermission by remember { mutableStateOf(hasPermission(Manifest.permission.READ_PHONE_STATE)) }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val granted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        hasLocationPermission = granted
        if (granted) {
            viewModel.ensureLocationTrackingStarted()
        } else {
            scope.launch { snackbarHostState.showSnackbar("GPS konumu için konum izni gereklidir.") }
        }
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val camGranted = results[Manifest.permission.CAMERA] == true
        val locGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            results[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            hasLocationPermission
        hasCameraPermission = camGranted
        hasLocationPermission = locGranted
        if (locGranted) {
            viewModel.ensureLocationTrackingStarted()
        }
        if (camGranted) {
            showCameraDialog = true
        } else {
            scope.launch { snackbarHostState.showSnackbar("Saha fotoğrafı çekmek için kamera izni gereklidir.") }
        }
    }

    val phoneStatePermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasPhoneStatePermission = granted
    }

    val startupPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val camGranted = results[Manifest.permission.CAMERA] == true || hasCameraPermission
        val locGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            results[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            hasLocationPermission
        val phoneGranted = results[Manifest.permission.READ_PHONE_STATE] == true || hasPhoneStatePermission

        hasCameraPermission = camGranted
        hasLocationPermission = locGranted
        hasPhoneStatePermission = phoneGranted

        if (locGranted) {
            viewModel.ensureLocationTrackingStarted()
        }
        if (!camGranted || !locGranted) {
            scope.launch {
                snackbarHostState.showSnackbar("Fotoğraf çekme ve konum takibi için Kamera ve Konum izinleri gereklidir.")
            }
        }
    }

    // Request Camera, Location (and legacy storage on Android 7-9) immediately on first app launch
    LaunchedEffect(Unit) {
        val missingAtStartup = buildList {
            if (!hasCameraPermission) add(Manifest.permission.CAMERA)
            if (!hasLocationPermission) {
                add(Manifest.permission.ACCESS_FINE_LOCATION)
                add(Manifest.permission.ACCESS_COARSE_LOCATION)
            }
            if (!hasPhoneStatePermission) add(Manifest.permission.READ_PHONE_STATE)
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P && !hasPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
                add(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            }
        }
        if (missingAtStartup.isNotEmpty()) {
            startupPermissionLauncher.launch(missingAtStartup.toTypedArray())
        } else {
            viewModel.ensureLocationTrackingStarted()
        }
    }

    LaunchedEffect(statusBanner) {
        statusBanner?.let { msg ->
            snackbarHostState.showSnackbar(msg)
            viewModel.clearStatusBanner()
        }
    }

    LaunchedEffect(hasLocationPermission) {
        if (hasLocationPermission) {
            viewModel.ensureLocationTrackingStarted()
        }
    }

    // Lifecycle-aware GNSS & Network recovery: cleanly pause on ON_STOP and re-register fresh listeners on ON_RESUME
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, hasLocationPermission) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> viewModel.onAppForegrounded(hasLocationPermission)
                Lifecycle.Event.ON_STOP -> viewModel.onAppBackgrounded()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    fun launchCameraFlow() {
        val needed = buildList {
            if (!hasCameraPermission) add(Manifest.permission.CAMERA)
            if (!hasLocationPermission) {
                add(Manifest.permission.ACCESS_FINE_LOCATION)
                add(Manifest.permission.ACCESS_COARSE_LOCATION)
            }
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P && !hasPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
                add(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            }
        }
        if (needed.isEmpty()) {
            viewModel.ensureLocationTrackingStarted()
            showCameraDialog = true
        } else {
            cameraPermissionLauncher.launch(needed.toTypedArray())
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    val shinyBorder = Brush.linearGradient(
                        colors = listOf(
                            Color.White.copy(alpha = 0.92f),
                            MaterialTheme.colorScheme.primary,
                            Color.White.copy(alpha = 0.78f),
                            MaterialTheme.colorScheme.tertiary
                        )
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .shadow(elevation = 4.dp, shape = RoundedCornerShape(10.dp))
                                .clip(RoundedCornerShape(10.dp))
                                .border(
                                    width = 1.8.dp,
                                    brush = shinyBorder,
                                    shape = RoundedCornerShape(10.dp)
                                )
                                .padding(1.5.dp)
                        ) {
                            Image(
                                painter = painterResource(id = R.drawable.ic_siz_logo_dark),
                                contentDescription = "SİZ Logo",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clip(RoundedCornerShape(8.dp))
                            )
                        }
                        Text(
                            text = "SİZ • ${selectedTab.titleTr}",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                },
                actions = {
                    val liveAcc = locationState.horizontalAccuracyMeters?.toDouble()
                    val gnssColor = when {
                        liveAcc == null -> SignalRed
                        liveAcc <= appConfig.gpsRequiredAccuracyMeters -> SignalGreen
                        else -> SignalAmber
                    }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.85f),
                        modifier = Modifier
                            .padding(end = 10.dp)
                            .border(
                                1.dp,
                                gnssColor.copy(alpha = 0.55f),
                                RoundedCornerShape(12.dp)
                            )
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(gnssColor)
                            )
                            Column {
                                Text(
                                    text = if (liveAcc != null) {
                                        String.format(Locale.US, "±%.1fm", liveAcc)
                                    } else {
                                        "GPS Yok"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "Uydu ${locationState.usedSatelliteCount}/${locationState.totalSatelliteCount}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.surface
                )
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = {
            NavigationBar {
                visibleTabs.forEach { tab ->
                    val icon = when (tab) {
                        AppTab.CAPTURE -> Icons.Rounded.AddAPhoto
                        AppTab.RECORDS -> Icons.AutoMirrored.Rounded.ListAlt
                        AppTab.GNSS -> Icons.Rounded.SatelliteAlt
                        AppTab.NETWORK -> Icons.Rounded.NetworkCheck
                        AppTab.SETTINGS -> Icons.Rounded.Tune
                    }
                    NavigationBarItem(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        icon = { Icon(icon, contentDescription = null) },
                        label = { Text(tab.navLabelTr) }
                    )
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .pointerInput(Unit) {
                    detectTapGestures(onTap = { focusManager.clearFocus() })
                }
        ) {
            when (selectedTab) {
                AppTab.CAPTURE -> FieldCaptureTab(
                    draft = draft,
                    locationState = locationState,
                    appConfig = appConfig,
                    childrenForParent = viewModel::childrenForParent,
                    onTakePhotoClick = ::launchCameraFlow,
                    onDeletePhoto = viewModel::removeDraftPhoto,
                    onSelectDropdown = viewModel::selectDropdownAtLevel,
                    onClearDropdownFromLevel = viewModel::clearDropdownFromLevel,
                    onNotesChange = viewModel::updateNotes,
                    onCostChange = viewModel::updateEstimatedCost,
                    onAmountTextChange = viewModel::updateAmountText,
                    onIncrementAmount = viewModel::incrementAmount,
                    onDecrementAmount = viewModel::decrementAmount,
                    onManualLocationPicked = viewModel::setManualLocation,
                    onResetManualLocation = viewModel::clearManualLocation,
                    onSaveClick = {
                        viewModel.saveCurrentFieldRecord { message ->
                            scope.launch { snackbarHostState.showSnackbar(message) }
                        }
                    },
                    onResetClick = viewModel::clearDraft
                )

                AppTab.RECORDS -> RecordsTab(
                    records = savedRecords,
                    networkState = networkState,
                    appConfig = appConfig,
                    isBusy = isBusy,
                    onSyncNow = { force -> viewModel.syncPendingRecords(force) },
                    onRefreshCatalog = viewModel::refreshFromOracleApi,
                    onDeleteRecord = viewModel::deleteSavedRecord
                )

                AppTab.GNSS -> LocationTab(
                    state = locationState,
                    capturedPhotos = capturedPhotos,
                    hasLocationPermission = hasLocationPermission,
                    onToggleTracking = {
                        if (hasLocationPermission) {
                            viewModel.toggleLocationTracking()
                        } else {
                            locationPermissionLauncher.launch(
                                arrayOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION
                                )
                            )
                        }
                    },
                    onOpenCamera = ::launchCameraFlow,
                    onRequestPermissions = {
                        locationPermissionLauncher.launch(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            )
                        )
                    }
                )

                AppTab.NETWORK -> NetworkTab(
                    state = networkState,
                    hasPhonePermission = hasPhoneStatePermission,
                    onRequestPermissions = {
                        phoneStatePermissionLauncher.launch(Manifest.permission.READ_PHONE_STATE)
                    }
                )

                AppTab.SETTINGS -> SettingsTab(
                    config = appConfig,
                    authSession = authSession,
                    pendingOtp = pendingOtp,
                    isBusy = isBusy,
                    onUpdateConfig = viewModel::updateConfig,
                    onRefreshFromApi = viewModel::refreshFromOracleApi,
                    onCleanupPhotos = viewModel::runPhotoRetentionCleanupNow,
                    onStartLdapLogin = viewModel::startLdapLogin,
                    onVerifySms = viewModel::verifySmsOtp,
                    onLogout = viewModel::logout
                )
            }
        }
    }

    if (showCameraDialog) {
        CameraCaptureDialog(
            currentLocation = locationState.currentLocation,
            lastFixTimeMillis = locationState.lastFixTimeMillis,
            fallbackBreadcrumb = if (appConfig.gpsCacheFallbackEnabled) lastGoodBreadcrumb else null,
            cacheMaxAgeMinutes = appConfig.gpsCacheMaxAgeMinutes,
            liveFreshnessSeconds = appConfig.gpsLiveFreshnessSeconds,
            recordGuid = draft.recordGuid,
            sequenceNo = draft.nextPhotoSequence,
            requiredAccuracyMeters = appConfig.gpsRequiredAccuracyMeters,
            blockOnPoorAccuracy = appConfig.gpsBlockOnPoorAccuracy,
            photoQualityLevel = PhotoQualityLevel.fromName(appConfig.photoQualityLevel),
            afTimeoutMs = appConfig.cameraAfTimeoutMs.toLong(),
            onPhotoSaved = { record ->
                viewModel.addCapturedPhoto(record)
                showCameraDialog = false
                scope.launch {
                    snackbarHostState.showSnackbar("Fotoğraf çekildi: ${record.displayName}")
                }
            },
            onError = { err ->
                scope.launch { snackbarHostState.showSnackbar(err) }
            },
            onDismiss = { showCameraDialog = false }
        )
    }
}

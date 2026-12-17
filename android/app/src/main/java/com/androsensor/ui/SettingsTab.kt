package com.androsensor.ui

import android.os.Build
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CleaningServices
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material.icons.rounded.PhoneAndroid
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.androsensor.BuildConfig
import com.androsensor.api.LdapLoginResult
import com.androsensor.data.AppColorScheme
import com.androsensor.data.AppConfig
import com.androsensor.data.AuthSessionState
import com.androsensor.data.PhotoQualityLevel
import com.androsensor.data.ThemeMode
import com.androsensor.ui.theme.SignalAmber
import com.androsensor.ui.theme.SignalGreen
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsTab(
    config: AppConfig,
    authSession: AuthSessionState,
    pendingOtp: LdapLoginResult?,
    isBusy: Boolean,
    onUpdateConfig: ((AppConfig) -> AppConfig) -> Unit,
    onRefreshFromApi: () -> Unit,
    onCleanupPhotos: () -> Unit,
    onStartLdapLogin: (String, String) -> Unit,
    onVerifySms: (String, String) -> Unit,
    onLogout: () -> Unit
) {
    var apiUrlText by remember(config.apiBaseUrl) { mutableStateOf(config.apiBaseUrl) }
    var accuracyText by remember(config.gpsRequiredAccuracyMeters) { mutableStateOf(config.gpsRequiredAccuracyMeters.toString()) }
    var retentionText by remember(config.photoRetentionDays) { mutableStateOf(config.photoRetentionDays.toString()) }
    var sessionHoursText by remember(config.authSessionValidityHours) { mutableStateOf(config.authSessionValidityHours.toString()) }

    var ldapUser by remember { mutableStateOf("") }
    var ldapPass by remember { mutableStateOf("") }
    var smsCode by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // 0. Theme & Color Scheme Configuration
        item {
            SectionCard(
                title = "Görünüm ve Tema Ayarları",
                subtitle = "Açık/Koyu tema modu ve uygulama renk paletini seçin."
            ) {
                Text(
                    text = "Tema Modu",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    ThemeMode.entries.forEach { mode ->
                        val icon = when (mode) {
                            ThemeMode.SYSTEM -> Icons.Rounded.PhoneAndroid
                            ThemeMode.LIGHT -> Icons.Rounded.LightMode
                            ThemeMode.DARK -> Icons.Rounded.DarkMode
                        }
                        FilterChip(
                            selected = config.themeMode == mode.name,
                            onClick = { onUpdateConfig { it.copy(themeMode = mode.name) } },
                            label = { Text(mode.labelTr) },
                            leadingIcon = { Icon(icon, contentDescription = null, modifier = Modifier.size(16.dp)) },
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Renk Paleti",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    AppColorScheme.entries.forEach { scheme ->
                        FilterChip(
                            selected = config.colorScheme == scheme.name,
                            onClick = { onUpdateConfig { it.copy(colorScheme = scheme.name) } },
                            label = { Text(scheme.labelTr) },
                            leadingIcon = {
                                Box(
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clip(CircleShape)
                                        .background(Color(scheme.previewHex))
                                )
                            }
                        )
                    }
                }
            }
        }

        // 1. Backend API Connection
        item {
            SectionCard(
                title = "Oracle REST API (.NET 10)",
                subtitle = "Tanım listeleri ve uygulama politikalarını sunucudan yerel veritabanına indirir."
            ) {
                OutlinedTextField(
                    value = apiUrlText,
                    onValueChange = { apiUrlText = it },
                    label = { Text("API Adresi (URL)") },
                    placeholder = { Text("http://192.168.1.107:5000") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                )
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = { onUpdateConfig { it.copy(apiBaseUrl = apiUrlText.trim()) } },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Text("Adresi Kaydet")
                    }
                    Button(
                        onClick = {
                            onUpdateConfig { it.copy(apiBaseUrl = apiUrlText.trim()) }
                            onRefreshFromApi()
                        },
                        enabled = !isBusy,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Rounded.Sync, contentDescription = null)
                        Spacer(Modifier.width(6.dp))
                        Text("Ayarları Çek")
                    }
                }
            }
        }

        // 2. Policy Configuration
        item {
            SectionCard(
                title = "Saha, GPS ve Senkronizasyon Politikaları",
                subtitle = "Oracle IT_APP_CONFIG ve IT_USER_CONFIG tablolarından yönetilir."
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = accuracyText,
                            onValueChange = { v ->
                                accuracyText = v
                                v.toDoubleOrNull()?.let { d -> onUpdateConfig { it.copy(gpsRequiredAccuracyMeters = d) } }
                            },
                            label = { Text("GPS Hassas.(m)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp)
                        )
                        OutlinedTextField(
                            value = retentionText,
                            onValueChange = { v ->
                                retentionText = v
                                v.toIntOrNull()?.let { d -> onUpdateConfig { it.copy(photoRetentionDays = d) } }
                            },
                            label = { Text("Foto (Gün)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp)
                        )
                        OutlinedTextField(
                            value = sessionHoursText,
                            onValueChange = { v ->
                                sessionHoursText = v
                                v.toIntOrNull()?.let { h -> onUpdateConfig { it.copy(authSessionValidityHours = h) } }
                            },
                            label = { Text("Oturum (Sa)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp)
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Düşük GPS Doğruluğunda Çekimi Engelle", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                            Text(
                                if (config.gpsBlockOnPoorAccuracy) "Sıkı engelleme açık" else "Yalnızca uyar (varsayılan)",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Switch(
                            checked = config.gpsBlockOnPoorAccuracy,
                            onCheckedChange = { checked -> onUpdateConfig { it.copy(gpsBlockOnPoorAccuracy = checked) } }
                        )
                    }

                    Text(
                        text = "Fotoğraf Kayıt Kalitesi (Oracle DB'den yüklenir, cihazdan seçilebilir)",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        PhotoQualityLevel.entries.forEach { level ->
                            FilterChip(
                                selected = config.photoQualityLevel.equals(level.name, ignoreCase = true),
                                onClick = { onUpdateConfig { it.copy(photoQualityLevel = level.name) } },
                                label = { Text("${level.labelTr} (${level.summaryTr})", style = MaterialTheme.typography.labelSmall) }
                            )
                        }
                    }

                    Text(
                        text = "Hata Ayıklama / Test Sekmeleri (GNSS & Ağ): ${if (config.showDebugTabs) "AÇIK (Veritabanı/Kullanıcı yetkili)" else "GİZLİ (Üretim modu — Oracle IT_USER_CONFIG ile açılır)"}",
                        style = MaterialTheme.typography.labelSmall,
                        color = if (config.showDebugTabs) SignalGreen else MaterialTheme.colorScheme.onSurfaceVariant,
                        fontWeight = FontWeight.Medium
                    )
                    Text(
                        text = "Kapalı Alan GPS Yedeği: Her ${config.gpsBreadcrumbIntervalSeconds}sn önbellekle • Maks. yaş ${config.gpsCacheMaxAgeMinutes}dk • Çıkış telafi penceresi ${config.gpsRecoveryWindowMinutes}dk",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = "Arka Plan Aktarım Kuralı: ${config.syncMinNetworkType} • Sinyal ≥ ${config.syncMinSignalLevel}/4 • Doğrulanmış İnternet=${if (config.syncRequireValidatedInternet) "Evet" else "Hayır"} • İndirme ≥ ${config.syncMinDownstreamKbps} Kbps • Yükleme ≥ ${config.syncMinUpstreamKbps} Kbps • Her ${config.syncIntervalMinutes}dk",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = "Dosya Yükleme Modu: ${if (config.fileUploadEnabled) "Aktif (${config.fileUploadApiUrl})" else "Kapalı (v1: yalnız üstveri Oracle'a yazılır, fotoğraflar cihazda kalır)"}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    OutlinedButton(
                        onClick = onCleanupPhotos,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Rounded.CleaningServices, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text("Eski Fotoğrafları Şimdi Temizle (${config.photoRetentionDays} gün)")
                    }
                }
            }
        }

        // 3. LDAP + SMS Verification
        item {
            SectionCard(
                title = "LDAP + SMS Doğrulama (${config.authSessionValidityHours} Saat Geçerli)",
                subtitle = if (config.authEnabled) "Kimlik doğrulama AKTİF." else "İlk test sürümü için devre dışı (TEST_USER modu)."
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(
                            if (config.authEnabled) Icons.Rounded.Lock else Icons.Rounded.LockOpen,
                            contentDescription = null,
                            tint = if (config.authEnabled) SignalGreen else SignalAmber
                        )
                        Text(
                            text = if (config.authEnabled) "Kimlik Doğrulama Açık" else "Kimlik Doğrulama Kapalı (Test)",
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    Switch(
                        checked = config.authEnabled,
                        onCheckedChange = { enabled -> onUpdateConfig { it.copy(authEnabled = enabled) } }
                    )
                }

                if (authSession.isValidNow()) {
                    val expStr = SimpleDateFormat("dd.MM.yyyy HH:mm", Locale("tr", "TR")).format(Date(authSession.expiresAtMillis ?: 0L))
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "Oturum açık: ${authSession.username} • Geçerlilik: $expStr",
                        color = SignalGreen,
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium
                    )
                    Spacer(Modifier.height(6.dp))
                    OutlinedButton(onClick = onLogout, modifier = Modifier.fillMaxWidth()) {
                        Text("Oturumu Kapat")
                    }
                } else if (config.authEnabled) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = ldapUser,
                        onValueChange = { ldapUser = it },
                        label = { Text("LDAP Kullanıcı Adı") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = ldapPass,
                        onValueChange = { ldapPass = it },
                        label = { Text("LDAP Şifresi") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    )
                    Spacer(Modifier.height(8.dp))
                    Button(
                        onClick = { onStartLdapLogin(ldapUser.trim(), ldapPass) },
                        enabled = !isBusy && ldapUser.isNotBlank() && ldapPass.isNotBlank(),
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Text("1. Adım: LDAP Doğrula ve SMS Gönder")
                    }

                    if (pendingOtp != null) {
                        Spacer(Modifier.height(10.dp))
                        OutlinedTextField(
                            value = smsCode,
                            onValueChange = { smsCode = it },
                            label = { Text("6 Haneli SMS Kodu (${pendingOtp.maskedPhone})") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp)
                        )
                        Spacer(Modifier.height(8.dp))
                        Button(
                            onClick = { onVerifySms(ldapUser.trim(), smsCode.trim()) },
                            enabled = !isBusy && smsCode.length >= 4,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Text("2. Adım: SMS Doğrula (${config.authSessionValidityHours} Saat Oturum)")
                        }
                    }
                }
            }
        }
        // 4. App Version & Device Info
        item {
            SectionCard(
                title = "Uygulama Bilgisi",
                subtitle = "SİZ — Sahanın İzi Saha Veri Toplama Uygulaması"
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Sürüm: v${BuildConfig.VERSION_NAME} (Derleme ${BuildConfig.VERSION_CODE})",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}

package com.androsensor.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import com.androsensor.data.AppColorScheme
import com.androsensor.data.ThemeMode

val SignalGreen = Color(0xFF34D399)
val SignalAmber = Color(0xFFFBBF24)
val SignalRed = Color(0xFFF87171)
val SkyAccent = Color(0xFF38BDF8)
val IndigoAccent = Color(0xFF818CF8)

private fun buildDarkPalette(scheme: AppColorScheme): ColorScheme = when (scheme) {
    AppColorScheme.OCEAN -> darkColorScheme(
        primary = Color(0xFF38BDF8),
        onPrimary = Color(0xFF062033),
        primaryContainer = Color(0xFF0E3A5C),
        onPrimaryContainer = Color(0xFFC9ECFF),
        secondary = Color(0xFF34D399),
        onSecondary = Color(0xFF04291E),
        secondaryContainer = Color(0xFF0A3D2E),
        onSecondaryContainer = Color(0xFFA7F3D0),
        tertiary = Color(0xFF818CF8),
        background = Color(0xFF0B1220),
        onBackground = Color(0xFFE2E8F0),
        surface = Color(0xFF111A2E),
        onSurface = Color(0xFFE2E8F0),
        surfaceVariant = Color(0xFF1B2742),
        onSurfaceVariant = Color(0xFF94A3B8),
        outline = Color(0xFF2B3B5E)
    )
    AppColorScheme.EMERALD -> darkColorScheme(
        primary = Color(0xFF34D399),
        onPrimary = Color(0xFF022C22),
        primaryContainer = Color(0xFF064E3B),
        onPrimaryContainer = Color(0xFFA7F3D0),
        secondary = Color(0xFF2DD4BF),
        onSecondary = Color(0xFF042F2E),
        secondaryContainer = Color(0xFF115E59),
        onSecondaryContainer = Color(0xFF99F6E4),
        tertiary = Color(0xFF60A5FA),
        background = Color(0xFF071512),
        onBackground = Color(0xFFE2F5EE),
        surface = Color(0xFF0D1F1B),
        onSurface = Color(0xFFE2F5EE),
        surfaceVariant = Color(0xFF15302A),
        onSurfaceVariant = Color(0xFF94B8AC),
        outline = Color(0xFF234D43)
    )
    AppColorScheme.AMBER -> darkColorScheme(
        primary = Color(0xFFFBBF24),
        onPrimary = Color(0xFF3B1E00),
        primaryContainer = Color(0xFF663800),
        onPrimaryContainer = Color(0xFFFDE68A),
        secondary = Color(0xFFFB923C),
        onSecondary = Color(0xFF3B1500),
        secondaryContainer = Color(0xFF7C2D12),
        onSecondaryContainer = Color(0xFFFED7AA),
        tertiary = Color(0xFF38BDF8),
        background = Color(0xFF17120B),
        onBackground = Color(0xFFF5EFE6),
        surface = Color(0xFF211A11),
        onSurface = Color(0xFFF5EFE6),
        surfaceVariant = Color(0xFF302619),
        onSurfaceVariant = Color(0xFFC2B29F),
        outline = Color(0xFF4D3E2B)
    )
    AppColorScheme.CRIMSON -> darkColorScheme(
        primary = Color(0xFFF87171),
        onPrimary = Color(0xFF3B0808),
        primaryContainer = Color(0xFF7F1D1D),
        onPrimaryContainer = Color(0xFFFECACA),
        secondary = Color(0xFFFB7185),
        onSecondary = Color(0xFF3B0712),
        secondaryContainer = Color(0xFF881337),
        onSecondaryContainer = Color(0xFFFECDD3),
        tertiary = Color(0xFFFBBF24),
        background = Color(0xFF180C0E),
        onBackground = Color(0xFFF7E8EA),
        surface = Color(0xFF221215),
        onSurface = Color(0xFFF7E8EA),
        surfaceVariant = Color(0xFF331C20),
        onSurfaceVariant = Color(0xFFC4A1A7),
        outline = Color(0xFF522D34)
    )
    AppColorScheme.VIOLET -> darkColorScheme(
        primary = Color(0xFFA78BFA),
        onPrimary = Color(0xFF230E52),
        primaryContainer = Color(0xFF4C1D95),
        onPrimaryContainer = Color(0xFFEDE9FE),
        secondary = Color(0xFFC084FC),
        onSecondary = Color(0xFF2E1065),
        secondaryContainer = Color(0xFF581C87),
        onSecondaryContainer = Color(0xFFF3E8FF),
        tertiary = Color(0xFF38BDF8),
        background = Color(0xFF100C1E),
        onBackground = Color(0xFFECE9F7),
        surface = Color(0xFF18122B),
        onSurface = Color(0xFFECE9F7),
        surfaceVariant = Color(0xFF261E42),
        onSurfaceVariant = Color(0xFFAAA0C7),
        outline = Color(0xFF3D3166)
    )
}

private fun buildLightPalette(scheme: AppColorScheme): ColorScheme = when (scheme) {
    AppColorScheme.OCEAN -> lightColorScheme(
        primary = Color(0xFF0284C7),
        onPrimary = Color.White,
        primaryContainer = Color(0xFFE0F2FE),
        onPrimaryContainer = Color(0xFF073B5C),
        secondary = Color(0xFF059669),
        onSecondary = Color.White,
        secondaryContainer = Color(0xFFD1FAE5),
        onSecondaryContainer = Color(0xFF064E3B),
        tertiary = Color(0xFF4F46E5),
        background = Color(0xFFF8FAFC),
        onBackground = Color(0xFF0F172A),
        surface = Color.White,
        onSurface = Color(0xFF0F172A),
        surfaceVariant = Color(0xFFF1F5F9),
        onSurfaceVariant = Color(0xFF475569),
        outline = Color(0xFFCBD5E1)
    )
    AppColorScheme.EMERALD -> lightColorScheme(
        primary = Color(0xFF059669),
        onPrimary = Color.White,
        primaryContainer = Color(0xFFD1FAE5),
        onPrimaryContainer = Color(0xFF064E3B),
        secondary = Color(0xFF0D9488),
        onSecondary = Color.White,
        secondaryContainer = Color(0xFFCCFBF1),
        onSecondaryContainer = Color(0xFF134E4A),
        tertiary = Color(0xFF0284C7),
        background = Color(0xFFF4FBF8),
        onBackground = Color(0xFF0B1F19),
        surface = Color.White,
        onSurface = Color(0xFF0B1F19),
        surfaceVariant = Color(0xFFEAF5F0),
        onSurfaceVariant = Color(0xFF3F5E54),
        outline = Color(0xFFBBD6CC)
    )
    AppColorScheme.AMBER -> lightColorScheme(
        primary = Color(0xFFD97706),
        onPrimary = Color.White,
        primaryContainer = Color(0xFFFEF3C7),
        onPrimaryContainer = Color(0xFF78350F),
        secondary = Color(0xFFEA580C),
        onSecondary = Color.White,
        secondaryContainer = Color(0xFFFFEDD5),
        onSecondaryContainer = Color(0xFF7C2D12),
        tertiary = Color(0xFF0284C7),
        background = Color(0xFFFFFBF5),
        onBackground = Color(0xFF261A0C),
        surface = Color.White,
        onSurface = Color(0xFF261A0C),
        surfaceVariant = Color(0xFFF7EFE4),
        onSurfaceVariant = Color(0xFF6B5740),
        outline = Color(0xFFDECBB5)
    )
    AppColorScheme.CRIMSON -> lightColorScheme(
        primary = Color(0xFFDC2626),
        onPrimary = Color.White,
        primaryContainer = Color(0xFFFEE2E2),
        onPrimaryContainer = Color(0xFF7F1D1D),
        secondary = Color(0xFFE11D48),
        onSecondary = Color.White,
        secondaryContainer = Color(0xFFFFE4E6),
        onSecondaryContainer = Color(0xFF881337),
        tertiary = Color(0xFFD97706),
        background = Color(0xFFFFF8F8),
        onBackground = Color(0xFF260D10),
        surface = Color.White,
        onSurface = Color(0xFF260D10),
        surfaceVariant = Color(0xFFF9ECEE),
        onSurfaceVariant = Color(0xFF6E4B50),
        outline = Color(0xFFE0C1C6)
    )
    AppColorScheme.VIOLET -> lightColorScheme(
        primary = Color(0xFF7C3AED),
        onPrimary = Color.White,
        primaryContainer = Color(0xFFEDE9FE),
        onPrimaryContainer = Color(0xFF4C1D95),
        secondary = Color(0xFF9333EA),
        onSecondary = Color.White,
        secondaryContainer = Color(0xFFF3E8FF),
        onSecondaryContainer = Color(0xFF581C87),
        tertiary = Color(0xFF0284C7),
        background = Color(0xFFFAF8FF),
        onBackground = Color(0xFF19122E),
        surface = Color.White,
        onSurface = Color(0xFF19122E),
        surfaceVariant = Color(0xFFF2EEFC),
        onSurfaceVariant = Color(0xFF544A70),
        outline = Color(0xFFD2C8EB)
    )
}

@Composable
fun AndroSensorTheme(
    themeModeName: String = ThemeMode.SYSTEM.name,
    colorSchemeName: String = AppColorScheme.OCEAN.name,
    content: @Composable () -> Unit
) {
    val themeMode = runCatching { ThemeMode.valueOf(themeModeName) }.getOrDefault(ThemeMode.SYSTEM)
    val scheme = runCatching { AppColorScheme.valueOf(colorSchemeName) }.getOrDefault(AppColorScheme.OCEAN)

    val useDark = when (themeMode) {
        ThemeMode.DARK -> true
        ThemeMode.LIGHT -> false
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
    }

    val colorScheme = if (useDark) buildDarkPalette(scheme) else buildLightPalette(scheme)

    // Keep Android status bar (clock, Wi-Fi, battery) and navigation bar icons readable
    // whenever the user switches between Light / Dark / System theme inside the app.
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            val insetsController = WindowCompat.getInsetsController(window, view)
            insetsController.isAppearanceLightStatusBars = !useDark
            insetsController.isAppearanceLightNavigationBars = !useDark
        }
    }

    MaterialTheme(
        colorScheme = colorScheme,
        content = content
    )
}

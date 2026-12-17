# =============================================================================
# SİZ (Sahanın İzi) - Release R8 Obfuscation & Hardening Rules
# =============================================================================

# Flatten obfuscated classes into a single short package & hide source filenames
-repackageclasses 'o'
-allowaccessmodification
-renamesourcefileattribute SourceFile

# Strip verbose/debug/info/warning Log calls from release APK
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
}

# Keep WebView @JavascriptInterface callbacks (used by RecordsBasemapView & CaptureLocationMapView)
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep JobService registered in AndroidManifest.xml
-keep class com.androsensor.sync.FieldSyncJobService { *; }

# Keep CameraX & ExifInterface reflection entry points
-keep class androidx.camera.** { *; }
-keep class androidx.exifinterface.** { *; }

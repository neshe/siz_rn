import { AppConfig, GpsBreadcrumb, LocationSource } from '../types/field';
import { telemetryManager } from '../telemetry/telemetryManager';

export interface DeviceLocationLike {
  latitude: number | null;
  longitude: number | null;
  horizontalAccuracyMeters: number | null;
  lastFixTimeMillis: number | null;
}

export interface DeviceAnchorLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  source: LocationSource;
  ageSeconds: number;
}

export interface ManualLocationCheckResult {
  ok: boolean;
  distanceMeters: number | null;
  maxDistanceMeters: number;
  anchor: DeviceAnchorLocation | null;
  errorMessage: string | null;
}

/**
 * Resolves the device's current reference anchor using the exact same priority
 * as photo/record capture:
 * 1) Fresh accurate live GPS
 * 2) Cached last-good breadcrumb (checked against max(2 * liveAccuracy, gpsCacheMaxDistanceMeters) & gpsCacheMaxAgeMinutes)
 * 3) Any available live GPS fix
 */
export function resolveDeviceAnchorLocation(
  locationState: DeviceLocationLike,
  lastGoodBreadcrumb: GpsBreadcrumb | null,
  appConfig: AppConfig,
): DeviceAnchorLocation | null {
  const now = Date.now();
  const liveLat = locationState.latitude;
  const liveLon = locationState.longitude;
  const liveAcc = locationState.horizontalAccuracyMeters;
  const liveAgeSec =
    locationState.lastFixTimeMillis != null
      ? Math.max(0, Math.round((now - locationState.lastFixTimeMillis) / 1000))
      : null;
  const liveIsFresh = liveAgeSec != null && liveAgeSec <= appConfig.gpsLiveFreshnessSeconds;
  const liveIsGood =
    liveLat != null &&
    liveLon != null &&
    liveIsFresh &&
    liveAcc != null &&
    liveAcc <= appConfig.gpsRequiredAccuracyMeters;

  if (liveIsGood) {
    return {
      latitude: liveLat,
      longitude: liveLon,
      accuracyMeters: liveAcc,
      source: 'LIVE_GPS',
      ageSeconds: liveAgeSec ?? 0,
    };
  }

  if (appConfig.gpsCacheFallbackEnabled && lastGoodBreadcrumb) {
    const crumbAgeSec = Math.max(0, Math.round((now - lastGoodBreadcrumb.capturedAtMillis) / 1000));
    let withinAllowedDistance = true;
    if (liveLat != null && liveLon != null && liveIsFresh) {
      const distMeters = telemetryManager.haversineMeters(
        liveLat,
        liveLon,
        lastGoodBreadcrumb.latitude,
        lastGoodBreadcrumb.longitude,
      );
      const maxDist = Math.max(
        (liveAcc ?? 0) * 2,
        Math.max(20, appConfig.gpsCacheMaxDistanceMeters),
      );
      withinAllowedDistance = distMeters <= maxDist;
    }
    if (withinAllowedDistance && crumbAgeSec <= appConfig.gpsCacheMaxAgeMinutes * 60) {
      return {
        latitude: lastGoodBreadcrumb.latitude,
        longitude: lastGoodBreadcrumb.longitude,
        accuracyMeters: lastGoodBreadcrumb.accuracyMeters,
        source: 'CACHED_LAST_GOOD',
        ageSeconds: crumbAgeSec,
      };
    }
  }

  if (liveLat != null && liveLon != null) {
    return {
      latitude: liveLat,
      longitude: liveLon,
      accuracyMeters: liveAcc,
      source: 'LIVE_GPS',
      ageSeconds: liveAgeSec ?? 0,
    };
  }

  return null;
}

/**
 * Validates that a manually picked / drawn coordinate is within the configured
 * MAX_MANUAL_LOCATION_DISTANCE_METERS (0 = unlimited) of the device's anchor location.
 */
export function validateManualLocationDistance(
  pickedLat: number,
  pickedLon: number,
  anchor: DeviceAnchorLocation | null,
  maxDistanceMeters: number,
): ManualLocationCheckResult {
  if (!maxDistanceMeters || maxDistanceMeters <= 0) {
    return {
      ok: true,
      distanceMeters: anchor
        ? Math.round(telemetryManager.haversineMeters(anchor.latitude, anchor.longitude, pickedLat, pickedLon))
        : null,
      maxDistanceMeters: 0,
      anchor,
      errorMessage: null,
    };
  }

  if (!anchor) {
    return {
      ok: false,
      distanceMeters: null,
      maxDistanceMeters,
      anchor: null,
      errorMessage: `Konum seçimi için aktif veya önbellekte geçerli GPS konumu gereklidir (maks. ${maxDistanceMeters}m).`,
    };
  }

  const dist = Math.round(
    telemetryManager.haversineMeters(anchor.latitude, anchor.longitude, pickedLat, pickedLon),
  );
  if (dist > maxDistanceMeters) {
    return {
      ok: false,
      distanceMeters: dist,
      maxDistanceMeters,
      anchor,
      errorMessage: `Seçilen konum mevcut konumunuzdan ${dist}m uzakta. Maksimum izin verilen mesafe ${maxDistanceMeters}m.`,
    };
  }

  return {
    ok: true,
    distanceMeters: dist,
    maxDistanceMeters,
    anchor,
    errorMessage: null,
  };
}

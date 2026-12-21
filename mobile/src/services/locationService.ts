import * as Location from 'expo-location';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { INITIAL_LOCATION_STATE, LocationUiState } from '../types/location';

type Listener = (state: LocationUiState) => void;
type ServiceStateListener = (enabled: boolean) => void;

class LocationTelemetryService {
  private state: LocationUiState = {
    ...INITIAL_LOCATION_STATE,
    supportsRawSatellites: false,
  };
  private listeners = new Set<Listener>();
  private serviceListeners = new Set<ServiceStateListener>();
  private watchSub: Location.LocationSubscription | null = null;
  private fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
  private serviceMonitorTimer: ReturnType<typeof setInterval> | null = null;
  private appStateSub: { remove: () => void } | null = null;
  private wantTracking = false;
  private lastServicesEnabled: boolean | null = null;

  getState(): LocationUiState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeServiceState(listener: ServiceStateListener): () => void {
    this.serviceListeners.add(listener);
    return () => {
      this.serviceListeners.delete(listener);
    };
  }

  private emitServiceState(enabled: boolean): void {
    this.serviceListeners.forEach((fn) => fn(enabled));
  }

  private ensureMonitors(): void {
    if (!this.serviceMonitorTimer) {
      this.serviceMonitorTimer = setInterval(() => {
        void this.checkServicesAndRecover();
      }, 2500);
    }
    if (!this.appStateSub) {
      this.appStateSub = AppState.addEventListener('change', (next: AppStateStatus) => {
        if (next === 'active') {
          void this.checkServicesAndRecover();
        }
      });
    }
  }

  async checkServicesAndRecover(): Promise<void> {
    if (!this.wantTracking) return;
    const perm = await Location.getForegroundPermissionsAsync().catch(() => ({ granted: false }));
    if (!perm.granted) return;

    const enabled = await Location.hasServicesEnabledAsync().catch(() => true);
    const prev = this.lastServicesEnabled;

    if (!enabled) {
      if (this.watchSub) {
        this.watchSub.remove();
        this.watchSub = null;
      }
      if (this.fallbackPollTimer) {
        clearInterval(this.fallbackPollTimer);
        this.fallbackPollTimer = null;
      }
      if (prev !== false) {
        this.lastServicesEnabled = false;
        this.update({
          isTracking: false,
          gnssActive: false,
          gpsProviderEnabled: false,
          networkProviderEnabled: false,
          statusMessage: 'GPS / Konum servisi kapalı — Lütfen cihaz ayarlarından açın',
        });
        this.emitServiceState(false);
      }
      return;
    }

    // Services are ON: if previously OFF or watch was stopped, automatically restart!
    if (prev === false || !this.watchSub) {
      const wasOff = prev === false;
      this.lastServicesEnabled = true;
      if (wasOff) {
        this.emitServiceState(true);
      }
      await this.startWatchInternal();
    }
  }

  private update(patch: Partial<LocationUiState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn(this.state));
  }

  async refreshProviderStatus(): Promise<void> {
    try {
      const status = await Location.getProviderStatusAsync();
      this.update({
        gpsProviderEnabled: Boolean(status.gpsAvailable ?? status.locationServicesEnabled),
        networkProviderEnabled: Boolean(status.networkAvailable ?? status.locationServicesEnabled),
      });
    } catch {
      // ignore
    }
  }

  async startTracking(): Promise<void> {
    this.wantTracking = true;
    this.ensureMonitors();

    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) {
      this.update({
        isTracking: false,
        gnssActive: false,
        statusMessage: 'Konum izni gerekli',
      });
      return;
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    await this.refreshProviderStatus();

    if (!servicesEnabled) {
      const changed = this.lastServicesEnabled !== false;
      this.lastServicesEnabled = false;
      this.update({
        isTracking: false,
        gnssActive: false,
        gpsProviderEnabled: false,
        networkProviderEnabled: false,
        statusMessage: 'GPS / Konum servisi kapalı — Lütfen cihaz ayarlarından açın',
      });
      if (changed) {
        this.emitServiceState(false);
      }
      return;
    }

    this.lastServicesEnabled = true;
    if (this.watchSub) return;
    await this.startWatchInternal();
  }

  private async startWatchInternal(): Promise<void> {
    if (this.watchSub) return;
    await this.refreshProviderStatus();

    this.update({
      isTracking: true,
      gnssActive: true,
      statusMessage: 'GNSS sinyali aranıyor...',
    });

    // 1. Seed immediately with last known OS location (no strict maxAge so user gets an instant fix)
    void Location.getLastKnownPositionAsync()
      .then((last) => {
        if (last) {
          this.applyLocationObject(last, 'LAST_KNOWN');
        }
      })
      .catch(() => {});

    // 2. Kick-start fast fixes (Balanced for immediate indoor lock + High for GNSS)
    void Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    })
      .then((pos) => {
        if (pos) {
          this.applyLocationObject(pos, Platform.OS === 'ios' ? 'CORE_LOCATION' : 'FUSED');
        }
      })
      .catch(() => {});

    void Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    })
      .then((pos) => {
        if (pos) {
          this.applyLocationObject(pos, Platform.OS === 'ios' ? 'CORE_LOCATION' : 'GNSS');
        }
      })
      .catch(() => {});

    // 3. Continuous high-accuracy GNSS watch (with automatic fallback to Balanced if Highest fails)
    try {
      this.watchSub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Highest,
          timeInterval: 1000,
          distanceInterval: 0,
        },
        (loc) => {
          this.applyLocationObject(loc, Platform.OS === 'ios' ? 'CORE_LOCATION' : 'GNSS');
        },
      );
    } catch {
      try {
        this.watchSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 2000,
            distanceInterval: 0,
          },
          (loc) => {
            this.applyLocationObject(loc, Platform.OS === 'ios' ? 'CORE_LOCATION' : 'NETWORK');
          },
        );
      } catch (err: any) {
        this.update({
          isTracking: false,
          gnssActive: false,
          statusMessage: `Konum başlatılamadı: ${err?.message ?? 'Bilinmeyen hata'}`,
        });
      }
    }

    // 4. Fallback poll if no fresh fix has arrived (faster on cold start: every 3.5s)
    if (!this.fallbackPollTimer) {
      this.fallbackPollTimer = setInterval(() => {
        const lastTs = this.state.lastFixTimeMillis;
        if (!lastTs || Date.now() - lastTs > 6000) {
          void Location.getLastKnownPositionAsync()
            .then((last) => {
              if (last && !this.state.lastFixTimeMillis) {
                this.applyLocationObject(last, 'LAST_KNOWN');
              }
            })
            .catch(() => {});
          void Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          })
            .then((pos) => {
              if (pos) {
                this.applyLocationObject(pos, Platform.OS === 'ios' ? 'CORE_LOCATION' : 'FUSED');
              }
            })
            .catch(() => {});
        }
      }, 3500);
    }
  }

  private applyLocationObject(loc: Location.LocationObject, providerLabel: string): void {
    const c = loc.coords;
    const acc = c.accuracy != null && c.accuracy >= 0 ? c.accuracy : null;
    const prevFix = this.state.lastFixTimeMillis;
    const prevAcc = this.state.horizontalAccuracyMeters;
    const now = loc.timestamp || Date.now();

    // Prevent coarse/stale readings from overwriting a fresh (<10s) higher-precision fix
    if (
      prevFix &&
      now - prevFix < 10_000 &&
      prevAcc != null &&
      acc != null &&
      acc > prevAcc * 2.5 &&
      (providerLabel === 'LAST_KNOWN' || providerLabel === 'FUSED')
    ) {
      return;
    }

    const accuracyText = acc != null ? `±${acc.toFixed(1)}m` : 'n/a';
    this.update({
      isTracking: true,
      gnssActive: true,
      latitude: c.latitude,
      longitude: c.longitude,
      altitudeMeters: c.altitude ?? null,
      speedMps: c.speed != null && c.speed >= 0 ? c.speed : null,
      bearingDeg: c.heading != null && c.heading >= 0 ? c.heading : null,
      provider: providerLabel,
      lastFixTimeMillis: now,
      horizontalAccuracyMeters: acc,
      verticalAccuracyMeters:
        c.altitudeAccuracy != null && c.altitudeAccuracy >= 0 ? c.altitudeAccuracy : null,
      statusMessage: `Konum alındı (${providerLabel} • ${accuracyText})`,
    });
  }

  stopTracking(): void {
    this.wantTracking = false;
    if (this.watchSub) {
      this.watchSub.remove();
      this.watchSub = null;
    }
    if (this.fallbackPollTimer) {
      clearInterval(this.fallbackPollTimer);
      this.fallbackPollTimer = null;
    }
    if (this.serviceMonitorTimer) {
      clearInterval(this.serviceMonitorTimer);
      this.serviceMonitorTimer = null;
    }
    if (this.appStateSub) {
      this.appStateSub.remove();
      this.appStateSub = null;
    }
    this.lastServicesEnabled = null;
    this.update({
      isTracking: false,
      gnssActive: false,
      statusMessage: 'GNSS takibi durduruldu',
    });
  }

  async restartTracking(): Promise<void> {
    this.stopTracking();
    await this.startTracking();
  }
}

export const locationService = new LocationTelemetryService();

import * as Crypto from 'expo-crypto';
import {
  apiClient,
  getAppVersionLabel,
  getDeviceIdLabel,
  getOsVersionLabel,
} from '../api/infoTrackApiClient';
import { localStore } from '../data/sqliteStore';
import { evaluateNetworkQuality } from '../sync/networkQualityEvaluator';
import {
  isAuthSessionValid,
  parseTelemetryLevel,
  TELEMETRY_LEVEL_RANK,
  TelemetryLevel,
} from '../types/field';
import { NetworkUiState } from '../types/network';

const MAX_BREADCRUMBS = 25;

class TelemetryManagerImpl {
  private breadcrumbs: string[] = [];
  private currentScreen: string = 'CAPTURE';
  private initialized = false;

  initialize(): void {
    if (this.initialized) return;
    this.initialized = true;

    // Hook global JS error handler for Layer 1 CRASH capture
    const errorUtils = (globalThis as any).ErrorUtils;
    if (errorUtils && typeof errorUtils.getGlobalHandler === 'function') {
      const previous = errorUtils.getGlobalHandler();
      errorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
        try {
          void this.logNonFatal(
            isFatal ? 'UNCAUGHT_EXCEPTION' : 'JS_ERROR',
            String(error?.message ?? error ?? 'Unknown JS error'),
            error instanceof Error ? error : undefined,
            { isFatal: Boolean(isFatal) },
          );
        } catch {
          // Never throw inside error handler
        }
        if (typeof previous === 'function') {
          previous(error, isFatal);
        }
      });
    }
  }

  setCurrentScreen(screenName: string): void {
    this.currentScreen = screenName;
    this.recordBreadcrumb('SCREEN', screenName);
  }

  recordBreadcrumb(tag: string, message: string): void {
    if (this.breadcrumbs.length >= MAX_BREADCRUMBS) {
      this.breadcrumbs.shift();
    }
    this.breadcrumbs.push(`${Date.now()}|${tag}|${message}`);
  }

  async logNonFatal(
    category: string,
    message: string,
    error?: Error,
    extras: Record<string, unknown> = {},
  ): Promise<void> {
    this.recordBreadcrumb('ERROR', `${category}: ${message}`);
    try {
      const cfg = await localStore.getAppConfig();
      if (!cfg.telemetryEnabled) return;
      const session = await localStore.getAuthSession();
      const payload = JSON.stringify({
        ...extras,
        breadcrumbs: [...this.breadcrumbs],
      });
      await localStore.insertTelemetryLog(
        {
          logGuid: Crypto.randomUUID(),
          layer: 'CRASH',
          logLevel: 'ERROR',
          category,
          eventName: error?.name || category,
          message: message.slice(0, 1900),
          stackTrace: error?.stack || null,
          payloadJson: payload,
          username: session.username || 'TEST_USER',
          deviceId: getDeviceIdLabel(),
          appVersion: getAppVersionLabel(),
          osVersion: getOsVersionLabel(),
          screenName: this.currentScreen,
          httpMethod: null,
          httpPath: null,
          httpStatusCode: null,
          durationMs: null,
          occurredAtMillis: Date.now(),
        },
        cfg.telemetryLocalMaxRows,
      );
    } catch {
      // ignore telemetry write failure
    }
  }

  async logOperational(params: {
    level: TelemetryLevel;
    category: string;
    eventName: string;
    message: string;
    durationMs?: number | null;
    httpMethod?: string | null;
    httpPath?: string | null;
    httpStatusCode?: number | null;
    extras?: Record<string, unknown>;
  }): Promise<void> {
    this.recordBreadcrumb(params.category, `${params.eventName}: ${params.message}`);
    try {
      const cfg = await localStore.getAppConfig();
      if (!cfg.telemetryEnabled) return;
      const minLevel = parseTelemetryLevel(cfg.telemetryMinLogLevel);
      if (TELEMETRY_LEVEL_RANK[params.level] < TELEMETRY_LEVEL_RANK[minLevel]) return;

      const session = await localStore.getAuthSession();
      await localStore.insertTelemetryLog(
        {
          logGuid: Crypto.randomUUID(),
          layer: 'OPERATIONAL',
          logLevel: params.level,
          category: params.category,
          eventName: params.eventName,
          message: params.message.slice(0, 1900),
          stackTrace: null,
          payloadJson:
            params.extras && Object.keys(params.extras).length > 0
              ? JSON.stringify(params.extras)
              : null,
          username: session.username || 'TEST_USER',
          deviceId: getDeviceIdLabel(),
          appVersion: getAppVersionLabel(),
          osVersion: getOsVersionLabel(),
          screenName: this.currentScreen,
          httpMethod: params.httpMethod ?? null,
          httpPath: params.httpPath ?? null,
          httpStatusCode: params.httpStatusCode ?? null,
          durationMs: params.durationMs ?? null,
          occurredAtMillis: Date.now(),
        },
        cfg.telemetryLocalMaxRows,
      );
    } catch {
      // ignore
    }
  }

  async logAnalytics(params: {
    eventName: string;
    screenName?: string;
    durationMs?: number | null;
    extras?: Record<string, unknown>;
  }): Promise<void> {
    const screen = params.screenName ?? this.currentScreen;
    this.recordBreadcrumb('UX', `${screen}:${params.eventName}`);
    try {
      const cfg = await localStore.getAppConfig();
      if (!cfg.telemetryEnabled || !cfg.telemetryAnalyticsEnabled) return;
      const session = await localStore.getAuthSession();
      await localStore.insertTelemetryLog(
        {
          logGuid: Crypto.randomUUID(),
          layer: 'ANALYTICS',
          logLevel: 'INFO',
          category: 'USER_BEHAVIOR',
          eventName: params.eventName,
          message: null,
          stackTrace: null,
          payloadJson:
            params.extras && Object.keys(params.extras).length > 0
              ? JSON.stringify(params.extras)
              : null,
          username: session.username || 'TEST_USER',
          deviceId: getDeviceIdLabel(),
          appVersion: getAppVersionLabel(),
          osVersion: getOsVersionLabel(),
          screenName: screen,
          httpMethod: null,
          httpPath: null,
          httpStatusCode: null,
          durationMs: params.durationMs ?? null,
          occurredAtMillis: Date.now(),
        },
        cfg.telemetryLocalMaxRows,
      );
    } catch {
      // ignore
    }
  }

  async flushCrashLogsImmediately(): Promise<void> {
    try {
      const cfg = await localStore.getAppConfig();
      const session = await localStore.getAuthSession();
      if (cfg.authEnabled && !isAuthSessionValid(session)) return;
      const crashes = await localStore.getPendingTelemetryLogs(['CRASH'], cfg.telemetryBatchSize);
      if (crashes.length === 0) return;
      const accepted = await apiClient.uploadTelemetryBatch(
        cfg.apiBaseUrl,
        session.accessToken,
        crashes,
        cfg.httpReadTimeoutMs,
      );
      await localStore.deleteTelemetryLogsByGuids(accepted);
    } catch {
      // ignore
    }
  }

  async flushQueuedTelemetry(networkState: NetworkUiState): Promise<void> {
    try {
      const cfg = await localStore.getAppConfig();
      const session = await localStore.getAuthSession();
      if (cfg.authEnabled && !isAuthSessionValid(session)) return;

      if (networkState.isConnected) {
        await this.flushCrashLogsImmediately();
      }

      const eligibility = evaluateNetworkQuality(networkState, cfg);
      if (!eligibility.isEligible) return;

      const queued = await localStore.getPendingTelemetryLogs(
        ['OPERATIONAL', 'ANALYTICS'],
        cfg.telemetryBatchSize,
      );
      if (queued.length === 0) return;

      const accepted = await apiClient.uploadTelemetryBatch(
        cfg.apiBaseUrl,
        session.accessToken,
        queued,
        cfg.httpReadTimeoutMs,
      );
      await localStore.deleteTelemetryLogsByGuids(accepted);
    } catch {
      // ignore
    }
  }

  haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const r = 6371000.0;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return r * 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
  }
}

export const telemetryManager = new TelemetryManagerImpl();

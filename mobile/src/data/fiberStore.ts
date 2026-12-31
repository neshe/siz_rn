import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_FIBER_COLOR_STANDARDS,
  DEFAULT_OFDC_CAPACITY_OPTIONS,
  DEFAULT_OFDC_HEIGHT_OPTIONS,
  DEFAULT_OFDC_SHELF_TYPES,
  FiberColorStandard,
  FiberEnclosureBundle,
  OfdcCapacityOption,
  OfdcHeightOption,
  OfdcShelfType,
} from '../types/fiber';

const KEY_FIBER_STANDARDS = 'rota_fiber_color_standards_v1';
const KEY_OFDC_HEIGHTS = 'rota_ofdc_height_options_v1';
const KEY_OFDC_SHELF_TYPES = 'rota_ofdc_shelf_types_v1';
const KEY_OFDC_CAPACITIES = 'rota_ofdc_capacity_options_v1';
const KEY_FIBER_ENCLOSURES = 'rota_fiber_enclosures_v1';

/**
 * Offline-first local persistence for Fiber Color Standards & Enclosure Bundles.
 * Writes locally first (0 ms UI latency) and tracks per-enclosure syncStatus ('PENDING' | 'SYNCED' | 'FAILED').
 */
export const fiberStore = {
  async getColorStandards(): Promise<FiberColorStandard[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_FIBER_STANDARDS);
      if (!raw) return DEFAULT_FIBER_COLOR_STANDARDS;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_FIBER_COLOR_STANDARDS;
    } catch {
      return DEFAULT_FIBER_COLOR_STANDARDS;
    }
  },

  async saveColorStandards(standards: FiberColorStandard[]): Promise<void> {
    if (standards.length > 0) {
      await AsyncStorage.setItem(KEY_FIBER_STANDARDS, JSON.stringify(standards));
    }
  },

  async getOfdcHeightOptions(): Promise<OfdcHeightOption[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_OFDC_HEIGHTS);
      if (!raw) return DEFAULT_OFDC_HEIGHT_OPTIONS;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_OFDC_HEIGHT_OPTIONS;
    } catch {
      return DEFAULT_OFDC_HEIGHT_OPTIONS;
    }
  },

  async saveOfdcHeightOptions(options: OfdcHeightOption[]): Promise<void> {
    if (options.length > 0) {
      await AsyncStorage.setItem(KEY_OFDC_HEIGHTS, JSON.stringify(options));
    }
  },

  async getOfdcShelfTypes(): Promise<OfdcShelfType[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_OFDC_SHELF_TYPES);
      if (!raw) return DEFAULT_OFDC_SHELF_TYPES;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_OFDC_SHELF_TYPES;
    } catch {
      return DEFAULT_OFDC_SHELF_TYPES;
    }
  },

  async saveOfdcShelfTypes(types: OfdcShelfType[]): Promise<void> {
    if (types.length > 0) {
      await AsyncStorage.setItem(KEY_OFDC_SHELF_TYPES, JSON.stringify(types));
    }
  },

  async getOfdcCapacityOptions(): Promise<OfdcCapacityOption[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_OFDC_CAPACITIES);
      if (!raw) return DEFAULT_OFDC_CAPACITY_OPTIONS;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_OFDC_CAPACITY_OPTIONS;
    } catch {
      return DEFAULT_OFDC_CAPACITY_OPTIONS;
    }
  },

  async saveOfdcCapacityOptions(options: OfdcCapacityOption[]): Promise<void> {
    if (options.length > 0) {
      await AsyncStorage.setItem(KEY_OFDC_CAPACITIES, JSON.stringify(options));
    }
  },

  async getEnclosures(): Promise<FiberEnclosureBundle[]> {
    try {
      const raw = await AsyncStorage.getItem(KEY_FIBER_ENCLOSURES);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  async saveEnclosure(bundle: FiberEnclosureBundle): Promise<FiberEnclosureBundle[]> {
    const all = await this.getEnclosures();
    const idx = all.findIndex((x) => x.enclosureGuid === bundle.enclosureGuid);
    const next = idx >= 0 ? all.map((x, i) => (i === idx ? bundle : x)) : [bundle, ...all];
    next.sort((a, b) => b.updatedAtMillis - a.updatedAtMillis);
    await AsyncStorage.setItem(KEY_FIBER_ENCLOSURES, JSON.stringify(next));
    return next;
  },

  async deleteEnclosure(enclosureGuid: string): Promise<FiberEnclosureBundle[]> {
    const all = await this.getEnclosures();
    const next = all.filter((x) => x.enclosureGuid !== enclosureGuid);
    await AsyncStorage.setItem(KEY_FIBER_ENCLOSURES, JSON.stringify(next));
    return next;
  },

  /**
   * Merges remote SYNCED bundles from Oracle without overwriting local PENDING/FAILED unsynced edits.
   * When pruneMissingSynced is true, previously cached SYNCED enclosures that are no longer returned
   * by the server (e.g. deleted or excluded via RECORD_STATUS.INCLUDE_IN_MOBILE_SYNC = 0) are removed.
   */
  async mergeRemoteEnclosures(
    remoteBundles: FiberEnclosureBundle[],
    options?: { pruneMissingSynced?: boolean },
  ): Promise<FiberEnclosureBundle[]> {
    const local = await this.getEnclosures();
    const remoteGuids = new Set(remoteBundles.map((r) => r.enclosureGuid));
    const map = new Map<string, FiberEnclosureBundle>();
    for (const item of local) {
      if (options?.pruneMissingSynced && item.syncStatus === 'SYNCED' && !remoteGuids.has(item.enclosureGuid)) {
        continue;
      }
      map.set(item.enclosureGuid, item);
    }
    for (const remote of remoteBundles) {
      const existing = map.get(remote.enclosureGuid);
      if (!existing || existing.syncStatus === 'SYNCED') {
        map.set(remote.enclosureGuid, { ...remote, syncStatus: 'SYNCED' });
      }
    }
    const merged = Array.from(map.values()).sort((a, b) => b.updatedAtMillis - a.updatedAtMillis);
    await AsyncStorage.setItem(KEY_FIBER_ENCLOSURES, JSON.stringify(merged));
    return merged;
  },
};

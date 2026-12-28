import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_FIBER_COLOR_STANDARDS,
  FiberColorStandard,
  FiberEnclosureBundle,
} from '../types/fiber';

const KEY_FIBER_STANDARDS = 'rota_fiber_color_standards_v1';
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
};

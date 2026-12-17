/**
 * Selectable Map & UI Icon Catalog for Task Kinds (IT_TASK_TYPE.ICON_CODE).
 *
 * Every icon has:
 *  - `code`         : Stored in Oracle IT_TASK_TYPE.ICON_CODE
 *  - `labelTr`      : Human-readable Turkish label
 *  - `materialIcon` : Matching MaterialIcons glyph for native React Native UI chips/cards
 *  - `svgInner`     : Crisp 24x24 viewBox SVG inner paths rendered offline inside Leaflet map pins
 */
export type MapTaskIconCode =
  | 'INFO_CIRCLE'
  | 'FAULT_WRENCH'
  | 'WARNING_TRIANGLE'
  | 'BROKEN_BOLT'
  | 'CONSTRUCTION_CONE'
  | 'AUDIT_CHECK'
  | 'CABINET_BOX'
  | 'POLE_TOWER'
  | 'FIBER_CABLE'
  | 'WATER_DROP'
  | 'FIRE_ALERT'
  | 'CAMERA_SURVEY'
  | 'PIN_STAR'
  | 'SHIELD_SAFE'
  | 'TRUCK_CREW'
  | 'COMMENT_NOTE';

export interface MapTaskIconDef {
  code: MapTaskIconCode;
  labelTr: string;
  materialIcon: string;
  svgInner: string;
}

export const MAP_TASK_ICON_CATALOG: Record<MapTaskIconCode, MapTaskIconDef> = {
  INFO_CIRCLE: {
    code: 'INFO_CIRCLE',
    labelTr: 'Bilgi (i)',
    materialIcon: 'info',
    svgInner:
      '<circle cx="12" cy="7.2" r="1.7" fill="#fff"/>' +
      '<rect x="10.55" y="10.5" width="2.9" height="7.6" rx="1.2" fill="#fff"/>',
  },
  FAULT_WRENCH: {
    code: 'FAULT_WRENCH',
    labelTr: 'Arıza / İş Emri',
    materialIcon: 'build',
    svgInner:
      '<path d="M21.2 18.6l-6.6-6.6a5.4 5.4 0 0 0-7.1-7.1l3.1 3.1-2.5 2.5-3.1-3.1a5.4 5.4 0 0 0 7.1 7.1l6.6 6.6a1.75 1.75 0 0 0 2.5-2.5z" fill="#fff"/>',
  },
  WARNING_TRIANGLE: {
    code: 'WARNING_TRIANGLE',
    labelTr: 'Uyarı / Risk',
    materialIcon: 'warning',
    svgInner:
      '<path d="M12 3.2L2.4 19.8h19.2L12 3.2zm0 5.6c.7 0 1.2.5 1.2 1.2v3.8a1.2 1.2 0 1 1-2.4 0V10c0-.7.5-1.2 1.2-1.2zm0 9.1a1.35 1.35 0 1 1 0-2.7 1.35 1.35 0 0 1 0 2.7z" fill="#fff"/>',
  },
  BROKEN_BOLT: {
    code: 'BROKEN_BOLT',
    labelTr: 'Enerji / Elektrik Arızası',
    materialIcon: 'bolt',
    svgInner:
      '<path d="M13.6 2.5L5.8 13.2h5.1l-1.5 8.3 8.8-11.2h-5.2l.6-7.8z" fill="#fff"/>',
  },
  CONSTRUCTION_CONE: {
    code: 'CONSTRUCTION_CONE',
    labelTr: 'Kazı / Saha Çalışması',
    materialIcon: 'construction',
    svgInner:
      '<path d="M10.4 4h3.2l3.8 13.5H20V20H4v-2.5h2.6L10.4 4zm.1 5.5l-.9 3h4.8l-.9-3h-3z" fill="#fff"/>',
  },
  AUDIT_CHECK: {
    code: 'AUDIT_CHECK',
    labelTr: 'Denetim / Kontrol',
    materialIcon: 'fact-check',
    svgInner:
      '<path d="M9.5 16.6L5.2 12.3l1.7-1.7 2.6 2.6 7.4-7.4 1.7 1.7-9.1 9.1z" fill="#fff"/>',
  },
  CABINET_BOX: {
    code: 'CABINET_BOX',
    labelTr: 'Saha Dolabı / Ekipman',
    materialIcon: 'dns',
    svgInner:
      '<rect x="5" y="3.5" width="14" height="17" rx="2" fill="none" stroke="#fff" stroke-width="2.1"/>' +
      '<line x1="5" y1="12" x2="19" y2="12" stroke="#fff" stroke-width="1.8"/>' +
      '<circle cx="9" cy="7.8" r="1.3" fill="#fff"/>' +
      '<circle cx="9" cy="16.2" r="1.3" fill="#fff"/>',
  },
  POLE_TOWER: {
    code: 'POLE_TOWER',
    labelTr: 'Direk / Anten',
    materialIcon: 'cell-tower',
    svgInner:
      '<circle cx="12" cy="7" r="2.2" fill="#fff"/>' +
      '<path d="M12 9.5L8.2 20.5h2.4l1.4-4.5 1.4 4.5h2.4L12 9.5z" fill="#fff"/>' +
      '<path d="M6.8 5.2a6.8 6.8 0 0 0 0 6.2M17.2 5.2a6.8 6.8 0 0 1 0 6.2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
  },
  FIBER_CABLE: {
    code: 'FIBER_CABLE',
    labelTr: 'Kablo / Fiber Hat',
    materialIcon: 'cable',
    svgInner:
      '<circle cx="6.5" cy="17.5" r="2.6" fill="#fff"/>' +
      '<circle cx="17.5" cy="6.5" r="2.6" fill="#fff"/>' +
      '<path d="M8.5 15.5c2.5-2.5 4.5-4.5 7-7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>' +
      '<circle cx="12" cy="12" r="1.8" fill="#fff"/>',
  },
  WATER_DROP: {
    code: 'WATER_DROP',
    labelTr: 'Su / Boru Hattı',
    materialIcon: 'water-drop',
    svgInner:
      '<path d="M12 3.2C12 3.2 6 10.2 6 14.5a6 6 0 0 0 12 0C18 10.2 12 3.2 12 3.2z" fill="#fff"/>',
  },
  FIRE_ALERT: {
    code: 'FIRE_ALERT',
    labelTr: 'Acil Durum / Yangın',
    materialIcon: 'local-fire-department',
    svgInner:
      '<path d="M13.2 3c.5 3.1-1.9 4.7-1.9 7.1 0 1.2.8 2.1 1.9 2.1 1.3 0 2.1-1.2 2.2-2.6 2 1.5 3.1 3.7 3.1 6.1a6.5 6.5 0 0 1-13 0c0-3.7 2.8-7.4 7.7-12.7z" fill="#fff"/>',
  },
  CAMERA_SURVEY: {
    code: 'CAMERA_SURVEY',
    labelTr: 'Keşif / Ölçüm',
    materialIcon: 'photo-camera',
    svgInner:
      '<path d="M9 4.5L7.4 6.5H4.8A1.8 1.8 0 0 0 3 8.3v9.4a1.8 1.8 0 0 0 1.8 1.8h14.4a1.8 1.8 0 0 0 1.8-1.8V8.3a1.8 1.8 0 0 0-1.8-1.8h-2.6L15 4.5H9zm3 4.3a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4z" fill="#fff"/>',
  },
  PIN_STAR: {
    code: 'PIN_STAR',
    labelTr: 'Önemli Nokta',
    materialIcon: 'star',
    svgInner:
      '<path d="M12 3.3l2.6 5.4 6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.3-4.2 6-.9L12 3.3z" fill="#fff"/>',
  },
  SHIELD_SAFE: {
    code: 'SHIELD_SAFE',
    labelTr: 'Güvenlik / İSG',
    materialIcon: 'security',
    svgInner:
      '<path d="M12 3L4.5 6.2v5.4c0 4.8 3.2 8.9 7.5 10.2 4.3-1.3 7.5-5.4 7.5-10.2V6.2L12 3z" fill="#fff"/>',
  },
  TRUCK_CREW: {
    code: 'TRUCK_CREW',
    labelTr: 'Saha Ekibi / Araç',
    materialIcon: 'local-shipping',
    svgInner:
      '<path d="M3 6.5h11v8.5H3V6.5zm11 2.5h3.8l2.2 2.8V15h-6V9z" fill="#fff"/>' +
      '<circle cx="7.2" cy="17.2" r="2.1" fill="#fff"/>' +
      '<circle cx="16.8" cy="17.2" r="2.1" fill="#fff"/>',
  },
  COMMENT_NOTE: {
    code: 'COMMENT_NOTE',
    labelTr: 'Saha Notu / Gözlem',
    materialIcon: 'chat-bubble',
    svgInner:
      '<path d="M4.5 5h15A1.5 1.5 0 0 1 21 6.5v9a1.5 1.5 0 0 1-1.5 1.5H9l-4.5 3.5V6.5A1.5 1.5 0 0 1 6 5z" fill="#fff"/>',
  },
};

export const MAP_TASK_ICON_LIST: MapTaskIconDef[] = Object.values(MAP_TASK_ICON_CATALOG);

/**
 * Resolve a TaskType's icon code with smart defaults for legacy or unmigrated records:
 *  - Explicit iconCode in catalog -> use it
 *  - taskTypeCode === 'IS_EMRI' (or contains 'ARIZA' / 'FAULT') -> 'FAULT_WRENCH'
 *  - taskTypeCode === 'DENETIM' -> 'AUDIT_CHECK'
 *  - taskTypeCode === 'ACIL_ARIZA' -> 'BROKEN_BOLT'
 *  - taskTypeCode === 'KAZI_SAHA' -> 'CONSTRUCTION_CONE'
 *  - Fallback -> 'INFO_CIRCLE'
 */
export function resolveTaskIconCode(
  iconCode?: string | null,
  taskTypeCode?: string | null,
): MapTaskIconCode {
  if (iconCode) {
    const upper = iconCode.trim().toUpperCase() as MapTaskIconCode;
    if (upper in MAP_TASK_ICON_CATALOG) return upper;
  }
  const tCode = (taskTypeCode ?? '').trim().toUpperCase();
  if (tCode === 'IS_EMRI' || tCode.includes('ARIZA') || tCode.includes('FAULT')) {
    return 'FAULT_WRENCH';
  }
  if (tCode.includes('DENETIM') || tCode.includes('AUDIT')) return 'AUDIT_CHECK';
  if (tCode.includes('ACIL') || tCode.includes('ENERJI')) return 'BROKEN_BOLT';
  if (tCode.includes('KAZI') || tCode.includes('WORK')) return 'CONSTRUCTION_CONE';
  return 'INFO_CIRCLE';
}

export function getTaskIconDef(
  iconCode?: string | null,
  taskTypeCode?: string | null,
): MapTaskIconDef {
  return MAP_TASK_ICON_CATALOG[resolveTaskIconCode(iconCode, taskTypeCode)];
}

/**
 * Compact dictionary of { ICON_CODE: svgInner } injected into the Leaflet WebView
 * so map markers render crisp vector SVGs 100% offline.
 */
export const LEAFLET_SVG_ICON_MAP: Record<string, string> = Object.fromEntries(
  MAP_TASK_ICON_LIST.map((d) => [d.code, d.svgInner]),
);

import { FieldPhotoEntity } from './field';

export interface FiberColorCode {
  seqNo: number;
  colorNameTr: string;
  colorNameEn: string;
  shortCode: string; // English 2-letter code: BL, OR, GR, BR, SL, WH, RD, BK, YL, VI, RS, AQ
  hexColor: string;
  textColor: string;
  borderColor?: string | null;
  hasStripe: boolean;
  stripeColor?: string | null;
}

export interface FiberColorStandard {
  id: number;
  code: string; // TIA_598_D | IEC_60304 | DIN_VDE_0888 | custom
  name: string;
  description?: string | null;
  isDefault: boolean;
  sortOrder: number;
  colors: FiberColorCode[];
}

export type FiberEnclosureType = 'CLOSURE' | 'ODF';
export type FiberCableDirection = 'IN' | 'OUT' | 'MIDSPAN';
export type FiberSplitterTech = 'PLC' | 'FBT';
export type FiberEndpointKind = 'CABLE_FIBER' | 'ODF_PORT' | 'SPLITTER_IN' | 'SPLITTER_OUT';
export type FiberMidspanSide = 'SIDE_1' | 'SIDE_2' | 'REAR' | 'FRONT';
export type FiberConnType = 'SPLICE' | 'PARKED' | 'PATCH';
export type FiberParkStatus = 'SPARE' | 'DARK' | 'DAMAGED';
export type FiberWorkOrderStatus = 'AS_BUILT' | 'CONFIRMED' | 'DEVIATED';
export type OfdcShelfTypeCode = 'OFEB' | 'OFBB' | 'OFSB' | 'OTHER';

export interface OfdcShelfType {
  code: OfdcShelfTypeCode;
  name: string;
  description?: string | null;
  hasCassettes: boolean;
  hasPorts: boolean;
  sortOrder: number;
  isActive: boolean;
}

export interface OfdcCapacityOption {
  id: number;
  optionGroup: 'PORT_COUNT' | 'CASSETTE_CAP';
  capacityVal: number;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export const DEFAULT_OFDC_SHELF_TYPES: OfdcShelfType[] = [
  { code: 'OFEB', name: 'OFEB (Ek Bloğu)', description: 'Sadece ek kaseti içerir.', hasCassettes: true, hasPorts: false, sortOrder: 10, isActive: true },
  { code: 'OFBB', name: 'OFBB (Bağlantı / Patch)', description: 'Sadece patch port içerir.', hasCassettes: false, hasPorts: true, sortOrder: 20, isActive: true },
  { code: 'OFSB', name: 'OFSB (Sonlandırma)', description: 'Ek kaseti + patch port.', hasCassettes: true, hasPorts: true, sortOrder: 30, isActive: true },
  { code: 'OTHER', name: 'Diğer (Other)', description: 'Özel raf tipi.', hasCassettes: true, hasPorts: true, sortOrder: 40, isActive: true },
];

export const DEFAULT_OFDC_CAPACITY_OPTIONS: OfdcCapacityOption[] = [
  ...[12, 24, 48, 72, 96, 144].map((v, idx) => ({
    id: idx + 1,
    optionGroup: 'PORT_COUNT' as const,
    capacityVal: v,
    label: `${v} Port`,
    sortOrder: v,
    isActive: true,
  })),
  ...[12, 24, 48, 72, 96, 144].map((v, idx) => ({
    id: idx + 7,
    optionGroup: 'CASSETTE_CAP' as const,
    capacityVal: v,
    label: `${v} Fiber`,
    sortOrder: v,
    isActive: true,
  })),
];

export interface OfdcHeightOption {
  id: number;
  heightU: number;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export const DEFAULT_OFDC_HEIGHT_OPTIONS: OfdcHeightOption[] = [
  { id: 1, heightU: 12, label: '12U', sortOrder: 10, isActive: true },
  { id: 2, heightU: 20, label: '20U', sortOrder: 20, isActive: true },
  { id: 3, heightU: 24, label: '24U', sortOrder: 30, isActive: true },
  { id: 4, heightU: 42, label: '42U', sortOrder: 40, isActive: true },
];

export interface FiberCassette {
  cassetteGuid: string;
  enclosureGuid: string;
  odfBlockGuid?: string | null;
  label: string;
  sequenceNo: number;
  capacity: number; // 12 or 24
  notes?: string | null;
}

export interface FiberCable {
  cableGuid: string;
  enclosureGuid: string;
  label: string;
  direction: FiberCableDirection;
  fiberCount: number;
  tubesCount: number;
  fibersPerTube: number;
  colorStandardCode: string;
  entryPortId?: string | null; // Optional gland/port (e.g. OVAL_1, PORT_1..PORT_6)
  targetOdfBlockGuid?: string | null; // Optional ODF shelf attachment for visual rack display
  notes?: string | null;
}

export interface FiberMidspanBreakout {
  cableGuid: string;
  tubeNo: number;
  fiberNo: number;
}

export interface FiberSplitterLeg {
  legNo: number;
  label: string; // e.g., "Leg 1 • 90% Through (-0.6 dB)" or "Out 1"
  ratioPct?: number;
  lossDb?: number;
}

export interface FiberSplitter {
  splitterGuid: string;
  enclosureGuid: string;
  cassetteGuid?: string | null;
  label: string;
  tech: FiberSplitterTech;
  ratio: string; // e.g., '1:8', '1:16', '10/90', '20/80'
  legSpecJson?: string | null;
}

export interface FiberOdfBlock {
  blockGuid: string;
  enclosureGuid: string;
  label: string;
  shelfType?: OfdcShelfTypeCode;
  frameNo: string;
  shelfNo: string;
  startU?: number | null;
  endU?: number | null;
  portStart: number;
  portEnd: number;
  cassetteCapacityTotal?: number | null;
  connectorType: string; // SC/UPC | SC/APC | LC/UPC | LC/APC | FC/UPC | FC/APC
}

export interface FiberEndpointRef {
  kind: FiberEndpointKind;
  refId: string;
  subIdx: number; // 1-based fiber#, port#, or splitter leg#
  side?: FiberMidspanSide | null;
}

export interface FiberConnection {
  connectionGuid: string;
  enclosureGuid: string;
  cassetteGuid: string | null;
  slotNumber?: number | null;
  connType: FiberConnType;
  parkStatus?: FiberParkStatus | null;
  aKind: FiberEndpointKind;
  aRefId: string;
  aSubIdx: number;
  aSide?: FiberMidspanSide | null;
  bKind?: FiberEndpointKind | null;
  bRefId?: string | null;
  bSubIdx?: number | null;
  bSide?: FiberMidspanSide | null;
  workOrderStatus: FiberWorkOrderStatus;
  estimatedLossDb?: number | null;
  notes?: string | null;
  createdAtMillis: number;
}

export interface FiberPlannedConnection {
  id: number;
  workOrderId: string;
  enclosureGuid: string;
  aKind: FiberEndpointKind;
  aRefId: string;
  aSubIdx: number;
  aSide?: FiberMidspanSide | null;
  bKind: FiberEndpointKind;
  bRefId: string;
  bSubIdx: number;
  bSide?: FiberMidspanSide | null;
  plannedCassetteLabel?: string | null;
}

export interface FiberEnclosureBundle {
  enclosureGuid: string;
  code: string;
  name: string;
  enclosureType: FiberEnclosureType;
  rackHeightU?: number | null;
  floorName?: string | null;
  roomName?: string | null;
  glandLayoutJson?: string | null;
  latitude: number | null;
  longitude: number | null;
  geometryType?: 'POINT' | 'LINESTRING' | 'POLYGON';
  geometryWkt: string | null;
  orgUnitId: number | null;
  username: string;
  notes?: string | null;
  recordStatus?: string | null;
  recordStatusName?: string | null;
  recordStatusColor?: string | null;
  capturedAtMillis: number;
  updatedAtMillis: number;
  syncStatus: 'PENDING' | 'SYNCED' | 'FAILED';
  cassettes: FiberCassette[];
  cables: FiberCable[];
  midspanBreakouts: FiberMidspanBreakout[];
  splitters: FiberSplitter[];
  odfBlocks: FiberOdfBlock[];
  connections: FiberConnection[];
  plannedConnections: FiberPlannedConnection[];
  photos?: FieldPhotoEntity[];
}

export function endpointKey(ref: FiberEndpointRef): string {
  return `${ref.kind}:${ref.refId}:${ref.subIdx}:${ref.side || ''}`;
}

export function parseSplitterLegs(spl: FiberSplitter): FiberSplitterLeg[] {
  if (spl.legSpecJson) {
    try {
      const parsed = JSON.parse(spl.legSpecJson);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fallback below
    }
  }
  if (spl.tech === 'FBT' && spl.ratio.includes('/')) {
    const [aStr, bStr] = spl.ratio.split('/');
    const dropPct = parseInt(aStr, 10) || 10;
    const throughPct = parseInt(bStr, 10) || 90;
    return [
      { legNo: 1, label: `Leg 1 • ${throughPct}% Through (-0.6 dB)`, ratioPct: throughPct, lossDb: 0.6 },
      { legNo: 2, label: `Leg 2 • ${dropPct}% Drop (-10.5 dB)`, ratioPct: dropPct, lossDb: 10.5 },
    ];
  }
  const match = spl.ratio.match(/1\s*:\s*(\d+)/);
  const count = Math.min(64, Math.max(2, match ? parseInt(match[1], 10) : 8));
  return Array.from({ length: count }, (_, i) => ({
    legNo: i + 1,
    label: `Out ${String(i + 1).padStart(2, '0')}`,
  }));
}

/** Offline fallback English-short-code standards (overridden live from Oracle FIBER_COLOR_STANDARD / FIBER_COLOR_CODE). */
const TIA_12: FiberColorCode[] = [
  { seqNo: 1,  colorNameTr: 'Mavi',       colorNameEn: 'Blue',   shortCode: 'BL', hexColor: '#2563EB', textColor: '#FFFFFF', hasStripe: false },
  { seqNo: 2,  colorNameTr: 'Turuncu',    colorNameEn: 'Orange', shortCode: 'OR', hexColor: '#F97316', textColor: '#111827', hasStripe: false },
  { seqNo: 3,  colorNameTr: 'Yeşil',      colorNameEn: 'Green',  shortCode: 'GR', hexColor: '#16A34A', textColor: '#FFFFFF', hasStripe: false },
  { seqNo: 4,  colorNameTr: 'Kahverengi', colorNameEn: 'Brown',  shortCode: 'BR', hexColor: '#78350F', textColor: '#FFFFFF', hasStripe: false },
  { seqNo: 5,  colorNameTr: 'Gri',        colorNameEn: 'Slate',  shortCode: 'SL', hexColor: '#64748B', textColor: '#FFFFFF', hasStripe: false },
  { seqNo: 6,  colorNameTr: 'Beyaz',      colorNameEn: 'White',  shortCode: 'WH', hexColor: '#F8FAFC', textColor: '#111827', borderColor: '#9CA3AF', hasStripe: false },
  { seqNo: 7,  colorNameTr: 'Kırmızı',    colorNameEn: 'Red',    shortCode: 'RD', hexColor: '#DC2626', textColor: '#FFFFFF', hasStripe: false },
  { seqNo: 8,  colorNameTr: 'Siyah',      colorNameEn: 'Black',  shortCode: 'BK', hexColor: '#111827', textColor: '#FFFFFF', borderColor: '#475569', hasStripe: false },
  { seqNo: 9,  colorNameTr: 'Sarı',       colorNameEn: 'Yellow', shortCode: 'YL', hexColor: '#FACC15', textColor: '#111827', borderColor: '#CA8A04', hasStripe: false },
  { seqNo: 10, colorNameTr: 'Mor',        colorNameEn: 'Violet', shortCode: 'VI', hexColor: '#7C3AED', textColor: '#FFFFFF', hasStripe: false },
  { seqNo: 11, colorNameTr: 'Pembe',      colorNameEn: 'Rose',   shortCode: 'RS', hexColor: '#F472B6', textColor: '#111827', hasStripe: false },
  { seqNo: 12, colorNameTr: 'Turkuaz',    colorNameEn: 'Aqua',   shortCode: 'AQ', hexColor: '#22D3EE', textColor: '#111827', borderColor: '#0891B2', hasStripe: false },
];

export const DEFAULT_FIBER_COLOR_STANDARDS: FiberColorStandard[] = [
  {
    id: 1,
    code: 'TIA_598_D',
    name: 'TIA-598-D (EIA/TIA)',
    description: 'Standard 12/24 color palette (13–24 striped).',
    isDefault: true,
    sortOrder: 10,
    colors: [
      ...TIA_12,
      ...TIA_12.map((c) => ({
        ...c,
        seqNo: c.seqNo + 12,
        hasStripe: true,
        stripeColor: c.seqNo === 8 ? '#FACC15' : '#111827',
      })),
    ],
  },
  {
    id: 2,
    code: 'IEC_60304',
    name: 'IEC 60304',
    isDefault: false,
    sortOrder: 20,
    colors: TIA_12.map((c) =>
      c.seqNo === 5
        ? { ...c, colorNameEn: 'Grey', shortCode: 'GY' }
        : c.seqNo === 11
          ? { ...c, colorNameEn: 'Pink', shortCode: 'PK' }
          : c.seqNo === 12
            ? { ...c, colorNameEn: 'Turquoise', shortCode: 'TQ' }
            : c,
    ),
  },
  {
    id: 3,
    code: 'DIN_VDE_0888',
    name: 'DIN VDE 0888',
    isDefault: false,
    sortOrder: 30,
    colors: [
      { seqNo: 1,  colorNameTr: 'Kırmızı',    colorNameEn: 'Red',       shortCode: 'RD', hexColor: '#DC2626', textColor: '#FFFFFF', hasStripe: false },
      { seqNo: 2,  colorNameTr: 'Yeşil',      colorNameEn: 'Green',     shortCode: 'GR', hexColor: '#16A34A', textColor: '#FFFFFF', hasStripe: false },
      { seqNo: 3,  colorNameTr: 'Mavi',       colorNameEn: 'Blue',      shortCode: 'BL', hexColor: '#2563EB', textColor: '#FFFFFF', hasStripe: false },
      { seqNo: 4,  colorNameTr: 'Sarı',       colorNameEn: 'Yellow',    shortCode: 'YL', hexColor: '#FACC15', textColor: '#111827', borderColor: '#CA8A04', hasStripe: false },
      { seqNo: 5,  colorNameTr: 'Beyaz',      colorNameEn: 'White',     shortCode: 'WH', hexColor: '#F8FAFC', textColor: '#111827', borderColor: '#9CA3AF', hasStripe: false },
      { seqNo: 6,  colorNameTr: 'Gri',        colorNameEn: 'Grey',      shortCode: 'GY', hexColor: '#64748B', textColor: '#FFFFFF', hasStripe: false },
      { seqNo: 7,  colorNameTr: 'Kahverengi', colorNameEn: 'Brown',     shortCode: 'BR', hexColor: '#78350F', textColor: '#FFFFFF', hasStripe: false },
      { seqNo: 8,  colorNameTr: 'Mor',        colorNameEn: 'Violet',    shortCode: 'VI', hexColor: '#7C3AED', textColor: '#FFFFFF', hasStripe: false },
      { seqNo: 9,  colorNameTr: 'Turkuaz',    colorNameEn: 'Turquoise', shortCode: 'TQ', hexColor: '#22D3EE', textColor: '#111827', borderColor: '#0891B2', hasStripe: false },
      { seqNo: 10, colorNameTr: 'Siyah',      colorNameEn: 'Black',     shortCode: 'BK', hexColor: '#111827', textColor: '#FFFFFF', borderColor: '#475569', hasStripe: false },
      { seqNo: 11, colorNameTr: 'Turuncu',    colorNameEn: 'Orange',    shortCode: 'OR', hexColor: '#F97316', textColor: '#111827', hasStripe: false },
      { seqNo: 12, colorNameTr: 'Pembe',      colorNameEn: 'Pink',      shortCode: 'PK', hexColor: '#F472B6', textColor: '#111827', hasStripe: false },
    ],
  },
];

export function resolveFiberColor(
  standards: FiberColorStandard[],
  standardCode: string,
  index1Based: number,
): FiberColorCode {
  const std =
    standards.find((s) => s.code.toUpperCase() === (standardCode || '').toUpperCase()) ??
    standards.find((s) => s.isDefault) ??
    DEFAULT_FIBER_COLOR_STANDARDS[0];
  const list = std.colors.length > 0 ? std.colors : DEFAULT_FIBER_COLOR_STANDARDS[0].colors;
  const modIdx = ((Math.max(1, index1Based) - 1) % list.length) + 1;
  return list.find((c) => c.seqNo === modIdx) ?? list[modIdx - 1] ?? TIA_12[0];
}

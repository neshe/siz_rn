import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ImageBackground,
  ImageSourcePropType,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import {
  endpointKey,
  FiberCable,
  FiberCassette,
  FiberColorCode,
  FiberColorStandard,
  FiberConnection,
  FiberEndpointKind,
  FiberEndpointRef,
  FiberMidspanSide,
  FiberOdfBlock,
  FiberSplitter,
  resolveFiberColor,
} from '../types/fiber';

export const FIBER_ROW_HEIGHT = 50;
export const FIBER_ROW_GAP = 6;
export const FIBER_ROW_PITCH = FIBER_ROW_HEIGHT + FIBER_ROW_GAP;

export interface BridgeRailRow {
  key: string;
  endpoint: FiberEndpointRef;
  label: string;
  fiberColor?: FiberColorCode;
}

interface SpliceLinesBridgeProps {
  leftRows: BridgeRailRow[];
  rightRows: BridgeRailRow[];
  connectionMap: Map<string, FiberConnection>;
  highlightedConnGuid: string | null;
  primaryColor: string;
  outlineColor: string;
  onSelectConnection?: (conn: FiberConnection) => void;
}

const BRIDGE_WIDTH = 44;

/**
 * Zero-dependency native connection visualizer between Left and Right fiber rails.
 * Draws exact pixel-aligned connector lines for pairs visible on both rails, and
 * directional stubs for fibers connected to another cable/tube.
 */
export const SpliceLinesBridge: React.FC<SpliceLinesBridgeProps> = ({
  leftRows,
  rightRows,
  connectionMap,
  highlightedConnGuid,
  primaryColor,
  outlineColor,
  onSelectConnection,
}) => {
  const maxRows = Math.max(leftRows.length, rightRows.length, 1);
  const totalHeight = maxRows * FIBER_ROW_PITCH;

  const rightIndexByKey = new Map<string, number>();
  rightRows.forEach((r, idx) => rightIndexByKey.set(r.key, idx));

  const leftIndexByKey = new Map<string, number>();
  leftRows.forEach((l, idx) => leftIndexByKey.set(l.key, idx));

  const renderedConnGuids = new Set<string>();
  const lines: Array<{
    key: string;
    conn: FiberConnection;
    y1: number;
    y2: number;
    color: string;
    isHighlighted: boolean;
  }> = [];

  const leftStubs: Array<{ key: string; y: number; color: string; isParked: boolean }> = [];
  const rightStubs: Array<{ key: string; y: number; color: string; isParked: boolean }> = [];

  leftRows.forEach((lRow, lIdx) => {
    const conn = connectionMap.get(lRow.key);
    if (!conn) return;
    const y1 = lIdx * FIBER_ROW_PITCH + FIBER_ROW_HEIGHT / 2;
    const fcHex = lRow.fiberColor?.hexColor?.toUpperCase();
    const isBk = lRow.fiberColor?.shortCode === 'BK' || fcHex === '#111827' || fcHex === '#000000';
    const isWh = lRow.fiberColor?.shortCode === 'WH' || fcHex === '#FFFFFF' || fcHex === '#F8FAFC';
    const stroke =
      conn.connType === 'PARKED'
        ? SIGNAL_AMBER
        : conn.connType === 'PATCH'
          ? '#0EA5E9'
          : isWh
            ? '#64748B'
            : isBk
              ? '#94A3B8'
              : (lRow.fiberColor?.hexColor ?? primaryColor);

    if (conn.connType === 'PARKED') {
      leftStubs.push({ key: `lp-${lRow.key}`, y: y1, color: SIGNAL_AMBER, isParked: true });
      return;
    }

    const aKey = endpointKey({ kind: conn.aKind, refId: conn.aRefId, subIdx: conn.aSubIdx, side: conn.aSide });
    const bKey =
      conn.bKind && conn.bRefId && conn.bSubIdx != null
        ? endpointKey({ kind: conn.bKind, refId: conn.bRefId, subIdx: conn.bSubIdx, side: conn.bSide })
        : null;
    const partnerKey = aKey === lRow.key ? bKey : aKey;

    if (partnerKey && rightIndexByKey.has(partnerKey)) {
      const rIdx = rightIndexByKey.get(partnerKey)!;
      const y2 = rIdx * FIBER_ROW_PITCH + FIBER_ROW_HEIGHT / 2;
      renderedConnGuids.add(conn.connectionGuid);
      lines.push({
        key: conn.connectionGuid,
        conn,
        y1,
        y2,
        color: stroke,
        isHighlighted: highlightedConnGuid === conn.connectionGuid,
      });
    } else {
      leftStubs.push({ key: `ls-${lRow.key}`, y: y1, color: stroke, isParked: false });
    }
  });

  rightRows.forEach((rRow, rIdx) => {
    const conn = connectionMap.get(rRow.key);
    if (!conn || renderedConnGuids.has(conn.connectionGuid)) return;
    const y2 = rIdx * FIBER_ROW_PITCH + FIBER_ROW_HEIGHT / 2;
    const stroke =
      conn.connType === 'PARKED'
        ? SIGNAL_AMBER
        : rRow.fiberColor?.hexColor && rRow.fiberColor.hexColor !== '#FFFFFF'
          ? rRow.fiberColor.hexColor
          : primaryColor;

    if (conn.connType === 'PARKED') {
      rightStubs.push({ key: `rp-${rRow.key}`, y: y2, color: SIGNAL_AMBER, isParked: true });
      return;
    }

    const aKey = endpointKey({ kind: conn.aKind, refId: conn.aRefId, subIdx: conn.aSubIdx, side: conn.aSide });
    const bKey =
      conn.bKind && conn.bRefId && conn.bSubIdx != null
        ? endpointKey({ kind: conn.bKind, refId: conn.bRefId, subIdx: conn.bSubIdx, side: conn.bSide })
        : null;
    const partnerKey = aKey === rRow.key ? bKey : aKey;

    if (!partnerKey || !leftIndexByKey.has(partnerKey)) {
      rightStubs.push({ key: `rs-${rRow.key}`, y: y2, color: stroke, isParked: false });
    }
  });

  return (
    <View style={[styles.bridgeWrap, { width: BRIDGE_WIDTH, height: totalHeight }]}>
      <View style={[styles.centerGuide, { backgroundColor: `${outlineColor}55` }]} />

      {lines.map((ln) => {
        const x1 = 4;
        const x2 = BRIDGE_WIDTH - 4;
        const dx = x2 - x1;
        const dy = ln.y2 - ln.y1;
        const length = Math.hypot(dx, dy);
        const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        const midY = (ln.y1 + ln.y2) / 2;
        const thickness = ln.isHighlighted ? 4.5 : 2.8;

        return (
          <React.Fragment key={ln.key}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => onSelectConnection?.(ln.conn)}
              style={{
                position: 'absolute',
                left: (BRIDGE_WIDTH - length) / 2,
                top: midY - thickness / 2,
                width: length,
                height: thickness,
                borderRadius: thickness,
                backgroundColor: ln.color,
                opacity: highlightedConnGuid && !ln.isHighlighted ? 0.35 : 0.95,
                transform: [{ rotate: `${angleDeg}deg` }],
                zIndex: ln.isHighlighted ? 10 : 2,
              }}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dot,
                {
                  left: 1,
                  top: ln.y1 - 3.5,
                  backgroundColor: ln.color,
                  zIndex: ln.isHighlighted ? 11 : 3,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dot,
                {
                  right: 1,
                  top: ln.y2 - 3.5,
                  backgroundColor: ln.color,
                  zIndex: ln.isHighlighted ? 11 : 3,
                },
              ]}
            />
          </React.Fragment>
        );
      })}

      {leftStubs.map((st) => (
        <View key={st.key} pointerEvents="none" style={[styles.stubRow, { left: 1, top: st.y - 5 }]}>
          <View style={[styles.dotInline, { backgroundColor: st.color }]} />
          <View
            style={[
              styles.stubLine,
              { backgroundColor: st.color, borderStyle: st.isParked ? 'dashed' : 'solid' },
            ]}
          />
        </View>
      ))}

      {rightStubs.map((st) => (
        <View key={st.key} pointerEvents="none" style={[styles.stubRow, { right: 1, top: st.y - 5 }]}>
          <View
            style={[
              styles.stubLine,
              { backgroundColor: st.color, borderStyle: st.isParked ? 'dashed' : 'solid' },
            ]}
          />
          <View style={[styles.dotInline, { backgroundColor: st.color }]} />
        </View>
      ))}
    </View>
  );
};

// ==================== FLOATING CASSETTE TRAY WINDOW ====================

interface EndpointVisualMeta {
  shortBadge: string;
  sourceLabel: string;
  fullLabel: string;
  color: FiberColorCode | null;
}

function resolveEndpointVisual(
  kind: FiberEndpointKind,
  refId: string,
  subIdx: number,
  side: FiberMidspanSide | null | undefined,
  cables: FiberCable[],
  odfBlocks: FiberOdfBlock[],
  splitters: FiberSplitter[],
  standards: FiberColorStandard[],
): EndpointVisualMeta {
  if (kind === 'CABLE_FIBER') {
    const c = cables.find((x) => x.cableGuid === refId);
    const fpt = Math.max(1, c?.fibersPerTube || 12);
    const tubeNo = Math.floor((subIdx - 1) / fpt) + 1;
    const fInTube = ((subIdx - 1) % fpt) + 1;
    const fc = c ? resolveFiberColor(standards, c.colorStandardCode, fInTube) : null;
    const sideTag = side ? ` [${side === 'SIDE_1' ? 'S1' : 'S2'}]` : '';
    return {
      shortBadge: `${String(subIdx).padStart(2, '0')} ${fc?.shortCode ?? ''}`.trim(),
      sourceLabel: `${c?.label ?? 'Kablo'} T${tubeNo}${sideTag}`,
      fullLabel: `${c?.label ?? 'Kablo'} • Tüp ${tubeNo} • F${String(subIdx).padStart(2, '0')} ${fc?.shortCode ?? ''}${sideTag}`,
      color: fc,
    };
  }
  if (kind === 'ODF_PORT') {
    const b = odfBlocks.find((x) => x.blockGuid === refId);
    return {
      shortBadge: `P${String(subIdx).padStart(2, '0')}`,
      sourceLabel: b?.label ?? 'ODF',
      fullLabel: `${b?.label ?? 'ODF'} • F${b?.frameNo ?? '1'}/S${b?.shelfNo ?? '1'} • Port ${subIdx} (${b?.connectorType ?? 'SC/APC'})`,
      color: null,
    };
  }
  const s = splitters.find((x) => x.splitterGuid === refId);
  const legLabel = kind === 'SPLITTER_IN' ? 'IN' : `B${subIdx}`;
  return {
    shortBadge: legLabel,
    sourceLabel: s?.label ?? 'Splitter',
    fullLabel: `${s?.label ?? 'Splitter'} (${s?.tech ?? 'PLC'} ${s?.ratio ?? ''}) • ${legLabel}`,
    color: null,
  };
}

export interface FloatingCassetteTrayModalProps {
  visible: boolean;
  onClose: () => void;
  enclosureName: string;
  cassettes: FiberCassette[];
  activeCassetteGuid: string | null;
  onSelectCassette: (cassetteGuid: string) => void;
  connections: FiberConnection[];
  cables: FiberCable[];
  odfBlocks: FiberOdfBlock[];
  splitters: FiberSplitter[];
  fiberColorStandards: FiberColorStandard[];
  trayBackgroundImage?: ImageSourcePropType;
  colors: {
    surface: string;
    surfaceVariant: string;
    outline: string;
    onSurface: string;
    onSurfaceVariant: string;
    primary: string;
    onPrimary: string;
  };
  onEditConnection: (conn: FiberConnection) => void;
  onDeleteConnection: (conn: FiberConnection) => void;
  onAssignSlot?: (conn: FiberConnection, slotNo: number) => void;
}

type TraySlotFilter = 'ALL' | 'OCCUPIED' | 'EMPTY' | 'PARKED';

export const FloatingCassetteTrayModal: React.FC<FloatingCassetteTrayModalProps> = ({
  visible,
  onClose,
  enclosureName,
  cassettes,
  activeCassetteGuid,
  onSelectCassette,
  connections,
  cables,
  odfBlocks,
  splitters,
  fiberColorStandards,
  trayBackgroundImage,
  colors,
  onEditConnection,
  onDeleteConnection,
  onAssignSlot,
}) => {
  const [slotFilter, setSlotFilter] = useState<TraySlotFilter>('ALL');
  const [selectedSlotNo, setSelectedSlotNo] = useState<number | null>(null);

  const activeTray =
    cassettes.find((c) => c.cassetteGuid === activeCassetteGuid) ?? cassettes[0] ?? null;

  const { slots, spliceCount, parkCount, emptyCount, unslottedList } = useMemo(() => {
    if (!activeTray) {
      return { slots: [], spliceCount: 0, parkCount: 0, emptyCount: 0, unslottedList: [] as FiberConnection[] };
    }
    const trayConns = connections.filter((c) => c.cassetteGuid === activeTray.cassetteGuid);
    const bySlot = new Map<number, FiberConnection>();
    const unslotted: FiberConnection[] = [];
    for (const c of trayConns) {
      if (c.slotNumber != null && c.slotNumber >= 1 && c.slotNumber <= activeTray.capacity && !bySlot.has(c.slotNumber)) {
        bySlot.set(c.slotNumber, c);
      } else {
        unslotted.push(c);
      }
    }
    let uIdx = 0;
    const built = Array.from({ length: activeTray.capacity }, (_, i) => {
      const slotNo = i + 1;
      const explicit = bySlot.get(slotNo);
      if (explicit) return { slotNo, conn: explicit, isExplicit: true };
      if (uIdx < unslotted.length) {
        return { slotNo, conn: unslotted[uIdx++], isExplicit: false };
      }
      return { slotNo, conn: null as FiberConnection | null, isExplicit: false };
    });

    const splices = trayConns.filter((c) => c.connType !== 'PARKED').length;
    const parks = trayConns.filter((c) => c.connType === 'PARKED').length;
    const empties = Math.max(0, activeTray.capacity - trayConns.length);
    return { slots: built, spliceCount: splices, parkCount: parks, emptyCount: empties, unslottedList: unslotted };
  }, [activeTray, connections]);

  const filteredSlots = useMemo(() => {
    return slots.filter((s) => {
      if (slotFilter === 'OCCUPIED') return s.conn != null;
      if (slotFilter === 'EMPTY') return s.conn == null;
      if (slotFilter === 'PARKED') return s.conn?.connType === 'PARKED';
      return true;
    });
  }, [slots, slotFilter]);

  const selectedEntry = selectedSlotNo != null ? slots.find((s) => s.slotNo === selectedSlotNo) ?? null : null;
  const selectedConn = selectedEntry?.conn ?? null;

  const renderEndpointPill = (meta: EndpointVisualMeta) => {
    const fc = meta.color;
    const isBk = fc?.shortCode === 'BK';
    const isWh = fc?.shortCode === 'WH';
    return (
      <View style={styles.epCol}>
        <View
          style={[
            styles.trayFiberPill,
            {
              backgroundColor: isWh ? '#F8FAFC' : (fc?.hexColor ?? colors.surfaceVariant),
              borderColor: isBk ? '#CBD5E1' : isWh ? '#475569' : (fc?.borderColor ?? (fc?.hexColor ?? colors.outline)),
              borderWidth: isBk || isWh ? 2 : 1,
            },
          ]}
        >
          {fc?.hasStripe ? (
            <View style={[styles.stripeLine, { backgroundColor: fc.stripeColor || '#111827' }]} />
          ) : null}
          <Text style={[styles.trayFiberPillText, { color: fc?.textColor ?? colors.onSurface }]} numberOfLines={1}>
            {meta.shortBadge}
          </Text>
        </View>
        <Text style={{ fontSize: 9.5, fontWeight: '700', color: colors.onSurfaceVariant }} numberOfLines={1}>
          {meta.sourceLabel}
        </Text>
      </View>
    );
  };

  const cap = Math.max(1, activeTray?.capacity ?? 12);
  const splicePct = Math.min(100, (spliceCount / cap) * 100);
  const parkPct = Math.min(100 - splicePct, (parkCount / cap) * 100);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.floatingWindow, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
          {/* Header */}
          <View style={[styles.winHeader, { borderBottomColor: colors.outline }]}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MaterialIcons name="view-week" size={18} color={colors.primary} />
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.onSurface }} numberOfLines={1}>
                  Tepsi Görünümü — {enclosureName}
                </Text>
              </View>
              <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                İncelemek için slota dokunun, ardından düzenleyin
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <MaterialIcons name="close" size={22} color={colors.onSurface} />
            </TouchableOpacity>
          </View>

          {/* Cassette Switcher */}
          <View style={[styles.switcherRow, { borderBottomColor: colors.outline }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 10 }}>
              {cassettes.map((cas) => {
                const used = connections.filter((c) => c.cassetteGuid === cas.cassetteGuid).length;
                const active = cas.cassetteGuid === activeTray?.cassetteGuid;
                const parentRaf = cas.odfBlockGuid
                  ? odfBlocks.find((b) => b.blockGuid === cas.odfBlockGuid)
                  : null;
                const chipLabel = parentRaf ? `${parentRaf.label} • ${cas.label}` : cas.label;
                return (
                  <TouchableOpacity
                    key={cas.cassetteGuid}
                    onPress={() => {
                      onSelectCassette(cas.cassetteGuid);
                      setSelectedSlotNo(null);
                    }}
                    style={[
                      styles.casChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceVariant,
                        borderColor: active ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onPrimary : colors.onSurface, fontSize: 11.5, fontWeight: '800' }}>
                      {chipLabel} • {used}/{cas.capacity}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Segmented Capacity Bar + Filter Pills */}
          <View style={[styles.summaryBlock, { borderBottomColor: colors.outline }]}>
            <View style={[styles.capBarTrack, { backgroundColor: colors.surfaceVariant }]}>
              {splicePct > 0 ? <View style={{ width: `${splicePct}%`, height: '100%', backgroundColor: SIGNAL_GREEN }} /> : null}
              {parkPct > 0 ? <View style={{ width: `${parkPct}%`, height: '100%', backgroundColor: SIGNAL_AMBER }} /> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                <Text style={{ color: SIGNAL_GREEN }}>● {spliceCount} Ek</Text>
                {'  '}
                <Text style={{ color: SIGNAL_AMBER }}>● {parkCount} Park</Text>
                {'  '}
                ● {emptyCount} Boş / {cap}
              </Text>
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {([
                  { id: 'ALL', label: 'Tümü' },
                  { id: 'OCCUPIED', label: 'Dolu' },
                  { id: 'EMPTY', label: 'Boş' },
                  { id: 'PARKED', label: 'Park' },
                ] as const).map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    onPress={() => setSlotFilter(f.id)}
                    style={[
                      styles.miniChip,
                      {
                        backgroundColor: slotFilter === f.id ? colors.primary : colors.surfaceVariant,
                        borderColor: slotFilter === f.id ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: slotFilter === f.id ? colors.onPrimary : colors.onSurface }}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>

          {/* Physical Splice Tray Schematic Area (with subtle Splice Tray Blueprint Image Background) */}
          <View style={{ flex: 1, overflow: 'hidden' }}>
            <ImageBackground
              source={trayBackgroundImage}
              resizeMode="cover"
              imageStyle={{ opacity: 0.22 }}
              style={{ flex: 1 }}
            >
              <ScrollView contentContainerStyle={{ padding: 10, gap: 7, paddingBottom: 18 }}>
                {filteredSlots.map(({ slotNo, conn, isExplicit }) => {
                  const isSel = selectedSlotNo === slotNo;
                  if (!conn) {
                    return (
                      <TouchableOpacity
                        key={slotNo}
                        activeOpacity={0.75}
                        onPress={() => setSelectedSlotNo(slotNo)}
                        style={[
                          styles.emptySlotRow,
                          {
                            backgroundColor: isSel ? `${colors.primary}20` : `${colors.surface}C8`,
                            borderColor: isSel ? colors.primary : colors.outline,
                          },
                        ]}
                      >
                        <Text style={[styles.slotNumBadge, { color: colors.onSurfaceVariant }]}>
                          #{String(slotNo).padStart(2, '0')}
                        </Text>
                        <View style={[styles.emptyGroove, { borderColor: colors.outline }]} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onSurfaceVariant }}>
                          Boş Splice Yuvası
                        </Text>
                      </TouchableOpacity>
                    );
                  }

                  const aMeta = resolveEndpointVisual(
                    conn.aKind,
                    conn.aRefId,
                    conn.aSubIdx,
                    conn.aSide,
                    cables,
                    odfBlocks,
                    splitters,
                    fiberColorStandards,
                  );
                  const bMeta =
                    conn.connType !== 'PARKED' && conn.bKind && conn.bRefId && conn.bSubIdx != null
                      ? resolveEndpointVisual(
                          conn.bKind,
                          conn.bRefId,
                          conn.bSubIdx,
                          conn.bSide,
                          cables,
                          odfBlocks,
                          splitters,
                          fiberColorStandards,
                        )
                      : null;

                  const isParked = conn.connType === 'PARKED';
                  const sleeveColor = isParked ? SIGNAL_AMBER : SIGNAL_GREEN;

                  return (
                    <TouchableOpacity
                      key={slotNo}
                      activeOpacity={0.8}
                      onPress={() => setSelectedSlotNo(slotNo)}
                      style={[
                        styles.sleeveCard,
                        {
                          backgroundColor: isSel ? `${colors.primary}26` : `${colors.surface}E6`,
                          borderColor: isSel ? colors.primary : sleeveColor,
                          borderWidth: isSel ? 2 : 1.2,
                        },
                      ]}
                    >
                      <View style={styles.slotNumCol}>
                        <Text style={[styles.slotNumBadge, { color: sleeveColor }]}>
                          {isExplicit ? `#${String(slotNo).padStart(2, '0')}` : `S${String(slotNo).padStart(2, '0')}`}
                        </Text>
                      </View>

                      {/* Side A Fiber */}
                      {renderEndpointPill(aMeta)}

                      {/* Center Heat-Shrink Splice Sleeve Graphic */}
                      <View style={styles.sleeveGraphic}>
                        <View style={[styles.sleeveWire, { backgroundColor: sleeveColor }]} />
                        <View style={[styles.sleeveBody, { backgroundColor: sleeveColor }]}>
                          <Text style={{ fontSize: 9, fontWeight: '900', color: isParked ? '#111827' : '#fff' }}>
                            {isParked ? 'PARK' : 'EK'}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.sleeveWire,
                            { backgroundColor: isParked ? 'transparent' : sleeveColor },
                          ]}
                        />
                      </View>

                      {/* Side B Fiber or Park Status */}
                      {bMeta ? (
                        renderEndpointPill(bMeta)
                      ) : (
                        <View style={styles.epCol}>
                          <View
                            style={[
                              styles.trayFiberPill,
                              { backgroundColor: `${SIGNAL_AMBER}26`, borderColor: SIGNAL_AMBER },
                            ]}
                          >
                            <Text style={{ fontSize: 10.5, fontWeight: '900', color: SIGNAL_AMBER }}>
                              {conn.parkStatus ?? 'SPARE'}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 9.5, color: colors.onSurfaceVariant }}>Park Edildi</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </ImageBackground>
          </View>

          {/* Bottom Inspector Card (Step 1: Inspect -> Step 2: Tap Düzenle) */}
          {selectedConn ? (
            (() => {
              const aMeta = resolveEndpointVisual(
                selectedConn.aKind,
                selectedConn.aRefId,
                selectedConn.aSubIdx,
                selectedConn.aSide,
                cables,
                odfBlocks,
                splitters,
                fiberColorStandards,
              );
              const bMeta =
                selectedConn.connType !== 'PARKED' &&
                selectedConn.bKind &&
                selectedConn.bRefId &&
                selectedConn.bSubIdx != null
                  ? resolveEndpointVisual(
                      selectedConn.bKind,
                      selectedConn.bRefId,
                      selectedConn.bSubIdx,
                      selectedConn.bSide,
                      cables,
                      odfBlocks,
                      splitters,
                      fiberColorStandards,
                    )
                  : null;
              return (
                <View style={[styles.inspectorBox, { backgroundColor: colors.surfaceVariant, borderTopColor: colors.primary }]}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }} numberOfLines={2}>
                    {aMeta.fullLabel}
                    {bMeta ? `  ↔  ${bMeta.fullLabel}` : `  •  PARK (${selectedConn.parkStatus ?? 'SPARE'})`}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                    {activeTray?.label}
                    {selectedConn.slotNumber != null ? ` • Slot #${selectedConn.slotNumber}` : ' • Slot atanmamış'}
                    {selectedConn.estimatedLossDb != null ? ` • ${selectedConn.estimatedLossDb} dB` : ''}
                    {selectedConn.notes ? ` • Not: ${selectedConn.notes}` : ''}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                    <TouchableOpacity
                      onPress={() => {
                        onClose();
                        onEditConnection(selectedConn);
                      }}
                      style={[styles.inspBtn, { backgroundColor: colors.primary, flex: 1 }]}
                    >
                      <MaterialIcons name="edit" size={15} color="#fff" />
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Düzenle</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        onDeleteConnection(selectedConn);
                        setSelectedSlotNo(null);
                      }}
                      style={[styles.inspBtn, { backgroundColor: SIGNAL_RED, paddingHorizontal: 14 }]}
                    >
                      <MaterialIcons name="delete-outline" size={15} color="#fff" />
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Sil</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })()
          ) : selectedSlotNo != null ? (
            <View style={[styles.inspectorBox, { backgroundColor: colors.surfaceVariant, borderTopColor: colors.outline }]}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.onSurface }}>
                Slot #{String(selectedSlotNo).padStart(2, '0')} — Boş Yuva
              </Text>
              {unslottedList.length > 0 && onAssignSlot ? (
                <TouchableOpacity
                  onPress={() => onAssignSlot(unslottedList[0], selectedSlotNo)}
                  style={[styles.inspBtn, { backgroundColor: colors.primary, marginTop: 4 }]}
                >
                  <MaterialIcons name="push-pin" size={14} color="#fff" />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11.5 }}>
                    Slotsuz İlk Eki Bu Slota (#{selectedSlotNo}) Ata
                  </Text>
                </TouchableOpacity>
              ) : (
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                  Yeni ek yapıldığında veya bir bağlantıyı düzenlerken Slot #{selectedSlotNo} seçilebilir.
                </Text>
              )}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  bridgeWrap: { position: 'relative', alignSelf: 'stretch' },
  centerGuide: { position: 'absolute', left: BRIDGE_WIDTH / 2 - 0.5, top: 0, bottom: 0, width: 1 },
  dot: { position: 'absolute', width: 7, height: 7, borderRadius: 4 },
  stubRow: { position: 'absolute', flexDirection: 'row', alignItems: 'center', height: 10 },
  dotInline: { width: 6, height: 6, borderRadius: 3 },
  stubLine: { width: 11, height: 2.5, borderRadius: 2 },

  // Floating Cassette Tray Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  floatingWindow: {
    width: '100%',
    height: '88%',
    borderRadius: 20,
    borderWidth: 1.5,
    overflow: 'hidden',
    elevation: 12,
  },
  winHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  closeBtn: { padding: 6 },
  switcherRow: { paddingVertical: 8, borderBottomWidth: 1 },
  casChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  summaryBlock: { paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, gap: 6 },
  capBarTrack: { height: 7, borderRadius: 999, overflow: 'hidden', flexDirection: 'row' },
  miniChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  emptySlotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptyGroove: { flex: 1, height: 1, borderTopWidth: 1, borderStyle: 'dashed' },
  sleeveCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    gap: 6,
  },
  slotNumCol: { width: 30, alignItems: 'center' },
  slotNumBadge: { fontSize: 11, fontWeight: '900', fontFamily: 'monospace' },
  epCol: { flex: 1, alignItems: 'center', gap: 2 },
  trayFiberPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
    minWidth: 62,
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  stripeLine: { position: 'absolute', left: 0, right: 0, top: '48%', height: 2.5, opacity: 0.65 },
  trayFiberPillText: { fontSize: 11, fontWeight: '900', fontFamily: 'monospace' },
  sleeveGraphic: { width: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  sleeveWire: { flex: 1, height: 2.5 },
  sleeveBody: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  inspectorBox: {
    padding: 12,
    borderTopWidth: 2,
    gap: 4,
  },
  inspBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    borderRadius: 10,
  },
});

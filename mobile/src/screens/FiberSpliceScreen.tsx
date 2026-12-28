import { MaterialIcons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { apiClient } from '../api/infoTrackApiClient';
import { ActionButton, PillBadge } from '../components/CommonUI';
import { useApp } from '../context/AppContext';
import { fiberStore } from '../data/fiberStore';
import { SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_RED } from '../theme/palettes';
import { useTheme } from '../theme/ThemeContext';
import { buildPointGeoJson } from '../types/field';
import {
  endpointKey,
  FiberCable,
  FiberCableDirection,
  FiberCassette,
  FiberColorCode,
  FiberConnection,
  FiberEnclosureBundle,
  FiberEnclosureType,
  FiberEndpointKind,
  FiberEndpointRef,
  FiberMidspanSide,
  FiberOdfBlock,
  FiberParkStatus,
  FiberSplitter,
  FiberSplitterTech,
  parseSplitterLegs,
  resolveFiberColor,
} from '../types/fiber';

type WorkspaceTab = 'SETUP' | 'SPLICE' | 'MATRIX';

interface RailGroup {
  id: string;
  label: string;
  sublabel: string;
  kind: FiberEndpointKind;
  refId: string;
  side?: FiberMidspanSide | null;
  cable?: FiberCable;
  splitter?: FiberSplitter;
  odfBlock?: FiberOdfBlock;
}

interface RailRowItem {
  key: string;
  endpoint: FiberEndpointRef;
  label: string;
  tubeNo: number;
  fiberColor?: FiberColorCode;
  tubeColor?: FiberColorCode;
  subText?: string;
}

const CLOSURE_GLANDS = ['OVAL-1', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6'];

export const FiberSpliceScreen: React.FC = () => {
  const { colors } = useTheme();
  const {
    appConfig,
    authSession,
    currentUsername,
    userAccess,
    locationState,
    fiberColorStandards,
    showStatusMessage,
  } = useApp();

  const [enclosures, setEnclosures] = useState<FiberEnclosureBundle[]>([]);
  const [activeEnclosureGuid, setActiveEnclosureGuid] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('SPLICE');
  const [listFilter, setListFilter] = useState<'ALL' | 'CLOSURE' | 'ODF'>('ALL');
  const [listSearch, setListSearch] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);

  // Create Enclosure modal
  const [newEncModal, setNewEncModal] = useState(false);
  const [newEncCode, setNewEncCode] = useState('');
  const [newEncName, setNewEncName] = useState('');
  const [newEncType, setNewEncType] = useState<FiberEnclosureType>('CLOSURE');

  // Setup modals
  const [addCableModal, setAddCableModal] = useState(false);
  const [cblLabel, setCblLabel] = useState('');
  const [cblDir, setCblDir] = useState<FiberCableDirection>('IN');
  const [cblFibers, setCblFibers] = useState('12');
  const [cblPerTube, setCblPerTube] = useState('12');
  const [cblStd, setCblStd] = useState('TIA_598_D');
  const [cblPort, setCblPort] = useState<string | null>(null);

  const [addSplitterModal, setAddSplitterModal] = useState(false);
  const [splLabel, setSplLabel] = useState('Splitter 1');
  const [splTech, setSplTech] = useState<FiberSplitterTech>('PLC');
  const [splRatio, setSplRatio] = useState('1:8');

  const [addOdfModal, setAddOdfModal] = useState(false);
  const [odfLabel, setOdfLabel] = useState('ODF Raf 1');
  const [odfFrame, setOdfFrame] = useState('1');
  const [odfShelf, setOdfShelf] = useState('1');
  const [odfPortEnd, setOdfPortEnd] = useState('24');
  const [odfConn, setOdfConn] = useState('SC/APC');

  // Splice Workspace State
  const [activeCassetteGuid, setActiveCassetteGuid] = useState<string | null>(null);
  const [hideUsed, setHideUsed] = useState(false);
  const [leftGroupId, setLeftGroupId] = useState<string | null>(null);
  const [rightGroupId, setRightGroupId] = useState<string | null>(null);
  const [railPickerSide, setRailPickerSide] = useState<'LEFT' | 'RIGHT' | null>(null);
  const [collapsedTubes, setCollapsedTubes] = useState<Record<string, boolean>>({});
  const [selectedLeft, setSelectedLeft] = useState<FiberEndpointRef | null>(null);
  const [selectedRight, setSelectedRight] = useState<FiberEndpointRef | null>(null);
  const [parkTag, setParkTag] = useState<FiberParkStatus>('SPARE');

  // Bulk Splice Modal
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkLeftTube, setBulkLeftTube] = useState(1);
  const [bulkRightTube, setBulkRightTube] = useState(1);
  const [bulkStartA, setBulkStartA] = useState('1');
  const [bulkCount, setBulkCount] = useState('12');
  const [bulkStartB, setBulkStartB] = useState('1');

  // Mid-Span Break-Out Modal
  const [breakoutCable, setBreakoutCable] = useState<FiberCable | null>(null);
  const [breakoutTubeNo, setBreakoutTubeNo] = useState(1);
  const [breakoutSelectedFibers, setBreakoutSelectedFibers] = useState<number[]>([]);

  // Undo stack (5-second toast)
  const [undoStack, setUndoStack] = useState<{ label: string; prevConnections: FiberConnection[] }[]>([]);
  const [undoToastLabel, setUndoToastLabel] = useState<string | null>(null);

  // Matrix & Bulk Move
  const [matrixFilter, setMatrixFilter] = useState<'ALL' | 'SPLICE' | 'PARKED'>('ALL');
  const [matrixTrayFilter, setMatrixTrayFilter] = useState<string | null>(null);
  const [selectedConnGuids, setSelectedConnGuids] = useState<string[]>([]);
  const [moveTrayModal, setMoveTrayModal] = useState(false);
  const [slotEditConn, setSlotEditConn] = useState<FiberConnection | null>(null);
  const [slotInput, setSlotInput] = useState('');

  useEffect(() => {
    void fiberStore.getEnclosures().then(setEnclosures);
  }, []);

  const activeEnclosure = useMemo(
    () => enclosures.find((e) => e.enclosureGuid === activeEnclosureGuid) ?? null,
    [enclosures, activeEnclosureGuid],
  );

  // Persist mutation locally first (0 ms offline-first latency)
  const commitEnclosure = useCallback(async (updated: FiberEnclosureBundle) => {
    const stamped: FiberEnclosureBundle = {
      ...updated,
      updatedAtMillis: Date.now(),
      syncStatus: 'PENDING',
    };
    const all = await fiberStore.saveEnclosure(stamped);
    setEnclosures(all);
  }, []);

  // Build selectable Rail Endpoint Groups for active enclosure
  const railGroups = useMemo<RailGroup[]>(() => {
    if (!activeEnclosure) return [];
    const out: RailGroup[] = [];
    for (const c of activeEnclosure.cables) {
      if (c.direction === 'MIDSPAN') {
        const brkCount = activeEnclosure.midspanBreakouts.filter((b) => b.cableGuid === c.cableGuid).length;
        out.push({
          id: `CBL:${c.cableGuid}:SIDE_1`,
          label: `${c.label} [Side 1]`,
          sublabel: `Mid-Span • ${brkCount} kesik / ${c.fiberCount}F`,
          kind: 'CABLE_FIBER',
          refId: c.cableGuid,
          side: 'SIDE_1',
          cable: c,
        });
        out.push({
          id: `CBL:${c.cableGuid}:SIDE_2`,
          label: `${c.label} [Side 2]`,
          sublabel: `Mid-Span • ${brkCount} kesik / ${c.fiberCount}F`,
          kind: 'CABLE_FIBER',
          refId: c.cableGuid,
          side: 'SIDE_2',
          cable: c,
        });
      } else {
        out.push({
          id: `CBL:${c.cableGuid}`,
          label: `${c.label} (${c.direction === 'IN' ? 'Giriş' : 'Çıkış'})`,
          sublabel: `${c.fiberCount}F • ${c.colorStandardCode}${c.entryPortId ? ` • ${c.entryPortId}` : ''}`,
          kind: 'CABLE_FIBER',
          refId: c.cableGuid,
          cable: c,
        });
      }
    }
    for (const b of activeEnclosure.odfBlocks) {
      out.push({
        id: `ODF:${b.blockGuid}`,
        label: `${b.label} (${b.connectorType})`,
        sublabel: `Frame ${b.frameNo} / Shelf ${b.shelfNo} • P${b.portStart}-${b.portEnd}`,
        kind: 'ODF_PORT',
        refId: b.blockGuid,
        odfBlock: b,
      });
    }
    for (const s of activeEnclosure.splitters) {
      out.push({
        id: `SPL_IN:${s.splitterGuid}`,
        label: `${s.label} (Giriş)`,
        sublabel: `${s.tech} ${s.ratio} • Input`,
        kind: 'SPLITTER_IN',
        refId: s.splitterGuid,
        splitter: s,
      });
      out.push({
        id: `SPL_OUT:${s.splitterGuid}`,
        label: `${s.label} (Çıkışlar)`,
        sublabel: `${s.tech} ${s.ratio} • Outputs`,
        kind: 'SPLITTER_OUT',
        refId: s.splitterGuid,
        splitter: s,
      });
    }
    return out;
  }, [activeEnclosure]);

  // Keep active cassette & default rails selected when opening an enclosure
  useEffect(() => {
    if (!activeEnclosure) return;
    if (!activeCassetteGuid || !activeEnclosure.cassettes.some((c) => c.cassetteGuid === activeCassetteGuid)) {
      setActiveCassetteGuid(activeEnclosure.cassettes[0]?.cassetteGuid ?? null);
    }
    if (railGroups.length > 0) {
      if (!leftGroupId || !railGroups.some((g) => g.id === leftGroupId)) {
        const inCable = railGroups.find((g) => g.cable?.direction === 'IN') ?? railGroups[0];
        setLeftGroupId(inCable?.id ?? null);
      }
      if (!rightGroupId || !railGroups.some((g) => g.id === rightGroupId)) {
        const outTarget =
          railGroups.find((g) => g.cable?.direction === 'OUT' || g.kind === 'ODF_PORT' || g.kind === 'SPLITTER_IN') ??
          railGroups[1] ??
          railGroups[0];
        setRightGroupId(outTarget?.id ?? null);
      }
    }
  }, [activeEnclosure, activeCassetteGuid, railGroups, leftGroupId, rightGroupId]);

  // O(1) connection lookup map by canonical endpointKey
  const connectionMap = useMemo(() => {
    const map = new Map<string, FiberConnection>();
    if (!activeEnclosure) return map;
    for (const con of activeEnclosure.connections) {
      map.set(endpointKey({ kind: con.aKind, refId: con.aRefId, subIdx: con.aSubIdx, side: con.aSide }), con);
      if (con.bKind && con.bRefId && con.bSubIdx != null) {
        map.set(endpointKey({ kind: con.bKind, refId: con.bRefId, subIdx: con.bSubIdx, side: con.bSide }), con);
      }
    }
    return map;
  }, [activeEnclosure]);

  const buildRowsForGroup = useCallback(
    (group: RailGroup | null): RailRowItem[] => {
      if (!group || !activeEnclosure) return [];
      if (group.kind === 'CABLE_FIBER' && group.cable) {
        const c = group.cable;
        const fpt = Math.max(1, c.fibersPerTube || 12);
        const breakouts =
          c.direction === 'MIDSPAN'
            ? new Set(
                activeEnclosure.midspanBreakouts
                  .filter((b) => b.cableGuid === c.cableGuid)
                  .map((b) => b.fiberNo),
              )
            : null;
        const rows: RailRowItem[] = [];
        for (let f = 1; f <= c.fiberCount; f++) {
          if (breakouts && !breakouts.has(f)) continue;
          const tubeNo = Math.floor((f - 1) / fpt) + 1;
          const fiberInTube = ((f - 1) % fpt) + 1;
          const fiberColor = resolveFiberColor(fiberColorStandards, c.colorStandardCode, fiberInTube);
          const tubeColor = resolveFiberColor(fiberColorStandards, c.colorStandardCode, tubeNo);
          const ep: FiberEndpointRef = {
            kind: 'CABLE_FIBER',
            refId: c.cableGuid,
            subIdx: f,
            side: group.side ?? null,
          };
          rows.push({
            key: endpointKey(ep),
            endpoint: ep,
            label: `${String(f).padStart(2, '0')} ${fiberColor.shortCode}`,
            tubeNo,
            fiberColor,
            tubeColor,
            subText: `T${tubeNo}`,
          });
        }
        return rows;
      }
      if (group.kind === 'ODF_PORT' && group.odfBlock) {
        const b = group.odfBlock;
        const rows: RailRowItem[] = [];
        for (let p = b.portStart; p <= b.portEnd; p++) {
          const ep: FiberEndpointRef = { kind: 'ODF_PORT', refId: b.blockGuid, subIdx: p };
          rows.push({
            key: endpointKey(ep),
            endpoint: ep,
            label: `P${String(p).padStart(2, '0')} ${b.connectorType}`,
            tubeNo: 1,
            subText: `F${b.frameNo}/S${b.shelfNo}`,
          });
        }
        return rows;
      }
      if (group.kind === 'SPLITTER_IN' && group.splitter) {
        const ep: FiberEndpointRef = { kind: 'SPLITTER_IN', refId: group.splitter.splitterGuid, subIdx: 1 };
        return [
          {
            key: endpointKey(ep),
            endpoint: ep,
            label: 'IN 01',
            tubeNo: 1,
            subText: `${group.splitter.tech} ${group.splitter.ratio}`,
          },
        ];
      }
      if (group.kind === 'SPLITTER_OUT' && group.splitter) {
        const legs = parseSplitterLegs(group.splitter);
        return legs.map((leg) => {
          const ep: FiberEndpointRef = {
            kind: 'SPLITTER_OUT',
            refId: group.splitter!.splitterGuid,
            subIdx: leg.legNo,
          };
          return {
            key: endpointKey(ep),
            endpoint: ep,
            label: leg.label,
            tubeNo: 1,
            subText: group.splitter!.ratio,
          };
        });
      }
      return [];
    },
    [activeEnclosure, fiberColorStandards],
  );

  const leftGroup = useMemo(() => railGroups.find((g) => g.id === leftGroupId) ?? null, [railGroups, leftGroupId]);
  const rightGroup = useMemo(() => railGroups.find((g) => g.id === rightGroupId) ?? null, [railGroups, rightGroupId]);
  const leftRows = useMemo(() => buildRowsForGroup(leftGroup), [buildRowsForGroup, leftGroup]);
  const rightRows = useMemo(() => buildRowsForGroup(rightGroup), [buildRowsForGroup, rightGroup]);

  const describeEndpointShort = useCallback(
    (kind: FiberEndpointKind, refId: string, subIdx: number, side?: FiberMidspanSide | null): string => {
      if (!activeEnclosure) return `${subIdx}`;
      if (kind === 'CABLE_FIBER') {
        const c = activeEnclosure.cables.find((x) => x.cableGuid === refId);
        return `${c?.label ?? 'Cbl'}${side ? (side === 'SIDE_1' ? '[S1]' : '[S2]') : ''}:F${String(subIdx).padStart(2, '0')}`;
      }
      if (kind === 'ODF_PORT') {
        const b = activeEnclosure.odfBlocks.find((x) => x.blockGuid === refId);
        return `${b?.label ?? 'ODF'}:P${String(subIdx).padStart(2, '0')}`;
      }
      const s = activeEnclosure.splitters.find((x) => x.splitterGuid === refId);
      return `${s?.label ?? 'Spl'}:${kind === 'SPLITTER_IN' ? 'IN' : `O${subIdx}`}`;
    },
    [activeEnclosure],
  );

  const pushUndo = useCallback((label: string, prevConnections: FiberConnection[]) => {
    setUndoStack((prev) => [{ label, prevConnections }, ...prev].slice(0, 15));
    setUndoToastLabel(label);
  }, []);

  useEffect(() => {
    if (!undoToastLabel) return;
    const t = setTimeout(() => setUndoToastLabel(null), 5000);
    return () => clearTimeout(t);
  }, [undoToastLabel]);

  const handleUndo = useCallback(async () => {
    if (!activeEnclosure || undoStack.length === 0) return;
    const [top, ...rest] = undoStack;
    setUndoStack(rest);
    setUndoToastLabel(null);
    await commitEnclosure({ ...activeEnclosure, connections: top.prevConnections });
    Vibration.vibrate(15);
  }, [activeEnclosure, undoStack, commitEnclosure]);

  // Commit a single Tap-to-Pair Splice into Active Cassette + Auto-Advance
  const commitSplicePair = useCallback(
    async (a: FiberEndpointRef, b: FiberEndpointRef) => {
      if (!activeEnclosure || !activeCassetteGuid) {
        Alert.alert('Kaset Gerekli', 'Lütfen önce Kurulum sekmesinden en az bir kaset ekleyin.');
        return;
      }
      if (endpointKey(a) === endpointKey(b)) return;
      if (connectionMap.has(endpointKey(a)) || connectionMap.has(endpointKey(b))) return;

      const tray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid);
      const usedInTray = activeEnclosure.connections.filter((c) => c.cassetteGuid === activeCassetteGuid).length;
      if (tray && usedInTray >= tray.capacity) {
        Vibration.vibrate([0, 30, 50, 30]);
        Alert.alert(
          'Kaset Kapasitesi Dolu',
          `${tray.label} kapasitesi (${tray.capacity}) doldu. Üst çubuktan başka bir kaset seçin veya yeni kaset ekleyin.`,
        );
        return;
      }

      const newConn: FiberConnection = {
        connectionGuid: Crypto.randomUUID(),
        enclosureGuid: activeEnclosure.enclosureGuid,
        cassetteGuid: activeCassetteGuid,
        slotNumber: null,
        connType: 'SPLICE',
        parkStatus: null,
        aKind: a.kind,
        aRefId: a.refId,
        aSubIdx: a.subIdx,
        aSide: a.side ?? null,
        bKind: b.kind,
        bRefId: b.refId,
        bSubIdx: b.subIdx,
        bSide: b.side ?? null,
        workOrderStatus: 'AS_BUILT',
        createdAtMillis: Date.now(),
      };

      pushUndo(`1 ek kaydedildi (${tray?.label ?? 'Kaset'})`, activeEnclosure.connections);
      const nextConns = [...activeEnclosure.connections, newConn];
      await commitEnclosure({ ...activeEnclosure, connections: nextConns });
      Vibration.vibrate(20);

      // Auto-advance cursor to next free fiber on left rail
      const nextUsed = new Set([...connectionMap.keys(), endpointKey(a), endpointKey(b)]);
      const idxA = leftRows.findIndex((r) => r.key === endpointKey(a));
      const nextFreeLeft = leftRows.slice(idxA + 1).find((r) => !nextUsed.has(r.key)) ?? null;
      setSelectedLeft(nextFreeLeft?.endpoint ?? null);
      setSelectedRight(null);
    },
    [activeEnclosure, activeCassetteGuid, connectionMap, pushUndo, commitEnclosure, leftRows],
  );

  const handleTapRailRow = (side: 'LEFT' | 'RIGHT', row: RailRowItem) => {
    if (connectionMap.has(row.key)) return;
    Vibration.vibrate(10);
    if (side === 'LEFT') {
      if (selectedRight) {
        void commitSplicePair(row.endpoint, selectedRight);
      } else {
        setSelectedLeft((prev) => (prev && endpointKey(prev) === row.key ? null : row.endpoint));
      }
    } else {
      if (selectedLeft) {
        void commitSplicePair(selectedLeft, row.endpoint);
      } else {
        setSelectedRight((prev) => (prev && endpointKey(prev) === row.key ? null : row.endpoint));
      }
    }
  };

  // Park selected fiber into Active Cassette (Zero-Mode-Switch)
  const handleParkSelected = async () => {
    const target = selectedLeft ?? selectedRight;
    if (!activeEnclosure || !activeCassetteGuid || !target) return;
    const tray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid);
    const parked: FiberConnection = {
      connectionGuid: Crypto.randomUUID(),
      enclosureGuid: activeEnclosure.enclosureGuid,
      cassetteGuid: activeCassetteGuid,
      slotNumber: null,
      connType: 'PARKED',
      parkStatus: parkTag,
      aKind: target.kind,
      aRefId: target.refId,
      aSubIdx: target.subIdx,
      aSide: target.side ?? null,
      bKind: null,
      bRefId: null,
      bSubIdx: null,
      bSide: null,
      workOrderStatus: 'AS_BUILT',
      createdAtMillis: Date.now(),
    };
    pushUndo(`1 fiber park edildi (${tray?.label ?? 'Kaset'})`, activeEnclosure.connections);
    await commitEnclosure({ ...activeEnclosure, connections: [...activeEnclosure.connections, parked] });
    Vibration.vibrate(18);
    setSelectedLeft(null);
    setSelectedRight(null);
  };

  // Bulk Splice (Straight-Through or Range) with Capacity Overflow Handling
  const executeBulkSplice = async (straightThrough: boolean) => {
    if (!activeEnclosure || !activeCassetteGuid || !leftGroup || !rightGroup) return;
    const fptL = leftGroup.cable?.fibersPerTube || 12;
    const fptR = rightGroup.cable?.fibersPerTube || 12;
    const startA = straightThrough ? (bulkLeftTube - 1) * fptL + 1 : Math.max(1, parseInt(bulkStartA, 10) || 1);
    const startB = straightThrough ? (bulkRightTube - 1) * fptR + 1 : Math.max(1, parseInt(bulkStartB, 10) || 1);
    const count = straightThrough ? Math.min(fptL, fptR) : Math.max(1, parseInt(bulkCount, 10) || 1);

    const pairs: { a: FiberEndpointRef; b: FiberEndpointRef }[] = [];
    for (let i = 0; i < count; i++) {
      const rA = leftRows.find((r) => r.endpoint.subIdx === startA + i);
      const rB = rightRows.find((r) => r.endpoint.subIdx === startB + i);
      if (!rA || !rB) continue;
      if (connectionMap.has(rA.key) || connectionMap.has(rB.key)) continue;
      if (rA.key === rB.key) continue;
      pairs.push({ a: rA.endpoint, b: rB.endpoint });
    }
    if (pairs.length === 0) {
      Alert.alert('Boş Fiber Yok', 'Seçilen aralıkta eşleştirilebilecek boş fiber bulunamadı.');
      return;
    }

    const activeTray = activeEnclosure.cassettes.find((c) => c.cassetteGuid === activeCassetteGuid)!;
    const usedInActive = activeEnclosure.connections.filter((c) => c.cassetteGuid === activeCassetteGuid).length;
    const remaining = Math.max(0, activeTray.capacity - usedInActive);

    const doCommit = async (assignments: { pair: { a: FiberEndpointRef; b: FiberEndpointRef }; trayGuid: string }[]) => {
      const added: FiberConnection[] = assignments.map(({ pair, trayGuid }) => ({
        connectionGuid: Crypto.randomUUID(),
        enclosureGuid: activeEnclosure.enclosureGuid,
        cassetteGuid: trayGuid,
        slotNumber: null,
        connType: 'SPLICE',
        parkStatus: null,
        aKind: pair.a.kind,
        aRefId: pair.a.refId,
        aSubIdx: pair.a.subIdx,
        aSide: pair.a.side ?? null,
        bKind: pair.b.kind,
        bRefId: pair.b.refId,
        bSubIdx: pair.b.subIdx,
        bSide: pair.b.side ?? null,
        workOrderStatus: 'AS_BUILT',
        createdAtMillis: Date.now(),
      }));
      pushUndo(`${added.length} fiber toplu eklendi`, activeEnclosure.connections);
      await commitEnclosure({ ...activeEnclosure, connections: [...activeEnclosure.connections, ...added] });
      Vibration.vibrate(25);
      setBulkModal(false);
    };

    if (pairs.length <= remaining) {
      await doCommit(pairs.map((p) => ({ pair: p, trayGuid: activeTray.cassetteGuid })));
      return;
    }

    const nextTray = activeEnclosure.cassettes.find(
      (c) => c.sequenceNo > activeTray.sequenceNo && activeEnclosure.connections.filter((x) => x.cassetteGuid === c.cassetteGuid).length < c.capacity,
    );
    if (!nextTray) {
      Alert.alert(
        'Kaset Kapasitesi Yetersiz',
        `${activeTray.label} içinde yalnızca ${remaining} boş yer kaldı (${pairs.length} ek için yeni kaset ekleyin).`,
      );
      return;
    }

    Alert.alert(
      'Kaset Kapasitesi Aşımı',
      `${activeTray.label} içinde ${remaining} boş yer var, ${pairs.length} ek yapılacak.`,
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: `Hepsini ${nextTray.label}'e Al`,
          onPress: () => void doCommit(pairs.map((p) => ({ pair: p, trayGuid: nextTray.cassetteGuid }))),
        },
        ...(remaining > 0
          ? [
              {
                text: `${remaining} → ${activeTray.label}, ${pairs.length - remaining} → ${nextTray.label}`,
                onPress: () =>
                  void doCommit(
                    pairs.map((p, idx) => ({
                      pair: p,
                      trayGuid: idx < remaining ? activeTray.cassetteGuid : nextTray.cassetteGuid,
                    })),
                  ),
              },
            ]
          : []),
      ],
    );
  };

  // Sync enclosure to Oracle API
  const handleSyncEnclosure = async (bundle: FiberEnclosureBundle) => {
    setIsSyncing(true);
    try {
      await apiClient.syncFiberEnclosureBundle(
        appConfig.apiBaseUrl,
        authSession.accessToken,
        currentUsername,
        bundle,
        appConfig.httpReadTimeoutMs,
      );
      const synced: FiberEnclosureBundle = { ...bundle, syncStatus: 'SYNCED' };
      const all = await fiberStore.saveEnclosure(synced);
      setEnclosures(all);
      showStatusMessage(`"${bundle.name}" sunucuya aktarıldı (${bundle.connections.length} bağlantı).`, 'success');
    } catch (err: any) {
      showStatusMessage(`Fiber aktarım hatası: ${err?.message || 'Sunucuya ulaşılamadı.'}`, 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // Create new Enclosure (Closure or ODF) with default Cassette 1 + live GPS
  const handleCreateEnclosure = async () => {
    const code = newEncCode.trim() || `${newEncType === 'ODF' ? 'ODF' : 'EK'}-${Date.now().toString().slice(-4)}`;
    const name = newEncName.trim() || code;
    const guid = Crypto.randomUUID();
    const lat = locationState.latitude;
    const lon = locationState.longitude;
    const starter: FiberEnclosureBundle = {
      enclosureGuid: guid,
      code,
      name,
      enclosureType: newEncType,
      latitude: lat,
      longitude: lon,
      geometryWkt: buildPointGeoJson(lon, lat),
      orgUnitId: userAccess.orgUnitId ?? null,
      username: currentUsername,
      capturedAtMillis: Date.now(),
      updatedAtMillis: Date.now(),
      syncStatus: 'PENDING',
      cassettes: [
        { cassetteGuid: Crypto.randomUUID(), enclosureGuid: guid, label: 'Kaset 1', sequenceNo: 1, capacity: 12 },
      ],
      cables: [],
      midspanBreakouts: [],
      splitters: [],
      odfBlocks:
        newEncType === 'ODF'
          ? [
              {
                blockGuid: Crypto.randomUUID(),
                enclosureGuid: guid,
                label: 'ODF Raf 1',
                frameNo: '1',
                shelfNo: '1',
                portStart: 1,
                portEnd: 24,
                connectorType: 'SC/APC',
              },
            ]
          : [],
      connections: [],
      plannedConnections: [],
    };
    const all = await fiberStore.saveEnclosure(starter);
    setEnclosures(all);
    setActiveEnclosureGuid(guid);
    setWorkspaceTab('SETUP');
    setNewEncModal(false);
    setNewEncCode('');
    setNewEncName('');
  };

  // ==================== LEVEL 0: ENCLOSURE LIST ====================
  if (!activeEnclosure) {
    const filtered = enclosures.filter((e) => {
      if (listFilter !== 'ALL' && e.enclosureType !== listFilter) return false;
      if (listSearch.trim()) {
        const q = listSearch.trim().toLowerCase();
        return e.code.toLowerCase().includes(q) || e.name.toLowerCase().includes(q);
      }
      return true;
    });

    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <View style={[styles.topHeader, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={listSearch}
              onChangeText={setListSearch}
              placeholder="Ek kutusu / ODF kodu ara..."
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.searchInput, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <TouchableOpacity
              onPress={() => setNewEncModal(true)}
              style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}
            >
              <MaterialIcons name="add" size={18} color={colors.onPrimary} />
              <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: 12.5 }}>Yeni</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.chipRow}>
            {(['ALL', 'CLOSURE', 'ODF'] as const).map((f) => (
              <TouchableOpacity
                key={f}
                onPress={() => setListFilter(f)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: listFilter === f ? colors.primary : colors.surfaceVariant,
                    borderColor: listFilter === f ? colors.primary : colors.outline,
                  },
                ]}
              >
                <Text style={{ color: listFilter === f ? colors.onPrimary : colors.onSurface, fontSize: 11.5, fontWeight: '700' }}>
                  {f === 'ALL' ? `Tümü (${enclosures.length})` : f === 'CLOSURE' ? 'Ek Kutusu (Closure)' : 'ODF'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.enclosureGuid}
          contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 40 }}
          ListEmptyComponent={
            <View style={[styles.emptyBox, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <MaterialIcons name="cable" size={40} color={colors.primary} />
              <Text style={[styles.emptyTitle, { color: colors.onSurface }]}>Henüz Fiber Ek / ODF Kaydı Yok</Text>
              <Text style={[styles.emptySub, { color: colors.onSurfaceVariant }]}>
                Yeni bir Ek Kutusu (Closure) veya ODF oluşturarak kaset bazlı yüksek hızlı fiber ekleme yapabilirsiniz.
              </Text>
              <ActionButton label="+ Yeni Ek Kutusu / ODF Oluştur" onPress={() => setNewEncModal(true)} />
            </View>
          }
          renderItem={({ item }) => {
            const spliceCount = item.connections.filter((c) => c.connType === 'SPLICE').length;
            const parkCount = item.connections.filter((c) => c.connType === 'PARKED').length;
            return (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  setActiveEnclosureGuid(item.enclosureGuid);
                  setWorkspaceTab(item.cables.length > 0 ? 'SPLICE' : 'SETUP');
                }}
                style={[styles.encCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <PillBadge
                    label={item.enclosureType === 'ODF' ? 'ODF' : 'CLOSURE'}
                    color={item.enclosureType === 'ODF' ? '#8B5CF6' : colors.primary}
                  />
                  <Text style={[styles.encTitle, { color: colors.onSurface, flex: 1 }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <PillBadge
                    label={item.syncStatus === 'SYNCED' ? 'Aktarıldı' : 'Bekliyor'}
                    color={item.syncStatus === 'SYNCED' ? SIGNAL_GREEN : SIGNAL_AMBER}
                  />
                </View>
                <Text style={{ color: colors.onSurfaceVariant, fontSize: 11.5 }}>
                  Kod: {item.code} • {item.cassettes.length} Kaset • {item.cables.length} Kablo • {spliceCount} Ek • {parkCount} Park
                </Text>
              </TouchableOpacity>
            );
          }}
        />

        {/* Create Enclosure Modal */}
        <Modal visible={newEncModal} transparent animationType="fade" onRequestClose={() => setNewEncModal(false)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Yeni Fiber Ek Kutusu / ODF</Text>
              <View style={styles.chipRow}>
                {(['CLOSURE', 'ODF'] as const).map((t) => (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setNewEncType(t)}
                    style={[
                      styles.filterChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        backgroundColor: newEncType === t ? colors.primary : colors.surfaceVariant,
                        borderColor: newEncType === t ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: newEncType === t ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 12 }}>
                      {t === 'CLOSURE' ? 'Ek Kutusu (Closure)' : 'ODF / Çatı'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                value={newEncCode}
                onChangeText={setNewEncCode}
                placeholder="Kod (Örn: EK-ANK-042 veya ODF-01)"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <TextInput
                value={newEncName}
                onChangeText={setNewEncName}
                placeholder="Ad / Lokasyon Açıklaması"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ActionButton label="İptal" variant="secondary" onPress={() => setNewEncModal(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <ActionButton label="Oluştur" onPress={() => void handleCreateEnclosure()} />
                </View>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // ==================== LEVEL 1: ENCLOSURE WORKSPACE ====================
  const renderFiberPill = (side: 'LEFT' | 'RIGHT', row: RailRowItem) => {
    const conn = connectionMap.get(row.key);
    if (hideUsed && conn) return null;

    const isSelected =
      (side === 'LEFT' && selectedLeft && endpointKey(selectedLeft) === row.key) ||
      (side === 'RIGHT' && selectedRight && endpointKey(selectedRight) === row.key);

    let partnerText: string | null = null;
    if (conn) {
      if (conn.connType === 'PARKED') {
        partnerText = `PARK (${conn.parkStatus ?? 'SPARE'})`;
      } else {
        const isA = endpointKey({ kind: conn.aKind, refId: conn.aRefId, subIdx: conn.aSubIdx, side: conn.aSide }) === row.key;
        partnerText = isA && conn.bKind && conn.bRefId && conn.bSubIdx != null
          ? `→ ${describeEndpointShort(conn.bKind, conn.bRefId, conn.bSubIdx, conn.bSide)}`
          : `→ ${describeEndpointShort(conn.aKind, conn.aRefId, conn.aSubIdx, conn.aSide)}`;
      }
    }

    const fc = row.fiberColor;
    const tc = row.tubeColor;

    return (
      <TouchableOpacity
        key={row.key}
        activeOpacity={0.75}
        disabled={Boolean(conn)}
        onPress={() => handleTapRailRow(side, row)}
        style={[
          styles.fiberRow,
          {
            backgroundColor: isSelected ? `${colors.primary}22` : colors.surface,
            borderColor: isSelected ? colors.primary : colors.outline,
            borderWidth: isSelected ? 2 : 1,
            opacity: conn ? 0.52 : 1,
          },
        ]}
      >
        {/* 6px Left Buffer Tube Accent Bar */}
        <View
          style={[
            styles.tubeAccentBar,
            { backgroundColor: tc?.hexColor ?? colors.primary, borderColor: tc?.borderColor ?? 'transparent' },
          ]}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {/* Main Fiber Color Pill */}
            <View
              style={[
                styles.fiberPill,
                {
                  backgroundColor: fc?.hexColor ?? colors.surfaceVariant,
                  borderColor: fc?.borderColor ?? (fc?.hexColor ?? colors.outline),
                },
              ]}
            >
              {fc?.hasStripe ? (
                <View style={[styles.stripeLine, { backgroundColor: fc.stripeColor || '#111827' }]} />
              ) : null}
              <Text
                style={[styles.fiberPillText, { color: fc?.textColor ?? colors.onSurface }]}
                numberOfLines={1}
              >
                {row.label}
              </Text>
            </View>
            {row.subText ? (
              <Text style={{ fontSize: 10, fontWeight: '700', color: colors.onSurfaceVariant }}>{row.subText}</Text>
            ) : null}
          </View>
          {partnerText ? (
            <Text style={{ fontSize: 10, fontWeight: '700', color: conn?.connType === 'PARKED' ? SIGNAL_AMBER : SIGNAL_GREEN }} numberOfLines={1}>
              {partnerText}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const renderRailColumn = (side: 'LEFT' | 'RIGHT', group: RailGroup | null, rows: RailRowItem[]) => {
    const groupedByTube = new Map<number, RailRowItem[]>();
    for (const r of rows) {
      const list = groupedByTube.get(r.tubeNo) ?? [];
      list.push(r);
      groupedByTube.set(r.tubeNo, list);
    }
    const tubeNos = Array.from(groupedByTube.keys()).sort((a, b) => a - b);

    return (
      <View style={[styles.railCol, { borderColor: colors.outline, backgroundColor: colors.surfaceVariant }]}>
        <TouchableOpacity
          onPress={() => setRailPickerSide(side)}
          style={[styles.railHeader, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.primary }}>
              {side === 'LEFT' ? 'SOL RAY (KAYNAK)' : 'SAĞ RAY (HEDEF)'}
            </Text>
            <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.onSurface }} numberOfLines={1}>
              {group ? group.label : 'Seçin...'}
            </Text>
          </View>
          <MaterialIcons name="arrow-drop-down" size={20} color={colors.primary} />
        </TouchableOpacity>

        {/* Mid-Span Uncut Banner */}
        {group?.cable?.direction === 'MIDSPAN' ? (
          <TouchableOpacity
            onPress={() => {
              setBreakoutCable(group.cable!);
              setBreakoutTubeNo(1);
              setBreakoutSelectedFibers(
                activeEnclosure.midspanBreakouts
                  .filter((b) => b.cableGuid === group.cable!.cableGuid)
                  .map((b) => b.fiberNo),
              );
            }}
            style={[styles.midspanBanner, { backgroundColor: `${SIGNAL_AMBER}22`, borderColor: SIGNAL_AMBER }]}
          >
            <MaterialIcons name="content-cut" size={14} color={SIGNAL_AMBER} />
            <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.onSurface, flex: 1 }}>
              Mid-Span ({rows.length} kesik) — Ayır / Break Out
            </Text>
          </TouchableOpacity>
        ) : null}

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 5, gap: 5, paddingBottom: 90 }}>
          {rows.length === 0 ? (
            <Text style={{ fontSize: 11, color: colors.onSurfaceVariant, textAlign: 'center', padding: 14 }}>
              {group?.cable?.direction === 'MIDSPAN'
                ? 'Tüm fiberler kesilmemiş (Pass-Through). Üstteki "Ayır" butonundan tüp/fiber çıkarın.'
                : 'Önce Kurulum sekmesinden kablo/ODF/splitter ekleyin.'}
            </Text>
          ) : (
            tubeNos.map((tNo) => {
              const tRows = groupedByTube.get(tNo) ?? [];
              const collapseKey = `${side}:${group?.id}:${tNo}`;
              const isCollapsed = Boolean(collapsedTubes[collapseKey]);
              const tColor = group?.cable
                ? resolveFiberColor(fiberColorStandards, group.cable.colorStandardCode, tNo)
                : null;
              return (
                <View key={tNo} style={{ gap: 4 }}>
                  {group?.kind === 'CABLE_FIBER' ? (
                    <TouchableOpacity
                      onPress={() =>
                        setCollapsedTubes((prev) => ({ ...prev, [collapseKey]: !prev[collapseKey] }))
                      }
                      style={[styles.tubeHeader, { backgroundColor: colors.surface, borderColor: colors.outline }]}
                    >
                      <View
                        style={[
                          styles.tubeDot,
                          {
                            backgroundColor: tColor?.hexColor ?? colors.primary,
                            borderColor: tColor?.borderColor ?? 'transparent',
                          },
                        ]}
                      />
                      <Text style={{ fontSize: 11, fontWeight: '800', color: colors.onSurface, flex: 1 }}>
                        Tüp {tNo} {tColor ? `(${tColor.shortCode})` : ''}
                      </Text>
                      <MaterialIcons
                        name={isCollapsed ? 'expand-more' : 'expand-less'}
                        size={16}
                        color={colors.onSurfaceVariant}
                      />
                    </TouchableOpacity>
                  ) : null}
                  {!isCollapsed ? tRows.map((r) => renderFiberPill(side, r)) : null}
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Workspace Header */}
      <View style={[styles.wsHeader, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
        <TouchableOpacity onPress={() => setActiveEnclosureGuid(null)} style={styles.iconBtn}>
          <MaterialIcons name="arrow-back" size={22} color={colors.onSurface} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: colors.onSurface }} numberOfLines={1}>
            {activeEnclosure.name}
          </Text>
          <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
            {activeEnclosure.enclosureType} • {activeEnclosure.code} • {activeEnclosure.connections.length} Bağlantı
          </Text>
        </View>
        <TouchableOpacity
          disabled={isSyncing}
          onPress={() => void handleSyncEnclosure(activeEnclosure)}
          style={[styles.primaryPillBtn, { backgroundColor: activeEnclosure.syncStatus === 'SYNCED' ? SIGNAL_GREEN : colors.primary }]}
        >
          {isSyncing ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <MaterialIcons name="cloud-upload" size={16} color="#fff" />
          )}
          <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>
            {activeEnclosure.syncStatus === 'SYNCED' ? 'Aktarıldı' : 'Aktar'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3 Sub-Tabs: Setup | Splice | Matrix */}
      <View style={[styles.subTabBar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
        {([
          { id: 'SETUP', label: '1. Kurulum' },
          { id: 'SPLICE', label: '2. Ek (Splice)' },
          { id: 'MATRIX', label: `3. Matris (${activeEnclosure.connections.length})` },
        ] as const).map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setWorkspaceTab(t.id)}
            style={[
              styles.subTabBtn,
              workspaceTab === t.id && { borderBottomColor: colors.primary, borderBottomWidth: 2.5 },
            ]}
          >
            <Text
              style={{
                fontSize: 12.5,
                fontWeight: workspaceTab === t.id ? '800' : '600',
                color: workspaceTab === t.id ? colors.primary : colors.onSurfaceVariant,
              }}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* SUB-TAB 1: SETUP */}
      {workspaceTab === 'SETUP' ? (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }}>
          {/* Cassettes */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                Kasetler / Tepsiler ({activeEnclosure.cassettes.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  const nextSeq = activeEnclosure.cassettes.length + 1;
                  const c: FiberCassette = {
                    cassetteGuid: Crypto.randomUUID(),
                    enclosureGuid: activeEnclosure.enclosureGuid,
                    label: `Kaset ${nextSeq}`,
                    sequenceNo: nextSeq,
                    capacity: 12,
                  };
                  void commitEnclosure({ ...activeEnclosure, cassettes: [...activeEnclosure.cassettes, c] });
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ Kaset (12)</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.cassettes.map((cas) => {
              const used = activeEnclosure.connections.filter((c) => c.cassetteGuid === cas.cassetteGuid).length;
              return (
                <View key={cas.cassetteGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                  <Text style={{ color: colors.onSurface, fontWeight: '700', flex: 1 }}>
                    {cas.label} • {used}/{cas.capacity} slot
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      const nextCap = cas.capacity === 12 ? 24 : 12;
                      void commitEnclosure({
                        ...activeEnclosure,
                        cassettes: activeEnclosure.cassettes.map((x) =>
                          x.cassetteGuid === cas.cassetteGuid ? { ...x, capacity: nextCap } : x,
                        ),
                      });
                    }}
                  >
                    <Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: '700' }}>
                      {cas.capacity === 12 ? '24 Yap' : '12 Yap'}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          {/* Cables */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                Kablolar ({activeEnclosure.cables.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setCblLabel(`Kablo ${activeEnclosure.cables.length + 1}`);
                  setCblDir(activeEnclosure.cables.length === 0 ? 'IN' : 'OUT');
                  setCblPort(null);
                  setAddCableModal(true);
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ Kablo Ekle</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.cables.map((c) => (
              <View key={c.cableGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.onSurface, fontWeight: '700', fontSize: 13 }}>{c.label}</Text>
                  <Text style={{ color: colors.onSurfaceVariant, fontSize: 11 }}>
                    {c.direction} • {c.fiberCount}F ({c.tubesCount}×{c.fibersPerTube}) • {c.colorStandardCode}
                    {c.entryPortId ? ` • Port: ${c.entryPortId}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() =>
                    void commitEnclosure({
                      ...activeEnclosure,
                      cables: activeEnclosure.cables.filter((x) => x.cableGuid !== c.cableGuid),
                    })
                  }
                >
                  <MaterialIcons name="delete-outline" size={18} color={SIGNAL_RED} />
                </TouchableOpacity>
              </View>
            ))}
          </View>

          {/* Splitters */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                Splitterlar (PLC / FBT) ({activeEnclosure.splitters.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setSplLabel(`Splitter ${activeEnclosure.splitters.length + 1}`);
                  setAddSplitterModal(true);
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ Splitter</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.splitters.map((s) => (
              <View key={s.splitterGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                <Text style={{ color: colors.onSurface, fontWeight: '700', flex: 1 }}>
                  {s.label} ({s.tech} {s.ratio})
                </Text>
                <TouchableOpacity
                  onPress={() =>
                    void commitEnclosure({
                      ...activeEnclosure,
                      splitters: activeEnclosure.splitters.filter((x) => x.splitterGuid !== s.splitterGuid),
                    })
                  }
                >
                  <MaterialIcons name="delete-outline" size={18} color={SIGNAL_RED} />
                </TouchableOpacity>
              </View>
            ))}
          </View>

          {/* ODF Port Blocks */}
          <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionTitle, { color: colors.onSurface }]}>
                ODF Port Blokları ({activeEnclosure.odfBlocks.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setOdfLabel(`ODF Raf ${activeEnclosure.odfBlocks.length + 1}`);
                  setAddOdfModal(true);
                }}
                style={[styles.smBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 11.5 }}>+ ODF Blok</Text>
              </TouchableOpacity>
            </View>
            {activeEnclosure.odfBlocks.map((b) => (
              <View key={b.blockGuid} style={[styles.itemRow, { borderColor: colors.outline }]}>
                <Text style={{ color: colors.onSurface, fontWeight: '700', flex: 1 }}>
                  {b.label} • F{b.frameNo}/S{b.shelfNo} • P{b.portStart}-{b.portEnd} ({b.connectorType})
                </Text>
                <TouchableOpacity
                  onPress={() =>
                    void commitEnclosure({
                      ...activeEnclosure,
                      odfBlocks: activeEnclosure.odfBlocks.filter((x) => x.blockGuid !== b.blockGuid),
                    })
                  }
                >
                  <MaterialIcons name="delete-outline" size={18} color={SIGNAL_RED} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        </ScrollView>
      ) : null}

      {/* SUB-TAB 2: SPLICE (PRIMARY SPLIT-RAIL WORKSPACE) */}
      {workspaceTab === 'SPLICE' ? (
        <View style={{ flex: 1 }}>
          {/* Persistent Active Cassette Bar */}
          <View style={[styles.cassetteBar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 8 }}>
              {activeEnclosure.cassettes.map((cas) => {
                const used = activeEnclosure.connections.filter((c) => c.cassetteGuid === cas.cassetteGuid).length;
                const active = cas.cassetteGuid === activeCassetteGuid;
                return (
                  <TouchableOpacity
                    key={cas.cassetteGuid}
                    onPress={() => setActiveCassetteGuid(cas.cassetteGuid)}
                    style={[
                      styles.cassettePill,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceVariant,
                        borderColor: active ? colors.primary : colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? colors.onPrimary : colors.onSurface, fontSize: 11.5, fontWeight: '800' }}>
                      {cas.label} • {used}/{cas.capacity}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 8 }}>
              <TouchableOpacity
                onPress={() => setHideUsed((v) => !v)}
                style={[styles.smChip, { backgroundColor: hideUsed ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
              >
                <Text style={{ color: hideUsed ? colors.onPrimary : colors.onSurface, fontSize: 10.5, fontWeight: '700' }}>
                  {hideUsed ? 'Boşlar' : 'Tümü'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setBulkModal(true)}
                style={[styles.smChip, { backgroundColor: SIGNAL_GREEN, borderColor: SIGNAL_GREEN }]}
              >
                <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>Toplu Ek</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Split-Rail Columns */}
          <View style={styles.splitRailWrap}>
            {renderRailColumn('LEFT', leftGroup, leftRows)}
            {renderRailColumn('RIGHT', rightGroup, rightRows)}
          </View>

          {/* Contextual Bottom Bar: Park Fiber OR Instant Undo Toast */}
          {selectedLeft || selectedRight ? (
            <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: colors.primary }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                {(['SPARE', 'DARK', 'DAMAGED'] as const).map((tag) => (
                  <TouchableOpacity
                    key={tag}
                    onPress={() => setParkTag(tag)}
                    style={[
                      styles.smChip,
                      { backgroundColor: parkTag === tag ? SIGNAL_AMBER : colors.surfaceVariant, borderColor: colors.outline },
                    ]}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: parkTag === tag ? '#111827' : colors.onSurface }}>
                      {tag}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity onPress={() => void handleParkSelected()} style={[styles.primaryPillBtn, { backgroundColor: SIGNAL_AMBER }]}>
                <Text style={{ color: '#111827', fontWeight: '800', fontSize: 11.5 }}>Park Et</Text>
              </TouchableOpacity>
            </View>
          ) : undoToastLabel ? (
            <View style={[styles.contextBar, { backgroundColor: '#111827', borderTopColor: colors.primary }]}>
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', flex: 1 }}>{undoToastLabel}</Text>
              <TouchableOpacity onPress={() => void handleUndo()} style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11.5 }}>GERİ AL</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* SUB-TAB 3: MATRIX & QA */}
      {workspaceTab === 'MATRIX' ? (
        <View style={{ flex: 1 }}>
          <View style={[styles.topHeader, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
            <View style={styles.chipRow}>
              {(['ALL', 'SPLICE', 'PARKED'] as const).map((f) => (
                <TouchableOpacity
                  key={f}
                  onPress={() => setMatrixFilter(f)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: matrixFilter === f ? colors.primary : colors.surfaceVariant,
                      borderColor: matrixFilter === f ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <Text style={{ color: matrixFilter === f ? colors.onPrimary : colors.onSurface, fontSize: 11, fontWeight: '700' }}>
                    {f === 'ALL' ? 'Tümü' : f === 'SPLICE' ? 'Ekler' : 'Park'}
                  </Text>
                </TouchableOpacity>
              ))}
              {activeEnclosure.cassettes.map((c) => (
                <TouchableOpacity
                  key={c.cassetteGuid}
                  onPress={() => setMatrixTrayFilter((prev) => (prev === c.cassetteGuid ? null : c.cassetteGuid))}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: matrixTrayFilter === c.cassetteGuid ? '#8B5CF6' : colors.surfaceVariant,
                      borderColor: colors.outline,
                    },
                  ]}
                >
                  <Text style={{ color: matrixTrayFilter === c.cassetteGuid ? '#fff' : colors.onSurface, fontSize: 11, fontWeight: '700' }}>
                    {c.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{ fontSize: 10.5, color: colors.onSurfaceVariant }}>
              Slot no eklemek için dokunun • Toplu Kasete Taşı / Sil için uzun basın
            </Text>
          </View>

          <FlatList
            data={activeEnclosure.connections.filter((c) => {
              if (matrixFilter !== 'ALL' && c.connType !== matrixFilter) return false;
              if (matrixTrayFilter && c.cassetteGuid !== matrixTrayFilter) return false;
              return true;
            })}
            keyExtractor={(c) => c.connectionGuid}
            contentContainerStyle={{ padding: 10, gap: 6, paddingBottom: 80 }}
            renderItem={({ item }) => {
              const tray = activeEnclosure.cassettes.find((x) => x.cassetteGuid === item.cassetteGuid);
              const isSel = selectedConnGuids.includes(item.connectionGuid);
              return (
                <TouchableOpacity
                  onLongPress={() =>
                    setSelectedConnGuids((prev) =>
                      prev.includes(item.connectionGuid)
                        ? prev.filter((id) => id !== item.connectionGuid)
                        : [...prev, item.connectionGuid],
                    )
                  }
                  onPress={() => {
                    if (selectedConnGuids.length > 0) {
                      setSelectedConnGuids((prev) =>
                        prev.includes(item.connectionGuid)
                          ? prev.filter((id) => id !== item.connectionGuid)
                          : [...prev, item.connectionGuid],
                      );
                    } else {
                      setSlotEditConn(item);
                      setSlotInput(item.slotNumber != null ? String(item.slotNumber) : '');
                    }
                  }}
                  style={[
                    styles.matrixRow,
                    {
                      backgroundColor: isSel ? `${colors.primary}22` : colors.surface,
                      borderColor: isSel ? colors.primary : colors.outline,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.onSurface }}>
                      {describeEndpointShort(item.aKind, item.aRefId, item.aSubIdx, item.aSide)}{' '}
                      {item.connType === 'PARKED'
                        ? `• PARK (${item.parkStatus ?? 'SPARE'})`
                        : item.bKind && item.bRefId && item.bSubIdx != null
                          ? `→ ${describeEndpointShort(item.bKind, item.bRefId, item.bSubIdx, item.bSide)}`
                          : ''}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>
                      {tray?.label ?? 'Kaset'}
                      {item.slotNumber != null ? ` • Slot #${item.slotNumber}` : ' • Slot atanmadı'}
                    </Text>
                  </View>
                  <PillBadge
                    label={item.connType === 'PARKED' ? 'PARK' : 'EK'}
                    color={item.connType === 'PARKED' ? SIGNAL_AMBER : SIGNAL_GREEN}
                  />
                </TouchableOpacity>
              );
            }}
          />

          {selectedConnGuids.length > 0 ? (
            <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: colors.primary }]}>
              <Text style={{ color: colors.onSurface, fontWeight: '800', fontSize: 12, flex: 1 }}>
                {selectedConnGuids.length} seçili
              </Text>
              <TouchableOpacity onPress={() => setMoveTrayModal(true)} style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>Kasete Taşı</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  pushUndo(`${selectedConnGuids.length} bağlantı silindi`, activeEnclosure.connections);
                  const selSet = new Set(selectedConnGuids);
                  void commitEnclosure({
                    ...activeEnclosure,
                    connections: activeEnclosure.connections.filter((c) => !selSet.has(c.connectionGuid)),
                  });
                  setSelectedConnGuids([]);
                }}
                style={[styles.primaryPillBtn, { backgroundColor: SIGNAL_RED }]}
              >
                <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>Sil</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Rail Source Picker Modal */}
      <Modal visible={railPickerSide !== null} transparent animationType="fade" onRequestClose={() => setRailPickerSide(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
              {railPickerSide === 'LEFT' ? 'Sol Ray Kaynağı Seç' : 'Sağ Ray Hedefi Seç'}
            </Text>
            <ScrollView style={{ maxHeight: 320 }}>
              {railGroups.map((g) => (
                <TouchableOpacity
                  key={g.id}
                  onPress={() => {
                    if (railPickerSide === 'LEFT') {
                      setLeftGroupId(g.id);
                      setSelectedLeft(null);
                    } else {
                      setRightGroupId(g.id);
                      setSelectedRight(null);
                    }
                    setRailPickerSide(null);
                  }}
                  style={[styles.itemRow, { borderColor: colors.outline, paddingVertical: 10 }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.onSurface, fontWeight: '800', fontSize: 13 }}>{g.label}</Text>
                    <Text style={{ color: colors.onSurfaceVariant, fontSize: 11 }}>{g.sublabel}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <ActionButton label="Kapat" variant="secondary" onPress={() => setRailPickerSide(null)} />
          </View>
        </View>
      </Modal>

      {/* Add Cable Modal */}
      <Modal visible={addCableModal} transparent animationType="fade" onRequestClose={() => setAddCableModal(false)}>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Yeni Kablo Ekle</Text>
              <TextInput
                value={cblLabel}
                onChangeText={setCblLabel}
                placeholder="Kablo Adı (Örn: Ana Trunk 48F)"
                placeholderTextColor={colors.onSurfaceVariant}
                style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
              />
              <View style={styles.chipRow}>
                {(['IN', 'OUT', 'MIDSPAN'] as const).map((d) => (
                  <TouchableOpacity
                    key={d}
                    onPress={() => setCblDir(d)}
                    style={[
                      styles.filterChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        backgroundColor: cblDir === d ? colors.primary : colors.surfaceVariant,
                        borderColor: colors.outline,
                      },
                    ]}
                  >
                    <Text style={{ color: cblDir === d ? colors.onPrimary : colors.onSurface, fontSize: 11, fontWeight: '800' }}>
                      {d === 'IN' ? 'Giriş (IN)' : d === 'OUT' ? 'Çıkış (OUT)' : 'Mid-Span'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant, marginBottom: 4 }}>Toplam Fiber</Text>
                  <TextInput
                    value={cblFibers}
                    onChangeText={setCblFibers}
                    keyboardType="number-pad"
                    style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, color: colors.onSurfaceVariant, marginBottom: 4 }}>Tüp Başına Fiber</Text>
                  <TextInput
                    value={cblPerTube}
                    onChangeText={setCblPerTube}
                    keyboardType="number-pad"
                    style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
                  />
                </View>
              </View>
              <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Renk Standardı (DB)</Text>
              <View style={styles.chipRow}>
                {fiberColorStandards.map((s) => (
                  <TouchableOpacity
                    key={s.code}
                    onPress={() => setCblStd(s.code)}
                    style={[
                      styles.filterChip,
                      { backgroundColor: cblStd === s.code ? colors.primary : colors.surfaceVariant, borderColor: colors.outline },
                    ]}
                  >
                    <Text style={{ color: cblStd === s.code ? colors.onPrimary : colors.onSurface, fontSize: 11, fontWeight: '700' }}>
                      {s.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Opsiyonel Giriş Portu / Rakor</Text>
              <View style={styles.chipRow}>
                {CLOSURE_GLANDS.map((p) => (
                  <TouchableOpacity
                    key={p}
                    onPress={() => setCblPort((prev) => (prev === p ? null : p))}
                    style={[
                      styles.filterChip,
                      { backgroundColor: cblPort === p ? '#8B5CF6' : colors.surfaceVariant, borderColor: colors.outline },
                    ]}
                  >
                    <Text style={{ color: cblPort === p ? '#fff' : colors.onSurface, fontSize: 10.5, fontWeight: '700' }}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ActionButton label="İptal" variant="secondary" onPress={() => setAddCableModal(false)} />
                </View>
                <View style={{ flex: 1 }}>
                  <ActionButton
                    label="Ekle"
                    onPress={() => {
                      const fc = Math.max(1, Math.min(288, parseInt(cblFibers, 10) || 12));
                      const fpt = Math.max(1, Math.min(24, parseInt(cblPerTube, 10) || 12));
                      const c: FiberCable = {
                        cableGuid: Crypto.randomUUID(),
                        enclosureGuid: activeEnclosure.enclosureGuid,
                        label: cblLabel.trim() || `Kablo ${activeEnclosure.cables.length + 1}`,
                        direction: cblDir,
                        fiberCount: fc,
                        fibersPerTube: fpt,
                        tubesCount: Math.ceil(fc / fpt),
                        colorStandardCode: cblStd,
                        entryPortId: cblPort,
                      };
                      void commitEnclosure({ ...activeEnclosure, cables: [...activeEnclosure.cables, c] });
                      setAddCableModal(false);
                    }}
                  />
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Add Splitter Modal */}
      <Modal visible={addSplitterModal} transparent animationType="fade" onRequestClose={() => setAddSplitterModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Splitter Ekle (PLC / FBT)</Text>
            <TextInput
              value={splLabel}
              onChangeText={setSplLabel}
              placeholder="Splitter Adı"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <View style={styles.chipRow}>
              {(['PLC', 'FBT'] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => {
                    setSplTech(t);
                    setSplRatio(t === 'PLC' ? '1:8' : '10/90');
                  }}
                  style={[
                    styles.filterChip,
                    { flex: 1, alignItems: 'center', backgroundColor: splTech === t ? colors.primary : colors.surfaceVariant, borderColor: colors.outline },
                  ]}
                >
                  <Text style={{ color: splTech === t ? colors.onPrimary : colors.onSurface, fontWeight: '800', fontSize: 12 }}>
                    {t === 'PLC' ? 'PLC (Simetrik)' : 'FBT (Oranlı Tap)'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.chipRow}>
              {(splTech === 'PLC' ? ['1:4', '1:8', '1:16', '1:32'] : ['10/90', '20/80', '30/70', '50/50']).map((r) => (
                <TouchableOpacity
                  key={r}
                  onPress={() => setSplRatio(r)}
                  style={[
                    styles.filterChip,
                    { backgroundColor: splRatio === r ? '#8B5CF6' : colors.surfaceVariant, borderColor: colors.outline },
                  ]}
                >
                  <Text style={{ color: splRatio === r ? '#fff' : colors.onSurface, fontWeight: '700', fontSize: 11.5 }}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ActionButton label="İptal" variant="secondary" onPress={() => setAddSplitterModal(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Ekle"
                  onPress={() => {
                    const s: FiberSplitter = {
                      splitterGuid: Crypto.randomUUID(),
                      enclosureGuid: activeEnclosure.enclosureGuid,
                      cassetteGuid: activeCassetteGuid,
                      label: splLabel.trim() || `Splitter ${activeEnclosure.splitters.length + 1}`,
                      tech: splTech,
                      ratio: splRatio,
                    };
                    void commitEnclosure({ ...activeEnclosure, splitters: [...activeEnclosure.splitters, s] });
                    setAddSplitterModal(false);
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add ODF Block Modal */}
      <Modal visible={addOdfModal} transparent animationType="fade" onRequestClose={() => setAddOdfModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>ODF Port Bloğu Ekle</Text>
            <TextInput
              value={odfLabel}
              onChangeText={setOdfLabel}
              placeholder="Blok Adı"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput value={odfFrame} onChangeText={setOdfFrame} placeholder="Frame" style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              <TextInput value={odfShelf} onChangeText={setOdfShelf} placeholder="Shelf" style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              <TextInput value={odfPortEnd} onChangeText={setOdfPortEnd} keyboardType="number-pad" placeholder="Port" style={[styles.input, { flex: 1, backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
            </View>
            <View style={styles.chipRow}>
              {['SC/APC', 'SC/UPC', 'LC/APC', 'LC/UPC'].map((ct) => (
                <TouchableOpacity
                  key={ct}
                  onPress={() => setOdfConn(ct)}
                  style={[styles.filterChip, { backgroundColor: odfConn === ct ? colors.primary : colors.surfaceVariant, borderColor: colors.outline }]}
                >
                  <Text style={{ color: odfConn === ct ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>{ct}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ActionButton label="İptal" variant="secondary" onPress={() => setAddOdfModal(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Ekle"
                  onPress={() => {
                    const b: FiberOdfBlock = {
                      blockGuid: Crypto.randomUUID(),
                      enclosureGuid: activeEnclosure.enclosureGuid,
                      label: odfLabel.trim() || `ODF Raf ${activeEnclosure.odfBlocks.length + 1}`,
                      frameNo: odfFrame || '1',
                      shelfNo: odfShelf || '1',
                      portStart: 1,
                      portEnd: Math.max(1, Math.min(96, parseInt(odfPortEnd, 10) || 24)),
                      connectorType: odfConn,
                    };
                    void commitEnclosure({ ...activeEnclosure, odfBlocks: [...activeEnclosure.odfBlocks, b] });
                    setAddOdfModal(false);
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Bulk Splice Modal */}
      <Modal visible={bulkModal} transparent animationType="fade" onRequestClose={() => setBulkModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Toplu Ek (Bulk Splice)</Text>
            <Text style={{ fontSize: 11.5, color: colors.onSurfaceVariant }}>
              Sol: {leftGroup?.label ?? '-'} → Sağ: {rightGroup?.label ?? '-'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Sol Başlangıç F#</Text>
                <TextInput value={bulkStartA} onChangeText={setBulkStartA} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Adet</Text>
                <TextInput value={bulkCount} onChangeText={setBulkCount} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: colors.onSurfaceVariant }}>Sağ Başlangıç F#</Text>
                <TextInput value={bulkStartB} onChangeText={setBulkStartB} keyboardType="number-pad" style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]} />
              </View>
            </View>
            <ActionButton label="1–12 Düz Ek (Straight-Through)" onPress={() => void executeBulkSplice(true)} />
            <ActionButton label="Özel Aralık Ekle (Custom Range)" variant="secondary" onPress={() => void executeBulkSplice(false)} />
            <ActionButton label="Kapat" variant="secondary" onPress={() => setBulkModal(false)} />
          </View>
        </View>
      </Modal>

      {/* Mid-Span Window-Cut / Break-Out Modal */}
      <Modal visible={breakoutCable !== null} transparent animationType="fade" onRequestClose={() => setBreakoutCable(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>
              Mid-Span Ayır (Break Out) — {breakoutCable?.label}
            </Text>
            {breakoutCable ? (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {Array.from({ length: breakoutCable.tubesCount }, (_, i) => i + 1).map((t) => (
                    <TouchableOpacity
                      key={t}
                      onPress={() => setBreakoutTubeNo(t)}
                      style={[
                        styles.filterChip,
                        { backgroundColor: breakoutTubeNo === t ? colors.primary : colors.surfaceVariant, borderColor: colors.outline },
                      ]}
                    >
                      <Text style={{ color: breakoutTubeNo === t ? colors.onPrimary : colors.onSurface, fontWeight: '700', fontSize: 11 }}>
                        Tüp {t}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <View style={styles.chipRow}>
                  {Array.from({ length: breakoutCable.fibersPerTube }, (_, i) => (breakoutTubeNo - 1) * breakoutCable.fibersPerTube + i + 1)
                    .filter((f) => f <= breakoutCable.fiberCount)
                    .map((f) => {
                      const active = breakoutSelectedFibers.includes(f);
                      return (
                        <TouchableOpacity
                          key={f}
                          onPress={() =>
                            setBreakoutSelectedFibers((prev) =>
                              prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f],
                            )
                          }
                          style={[
                            styles.filterChip,
                            { backgroundColor: active ? SIGNAL_AMBER : colors.surfaceVariant, borderColor: colors.outline },
                          ]}
                        >
                          <Text style={{ color: active ? '#111827' : colors.onSurface, fontWeight: '800', fontSize: 11 }}>
                            F{String(f).padStart(2, '0')}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                </View>
                <ActionButton
                  label={`Tüp ${breakoutTubeNo} Tamamını Ayır`}
                  variant="secondary"
                  onPress={() => {
                    const start = (breakoutTubeNo - 1) * breakoutCable.fibersPerTube + 1;
                    const end = Math.min(breakoutCable.fiberCount, start + breakoutCable.fibersPerTube - 1);
                    const allInTube = Array.from({ length: end - start + 1 }, (_, i) => start + i);
                    setBreakoutSelectedFibers((prev) => Array.from(new Set([...prev, ...allInTube])));
                  }}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ActionButton label="İptal" variant="secondary" onPress={() => setBreakoutCable(null)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ActionButton
                      label="Uygula"
                      onPress={() => {
                        const others = activeEnclosure.midspanBreakouts.filter((b) => b.cableGuid !== breakoutCable.cableGuid);
                        const next = breakoutSelectedFibers.map((f) => ({
                          cableGuid: breakoutCable.cableGuid,
                          tubeNo: Math.floor((f - 1) / breakoutCable.fibersPerTube) + 1,
                          fiberNo: f,
                        }));
                        void commitEnclosure({ ...activeEnclosure, midspanBreakouts: [...others, ...next] });
                        setBreakoutCable(null);
                      }}
                    />
                  </View>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Bulk Move to Tray Modal */}
      <Modal visible={moveTrayModal} transparent animationType="fade" onRequestClose={() => setMoveTrayModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Hedef Kaset Seç ({selectedConnGuids.length} bağlantı)</Text>
            {activeEnclosure.cassettes.map((cas) => (
              <TouchableOpacity
                key={cas.cassetteGuid}
                onPress={() => {
                  const selSet = new Set(selectedConnGuids);
                  pushUndo(`${selectedConnGuids.length} bağlantı ${cas.label}'e taşındı`, activeEnclosure.connections);
                  void commitEnclosure({
                    ...activeEnclosure,
                    connections: activeEnclosure.connections.map((c) =>
                      selSet.has(c.connectionGuid) ? { ...c, cassetteGuid: cas.cassetteGuid } : c,
                    ),
                  });
                  setSelectedConnGuids([]);
                  setMoveTrayModal(false);
                }}
                style={[styles.itemRow, { borderColor: colors.outline, paddingVertical: 10 }]}
              >
                <Text style={{ color: colors.onSurface, fontWeight: '800' }}>{cas.label} (Kapasite {cas.capacity})</Text>
              </TouchableOpacity>
            ))}
            <ActionButton label="İptal" variant="secondary" onPress={() => setMoveTrayModal(false)} />
          </View>
        </View>
      </Modal>

      {/* Optional Slot Number Modal */}
      <Modal visible={slotEditConn !== null} transparent animationType="fade" onRequestClose={() => setSlotEditConn(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.outline }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Opsiyonel Slot Numarası Ata</Text>
            <TextInput
              value={slotInput}
              onChangeText={setSlotInput}
              keyboardType="number-pad"
              placeholder="1..24 (boş = slot yok)"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.surfaceVariant, borderColor: colors.outline, color: colors.onSurface }]}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <ActionButton label="İptal" variant="secondary" onPress={() => setSlotEditConn(null)} />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Kaydet"
                  onPress={() => {
                    if (!slotEditConn) return;
                    const parsed = parseInt(slotInput.trim(), 10);
                    const nextSlot = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
                    void commitEnclosure({
                      ...activeEnclosure,
                      connections: activeEnclosure.connections.map((c) =>
                        c.connectionGuid === slotEditConn.connectionGuid ? { ...c, slotNumber: nextSlot } : c,
                      ),
                    });
                    setSlotEditConn(null);
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  topHeader: { padding: 10, borderBottomWidth: 1, gap: 8 },
  searchInput: { flex: 1, height: 40, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 13 },
  primaryPillBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, height: 38, borderRadius: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  smChip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  smBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  emptyBox: { borderRadius: 16, borderWidth: 1, padding: 24, alignItems: 'center', gap: 10, marginTop: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '800' },
  emptySub: { fontSize: 12.5, textAlign: 'center' },
  encCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 6 },
  encTitle: { fontSize: 14.5, fontWeight: '800' },
  wsHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1 },
  iconBtn: { padding: 6 },
  subTabBar: { flexDirection: 'row', borderBottomWidth: 1 },
  subTabBtn: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  sectionCard: { borderRadius: 14, borderWidth: 1, padding: 12, gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 13.5, fontWeight: '800' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  cassetteBar: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 1, gap: 6 },
  cassettePill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  splitRailWrap: { flex: 1, flexDirection: 'row', gap: 4, padding: 4 },
  railCol: { flex: 1, borderRadius: 12, borderWidth: 1, overflow: 'hidden' },
  railHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 7, borderBottomWidth: 1 },
  midspanBanner: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1 },
  tubeHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  tubeDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1 },
  fiberRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: 9, paddingRight: 6, overflow: 'hidden', gap: 6 },
  tubeAccentBar: { width: 6, alignSelf: 'stretch', borderRightWidth: StyleSheet.hairlineWidth },
  fiberPill: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, borderWidth: 1, position: 'relative', overflow: 'hidden', minWidth: 58, alignItems: 'center' },
  stripeLine: { position: 'absolute', left: 0, right: 0, top: '48%', height: 2.5, opacity: 0.65 },
  fiberPillText: { fontSize: 11.5, fontWeight: '900', fontFamily: 'monospace' },
  contextBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: 2 },
  matrixRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 11, borderWidth: 1, padding: 10 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 18 },
  modalCard: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 10 },
  modalTitle: { fontSize: 15.5, fontWeight: '800' },
  input: { height: 42, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 13.5 },
});

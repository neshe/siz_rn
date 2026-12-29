import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useTheme } from '../theme/ThemeContext';
import {
  FiberColorStandard,
  FiberEnclosureBundle,
  resolveFiberColor,
} from '../types/fiber';

const WebViewCompat = WebView as unknown as React.ComponentType<any>;

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==================== 1. STIL B VISUAL ODF CABINET SVG ====================

interface OdfCabinetSvgViewProps {
  enclosure: FiberEnclosureBundle;
  height?: number;
  fullScreen?: boolean;
  onSelectShelf?: (blockGuid: string) => void;
  onSelectCable?: (cableGuid: string) => void;
  onSelectSplitter?: (splitterGuid: string) => void;
  onSelectEmptyU?: (u: number) => void;
}

export const OdfCabinetSvgView: React.FC<OdfCabinetSvgViewProps> = ({
  enclosure,
  height = 310,
  fullScreen = false,
  onSelectShelf,
  onSelectCable,
  onSelectSplitter,
  onSelectEmptyU,
}) => {
  const { colors, isDark } = useTheme();

  const html = useMemo(() => {
    const maxU = enclosure.rackHeightU ?? 42;
    const sorted = [...enclosure.odfBlocks].sort((a, b) => (a.startU ?? 9999) - (b.startU ?? 9999));
    const highestUsedU = sorted.reduce((m, b) => Math.max(m, b.endU ?? 0), 0);
    const showU = Math.min(maxU, Math.max(10, highestUsedU + 3, 12));

    const rowH = 34;
    const topPad = fullScreen ? 68 : 30;
    const rackX = 165;
    const rackW = 300;
    const splitterBayH = enclosure.splitters.length > 0 ? 54 : 0;
    const svgW = 640;
    const svgH = topPad + showU * rowH + splitterBayH + (fullScreen ? 96 : 34);

    const textCol = isDark ? '#F1F5F9' : '#0F172A';
    const subCol = isDark ? '#94A3B8' : '#475569';
    const frameFill = isDark ? 'rgba(30,41,59,0.55)' : 'rgba(241,245,249,0.85)';
    const frameStroke = isDark ? '#475569' : '#94A3B8';

    const byStart = new Map<number, typeof sorted[number]>();
    const occupied = new Set<number>();
    for (const s of sorted) {
      const su = s.startU ?? 1;
      const eu = s.endU ?? su;
      byStart.set(su, s);
      for (let u = su; u <= eu; u++) occupied.add(u);
    }

    const typePalette: Record<string, { stroke: string; fill: string; badge: string; bText: string }> = {
      OFEB: { stroke: '#F59E0B', fill: 'rgba(245,158,11,0.16)', badge: '#F59E0B', bText: '#0F172A' },
      OFBB: { stroke: '#0EA5E9', fill: 'rgba(14,165,233,0.16)', badge: '#0EA5E9', bText: '#FFFFFF' },
      OFSB: { stroke: '#8B5CF6', fill: 'rgba(139,92,246,0.18)', badge: '#8B5CF6', bText: '#FFFFFF' },
      OTHER: { stroke: '#10B981', fill: 'rgba(16,185,129,0.16)', badge: '#10B981', bText: '#FFFFFF' },
    };

    const shelfCenterY = new Map<string, number>();
    let body = `
      <defs>
        <marker id="arrIn" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="#10B981"/></marker>
        <marker id="arrOut" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="#38BDF8"/></marker>
        <marker id="arrPatch" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="#A78BFA"/></marker>
      </defs>
      <text x="78" y="${topPad - 12}" text-anchor="middle" font-size="11" font-weight="800" fill="#10B981">GİRİŞ (IN)</text>
      <text x="${rackX + rackW / 2}" y="${topPad - 12}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${textCol}">${esc(enclosure.code)} (${maxU}U)</text>
      <text x="558" y="${topPad - 12}" text-anchor="middle" font-size="11" font-weight="800" fill="#38BDF8">ÇIKIŞ / PATCH</text>
      <rect x="${rackX - 8}" y="${topPad - 6}" width="${rackW + 16}" height="${showU * rowH + splitterBayH + 12}" rx="10" fill="${frameFill}" stroke="${frameStroke}" stroke-width="1.8"/>
    `;

    for (let u = 1; u <= showU; u++) {
      const y = topPad + (u - 1) * rowH;
      if (byStart.has(u)) {
        const s = byStart.get(u)!;
        const su = s.startU ?? u;
        const eu = Math.min(s.endU ?? su, showU);
        const span = Math.max(1, eu - su + 1);
        const h = span * rowH - 4;
        const stCode = (s.shelfType || 'OFSB').toUpperCase();
        const pal = typePalette[stCode] ?? typePalette.OFSB;
        shelfCenterY.set(s.blockGuid, y + h / 2);

        const portCnt = s.portEnd > 0 && s.portStart > 0 ? s.portEnd - s.portStart + 1 : 0;
        const rafCassettes = enclosure.cassettes.filter((c) => c.odfBlockGuid === s.blockGuid);
        const usedPorts = enclosure.connections.filter(
          (c) => (c.aKind === 'ODF_PORT' && c.aRefId === s.blockGuid) || (c.bKind === 'ODF_PORT' && c.bRefId === s.blockGuid),
        ).length;

        body += `<g class="hit" onclick="send('SELECT_SHELF','${esc(s.blockGuid)}')">`;
        body += `
          <rect x="${rackX}" y="${y + 2}" width="${rackW}" height="${h}" rx="7" fill="${pal.fill}" stroke="${pal.stroke}" stroke-width="1.8"/>
          <text x="${rackX + 8}" y="${y + 17}" font-size="10.5" font-weight="800" fill="${subCol}">U${su}${span > 1 ? '–' + eu : ''}</text>
          <rect x="${rackX + 44}" y="${y + 6}" width="40" height="15" rx="3.5" fill="${pal.badge}"/>
          <text x="${rackX + 64}" y="${y + 17}" text-anchor="middle" font-size="9.5" font-weight="900" fill="${pal.bText}">${esc(stCode)}</text>
          <text x="${rackX + 90}" y="${y + 17}" font-size="11" font-weight="800" fill="${textCol}">${esc(s.label)}</text>
          <text x="${rackX + rackW - 8}" y="${y + 17}" text-anchor="end" font-size="10" font-weight="700" fill="${subCol}">${portCnt > 0 ? `${portCnt}P` : ''}${portCnt > 0 && rafCassettes.length > 0 ? ' • ' : ''}${rafCassettes.length > 0 ? `${rafCassettes.length}K` : ''}</text>
        `;

        if (portCnt > 0 && h >= 30) {
          const dots = Math.min(14, portCnt);
          for (let i = 0; i < dots; i++) {
            const px = rackX + 10 + i * 18;
            const lit = i < usedPorts;
            body += `<rect x="${px}" y="${y + 23}" width="11" height="8" rx="2" fill="${lit ? '#38BDF8' : 'rgba(148,163,184,0.25)'}" stroke="${lit ? '#0284C7' : 'rgba(148,163,184,0.55)'}" stroke-width="1"/>`;
          }
        }
        if (rafCassettes.length > 0 && h >= 44) {
          const ty = portCnt > 0 ? y + 37 : y + 26;
          const cnt = Math.min(4, rafCassettes.length);
          const tw = (rackW - 20 - (cnt - 1) * 5) / cnt;
          for (let t = 0; t < cnt; t++) {
            body += `<rect x="${rackX + 10 + t * (tw + 5)}" y="${ty}" width="${tw}" height="8" rx="3" fill="rgba(245,158,11,0.55)" stroke="#F59E0B" stroke-width="1"/>`;
          }
        }
        body += `</g>`;
      } else if (!occupied.has(u)) {
        body += `
          <g class="hit" onclick="send('SELECT_EMPTY_U','${u}')">
            <rect x="${rackX}" y="${y + 2}" width="${rackW}" height="${rowH - 5}" rx="5" fill="transparent" stroke="rgba(148,163,184,0.34)" stroke-dasharray="4 3"/>
            <text x="${rackX + 8}" y="${y + 20}" font-size="10.5" fill="${subCol}">U${u}</text>
            <text x="${rackX + rackW / 2}" y="${y + 20}" text-anchor="middle" font-size="10.5" fill="rgba(148,163,184,0.6)">+ Boş Yuva (Raf Ekle)</text>
          </g>
        `;
      }
    }

    // Splitter Bay inside bottom of cabinet (directly touch-editable)
    if (enclosure.splitters.length > 0) {
      const bayY = topPad + showU * rowH + 6;
      body += `
        <rect x="${rackX}" y="${bayY}" width="${rackW}" height="44" rx="7" fill="rgba(14,165,233,0.08)" stroke="rgba(14,165,233,0.45)" stroke-dasharray="3 3"/>
        <text x="${rackX + 8}" y="${bayY + 14}" font-size="10" font-weight="800" fill="#0EA5E9">Optik Splitter Yuvası (${enclosure.splitters.length})</text>
      `;
      const maxShown = Math.min(3, enclosure.splitters.length);
      const spW = (rackW - 16 - (maxShown - 1) * 6) / maxShown;
      for (let i = 0; i < maxShown; i++) {
        const sp = enclosure.splitters[i];
        const sx = rackX + 8 + i * (spW + 6);
        body += `
          <g class="hit" onclick="send('SELECT_SPLITTER','${esc(sp.splitterGuid)}')">
            <rect x="${sx}" y="${bayY + 19}" width="${spW}" height="20" rx="5" fill="#0284C7"/>
            <text x="${sx + spW / 2}" y="${bayY + 32}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#FFFFFF">${esc(sp.label)} (${esc(sp.ratio)})</text>
          </g>
        `;
      }
    }

    // Explicit SVG Cable-to-Shelf Arrows (directly touch-editable)
    let inIdx = 0;
    let outIdx = 0;
    const defaultShelfY = sorted.length > 0 ? (shelfCenterY.get(sorted[0].blockGuid) ?? topPad + 20) : topPad + 20;

    for (const c of enclosure.cables) {
      const targetY = (c.targetOdfBlockGuid && shelfCenterY.get(c.targetOdfBlockGuid)) || defaultShelfY;
      if (c.direction === 'IN' || c.direction === 'MIDSPAN') {
        const cy = topPad + 24 + inIdx * 52;
        inIdx++;
        body += `
          <g class="hit" onclick="send('SELECT_CABLE','${esc(c.cableGuid)}')">
            <rect x="6" y="${cy - 16}" width="118" height="32" rx="7" fill="rgba(16,185,129,0.16)" stroke="#10B981" stroke-width="1.6"/>
            <text x="65" y="${cy - 1}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#10B981">${esc(c.label)}</text>
            <text x="65" y="${cy + 11}" text-anchor="middle" font-size="9.5" fill="${subCol}">${c.fiberCount}F • ${c.direction}</text>
            <path d="M 124 ${cy} C 144 ${cy}, 144 ${targetY}, ${rackX - 3} ${targetY}" fill="none" stroke="#10B981" stroke-width="2.2" marker-end="url(#arrIn)"/>
          </g>
        `;
      } else {
        const cy = topPad + 24 + outIdx * 52;
        outIdx++;
        body += `
          <g class="hit" onclick="send('SELECT_CABLE','${esc(c.cableGuid)}')">
            <path d="M ${rackX + rackW} ${targetY} C ${rackX + rackW + 24} ${targetY}, ${rackX + rackW + 24} ${cy}, 512 ${cy}" fill="none" stroke="#38BDF8" stroke-width="2.2" marker-end="url(#arrOut)"/>
            <rect x="516" y="${cy - 16}" width="118" height="32" rx="7" fill="rgba(56,189,248,0.16)" stroke="#38BDF8" stroke-width="1.6"/>
            <text x="575" y="${cy - 1}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#38BDF8">${esc(c.label)}</text>
            <text x="575" y="${cy + 11}" text-anchor="middle" font-size="9.5" fill="${subCol}">${c.fiberCount}F • OUT</text>
          </g>
        `;
      }
    }

    // Inter-shelf Patch Cord Arcs
    const patchCounts = new Map<string, number>();
    for (const con of enclosure.connections) {
      if (con.connType === 'PATCH' && con.aKind === 'ODF_PORT' && con.bKind === 'ODF_PORT' && con.bRefId && con.aRefId !== con.bRefId) {
        const pairKey = [con.aRefId, con.bRefId].sort().join('|');
        patchCounts.set(pairKey, (patchCounts.get(pairKey) ?? 0) + 1);
      }
    }
    patchCounts.forEach((cnt, key) => {
      const [idA, idB] = key.split('|');
      const y1 = shelfCenterY.get(idA);
      const y2 = shelfCenterY.get(idB);
      if (y1 != null && y2 != null) {
        const x = rackX + rackW + 2;
        body += `
          <path d="M ${x} ${y1 + 5} C ${x + 42} ${y1 + 5}, ${x + 42} ${y2 - 5}, ${x + 2} ${y2 - 5}" fill="none" stroke="#A78BFA" stroke-width="2.4" stroke-dasharray="5 3" marker-end="url(#arrPatch)"/>
          <text x="${x + 36}" y="${(y1 + y2) / 2 + 4}" font-size="9.5" font-weight="800" fill="#A78BFA">${cnt}× Patch</text>
        `;
      }
    });

    if (maxU > showU) {
      body += `<text x="${rackX + rackW / 2}" y="${topPad + showU * rowH + splitterBayH + 22}" text-anchor="middle" font-size="10.5" fill="${subCol}">... U${showU + 1}–U${maxU} (${maxU - showU} boş U daha) ...</text>`;
    }

    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=3"/>
      <style>
        html,body{margin:0;padding:0;background:transparent;overflow:auto;-webkit-tap-highlight-color:transparent;}
        svg{display:block;width:100%;height:auto;}
        .hit{cursor:pointer;}
        .hit:active{opacity:0.7;}
      </style>
      </head><body>
        <svg viewBox="0 0 ${svgW} ${svgH}" style="font-family:system-ui,-apple-system,sans-serif">${body}</svg>
        <script>
          function send(type, id) {
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: type, id: id }));
            }
          }
        </script>
      </body></html>`;
  }, [enclosure, isDark, fullScreen]);

  const handleMessage = (event: any) => {
    try {
      const msg = JSON.parse(event?.nativeEvent?.data || '{}');
      if (msg.type === 'SELECT_SHELF' && msg.id && onSelectShelf) onSelectShelf(String(msg.id));
      else if (msg.type === 'SELECT_CABLE' && msg.id && onSelectCable) onSelectCable(String(msg.id));
      else if (msg.type === 'SELECT_SPLITTER' && msg.id && onSelectSplitter) onSelectSplitter(String(msg.id));
      else if (msg.type === 'SELECT_EMPTY_U' && msg.id && onSelectEmptyU) {
        const u = parseInt(String(msg.id), 10);
        if (Number.isFinite(u) && u >= 1) onSelectEmptyU(u);
      }
    } catch {
      // Ignore malformed messages
    }
  };

  return (
    <View
      style={
        fullScreen
          ? { flex: 1, backgroundColor: colors.background }
          : [styles.svgCard, { height, backgroundColor: colors.surface, borderColor: colors.outline }]
      }
    >
      <WebViewCompat
        originWhitelist={['*']}
        source={{ html }}
        onMessage={handleMessage}
        style={{ flex: 1, backgroundColor: 'transparent' }}
        scrollEnabled
        nestedScrollEnabled
      />
    </View>
  );
};

// ==================== 2. 3-MODE SPLICE.ME INTERACTIVE SCHEMATIC ====================

type SchematicViewMode = 'V1' | 'V2' | 'V3';
type SchematicConnFilter = 'ALL' | 'SPLICE' | 'PATCH' | 'PARKED';

interface FiberSchematicViewProps {
  enclosure: FiberEnclosureBundle;
  fiberColorStandards: FiberColorStandard[];
}

export const FiberSchematicView: React.FC<FiberSchematicViewProps> = ({
  enclosure,
  fiberColorStandards,
}) => {
  const { colors, isDark } = useTheme();
  const [viewMode, setViewMode] = useState<SchematicViewMode>('V2');
  const [cableFilter, setCableFilter] = useState<string>('ALL');
  const [shelfFilter, setShelfFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<SchematicConnFilter>('ALL');

  const html = useMemo(() => {
    const textCol = isDark ? '#F1F5F9' : '#0F172A';
    const subCol = isDark ? '#94A3B8' : '#475569';
    const bgBox = isDark ? 'rgba(30,41,59,0.65)' : 'rgba(248,250,252,0.95)';
    const borderCol = isDark ? '#475569' : '#CBD5E1';

    const cableById = new Map(enclosure.cables.map((c) => [c.cableGuid, c]));
    const rafById = new Map(enclosure.odfBlocks.map((b) => [b.blockGuid, b]));
    const casById = new Map(enclosure.cassettes.map((c) => [c.cassetteGuid, c]));
    const splById = new Map(enclosure.splitters.map((s) => [s.splitterGuid, s]));

    const filtered = enclosure.connections.filter((con) => {
      if (typeFilter !== 'ALL' && con.connType !== typeFilter) return false;
      if (cableFilter !== 'ALL') {
        const matchA = con.aKind === 'CABLE_FIBER' && con.aRefId === cableFilter;
        const matchB = con.bKind === 'CABLE_FIBER' && con.bRefId === cableFilter;
        if (!matchA && !matchB) return false;
      }
      if (shelfFilter !== 'ALL') {
        const cas = con.cassetteGuid ? casById.get(con.cassetteGuid) : null;
        const matchCas = cas?.cassetteGuid === shelfFilter || cas?.odfBlockGuid === shelfFilter;
        const matchPortA = con.aKind === 'ODF_PORT' && con.aRefId === shelfFilter;
        const matchPortB = con.bKind === 'ODF_PORT' && con.bRefId === shelfFilter;
        if (!matchCas && !matchPortA && !matchPortB) return false;
      }
      return true;
    });

    const epShort = (kind: string, refId: string, subIdx: number, side?: string | null) => {
      if (kind === 'CABLE_FIBER') {
        const c = cableById.get(refId);
        const fpt = Math.max(1, c?.fibersPerTube || 12);
        const fc = c ? resolveFiberColor(fiberColorStandards, c.colorStandardCode, ((subIdx - 1) % fpt) + 1) : null;
        return {
          title: `${c?.label ?? 'Kablo'}`,
          badge: `F${String(subIdx).padStart(2, '0')} ${fc?.shortCode ?? ''}`.trim(),
          color: fc?.hexColor ?? '#2563EB',
          text: fc?.textColor ?? '#FFFFFF',
          code: fc?.shortCode ?? '',
        };
      }
      if (kind === 'ODF_PORT') {
        const b = rafById.get(refId);
        const sideTag = side === 'FRONT' ? ' [ÖN]' : side === 'REAR' ? ' [ARKA]' : '';
        return {
          title: `${b?.label ?? 'ODF'}`,
          badge: `P${String(subIdx).padStart(2, '0')}${sideTag}`,
          color: side === 'FRONT' ? '#0EA5E9' : '#8B5CF6',
          text: '#FFFFFF',
          code: 'ODF',
        };
      }
      const s = splById.get(refId);
      return {
        title: `${s?.label ?? 'Splitter'}`,
        badge: kind === 'SPLITTER_IN' ? 'IN' : `B${subIdx}`,
        color: '#A855F7',
        text: '#FFFFFF',
        code: 'SPL',
      };
    };

    if (filtered.length === 0) {
      return `<!DOCTYPE html><html><body style="font-family:system-ui;color:${subCol};text-align:center;padding:36px;font-size:13px;">Seçili filtrelere uygun fiber bağlantısı yok.</body></html>`;
    }

    let svgMarkup = '';

    if (viewMode === 'V1') {
      // VIEW 1: High-Level Cable/Source -> Shelf/Cassette -> Target
      const leftNodes = [...new Set(filtered.map((c) => epShort(c.aKind, c.aRefId, c.aSubIdx, c.aSide).title))];
      const midNodes = [
        ...new Set(
          filtered.map((c) => {
            if (c.connType === 'PATCH') return 'Ön Patch Cord (U-Link)';
            const cas = c.cassetteGuid ? casById.get(c.cassetteGuid) : null;
            const raf = cas?.odfBlockGuid ? rafById.get(cas.odfBlockGuid) : null;
            return raf ? `${raf.label} • ${cas?.label ?? ''}` : cas?.label ?? 'Kaset';
          }),
        ),
      ];
      const rightNodes = [
        ...new Set(
          filtered.map((c) =>
            c.connType === 'PARKED'
              ? `PARK (${c.parkStatus ?? 'SPARE'})`
              : c.bKind && c.bRefId && c.bSubIdx != null
                ? epShort(c.bKind, c.bRefId, c.bSubIdx, c.bSide).title
                : '-',
          ),
        ),
      ];
      const h = Math.max(leftNodes.length, midNodes.length, rightNodes.length) * 68 + 56;
      const pL: Record<string, number> = {};
      const pM: Record<string, number> = {};
      const pR: Record<string, number> = {};
      let inner = `
        <text x="110" y="20" text-anchor="middle" font-size="11.5" font-weight="800" fill="#10B981">KAYNAK (GİRİŞ)</text>
        <text x="380" y="20" text-anchor="middle" font-size="11.5" font-weight="800" fill="#8B5CF6">RAF / KASET / PATCH</text>
        <text x="650" y="20" text-anchor="middle" font-size="11.5" font-weight="800" fill="#38BDF8">HEDEF (ÇIKIŞ)</text>`;
      leftNodes.forEach((n, i) => {
        const y = 38 + i * 68;
        pL[n] = y + 22;
        inner += `<rect x="18" y="${y}" width="184" height="44" rx="9" fill="rgba(16,185,129,0.14)" stroke="#10B981" stroke-width="1.6"/>
          <text x="110" y="${y + 26}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${textCol}">${esc(n)}</text>`;
      });
      midNodes.forEach((n, i) => {
        const y = 38 + i * 68;
        pM[n] = y + 22;
        inner += `<rect x="280" y="${y}" width="200" height="44" rx="9" fill="rgba(139,92,246,0.14)" stroke="#8B5CF6" stroke-width="1.6"/>
          <text x="380" y="${y + 26}" text-anchor="middle" font-size="11" font-weight="800" fill="${textCol}">${esc(n)}</text>`;
      });
      rightNodes.forEach((n, i) => {
        const y = 38 + i * 68;
        pR[n] = y + 22;
        inner += `<rect x="558" y="${y}" width="184" height="44" rx="9" fill="rgba(56,189,248,0.14)" stroke="#38BDF8" stroke-width="1.6"/>
          <text x="650" y="${y + 26}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${textCol}">${esc(n)}</text>`;
      });
      const cntA: Record<string, number> = {};
      const cntB: Record<string, number> = {};
      filtered.forEach((c) => {
        const l = epShort(c.aKind, c.aRefId, c.aSubIdx, c.aSide).title;
        const cas = c.cassetteGuid ? casById.get(c.cassetteGuid) : null;
        const raf = cas?.odfBlockGuid ? rafById.get(cas.odfBlockGuid) : null;
        const m = c.connType === 'PATCH' ? 'Ön Patch Cord (U-Link)' : raf ? `${raf.label} • ${cas?.label ?? ''}` : cas?.label ?? 'Kaset';
        const r =
          c.connType === 'PARKED'
            ? `PARK (${c.parkStatus ?? 'SPARE'})`
            : c.bKind && c.bRefId && c.bSubIdx != null
              ? epShort(c.bKind, c.bRefId, c.bSubIdx, c.bSide).title
              : '-';
        cntA[`${l}|${m}`] = (cntA[`${l}|${m}`] || 0) + 1;
        cntB[`${m}|${r}`] = (cntB[`${m}|${r}`] || 0) + 1;
      });
      Object.entries(cntA).forEach(([k, cnt]) => {
        const [a, b] = k.split('|');
        const y1 = pL[a], y2 = pM[b];
        inner += `<path d="M 202 ${y1} C 241 ${y1}, 241 ${y2}, 280 ${y2}" fill="none" stroke="#10B981" stroke-width="${Math.min(6, 1.5 + cnt)}" opacity="0.85"/>
          <text x="241" y="${(y1 + y2) / 2 - 4}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#10B981">${cnt}F</text>`;
      });
      Object.entries(cntB).forEach(([k, cnt]) => {
        const [a, b] = k.split('|');
        const y1 = pM[a], y2 = pR[b];
        inner += `<path d="M 480 ${y1} C 519 ${y1}, 519 ${y2}, 558 ${y2}" fill="none" stroke="#38BDF8" stroke-width="${Math.min(6, 1.5 + cnt)}" opacity="0.85"/>
          <text x="519" y="${(y1 + y2) / 2 - 4}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#38BDF8">${cnt}F</text>`;
      });
      svgMarkup = `<svg viewBox="0 0 760 ${h}" style="width:100%;min-width:640px;height:auto;font-family:system-ui,sans-serif">${inner}</svg>`;
    } else if (viewMode === 'V2') {
      // VIEW 2: splice.me Full Schematic (Left Grouped Cables/Buffers/Fibers -> Routed Colored Lines + U-Link Badges -> Right Grouped Targets)
      const rowH = 22;
      const leftGroups = new Map<string, Array<{ con: typeof filtered[number]; ep: ReturnType<typeof epShort> }>>();
      const rightGroups = new Map<string, Array<{ con: typeof filtered[number]; ep: ReturnType<typeof epShort> }>>();
      filtered.forEach((con) => {
        const aEp = epShort(con.aKind, con.aRefId, con.aSubIdx, con.aSide);
        const lArr = leftGroups.get(aEp.title) ?? [];
        lArr.push({ con, ep: aEp });
        leftGroups.set(aEp.title, lArr);

        const bEp =
          con.connType === 'PARKED'
            ? { title: 'PARK', badge: con.parkStatus ?? 'SPARE', color: '#F59E0B', text: '#0F172A', code: 'PARK' }
            : con.bKind && con.bRefId && con.bSubIdx != null
              ? epShort(con.bKind, con.bRefId, con.bSubIdx, con.bSide)
              : { title: '-', badge: '-', color: '#64748B', text: '#FFFFFF', code: '' };
        const rArr = rightGroups.get(bEp.title) ?? [];
        rArr.push({ con, ep: bEp });
        rightGroups.set(bEp.title, rArr);
      });

      const leftPos: Record<string, { x: number; y: number }> = {};
      const rightPos: Record<string, { x: number; y: number }> = {};
      let ly = 36, ry = 36;
      let blocks = '';

      leftGroups.forEach((items, title) => {
        const bh = 22 + items.length * rowH;
        blocks += `<rect x="26" y="${ly}" width="194" height="${bh}" rx="5" fill="${bgBox}" stroke="${borderCol}" stroke-width="1.4"/>
          <text x="123" y="${ly + 15}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#10B981">${esc(title)}</text>`;
        items.forEach(({ con, ep }, idx) => {
          const fy = ly + 22 + idx * rowH;
          leftPos[con.connectionGuid] = { x: 220, y: fy + rowH / 2 };
          const stroke = ep.code === 'BK' ? '#CBD5E1' : ep.code === 'WH' ? '#475569' : borderCol;
          blocks += `<rect x="30" y="${fy + 1}" width="186" height="${rowH - 2}" rx="3" fill="${ep.color}" stroke="${stroke}" stroke-width="${ep.code === 'BK' || ep.code === 'WH' ? 1.8 : 1}"/>
            <text x="123" y="${fy + 14.5}" text-anchor="middle" font-size="10.5" font-weight="900" fill="${ep.text}">${esc(ep.badge)}</text>`;
        });
        ly += bh + 16;
      });

      const rx = 540;
      rightGroups.forEach((items, title) => {
        const bh = 22 + items.length * rowH;
        blocks += `<rect x="${rx}" y="${ry}" width="194" height="${bh}" rx="5" fill="${bgBox}" stroke="${borderCol}" stroke-width="1.4"/>
          <text x="${rx + 97}" y="${ry + 15}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#38BDF8">${esc(title)}</text>`;
        items.forEach(({ con, ep }, idx) => {
          const fy = ry + 22 + idx * rowH;
          rightPos[con.connectionGuid] = { x: rx, y: fy + rowH / 2 };
          const stroke = ep.code === 'BK' ? '#CBD5E1' : ep.code === 'WH' ? '#475569' : borderCol;
          blocks += `<rect x="${rx + 4}" y="${fy + 1}" width="186" height="${rowH - 2}" rx="3" fill="${ep.color}" stroke="${stroke}" stroke-width="${ep.code === 'BK' || ep.code === 'WH' ? 1.8 : 1}"/>
            <text x="${rx + 97}" y="${fy + 14.5}" text-anchor="middle" font-size="10.5" font-weight="900" fill="${ep.text}">${esc(ep.badge)}</text>`;
        });
        ry += bh + 16;
      });

      let lines = '';
      filtered.forEach((con, idx) => {
        const a = leftPos[con.connectionGuid];
        const b = rightPos[con.connectionGuid];
        if (!a || !b) return;
        const aEp = epShort(con.aKind, con.aRefId, con.aSubIdx, con.aSide);
        const isBk = aEp.code === 'BK';
        const isWh = aEp.code === 'WH';
        const halo = isBk ? '#CBD5E1' : isWh ? '#475569' : null;
        const stroke = con.connType === 'PATCH' ? '#38BDF8' : con.connType === 'PARKED' ? '#F59E0B' : isWh ? '#FFFFFF' : aEp.color;
        const midX = 290 + (idx % 6) * 32;
        const d = `M ${a.x} ${a.y} L ${midX} ${a.y} L ${midX + 28} ${b.y} L ${b.x} ${b.y}`;
        lines += `<g class="cl" data-id="${con.connectionGuid}" onclick="toggleTrace('${con.connectionGuid}')">`;
        if (halo) lines += `<path d="${d}" fill="none" stroke="${halo}" stroke-width="4.4"/>`;
        lines += `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2.2" ${con.connType === 'PATCH' ? 'stroke-dasharray="5 3"' : ''}/>`;
        lines += `<circle cx="${midX + 14}" cy="${(a.y + b.y) / 2}" r="3.2" fill="${stroke}" stroke="${halo || '#fff'}" stroke-width="1"/></g>`;
      });

      const totalH = Math.max(ly, ry, 180) + 16;
      svgMarkup = `<svg viewBox="0 0 760 ${totalH}" style="width:100%;min-width:660px;height:auto;font-family:system-ui,sans-serif">
        <text x="123" y="20" text-anchor="middle" font-size="11.5" font-weight="800" fill="#10B981">GİRİŞ (KABLO • PORT • SPLITTER)</text>
        <text x="380" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#8B5CF6">EK / U-LINK / PATCH (Tıkla → İzle)</text>
        <text x="637" y="20" text-anchor="middle" font-size="11.5" font-weight="800" fill="#38BDF8">ÇIKIŞ / HEDEF</text>
        ${lines}${blocks}
      </svg>`;
    } else {
      // VIEW 3: Middle Cassette / Patch Panel Focus
      const rowH = 30;
      const totalH = Math.max(180, 56 + filtered.length * rowH + 16);
      let inner = `
        <text x="108" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#10B981">SOL (GİRİŞ)</text>
        <text x="380" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#8B5CF6">ORTA KASET / PATCH PANEL</text>
        <text x="652" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#38BDF8">SAĞ (ÇIKIŞ)</text>
        <rect x="268" y="34" width="224" height="${filtered.length * rowH + 14}" rx="10" fill="rgba(139,92,246,0.10)" stroke="#8B5CF6" stroke-width="1.8"/>`;

      filtered.forEach((con, i) => {
        const y = 44 + i * rowH;
        const aEp = epShort(con.aKind, con.aRefId, con.aSubIdx, con.aSide);
        const bEp =
          con.connType === 'PARKED'
            ? { title: 'PARK', badge: con.parkStatus ?? 'SPARE', color: '#F59E0B', text: '#0F172A', code: 'PARK' }
            : con.bKind && con.bRefId && con.bSubIdx != null
              ? epShort(con.bKind, con.bRefId, con.bSubIdx, con.bSide)
              : { title: '-', badge: '-', color: '#64748B', text: '#FFFFFF', code: '' };
        const cas = con.cassetteGuid ? casById.get(con.cassetteGuid) : null;
        const raf = cas?.odfBlockGuid ? rafById.get(cas.odfBlockGuid) : null;
        const midLabel =
          con.connType === 'PATCH'
            ? 'PATCH CORD (ÖN)'
            : `${raf ? raf.label + ' • ' : ''}${cas?.label ?? 'Kaset'}${con.slotNumber ? ' #' + con.slotNumber : ''}`;
        const strokeA = aEp.code === 'WH' ? '#64748B' : aEp.color;
        const strokeB = con.connType === 'PATCH' ? '#38BDF8' : bEp.code === 'WH' ? '#64748B' : bEp.color;

        inner += `<g class="cl" data-id="${con.connectionGuid}" onclick="toggleTrace('${con.connectionGuid}')">
          <rect x="14" y="${y}" width="188" height="23" rx="5" fill="${bgBox}" stroke="${borderCol}"/>
          <rect x="17" y="${y + 2.5}" width="58" height="18" rx="3" fill="${aEp.color}" stroke="${aEp.code === 'BK' ? '#CBD5E1' : aEp.code === 'WH' ? '#475569' : borderCol}" stroke-width="1.3"/>
          <text x="46" y="${y + 14.5}" text-anchor="middle" font-size="9.5" font-weight="900" fill="${aEp.text}">${esc(aEp.badge)}</text>
          <text x="80" y="${y + 14.5}" font-size="10" font-weight="700" fill="${textCol}">${esc(aEp.title.slice(0, 18))}</text>
          <line x1="202" y1="${y + 11.5}" x2="278" y2="${y + 11.5}" stroke="${strokeA}" stroke-width="2.2"/>
          <rect x="278" y="${y + 1}" width="204" height="21" rx="5" fill="${bgBox}" stroke="${con.connType === 'PATCH' ? '#38BDF8' : '#F59E0B'}" stroke-width="1.2"/>
          <text x="380" y="${y + 14.5}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${textCol}">${esc(midLabel)}</text>
          <line x1="482" y1="${y + 11.5}" x2="558" y2="${y + 11.5}" stroke="${strokeB}" stroke-width="2.2" ${con.connType === 'PATCH' ? 'stroke-dasharray="5 3"' : ''}/>
          <rect x="558" y="${y}" width="188" height="23" rx="5" fill="${bgBox}" stroke="${borderCol}"/>
          <rect x="561" y="${y + 2.5}" width="58" height="18" rx="3" fill="${bEp.color}" stroke="${bEp.code === 'BK' ? '#CBD5E1' : bEp.code === 'WH' ? '#475569' : borderCol}" stroke-width="1.3"/>
          <text x="590" y="${y + 14.5}" text-anchor="middle" font-size="9.5" font-weight="900" fill="${bEp.text}">${esc(bEp.badge)}</text>
          <text x="624" y="${y + 14.5}" font-size="10" font-weight="700" fill="${textCol}">${esc(bEp.title.slice(0, 18))}</text>
        </g>`;
      });
      svgMarkup = `<svg viewBox="0 0 760 ${totalH}" style="width:100%;min-width:660px;height:auto;font-family:system-ui,sans-serif">${inner}</svg>`;
    }

    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=4"/>
      <style>html,body{margin:0;padding:4px;background:transparent;} .cl{cursor:pointer;transition:opacity .15s;}</style>
      </head><body>${svgMarkup}
      <script>
        var active = null;
        function toggleTrace(id){
          active = active === id ? null : id;
          document.querySelectorAll('.cl').forEach(function(el){
            el.style.opacity = (!active || el.getAttribute('data-id') === active) ? '1' : '0.16';
          });
        }
      </script></body></html>`;
  }, [enclosure, fiberColorStandards, viewMode, cableFilter, shelfFilter, typeFilter, isDark]);

  return (
    <View style={{ flex: 1 }}>
      {/* View Mode Switcher */}
      <View style={[styles.bar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 8 }}>
          {([
            { id: 'V1', label: '1. Özet Akış' },
            { id: 'V2', label: '2. splice.me Şematik' },
            { id: 'V3', label: '3. Orta Kaset/Panel' },
          ] as const).map((v) => (
            <TouchableOpacity
              key={v.id}
              onPress={() => setViewMode(v.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: viewMode === v.id ? colors.primary : colors.surfaceVariant,
                  borderColor: viewMode === v.id ? colors.primary : colors.outline,
                },
              ]}
            >
              <Text style={{ fontSize: 11, fontWeight: '800', color: viewMode === v.id ? colors.onPrimary : colors.onSurface }}>
                {v.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Filter Bar: Connection Type + Cable + Shelf/Cassette */}
      <View style={[styles.bar, { backgroundColor: colors.surface, borderBottomColor: colors.outline }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5, paddingHorizontal: 8 }}>
          {([
            { id: 'ALL', label: 'Tümü' },
            { id: 'SPLICE', label: 'Ek' },
            { id: 'PATCH', label: 'Patch' },
            { id: 'PARKED', label: 'Park' },
          ] as const).map((t) => (
            <TouchableOpacity
              key={t.id}
              onPress={() => setTypeFilter(t.id)}
              style={[
                styles.chipSm,
                {
                  backgroundColor: typeFilter === t.id ? '#8B5CF6' : colors.surfaceVariant,
                  borderColor: typeFilter === t.id ? '#8B5CF6' : colors.outline,
                },
              ]}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: typeFilter === t.id ? '#fff' : colors.onSurface }}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}

          {enclosure.cables.map((c) => (
            <TouchableOpacity
              key={c.cableGuid}
              onPress={() => setCableFilter((prev) => (prev === c.cableGuid ? 'ALL' : c.cableGuid))}
              style={[
                styles.chipSm,
                {
                  backgroundColor: cableFilter === c.cableGuid ? '#10B981' : colors.surfaceVariant,
                  borderColor: cableFilter === c.cableGuid ? '#10B981' : colors.outline,
                },
              ]}
            >
              <Text style={{ fontSize: 10, fontWeight: '700', color: cableFilter === c.cableGuid ? '#fff' : colors.onSurface }}>
                {c.label}
              </Text>
            </TouchableOpacity>
          ))}

          {(enclosure.enclosureType === 'ODF' ? enclosure.odfBlocks : enclosure.cassettes).map((item: any) => {
            const id = item.blockGuid ?? item.cassetteGuid;
            const label = item.label;
            return (
              <TouchableOpacity
                key={id}
                onPress={() => setShelfFilter((prev) => (prev === id ? 'ALL' : id))}
                style={[
                  styles.chipSm,
                  {
                    backgroundColor: shelfFilter === id ? '#0EA5E9' : colors.surfaceVariant,
                    borderColor: shelfFilter === id ? '#0EA5E9' : colors.outline,
                  },
                ]}
              >
                <Text style={{ fontSize: 10, fontWeight: '700', color: shelfFilter === id ? '#fff' : colors.onSurface }}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <WebViewCompat
          originWhitelist={['*']}
          source={{ html }}
          style={{ flex: 1, backgroundColor: 'transparent' }}
          scrollEnabled
          nestedScrollEnabled
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  svgCard: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  bar: {
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipSm: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
});

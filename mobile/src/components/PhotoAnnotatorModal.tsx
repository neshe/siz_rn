import { MaterialIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent } from 'react-native-webview';

const WebViewCompat = WebView as unknown as React.ComponentType<any>;
type WebViewHandle = { injectJavaScript: (script: string) => void } | null;

type ToolMode = 'pen' | 'arrow' | 'rect' | 'text' | 'stamp';
type SizePreset = 'S' | 'M' | 'L';

interface StampDef {
  id: string;
  label: string;
  emoji: string;
}

const STAMP_LIBRARY: StampDef[] = [
  { id: 'CONE', label: 'Uyarı Konisi', emoji: '🚧' },
  { id: 'WARNING', label: 'Uyarı (!)', emoji: '⚠️' },
  { id: 'NO_ENTRY', label: 'Girilmez', emoji: '⛔' },
  { id: 'WORK', label: 'Kazı / Çalışma', emoji: '🛠️' },
  { id: 'PULL', label: 'Çekme Yönü', emoji: '➡️' },
  { id: 'FIBER_SPLICE', label: 'Fiber Ek', emoji: '🔵' },
  { id: 'CABINET', label: 'Saha Dolabı', emoji: '🗄️' },
  { id: 'POLE', label: 'Direk', emoji: '📡' },
  { id: 'VOLTAGE', label: 'Elektrik', emoji: '⚡' },
  { id: 'CHECK', label: 'Onay ✓', emoji: '✅' },
  { id: 'CROSS', label: 'Arıza ✕', emoji: '❌' },
];

const COLOR_PALETTE = ['#EF4444', '#F59E0B', '#10B981', '#0284C7', '#FFFFFF', '#111827'];

export interface PhotoAnnotatorModalProps {
  visible: boolean;
  photoUri: string | null;
  onCancel: () => void;
  onSaved: (newUri: string, fileSizeBytes: number) => void;
}

function buildAnnotatorHtml(photoFileName: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<style>
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; touch-action: none; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #090d16; overflow: hidden; display: flex; align-items: center; justify-content: center; }
  canvas { max-width: 100%; max-height: 100%; display: block; background: #111827; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
  var canvas = document.getElementById('c');
  var ctx = canvas.getContext('2d');
  var bgImg = null;
  var actions = [];
  var activeAction = null;
  var state = { tool: 'pen', color: '#EF4444', size: 'M', text: 'Not', stamp: 'CONE' };

  function post(obj) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }
  }

  function sizeScale() {
    var base = Math.max(canvas.width || 1000, canvas.height || 1000) / 1000;
    if (state.size === 'S') return base * 0.72;
    if (state.size === 'L') return base * 1.45;
    return base * 1.0;
  }

  function strokeWidth() {
    return Math.max(3, Math.round(6 * sizeScale()));
  }

  function drawStamp(c, stampId, x, y, scale) {
    var r = Math.round(38 * scale);
    c.save();
    c.translate(x, y);
    c.lineJoin = 'round';
    c.lineCap = 'round';

    if (stampId === 'CONE') {
      c.fillStyle = '#EA580C';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2, 3 * scale);
      c.beginPath();
      c.moveTo(0, -r * 1.05);
      c.lineTo(r * 0.78, r * 0.72);
      c.lineTo(-r * 0.78, r * 0.72);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.moveTo(-r * 0.28, -r * 0.32); c.lineTo(r * 0.28, -r * 0.32);
      c.lineTo(r * 0.42, 0.02 * r); c.lineTo(-r * 0.42, 0.02 * r);
      c.closePath(); c.fill();
      c.beginPath();
      c.moveTo(-r * 0.54, r * 0.28); c.lineTo(r * 0.54, r * 0.28);
      c.lineTo(r * 0.66, r * 0.54); c.lineTo(-r * 0.66, r * 0.54);
      c.closePath(); c.fill();
      c.fillStyle = '#C2410C';
      c.fillRect(-r * 0.95, r * 0.70, r * 1.9, r * 0.24);
      c.strokeRect(-r * 0.95, r * 0.70, r * 1.9, r * 0.24);
    } else if (stampId === 'WARNING') {
      c.fillStyle = '#FACC15';
      c.strokeStyle = '#111827';
      c.lineWidth = Math.max(3, 5 * scale);
      c.beginPath();
      c.moveTo(0, -r); c.lineTo(r * 0.95, r * 0.78); c.lineTo(-r * 0.95, r * 0.78); c.closePath();
      c.fill(); c.stroke();
      c.fillStyle = '#111827';
      c.fillRect(-r * 0.1, -r * 0.42, r * 0.2, r * 0.66);
      c.beginPath(); c.arc(0, r * 0.46, r * 0.12, 0, Math.PI * 2); c.fill();
    } else if (stampId === 'NO_ENTRY') {
      c.fillStyle = '#DC2626';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 4 * scale);
      c.beginPath(); c.arc(0, 0, r * 0.92, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = '#FFFFFF';
      c.fillRect(-r * 0.58, -r * 0.17, r * 1.16, r * 0.34);
    } else if (stampId === 'WORK') {
      c.fillStyle = '#F97316';
      c.strokeStyle = '#111827';
      c.lineWidth = Math.max(3, 4.5 * scale);
      c.beginPath();
      c.moveTo(0, -r * 1.05); c.lineTo(r * 1.05, 0); c.lineTo(0, r * 1.05); c.lineTo(-r * 1.05, 0); c.closePath();
      c.fill(); c.stroke();
      c.fillStyle = '#111827';
      c.font = 'bold ' + Math.round(r * 0.55) + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('KAZI', 0, 2);
    } else if (stampId === 'PULL') {
      c.fillStyle = '#0284C7';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 4 * scale);
      c.beginPath(); c.arc(0, 0, r * 0.92, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = '#FFFFFF';
      c.fillStyle = '#FFFFFF';
      c.lineWidth = Math.max(3, 5 * scale);
      c.beginPath(); c.moveTo(-r * 0.48, 0); c.lineTo(r * 0.32, 0); c.stroke();
      c.beginPath(); c.moveTo(r * 0.52, 0); c.lineTo(r * 0.12, -r * 0.34); c.lineTo(r * 0.12, r * 0.34); c.closePath(); c.fill();
    } else if (stampId === 'FIBER_SPLICE') {
      c.fillStyle = '#0284C7';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 3.5 * scale);
      c.beginPath(); c.arc(0, 0, r * 0.88, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(3, 4.5 * scale);
      c.beginPath(); c.moveTo(-r * 0.45, r * 0.45); c.lineTo(r * 0.45, -r * 0.45); c.stroke();
      c.fillStyle = '#FACC15';
      c.beginPath(); c.arc(0, 0, r * 0.22, 0, Math.PI * 2); c.fill();
    } else if (stampId === 'CABINET') {
      c.fillStyle = '#1E293B';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 3.5 * scale);
      c.fillRect(-r * 0.68, -r * 0.88, r * 1.36, r * 1.76);
      c.strokeRect(-r * 0.68, -r * 0.88, r * 1.36, r * 1.76);
      c.beginPath(); c.moveTo(-r * 0.68, 0); c.lineTo(r * 0.68, 0); c.stroke();
      c.fillStyle = '#38BDF8';
      c.beginPath(); c.arc(-r * 0.32, -r * 0.42, r * 0.12, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(-r * 0.32, r * 0.42, r * 0.12, 0, Math.PI * 2); c.fill();
    } else if (stampId === 'POLE') {
      c.fillStyle = '#334155';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 3.5 * scale);
      c.beginPath(); c.arc(0, 0, r * 0.9, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(2.5, 4 * scale);
      c.beginPath(); c.moveTo(0, -r * 0.48); c.lineTo(-r * 0.38, r * 0.52); c.moveTo(0, -r * 0.48); c.lineTo(r * 0.38, r * 0.52); c.moveTo(-r * 0.22, r * 0.12); c.lineTo(r * 0.22, r * 0.12); c.stroke();
      c.fillStyle = '#38BDF8';
      c.beginPath(); c.arc(0, -r * 0.52, r * 0.14, 0, Math.PI * 2); c.fill();
    } else if (stampId === 'VOLTAGE') {
      c.fillStyle = '#FACC15';
      c.strokeStyle = '#111827';
      c.lineWidth = Math.max(2.5, 4 * scale);
      c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.95, r * 0.78); c.lineTo(-r * 0.95, r * 0.78); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#DC2626';
      c.beginPath();
      c.moveTo(r * 0.08, -r * 0.42); c.lineTo(-r * 0.22, r * 0.12); c.lineTo(r * 0.04, r * 0.12);
      c.lineTo(-r * 0.12, r * 0.58); c.lineTo(r * 0.26, -r * 0.02); c.lineTo(0, -r * 0.02); c.closePath(); c.fill();
    } else if (stampId === 'CHECK') {
      c.fillStyle = '#059669';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 4 * scale);
      c.beginPath(); c.arc(0, 0, r * 0.88, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(3.5, 6 * scale);
      c.beginPath(); c.moveTo(-r * 0.42, r * 0.02); c.lineTo(-r * 0.10, r * 0.36); c.lineTo(r * 0.46, -r * 0.32); c.stroke();
    } else if (stampId === 'CROSS') {
      c.fillStyle = '#DC2626';
      c.strokeStyle = '#FFFFFF';
      c.lineWidth = Math.max(2.5, 4 * scale);
      c.beginPath(); c.arc(0, 0, r * 0.88, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(3.5, 6 * scale);
      c.beginPath(); c.moveTo(-r * 0.36, -r * 0.36); c.lineTo(r * 0.36, r * 0.36); c.moveTo(r * 0.36, -r * 0.36); c.lineTo(-r * 0.36, r * 0.36); c.stroke();
    }
    c.restore();
  }

  function renderAction(a) {
    ctx.save();
    ctx.strokeStyle = a.color;
    ctx.fillStyle = a.color;
    ctx.lineWidth = a.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (a.type === 'pen') {
      if (a.points.length < 2) {
        ctx.beginPath(); ctx.arc(a.points[0].x, a.points[0].y, a.width / 2, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(a.points[0].x, a.points[0].y);
        for (var i = 1; i < a.points.length; i++) ctx.lineTo(a.points[i].x, a.points[i].y);
        ctx.stroke();
      }
    } else if (a.type === 'arrow') {
      var dx = a.x2 - a.x1, dy = a.y2 - a.y1;
      var ang = Math.atan2(dy, dx);
      var head = Math.max(18, a.width * 3.8);
      ctx.beginPath(); ctx.moveTo(a.x1, a.y1); ctx.lineTo(a.x2, a.y2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(a.x2, a.y2);
      ctx.lineTo(a.x2 - head * Math.cos(ang - Math.PI / 6), a.y2 - head * Math.sin(ang - Math.PI / 6));
      ctx.lineTo(a.x2 - head * Math.cos(ang + Math.PI / 6), a.y2 - head * Math.sin(ang + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    } else if (a.type === 'rect') {
      ctx.strokeRect(a.x1, a.y1, a.x2 - a.x1, a.y2 - a.y1);
    } else if (a.type === 'text') {
      var fs = Math.round(28 * a.scale);
      ctx.font = 'bold ' + fs + 'px sans-serif';
      var padX = Math.round(12 * a.scale);
      var padY = Math.round(8 * a.scale);
      var m = ctx.measureText(a.text);
      var bw = m.width + padX * 2;
      var bh = fs + padY * 2;
      var rx = a.x - bw / 2;
      var ry = a.y - bh / 2;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.strokeStyle = a.color;
      ctx.lineWidth = Math.max(2, 3 * a.scale);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(rx, ry, bw, bh, 8 * a.scale); else ctx.rect(rx, ry, bw, bh);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = a.color === '#111827' ? '#FFFFFF' : a.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(a.text, a.x, a.y + 1);
    } else if (a.type === 'stamp') {
      drawStamp(ctx, a.stamp, a.x, a.y, a.scale);
    }
    ctx.restore();
  }

  function redraw() {
    if (!bgImg) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bgImg, 0, 0, canvas.width, canvas.height);
    for (var i = 0; i < actions.length; i++) renderAction(actions[i]);
    if (activeAction) renderAction(activeAction);
  }

  function canvasPoint(ev) {
    var rect = canvas.getBoundingClientRect();
    var clientX = ev.touches && ev.touches.length ? ev.touches[0].clientX : ev.clientX;
    var clientY = ev.touches && ev.touches.length ? ev.touches[0].clientY : ev.clientY;
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function onStart(ev) {
    if (!bgImg) return;
    ev.preventDefault();
    var p = canvasPoint(ev);
    if (state.tool === 'text') {
      var label = (state.text || '').trim();
      if (!label) return;
      actions.push({ type: 'text', x: p.x, y: p.y, text: label, color: state.color, scale: sizeScale() });
      redraw();
      return;
    }
    if (state.tool === 'stamp') {
      actions.push({ type: 'stamp', x: p.x, y: p.y, stamp: state.stamp, color: state.color, scale: sizeScale() });
      redraw();
      return;
    }
    if (state.tool === 'pen') {
      activeAction = { type: 'pen', color: state.color, width: strokeWidth(), points: [p] };
    } else {
      activeAction = { type: state.tool, color: state.color, width: strokeWidth(), x1: p.x, y1: p.y, x2: p.x, y2: p.y };
    }
    redraw();
  }

  function onMove(ev) {
    if (!activeAction) return;
    ev.preventDefault();
    var p = canvasPoint(ev);
    if (activeAction.type === 'pen') activeAction.points.push(p);
    else { activeAction.x2 = p.x; activeAction.y2 = p.y; }
    redraw();
  }

  function onEnd(ev) {
    if (!activeAction) return;
    ev.preventDefault();
    actions.push(activeAction);
    activeAction = null;
    redraw();
  }

  canvas.addEventListener('touchstart', onStart, { passive: false });
  canvas.addEventListener('touchmove', onMove, { passive: false });
  canvas.addEventListener('touchend', onEnd, { passive: false });
  canvas.addEventListener('mousedown', onStart);
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseup', onEnd);

  window.setAnnotatorState = function(next) {
    state = Object.assign({}, state, next);
  };
  window.undoAction = function() {
    actions.pop();
    redraw();
  };
  window.clearActions = function() {
    actions = [];
    redraw();
  };
  window.exportImage = function() {
    if (!bgImg) { post({ type: 'error', message: 'Görsel yüklenmedi.' }); return; }
    try {
      redraw();
      var dataUrl = canvas.toDataURL('image/jpeg', 0.90);
      var b64 = dataUrl.replace(/^data:image\\/jpeg;base64,/, '');
      var CHUNK = 200000;
      post({ type: 'export_start', total: Math.ceil(b64.length / CHUNK) });
      for (var i = 0; i < b64.length; i += CHUNK) {
        post({ type: 'export_chunk', data: b64.slice(i, i + CHUNK) });
      }
      post({ type: 'export_end' });
    } catch (e) {
      post({ type: 'error', message: String(e && e.message || e) });
    }
  };

  // Load original full-resolution photo directly via same-origin file:// URL (zero base64 IPC limit)
  var img = new Image();
  img.onload = function() {
    bgImg = img;
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    redraw();
    post({ type: 'ready', width: canvas.width, height: canvas.height });
  };
  img.onerror = function() {
    post({ type: 'error', message: 'Fotoğraf dosyası açılamadı.' });
  };
  img.src = ${JSON.stringify(photoFileName)};
</script>
</body>
</html>`;
}

export const PhotoAnnotatorModal: React.FC<PhotoAnnotatorModalProps> = ({
  visible,
  photoUri,
  onCancel,
  onSaved,
}) => {
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebViewHandle>(null);
  const exportChunksRef = useRef<string[]>([]);

  const [tool, setTool] = useState<ToolMode>('pen');
  const [color, setColor] = useState<string>('#EF4444');
  const [size, setSize] = useState<SizePreset>('M');
  const [textValue, setTextValue] = useState<string>('Dikkat');
  const [selectedStamp, setSelectedStamp] = useState<string>('CONE');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [webLoaded, setWebLoaded] = useState<boolean>(false);

  const { baseUrl, fileName } = useMemo(() => {
    if (!photoUri) return { baseUrl: '', fileName: '' };
    const slashIdx = photoUri.lastIndexOf('/');
    return {
      baseUrl: slashIdx >= 0 ? photoUri.substring(0, slashIdx + 1) : '',
      fileName: slashIdx >= 0 ? photoUri.substring(slashIdx + 1) : photoUri,
    };
  }, [photoUri]);

  const html = useMemo(() => (fileName ? buildAnnotatorHtml(fileName) : ''), [fileName]);

  useEffect(() => {
    if (!visible || !photoUri) {
      setLoading(true);
      setLoadError(null);
      setSaving(false);
      setWebLoaded(false);
      exportChunksRef.current = [];
      return;
    }
    setLoading(true);
    setLoadError(null);
    const timer = setTimeout(() => {
      setLoading((prev) => {
        if (prev) setLoadError('Fotoğraf yüklenirken zaman aşımı oluştu.');
        return false;
      });
    }, 8000);
    return () => clearTimeout(timer);
  }, [visible, photoUri]);

  useEffect(() => {
    if (!webLoaded) return;
    webRef.current?.injectJavaScript(
      `window.setAnnotatorState && window.setAnnotatorState(${JSON.stringify({ tool, color, size, text: textValue, stamp: selectedStamp })}); true;`,
    );
  }, [tool, color, size, textValue, selectedStamp, webLoaded]);

  const handleMessage = async (ev: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(ev.nativeEvent.data);
      if (msg.type === 'ready') {
        setLoading(false);
        setLoadError(null);
      } else if (msg.type === 'error') {
        setLoading(false);
        setSaving(false);
        setLoadError(msg.message || 'Fotoğraf işlenemedi.');
      } else if (msg.type === 'export_start') {
        exportChunksRef.current = [];
      } else if (msg.type === 'export_chunk' && typeof msg.data === 'string') {
        exportChunksRef.current.push(msg.data);
      } else if (msg.type === 'export_end' && photoUri) {
        const fullBase64 = exportChunksRef.current.join('');
        exportChunksRef.current = [];
        const newUri = `${baseUrl}annot_${Date.now()}.jpg`;
        await FileSystem.writeAsStringAsync(newUri, fullBase64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const info = await FileSystem.getInfoAsync(newUri);
        const sizeBytes = info.exists && 'size' in info ? Number(info.size ?? 0) : 0;
        setSaving(false);
        onSaved(newUri, sizeBytes);
      }
    } catch {
      setSaving(false);
      setLoading(false);
    }
  };

  if (!visible || !photoUri) return null;

  const topPad = Math.max(insets.top, StatusBar.currentHeight ?? 28);
  const bottomPad = Math.max(insets.bottom, 16);

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent={false} onRequestClose={onCancel}>
      <View style={[styles.root, { paddingTop: topPad, paddingBottom: bottomPad }]}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onCancel} style={styles.headerBtn}>
            <MaterialIcons name="close" size={20} color="#F8FAFC" />
            <Text style={styles.headerBtnText}>Vazgeç</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Fotoğraf Düzenle</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              onPress={() => webRef.current?.injectJavaScript('window.undoAction && window.undoAction(); true;')}
              style={styles.iconBtn}
            >
              <MaterialIcons name="undo" size={19} color="#F8FAFC" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => webRef.current?.injectJavaScript('window.clearActions && window.clearActions(); true;')}
              style={styles.iconBtn}
            >
              <MaterialIcons name="delete-outline" size={19} color="#FCA5A5" />
            </TouchableOpacity>
            <TouchableOpacity
              disabled={saving || loading || loadError != null}
              onPress={() => {
                setSaving(true);
                webRef.current?.injectJavaScript('window.exportImage && window.exportImage(); true;');
              }}
              style={[styles.saveBtn, (saving || loading || loadError != null) && { opacity: 0.5 }]}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <MaterialIcons name="check" size={17} color="#fff" />
                  <Text style={styles.saveBtnText}>Kaydet</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Canvas WebView */}
        <View style={styles.canvasWrap}>
          {html ? (
            <WebViewCompat
              ref={webRef}
              source={{ html, baseUrl }}
              originWhitelist={['*']}
              javaScriptEnabled
              allowFileAccess
              allowFileAccessFromFileURLs
              allowUniversalAccessFromFileURLs
              scrollEnabled={false}
              bounces={false}
              onLoadEnd={() => setWebLoaded(true)}
              onMessage={handleMessage}
              style={{ flex: 1, backgroundColor: '#090d16' }}
            />
          ) : null}
          {loading ? (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#38BDF8" />
              <Text style={{ color: '#CBD5E1', marginTop: 8, fontSize: 12 }}>Fotoğraf hazırlanıyor...</Text>
            </View>
          ) : null}
          {loadError ? (
            <View style={styles.loadingOverlay}>
              <MaterialIcons name="error-outline" size={36} color="#F87171" />
              <Text style={{ color: '#FCA5A5', marginTop: 8, fontSize: 13, textAlign: 'center', paddingHorizontal: 24 }}>
                {loadError}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Context sub-bar: Text input OR Predefined Field Symbols */}
        {tool === 'text' ? (
          <View style={styles.subBar}>
            <TextInput
              value={textValue}
              onChangeText={setTextValue}
              placeholder="Fotoğrafa eklenecek metni yazın, sonra fotoğrafa dokunun..."
              placeholderTextColor="#94A3B8"
              style={styles.textInput}
            />
          </View>
        ) : null}

        {tool === 'stamp' ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.stampScroll}
            contentContainerStyle={{ gap: 6, paddingHorizontal: 10, alignItems: 'center' }}
          >
            {STAMP_LIBRARY.map((st) => {
              const active = selectedStamp === st.id;
              return (
                <TouchableOpacity
                  key={st.id}
                  onPress={() => setSelectedStamp(st.id)}
                  style={[styles.stampChip, active && styles.stampChipActive]}
                >
                  <Text style={{ fontSize: 15 }}>{st.emoji}</Text>
                  <Text style={[styles.stampLabel, active && { color: '#fff' }]}>{st.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Color + Size bar */}
        <View style={styles.styleBar}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            {COLOR_PALETTE.map((c) => (
              <TouchableOpacity
                key={c}
                onPress={() => setColor(c)}
                style={[
                  styles.colorDot,
                  { backgroundColor: c },
                  color === c && styles.colorDotActive,
                ]}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {(['S', 'M', 'L'] as SizePreset[]).map((sz) => (
              <TouchableOpacity
                key={sz}
                onPress={() => setSize(sz)}
                style={[styles.sizeChip, size === sz && styles.sizeChipActive]}
              >
                <Text style={[styles.sizeChipText, size === sz && { color: '#fff' }]}>{sz}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Bottom Tool Bar */}
        <View style={styles.toolBar}>
          {(
            [
              { id: 'pen', label: 'Çiz', icon: 'edit' },
              { id: 'arrow', label: 'Ok', icon: 'trending-flat' },
              { id: 'rect', label: 'Kutu', icon: 'crop-square' },
              { id: 'text', label: 'Metin', icon: 'title' },
              { id: 'stamp', label: 'Semboller', icon: 'warning-amber' },
            ] as { id: ToolMode; label: string; icon: keyof typeof MaterialIcons.glyphMap }[]
          ).map((t) => {
            const active = tool === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setTool(t.id)}
                style={[styles.toolBtn, active && styles.toolBtnActive]}
              >
                <MaterialIcons name={t.icon} size={20} color={active ? '#38BDF8' : '#CBD5E1'} />
                <Text style={[styles.toolLabel, active && { color: '#38BDF8' }]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#111827' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#111827',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  headerTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: '800' },
  headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 6 },
  headerBtnText: { color: '#CBD5E1', fontSize: 13, fontWeight: '700' },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#059669',
  },
  saveBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '800' },
  canvasWrap: { flex: 1, position: 'relative', backgroundColor: '#090d16' },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(9,13,22,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subBar: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#111827',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  textInput: {
    backgroundColor: '#1E293B',
    color: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#334155',
  },
  stampScroll: {
    maxHeight: 52,
    backgroundColor: '#111827',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    paddingVertical: 6,
  },
  stampChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  stampChipActive: { backgroundColor: '#0284C7', borderColor: '#38BDF8' },
  stampLabel: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '700' },
  styleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#0F172A',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  colorDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#334155',
  },
  colorDotActive: { borderColor: '#38BDF8', transform: [{ scale: 1.15 }] },
  sizeChip: {
    width: 30,
    height: 26,
    borderRadius: 6,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeChipActive: { backgroundColor: '#0284C7' },
  sizeChipText: { color: '#94A3B8', fontSize: 11, fontWeight: '800' },
  toolBar: {
    flexDirection: 'row',
    backgroundColor: '#111827',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  toolBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    borderRadius: 8,
    gap: 2,
  },
  toolBtnActive: { backgroundColor: 'rgba(56,189,248,0.14)' },
  toolLabel: { color: '#CBD5E1', fontSize: 10.5, fontWeight: '700' },
});

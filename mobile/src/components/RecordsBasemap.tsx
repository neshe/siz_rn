import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { useTheme } from '../theme/ThemeContext';
import { FieldRecordEntity } from '../types/field';

const WebViewCompat = WebView as unknown as React.ComponentType<any>;
type WebViewHandle = { injectJavaScript: (script: string) => void } | null;

interface RecordsBasemapProps {
  tileUrlTemplate: string;
  defaultCenterLat: number;
  defaultCenterLon: number;
  records: FieldRecordEntity[];
  selectedRecordGuid: string | null;
  onSelectRecord: (recordGuid: string) => void;
  height?: number;
}

function buildRecordsMapHtml(tileUrl: string, initLat: number, initLon: number): string {
  const safeTile = tileUrl.replace(/'/g, "\\'");
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { margin:0; padding:0; width:100%; height:100%; background:#0f172a; overflow:hidden; }
  .grid-bg {
    background-image: linear-gradient(rgba(148,163,184,0.16) 1px, transparent 1px),
                      linear-gradient(90deg, rgba(148,163,184,0.16) 1px, transparent 1px);
    background-size: 32px 32px;
  }
</style>
</head>
<body class="grid-bg">
<div id="map" class="grid-bg"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: false, attributionControl: true }).setView([${initLat}, ${initLon}], 13);
  L.tileLayer('${safeTile}', { maxZoom: 19, attribution: 'OSM' }).addTo(map);
  var layerGroup = L.layerGroup().addTo(map);
  var allCoords = [];

  function pinIcon(color, selected) {
    var sz = selected ? 26 : 18;
    return L.divIcon({
      className: 'rec-pin',
      html: '<div style="width:' + sz + 'px;height:' + sz + 'px;border-radius:' + (sz/2) + 'px;background:' + color + ';border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);"></div>',
      iconSize: [sz, sz],
      iconAnchor: [sz/2, sz/2]
    });
  }

  window.renderRecords = function(payload) {
    layerGroup.clearLayers();
    allCoords = [];
    var selectedCoord = null;

    (payload.records || []).forEach(function(r) {
      if (r.lat == null || r.lon == null) return;
      allCoords.push([r.lat, r.lon]);
      var isSel = r.guid === payload.selectedGuid;
      if (isSel) selectedCoord = [r.lat, r.lon];

      var color = isSel ? '#EF4444' : (r.synced ? '#10B981' : '#F59E0B');
      var m = L.marker([r.lat, r.lon], { icon: pinIcon(color, isSel), zIndexOffset: isSel ? 1000 : 0 }).addTo(layerGroup);
      m.on('click', function() {
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'select',
          guid: r.guid
        }));
      });

      if (r.recLat != null && r.recLon != null) {
        L.polyline([[r.lat, r.lon], [r.recLat, r.recLon]], {
          color: '#38BDF8',
          weight: 2,
          dashArray: '5, 6'
        }).addTo(layerGroup);
        L.circleMarker([r.recLat, r.recLon], {
          radius: 5,
          color: '#fff',
          weight: 1.5,
          fillColor: '#38BDF8',
          fillOpacity: 0.9
        }).addTo(layerGroup);
      }
    });

    if (selectedCoord && payload.focusSelected) {
      map.setView(selectedCoord, Math.max(map.getZoom(), 16));
    } else if (payload.fitAll && allCoords.length > 0) {
      if (allCoords.length === 1) {
        map.setView(allCoords[0], 16);
      } else {
        map.fitBounds(allCoords, { padding: [28, 28], maxZoom: 16 });
      }
    }
  };

  window.zoomInMap = function() { map.zoomIn(); };
  window.zoomOutMap = function() { map.zoomOut(); };
  window.fitAllMarkers = function() {
    if (allCoords.length === 1) map.setView(allCoords[0], 16);
    else if (allCoords.length > 1) map.fitBounds(allCoords, { padding: [28, 28], maxZoom: 16 });
  };
</script>
</body>
</html>`;
}

export const RecordsBasemap: React.FC<RecordsBasemapProps> = ({
  tileUrlTemplate,
  defaultCenterLat,
  defaultCenterLon,
  records,
  selectedRecordGuid,
  onSelectRecord,
  height,
}) => {
  const { colors } = useTheme();
  const webRef = useRef<WebViewHandle>(null);
  const prevSelected = useRef<string | null>(null);

  const firstGeo = records.find((r) => r.latitude != null && r.longitude != null);
  const initLat = firstGeo?.latitude ?? defaultCenterLat;
  const initLon = firstGeo?.longitude ?? defaultCenterLon;

  const html = useMemo(
    () => buildRecordsMapHtml(tileUrlTemplate, initLat, initLon),
    [tileUrlTemplate],
  );

  const pushRecords = (fitAll: boolean, focusSelected: boolean) => {
    const payload = {
      selectedGuid: selectedRecordGuid,
      fitAll,
      focusSelected,
      records: records.map((r) => ({
        guid: r.recordGuid,
        lat: r.latitude,
        lon: r.longitude,
        recLat: r.recoveryLatitude,
        recLon: r.recoveryLongitude,
        synced: r.syncStatus === 'SYNCED',
      })),
    };
    webRef.current?.injectJavaScript(`window.renderRecords && window.renderRecords(${JSON.stringify(payload)}); true;`);
  };

  useEffect(() => {
    const selectionChanged = selectedRecordGuid !== prevSelected.current;
    prevSelected.current = selectedRecordGuid;
    pushRecords(false, Boolean(selectedRecordGuid && selectionChanged));
  }, [records, selectedRecordGuid]);

  const handleMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'select' && typeof msg.guid === 'string') {
        onSelectRecord(msg.guid);
      }
    } catch {
      // ignore
    }
  };

  return (
    <View
      style={[
        styles.wrapper,
        height != null ? { height } : { flex: 1 },
        { borderColor: colors.outline },
      ]}
    >
      <WebViewCompat
        ref={webRef}
        originWhitelist={['*']}
        source={{ html }}
        onLoadEnd={() => pushRecords(true, Boolean(selectedRecordGuid))}
        onMessage={handleMessage}
        javaScriptEnabled
        domStorageEnabled
        style={styles.webview}
      />
      <View style={styles.zoomCol}>
        <TouchableOpacity
          style={styles.squareBtn}
          onPress={() => webRef.current?.injectJavaScript('window.zoomInMap && window.zoomInMap(); true;')}
        >
          <MaterialIcons name="add" size={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.squareBtn}
          onPress={() => webRef.current?.injectJavaScript('window.zoomOutMap && window.zoomOutMap(); true;')}
        >
          <MaterialIcons name="remove" size={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.squareBtn}
          onPress={() => webRef.current?.injectJavaScript('window.fitAllMarkers && window.fitAllMarkers(); true;')}
        >
          <MaterialIcons name="center-focus-strong" size={18} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    minHeight: 200,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  zoomCol: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    gap: 6,
  },
  squareBtn: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: 'rgba(15,23,42,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

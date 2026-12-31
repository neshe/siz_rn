import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { GeoPhotoRecord, TaskType, UnifiedMapRecord } from '../types/field';
import { LEAFLET_SVG_ICON_MAP, resolveTaskIconCode } from '../constants/mapTaskIcons';
import { DraftShape } from '../utils/geometryUtils';

const WebViewCompat = WebView as unknown as React.ComponentType<any>;
type WebViewHandle = { injectJavaScript: (script: string) => void } | null;

interface CaptureLocationMapProps {
  tileUrlTemplate: string;
  defaultCenterLat: number;
  defaultCenterLon: number;
  liveLatitude: number | null;
  liveLongitude: number | null;
  liveAccuracyMeters: number | null;
  showLiveLocation?: boolean;
  photos: GeoPhotoRecord[];
  manualLatitude: number | null;
  manualLongitude: number | null;
  /** Optional GPS anchor (live or cached last-good) used for manual-distance circle & measurement */
  anchorLatitude?: number | null;
  anchorLongitude?: number | null;
  /** Maximum allowed distance (meters) from anchor when editMode is active (0 = unlimited) */
  maxManualDistanceMeters?: number;
  /** Active drawing geometry mode when editMode is true (default: POINT) */
  drawMode?: 'POINT' | 'LINESTRING' | 'POLYGON';
  /** Multi-vertex draft coordinates when drawing LINESTRING or POLYGON */
  draftVertices?: { lat: number; lon: number }[];
  /** Already-committed shapes in a multi-geometry (GeometryCollection) draft */
  draftShapes?: DraftShape[];
  records: UnifiedMapRecord[];
  taskTypes?: TaskType[];
  selectedRecordGuid: string | null;
  editMode: boolean;
  /** Fraction of height occluded at the bottom by the floating sheet (0..0.75) */
  bottomOcclusionFraction?: number;
  /** Pixels occluded on the right by the tablet floating panel */
  rightOcclusionPx?: number;
  /** Bottom offset for zoom/recenter buttons */
  zoomButtonsBottomOffset?: number;
  /** Optional renew / "Konumundakileri Getir" button rendered right under GPS recenter */
  onFetchNearby?: () => void;
  isFetchingNearby?: boolean;
  onManualLocationPicked: (lat: number, lon: number) => void;
  onSelectRecord: (recordGuid: string) => void;
}

function buildCaptureMapHtml(tileUrl: string, initLat: number, initLon: number): string {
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
  .leaflet-control-attribution { font-size:9px !important; opacity:0.65; }
</style>
</head>
<body class="grid-bg">
<div id="map" class="grid-bg"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: false, attributionControl: true }).setView([${initLat}, ${initLon}], 16);
  L.tileLayer('${safeTile}', { maxZoom: 19, attribution: 'OSM' }).addTo(map);

  // Dedicated top pane so the user's main live GPS pointer ALWAYS renders above all markers/pins
  map.createPane('liveGpsTopPane');
  map.getPane('liveGpsTopPane').style.zIndex = 750;
  map.getPane('liveGpsTopPane').style.pointerEvents = 'none';

  var recordsLayer = L.layerGroup().addTo(map);
  var draftLayer = L.layerGroup().addTo(map);
  var liveGpsLayer = L.layerGroup().addTo(map);
  var editMode = false;
  var lastFocus = [${initLat}, ${initLon}];
  var lastBottomOcc = 0;
  var lastRightOcc = 0;

  var TASK_ICON_SVGS = ${JSON.stringify(LEAFLET_SVG_ICON_MAP)};

  function makeDraftPin(color, label) {
    return L.divIcon({
      className: 'custom-pin',
      html: '<div style="width:26px;height:26px;border-radius:13px;background:' + color + ';border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">' + label + '</div>',
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
  }

  function makeRecordPin(color, selected, iconCode) {
    var sz = selected ? 36 : 28;
    var tipH = selected ? 8 : 6;
    var totalH = sz + tipH;
    var ring = selected ? '3px solid #fff' : '2px solid #fff';
    var svgSize = selected ? 20 : 15;
    var innerSvg = TASK_ICON_SVGS[iconCode] || TASK_ICON_SVGS.INFO_CIRCLE;
    var html =
      '<div style="position:relative;width:' + sz + 'px;height:' + totalH + 'px;display:flex;flex-direction:column;align-items:center;">' +
        '<div style="width:' + sz + 'px;height:' + sz + 'px;border-radius:' + (sz / 2) + 'px;background:' + color + ';border:' + ring + ';box-shadow:0 2px 8px rgba(0,0,0,0.52);display:flex;align-items:center;justify-content:center;box-sizing:border-box;">' +
          '<svg width="' + svgSize + '" height="' + svgSize + '" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' + innerSvg + '</svg>' +
        '</div>' +
        '<div style="width:0;height:0;margin-top:-2px;border-left:' + (tipH - 1) + 'px solid transparent;border-right:' + (tipH - 1) + 'px solid transparent;border-top:' + tipH + 'px solid ' + color + ';filter:drop-shadow(0 1px 1px rgba(0,0,0,0.4));"></div>' +
      '</div>';
    return L.divIcon({
      className: 'record-pin',
      html: html,
      iconSize: [sz, totalH],
      iconAnchor: [sz / 2, totalH]
    });
  }

  function centerWithOcclusion(latlng, zoom) {
    var z = zoom != null ? zoom : map.getZoom();
    var targetPt = map.project(latlng, z);
    var size = map.getSize();
    var offsetY = (size.y * (lastBottomOcc || 0)) / 2;
    var offsetX = (lastRightOcc || 0) / 2;
    var shifted = map.unproject(L.point(targetPt.x + offsetX, targetPt.y + offsetY), z);
    map.setView(shifted, z, { animate: true });
  }

  window.updateMapState = function(payload) {
    editMode = !!payload.editMode;
    lastBottomOcc = payload.bottomOcc || 0;
    lastRightOcc = payload.rightOcc || 0;

    recordsLayer.clearLayers();
    draftLayer.clearLayers();
    liveGpsLayer.clearLayers();

    var selectedCoord = null;

    // 1. Previously recorded DB & local records
    (payload.records || []).forEach(function(r) {
      if (r.lat == null || r.lon == null) return;
      var isSel = r.guid === payload.selectedGuid;
      if (isSel) selectedCoord = [r.lat, r.lon];

      // Distinct colors:
      // Selected = Red (#EF4444)
      // DB Other User = Purple (#8B5CF6)
      // DB Own (Synced) = Cyan/Teal (#06B6D4)
      // Local Pending / Failed = Amber (#F59E0B)
      var color = isSel
        ? '#EF4444'
        : r.origin === 'DB_OTHER'
          ? '#8B5CF6'
          : r.origin === 'DB_OWN'
            ? '#06B6D4'
            : '#F59E0B';
      var isDb = r.origin === 'DB_OTHER' || r.origin === 'DB_OWN';

      var marker = L.marker([r.lat, r.lon], {
        icon: makeRecordPin(color, isSel, r.iconCode || 'INFO_CIRCLE'),
        zIndexOffset: isSel ? 900 : (isDb ? 200 : 300)
      }).addTo(recordsLayer);

      marker.on('click', function(ev) {
        if (editMode) return;
        L.DomEvent.stopPropagation(ev);
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'selectRecord',
          guid: r.guid
        }));
      });

      // Render saved GeoJSON shapes (LineString, Polygon, GeometryCollection, FeatureCollection, Multi*)
      if (r.geomWkt && r.geomWkt.charAt(0) === '{') {
        try {
          var gjRoot = JSON.parse(r.geomWkt);
          var renderSavedGeom = function(gj, isChild) {
            if (!gj || typeof gj !== 'object') return;
            if (gj.type === 'GeometryCollection' && Array.isArray(gj.geometries)) {
              gj.geometries.forEach(function(g) { renderSavedGeom(g, true); });
            } else if (gj.type === 'FeatureCollection' && Array.isArray(gj.features)) {
              gj.features.forEach(function(f) { renderSavedGeom(f && f.geometry, true); });
            } else if (gj.type === 'Feature' && gj.geometry) {
              renderSavedGeom(gj.geometry, isChild);
            } else if (gj.type === 'Point' && isChild && Array.isArray(gj.coordinates) && gj.coordinates.length >= 2) {
              L.circleMarker([gj.coordinates[1], gj.coordinates[0]], {
                radius: isSel ? 7 : 5.5,
                color: '#fff',
                weight: 2,
                fillColor: color,
                fillOpacity: 0.95
              }).addTo(recordsLayer);
            } else if (gj.type === 'MultiPoint' && Array.isArray(gj.coordinates)) {
              gj.coordinates.forEach(function(c) {
                if (Array.isArray(c) && c.length >= 2) {
                  L.circleMarker([c[1], c[0]], {
                    radius: isSel ? 7 : 5.5,
                    color: '#fff',
                    weight: 2,
                    fillColor: color,
                    fillOpacity: 0.95
                  }).addTo(recordsLayer);
                }
              });
            } else if (gj.type === 'LineString' && Array.isArray(gj.coordinates) && gj.coordinates.length >= 2) {
              var lineLatLngs = gj.coordinates.map(function(c) { return [c[1], c[0]]; });
              L.polyline(lineLatLngs, {
                color: color,
                weight: isSel ? 4.5 : 3,
                opacity: isSel ? 0.95 : 0.8
              }).addTo(recordsLayer);
            } else if (gj.type === 'MultiLineString' && Array.isArray(gj.coordinates)) {
              gj.coordinates.forEach(function(line) {
                if (Array.isArray(line) && line.length >= 2) {
                  L.polyline(line.map(function(c) { return [c[1], c[0]]; }), {
                    color: color,
                    weight: isSel ? 4.5 : 3,
                    opacity: isSel ? 0.95 : 0.8
                  }).addTo(recordsLayer);
                }
              });
            } else if (gj.type === 'Polygon' && Array.isArray(gj.coordinates) && Array.isArray(gj.coordinates[0]) && gj.coordinates[0].length >= 3) {
              var polyLatLngs = gj.coordinates[0].map(function(c) { return [c[1], c[0]]; });
              L.polygon(polyLatLngs, {
                color: color,
                weight: isSel ? 3 : 2,
                fillColor: color,
                fillOpacity: isSel ? 0.28 : 0.16
              }).addTo(recordsLayer);
            } else if (gj.type === 'MultiPolygon' && Array.isArray(gj.coordinates)) {
              gj.coordinates.forEach(function(poly) {
                if (Array.isArray(poly) && Array.isArray(poly[0]) && poly[0].length >= 3) {
                  L.polygon(poly[0].map(function(c) { return [c[1], c[0]]; }), {
                    color: color,
                    weight: isSel ? 3 : 2,
                    fillColor: color,
                    fillOpacity: isSel ? 0.28 : 0.16
                  }).addTo(recordsLayer);
                }
              });
            }
          };
          renderSavedGeom(gjRoot, false);
        } catch (e) {}
      }

      if (r.recLat != null && r.recLon != null) {
        L.polyline([[r.lat, r.lon], [r.recLat, r.recLon]], {
          color: '#38BDF8',
          weight: 2,
          dashArray: '5, 6'
        }).addTo(recordsLayer);
        L.circleMarker([r.recLat, r.recLon], {
          radius: 4.5,
          color: '#fff',
          weight: 1.5,
          fillColor: '#38BDF8',
          fillOpacity: 0.9
        }).addTo(recordsLayer);
      }

      // Saved manually-adjusted record: show Vivid Orange (#F97316) dashed line from original GPS to adjusted pin
      if (isSel && r.origLat != null && r.origLon != null &&
          (Math.abs(r.origLat - r.lat) > 0.00001 || Math.abs(r.origLon - r.lon) > 0.00001)) {
        L.polyline([[r.origLat, r.origLon], [r.lat, r.lon]], {
          color: '#F97316',
          weight: 2.5,
          dashArray: '7, 5'
        }).addTo(recordsLayer);
        L.circleMarker([r.origLat, r.origLon], {
          radius: 4.5,
          color: '#fff',
          weight: 1.5,
          fillColor: '#F97316',
          fillOpacity: 0.95
        }).addTo(recordsLayer);
      }
    });

    // 2. Live GPS dot & accuracy circle (pointer rendered in top pane above all other markers)
    if (payload.showLiveLocation !== false && payload.liveLat != null && payload.liveLon != null) {
      if (payload.liveAcc && payload.liveAcc > 0) {
        L.circle([payload.liveLat, payload.liveLon], {
          radius: payload.liveAcc,
          color: '#38BDF8',
          fillColor: '#38BDF8',
          fillOpacity: 0.16,
          weight: 1.5
        }).addTo(liveGpsLayer);
      }
      L.circleMarker([payload.liveLat, payload.liveLon], {
        pane: 'liveGpsTopPane',
        radius: 8,
        color: '#fff',
        weight: 3,
        fillColor: '#0284C7',
        fillOpacity: 1
      }).addTo(liveGpsLayer);
    }

    // 3. Draft photo pins
    (payload.photos || []).forEach(function(p, idx) {
      if (p.lat != null && p.lon != null) {
        var color = idx === 0 ? '#10B981' : '#F59E0B';
        L.marker([p.lat, p.lon], { icon: makeDraftPin(color, String(p.seq)), zIndexOffset: 700 }).addTo(draftLayer);
      }
    });

    // 4. Manual ("Konum Düzelt") radius boundary + pin + dashed line to Anchor/Live GPS (Harita & Fiber)
    var refLat = payload.anchorLat != null ? payload.anchorLat : payload.liveLat;
    var refLon = payload.anchorLon != null ? payload.anchorLon : payload.liveLon;
    var maxDistM = payload.maxManualDist > 0 ? payload.maxManualDist : 0;

    if (payload.editMode && maxDistM > 0 && refLat != null && refLon != null) {
      L.circle([refLat, refLon], {
        radius: maxDistM,
        color: '#0284C7',
        weight: 2,
        dashArray: '8, 6',
        fillColor: '#0284C7',
        fillOpacity: 0.08,
        interactive: false
      }).addTo(draftLayer);
    }

    if (payload.manualLat != null && payload.manualLon != null) {
      var distM = null;
      var exceeded = false;
      if (refLat != null && refLon != null) {
        var R = 6371000;
        var dLat = (payload.manualLat - refLat) * Math.PI / 180;
        var dLon = (payload.manualLon - refLon) * Math.PI / 180;
        var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(refLat * Math.PI / 180) * Math.cos(payload.manualLat * Math.PI / 180) *
                Math.sin(dLon / 2) * Math.sin(dLon / 2);
        distM = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
        exceeded = maxDistM > 0 && distM > maxDistM;
      }

      L.marker([payload.manualLat, payload.manualLon], { icon: makeDraftPin(exceeded ? '#DC2626' : '#EF4444', 'M'), zIndexOffset: 1000 }).addTo(draftLayer);
      if (refLat != null && refLon != null && distM != null) {
        L.polyline([[refLat, refLon], [payload.manualLat, payload.manualLon]], {
          color: exceeded ? '#DC2626' : '#F97316',
          weight: 2.6,
          dashArray: '7, 5'
        }).addTo(draftLayer);

        var midLat = (refLat + payload.manualLat) / 2;
        var midLon = (refLon + payload.manualLon) / 2;
        var distLabel = distM >= 1000 ? (distM / 1000).toFixed(2) + ' km' : distM + ' m';
        var badgeText = maxDistM > 0 ? (distLabel + ' / ' + maxDistM + 'm') : distLabel;
        var badgeBg = exceeded ? '#DC2626' : '#EA580C';
        L.marker([midLat, midLon], {
          interactive: false,
          zIndexOffset: 950,
          icon: L.divIcon({
            className: '',
            html: '<div style="background:' + badgeBg + ';color:#fff;font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;border:1.5px solid #fff;white-space:nowrap;box-shadow:0 2px 5px rgba(0,0,0,0.35);">' + (exceeded ? '⚠ ' : '↔ ') + badgeText + '</div>',
            iconSize: [96, 20],
            iconAnchor: [48, 10]
          })
        }).addTo(draftLayer);
      }
    }

    // 5a. Committed Multi-Geometry Draft Shapes (GeometryCollection)
    var committedShapes = payload.draftShapes || [];
    var ptIdx = 0;
    committedShapes.forEach(function(sh) {
      var pts = sh && sh.vertices ? sh.vertices : [];
      if (sh.type === 'POINT' && pts.length >= 1) {
        ptIdx += 1;
        L.marker([pts[0].lat, pts[0].lon], {
          icon: makeDraftPin('#10B981', 'N' + ptIdx),
          zIndexOffset: 1020
        }).addTo(draftLayer);
      } else if (sh.type === 'LINESTRING' && pts.length >= 2) {
        L.polyline(pts.map(function(v) { return [v.lat, v.lon]; }), {
          color: '#0EA5E9',
          weight: 4,
          opacity: 0.9
        }).addTo(draftLayer);
      } else if (sh.type === 'POLYGON' && pts.length >= 3) {
        L.polygon(pts.map(function(v) { return [v.lat, v.lon]; }), {
          color: '#8B5CF6',
          weight: 3,
          fillColor: '#8B5CF6',
          fillOpacity: 0.22
        }).addTo(draftLayer);
      }
    });

    // 5b. Active Multi-Vertex Shape Draft (LINESTRING / POLYGON)
    var verts = payload.draftVertices || [];
    if (verts.length > 0 && (payload.drawMode === 'LINESTRING' || payload.drawMode === 'POLYGON')) {
      var latLngs = verts.map(function(v) { return [v.lat, v.lon]; });
      if (payload.drawMode === 'LINESTRING' && latLngs.length >= 2) {
        L.polyline(latLngs, { color: '#0284C7', weight: 4, opacity: 0.95 }).addTo(draftLayer);
      } else if (payload.drawMode === 'POLYGON' && latLngs.length >= 3) {
        L.polygon(latLngs, { color: '#7C3AED', weight: 3, fillColor: '#8B5CF6', fillOpacity: 0.24 }).addTo(draftLayer);
      } else if (latLngs.length >= 2) {
        L.polyline(latLngs, { color: '#7C3AED', weight: 3, dashArray: '6, 5' }).addTo(draftLayer);
      }
      verts.forEach(function(v, idx) {
        var vc = payload.drawMode === 'POLYGON' ? '#7C3AED' : '#0284C7';
        L.marker([v.lat, v.lon], {
          icon: makeDraftPin(vc, String(idx + 1)),
          zIndexOffset: 1050
        }).addTo(draftLayer);
      });
    }

    if (selectedCoord && payload.focusSelected) {
      lastFocus = selectedCoord;
      centerWithOcclusion(selectedCoord, Math.max(map.getZoom(), 16));
    } else if (payload.focusLat != null && payload.focusLon != null) {
      lastFocus = [payload.focusLat, payload.focusLon];
      if (payload.recenter) {
        centerWithOcclusion(lastFocus, Math.max(map.getZoom(), 16));
      }
    }
  };

  window.zoomInMap = function() { map.zoomIn(); };
  window.zoomOutMap = function() { map.zoomOut(); };
  window.recenterMap = function() { centerWithOcclusion(lastFocus, 17); };

  map.on('click', function(e) {
    if (!editMode) return;
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'pick',
      lat: e.latlng.lat,
      lon: e.latlng.lng
    }));
  });
</script>
</body>
</html>`;
}

export const CaptureLocationMap: React.FC<CaptureLocationMapProps> = ({
  tileUrlTemplate,
  defaultCenterLat,
  defaultCenterLon,
  liveLatitude,
  liveLongitude,
  liveAccuracyMeters,
  showLiveLocation = true,
  photos,
  manualLatitude,
  manualLongitude,
  anchorLatitude = null,
  anchorLongitude = null,
  maxManualDistanceMeters = 0,
  drawMode = 'POINT',
  draftVertices = [],
  draftShapes = [],
  records,
  taskTypes = [],
  selectedRecordGuid,
  editMode,
  bottomOcclusionFraction = 0,
  rightOcclusionPx = 0,
  zoomButtonsBottomOffset = 20,
  onFetchNearby,
  isFetchingNearby = false,
  onManualLocationPicked,
  onSelectRecord,
}) => {
  const webRef = useRef<WebViewHandle>(null);
  const didInitialCenter = useRef(false);
  const prevOccRef = useRef(`${bottomOcclusionFraction}:${rightOcclusionPx}`);
  const prevSelectedRef = useRef<string | null>(null);

  const primaryPhoto = photos[0] ?? null;
  const focusLat =
    manualLatitude ?? primaryPhoto?.latitude ?? liveLatitude ?? defaultCenterLat;
  const focusLon =
    manualLongitude ?? primaryPhoto?.longitude ?? liveLongitude ?? defaultCenterLon;

  const html = useMemo(
    () => buildCaptureMapHtml(tileUrlTemplate, focusLat, focusLon),
    [tileUrlTemplate],
  );

  const pushState = (recenter: boolean, focusSelected: boolean) => {
    const payload = {
      editMode,
      bottomOcc: bottomOcclusionFraction,
      rightOcc: rightOcclusionPx,
      liveLat: liveLatitude,
      liveLon: liveLongitude,
      liveAcc: liveAccuracyMeters,
      showLiveLocation,
      photos: photos.map((p) => ({ lat: p.latitude, lon: p.longitude, seq: p.sequenceNo })),
      manualLat: manualLatitude,
      manualLon: manualLongitude,
      anchorLat: anchorLatitude,
      anchorLon: anchorLongitude,
      maxManualDist: maxManualDistanceMeters,
      drawMode,
      draftVertices,
      draftShapes,
      selectedGuid: selectedRecordGuid,
      records: records.map((r) => {
        const matchedType = r.taskTypeCode
          ? taskTypes.find((tt) => tt.code.toUpperCase() === r.taskTypeCode!.toUpperCase())
          : undefined;
        return {
          guid: r.recordGuid,
          lat: r.latitude,
          lon: r.longitude,
          origLat: r.origLatitude,
          origLon: r.origLongitude,
          recLat: r.recoveryLatitude,
          recLon: r.recoveryLongitude,
          origin: r.origin,
          iconCode: resolveTaskIconCode(matchedType?.iconCode, r.taskTypeCode),
          geomWkt: r.geometryWkt ?? null,
        };
      }),
      focusLat,
      focusLon,
      recenter,
      focusSelected,
    };
    webRef.current?.injectJavaScript(
      `window.updateMapState && window.updateMapState(${JSON.stringify(payload)}); true;`,
    );
  };

  useEffect(() => {
    const occKey = `${bottomOcclusionFraction}:${rightOcclusionPx}`;
    const occChanged = occKey !== prevOccRef.current;
    prevOccRef.current = occKey;

    const selectionChanged =
      selectedRecordGuid != null && selectedRecordGuid !== prevSelectedRef.current;
    prevSelectedRef.current = selectedRecordGuid;

    const shouldRecenter =
      occChanged ||
      (!didInitialCenter.current && (liveLatitude != null || primaryPhoto?.latitude != null));
    if (liveLatitude != null || primaryPhoto?.latitude != null) {
      didInitialCenter.current = true;
    }
    pushState(shouldRecenter, selectionChanged);
  }, [
    editMode,
    bottomOcclusionFraction,
    rightOcclusionPx,
    liveLatitude,
    liveLongitude,
    liveAccuracyMeters,
    showLiveLocation,
    photos,
    manualLatitude,
    manualLongitude,
    anchorLatitude,
    anchorLongitude,
    maxManualDistanceMeters,
    drawMode,
    draftVertices,
    draftShapes,
    records,
    taskTypes,
    selectedRecordGuid,
  ]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'pick' && typeof msg.lat === 'number' && typeof msg.lon === 'number') {
        onManualLocationPicked(msg.lat, msg.lon);
      } else if (msg.type === 'selectRecord' && typeof msg.guid === 'string') {
        onSelectRecord(msg.guid);
      }
    } catch {
      // ignore
    }
  };

  return (
    <View style={styles.root}>
      <WebViewCompat
        ref={webRef}
        originWhitelist={['*']}
        source={{ html }}
        onLoadEnd={() => pushState(true, Boolean(selectedRecordGuid))}
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={(request: { url?: string }) => {
          const url = request?.url || '';
          if (/^https?:\/\//i.test(url)) {
            void Linking.openURL(url).catch(() => {});
            return false;
          }
          return true;
        }}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        style={styles.webview}
      />

      {/* Floating Zoom & Recenter Controls — upper-right of the map only */}
      <View
        style={[
          styles.zoomCol,
          { right: rightOcclusionPx > 0 ? rightOcclusionPx + 14 : 12 },
        ]}
      >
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
          accessibilityLabel="Mevcut Konuma Dön"
          onPress={() => webRef.current?.injectJavaScript('window.recenterMap && window.recenterMap(); true;')}
        >
          <MaterialIcons name="gps-fixed" size={18} color="#fff" />
        </TouchableOpacity>
        {onFetchNearby ? (
          <TouchableOpacity
            style={[styles.squareBtn, { backgroundColor: 'rgba(2,132,199,0.92)' }]}
            accessibilityLabel="Konumundakileri Getir"
            disabled={isFetchingNearby}
            onPress={onFetchNearby}
          >
            {isFetchingNearby ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <MaterialIcons name="refresh" size={20} color="#fff" />
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  zoomCol: {
    position: 'absolute',
    top: 12,
    gap: 8,
  },
  squareBtn: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: 'rgba(15,23,42,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 4,
  },
});

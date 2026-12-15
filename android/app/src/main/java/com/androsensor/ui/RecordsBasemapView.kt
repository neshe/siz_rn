package com.androsensor.ui

import android.annotation.SuppressLint
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.androsensor.data.FieldRecordEntity
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lightweight, self-contained OpenStreetMap slippy basemap rendered via HTML5 Canvas in WebView.
 * - Zero external CDN JS dependencies (works on Android 7-17).
 * - Renders OSM raster tiles when online, and gracefully shows a clean coordinate grid when offline.
 * - Plots every record's primary location pin + optional recovery GPS pin, with touch pan & zoom.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun RecordsBasemapView(
    records: List<FieldRecordEntity>,
    selectedRecordGuid: String?,
    tileUrlTemplate: String = "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    defaultCenterLat: Double = 39.9208,
    defaultCenterLon: Double = 32.8541,
    onMarkerClick: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

    val markersJson = remember(records, selectedRecordGuid) {
        val arr = JSONArray()
        records.forEach { rec ->
            if (rec.latitude != null && rec.longitude != null) {
                arr.put(
                    JSONObject().apply {
                        put("guid", rec.recordGuid)
                        put("label", rec.dropdownPathLabel)
                        put("notes", rec.notes.take(80))
                        put("lat", rec.latitude)
                        put("lon", rec.longitude)
                        put("acc", rec.accuracyMeters ?: 0.0)
                        put("src", rec.locationSource)
                        put("status", rec.syncStatus.name)
                        put("selected", rec.recordGuid == selectedRecordGuid)
                        if (rec.recoveryLatitude != null && rec.recoveryLongitude != null) {
                            put("recLat", rec.recoveryLatitude)
                            put("recLon", rec.recoveryLongitude)
                        }
                    }
                )
            }
        }
        arr.toString()
    }

    LaunchedEffect(markersJson, webViewRef) {
        webViewRef?.evaluateJavascript("window.updateMarkers(${JSONObject.quote(markersJson)});", null)
    }

    AndroidView(
        modifier = modifier.fillMaxSize(),
        factory = { context ->
            WebView(context).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                addJavascriptInterface(
                    object {
                        @JavascriptInterface
                        fun selectRecord(guid: String) {
                            post { onMarkerClick(guid) }
                        }
                    },
                    "AndroidBridge"
                )
                loadDataWithBaseURL(
                    "https://tile.openstreetmap.org/",
                    buildBasemapHtml(markersJson, tileUrlTemplate, defaultCenterLat, defaultCenterLon),
                    "text/html",
                    "UTF-8",
                    null
                )
                webViewRef = this
            }
        }
    )
}

private fun buildBasemapHtml(
    initialMarkersJson: String,
    tileUrlTemplate: String,
    defaultCenterLat: Double,
    defaultCenterLon: Double
): String = """
<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"/>
<style>
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#0f172a; font-family: sans-serif; }
  canvas { display:block; width:100%; height:100%; touch-action:none; }
  .controls { position:absolute; right:10px; top:10px; display:flex; flex-direction:column; gap:6px; z-index:10; }
  .btn { width:36px; height:36px; border-radius:10px; border:1px solid rgba(255,255,255,0.2); background:rgba(15,23,42,0.86); color:#fff; font-size:18px; font-weight:bold; cursor:pointer; }
  .popup { position:absolute; left:10px; right:56px; bottom:10px; background:rgba(15,23,42,0.92); color:#f8fafc; padding:10px 12px; border-radius:12px; font-size:12px; border:1px solid rgba(56,189,248,0.45); display:none; }
  .popup b { color:#38bdf8; display:block; margin-bottom:2px; }
  .badge { position:absolute; left:10px; top:10px; background:rgba(15,23,42,0.82); color:#cbd5e1; padding:5px 9px; border-radius:8px; font-size:11px; }
</style>
</head>
<body>
<canvas id="map"></canvas>
<div class="badge" id="badge">OpenStreetMap • Konumlar</div>
<div class="controls">
  <button class="btn" onclick="zoomBy(1)">+</button>
  <button class="btn" onclick="zoomBy(-1)">−</button>
  <button class="btn" onclick="fitAll()" title="Tümünü Göster">⌖</button>
</div>
<div class="popup" id="popup"></div>
<script>
const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d');
const popup = document.getElementById('popup');
const badge = document.getElementById('badge');

let markers = [];
let centerLat = $defaultCenterLat, centerLon = $defaultCenterLon, zoom = 6;
const tileUrlTemplate = ${JSONObject.quote(tileUrlTemplate)};
const tileCache = new Map();
const pointers = new Map();
let lastX = 0, lastY = 0, downX = 0, downY = 0;
let wasPinching = false, lastPinchDist = 0;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}
window.addEventListener('resize', resize);

function lon2tile(lon, z) { return (lon + 180) / 360 * Math.pow(2, z); }
function lat2tile(lat, z) {
  const rad = lat * Math.PI / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * Math.pow(2, z);
}
function tile2lon(x, z) { return x / Math.pow(2, z) * 360 - 180; }
function tile2lat(y, z) {
  const n = Math.PI - 2 * Math.PI * y / Math.pow(2, z);
  return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function latLonToScreen(lat, lon) {
  const w = window.innerWidth, h = window.innerHeight;
  const cx = lon2tile(centerLon, zoom) * 256;
  const cy = lat2tile(centerLat, zoom) * 256;
  const px = lon2tile(lon, zoom) * 256;
  const py = lat2tile(lat, zoom) * 256;
  return { x: w / 2 + (px - cx), y: h / 2 + (py - cy) };
}

function getTile(z, x, y) {
  const max = Math.pow(2, z);
  const wx = ((x % max) + max) % max;
  if (y < 0 || y >= max) return null;
  const key = z + '/' + wx + '/' + y;
  if (tileCache.has(key)) return tileCache.get(key);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => draw();
  img.src = tileUrlTemplate.replace('{z}', z).replace('{x}', wx).replace('{y}', y);
  tileCache.set(key, img);
  return img;
}

function draw() {
  const w = window.innerWidth, h = window.innerHeight;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, w, h);

  const zInt = Math.max(2, Math.min(18, Math.floor(zoom)));
  const scale = Math.pow(2, zoom - zInt);
  const tileSize = 256 * scale;
  const cx = lon2tile(centerLon, zInt) * tileSize;
  const cy = lat2tile(centerLat, zInt) * tileSize;
  const startX = Math.floor((cx - w / 2) / tileSize);
  const endX = Math.floor((cx + w / 2) / tileSize);
  const startY = Math.floor((cy - h / 2) / tileSize);
  const endY = Math.floor((cy + h / 2) / tileSize);

  for (let tx = startX; tx <= endX; tx++) {
    for (let ty = startY; ty <= endY; ty++) {
      const dx = Math.round(w / 2 + tx * tileSize - cx);
      const dy = Math.round(h / 2 + ty * tileSize - cy);
      const img = getTile(zInt, tx, ty);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, dx, dy, Math.ceil(tileSize), Math.ceil(tileSize));
      } else {
        ctx.strokeStyle = 'rgba(148,163,184,0.15)';
        ctx.strokeRect(dx, dy, tileSize, tileSize);
      }
    }
  }

  // Draw markers
  markers.forEach(m => {
    const p = latLonToScreen(m.lat, m.lon);
    if (m.recLat && m.recLon) {
      const rp = latLonToScreen(m.recLat, m.recLon);
      ctx.strokeStyle = '#34d399';
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(rp.x, rp.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#34d399';
      ctx.beginPath(); ctx.arc(rp.x, rp.y, 5, 0, Math.PI * 2); ctx.fill();
    }

    const r = m.selected ? 11 : 8;
    const color = m.selected ? '#ef4444' : (m.status === 'SYNCED' ? '#10b981' : '#f59e0b');
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  });
}

function zoomBy(delta) {
  zoom = Math.max(3, Math.min(18, zoom + delta));
  draw();
}

function fitAll() {
  if (!markers.length) { draw(); return; }
  const sel = markers.find(m => m.selected);
  if (sel) {
    centerLat = sel.lat; centerLon = sel.lon; zoom = Math.max(zoom, 15);
    showPopup(sel);
  } else {
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    markers.forEach(m => {
      minLat = Math.min(minLat, m.lat); maxLat = Math.max(maxLat, m.lat);
      minLon = Math.min(minLon, m.lon); maxLon = Math.max(maxLon, m.lon);
    });
    centerLat = (minLat + maxLat) / 2;
    centerLon = (minLon + maxLon) / 2;
    zoom = markers.length === 1 ? 16 : 13;
  }
  draw();
}

function showPopup(m) {
  if (!m) { popup.style.display = 'none'; return; }
  const srcText = m.src === 'CACHED_LAST_GOOD' ? 'Önbellek GPS' : 'Canlı GPS';
  popup.innerHTML = '<b>' + m.label + '</b>' +
    (m.notes ? m.notes + '<br/>' : '') +
    m.lat.toFixed(5) + ', ' + m.lon.toFixed(5) + ' • ±' + Number(m.acc).toFixed(1) + 'm (' + srcText + ')';
  popup.style.display = 'block';
}

window.updateMarkers = function(jsonStr) {
  try {
    markers = JSON.parse(jsonStr) || [];
    badge.textContent = 'Harita • ' + markers.length + ' konumlu kayıt';
    const sel = markers.find(m => m.selected);
    if (sel) {
      centerLat = sel.lat; centerLon = sel.lon; zoom = Math.max(zoom, 15);
      showPopup(sel);
    } else if (markers.length > 0 && zoom < 10) {
      fitAll();
    } else {
      showPopup(null);
    }
    draw();
  } catch(e) {}
};

function pinchDist() {
  const pts = Array.from(pointers.values());
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    lastX = downX = e.clientX;
    lastY = downY = e.clientY;
    wasPinching = false;
  } else if (pointers.size === 2) {
    wasPinching = true;
    lastPinchDist = pinchDist();
  }
});
canvas.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const d = pinchDist();
    if (lastPinchDist > 0 && d > 0) {
      zoom = Math.max(3, Math.min(18.5, zoom + Math.log2(d / lastPinchDist)));
      lastPinchDist = d;
      draw();
    }
    return;
  }
  if (pointers.size === 1 && !wasPinching) {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    const cx = lon2tile(centerLon, zoom) * 256 - dx;
    const cy = lat2tile(centerLat, zoom) * 256 - dy;
    centerLon = tile2lon(cx / 256, zoom);
    centerLat = Math.max(-85, Math.min(85, tile2lat(cy / 256, zoom)));
    draw();
  }
});
function handlePointerEnd(e) {
  const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
  const wasSingle = pointers.size === 1 && !wasPinching;
  pointers.delete(e.pointerId);
  if (pointers.size === 1) {
    const rem = Array.from(pointers.values())[0];
    lastX = rem.x; lastY = rem.y;
  }
  if (wasSingle && moved < 10) {
    let hit = null, best = 24;
    markers.forEach(m => {
      const p = latLonToScreen(m.lat, m.lon);
      const d = Math.hypot(p.x - e.clientX, p.y - e.clientY);
      if (d < best) { best = d; hit = m; }
    });
    if (hit) {
      showPopup(hit);
      if (window.AndroidBridge) window.AndroidBridge.selectRecord(hit.guid);
    } else {
      showPopup(null);
    }
  }
}
canvas.addEventListener('pointerup', handlePointerEnd);
canvas.addEventListener('pointercancel', handlePointerEnd);

resize();
window.updateMarkers(${JSONObject.quote(initialMarkersJson)});
</script>
</body>
</html>
""".trimIndent()

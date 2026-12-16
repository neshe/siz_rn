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
import com.androsensor.camera.GeoPhotoRecord
import org.json.JSONArray
import org.json.JSONObject

/**
 * Interactive Location Verification Mini-Map / Full-Screen Map for the Save (Kayıt Al) screen.
 * - Supports smooth two-finger pinch-to-zoom + drag-to-pan + zoom buttons.
 * - Zoom controls are positioned at bottom-right so they never overlap the full-screen X close button.
 * - Blue dot + translucent accuracy circle: current live GNSS fix.
 * - Green pin (#1): first undeleted photo's captured GPS fix.
 * - Red pin (Manual Adjust): when editMode is ON, tapping the map moves/sets the pending coordinate.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun CaptureLocationMapView(
    liveLat: Double?,
    liveLon: Double?,
    liveAccuracyMeters: Double?,
    photos: List<GeoPhotoRecord>,
    manualLat: Double?,
    manualLon: Double?,
    editMode: Boolean,
    bottomOcclusionFraction: Float = 0f,
    tileUrlTemplate: String = "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    defaultCenterLat: Double = 39.9208,
    defaultCenterLon: Double = 32.8541,
    onManualLocationPicked: (Double, Double) -> Unit,
    modifier: Modifier = Modifier
) {
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

    val stateJson = remember(liveLat, liveLon, liveAccuracyMeters, photos, manualLat, manualLon, editMode, bottomOcclusionFraction) {
        val photosArr = JSONArray()
        photos.forEachIndexed { idx, p ->
            if (p.latitude != null && p.longitude != null) {
                photosArr.put(
                    JSONObject().apply {
                        put("seq", p.sequenceNo)
                        put("isPrimary", idx == 0)
                        put("lat", p.latitude)
                        put("lon", p.longitude)
                        put("acc", p.accuracyMeters?.toDouble() ?: 0.0)
                    }
                )
            }
        }
        JSONObject().apply {
            if (liveLat != null && liveLon != null) {
                put("liveLat", liveLat)
                put("liveLon", liveLon)
                put("liveAcc", liveAccuracyMeters ?: 0.0)
            }
            if (manualLat != null && manualLon != null) {
                put("manualLat", manualLat)
                put("manualLon", manualLon)
            }
            put("editMode", editMode)
            put("bottomOcclusion", bottomOcclusionFraction.toDouble())
            put("photos", photosArr)
        }.toString()
    }

    LaunchedEffect(stateJson, webViewRef) {
        webViewRef?.evaluateJavascript("window.updateCaptureMap(${JSONObject.quote(stateJson)});", null)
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
                        fun pickLocation(lat: Double, lon: Double) {
                            post { onManualLocationPicked(lat, lon) }
                        }
                    },
                    "CaptureMapBridge"
                )
                loadDataWithBaseURL(
                    "https://tile.openstreetmap.org/",
                    buildCaptureMapHtml(stateJson, tileUrlTemplate, defaultCenterLat, defaultCenterLon),
                    "text/html",
                    "UTF-8",
                    null
                )
                webViewRef = this
            }
        }
    )
}

private fun buildCaptureMapHtml(
    initialJson: String,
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
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#0f172a; font-family:sans-serif; }
  canvas { display:block; width:100%; height:100%; touch-action:none; }
  .controls { position:absolute; right:12px; bottom:92px; display:flex; flex-direction:column; gap:6px; z-index:10; }
  .btn { width:34px; height:34px; border-radius:9px; border:1px solid rgba(255,255,255,0.28); background:rgba(15,23,42,0.88); color:#fff; font-size:17px; font-weight:bold; }
  .hint { position:absolute; left:10px; bottom:10px; background:rgba(15,23,42,0.88); color:#e2e8f0; padding:5px 9px; border-radius:8px; font-size:11px; max-width:74%; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<div class="controls">
  <button class="btn" onclick="zoomBy(1)">+</button>
  <button class="btn" onclick="zoomBy(-1)">−</button>
  <button class="btn" onclick="recenter()">⌖</button>
</div>
<div class="hint" id="hint">Mavi: Canlı GPS • Yeşil: Foto #1</div>
<script>
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const hint = document.getElementById('hint');

let state = {};
let centerLat = $defaultCenterLat, centerLon = $defaultCenterLon, zoom = 16;
const tileUrlTemplate = ${JSONObject.quote(tileUrlTemplate)};
let hasCentered = false;
let lastOcclusion = 0;
const tiles = new Map();

// Multi-touch pointer state for drag-pan + pinch-to-zoom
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

function lon2t(lon, z) { return (lon + 180) / 360 * Math.pow(2, z); }
function lat2t(lat, z) {
  const r = lat * Math.PI / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z);
}
function t2lon(x, z) { return x / Math.pow(2, z) * 360 - 180; }
function t2lat(y, z) {
  const n = Math.PI - 2 * Math.PI * y / Math.pow(2, z);
  return 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function anchorY() {
  const h = window.innerHeight;
  const occ = Number(state.bottomOcclusion || 0);
  return (h * (1 - Math.max(0, Math.min(0.8, occ)))) / 2;
}

function toScreen(lat, lon) {
  const w = window.innerWidth;
  const ay = anchorY();
  const cx = lon2t(centerLon, zoom) * 256;
  const cy = lat2t(centerLat, zoom) * 256;
  return { x: w / 2 + (lon2t(lon, zoom) * 256 - cx), y: ay + (lat2t(lat, zoom) * 256 - cy) };
}

function fromScreen(sx, sy) {
  const w = window.innerWidth;
  const ay = anchorY();
  const cx = lon2t(centerLon, zoom) * 256 + (sx - w / 2);
  const cy = lat2t(centerLat, zoom) * 256 + (sy - ay);
  return { lat: Math.max(-85, Math.min(85, t2lat(cy / 256, zoom))), lon: t2lon(cx / 256, zoom) };
}

function metersPerPixel(lat, z) {
  return 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
}

function getTile(z, x, y) {
  const max = Math.pow(2, z);
  const wx = ((x % max) + max) % max;
  if (y < 0 || y >= max) return null;
  const k = z + '/' + wx + '/' + y;
  if (tiles.has(k)) return tiles.get(k);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => draw();
  img.src = tileUrlTemplate.replace('{z}', z).replace('{x}', wx).replace('{y}', y);
  tiles.set(k, img);
  return img;
}

function draw() {
  const w = window.innerWidth, h = window.innerHeight;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, w, h);

  const zInt = Math.max(2, Math.min(18, Math.floor(zoom)));
  const scale = Math.pow(2, zoom - zInt);
  const tileSize = 256 * scale;
  const ay = anchorY();
  const cx = lon2t(centerLon, zInt) * tileSize;
  const cy = lat2t(centerLat, zInt) * tileSize;
  const sx0 = Math.floor((cx - w / 2) / tileSize), sx1 = Math.floor((cx + w / 2) / tileSize);
  const sy0 = Math.floor((cy - ay) / tileSize), sy1 = Math.floor((cy + (h - ay)) / tileSize);

  for (let tx = sx0; tx <= sx1; tx++) {
    for (let ty = sy0; ty <= sy1; ty++) {
      const dx = Math.round(w / 2 + tx * tileSize - cx);
      const dy = Math.round(ay + ty * tileSize - cy);
      const img = getTile(zInt, tx, ty);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, dx, dy, Math.ceil(tileSize), Math.ceil(tileSize));
      } else {
        ctx.strokeStyle = 'rgba(148,163,184,0.16)';
        ctx.strokeRect(dx, dy, tileSize, tileSize);
      }
    }
  }

  // 1. Live GPS dot + accuracy circle
  if (state.liveLat !== undefined && state.liveLon !== undefined) {
    const lp = toScreen(state.liveLat, state.liveLon);
    const mpp = metersPerPixel(state.liveLat, zoom);
    const accPx = Math.max(8, Math.min(140, (state.liveAcc || 10) / mpp));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath(); ctx.arc(lp.x, lp.y, accPx, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0284c7';
    ctx.beginPath(); ctx.arc(lp.x, lp.y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  }

  // 2. Captured photo pins
  (state.photos || []).forEach(p => {
    const pt = toScreen(p.lat, p.lon);
    ctx.fillStyle = p.isPrimary ? '#10b981' : '#f59e0b';
    ctx.beginPath(); ctx.arc(pt.x, pt.y, p.isPrimary ? 9 : 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('#' + p.seq, pt.x, pt.y - 12);
  });

  // 3. Manual adjusted pin
  if (state.manualLat !== undefined && state.manualLon !== undefined) {
    const mp = toScreen(state.manualLat, state.manualLon);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(mp.x, mp.y, 11, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SEÇİLEN', mp.x, mp.y - 14);
  }
}

function zoomBy(d) { zoom = Math.max(4, Math.min(18.5, zoom + d)); draw(); }

function recenter() {
  if (state.manualLat !== undefined) {
    centerLat = state.manualLat; centerLon = state.manualLon;
  } else if (state.photos && state.photos.length > 0) {
    centerLat = state.photos[0].lat; centerLon = state.photos[0].lon;
  } else if (state.liveLat !== undefined) {
    centerLat = state.liveLat; centerLon = state.liveLon;
  }
  zoom = Math.max(zoom, 16);
  draw();
}

window.updateCaptureMap = function(jsonStr) {
  try {
    state = JSON.parse(jsonStr) || {};
    const occ = Number(state.bottomOcclusion || 0);
    const controlsEl = document.querySelector('.controls');
    if (controlsEl) {
      controlsEl.style.display = occ > 0.1 ? 'none' : 'flex';
    }
    if (!hasCentered || Math.abs(occ - lastOcclusion) > 0.05) {
      if (state.manualLat !== undefined || (state.photos && state.photos.length > 0) || state.liveLat !== undefined) {
        recenter();
        hasCentered = true;
      }
      lastOcclusion = occ;
    }
    if (state.editMode) {
      hint.textContent = 'Yeni konum için haritaya dokunun, sonra Tamam/Vazgeç seçin';
      hint.style.border = '1px solid #ef4444';
    } else if (state.manualLat !== undefined) {
      hint.textContent = 'Kırmızı: Düzeltilmiş Konum • Mavi: Canlı GPS';
      hint.style.border = 'none';
    } else {
      hint.textContent = 'Mavi: Canlı GPS (±daire) • Yeşil: Foto #1';
      hint.style.border = 'none';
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
      const ratio = d / lastPinchDist;
      zoom = Math.max(3.5, Math.min(18.5, zoom + Math.log2(ratio)));
      lastPinchDist = d;
      draw();
    }
    return;
  }

  if (pointers.size === 1 && !wasPinching) {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    const cx = lon2t(centerLon, zoom) * 256 - dx;
    const cy = lat2t(centerLat, zoom) * 256 - dy;
    centerLon = t2lon(cx / 256, zoom);
    centerLat = Math.max(-85, Math.min(85, t2lat(cy / 256, zoom)));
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
  if (wasSingle && moved < 10 && state.editMode && window.CaptureMapBridge) {
    const pos = fromScreen(e.clientX, e.clientY);
    window.CaptureMapBridge.pickLocation(pos.lat, pos.lon);
  }
}
canvas.addEventListener('pointerup', handlePointerEnd);
canvas.addEventListener('pointercancel', handlePointerEnd);

resize();
window.updateCaptureMap(${JSONObject.quote(initialJson)});
</script>
</body>
</html>
""".trimIndent()

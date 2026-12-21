const maplibregl = window.maplibregl;

const $ = (id) => document.getElementById(id);
let currentQrLink = '';
let qrTimer = null;
let toastTimer = null;
let boundaryPoints = [];
let boundaryMap = null;
let boundaryMarkers = [];
let mapLoaded = false;
let is3DView = true;

function showToast(message, isError = false) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `เกิดข้อผิดพลาด (${response.status})`);
  return data;
}

function showApp() {
  $('loginPanel').classList.add('hidden');
  $('appPanel').classList.remove('hidden');
  $('logoutBtn').classList.remove('hidden');
  requestAnimationFrame(() => {
    if (!boundaryMap) initializeBoundaryMap();
    else boundaryMap.resize();
  });
}

function setIntegrationVisibility() {
  const provider = $('notifyProvider').value;
  $('telegramFields').classList.toggle('hidden', provider !== 'telegram');
  $('lineFields').classList.toggle('hidden', provider !== 'line');
}

function fillSettings(s) {
  const fields = ['schoolName','baseUrl','maxAccuracyMeters','spreadsheetId','sheetName','notifyProvider'];
  for (const field of fields) $(field).value = s[field] ?? '';
  boundaryPoints = Array.isArray(s.boundaryPoints) ? s.boundaryPoints.map((point) => ({ lat: Number(point.lat), lng: Number(point.lng) })) : [];
  renderBoundary();
  $('telegramBotToken').value = '';
  $('telegramChatId').value = '';
  $('lineChannelAccessToken').value = '';
  $('lineChannelSecret').value = '';
  $('lineTargetId').value = '';
  $('lineTargets').replaceChildren();
  $('telegramSaved').textContent = s.hasTelegramBotToken || s.hasTelegramChatId ? 'มีข้อมูล Telegram บันทึกอยู่แล้ว (เว้นช่องลับว่างไว้เพื่อใช้ค่าเดิม)' : 'ยังไม่ได้บันทึกข้อมูล Telegram';
  $('lineSaved').textContent = s.hasLineChannelAccessToken || s.hasLineChannelSecret || s.hasLineTargetId ? 'มีข้อมูล LINE บันทึกอยู่แล้ว (เว้นช่องลับว่างไว้เพื่อใช้ค่าเดิม)' : 'ยังไม่ได้บันทึกข้อมูล LINE';
  $('schoolTitle').textContent = s.schoolName || 'ระบบเช็กชื่อเข้าเรียน';
  $('boundarySummary').textContent = `${boundaryPoints.length} จุด`;
  setIntegrationVisibility();
}

function renderLineTargets(items) {
  const root = $('lineTargets');
  root.replaceChildren();
  if (!items?.length) return;
  const label = document.createElement('small');
  label.className = 'line-target-label';
  label.textContent = 'ปลายทางที่ตรวจพบจาก LINE webhook (กดเพื่อเลือก)';
  root.append(label);
  for (const item of items.slice(0, 8)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'target-chip';
    button.textContent = `${item.type}: ${item.id}`;
    button.addEventListener('click', () => { $('lineTargetId').value = item.id; showToast('เลือก LINE Target ID แล้ว'); });
    root.append(button);
  }
}

function renderSessions(items) {
  const root = $('sessionsList');
  if (!items.length) {
    root.className = 'empty-state';
    root.textContent = 'ยังไม่มีรอบเช็กชื่อที่กำลังใช้งาน';
    return;
  }
  root.className = 'session-list';
  root.replaceChildren();
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'session-row';
    const detail = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${item.subject}${item.room ? ` · ${item.room}` : ''}`;
    const sub = document.createElement('small');
    const expiry = new Date(item.expiresAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
    sub.textContent = `หมดอายุ ${expiry}`;
    detail.append(title, sub);
    const end = document.createElement('button');
    end.className = 'btn btn-outline btn-small';
    end.type = 'button';
    end.textContent = 'ปิด QR';
    end.addEventListener('click', async () => {
      try {
        await api(`/api/admin/sessions/${encodeURIComponent(item.id)}/end`, { method: 'POST', body: '{}' });
        showToast('ปิด QR แล้ว');
        await refreshDashboard();
      } catch (error) { showToast(error.message, true); }
    });
    const status = document.createElement('span');
    status.className = 'session-status';
    status.textContent = 'กำลังใช้งาน';
    row.append(detail, status, end);
    root.append(row);
  }
}

function renderAttendance(items) {
  const tbody = $('attendanceRows');
  tbody.replaceChildren();
  if (!items.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'empty-cell';
    td.textContent = 'ยังไม่มีข้อมูล';
    tr.append(td);
    tbody.append(tr);
    return;
  }
  for (const item of items) {
    const tr = document.createElement('tr');
    const values = [item.localTime, item.studentId, item.studentName, item.subject, Math.round(item.boundaryDistanceMeters ?? item.distanceMeters ?? 0)];
    for (const value of values) {
      const td = document.createElement('td');
      td.textContent = String(value ?? '-');
      tr.append(td);
    }
    tbody.append(tr);
  }
}

async function refreshDashboard() {
  const data = await api('/api/admin/dashboard');
  fillSettings(data.settings);
  $('totalCount').textContent = String(data.attendanceCount || 0);
  $('activeCount').textContent = String(data.activeSessions.length);
  renderSessions(data.activeSessions);
  renderAttendance(data.recentAttendance);
  renderLineTargets(data.lineTargets);
}


function updateBoundarySummary() {
  const count = boundaryPoints.length;
  $('boundaryPointCount').textContent = `${count} จุด`;
  $('boundarySummary').textContent = `${count} จุด`;
  if (count < 3) {
    $('boundaryStatus').textContent = 'เพิ่มจุดอย่างน้อย 3 จุดเพื่อสร้างขอบเขต';
  } else {
    $('boundaryStatus').textContent = `${count} จุด · ขอบเขตพร้อมบันทึก`;
  }
}

function boundaryGeoJson() {
  const features = [];
  const coordinates = boundaryPoints.map((point) => [point.lng, point.lat]);
  if (coordinates.length >= 2) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coordinates.length >= 3 ? [...coordinates, coordinates[0]] : coordinates } });
  }
  if (coordinates.length >= 3) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...coordinates, coordinates[0]]] } });
  }
  return { type: 'FeatureCollection', features };
}

function renderBoundary() {
  updateBoundarySummary();
  for (const marker of boundaryMarkers) marker.remove();
  boundaryMarkers = [];

  if (mapLoaded && boundaryMap?.getSource('attendance-boundary')) {
    boundaryMap.getSource('attendance-boundary').setData(boundaryGeoJson());
  }
  if (!mapLoaded || !boundaryMap) return;

  boundaryPoints.forEach((point, index) => {
    const markerNode = document.createElement('button');
    markerNode.type = 'button';
    markerNode.className = 'boundary-map-marker';
    markerNode.textContent = String(index + 1);
    markerNode.title = `จุดที่ ${index + 1} (ลากเพื่อย้ายตำแหน่ง)`;
    const marker = new maplibregl.Marker({ element: markerNode, draggable: true, anchor: 'center' })
      .setLngLat([point.lng, point.lat])
      .addTo(boundaryMap);
    marker.on('dragend', () => {
      const lngLat = marker.getLngLat();
      boundaryPoints[index] = { lat: Number(lngLat.lat.toFixed(7)), lng: Number(lngLat.lng.toFixed(7)) };
      renderBoundary();
    });
    boundaryMarkers.push(marker);
  });
}

function satelliteStyle(apiKey) {
  return {
    version: 8,
    sources: {
      imagery: {
        type: 'raster',
        url: `https://api.maptiler.com/tiles/satellite-v2/tiles.json?key=${encodeURIComponent(apiKey)}`,
        tileSize: 256,
      },
    },
    layers: [{ id: 'satellite-imagery', type: 'raster', source: 'imagery' }],
  };
}
const HOT_FALLBACK_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://a.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://www.hotosm.org/">HOT</a>',
    },
  },
  layers: [{ id: 'osm-raster', type: 'raster', source: 'osm' }],
};
let mapFallbackUsed = false;
let mapLoadTimer = null;

function addBoundaryLayers() {
  if (!boundaryMap) return;
  try {
    if (!boundaryMap.getSource('attendance-boundary')) {
      boundaryMap.addSource('attendance-boundary', { type: 'geojson', data: boundaryGeoJson() });
    }
    if (!boundaryMap.getLayer('attendance-boundary-fill')) {
      boundaryMap.addLayer({
        id: 'attendance-boundary-fill',
        type: 'fill',
        source: 'attendance-boundary',
        filter: ['==', '$type', 'Polygon'],
        paint: { 'fill-color': '#16a36a', 'fill-opacity': 0.22 },
      });
    }
    if (!boundaryMap.getLayer('attendance-boundary-line')) {
      boundaryMap.addLayer({
        id: 'attendance-boundary-line',
        type: 'line',
        source: 'attendance-boundary',
        paint: { 'line-color': '#087f5b', 'line-width': 4, 'line-opacity': 0.95 },
      });
    }
    mapLoaded = true;
    renderBoundary();
    $('boundaryStatus').textContent = mapFallbackUsed
      ? 'แผนที่สำรอง 2D พร้อมใช้งาน · แตะเพื่อเพิ่มจุดได้'
      : 'แผนที่พร้อมใช้งาน · แตะเพื่อเพิ่มจุดได้';
  } catch (error) {
    console.error('ติดตั้งชั้นขอบเขตแผนที่ไม่สำเร็จ:', error);
    $('boundaryStatus').textContent = 'แผนที่เปิดได้ แต่เพิ่มชั้นขอบเขตไม่สำเร็จ กรุณารีเฟรช';
  }
}

function add3DBuildings() {
  if (!boundaryMap || mapFallbackUsed) return;
  try {
    if (!boundaryMap.getSource('openfreemap-3d-buildings')) {
      boundaryMap.addSource('openfreemap-3d-buildings', {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      });
    }
    if (boundaryMap.getLayer('attendance-3d-buildings')) return;
    const firstSymbolLayer = (boundaryMap.getStyle().layers || []).find((layer) => layer.type === 'symbol')?.id;
    const layer = {
      id: 'attendance-3d-buildings',
      source: 'openfreemap-3d-buildings',
      'source-layer': 'building',
      type: 'fill-extrusion',
      minzoom: 14,
      filter: ['!=', ['get', 'hide_3d'], true],
      paint: {
        'fill-extrusion-color': '#aab6c4',
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, ['coalesce', ['get', 'render_height'], 0]],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.82,
      },
    };
    if (firstSymbolLayer) boundaryMap.addLayer(layer, firstSymbolLayer);
    else boundaryMap.addLayer(layer);
  } catch (error) {
    // Keep the map and polygon editor usable even when 3D building tiles are unavailable.
    console.warn('โหลดอาคาร 3D ไม่สำเร็จ แต่ยังใช้แผนที่และขอบเขตได้:', error);
  }
}

function switchToFallbackMap(reason = '') {
  if (!boundaryMap || mapFallbackUsed) return;
  mapFallbackUsed = true;
  clearTimeout(mapLoadTimer);
  mapLoaded = false;
  $('boundaryStatus').textContent = 'แผนที่หลักโหลดไม่สำเร็จ กำลังเปิดแผนที่สำรอง 2D…';
  console.warn('Switching to HOT raster fallback:', reason);
  try {
    boundaryMap.setStyle(HOT_FALLBACK_STYLE);
    boundaryMap.once('style.load', () => {
      // A raster fallback has no 3D buildings, but still supports GPS boundary editing.
      boundaryMap.setPitch(0);
      is3DView = false;
      $('toggleMapPitch').textContent = 'มุมมอง 3D';
      addBoundaryLayers();
      boundaryMap.resize();
    });
  } catch (error) {
    console.error('เปิดแผนที่สำรองไม่สำเร็จ:', error);
    $('boundaryStatus').textContent = 'โหลดแผนที่ไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วกดรีเฟรช';
  }
}

async function initializeBoundaryMap() {
  const container = $('attendanceMap');
  if (boundaryMap || !container) return;
  if (!maplibregl) {
    $('boundaryStatus').textContent = 'โหลดไลบรารีแผนที่ไม่สำเร็จ กรุณารีเฟรชหน้าเว็บ';
    return;
  }
  if (!window.WebGLRenderingContext) {
    $('boundaryStatus').textContent = 'อุปกรณ์นี้ไม่รองรับการแสดงแผนที่ WebGL';
    return;
  }

  try {
    $('boundaryStatus').textContent = 'กำลังโหลดภาพดาวเทียม MapTiler…';
    const config = await api('/api/public-config');
    if (!config.mapTilerApiKey) {
      $('boundaryStatus').textContent = 'ยังไม่ได้ตั้ง MAPTILER_API_KEY ใน environment ของเซิร์ฟเวอร์';
      return;
    }
    boundaryMap = new maplibregl.Map({
      container,
      style: satelliteStyle(config.mapTilerApiKey),
      center: [100.5018, 13.7563],
      zoom: 15,
      pitch: 55,
      bearing: 0,
      maxPitch: 85,
      attributionControl: true,
      canvasContextAttributes: { antialias: true },
    });
    boundaryMap.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

    boundaryMap.on('load', () => {
      clearTimeout(mapLoadTimer);
      addBoundaryLayers();
      add3DBuildings();
      boundaryMap.resize();
      if (boundaryPoints.length) {
        const bounds = new maplibregl.LngLatBounds();
        boundaryPoints.forEach((point) => bounds.extend([point.lng, point.lat]));
        boundaryMap.fitBounds(bounds, { padding: 70, maxZoom: 19, pitch: 55, duration: 0 });
      }
    });

    boundaryMap.on('click', (event) => {
      if (boundaryPoints.length >= 100) return showToast('กำหนดจุดได้สูงสุด 100 จุด', true);
      boundaryPoints.push({ lat: Number(event.lngLat.lat.toFixed(7)), lng: Number(event.lngLat.lng.toFixed(7)) });
      renderBoundary();
    });

    boundaryMap.on('error', (event) => {
      const message = event?.error?.message || String(event?.error || 'unknown map error');
      console.warn('MapLibre map error:', message);
      if (!mapLoaded) $('boundaryStatus').textContent = `กำลังโหลดแผนที่… (${message.slice(0, 100)})`;
    });

    // The original screen initialized MapLibre inside a hidden admin panel. Starting it
    // after the panel is shown, plus a fallback, avoids a permanently blank map on mobile.
    mapLoadTimer = setTimeout(() => {
      if (!mapLoaded && boundaryMap && !mapFallbackUsed) {
        switchToFallbackMap('OpenFreeMap style did not finish loading in 12 seconds');
      }
    }, 12000);

    requestAnimationFrame(() => boundaryMap?.resize());
    setTimeout(() => boundaryMap?.resize(), 350);
  } catch (error) {
    console.error('สร้างแผนที่ไม่สำเร็จ:', error);
    $('boundaryStatus').textContent = 'สร้างแผนที่ไม่สำเร็จ กรุณารีเฟรชหน้าเว็บ';
  }
}

$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('loginError').textContent = '';
  const button = event.submitter;
  if (button) button.disabled = true;
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('adminPassword').value }) });
    $('adminPassword').value = '';
    showApp();
    await refreshDashboard();
  } catch (error) {
    $('loginError').textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
});

$('logoutBtn').addEventListener('click', async () => {
  try { await api('/api/admin/logout', { method: 'POST', body: '{}' }); } catch { /* session may already be gone */ }
  $('appPanel').classList.add('hidden');
  $('loginPanel').classList.remove('hidden');
  $('logoutBtn').classList.add('hidden');
});

$('settingsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = {};
  for (const field of ['schoolName','baseUrl','maxAccuracyMeters','spreadsheetId','sheetName','notifyProvider','telegramBotToken','telegramChatId','lineChannelAccessToken','lineChannelSecret','lineTargetId']) {
    data[field] = $(field).value;
  }
  data.boundaryPoints = boundaryPoints;
  try {
    const result = await api('/api/admin/settings', { method: 'POST', body: JSON.stringify(data) });
    fillSettings(result.settings);
    showToast('บันทึกการตั้งค่าแล้ว');
  } catch (error) { showToast(error.message, true); }
});

$('notifyProvider').addEventListener('change', setIntegrationVisibility);

$('useCurrentLocation').addEventListener('click', () => {
  if (!navigator.geolocation) return showToast('อุปกรณ์นี้ไม่รองรับ GPS', true);
  $('useCurrentLocation').disabled = true;
  navigator.geolocation.getCurrentPosition((position) => {
    const point = { lat: Number(position.coords.latitude.toFixed(7)), lng: Number(position.coords.longitude.toFixed(7)) };
    if (boundaryPoints.length >= 100) {
      showToast('กำหนดจุดได้สูงสุด 100 จุด', true);
    } else {
      boundaryPoints.push(point);
      renderBoundary();
      boundaryMap?.flyTo({ center: [point.lng, point.lat], zoom: 18, pitch: 55, essential: true });
      showToast(`เพิ่มจุด GPS แล้ว (±${Math.round(position.coords.accuracy)} เมตร)`);
    }
    $('useCurrentLocation').disabled = false;
  }, (error) => {
    $('useCurrentLocation').disabled = false;
    showToast(error.code === 1 ? 'กรุณาอนุญาตให้เว็บไซต์เข้าถึงตำแหน่ง' : 'อ่าน GPS ไม่สำเร็จ โปรดลองอีกครั้ง', true);
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});

$('undoBoundaryPoint').addEventListener('click', () => {
  if (!boundaryPoints.length) return showToast('ไม่มีจุดให้ย้อนกลับ', true);
  boundaryPoints.pop();
  renderBoundary();
});

$('clearBoundary').addEventListener('click', () => {
  boundaryPoints = [];
  renderBoundary();
  showToast('ล้างจุดขอบเขตแล้ว');
});

$('toggleMapPitch').addEventListener('click', () => {
  if (!boundaryMap) return;
  is3DView = !is3DView;
  boundaryMap.easeTo({ pitch: is3DView ? 55 : 0, duration: 600 });
  $('toggleMapPitch').textContent = is3DView ? 'มุมมอง 2D' : 'มุมมอง 3D';
});


$('testSheets').addEventListener('click', async () => {
  try {
    const result = await api('/api/admin/test-sheets', { method: 'POST', body: '{}' });
    showToast(result.message);
  } catch (error) { showToast(error.message, true); }
});

$('testNotification').addEventListener('click', async () => {
  try {
    const result = await api('/api/admin/test-notification', { method: 'POST', body: '{}' });
    showToast(result.message);
  } catch (error) { showToast(error.message, true); }
});

$('sessionForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  if (button) { button.disabled = true; button.textContent = 'กำลังสร้าง QR...'; }
  try {
    const result = await api('/api/admin/sessions', {
      method: 'POST',
      body: JSON.stringify({
        subject: $('subject').value,
        room: $('room').value,
        expiresMinutes: Number($('expiresMinutes').value),
      }),
    });
    currentQrLink = result.checkinUrl;
    $('qrImage').src = result.qrImage;
    $('qrSubject').textContent = result.session.subject;
    $('qrRoom').textContent = result.session.room ? `ห้อง ${result.session.room}` : '';
    $('qrResult').classList.remove('hidden');
    startQrCountdown(result.session.expiresAt);
    await refreshDashboard();
    showToast('สร้าง QR สำเร็จ');
  } catch (error) { showToast(error.message, true); }
  finally { if (button) { button.disabled = false; button.textContent = '＋ สร้าง QR Code'; } }
});

function startQrCountdown(expiresAt) {
  clearInterval(qrTimer);
  const update = () => {
    const remaining = Math.max(0, expiresAt - Date.now());
    const mins = Math.floor(remaining / 60000);
    const secs = Math.floor((remaining % 60000) / 1000);
    $('qrCountdown').textContent = remaining ? `เหลือ ${mins}:${String(secs).padStart(2,'0')}` : 'QR หมดอายุแล้ว';
    if (!remaining) clearInterval(qrTimer);
  };
  update();
  qrTimer = setInterval(update, 1000);
}

$('copyQrLink').addEventListener('click', async () => {
  if (!currentQrLink) return;
  try {
    await navigator.clipboard.writeText(currentQrLink);
    showToast('คัดลอกลิงก์แล้ว');
  } catch {
    window.prompt('คัดลอกลิงก์นี้', currentQrLink);
  }
});
$('printQr').addEventListener('click', () => window.print());
$('refreshBtn').addEventListener('click', async () => {
  try { await refreshDashboard(); showToast('อัปเดตข้อมูลแล้ว'); }
  catch (error) { showToast(error.message, true); }
});

// If the admin session cookie is still valid, open the dashboard directly.
(async () => {
  try {
    showApp();
    await refreshDashboard();
  } catch {
    $('appPanel').classList.add('hidden');
    $('loginPanel').classList.remove('hidden');
    $('logoutBtn').classList.add('hidden');
  }
})();

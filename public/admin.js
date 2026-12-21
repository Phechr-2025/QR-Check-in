const $ = (id) => document.getElementById(id);
let currentQrLink = '';
let qrTimer = null;
let toastTimer = null;
let boundaryPoints = [];
let boundaryMap = null;
let boundaryMarkers = [];
let boundaryPolygon = null;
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
    else google.maps.event.trigger(boundaryMap, 'resize');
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
  for (const marker of boundaryMarkers) marker.setMap(null);
  boundaryMarkers = [];
  if (!mapLoaded || !boundaryMap) return;

  const path = boundaryPoints.map((point) => ({ lat: point.lat, lng: point.lng }));
  boundaryPolygon.setPath(path.length >= 3 ? path : []);
  boundaryPoints.forEach((point, index) => {
    const marker = new google.maps.Marker({
      map: boundaryMap,
      position: point,
      draggable: true,
      title: `จุดที่ ${index + 1} (ลากเพื่อย้ายตำแหน่ง)`,
      label: { text: String(index + 1), color: '#fff', fontWeight: '700' },
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 15, fillColor: '#087f5b', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 },
    });
    marker.addListener('dragend', () => {
      const moved = marker.getPosition();
      boundaryPoints[index] = { lat: Number(moved.lat().toFixed(7)), lng: Number(moved.lng().toFixed(7)) };
      renderBoundary();
    });
    boundaryMarkers.push(marker);
  });
}

let googleMapsLoader = null;

function loadGoogleMaps(apiKey) {
  if (window.google?.maps) return Promise.resolve();
  if (googleMapsLoader) return googleMapsLoader;
  googleMapsLoader = new Promise((resolve, reject) => {
    window.__qrAttendanceGoogleMapsReady = resolve;
    window.gm_authFailure = () => {
      $('boundaryStatus').textContent = 'Google Maps ปฏิเสธ API key หรือยังไม่ได้เปิด billing กรุณาตรวจการตั้งค่าใน Google Cloud';
    };
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&callback=__qrAttendanceGoogleMapsReady`;
    script.async = true;
    script.onerror = () => reject(new Error('โหลด Google Maps ไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตและ API key'));
    document.head.append(script);
  });
  return googleMapsLoader;
}

async function initializeBoundaryMap() {
  const container = $('attendanceMap');
  if (boundaryMap || !container) return;
  try {
    $('boundaryStatus').textContent = 'กำลังโหลดภาพดาวเทียม Google…';
    const config = await api('/api/public-config');
    if (!config.googleMapsApiKey) {
      $('boundaryStatus').textContent = 'ยังไม่ได้ตั้ง GOOGLE_MAPS_API_KEY ใน environment ของเซิร์ฟเวอร์';
      return;
    }
    await loadGoogleMaps(config.googleMapsApiKey);
    boundaryMap = new google.maps.Map(container, {
      center: { lat: 13.7563, lng: 100.5018 },
      zoom: 18,
      mapTypeId: google.maps.MapTypeId.SATELLITE,
      mapTypeControl: true,
      mapTypeControlOptions: { mapTypeIds: [google.maps.MapTypeId.SATELLITE, google.maps.MapTypeId.HYBRID] },
      streetViewControl: false,
      fullscreenControl: true,
      tilt: 45,
    });
    boundaryPolygon = new google.maps.Polygon({
      map: boundaryMap,
      paths: [],
      strokeColor: '#087f5b',
      strokeOpacity: 0.95,
      strokeWeight: 4,
      fillColor: '#16a36a',
      fillOpacity: 0.22,
      clickable: false,
    });
    boundaryMap.addListener('click', (event) => {
      if (boundaryPoints.length >= 100) return showToast('กำหนดจุดได้สูงสุด 100 จุด', true);
      boundaryPoints.push({ lat: Number(event.latLng.lat().toFixed(7)), lng: Number(event.latLng.lng().toFixed(7)) });
      renderBoundary();
    });
    mapLoaded = true;
    renderBoundary();
    $('boundaryStatus').textContent = 'Google ภาพดาวเทียมพร้อมใช้งาน · แตะเพื่อเพิ่มจุดได้';
    if (boundaryPoints.length) {
      const bounds = new google.maps.LatLngBounds();
      boundaryPoints.forEach((point) => bounds.extend(point));
      boundaryMap.fitBounds(bounds, 70);
    }
    google.maps.event.trigger(boundaryMap, 'resize');
  } catch (error) {
    console.error('สร้างแผนที่ Google ไม่สำเร็จ:', error);
    $('boundaryStatus').textContent = error.message || 'โหลด Google Maps ไม่สำเร็จ กรุณาตรวจ API key และ billing';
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
      if (boundaryMap) {
        boundaryMap.panTo(point);
        boundaryMap.setZoom(19);
        boundaryMap.setTilt(45);
      }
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
  boundaryMap.setTilt(is3DView ? 45 : 0);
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

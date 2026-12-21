const $ = (id) => document.getElementById(id);
let currentQrLink = '';
let qrTimer = null;
let toastTimer = null;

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
}

function setIntegrationVisibility() {
  const provider = $('notifyProvider').value;
  $('telegramFields').classList.toggle('hidden', provider !== 'telegram');
  $('lineFields').classList.toggle('hidden', provider !== 'line');
}

function fillSettings(s) {
  const fields = ['schoolName','baseUrl','centerLat','centerLng','radiusMeters','maxAccuracyMeters','spreadsheetId','sheetName','notifyProvider'];
  for (const field of fields) $(field).value = s[field] ?? '';
  $('telegramBotToken').value = '';
  $('telegramChatId').value = '';
  $('lineChannelAccessToken').value = '';
  $('lineChannelSecret').value = '';
  $('lineTargetId').value = '';
  $('lineTargets').replaceChildren();
  $('telegramSaved').textContent = s.hasTelegramBotToken || s.hasTelegramChatId ? 'มีข้อมูล Telegram บันทึกอยู่แล้ว (เว้นช่องลับว่างไว้เพื่อใช้ค่าเดิม)' : 'ยังไม่ได้บันทึกข้อมูล Telegram';
  $('lineSaved').textContent = s.hasLineChannelAccessToken || s.hasLineChannelSecret || s.hasLineTargetId ? 'มีข้อมูล LINE บันทึกอยู่แล้ว (เว้นช่องลับว่างไว้เพื่อใช้ค่าเดิม)' : 'ยังไม่ได้บันทึกข้อมูล LINE';
  $('schoolTitle').textContent = s.schoolName || 'ระบบเช็กชื่อเข้าเรียน';
  $('radiusSummary').textContent = `${s.radiusMeters || 0} ม.`;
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
    const values = [item.localTime, item.studentId, item.studentName, item.subject, Math.round(item.distanceMeters)];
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
  for (const field of ['schoolName','baseUrl','centerLat','centerLng','radiusMeters','maxAccuracyMeters','spreadsheetId','sheetName','notifyProvider','telegramBotToken','telegramChatId','lineChannelAccessToken','lineChannelSecret','lineTargetId']) {
    data[field] = $(field).value;
  }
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
    $('centerLat').value = position.coords.latitude.toFixed(7);
    $('centerLng').value = position.coords.longitude.toFixed(7);
    $('useCurrentLocation').disabled = false;
    showToast(`อ่านพิกัดสำเร็จ (±${Math.round(position.coords.accuracy)} เมตร)`);
  }, (error) => {
    $('useCurrentLocation').disabled = false;
    showToast(error.code === 1 ? 'กรุณาอนุญาตให้เว็บไซต์เข้าถึงตำแหน่ง' : 'อ่าน GPS ไม่สำเร็จ โปรดลองอีกครั้ง', true);
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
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

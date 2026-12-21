const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(window.location.search);
const token = params.get('token') || '';
let validSession = false;

function showError(message) {
  $('errorBox').textContent = message;
  $('errorBox').classList.remove('hidden');
  $('successBox').classList.add('hidden');
}

function setLoading(loading, text = 'กำลังตรวจสอบตำแหน่งกับขอบเขตพื้นที่และบันทึกการเช็กชื่อ...') {
  $('loadingState').classList.toggle('hidden', !loading);
  $('checkinForm').classList.toggle('hidden', loading || !validSession);
  $('loadingText').textContent = text;
  $('checkinBtn').disabled = loading;
}

async function loadSession() {
  if (!token) {
    showError('ไม่พบข้อมูล QR Code กรุณาสแกน QR จากครูอีกครั้ง');
    return;
  }
  try {
    const response = await fetch(`/api/session/${encodeURIComponent(token)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'QR ไม่ถูกต้อง');
    $('schoolName').textContent = data.schoolName || 'สถานศึกษา';
    $('subjectText').textContent = data.subject;
    $('roomText').textContent = data.room ? `ห้อง ${data.room}` : 'ไม่ได้ระบุห้อง';
    $('expiryText').textContent = `QR หมดอายุ ${new Date(data.expiresAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.`;
    $('sessionInfo').classList.remove('hidden');
    $('errorBox').classList.add('hidden');
    validSession = true;
    $('checkinForm').classList.remove('hidden');
  } catch (error) {
    showError(error.message);
  }
}

function readPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('เบราว์เซอร์นี้ไม่รองรับ GPS'));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
      }),
      (error) => {
        if (error.code === 1) reject(new Error('คุณยังไม่ได้อนุญาตให้เว็บไซต์เข้าถึงตำแหน่ง กรุณาเปิด Location และอนุญาตอีกครั้ง'));
        else if (error.code === 2) reject(new Error('อ่านตำแหน่ง GPS ไม่ได้ กรุณาเปิดบริการตำแหน่งแล้วลองอีกครั้ง'));
        else reject(new Error('อ่านตำแหน่งใช้เวลานานเกินไป กรุณาลองในบริเวณที่รับสัญญาณได้ดี'));
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

$('checkinForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('errorBox').classList.add('hidden');
  if (!validSession) return showError('QR ไม่ถูกต้อง กรุณาสแกนใหม่');
  const studentId = $('studentId').value.trim();
  const studentName = $('studentName').value.trim();
  if (!studentId || !studentName) return showError('กรุณากรอกรหัสนักเรียนและชื่อ-นามสกุล');
  setLoading(true);
  try {
    const position = await readPosition();
    const response = await fetch('/api/checkin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, studentId, studentName, ...position }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'เช็กชื่อไม่สำเร็จ');
    $('successText').textContent = `บันทึกเวลา ${data.localTime} น. เรียบร้อยแล้ว`;
    if (data.notificationWarning) {
      $('successText').textContent += ' (บันทึกลงชีตแล้ว แต่ส่งแจ้งเตือนไม่สำเร็จ กรุณาแจ้งครู)';
    }
    $('successBox').classList.remove('hidden');
    $('checkinForm').classList.add('hidden');
  } catch (error) {
    setLoading(false);
    showError(error.message);
  } finally {
    $('checkinBtn').disabled = false;
  }
});

loadSession();

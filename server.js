require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
const BASE_URL = (process.env.BASE_URL || (railwayDomain ? `https://${railwayDomain}` : `http://localhost:${PORT}`)).replace(/\/$/, '');
const DATA_FILE = path.resolve(process.env.DATA_FILE || './data.json');
// Railway supplies PORT automatically. Keep the app reachable while the owner
// is still filling in environment variables; /setup explains what is missing.
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
function missingSettings() {
  const missing = [];
  if (!getSheetId()) missing.push('GOOGLE_SHEET_ID');
  const credential = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (credential && credential.trim().startsWith('{')) {
    try { JSON.parse(credential); } catch { missing.push('GOOGLE_SERVICE_ACCOUNT_JSON (JSON ไม่ถูกต้อง)'); }
  } else if (!data.settings?.serviceAccountJson) {
    const keyFile = path.resolve(credential || './service-account.json');
    if (!fs.existsSync(keyFile)) missing.push('GOOGLE_SERVICE_ACCOUNT_JSON (เพิ่ม service-account.json หรือกำหนด JSON ในตัวแปร)');
  }
  return missing;
}
function getSheetId() { return process.env.GOOGLE_SHEET_ID || data.settings?.googleSheetId || ''; }
function getServiceAccount() {
  const configured = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (configured?.trim().startsWith('{')) return configured;
  if (data.settings?.serviceAccountJson) return data.settings.serviceAccountJson;
  return configured || './service-account.json';
}

app.use(helmet({ contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), "script-src": ["'self'", "https://cdn.jsdelivr.net"], "style-src": ["'self'", "'unsafe-inline'"], "img-src": ["'self'", "data:"] } } }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(session({ secret: SESSION_SECRET, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000 } }));

function loadData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return { users: [] }; }
}
let data = loadData();
function saveData() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DATA_FILE);
}
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function verifyPassword(password, encoded) {
  const [salt, hex] = (encoded || '').split(':');
  if (!salt || !hex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function tokenFor(user) {
  const payload = Buffer.from(user.id).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function getUserByToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(parts[0]).digest();
  let got;
  try { got = Buffer.from(parts[1], 'base64url'); } catch { return null; }
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;
  let id;
  try { id = Buffer.from(parts[0], 'base64url').toString(); } catch { return null; }
  return data.users.find(u => u.id === id && u.active) || null;
}
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function page(title, body) {
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
  *{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f3f6fb;color:#192337;margin:0}header{background:#fff;border-bottom:1px solid #e1e7f0;padding:16px max(20px,calc((100% - 960px)/2));display:flex;justify-content:space-between;align-items:center}main{max-width:960px;margin:36px auto;padding:0 18px}.card{background:white;border:1px solid #e1e7f0;border-radius:16px;padding:24px;margin:16px 0;box-shadow:0 5px 20px #1e365008}h1{font-size:26px;margin:0 0 8px}h2{font-size:19px;margin-top:0}p{color:#59667a;line-height:1.55}label{display:block;margin:12px 0 5px;font-weight:600}input{font:inherit;padding:11px 12px;border:1px solid #cbd5e1;border-radius:9px;width:100%;max-width:440px}button,.btn{font:inherit;border:0;border-radius:9px;background:#185adb;color:#fff;padding:10px 16px;cursor:pointer;text-decoration:none;display:inline-block;margin-top:14px}button.secondary,.btn.secondary{background:#edf2fa;color:#23344f}button.danger{background:#b42318}form.inline{display:inline}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:11px 8px;border-bottom:1px solid #e9edf3;vertical-align:top}th{color:#59667a;font-size:13px}.notice{padding:12px 14px;background:#fff4d6;border-radius:9px;color:#674d00}.error{background:#feeceb;color:#9d261d}.success{background:#e8f7ed;color:#126132}.qr{text-align:center}.qr img{width:240px;height:240px}small{color:#657187}nav{display:flex;gap:12px;align-items:center}.muted{color:#718096}@media(max-width:650px){table{font-size:13px}th,td{padding:8px 4px}.card{padding:18px}header{padding:14px 18px}}
  </style><header><strong>เช็คชื่อด้วย QR</strong><nav>${body.nav || ''}</nav></header><main>${body.html}</main></html>`;
}
const adminNav = '<a class="btn secondary" href="/admin">หลังบ้าน</a><form class="inline" method="post" action="/logout"><button class="secondary">ออกจากระบบ</button></form>';
function adminOnly(req, res, next) { if (!req.session.admin) return res.redirect('/admin/login'); next(); }
function loginOnly(req, res, next) { if (!req.session.userId) return res.redirect('/login'); next(); }
let sheets;
function getSheets() {
  if (sheets) return sheets;
  let auth;
  const raw = getServiceAccount();
  if (raw && raw.trim().startsWith('{')) auth = new google.auth.GoogleAuth({ credentials: JSON.parse(raw), scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  else auth = new google.auth.GoogleAuth({ keyFile: path.resolve(raw || './service-account.json'), scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  sheets = google.sheets({ version: 'v4', auth });
  return sheets;
}
async function appendAttendance(user) {
  const api = getSheets();
  const response = await api.spreadsheets.values.append({ spreadsheetId: getSheetId(), range: 'Attendance!A:D', valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS', requestBody: { values: [[new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }), user.id, user.name, 'เช็คชื่อแล้ว']] } });
  return response.data;
}

app.get('/setup', (req, res) => {
  const missing = missingSettings();
  const list = missing.length ? `<p>ยังตั้งค่าไม่ครบ เว็บเปิดใช้งานได้แล้ว แต่ระบบล็อกอินและเช็คชื่อจะพร้อมหลังเพิ่มค่าเหล่านี้ใน Railway → Variables:</p><ul>${missing.map(x => `<li><code>${esc(x)}</code></li>`).join('')}</ul>` : '<p class="notice success">ตั้งค่าหลักครบแล้ว ลองเข้าสู่ระบบผู้ดูแลได้เลย</p>';
  res.send(page('ตั้งค่าเว็บเช็คชื่อ', { html: `<section class="card"><h1>เว็บเช็คชื่อ QR</h1>${list}<p>พอร์ต: ${PORT} · URL: ${esc(BASE_URL)}</p><p>ตั้งค่าเสร็จแล้วให้รีสตาร์ตหรือรอ Railway deploy ใหม่</p><a class="btn" href="/admin/login">เข้าสู่ระบบผู้ดูแล</a></section>` }));
});
app.get('/', (req, res) => res.redirect(missingSettings().length ? '/setup' : req.session.admin ? '/admin' : req.session.userId ? '/me' : '/login'));
app.get('/admin/login', (req, res) => {
  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) return res.send(page('ตั้งค่าผู้ดูแล', { html: '<section class="card"><h1>ตั้งค่าผู้ดูแล</h1><p class="notice">กำหนด ADMIN_USERNAME และ ADMIN_PASSWORD ใน Railway Variables ก่อน</p><a href="/setup">ดูสถานะการตั้งค่า</a></section>' }));
  res.send(page('เข้าสู่ระบบผู้ดูแล', { html: `<section class="card"><h1>เข้าสู่ระบบผู้ดูแล</h1><form method="post"><label>ชื่อผู้ใช้</label><input name="username" required autocomplete="username"><label>รหัสผ่าน</label><input name="password" type="password" required autocomplete="current-password"><button>เข้าสู่ระบบ</button></form></section>` }));
});
app.post('/admin/login', (req, res) => {
  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) return res.redirect('/setup');
  const supplied = crypto.createHash('sha256').update(String(req.body.password || '')).digest();
  const configured = crypto.createHash('sha256').update(String(process.env.ADMIN_PASSWORD)).digest();
  if (req.body.username !== process.env.ADMIN_USERNAME || !crypto.timingSafeEqual(supplied, configured)) return res.status(401).send(page('เข้าสู่ระบบ', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</p><a href="/admin/login">ลองอีกครั้ง</a></section>' }));
  req.session.admin = true; res.redirect('/admin');
});
app.get('/admin', adminOnly, (req, res) => {
  const rows = data.users.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${u.active ? 'ใช้งาน' : 'ปิดใช้งาน'}</td><td><a href="/admin/qr/${encodeURIComponent(u.id)}">ดู QR</a> · <form class="inline" method="post" action="/admin/toggle/${encodeURIComponent(u.id)}"><button class="secondary">${u.active ? 'ปิดบัญชี' : 'เปิดบัญชี'}</button></form> <form class="inline" method="post" action="/admin/delete/${encodeURIComponent(u.id)}" onsubmit="return confirm('ลบบัญชีนี้?')"><button class="danger">ลบ</button></form></td></tr>`).join('');
  const html = `<section class="card"><h1>จัดการผู้เข้าร่วม</h1><p>สร้างบัญชีและ QR สำหรับให้ผู้เข้าร่วมเช็คชื่อ</p><form method="post" action="/admin/users"><label>ชื่อที่จะแสดงในชีต</label><input name="name" required maxlength="100"><label>ชื่อผู้ใช้</label><input name="username" required maxlength="60" autocomplete="off"><label>รหัสผ่าน</label><input name="password" type="password" required minlength="8" autocomplete="new-password"><button>เพิ่มผู้เข้าร่วม</button></form></section><section class="card"><h2>บัญชีทั้งหมด (${data.users.length})</h2>${rows ? `<table><thead><tr><th>ชื่อ</th><th>ผู้ใช้</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>ยังไม่มีผู้เข้าร่วม</p>'}</section><section class="card"><h2>ตั้งค่า Google Sheets</h2><p>กรอกภายหลังได้ แชร์ชีตให้ Service Account ด้วยสิทธิ์ Editor และสร้างแท็บชื่อ <b>Attendance</b> (คอลัมน์ A: เวลา, B: รหัส, C: ชื่อ, D: สถานะ)</p><form method="post" action="/admin/settings"><label>Google Sheet ID</label><input name="sheetId" value="${esc(process.env.GOOGLE_SHEET_ID || data.settings?.googleSheetId || '')}" placeholder="ID จาก URL ของชีต"><label>Service Account JSON</label><textarea name="serviceAccountJson" rows="8" style="font:13px ui-monospace,monospace;width:100%;max-width:700px;padding:12px;border:1px solid #cbd5e1;border-radius:9px" placeholder="วาง JSON key ที่นี่${process.env.GOOGLE_SERVICE_ACCOUNT_JSON ? ' (ตั้งค่าผ่าน Railway Variables อยู่แล้ว)' : ''}"></textarea><small>เก็บไว้ในไฟล์ข้อมูลของแอป ห้ามแชร์ JSON นี้ให้ผู้อื่น</small><br><button>บันทึกการตั้งค่า</button></form><form method="post" action="/admin/sheet"><button class="secondary">สร้างหัวตาราง / ตรวจการเชื่อมต่อ</button></form></section>`;
  res.send(page('หลังบ้าน', { html, nav: adminNav }));
});
app.post('/admin/users', adminOnly, (req, res) => {
  const name = String(req.body.name || '').trim(), username = String(req.body.username || '').trim().toLowerCase(), password = String(req.body.password || '');
  if (!name || !/^[a-zA-Z0-9_.-]{3,60}$/.test(username) || password.length < 8) return res.status(400).send(page('ข้อมูลไม่ถูกต้อง', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้ต้องมี 3–60 ตัวอักษร (อังกฤษ/ตัวเลข/._-) และรหัสผ่านอย่างน้อย 8 ตัว</p><a href="/admin">กลับ</a></section>', nav: adminNav }));
  if (data.users.some(u => u.username === username)) return res.status(409).send(page('ชื่อซ้ำ', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้นี้มีแล้ว</p><a href="/admin">กลับ</a></section>', nav: adminNav }));
  data.users.push({ id: crypto.randomUUID(), name, username, passwordHash: hashPassword(password), active: true, createdAt: new Date().toISOString() }); saveData(); res.redirect('/admin');
});
app.post('/admin/toggle/:id', adminOnly, (req, res) => { const u = data.users.find(x => x.id === req.params.id); if (u) u.active = !u.active; saveData(); res.redirect('/admin'); });
app.post('/admin/delete/:id', adminOnly, (req, res) => { data.users = data.users.filter(x => x.id !== req.params.id); saveData(); res.redirect('/admin'); });
app.get('/admin/qr/:id', adminOnly, async (req, res) => {
  const u = data.users.find(x => x.id === req.params.id); if (!u) return res.sendStatus(404);
  const token = tokenFor(u), link = `${BASE_URL}/checkin/${token}`;
  const qr = await require('qrcode').toDataURL(link, { margin: 2, width: 320 });
  res.send(page(`QR ${u.name}`, { nav: adminNav, html: `<section class="card qr"><h1>QR สำหรับ ${esc(u.name)}</h1><p>ให้ผู้เข้าร่วมล็อกอินแล้วเปิดหน้านี้ หรือสแกน QR เพื่อไปหน้าเช็คชื่อ</p><img src="${qr}" alt="QR เช็คชื่อ"><p><a class="btn" href="${link}">เปิดหน้าเช็คชื่อ</a></p><small>เก็บ QR นี้ไว้กับผู้เข้าร่วม อย่าเผยแพร่สาธารณะ</small></section>` }));
});
app.post('/admin/sheet', adminOnly, async (req, res) => {
  try { const api = getSheets(); await api.spreadsheets.values.update({ spreadsheetId: getSheetId(), range: 'Attendance!A1:D1', valueInputOption: 'RAW', requestBody: { values: [['เวลา (ไทย)', 'รหัสผู้เข้าร่วม', 'ชื่อ', 'สถานะ']] } }); res.send(page('เชื่อมต่อแล้ว', { nav: adminNav, html: '<section class="card"><p class="notice success">เชื่อมต่อชีตสำเร็จ และเตรียมหัวตารางแล้ว</p><a href="/admin">กลับหลังบ้าน</a></section>' })); }
  catch (e) { console.error('Sheets setup failed:', e.message); res.status(502).send(page('เชื่อมต่อชีตไม่สำเร็จ', { nav: adminNav, html: '<section class="card"><p class="notice error">เชื่อมต่อไม่สำเร็จ ตรวจ GOOGLE_SHEET_ID, service-account.json และสิทธิ์แชร์ชีต แล้วลองใหม่</p><a href="/admin">กลับ</a></section>' })); }
});
app.post('/admin/settings', adminOnly, (req, res) => {
  const sheetId = String(req.body.sheetId || '').trim();
  const jsonText = String(req.body.serviceAccountJson || '').trim();
  data.settings ||= {};
  if (jsonText) {
    try {
      const credentials = JSON.parse(jsonText);
      if (!credentials.client_email || !credentials.private_key) throw new Error('invalid');
      data.settings.serviceAccountJson = JSON.stringify(credentials);
    } catch {
      return res.status(400).send(page('JSON ไม่ถูกต้อง', { nav: adminNav, html: '<section class="card"><p class="notice error">Service Account JSON ไม่ถูกต้อง หรือไม่มี client_email / private_key</p><a href="/admin">กลับไปแก้ไข</a></section>' }));
    }
  }
  if (sheetId) data.settings.googleSheetId = sheetId;
  saveData(); sheets = null;
  res.redirect('/admin');
});
app.get('/login', (req, res) => res.send(page('เข้าสู่ระบบผู้เข้าร่วม', { html: `<section class="card"><h1>เข้าสู่ระบบผู้เข้าร่วม</h1><p>เข้าสู่ระบบเพื่อเปิด QR เช็คชื่อของคุณ</p><form method="post"><label>ชื่อผู้ใช้</label><input name="username" required autocomplete="username"><label>รหัสผ่าน</label><input name="password" type="password" required autocomplete="current-password"><button>เข้าสู่ระบบ</button></form><p><a href="/admin/login">เข้าสู่ระบบผู้ดูแล</a></p></section>` })));
app.post('/login', (req, res) => { const u = data.users.find(x => x.username === String(req.body.username || '').trim().toLowerCase() && x.active); if (!u || !verifyPassword(String(req.body.password || ''), u.passwordHash)) return res.status(401).send(page('เข้าสู่ระบบ', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</p><a href="/login">ลองอีกครั้ง</a></section>' })); req.session.userId = u.id; res.redirect('/me'); });
app.get('/me', loginOnly, async (req, res) => { const u = data.users.find(x => x.id === req.session.userId && x.active); if (!u) { req.session.destroy(() => res.redirect('/login')); return; } const link = `${BASE_URL}/checkin/${tokenFor(u)}`; const qr = await require('qrcode').toDataURL(link, { margin: 2, width: 320 }); res.send(page('QR เช็คชื่อของฉัน', { nav: '<form class="inline" method="post" action="/logout"><button class="secondary">ออกจากระบบ</button></form>', html: `<section class="card qr"><h1>สวัสดี ${esc(u.name)}</h1><p>แสดง QR นี้ให้ผู้จัดงานสแกน หรือใช้กล้องมือถือสแกน QR ของคุณ</p><img src="${qr}" alt="QR เช็คชื่อของฉัน"><p><a class="btn" href="${link}">เช็คชื่อจากอุปกรณ์นี้</a></p></section>` })); });
app.get('/checkin/:token', (req, res) => { const u = getUserByToken(req.params.token); if (!u) return res.status(404).send(page('QR ไม่ถูกต้อง', { html: '<section class="card"><h1>QR นี้ใช้ไม่ได้</h1><p>บัญชีอาจถูกปิด หรือ QR ไม่ถูกต้อง กรุณาติดต่อผู้จัดงาน</p></section>' })); res.send(page('ยืนยันเช็คชื่อ', { html: `<section class="card"><h1>ยืนยันเช็คชื่อ</h1><p>กำลังเช็คชื่อให้ <b>${esc(u.name)}</b></p><form method="post"><button>ยืนยันเช็คชื่อ</button></form></section>` })); });
app.post('/checkin/:token', async (req, res) => { const u = getUserByToken(req.params.token); if (!u) return res.status(404).send(page('QR ไม่ถูกต้อง', { html: '<section class="card"><h1>QR นี้ใช้ไม่ได้</h1></section>' })); try { await appendAttendance(u); res.send(page('เช็คชื่อสำเร็จ', { html: `<section class="card"><h1>เช็คชื่อสำเร็จ ✓</h1><p>บันทึกชื่อ <b>${esc(u.name)}</b> ลง Google Sheets แล้ว</p></section>` })); } catch (e) { console.error('Attendance append failed:', e.message); res.status(502).send(page('บันทึกไม่สำเร็จ', { html: '<section class="card"><h1>บันทึกไม่สำเร็จ</h1><p>เชื่อมต่อชีตไม่ได้ กรุณาแจ้งผู้จัดงาน</p></section>' })); } });
app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));
app.listen(PORT, () => console.log(`QR check-in ready at ${BASE_URL}`));

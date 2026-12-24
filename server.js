require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const config = require('./config');

const app = express();
const PORT = config.port;
const BASE_URL = config.baseUrl || `http://localhost:${PORT}`;
const DATA_FILE = path.resolve(config.dataFile);
// Railway supplies PORT automatically. Keep the app reachable while the owner
// is still filling in environment variables; /setup explains what is missing.
const SESSION_SECRET = config.sessionSecret;
function missingSettings() {
  const missing = [];
  if (!getSheetId()) missing.push('GOOGLE_SHEET_ID');
  const credential = config.googleServiceAccountJson;
  if (credential && credential.trim().startsWith('{')) {
    try { JSON.parse(credential); } catch { missing.push('GOOGLE_SERVICE_ACCOUNT_JSON (JSON ไม่ถูกต้อง)'); }
  } else if (!data.settings?.serviceAccountJson) {
    const keyFile = path.resolve(credential || './service-account.json');
    if (!fs.existsSync(keyFile)) missing.push('GOOGLE_SERVICE_ACCOUNT_JSON (เพิ่ม service-account.json หรือกำหนด JSON ในตัวแปร)');
  }
  return missing;
}
function getSheetId() { return config.googleSheetId || data.settings?.googleSheetId || ''; }
function getServiceAccount() {
  const configured = config.googleServiceAccountJson;
  if (configured?.trim().startsWith('{')) return configured;
  if (data.settings?.serviceAccountJson) return data.settings.serviceAccountJson;
  return configured || './service-account.json';
}

app.use(helmet({ contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), "script-src": ["'self'", "https://cdn.jsdelivr.net"], "style-src": ["'self'", "'unsafe-inline'"], "img-src": ["'self'", "data:"] } } }));
// Railway and other hosts terminate HTTPS at a reverse proxy. Trust the proxy
// so express-session can correctly issue Secure cookies on the forwarded HTTPS request.
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(session({ secret: SESSION_SECRET, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 8 * 60 * 60 * 1000 } }));

function loadData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return { users: [] }; }
}
let data = loadData();
data.users ||= [];
data.attendance ||= [];
data.settings ||= {};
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
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · QR Check-in</title><style>
  :root{color-scheme:light;--ink:#17243b;--muted:#64748b;--line:#e3e9f2;--blue:#3659d9;--blue-dark:#2949c4;--surface:#fff;--bg:#f5f7fb}*{box-sizing:border-box}body{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(900px 420px at 10% -10%,#e6ecff 0,transparent 65%),var(--bg);color:var(--ink);margin:0;min-height:100vh}header{position:sticky;top:0;z-index:5;background:#ffffffed;backdrop-filter:blur(14px);border-bottom:1px solid var(--line);min-height:76px;padding:12px max(22px,calc((100% - 1120px)/2));display:flex;justify-content:space-between;align-items:center;gap:20px}.brand{display:flex;align-items:center;gap:11px;color:var(--ink);text-decoration:none;white-space:nowrap}.brand-icon{width:38px;height:38px;border-radius:12px;display:grid;place-items:center;background:linear-gradient(135deg,#4667ec,#6e58cf);color:white;font-weight:800;font-size:20px;box-shadow:0 5px 13px #4761d936}.brand-copy{display:grid;gap:1px}.brand-copy strong{font-size:15px;letter-spacing:-.2px}.brand-copy small{font-size:9px;letter-spacing:1.1px;color:#8290a5;font-weight:700}main{max-width:1120px;margin:34px auto;padding:0 22px 48px}.card{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:25px;margin:16px 0;box-shadow:0 10px 28px #23324b08}h1{font-size:27px;letter-spacing:-.7px;margin:0 0 8px}h2{font-size:18px;letter-spacing:-.25px;margin:0 0 14px}p{color:var(--muted);line-height:1.6}label{display:block;margin:15px 0 6px;font-size:14px;font-weight:650;color:#31415a}input,textarea{font:inherit;padding:11px 13px;border:1px solid #d5deea;border-radius:10px;background:#fff;color:var(--ink);width:100%;max-width:460px;outline:none;transition:border-color .15s,box-shadow .15s}input:focus,textarea:focus{border-color:#7187eb;box-shadow:0 0 0 3px #4864e51c}input[type=date]{max-width:250px}button,.btn{font:inherit;font-size:14px;font-weight:650;border:1px solid transparent;border-radius:10px;background:var(--blue);color:#fff;padding:10px 16px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;margin-top:14px;transition:background .15s,transform .15s,box-shadow .15s}button:hover,.btn:hover{background:var(--blue-dark);box-shadow:0 5px 14px #3659d92e;transform:translateY(-1px)}button.secondary,.btn.secondary{background:#f0f3fa;border-color:#e6eaf2;color:#31415a}button.secondary:hover,.btn.secondary:hover{background:#e7ecf6}button.danger{background:#fff2f1;border-color:#f8d8d5;color:#b42318}button.danger:hover{background:#ffe5e2}form.inline{display:inline}table{width:100%;border-collapse:separate;border-spacing:0;font-size:14px}th,td{text-align:left;padding:13px 10px;border-bottom:1px solid #edf0f5;vertical-align:middle}th{color:#8290a5;font-size:11px;text-transform:uppercase;letter-spacing:.55px;background:#fafbfd}tbody tr:hover{background:#f9fbff}th:first-child{border-radius:9px 0 0 0}th:last-child{border-radius:0 9px 0 0}.notice{padding:13px 15px;background:#fff7e1;border:1px solid #f5e7ba;border-radius:11px;color:#765510}.error{background:#fff1f0;border-color:#f5d2cf;color:#a6342c}.success{background:#edf9f1;border-color:#d5efdd;color:#176a36}.qr{text-align:center;padding:38px 24px}.qr img{width:250px;height:250px;object-fit:contain;background:white;border:1px solid var(--line);border-radius:16px;padding:8px;box-shadow:0 8px 24px #263a5b12}small{color:#8491a5}nav{display:flex;gap:7px;align-items:center;flex-wrap:wrap}nav a{font-size:13px;font-weight:600;color:#52617a;text-decoration:none;padding:9px 11px;border-radius:9px}nav a:hover{background:#f1f4fa;color:var(--blue)}nav form button{margin:0;padding:8px 11px;font-size:12px}.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:20px}.stats article{padding:19px;background:linear-gradient(145deg,#f8faff,#f0f4ff);border:1px solid #e7ecfa;border-radius:14px}.stats b,.stats span{display:block}.stats b{font-size:31px;line-height:1.2;letter-spacing:-1px;color:#293e9c}.stats span{font-size:13px;color:#74829a;margin-top:5px}.pill{background:#e9f8ef;color:#176a36;border-radius:30px;padding:5px 10px;font-size:12px;font-weight:650}.pill.off{background:#f1f3f6;color:#68758a}.auth-layout{min-height:calc(100vh - 76px);display:grid;align-content:center}.auth-layout .card{width:min(100%,460px);margin:0 auto;padding:30px}.auth-layout input{max-width:none}.auth-layout button{width:100%;margin-top:20px}.qr+.card{margin-top:12px}@media(max-width:760px){main{margin:22px auto;padding:0 15px 32px}header{padding:11px 15px;min-height:68px;align-items:flex-start;flex-direction:column;gap:9px}nav{width:100%;gap:3px;overflow-x:auto;flex-wrap:nowrap;padding-bottom:2px}nav a{white-space:nowrap;font-size:12px;padding:8px}.card{padding:19px;border-radius:15px}h1{font-size:24px}table{font-size:12px;min-width:560px}th,td{padding:10px 7px}.stats{grid-template-columns:1fr;gap:9px}.stats article{padding:14px}.auth-layout{min-height:calc(100vh - 115px)}.auth-layout .card{padding:23px}.qr{padding:28px 15px}.qr img{width:220px;height:220px}}
  </style><header><a class="brand" href="/"><span class="brand-icon">✓</span><span class="brand-copy"><strong>QR Check-in</strong><small>ATTENDANCE WORKSPACE</small></span></a><nav>${body.nav || ''}</nav></header><main class="${esc(body.class || '')}">${body.html}</main></html>`;
}
const adminNav = '<a href="/admin">ภาพรวม</a><a href="/admin/users">ผู้เข้าร่วม</a><a href="/admin/attendance">ประวัติ</a><a href="/admin/settings">ตั้งค่า</a><form class="inline" method="post" action="/logout"><button class="secondary">ออกจากระบบ</button></form>';
function adminOnly(req, res, next) { if (!req.session.admin) return res.redirect('/admin/login?error=session'); next(); }
function loginOnly(req, res, next) { if (!req.session.userId) return res.redirect('/login?error=session'); next(); }
function establishSession(req, res, key, value, destination) {
  const loginPath = key === 'admin' ? '/admin/login' : '/login';
  req.session.regenerate(err => {
    if (err) return res.status(500).send(page('เข้าสู่ระบบไม่สำเร็จ', { html: `<section class="card"><p class="notice error">สร้าง session ไม่สำเร็จ กรุณาลองใหม่</p><a href="${loginPath}">กลับไปเข้าสู่ระบบ</a></section>` }));
    req.session[key] = value;
    req.session.save(saveErr => {
      if (saveErr) return res.status(500).send(page('เข้าสู่ระบบไม่สำเร็จ', { html: `<section class="card"><p class="notice error">บันทึก session ไม่สำเร็จ กรุณาลองใหม่</p><a href="${loginPath}">กลับไปเข้าสู่ระบบ</a></section>` }));
      res.redirect(destination);
    });
  });
}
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
function bangkokDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function todayAttendance() { return data.attendance.filter(a => a.day === bangkokDate()); }
function attendanceTable(items) {
  if (!items.length) return '<p>ยังไม่มีประวัติเช็คชื่อ</p>';
  return `<div style="overflow:auto"><table><thead><tr><th>เวลา</th><th>ชื่อ</th><th>ชื่อผู้ใช้</th><th>รหัส</th></tr></thead><tbody>${items.map(a => `<tr><td>${esc(a.time)}</td><td>${esc(a.name)}</td><td>${esc(a.username)}</td><td><code>${esc(a.userId)}</code></td></tr>`).join('')}</tbody></table></div>`;
}

app.get('/setup', (req, res) => {
  const missing = missingSettings();
  const list = missing.length ? `<p>เว็บและหลังบ้านเข้าใช้งานได้แล้ว แต่การเช็คชื่อจะบันทึกลงชีตไม่ได้จนกว่าจะตั้งค่าเหล่านี้:</p><ul>${missing.map(x => `<li><code>${esc(x)}</code></li>`).join('')}</ul>` : '<p class="notice success">ตั้งค่า Google Sheets ครบแล้ว</p>';
  res.send(page('ตั้งค่าเว็บเช็คชื่อ', { html: `<section class="card"><h1>เว็บเช็คชื่อ QR</h1>${list}<p>พอร์ต: ${PORT} · URL: ${esc(BASE_URL)}</p><p>ตั้งค่าเสร็จแล้วให้รีสตาร์ตหรือรอ Railway deploy ใหม่</p><a class="btn" href="/admin/login">เข้าสู่ระบบผู้ดูแล</a></section>` }));
});
app.get('/', (req, res) => res.redirect(missingSettings().length ? '/setup' : req.session.admin ? '/admin' : req.session.userId ? '/me' : '/login'));
app.get('/admin/login', (req, res) => {
  const notice = req.query.error === 'session' ? '<p class="notice error">เซสชันหมดอายุหรือ cookie ไม่ถูกบันทึก กรุณาเข้าสู่ระบบใหม่</p>' : '';
  res.send(page('เข้าสู่ระบบผู้ดูแล', { class: 'auth-layout', html: `<section class="card"><h1>ยินดีต้อนรับ</h1><p>เข้าสู่ระบบผู้ดูแลเพื่อจัดการรายชื่อและการเช็คชื่อ</p>${notice}<form method="post"><label>ชื่อผู้ใช้</label><input name="username" required autocomplete="username"><label>รหัสผ่าน</label><input name="password" type="password" required autocomplete="current-password"><button>เข้าสู่ระบบ</button></form></section>` }));
});
app.post('/admin/login', (req, res) => {
  const supplied = crypto.createHash('sha256').update(String(req.body.password || '')).digest();
  const configured = crypto.createHash('sha256').update(String(config.adminPassword)).digest();
  if (req.body.username !== config.adminUsername || !crypto.timingSafeEqual(supplied, configured)) return res.status(401).send(page('เข้าสู่ระบบ', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</p><a href="/admin/login">ลองอีกครั้ง</a></section>' }));
  establishSession(req, res, 'admin', true, '/admin');
});
app.get('/admin', adminOnly, (req, res) => {
  const active = data.users.filter(u => u.active).length;
  const connected = missingSettings().length === 0;
  const html = `<section class="card"><h1>ภาพรวม</h1><p>ระบบจัดการผู้เข้าร่วมและเช็คชื่อด้วย QR</p><div class="stats"><article><b>${data.users.length}</b><span>บัญชีทั้งหมด</span></article><article><b>${active}</b><span>บัญชีใช้งาน</span></article><article><b>${todayAttendance().length}</b><span>เช็คชื่อวันนี้</span></article></div></section><section class="card"><h2>สถานะ Google Sheets</h2><p class="notice ${connected ? 'success' : ''}">${connected ? 'พร้อมบันทึกข้อมูลลงชีต' : `ยังตั้งค่าไม่ครบ: ${missingSettings().map(esc).join(', ')}`}</p><a class="btn" href="/admin/settings">${connected ? 'จัดการการเชื่อมต่อ' : 'ตั้งค่า Google Sheets'}</a></section><section class="card"><h2>เช็คชื่อล่าสุดวันนี้</h2>${attendanceTable(todayAttendance().slice().reverse().slice(0, 10))}<a class="btn secondary" href="/admin/attendance">ดูประวัติทั้งหมด</a></section><section class="card"><h2>ทางลัด</h2><a class="btn" href="/admin/users">จัดการผู้เข้าร่วม</a> <a class="btn secondary" href="/admin/settings">ตั้งค่า Google Sheets</a></section>`;
  res.send(page('ภาพรวม', { html, nav: adminNav }));
});
app.get('/admin/users', adminOnly, (req, res) => {
  const term = String(req.query.q || '').trim().toLowerCase();
  const users = data.users.filter(u => !term || `${u.name} ${u.username}`.toLowerCase().includes(term));
  const rows = users.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${u.active ? '<span class="pill">ใช้งาน</span>' : '<span class="pill off">ปิดใช้งาน</span>'}</td><td><a href="/admin/qr/${encodeURIComponent(u.id)}">QR</a> · <a href="/admin/users/${encodeURIComponent(u.id)}/edit">แก้ไข</a> · <form class="inline" method="post" action="/admin/toggle/${encodeURIComponent(u.id)}"><button class="secondary">${u.active ? 'ปิดบัญชี' : 'เปิดบัญชี'}</button></form> <form class="inline" method="post" action="/admin/delete/${encodeURIComponent(u.id)}" onsubmit="return confirm('ลบบัญชีนี้?')"><button class="danger">ลบ</button></form></td></tr>`).join('');
  const html = `<section class="card"><h1>ผู้เข้าร่วม</h1><p>สร้างบัญชี จัดการสถานะ และเปิด QR รายบุคคล</p><form method="post" action="/admin/users"><label>ชื่อที่จะแสดงในชีต</label><input name="name" required maxlength="100"><label>ชื่อผู้ใช้ (อังกฤษ/ตัวเลข/._-)</label><input name="username" required minlength="3" maxlength="60" autocomplete="off"><label>รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)</label><input name="password" type="password" required minlength="8" autocomplete="new-password"><button>เพิ่มผู้เข้าร่วม</button></form></section><section class="card"><h2>บัญชี (${users.length} จาก ${data.users.length})</h2><form method="get"><input name="q" value="${esc(req.query.q || '')}" placeholder="ค้นหาชื่อหรือชื่อผู้ใช้"><button class="secondary">ค้นหา</button> <a href="/admin/users">ล้าง</a></form>${rows ? `<div style="overflow:auto"><table><thead><tr><th>ชื่อ</th><th>ผู้ใช้</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>ไม่พบบัญชี</p>'}</section>`;
  res.send(page('ผู้เข้าร่วม', { html, nav: adminNav }));
});
app.get('/admin/users/:id/edit', adminOnly, (req, res) => {
  const u = data.users.find(x => x.id === req.params.id); if (!u) return res.sendStatus(404);
  res.send(page('แก้ไขผู้เข้าร่วม', { nav: adminNav, html: `<section class="card"><h1>แก้ไขบัญชี</h1><form method="post"><label>ชื่อ</label><input name="name" value="${esc(u.name)}" required maxlength="100"><label>ชื่อผู้ใช้</label><input name="username" value="${esc(u.username)}" required minlength="3" maxlength="60"><label>รหัสผ่านใหม่ (เว้นว่างหากไม่เปลี่ยน)</label><input name="password" type="password" minlength="8" autocomplete="new-password"><button>บันทึก</button> <a class="btn secondary" href="/admin/users">ยกเลิก</a></form></section>` }));
});
app.post('/admin/users/:id/edit', adminOnly, (req, res) => {
  const u = data.users.find(x => x.id === req.params.id); if (!u) return res.sendStatus(404);
  const name = String(req.body.name || '').trim(), username = String(req.body.username || '').trim().toLowerCase(), password = String(req.body.password || '');
  if (!name || !/^[a-zA-Z0-9_.-]{3,60}$/.test(username) || (password && password.length < 8)) return res.status(400).send(page('ข้อมูลไม่ถูกต้อง', { nav: adminNav, html: '<section class="card"><p class="notice error">ตรวจชื่อ ชื่อผู้ใช้ หรือความยาวรหัสผ่าน (อย่างน้อย 8 ตัว)</p><a href="/admin/users">กลับ</a></section>' }));
  if (data.users.some(x => x.id !== u.id && x.username === username)) return res.status(409).send(page('ชื่อซ้ำ', { nav: adminNav, html: '<section class="card"><p class="notice error">ชื่อผู้ใช้นี้มีแล้ว</p><a href="/admin/users">กลับ</a></section>' }));
  u.name = name; u.username = username; if (password) u.passwordHash = hashPassword(password); saveData(); res.redirect('/admin/users');
});
app.get('/admin/attendance', adminOnly, (req, res) => {
  const day = String(req.query.day || bangkokDate());
  const items = data.attendance.filter(a => a.day === day).slice().reverse();
  res.send(page('ประวัติเช็คชื่อ', { nav: adminNav, html: `<section class="card"><h1>ประวัติเช็คชื่อ</h1><form method="get"><label>เลือกวันที่</label><input type="date" name="day" value="${esc(day)}"><button>แสดง</button></form><p>${items.length} รายการ วันที่ ${esc(day)}</p>${attendanceTable(items)}</section>` }));
});
app.get('/admin/settings', adminOnly, (req, res) => {
  const missing = missingSettings();
  res.send(page('ตั้งค่า', { nav: adminNav, html: `<section class="card"><h1>ตั้งค่า Google Sheets</h1><p>กรอกภายหลังได้ แชร์ชีตให้ Service Account ด้วยสิทธิ์ Editor และสร้างแท็บชื่อ <b>Attendance</b> (คอลัมน์ A: เวลา, B: รหัส, C: ชื่อ, D: สถานะ)</p><p class="notice ${missing.length ? '' : 'success'}">${missing.length ? `ยังขาด: ${missing.map(esc).join(', ')}` : 'ตั้งค่าครบแล้ว'}</p><form method="post" action="/admin/settings"><label>Google Sheet ID</label><input name="sheetId" value="${esc(config.googleSheetId || data.settings?.googleSheetId || '')}" placeholder="ID จาก URL ของชีต"><label>Service Account JSON</label><textarea name="serviceAccountJson" rows="9" style="font:13px ui-monospace,monospace;width:100%;max-width:700px;padding:12px;border:1px solid #cbd5e1;border-radius:9px" placeholder="วาง JSON key ที่นี่${config.googleServiceAccountJson ? ' (ใช้ค่าจาก environment อยู่)' : data.settings?.serviceAccountJson ? ' (บันทึกไว้แล้ว ใส่ใหม่เพื่อแทนค่า)' : ''}"></textarea><small>ระบบไม่แสดง JSON ที่บันทึกไว้ เก็บใน DATA_FILE และอย่าแชร์ key นี้</small><br><button>บันทึกการตั้งค่า</button></form><form method="post" action="/admin/sheet"><button class="secondary">ตรวจการเชื่อมต่อและสร้างหัวตาราง</button></form></section>` }));
});
app.post('/admin/users', adminOnly, (req, res) => {
  const name = String(req.body.name || '').trim(), username = String(req.body.username || '').trim().toLowerCase(), password = String(req.body.password || '');
  if (!name || !/^[a-zA-Z0-9_.-]{3,60}$/.test(username) || password.length < 8) return res.status(400).send(page('ข้อมูลไม่ถูกต้อง', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้ต้องมี 3–60 ตัวอักษร (อังกฤษ/ตัวเลข/._-) และรหัสผ่านอย่างน้อย 8 ตัว</p><a href="/admin">กลับ</a></section>', nav: adminNav }));
  if (data.users.some(u => u.username === username)) return res.status(409).send(page('ชื่อซ้ำ', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้นี้มีแล้ว</p><a href="/admin">กลับ</a></section>', nav: adminNav }));
  data.users.push({ id: crypto.randomUUID(), name, username, passwordHash: hashPassword(password), active: true, createdAt: new Date().toISOString() }); saveData(); res.redirect('/admin/users');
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
  res.redirect('/admin/settings');
});
app.get('/login', (req, res) => { const notice = req.query.error === 'session' ? '<p class="notice error">เซสชันหมดอายุหรือ cookie ไม่ถูกบันทึก กรุณาเข้าสู่ระบบใหม่</p>' : ''; res.send(page('เข้าสู่ระบบผู้เข้าร่วม', { class: 'auth-layout', html: `<section class="card"><h1>เช็คชื่อกิจกรรม</h1><p>เข้าสู่ระบบเพื่อเปิด QR ส่วนตัวของคุณ</p>${notice}<form method="post"><label>ชื่อผู้ใช้</label><input name="username" required autocomplete="username"><label>รหัสผ่าน</label><input name="password" type="password" required autocomplete="current-password"><button>เข้าสู่ระบบ</button></form><p><a href="/admin/login">เข้าสู่ระบบผู้ดูแล</a></p></section>` })); });
app.post('/login', (req, res) => { const u = data.users.find(x => x.username === String(req.body.username || '').trim().toLowerCase() && x.active); if (!u || !verifyPassword(String(req.body.password || ''), u.passwordHash)) return res.status(401).send(page('เข้าสู่ระบบ', { html: '<section class="card"><p class="notice error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง</p><a href="/login">ลองอีกครั้ง</a></section>' })); establishSession(req, res, 'userId', u.id, '/me'); });
app.get('/me', loginOnly, async (req, res) => { const u = data.users.find(x => x.id === req.session.userId && x.active); if (!u) { req.session.destroy(() => res.redirect('/login')); return; } const link = `${BASE_URL}/checkin/${tokenFor(u)}`; const qr = await require('qrcode').toDataURL(link, { margin: 2, width: 320 }); res.send(page('QR เช็คชื่อของฉัน', { nav: '<form class="inline" method="post" action="/logout"><button class="secondary">ออกจากระบบ</button></form>', html: `<section class="card qr"><h1>สวัสดี ${esc(u.name)}</h1><p>แสดง QR นี้ให้ผู้จัดงานสแกน หรือใช้กล้องมือถือสแกน QR ของคุณ</p><img src="${qr}" alt="QR เช็คชื่อของฉัน"><p><a class="btn" href="${link}">เช็คชื่อจากอุปกรณ์นี้</a></p></section>` })); });
app.get('/checkin/:token', (req, res) => { const u = getUserByToken(req.params.token); if (!u) return res.status(404).send(page('QR ไม่ถูกต้อง', { html: '<section class="card"><h1>QR นี้ใช้ไม่ได้</h1><p>บัญชีอาจถูกปิด หรือ QR ไม่ถูกต้อง กรุณาติดต่อผู้จัดงาน</p></section>' })); res.send(page('ยืนยันเช็คชื่อ', { html: `<section class="card"><h1>ยืนยันเช็คชื่อ</h1><p>กำลังเช็คชื่อให้ <b>${esc(u.name)}</b></p><form method="post"><button>ยืนยันเช็คชื่อ</button></form></section>` })); });
app.post('/checkin/:token', async (req, res) => {
  const u = getUserByToken(req.params.token);
  if (!u) return res.status(404).send(page('QR ไม่ถูกต้อง', { html: '<section class="card"><h1>QR นี้ใช้ไม่ได้</h1></section>' }));
  const day = bangkokDate();
  if (data.attendance.some(a => a.userId === u.id && a.day === day)) return res.send(page('เช็คชื่อแล้ว', { html: `<section class="card"><h1>เช็คชื่อแล้ววันนี้</h1><p><b>${esc(u.name)}</b> ได้เช็คชื่อของวันนี้แล้ว</p><a class="btn" href="/">กลับหน้าแรก</a></section>` }));
  try {
    await appendAttendance(u);
    data.attendance.push({ id: crypto.randomUUID(), userId: u.id, username: u.username, name: u.name, day, time: new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }), createdAt: new Date().toISOString() });
    saveData();
    res.send(page('เช็คชื่อสำเร็จ', { html: `<section class="card"><h1>เช็คชื่อสำเร็จ ✓</h1><p>บันทึกชื่อ <b>${esc(u.name)}</b> ลง Google Sheets แล้ว</p></section>` }));
  } catch (e) { console.error('Attendance append failed:', e.message); res.status(502).send(page('บันทึกไม่สำเร็จ', { html: '<section class="card"><h1>บันทึกไม่สำเร็จ</h1><p>เชื่อมต่อชีตไม่ได้ กรุณาแจ้งผู้จัดงาน</p></section>' })); }
});
app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));
app.listen(PORT, () => console.log(`QR check-in ready at ${BASE_URL}`));

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { google } = require('googleapis');
const config = require('./config');

const app = express();
const PORT = config.port;
const BASE_URL = config.baseUrl || `http://localhost:${PORT}`;
const DATA_FILE = path.resolve(config.dataFile);
const SESSION_SECRET = config.sessionSecret;

app.use(helmet({ contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), "script-src": ["'self'"], "style-src": ["'self'", "'unsafe-inline'"], "img-src": ["'self'", "data:"] } } }));
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '30kb' }));
app.use(session({ secret: SESSION_SECRET, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 8 * 60 * 60 * 1000 } }));

function loadData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return {}; }
}
let data = loadData();
data.forms ||= [];
data.attendance ||= [];
data.settings ||= {};
function saveData() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DATA_FILE);
}
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function missingSettings() {
  const missing = [];
  if (!(config.googleSheetId || data.settings.sheetId || data.settings.googleSheetId)) missing.push('Google Sheet ID');
  const key = config.googleServiceAccountJson;
  if (key?.trim().startsWith('{')) { try { JSON.parse(key); } catch { missing.push('Service Account JSON ไม่ถูกต้อง'); } }
  else if (!data.settings.serviceAccountJson && !fs.existsSync(path.resolve(key || './service-account.json'))) missing.push('Service Account JSON');
  return missing;
}
function sheetId() { return config.googleSheetId || data.settings.sheetId || data.settings.googleSheetId || ''; }
function serviceAccountValue() { return config.googleServiceAccountJson?.trim().startsWith('{') ? config.googleServiceAccountJson : data.settings.serviceAccountJson || config.googleServiceAccountJson || './service-account.json'; }
let sheets;
function getSheets() {
  if (sheets) return sheets;
  const raw = serviceAccountValue();
  const auth = raw.trim().startsWith('{')
    ? new google.auth.GoogleAuth({ credentials: JSON.parse(raw), scopes: ['https://www.googleapis.com/auth/spreadsheets'] })
    : new google.auth.GoogleAuth({ keyFile: path.resolve(raw), scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  sheets = google.sheets({ version: 'v4', auth });
  return sheets;
}
async function prepareSheet() {
  const api = getSheets();
  const current = await api.spreadsheets.get({ spreadsheetId: sheetId(), fields: 'sheets.properties.title' });
  if (!(current.data.sheets || []).some(s => s.properties?.title === 'Attendance')) {
    await api.spreadsheets.batchUpdate({ spreadsheetId: sheetId(), requestBody: { requests: [{ addSheet: { properties: { title: 'Attendance' } } }] } });
  }
  await api.spreadsheets.values.update({ spreadsheetId: sheetId(), range: 'Attendance!A1:G1', valueInputOption: 'RAW', requestBody: { values: [['เวลา (ไทย)', 'ฟอร์ม', 'ชื่อ', 'นามสกุล', 'ชั้น', 'เลขที่', 'รหัสฟอร์ม']] } });
}
async function appendSubmission(form, values) {
  const api = getSheets();
  return api.spreadsheets.values.append({ spreadsheetId: sheetId(), range: 'Attendance!A:G', valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS', requestBody: { values: [[new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }), form.title, values.firstName || '', values.lastName || '', values.level || '', values.number || '', form.id]] } });
}
function adminOnly(req, res, next) { if (!req.session.admin) return res.redirect('/admin/login'); next(); }
function adminNav() { return '<a href="/admin">ภาพรวม</a><a href="/admin/forms">ฟอร์มและ QR</a><a href="/admin/attendance">รายชื่อเช็คชื่อ</a><a href="/admin/settings">ตั้งค่า</a><form class="inline" method="post" action="/logout"><button class="secondary">ออกจากระบบ</button></form>'; }
function page(title, html, nav = '', cls = '') {
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · QR Check-in</title><style>
  :root{--ink:#172b45;--muted:#60758e;--line:#d9e7f4;--blue:#2677cf;--blue2:#165ca9;--bg:#edf6ff}*{box-sizing:border-box}body{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);margin:0;min-height:100vh;background:radial-gradient(900px 480px at 8% -12%,#cfeaff 0,transparent 68%),radial-gradient(760px 400px at 95% 2%,#dcefff 0,transparent 70%),linear-gradient(180deg,#f0f8ff,#eaf4fd)}header{position:sticky;top:0;z-index:2;background:#f7fbffed;backdrop-filter:blur(14px);border-bottom:1px solid var(--line);min-height:72px;padding:12px max(18px,calc((100% - 1120px)/2));display:flex;align-items:center;justify-content:space-between;gap:18px}.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;white-space:nowrap}.mark{width:37px;height:37px;display:grid;place-items:center;border-radius:12px;background:linear-gradient(135deg,#378edb,#4d70dc);color:#fff;font-weight:800}.brand small{display:block;font-size:9px;letter-spacing:1px;color:#8493a7}nav{display:flex;align-items:center;gap:5px;flex-wrap:wrap}nav a{font-size:13px;font-weight:650;text-decoration:none;color:#52617a;padding:9px 10px;border-radius:9px}nav a:hover{background:#e8f3fd;color:var(--blue)}main{max-width:1120px;margin:30px auto;padding:0 20px 48px}.card{background:#fff;border:1px solid var(--line);border-radius:18px;padding:24px;margin:16px 0;box-shadow:0 10px 28px #22547d0a}h1{font-size:27px;letter-spacing:-.6px;margin:0 0 7px}h2{font-size:18px;margin:0 0 13px}p{color:var(--muted);line-height:1.6}label{display:block;margin:14px 0 6px;font-size:14px;font-weight:650;color:#31415a}input,textarea,select{font:inherit;padding:11px 13px;border:1px solid #d5deea;border-radius:10px;background:#fff;color:var(--ink);width:100%;max-width:460px;outline:none}input:focus,textarea:focus,select:focus{border-color:#71a7e3;box-shadow:0 0 0 3px #2677cf1c}button,.btn{font:inherit;font-size:14px;font-weight:650;border:1px solid transparent;border-radius:10px;background:var(--blue);color:#fff;padding:10px 16px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;margin-top:14px}button:hover,.btn:hover{background:var(--blue2)}button.secondary,.btn.secondary{background:#edf5fc;border-color:#deebf6;color:#31415a}button.danger{background:#fff2f1;border-color:#f8d8d5;color:#b42318}.inline{display:inline}.notice{padding:13px 15px;background:#fff7e1;border:1px solid #f5e7ba;border-radius:11px;color:#765510}.error{background:#fff1f0;border-color:#f5d2cf;color:#a6342c}.success{background:#edf9f1;border-color:#d5efdd;color:#176a36}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.stat{background:linear-gradient(145deg,#f4faff,#e8f4ff);border:1px solid #dcecf9;border-radius:14px;padding:18px}.stat b{display:block;font-size:30px;color:#1d65a7}.stat span{color:#6d8299;font-size:13px}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:12px 9px;border-bottom:1px solid #edf2f7;vertical-align:middle}th{font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#8290a5;background:#f6faff}.qr{text-align:center}.qr img{width:260px;height:260px;object-fit:contain;background:white;border:1px solid var(--line);border-radius:16px;padding:8px}.field-config{border:1px solid var(--line);border-radius:13px;padding:13px 16px;margin:14px 0;background:#fbfdff}.field-config legend{font-size:16px;font-weight:750;color:#203653;padding:0 6px}.field-config p{font-size:13px;margin:2px 0 8px}.choice-row{display:flex;gap:10px;flex-wrap:wrap}.choice-row label{display:flex;align-items:center;gap:7px;border:1px solid #dce8f4;background:#fff;padding:8px 11px;border-radius:9px;margin:3px 0;font-size:13px}.choice-row input{width:auto;margin:0}.auth{min-height:calc(100vh - 72px);display:grid;align-content:center}.auth .card{width:min(100%,460px);margin:0 auto}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}.muted{color:#8390a2;font-size:13px}@media(max-width:760px){header{align-items:flex-start;flex-direction:column;gap:8px;padding:10px 15px}nav{width:100%;overflow:auto;flex-wrap:nowrap}nav a{white-space:nowrap;font-size:12px;padding:8px}main{margin:20px auto;padding:0 14px 30px}.card{padding:19px}.grid{grid-template-columns:1fr}.form-grid{grid-template-columns:1fr}table{min-width:560px}.qr img{width:220px;height:220px}}
  </style><header><a class="brand" href="/"><span class="mark">✓</span><span><b>QR Check-in</b><small>ADMIN WORKSPACE</small></span></a><nav>${nav}</nav></header><main class="${esc(cls)}">${html}</main></html>`;
}
function adminSession(req, res, key, value, dest) {
  req.session.regenerate(err => {
    if (err) return res.status(500).send(page('เข้าสู่ระบบไม่ได้', '<section class="card"><p class="notice error">สร้าง session ไม่สำเร็จ กรุณาลองใหม่</p></section>'));
    req.session[key] = value;
    req.session.save(saveErr => saveErr ? res.status(500).send(page('เข้าสู่ระบบไม่ได้', '<section class="card"><p class="notice error">บันทึก session ไม่สำเร็จ กรุณาลองใหม่</p></section>')) : res.redirect(dest));
  });
}
function fieldConfig(req) {
  const allowed = ['firstName', 'lastName', 'level', 'number'];
  const modes = Object.fromEntries(allowed.map(k => [k, ['off', 'optional', 'required'].includes(req.body[`mode_${k}`]) ? req.body[`mode_${k}`] : 'off']));
  const fields = Object.fromEntries(allowed.map(k => [k, modes[k] !== 'off']));
  const mandatory = Object.fromEntries(allowed.map(k => [k, modes[k] === 'required']));
  return { fields, required: mandatory };
}
function fieldEditor(form = null) {
  const names = [['firstName','ชื่อ'],['lastName','นามสกุล'],['level','ชั้น'],['number','เลขที่']];
  return names.map(([key, name]) => {
    const selected = form ? (form.fields[key] ? (form.required[key] ? 'required' : 'optional') : 'off') : 'optional';
    return `<fieldset class="field-config"><legend>${name}</legend><p>เลือกว่าจะเก็บข้อมูลนี้แบบไหน</p><div class="choice-row"><label><input type="radio" name="mode_${key}" value="off" ${selected === 'off' ? 'checked' : ''}> ไม่เก็บ</label><label><input type="radio" name="mode_${key}" value="optional" ${selected === 'optional' ? 'checked' : ''}> ไม่บังคับกรอก</label><label><input type="radio" name="mode_${key}" value="required" ${selected === 'required' ? 'checked' : ''}> บังคับกรอก</label></div></fieldset>`;
  }).join('');
}
function formLink(form) { return `${BASE_URL}/f/${form.slug}`; }

app.get('/', (req, res) => res.redirect(req.session.admin ? '/admin' : '/admin/login'));
app.get('/admin/login', (req, res) => {
  const notice = req.query.error ? '<p class="notice error">ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง กรุณาลองใหม่</p>' : '';
  res.send(page('เข้าสู่ระบบ', `<section class="card"><h1>เข้าสู่ระบบแอดมิน</h1><p>จัดการฟอร์ม QR และรายชื่อผู้เช็คชื่อ</p>${notice}<form method="post"><label>ชื่อผู้ใช้</label><input name="username" required autocomplete="username"><label>รหัสผ่าน</label><input name="password" type="password" required autocomplete="current-password"><button>เข้าสู่ระบบ</button></form></section>`, '', 'auth'));
});
app.post('/admin/login', (req, res) => {
  const password = crypto.createHash('sha256').update(String(req.body.password || '')).digest();
  const expected = crypto.createHash('sha256').update(String(config.adminPassword)).digest();
  if (String(req.body.username || '') !== config.adminUsername || !crypto.timingSafeEqual(password, expected)) return res.redirect('/admin/login?error=credentials');
  adminSession(req, res, 'admin', true, '/admin');
});
app.get('/admin', adminOnly, (req, res) => {
  const submissionsToday = data.attendance.filter(x => x.day === today()).length;
  const activeForms = data.forms.filter(f => f.active).length;
  const latest = data.attendance.slice().reverse().slice(0, 8);
  const rows = latest.map(a => `<tr><td>${esc(a.time)}</td><td>${esc(a.formTitle)}</td><td>${esc(`${a.firstName || ''} ${a.lastName || ''}`.trim())}</td><td>${esc(a.level || '-')}</td><td>${esc(a.number || '-')}</td></tr>`).join('');
  const html = `<section class="card"><h1>ภาพรวมระบบ</h1><p>สร้าง QR สำหรับกิจกรรมและติดตามผู้ลงชื่อ</p><div class="grid"><article class="stat"><b>${data.forms.length}</b><span>ฟอร์มทั้งหมด</span></article><article class="stat"><b>${activeForms}</b><span>ฟอร์มที่เปิดอยู่</span></article><article class="stat"><b>${submissionsToday}</b><span>รายการวันนี้</span></article></div></section><section class="card"><h2>ฟอร์มล่าสุด</h2>${data.forms.length ? `<p>${data.forms.slice(-5).reverse().map(f => `<a class="btn secondary" href="/admin/forms/${f.id}">${esc(f.title)}</a>`).join(' ')}</p>` : '<p>ยังไม่มีฟอร์ม เริ่มจากสร้างฟอร์มเช็คชื่อแรกของคุณ</p>'}<a class="btn" href="/admin/forms/new">＋ สร้างฟอร์ม QR</a></section><section class="card"><h2>รายการล่าสุด</h2>${rows ? `<div style="overflow:auto"><table><thead><tr><th>เวลา</th><th>ฟอร์ม</th><th>ชื่อ</th><th>ชั้น</th><th>เลขที่</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>ยังไม่มีผู้ส่งข้อมูล</p>'}</section>`;
  res.send(page('ภาพรวม', html, adminNav()));
});
app.get('/admin/forms', adminOnly, (req, res) => {
  const forms = data.forms.slice().reverse();
  const rows = forms.map(f => { const count = data.attendance.filter(a => a.formId === f.id).length; return `<tr><td><b>${esc(f.title)}</b><br><small>${esc(f.createdLabel || '')}</small></td><td>${f.active ? '<span class="notice success">เปิดรับ</span>' : '<span class="notice">ปิดแล้ว</span>'}</td><td>${count}</td><td><a href="/admin/forms/${f.id}">ดู / แชร์ QR</a> · <form class="inline" method="post" action="/admin/forms/${f.id}/toggle"><button class="secondary">${f.active ? 'ปิดฟอร์ม' : 'เปิดฟอร์ม'}</button></form> <form class="inline" method="post" action="/admin/forms/${f.id}/delete"><button class="danger">ลบฟอร์ม</button></form></td></tr>`; }).join('');
  res.send(page('ฟอร์มและ QR', `<section class="card"><h1>ฟอร์มและ QR</h1><p>สร้างฟอร์มเฉพาะกิจ แล้วส่งภาพ QR หรือลิงก์ให้ผู้กรอก</p><a class="btn" href="/admin/forms/new">＋ สร้างฟอร์ม</a></section><section class="card"><h2>ฟอร์มทั้งหมด</h2>${rows ? `<div style="overflow:auto"><table><thead><tr><th>ชื่อฟอร์ม</th><th>สถานะ</th><th>คำตอบ</th><th>จัดการ</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>ยังไม่มีฟอร์ม</p>'}</section>`, adminNav()));
});
app.get('/admin/forms/new', adminOnly, (req, res) => {
  const html = `<section class="card"><h1>สร้างฟอร์ม QR</h1><p>กำหนดข้อมูลสำหรับฟอร์มนี้ ช่องที่ไม่เก็บจะไม่แสดงให้ผู้กรอก</p><form method="post"><label>ชื่อฟอร์ม / กิจกรรม</label><input name="title" placeholder="เช่น เช็คชื่อประชุมผู้ปกครอง" required maxlength="120"><h2 style="margin-top:24px">ช่องข้อมูล</h2>${fieldEditor()}<label>ตัวเลือกชั้น (ไม่บังคับ, พิมพ์แยกบรรทัด)</label><textarea name="classes" rows="5" placeholder="ม.1/1&#10;ม.1/2&#10;ม.2/1"></textarea><label>เลขที่สูงสุด</label><input type="number" name="numberMax" min="1" max="200" value="60"><p class="muted">เลขที่จะแสดงเป็นรายการให้เลือก ตั้งได้ตั้งแต่ 1 ถึง 200</p><button>สร้างฟอร์มและ QR</button> <a class="btn secondary" href="/admin/forms">ยกเลิก</a></form></section>`;
  res.send(page('สร้างฟอร์ม', html, adminNav()));
});
app.post('/admin/forms/new', adminOnly, (req, res) => {
  const title = String(req.body.title || '').trim();
  const { fields, required } = fieldConfig(req);
  if (!title || !Object.values(fields).some(Boolean)) return res.status(400).send(page('ข้อมูลไม่ครบ', '<section class="card"><p class="notice error">ใส่ชื่อฟอร์มและเลือกอย่างน้อยหนึ่งช่องข้อมูล</p><a href="/admin/forms/new">กลับไปแก้ไข</a></section>', adminNav()));
  const classes = String(req.body.classes || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 100);
  const numberMax = Math.min(200, Math.max(1, Number.parseInt(req.body.numberMax, 10) || 60));
  const form = { id: crypto.randomUUID(), slug: crypto.randomBytes(18).toString('base64url'), title, fields, required, classes, numberMax, active: true, createdAt: new Date().toISOString(), createdLabel: new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) };
  data.forms.push(form); saveData(); res.redirect(`/admin/forms/${form.id}`);
});
app.get('/admin/forms/:id/edit', adminOnly, (req, res) => {
  const form = data.forms.find(f => f.id === req.params.id); if (!form) return res.sendStatus(404);
  const html = `<section class="card"><h1>แก้ไขข้อมูลที่ฟอร์มเก็บ</h1><p>แก้ชื่อฟอร์ม ช่องข้อมูล ตัวเลือกชั้น และเลขที่ได้ ลิงก์กับ QR เดิมยังใช้ได้</p><form method="post"><label>ชื่อฟอร์ม / กิจกรรม</label><input name="title" value="${esc(form.title)}" required maxlength="120"><h2 style="margin-top:24px">ช่องข้อมูล</h2>${fieldEditor(form)}<label>ตัวเลือกชั้น (ไม่บังคับ, พิมพ์แยกบรรทัด)</label><textarea name="classes" rows="5" placeholder="พิมพ์ชั้นละหนึ่งบรรทัด">${esc(form.classes.join('\n'))}</textarea><label>เลขที่สูงสุด</label><input type="number" name="numberMax" min="1" max="200" value="${Math.min(200, form.numberMax || 60)}"><button>บันทึกการแก้ไข</button> <a class="btn secondary" href="/admin/forms/${form.id}">ยกเลิก</a></form></section>`;
  res.send(page('แก้ไขฟอร์ม', html, adminNav()));
});
app.post('/admin/forms/:id/edit', adminOnly, (req, res) => {
  const form = data.forms.find(f => f.id === req.params.id); if (!form) return res.sendStatus(404);
  const title = String(req.body.title || '').trim(); const { fields, required } = fieldConfig(req);
  if (!title || !Object.values(fields).some(Boolean)) return res.status(400).send(page('ข้อมูลไม่ครบ', '<section class="card"><p class="notice error">ใส่ชื่อฟอร์มและเลือกช่องข้อมูลอย่างน้อยหนึ่งช่อง</p><a href="/admin/forms/' + form.id + '/edit">กลับไปแก้ไข</a></section>', adminNav()));
  form.title = title; form.fields = fields; form.required = required;
  form.classes = String(req.body.classes || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 100);
  form.numberMax = Math.min(200, Math.max(1, Number.parseInt(req.body.numberMax, 10) || 60));
  saveData(); res.redirect(`/admin/forms/${form.id}`);
});
app.get('/admin/forms/:id', adminOnly, async (req, res) => {
  const form = data.forms.find(f => f.id === req.params.id); if (!form) return res.sendStatus(404);
  const link = formLink(form); const qr = await QRCode.toDataURL(link, { margin: 2, width: 360 });
  const count = data.attendance.filter(a => a.formId === form.id).length;
  const html = `<section class="card qr"><h1>${esc(form.title)}</h1><p>${form.active ? 'เปิดให้กรอกอยู่' : 'ปิดรับข้อมูลแล้ว'} · มีผู้ส่งข้อมูล ${count} ราย</p><img src="${qr}" alt="QR สำหรับ ${esc(form.title)}"><p><a class="btn" href="/admin/forms/${form.id}/qr.png" download="qr-checkin.png">ดาวน์โหลดรูป QR</a> <a class="btn secondary" href="${link}" target="_blank" rel="noopener">เปิดฟอร์ม</a></p><label>ลิงก์สำหรับแชร์</label><input value="${esc(link)}" readonly><p class="muted">แตะค้างหรือคลิกในช่องลิงก์เพื่อเลือก แล้วคัดลอกไปส่งให้ผู้กรอก</p></section><section class="card"><h2>ข้อมูลที่ฟอร์มเก็บ</h2><p>${[['firstName','ชื่อ'],['lastName','นามสกุล'],['level','ชั้น'],['number','เลขที่']].filter(([k]) => form.fields[k]).map(([k,n]) => `${n}${form.required[k] ? ' (บังคับ)' : ' (ไม่บังคับ)'}`).join(' · ')}</p>${form.classes.length ? `<p>ชั้นที่เลือกได้: ${form.classes.map(esc).join(', ')}</p>` : ''}<a class="btn" href="/admin/forms/${form.id}/edit">แก้ไขข้อมูลที่ฟอร์มเก็บ</a> <a class="btn secondary" href="/admin/attendance?form=${encodeURIComponent(form.id)}">ดูรายชื่อฟอร์มนี้</a> <form class="inline" method="post" action="/admin/forms/${form.id}/toggle"><button class="secondary">${form.active ? 'ปิดรับข้อมูล' : 'เปิดรับข้อมูล'}</button></form></section>`;
  res.send(page('QR ฟอร์ม', html, adminNav()));
});
app.get('/admin/forms/:id/qr.png', adminOnly, async (req, res) => {
  const form = data.forms.find(f => f.id === req.params.id); if (!form) return res.sendStatus(404);
  const png = await QRCode.toBuffer(formLink(form), { type: 'png', margin: 2, width: 900 });
  res.type('png').set('Content-Disposition', 'attachment; filename="qr-checkin.png"').send(png);
});
app.post('/admin/forms/:id/toggle', adminOnly, (req, res) => { const form = data.forms.find(f => f.id === req.params.id); if (form) form.active = !form.active; saveData(); res.redirect(`/admin/forms/${req.params.id}`); });
app.post('/admin/forms/:id/delete', adminOnly, (req, res) => {
  const form = data.forms.find(f => f.id === req.params.id); if (!form) return res.redirect('/admin/forms');
  if (req.body.confirmDelete !== 'yes') {
    return res.send(page('ยืนยันการลบฟอร์ม', `<section class="card"><h1>ยืนยันการลบฟอร์ม</h1><p>ต้องการลบฟอร์ม <b>${esc(form.title)}</b> ใช่ไหม</p><p class="notice">QR และลิงก์ของฟอร์มนี้จะเปิดไม่ได้อีก รายชื่อที่บันทึกไว้แล้วจะยังอยู่ในประวัติและ Google Sheets</p><form method="post"><input type="hidden" name="confirmDelete" value="yes"><button class="danger">ยืนยันลบฟอร์ม</button> <a class="btn secondary" href="/admin/forms">ยกเลิก</a></form></section>`, adminNav()));
  }
  data.forms = data.forms.filter(f => f.id !== form.id); saveData(); res.redirect('/admin/forms');
});
app.get('/admin/attendance', adminOnly, (req, res) => {
  const day = String(req.query.day || ''); const formId = String(req.query.form || '');
  const items = data.attendance.filter(a => (!day || a.day === day) && (!formId || a.formId === formId)).slice().reverse();
  const rows = items.map(a => `<tr><td>${esc(a.time)}</td><td>${esc(a.formTitle)}</td><td>${esc(a.firstName)}</td><td>${esc(a.lastName)}</td><td>${esc(a.level || '-')}</td><td>${esc(a.number || '-')}</td></tr>`).join('');
  res.send(page('รายชื่อเช็คชื่อ', `<section class="card"><h1>รายชื่อเช็คชื่อ</h1><form id="filter" method="get" class="form-grid"><div><label>วันที่</label><input type="date" name="day" value="${esc(day)}"></div><div><label>ฟอร์ม</label><select name="form"><option value="">ทุกฟอร์ม</option>${data.forms.map(f => `<option value="${esc(f.id)}" ${f.id === formId ? 'selected' : ''}>${esc(f.title)}</option>`).join('')}</select></div></form><button form="filter">กรอง</button> <a class="btn secondary" href="/admin/attendance.csv?day=${encodeURIComponent(day)}&form=${encodeURIComponent(formId)}">ดาวน์โหลด CSV</a><p>${items.length} รายการ</p>${rows ? `<div style="overflow:auto"><table><thead><tr><th>เวลา</th><th>ฟอร์ม</th><th>ชื่อ</th><th>นามสกุล</th><th>ชั้น</th><th>เลขที่</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>ยังไม่มีรายการ</p>'}</section>`, adminNav()));
});
app.get('/admin/attendance.csv', adminOnly, (req, res) => {
  const day = String(req.query.day || ''); const formId = String(req.query.form || '');
  const items = data.attendance.filter(a => (!day || a.day === day) && (!formId || a.formId === formId));
  const cell = value => { let s = String(value ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const csv = [['เวลา', 'ฟอร์ม', 'ชื่อ', 'นามสกุล', 'ชั้น', 'เลขที่'], ...items.map(a => [a.time, a.formTitle, a.firstName, a.lastName, a.level, a.number])].map(row => row.map(cell).join(',')).join('\r\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="qr-checkin-attendance.csv"' }).send(`\uFEFF${csv}`);
});
app.get('/admin/settings', adminOnly, (req, res) => {
  const missing = missingSettings();
  const html = `<section class="card"><h1>ตั้งค่า Google Sheets</h1><p>แชร์ชีตให้ Service Account ด้วยสิทธิ์ Editor แล้วบันทึกค่าได้ที่นี่</p><p class="notice ${missing.length ? '' : 'success'}">${missing.length ? `ยังตั้งค่าไม่ครบ: ${missing.map(esc).join(', ')}` : 'พร้อมเชื่อมต่อ Google Sheets'}</p><form method="post"><label>Google Sheet ID</label><input name="sheetId" value="${esc(config.googleSheetId || data.settings.sheetId || data.settings.googleSheetId || '')}" placeholder="ส่วนของ URL ระหว่าง /d/ กับ /edit"><label>Service Account JSON</label><textarea name="serviceAccountJson" rows="9" placeholder="วางเนื้อหา JSON key ที่นี่"></textarea><p class="muted">ระบบไม่แสดง key ที่บันทึกไว้ เพื่อความปลอดภัย</p><button>บันทึกการตั้งค่า</button></form><form method="post" action="/admin/settings/test"><button class="secondary">ตรวจการเชื่อมต่อ / สร้างหัวตาราง</button></form></section>`;
  res.send(page('ตั้งค่า', html, adminNav()));
});
app.post('/admin/settings', adminOnly, (req, res) => {
  const id = String(req.body.sheetId || '').trim(); const raw = String(req.body.serviceAccountJson || '').trim();
  if (id) data.settings.sheetId = id;
  if (raw) {
    try { const parsed = JSON.parse(raw); if (!parsed.client_email || !parsed.private_key) throw new Error(); data.settings.serviceAccountJson = JSON.stringify(parsed); }
    catch { return res.status(400).send(page('JSON ไม่ถูกต้อง', '<section class="card"><p class="notice error">Service Account JSON ไม่ถูกต้อง</p><a href="/admin/settings">กลับไปแก้ไข</a></section>', adminNav())); }
  }
  saveData(); sheets = null; res.redirect('/admin/settings');
});
app.post('/admin/settings/test', adminOnly, async (req, res) => {
  try { if (missingSettings().length) throw new Error('missing'); await prepareSheet(); res.send(page('เชื่อมต่อแล้ว', '<section class="card"><p class="notice success">เชื่อมต่อ Google Sheets สำเร็จ และเตรียมหัวตารางแล้ว</p><a href="/admin/settings">กลับไปตั้งค่า</a></section>', adminNav())); }
  catch (e) { console.error('Sheets setup failed:', e.message); res.status(502).send(page('เชื่อมต่อไม่สำเร็จ', '<section class="card"><p class="notice error">เชื่อมต่อไม่สำเร็จ ตรวจ Sheet ID, Service Account และสิทธิ์แชร์ชีต แล้วลองใหม่</p><a href="/admin/settings">กลับไปตั้งค่า</a></section>', adminNav())); }
});
app.get('/f/:slug', (req, res) => {
  const form = data.forms.find(f => f.slug === req.params.slug && f.active);
  if (!form) return res.status(404).send(page('ฟอร์มไม่พร้อมใช้งาน', '<section class="card"><h1>ฟอร์มนี้ปิดแล้วหรือไม่มีอยู่</h1><p>กรุณาติดต่อผู้จัดกิจกรรม</p></section>'));
  const fields = [];
  if (form.fields.firstName) fields.push(`<label>ชื่อ${form.required.firstName ? ' *' : ''}</label><input name="firstName" maxlength="100" ${form.required.firstName ? 'required' : ''}>`);
  if (form.fields.lastName) fields.push(`<label>นามสกุล${form.required.lastName ? ' *' : ''}</label><input name="lastName" maxlength="100" ${form.required.lastName ? 'required' : ''}>`);
  if (form.fields.level) fields.push(`<label>ชั้น${form.required.level ? ' *' : ''}</label>${form.classes.length ? `<select name="level" ${form.required.level ? 'required' : ''}><option value="">เลือกชั้น</option>${form.classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>` : `<input name="level" maxlength="40" ${form.required.level ? 'required' : ''}>`}`);
  if (form.fields.number) fields.push(`<label>เลขที่${form.required.number ? ' *' : ''}</label><select name="number" ${form.required.number ? 'required' : ''}><option value="">เลือกเลขที่</option>${Array.from({ length: Math.min(200, form.numberMax || 60) }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select>`);
  res.send(page(form.title, `<section class="card"><h1>${esc(form.title)}</h1><p>กรอกข้อมูลเพื่อบันทึกการเข้าร่วม${Object.values(form.required).some(Boolean) ? ' · ช่องที่มี * จำเป็นต้องกรอก' : ''}</p><form method="post">${fields.join('')}<button>ส่งข้อมูล</button></form></section>`, '', 'auth'));
});
app.post('/f/:slug', async (req, res) => {
  const form = data.forms.find(f => f.slug === req.params.slug && f.active);
  if (!form) return res.status(404).send(page('ฟอร์มไม่พร้อมใช้งาน', '<section class="card"><h1>ฟอร์มนี้ปิดแล้ว</h1></section>'));
  const values = {};
  for (const key of ['firstName', 'lastName', 'level', 'number']) {
    values[key] = form.fields[key] ? String(req.body[key] || '').trim().slice(0, 120) : '';
    if (form.required[key] && !values[key]) return res.status(400).send(page('กรอกข้อมูลไม่ครบ', `<section class="card"><p class="notice error">กรุณากรอกช่องที่มีเครื่องหมาย * ให้ครบ</p><a class="btn secondary" href="/f/${esc(form.slug)}">กลับไปกรอก</a></section>`));
  }
  if (form.fields.level && form.classes.length && values.level && !form.classes.includes(values.level)) return res.status(400).send(page('ชั้นไม่ถูกต้อง', '<section class="card"><p class="notice error">เลือกชั้นจากรายการที่กำหนด</p><a href="/f/' + esc(form.slug) + '">กลับไปกรอก</a></section>'));
  if (form.fields.number && values.number && (!/^\d+$/.test(values.number) || Number(values.number) < 1 || Number(values.number) > Math.min(200, form.numberMax || 60))) return res.status(400).send(page('เลขที่ไม่ถูกต้อง', '<section class="card"><p class="notice error">เลือกเลขที่จากรายการที่กำหนด</p><a href="/f/' + esc(form.slug) + '">กลับไปกรอก</a></section>'));
  try {
    await appendSubmission(form, values);
    const record = { id: crypto.randomUUID(), formId: form.id, formTitle: form.title, day: today(), time: new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }), ...values, createdAt: new Date().toISOString() };
    data.attendance.push(record); saveData();
    res.send(page('ส่งข้อมูลสำเร็จ', `<section class="card"><h1>บันทึกเรียบร้อย ✓</h1><p>ขอบคุณที่กรอกข้อมูลในฟอร์ม <b>${esc(form.title)}</b></p></section>`));
  } catch (e) { console.error('Submission failed:', e.message); res.status(502).send(page('บันทึกไม่สำเร็จ', '<section class="card"><h1>ส่งข้อมูลไม่สำเร็จ</h1><p>ระบบบันทึกลง Google Sheets ไม่ได้ กรุณาแจ้งผู้จัดกิจกรรม</p><a class="btn secondary" href="/f/' + esc(form.slug) + '">กลับไปลองใหม่</a></section>')); }
});
app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/admin/login')));
app.listen(PORT, () => console.log(`QR check-in ready at ${BASE_URL}`));

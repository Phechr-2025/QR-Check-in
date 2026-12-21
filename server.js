import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import session from 'express-session';
import { rateLimit } from 'express-rate-limit';
import QRCode from 'qrcode';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDb, updateDb } from './lib/store.js';
import { validateBoundaryPoints, isPointInPolygon, distanceToPolygonEdgeMeters } from './lib/geofence.js';
import {
  appendAttendance,
  makeAttendanceMessage,
  sendNotification,
  testNotification,
  testSheets,
} from './lib/integrations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
app.set('trust proxy', 1);

const defaultSettings = {
  schoolName: 'ระบบเช็กชื่อเข้าเรียน',
  baseUrl: '',
  boundaryPoints: [],
  maxAccuracyMeters: 100,
  spreadsheetId: '',
  sheetName: 'Attendance',
  notifyProvider: 'none',
  telegramBotToken: '',
  telegramChatId: '',
  lineChannelAccessToken: '',
  lineChannelSecret: '',
  lineTargetId: '',
};

let settings = { ...defaultSettings };
let settingsQueue = Promise.resolve();
const studentLocks = new Map();

async function loadSettings() {
  try {
    const text = await import('node:fs/promises').then(({ readFile }) => readFile(path.join(__dirname, 'data', 'settings.json'), 'utf8'));
    settings = { ...defaultSettings, ...JSON.parse(text) };
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('อ่าน settings.json ไม่สำเร็จ:', error.message);
  }
}

async function saveSettings(nextSettings) {
  const task = settingsQueue.then(async () => {
    const fs = await import('node:fs/promises');
    const file = path.join(__dirname, 'data', 'settings.json');
    const temp = `${file}.tmp`;
    await fs.writeFile(temp, JSON.stringify(nextSettings, null, 2), { mode: 0o600 });
    await fs.rename(temp, file);
    settings = nextSettings;
  });
  settingsQueue = task.catch(() => {});
  return task;
}

function safeSettings() {
  return {
    schoolName: settings.schoolName,
    baseUrl: settings.baseUrl,
    boundaryPoints: settings.boundaryPoints || [],
    maxAccuracyMeters: settings.maxAccuracyMeters,
    spreadsheetId: settings.spreadsheetId,
    sheetName: settings.sheetName,
    notifyProvider: settings.notifyProvider,
    hasTelegramBotToken: Boolean(settings.telegramBotToken),
    hasTelegramChatId: Boolean(settings.telegramChatId),
    hasLineChannelAccessToken: Boolean(settings.lineChannelAccessToken),
    hasLineChannelSecret: Boolean(settings.lineChannelSecret),
    hasLineTargetId: Boolean(settings.lineTargetId),
  };
}

function requireAdmin(req, res, next) {
  if (req.session?.isAdmin) return next();
  return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบผู้ดูแลก่อน' });
}

function constantTimeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function localDateTime(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}


function getBaseUrl(req) {
  const configured = String(settings.baseUrl || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}`;
}

function withStudentLock(key, action) {
  const previous = studentLocks.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(action);
  studentLocks.set(key, current);
  return current.finally(() => {
    if (studentLocks.get(key) === current) studentLocks.delete(key);
  });
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-eval'", 'blob:', 'https://*.google.com', 'https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.ggpht.com', 'https://*.googleusercontent.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://*.google.com', 'https://*.googleapis.com', 'https://*.gstatic.com', 'https://*.googleusercontent.com'],
      connectSrc: ["'self'", 'data:', 'blob:', 'https://*.google.com', 'https://*.googleapis.com', 'https://*.gstatic.com'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      workerSrc: ["'self'", 'blob:'],
      frameSrc: ["'self'", 'https://www.google.com', 'https://maps.google.com'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      ...(isProduction ? { upgradeInsecureRequests: [] } : {}),
    },
  },
}));
app.use(express.json({ limit: '30kb', verify: (req, _res, buffer) => { req.rawBody = Buffer.from(buffer); } }));
app.use(session({
  name: 'qr_attendance_admin',
  secret: process.env.SESSION_SECRET || 'development-only-change-this-session-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProduction,
    maxAge: 8 * 60 * 60 * 1000,
  },
}));
app.use(express.static(path.join(__dirname, 'public'), { index: false, maxAge: isProduction ? '1h' : 0 }));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
const checkinLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });

app.get('/', (_req, res) => res.redirect('/admin'));
app.get('/admin', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/checkin', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'checkin.html')));
app.get('/health', (_req, res) => res.json({ ok: true }));

app.get('/api/public-config', (_req, res) => {
  res.json({
    schoolName: settings.schoolName || defaultSettings.schoolName,
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
  });
});

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const password = String(req.body?.password || '');
  const configuredPassword = process.env.ADMIN_PASSWORD || '';
  if (!configuredPassword || configuredPassword === 'change-this-to-a-long-unique-password') {
    return res.status(503).json({ error: 'ผู้ดูแลยังไม่ได้ตั้ง ADMIN_PASSWORD ในไฟล์ .env' });
  }
  if (!constantTimeEqual(password, configuredPassword)) {
    return res.status(401).json({ error: 'รหัสผ่านไม่ถูกต้อง' });
  }
  req.session.isAdmin = true;
  return res.json({ ok: true });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/admin/dashboard', requireAdmin, async (_req, res, next) => {
  try {
    const db = await readDb();
    const activeSessions = db.sessions
      .filter((item) => item.status === 'active' && item.expiresAt > Date.now())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ tokenHash, ...rest }) => rest);
    res.json({
      settings: safeSettings(),
      activeSessions,
      recentAttendance: db.attendance.slice(-25).reverse(),
      lineTargets: (db.lineTargets || []).slice().reverse(),
      attendanceCount: db.attendance.length,
    });
  } catch (error) { next(error); }
});

app.post('/api/admin/settings', requireAdmin, async (req, res, next) => {
  try {
    const body = req.body || {};
    const nextSettings = { ...settings };
    const textFields = ['schoolName', 'baseUrl', 'spreadsheetId', 'sheetName', 'notifyProvider'];
    for (const field of textFields) {
      if (body[field] !== undefined) nextSettings[field] = String(body[field]).trim().slice(0, 500);
    }
    if (body.boundaryPoints !== undefined) {
      const result = validateBoundaryPoints(body.boundaryPoints);
      if (!result.ok) return res.status(400).json({ error: result.error });
      nextSettings.boundaryPoints = result.points;
    }
    for (const [field, min, max] of [['maxAccuracyMeters', 10, 1000]]) {
      if (body[field] !== undefined) {
        const value = Number(body[field]);
        if (!Number.isFinite(value) || value < min || value > max) {
          return res.status(400).json({ error: `${field} ต้องอยู่ระหว่าง ${min} ถึง ${max}` });
        }
        nextSettings[field] = value;
      }
    }
    if (!['none', 'telegram', 'line'].includes(nextSettings.notifyProvider)) {
      return res.status(400).json({ error: 'เลือกช่องทางแจ้งเตือนไม่ถูกต้อง' });
    }
    for (const field of ['telegramBotToken', 'telegramChatId', 'lineChannelAccessToken', 'lineChannelSecret', 'lineTargetId']) {
      if (body[field] !== undefined && String(body[field]).trim()) nextSettings[field] = String(body[field]).trim();
    }
    await saveSettings(nextSettings);
    res.json({ ok: true, settings: safeSettings() });
  } catch (error) { next(error); }
});

app.post('/api/admin/test-sheets', requireAdmin, async (_req, res) => {
  try {
    const title = await testSheets(settings);
    res.json({ ok: true, message: `เชื่อมต่อ Google Sheets สำเร็จ: ${title}` });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/admin/test-notification', requireAdmin, async (_req, res) => {
  try {
    await testNotification(settings);
    res.json({ ok: true, message: 'ส่งข้อความทดสอบสำเร็จ' });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// LINE Messaging API webhook: verify the signature and remember recent user/group IDs.
app.post('/api/line/webhook', async (req, res) => {
  try {
    if (!settings.lineChannelSecret || !req.rawBody) return res.sendStatus(401);
    const received = req.get('x-line-signature') || '';
    const expected = crypto.createHmac('sha256', settings.lineChannelSecret).update(req.rawBody).digest('base64');
    const receivedBuffer = Buffer.from(received);
    const expectedBuffer = Buffer.from(expected);
    if (receivedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)) return res.sendStatus(401);

    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    const found = [];
    for (const event of events) {
      const source = event?.source || {};
      const targetId = source.groupId || source.roomId || source.userId;
      if (targetId) found.push({
        id: String(targetId),
        type: source.groupId ? 'group' : source.roomId ? 'room' : 'user',
        receivedAt: Date.now(),
      });
    }
    if (found.length) {
      await updateDb((db) => {
        db.lineTargets ||= [];
        for (const target of found) {
          db.lineTargets = [target, ...db.lineTargets.filter((item) => item.id !== target.id)].slice(0, 30);
        }
      });
    }
    res.sendStatus(200);
  } catch (error) {
    console.error('LINE webhook error:', error.message);
    res.sendStatus(500);
  }
});

app.post('/api/admin/sessions', requireAdmin, async (req, res, next) => {
  try {
    const subject = String(req.body?.subject || '').trim().slice(0, 100);
    const room = String(req.body?.room || '').trim().slice(0, 60);
    const expiresMinutes = Number(req.body?.expiresMinutes || 10);
    if (!subject) return res.status(400).json({ error: 'กรุณากรอกชื่อวิชาหรือกิจกรรม' });
    if (!Number.isInteger(expiresMinutes) || expiresMinutes < 1 || expiresMinutes > 180) {
      return res.status(400).json({ error: 'เวลาหมดอายุ QR ต้องอยู่ระหว่าง 1–180 นาที' });
    }
    if (!Array.isArray(settings.boundaryPoints) || settings.boundaryPoints.length < 3) {
      return res.status(400).json({ error: 'กรุณากำหนดขอบเขตบนแผนที่อย่างน้อย 3 จุดก่อนสร้าง QR' });
    }
    const now = Date.now();
    const token = crypto.randomBytes(24).toString('base64url');
    const item = {
      id: crypto.randomUUID(),
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      subject,
      room,
      status: 'active',
      createdAt: now,
      expiresAt: now + expiresMinutes * 60 * 1000,
    };
    await updateDb((db) => {
      db.sessions.push(item);
      db.sessions = db.sessions.slice(-100);
    });
    const url = `${getBaseUrl(req)}/checkin?token=${encodeURIComponent(token)}`;
    const qrImage = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 420, color: { dark: '#101828', light: '#FFFFFF' } });
    res.json({ session: { ...item, tokenHash: undefined }, checkinUrl: url, qrImage });
  } catch (error) { next(error); }
});

app.post('/api/admin/sessions/:id/end', requireAdmin, async (req, res, next) => {
  try {
    await updateDb((db) => {
      const item = db.sessions.find((sessionItem) => sessionItem.id === req.params.id);
      if (item) item.status = 'ended';
    });
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/session/:token', async (req, res) => {
  const tokenHash = crypto.createHash('sha256').update(String(req.params.token)).digest('hex');
  const db = await readDb();
  const item = db.sessions.find((sessionItem) => sessionItem.tokenHash === tokenHash);
  if (!item || item.status !== 'active' || item.expiresAt <= Date.now()) {
    return res.status(404).json({ error: 'QR นี้หมดอายุหรือถูกปิดแล้ว กรุณาขอ QR ใหม่จากครู' });
  }
  res.json({
    schoolName: settings.schoolName,
    subject: item.subject,
    room: item.room,
    expiresAt: item.expiresAt,
  });
});

app.post('/api/checkin', checkinLimiter, async (req, res) => {
  try {
    const token = String(req.body?.token || '');
    const studentId = String(req.body?.studentId || '').trim();
    const studentName = String(req.body?.studentName || '').trim();
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const accuracy = Number(req.body?.accuracy);

    if (!token || token.length > 200) return res.status(400).json({ error: 'QR Code ไม่ถูกต้อง' });
    if (!studentId || studentId.length > 40) return res.status(400).json({ error: 'กรุณากรอกรหัสนักเรียนให้ถูกต้อง' });
    if (!studentName || studentName.length > 120) return res.status(400).json({ error: 'กรุณากรอกชื่อ-นามสกุล' });
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'ไม่สามารถอ่านพิกัด GPS ได้ กรุณาอนุญาตการเข้าถึงตำแหน่งแล้วลองอีกครั้ง' });
    }
    if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 5000) {
      return res.status(400).json({ error: 'ค่าความแม่นยำ GPS ไม่ถูกต้อง' });
    }
    if (!Array.isArray(settings.boundaryPoints) || settings.boundaryPoints.length < 3) return res.status(503).json({ error: 'ผู้ดูแลยังไม่ได้กำหนดขอบเขตเช็กชื่อบนแผนที่' });

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const db = await readDb();
    const sessionItem = db.sessions.find((item) => item.tokenHash === tokenHash);
    if (!sessionItem || sessionItem.status !== 'active' || sessionItem.expiresAt <= Date.now()) {
      return res.status(410).json({ error: 'QR นี้หมดอายุหรือถูกปิดแล้ว กรุณาขอ QR ใหม่จากครู' });
    }

    if (accuracy > Number(settings.maxAccuracyMeters)) {
      return res.status(403).json({ error: `GPS ยังไม่แม่นยำพอ (±${Math.round(accuracy)} เมตร) กรุณาเปิดตำแหน่งที่แม่นยำแล้วลองใหม่` });
    }
    if (!isPointInPolygon(lat, lng, settings.boundaryPoints)) {
      return res.status(403).json({ error: 'คุณอยู่นอกขอบเขตพื้นที่เช็กชื่อที่ครูกำหนด กรุณาเข้ามาภายในพื้นที่แล้วลองอีกครั้ง' });
    }
    const boundaryDistanceMeters = distanceToPolygonEdgeMeters(lat, lng, settings.boundaryPoints);

    const dedupeKey = `${sessionItem.id}:${studentId.toLowerCase()}`;
    const result = await withStudentLock(dedupeKey, async () => {
      const latestDb = await readDb();
      const unexpiredCheckins = latestDb.checkins || {};
      if (unexpiredCheckins[dedupeKey] || latestDb.attendance.some((item) => item.dedupeKey === dedupeKey)) {
        return { duplicate: true };
      }

      const record = {
        id: crypto.randomUUID(),
        dedupeKey,
        sessionId: sessionItem.id,
        subject: sessionItem.subject,
        room: sessionItem.room,
        studentId,
        studentName,
        localTime: localDateTime(),
        boundaryDistanceMeters,
        accuracyMeters: accuracy,
      };

      await appendAttendance(settings, record);
      await updateDb((mutableDb) => {
        mutableDb.attendance.push(record);
        mutableDb.attendance = mutableDb.attendance.slice(-3000);
        mutableDb.checkins ||= {};
        for (const [key, expiresAt] of Object.entries(mutableDb.checkins)) {
          if (Number(expiresAt) <= Date.now()) delete mutableDb.checkins[key];
        }
        mutableDb.checkins[dedupeKey] = sessionItem.expiresAt;
      });

      let notificationError = '';
      try {
        await sendNotification(settings, makeAttendanceMessage(settings, record));
      } catch (error) {
        notificationError = error.message;
        console.error('ส่งแจ้งเตือนไม่สำเร็จ:', error.message);
      }
      return { record, notificationError };
    });

    if (result.duplicate) return res.status(409).json({ error: 'รหัสนักเรียนนี้เช็กชื่อในคาบนี้แล้ว' });
    return res.json({
      ok: true,
      message: 'เช็กชื่อสำเร็จ บันทึกลง Google Sheets แล้ว',
      localTime: result.record.localTime,
      notificationWarning: result.notificationError || undefined,
    });
  } catch (error) {
    console.error('Check-in error:', error);
    return res.status(500).json({ error: error.message || 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง' });
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาตรวจสอบการตั้งค่าและลองใหม่' });
});

await loadSettings();
if (!process.env.ADMIN_PASSWORD) console.warn('คำเตือน: ยังไม่ได้ตั้ง ADMIN_PASSWORD ใน .env');
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.includes('change-this')) console.warn('คำเตือน: กรุณาเปลี่ยน SESSION_SECRET ก่อนใช้งานจริง');
app.listen(PORT, () => console.log(`QR Attendance is running at http://localhost:${PORT}`));

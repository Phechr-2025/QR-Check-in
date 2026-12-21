import fs from 'node:fs/promises';
import path from 'node:path';
import { google } from 'googleapis';

let sheetsClientPromise;

async function getSheetsClient() {
  if (!sheetsClientPromise) {
    sheetsClientPromise = (async () => {
      const scopes = ['https://www.googleapis.com/auth/spreadsheets'];
      if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
        let credentials;
        try {
          credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
        } catch {
          throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON ไม่ใช่ JSON ที่ถูกต้อง');
        }
        const auth = new google.auth.GoogleAuth({ credentials, scopes });
        return google.sheets({ version: 'v4', auth });
      }

      const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
      if (keyFile) {
        const absolute = path.resolve(process.cwd(), keyFile);
        await fs.access(absolute);
        const auth = new google.auth.GoogleAuth({ keyFile: absolute, scopes });
        return google.sheets({ version: 'v4', auth });
      }

      throw new Error('ยังไม่ได้ตั้งค่าบัญชี Google: เพิ่ม GOOGLE_APPLICATION_CREDENTIALS หรือ GOOGLE_SERVICE_ACCOUNT_JSON');
    })();
  }
  try {
    return await sheetsClientPromise;
  } catch (error) {
    sheetsClientPromise = undefined;
    throw error;
  }
}

const headers = [
  'วันเวลา (Asia/Bangkok)', 'รหัสรอบเช็กชื่อ', 'วิชา', 'ห้อง',
  'รหัสนักเรียน', 'ชื่อ-นามสกุล', 'ผลการเช็กชื่อ', 'ระยะห่างจากขอบเขต (เมตร)', 'ความแม่นยำ GPS (เมตร)'
];

function quoteSheetName(name) {
  return `'${String(name).replaceAll("'", "''")}'`;
}

function safeCell(value) {
  const text = String(value ?? '');
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

export async function appendAttendance(settings, record) {
  if (!settings.spreadsheetId) throw new Error('ยังไม่ได้กำหนด Spreadsheet ID');
  const sheets = await getSheetsClient();
  const tab = settings.sheetName || 'Attendance';
  const metadata = await sheets.spreadsheets.get({
    spreadsheetId: settings.spreadsheetId,
    fields: 'sheets.properties.title',
  });
  const tabExists = (metadata.data.sheets || []).some((sheet) => sheet.properties?.title === tab);
  if (!tabExists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: settings.spreadsheetId,
      requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] },
    });
  }
  const range = `${quoteSheetName(tab)}!A1:I1`;

  const firstRow = await sheets.spreadsheets.values.get({
    spreadsheetId: settings.spreadsheetId,
    range,
  });
  if (!firstRow.data.values?.[0]?.length) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: settings.spreadsheetId,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: [headers] },
    });
  }

  const values = [[
    record.localTime,
    safeCell(record.sessionId),
    safeCell(record.subject),
    safeCell(record.room),
    safeCell(record.studentId),
    safeCell(record.studentName),
    'มาเรียน',
    Math.round(record.boundaryDistanceMeters ?? record.distanceMeters ?? 0),
    Math.round(record.accuracyMeters),
  ]];

  await sheets.spreadsheets.values.append({
    spreadsheetId: settings.spreadsheetId,
    range: `${quoteSheetName(tab)}!A:I`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values },
  });
}

export async function testSheets(settings) {
  if (!settings.spreadsheetId) throw new Error('กรุณากรอก Spreadsheet ID');
  const sheets = await getSheetsClient();
  const result = await sheets.spreadsheets.get({
    spreadsheetId: settings.spreadsheetId,
    fields: 'spreadsheetId,properties.title',
  });
  return result.data.properties?.title || 'Google Sheets';
}

export async function sendNotification(settings, message) {
  const provider = settings.notifyProvider || 'none';
  if (provider === 'none') return { skipped: true };

  if (provider === 'telegram') {
    if (!settings.telegramBotToken || !settings.telegramChatId) {
      throw new Error('ต้องกรอก Telegram Bot Token และ Chat ID ให้ครบ');
    }
    const response = await fetch(`https://api.telegram.org/bot${settings.telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: settings.telegramChatId, text: message }),
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.description || `Telegram ตอบกลับ HTTP ${response.status}`);
    return { sent: true };
  }

  if (provider === 'line') {
    if (!settings.lineChannelAccessToken || !settings.lineTargetId) {
      throw new Error('ต้องกรอก LINE Channel Access Token และ Target ID ให้ครบ');
    }
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${settings.lineChannelAccessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        to: settings.lineTargetId,
        messages: [{ type: 'text', text: message.slice(0, 4900) }],
      }),
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || `LINE ตอบกลับ HTTP ${response.status}`);
    return { sent: true };
  }

  throw new Error('ช่องทางแจ้งเตือนไม่ถูกต้อง');
}

export function makeAttendanceMessage(settings, record) {
  return [
    `📚 ${settings.schoolName || 'แจ้งเตือนการเข้าเรียน'}`,
    '✅ เช็กชื่อเข้าเรียนสำเร็จ',
    `ชื่อ: ${record.studentName}`,
    `รหัสนักเรียน: ${record.studentId}`,
    `วิชา: ${record.subject || '-'}`,
    `ห้อง: ${record.room || '-'}`,
    `เวลา: ${record.localTime}`,
    `ระยะห่างจากขอบเขต: ${Math.round(record.boundaryDistanceMeters ?? record.distanceMeters ?? 0)} เมตร`,
  ].join('\n');
}

export async function testNotification(settings) {
  return sendNotification(settings, `🔔 ทดสอบการแจ้งเตือน\n${settings.schoolName || 'ระบบเช็กชื่อ QR + GPS'}\nระบบเชื่อมต่อสำเร็จ`);
}

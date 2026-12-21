# QR Attendance — ระบบเช็กชื่อด้วย QR Code + GPS

เว็บไซต์ตัวอย่างสำหรับครูและนักเรียน ใช้ Node.js + Express ทำงานร่วมกับ Google Sheets และแจ้งเตือน Telegram Bot หรือ LINE Official Account

## ฟังก์ชันที่มี

- ครูเข้าสู่ระบบด้วยรหัสผ่านผู้ดูแล
- กำหนดชื่อโรงเรียน พิกัดจุดศูนย์กลาง รัศมี และความแม่นยำ GPS ที่ยอมรับได้
- สร้าง QR Code เฉพาะรอบ/คาบ พร้อมตั้งเวลาหมดอายุ 1–180 นาที
- นักเรียนสแกน QR ด้วยกล้องมือถือ จากนั้นกรอกรหัสนักเรียนและชื่อ
- เซิร์ฟเวอร์ตรวจเวลาของ QR ระยะจากพิกัดโรงเรียน และความแม่นยำ GPS ก่อนบันทึก
- บันทึกเวลา วิชา ห้อง รหัสนักเรียน ชื่อ และผลตรวจพื้นที่ลง Google Sheets
- ป้องกันการเช็กชื่อซ้ำด้วยรหัสนักเรียนเดิมใน QR รอบเดียวกัน
- แจ้งเตือน Telegram หรือ LINE ได้ เลือกช่องทางจากหน้าแอดมิน
- หน้าแอดมินแสดงรอบ QR ที่กำลังใช้งานและรายการเช็กชื่อล่าสุด
- ตั้งค่า QR, พิกัด และช่องทางแจ้งเตือนได้โดยไม่ต้องแก้ source code

> ระบบนี้เป็นชุดเริ่มต้นที่รันได้จริงหลังตั้งค่าบัญชี Google และ Bot ให้ครบ ไม่ได้รวมบัญชี Google, Bot Token, LINE Channel หรือรหัสผ่านผู้ดูแลมาให้

---

## 1) สิ่งที่ต้องติดตั้ง

- Node.js รุ่น LTS (แนะนำ Node.js 26 LTS หรือรุ่น LTS ที่ใหม่กว่าและรองรับ Node 22 ขึ้นไป)
- Google Account สำหรับสร้าง Google Sheets และ Service Account
- Telegram Bot หรือ LINE Official Account อย่างใดอย่างหนึ่ง (เลือกไม่แจ้งเตือนก็ได้)

ดาวน์โหลด Node.js: https://nodejs.org/en/download/

## 2) เริ่มรันบน Windows 10/11

1. แตก ZIP ไฟล์นี้ไว้ในโฟลเดอร์ เช่น `C:\QR-Attendance`
2. เปิดโฟลเดอร์ด้วย VS Code หรือเปิด Terminal/Command Prompt ในโฟลเดอร์นั้น
3. คัดลอกไฟล์ตัวอย่างการตั้งค่า:

```powershell
copy .env.example .env
```

4. เปิดไฟล์ `.env` แล้วแก้ไข `ADMIN_PASSWORD` และ `SESSION_SECRET` ให้เป็นค่าของตัวเอง ห้ามใช้ค่าตัวอย่าง
5. ติดตั้งแพ็กเกจและเริ่มเว็บ:

```powershell
npm install
npm start
```

6. เปิดเว็บแอดมินที่ `http://localhost:3000/admin`
7. เข้าระบบด้วย `ADMIN_PASSWORD` ที่กำหนดไว้ใน `.env`

ระหว่างพัฒนาใช้ `npm run dev` เพื่อให้ Node.js รีสตาร์ตเมื่อแก้ไฟล์

## 3) เชื่อม Google Sheets

1. เข้า Google Cloud Console: https://console.cloud.google.com/
2. สร้างหรือเลือกโปรเจกต์ แล้วเปิดใช้งาน **Google Sheets API**
3. สร้าง Service Account และสร้าง JSON key สำหรับ Service Account ดาวน์โหลดไฟล์ JSON เก็บไว้ในโฟลเดอร์โปรเจกต์เป็น `service-account.json`
4. เปิดไฟล์ JSON แล้วคัดลอกค่า `client_email`
5. สร้าง Google Sheets ใหม่ แล้วกด Share/แชร์ ให้ `client_email` ที่ได้เป็น Editor
6. คัดลอก Spreadsheet ID จาก URL รูปแบบนี้:

```text
https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit
```

7. เปิดหน้าแอดมิน → ตั้งค่า → วาง Spreadsheet ID และกำหนดชื่อแท็บ เช่น `Attendance`
8. กด **ทดสอบการเชื่อมต่อ Google Sheets**

ระบบจะสร้างแท็บและหัวตารางให้อัตโนมัติหากยังไม่มี และเพิ่มแถวใหม่ทุกครั้งที่เช็กชื่อสำเร็จ

### วิธีระบุไฟล์บัญชี Google

ค่าใน `.env.example` ตั้งไว้ดังนี้:

```env
GOOGLE_APPLICATION_CREDENTIALS=./service-account.json
```

ถ้าใช้โฮสต์ที่ไม่สะดวกอัปโหลดไฟล์ ให้ตั้ง Environment Variable ชื่อ `GOOGLE_SERVICE_ACCOUNT_JSON` เป็นเนื้อหา JSON ทั้งไฟล์ในบรรทัดเดียวแทน (ไม่ต้องตั้งทั้งสองวิธีพร้อมกัน)

**ห้าม** ส่งไฟล์ `service-account.json`, `.env`, Bot Token หรือ Channel Access Token ให้ผู้อื่น และห้ามอัปโหลดเข้า GitHub แบบสาธารณะ

## 4) ตั้งค่าพื้นที่ GPS

1. นำอุปกรณ์ผู้ดูแลไปยังจุดที่ต้องการให้เป็นศูนย์กลางพื้นที่เช็กชื่อ
2. เปิดหน้าแอดมินผ่าน HTTPS หรือ `localhost` แล้วกด **ใช้ตำแหน่งปัจจุบันของอุปกรณ์นี้**
3. กำหนดรัศมี เช่น `100` เมตร
4. ตั้ง GPS คลาดเคลื่อนได้ไม่เกิน เช่น `100` เมตร
5. กดบันทึกการตั้งค่า

พิกัดต้องตั้งตอนอยู่ที่โรงเรียนจริง ถ้าใช้อุปกรณ์ที่ GPS ไม่แม่น ให้กรอก Latitude/Longitude ด้วยตนเองจากแผนที่ที่เชื่อถือได้

**หมายเหตุ GPS:** เบราว์เซอร์จะให้ตำแหน่งได้เมื่อเว็บไซต์เป็น HTTPS (ยกเว้น localhost) และนักเรียนต้องอนุญาต Location/GPS การใช้ GPS บนเว็บไม่สามารถป้องกันการปลอมพิกัดหรือการส่งต่อภาพ QR ได้ 100% ควรให้ครูดูแลการเช็กชื่อและใช้ QR อายุสั้น

## 5) ตั้งค่า Telegram Bot

1. เปิด Telegram แล้วค้นหา `@BotFather` เพื่อสร้าง Bot ใหม่
2. เก็บ Bot Token เป็นความลับ
3. เปิดแชตกับ Bot ที่สร้าง แล้วกด Start หรือส่ง `/start`
4. หา Chat ID ของตัวเอง/กลุ่มจากการอัปเดตของ Bot API โดยดูค่า `message.chat.id` ใน `getUpdates` ของ Bot หลังจากส่งข้อความหา Bot แล้ว
5. หน้าแอดมิน → ช่องทางแจ้งเตือน → Telegram Bot
6. ใส่ Bot Token และ Chat ID แล้วกดบันทึก
7. กด **ส่งข้อความทดสอบ**

ตัวอย่างรูปแบบ API สำหรับตรวจรายการอัปเดต (อย่าแชร์ URL ที่มี Token):

```text
https://api.telegram.org/bot<TOKEN>/getUpdates
```

กรณีส่งเข้ากลุ่ม ต้องเพิ่ม Bot เข้าไปในกลุ่ม และใช้ Chat ID ของกลุ่ม

## 6) ตั้งค่า LINE Official Account

LINE Notify ปิดบริการแล้ว ระบบนี้จึงใช้ **LINE Messaging API** ผ่าน LINE Official Account แทน

1. สร้าง LINE Official Account และเปิดใช้งาน Messaging API ใน LINE Developers
2. คัดลอก Channel Access Token และ Channel Secret จาก Channel ที่ถูกต้อง
3. นำ URL เว็บไซต์ HTTPS ของคุณไปตั้งเป็น Webhook URL โดยเติม `/api/line/webhook` เช่น:

```text
https://your-domain.example/api/line/webhook
```

4. เปิดใช้งาน Use webhook ในหน้าตั้งค่า Messaging API แล้วกด Verify
5. เพิ่ม Official Account เป็นเพื่อน หรือเชิญ Official Account เข้า Group ที่ต้องการให้แจ้งเตือน จากนั้นส่งข้อความทดสอบ/ข้อความในกลุ่มเพื่อให้ระบบได้รับ webhook event
6. กลับมาหน้าแอดมิน กดรีเฟรช จะเห็น User ID หรือ Group ID ที่ระบบตรวจพบ กดรายการที่ต้องการเพื่อใส่เป็น Target ID
7. ใส่ Channel Access Token และ Channel Secret แล้วกดบันทึก
8. เลือก LINE Official Account แล้วกด **ส่งข้อความทดสอบ**

LINE อาจไม่ส่ง Push Message ถึงผู้รับที่ยังไม่ได้เพิ่ม Official Account เป็นเพื่อน หรือบล็อกบัญชีไว้ สำหรับการส่งเข้ากลุ่ม Official Account ต้องเป็นสมาชิกกลุ่มนั้นด้วย

## 7) วิธีใช้งานในแต่ละคาบ

1. ครูเปิดหน้า `/admin` และเข้าสู่ระบบ
2. กรอกชื่อวิชา ห้อง และเวลาหมดอายุ QR แล้วกดสร้าง QR
3. ให้นักเรียนเปิดกล้องมือถือสแกน QR
4. นักเรียนกรอกรหัสนักเรียนและชื่อ อนุญาต Location แล้วกดตรวจตำแหน่งและเช็กชื่อ
5. ระบบจะตรวจ QR + เวลา + พิกัด + ความแม่นยำ GPS ก่อนบันทึกลง Google Sheets
6. ครูดูรายการล่าสุดได้จากหน้าแอดมิน และรับข้อความแจ้งเตือนผ่านช่องทางที่เลือก

## 8) นำไปโฮสต์ออนไลน์ / ใช้จากมือถือ

สามารถรันบนเครื่องที่มี Node.js, Ubuntu VPS, Docker หรือแพลตฟอร์มที่รองรับ Node.js ได้

ค่าพื้นฐานที่โฮสต์ต้องใช้:

- Build/Install: `npm install`
- Start: `npm start`
- Port: ใช้ค่าจาก Environment Variable `PORT` (ถ้าไม่กำหนดจะใช้ 3000)
- Runtime: Node.js 22 ขึ้นไป (แนะนำ LTS)
- ต้องมี HTTPS เพื่อใช้ GPS บนอุปกรณ์มือถือ
- ตั้งค่า `ADMIN_PASSWORD`, `SESSION_SECRET` และข้อมูล Google Service Account ใน Environment Variables
- ต้องมี Persistent Disk/Volume สำหรับโฟลเดอร์ `/app/data` (ถ้าใช้ Docker ตาม Dockerfile) เพื่อเก็บการตั้งค่าและข้อมูลของระบบ

**ตัวอย่าง Render:** สร้าง Web Service จากโปรเจกต์นี้ ตั้ง Build Command เป็น `npm install` และ Start Command เป็น `npm start` แล้วเพิ่ม Persistent Disk ที่ `/app/data` ก่อนใช้งานจริง ใส่ Environment Variables ตาม `.env.example` และตั้ง `NODE_ENV=production`

**ตัวอย่าง Docker:**

```bash
docker build -t qr-attendance .
docker run -p 3000:3000 --env-file .env -v qr-attendance-data:/app/data qr-attendance
```

ตั้งค่า `baseUrl` ในหน้าแอดมินเป็น URL HTTPS จริงของเว็บ เพื่อให้ QR ที่สร้างเปิดจากมือถือได้ถูกต้อง

> แอปนี้เก็บฐานข้อมูลการป้องกันเช็กชื่อซ้ำและ Session ไว้ในไฟล์ JSON เหมาะกับการรันหนึ่ง Instance/หนึ่ง Process ไม่ควรเปิดหลาย Instance พร้อมกันโดยไม่เปลี่ยนเป็นฐานข้อมูลกลาง เช่น PostgreSQL เพราะการป้องกันเช็กซ้ำอาจไม่ครอบคลุมข้ามเครื่อง

## 9) ข้อจำกัดและความปลอดภัย

- GPS บนเบราว์เซอร์เป็นข้อมูลจากอุปกรณ์ ไม่ใช่การยืนยันตำแหน่งที่ป้องกันการปลอมได้เด็ดขาด
- QR อาจถูกถ่ายรูปหรือส่งต่อได้ ควรกำหนดอายุสั้นและสร้าง QR ใหม่ทุกคาบ
- ระบบป้องกันรหัสนักเรียนซ้ำต่อ QR รอบเดียวกัน แต่ยังไม่ได้เชื่อมฐานข้อมูลทะเบียนนักเรียนเพื่อยืนยันว่าชื่อกับรหัสตรงกัน
- ข้อมูลรหัสและชื่อที่กรอกจะถูกส่งไป Google Sheets และเก็บรายการล่าสุดไว้ในเซิร์ฟเวอร์ ควรแจ้งนักเรียนและโรงเรียนให้ทราบถึงการใช้งานข้อมูล
- ใช้ HTTPS, ตั้งรหัสผ่านผู้ดูแลที่เดายาก และเก็บ `.env`, `service-account.json`, `data/settings.json` ให้ปลอดภัย
- Express Session ใช้ Memory Store ในชุดเริ่มต้น หากเซิร์ฟเวอร์รีสตาร์ต ผู้ดูแลอาจต้องเข้าสู่ระบบใหม่

## 10) แก้ปัญหาเบื้องต้น

- **GPS ใช้ไม่ได้บนมือถือ:** เปิดเว็บไซต์ด้วย HTTPS, เปิด Location ของมือถือ และอนุญาตตำแหน่งให้เบราว์เซอร์
- **Google Sheets เขียนไม่ได้:** ตรวจว่าเปิด Sheets API แล้ว, แชร์ชีตให้ `client_email` เป็น Editor, Spreadsheet ID และชื่อแท็บถูกต้อง
- **Telegram ไม่แจ้งเตือน:** ตรวจ Token, Chat ID, กด Start กับ Bot แล้ว และลองส่งข้อความทดสอบ
- **LINE ไม่แจ้งเตือน:** ตรวจ Channel Access Token/Secret, Webhook URL, เปิด Use webhook, ให้ OA เป็นเพื่อนหรืออยู่ในกลุ่ม และใช้ Target ID ที่ตรวจพบ
- **QR เปิดไม่ได้จากมือถือ:** ต้องเปิด URL เว็บที่เข้าถึงจากอินเทอร์เน็ตได้ และตั้ง `baseUrl` เป็น URL HTTPS จริง ห้ามใช้ `localhost` สำหรับ QR ที่ให้นักเรียนสแกนจากเครื่องอื่น

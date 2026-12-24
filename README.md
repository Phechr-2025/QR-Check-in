# เว็บเช็คชื่อด้วย QR ลง Google Sheets

เว็บแอป Node.js สำหรับสร้างบัญชีผู้เข้าร่วมและรหัส QR เช็คชื่อ บันทึกข้อมูลลง Google Sheets โดยใช้ Google Sheets API จากเซิร์ฟเวอร์ ไม่ใช้ Google Apps Script

## ต้องเตรียม

- Node.js 18 ขึ้นไป
- Google Sheet ที่ต้องการใช้
- Google Cloud project ที่เปิด Google Sheets API และสร้าง Service Account พร้อม JSON key

## ติดตั้งและเปิดใช้

1. คัดลอก `.env.example` เป็น `.env` แล้วตั้ง `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` และ `GOOGLE_SHEET_ID` ให้เรียบร้อย
2. วางไฟล์ key ของ Service Account ไว้ในโฟลเดอร์โปรเจกต์ชื่อ `service-account.json` (หรือกำหนดตำแหน่งใน `GOOGLE_SERVICE_ACCOUNT_JSON`)
3. แชร์ Google Sheet ให้ email ของ Service Account โดยให้สิทธิ์ Editor
4. ติดตั้งและเริ่มเว็บ:

   ```bash
   npm install
   npm start
   ```

5. เปิด `http://localhost:3000/admin/login` แล้วล็อกอินด้วย `ADMIN_USERNAME` และ `ADMIN_PASSWORD`
6. กด “สร้างหัวตาราง / ตรวจการเชื่อมต่อ” จากนั้นเพิ่มผู้เข้าร่วมและกด “ดู QR”

เมื่อผู้เข้าร่วมล็อกอินที่ `/login` จะเห็น QR ของตนเอง สแกน QR แล้วกดยืนยันเพื่อเพิ่มรายการลงแท็บ `Attendance` คอลัมน์เวลา (ไทย), รหัสผู้เข้าร่วม, ชื่อ และสถานะ

## ตั้งค่า Google Sheet

`GOOGLE_SHEET_ID` คือส่วนระหว่าง `/d/` และ `/edit` ใน URL ของชีต เช่น

```
https://docs.google.com/spreadsheets/d/1AbC_example_id/edit
```

ระบบเขียนข้อมูลลงแท็บชื่อ `Attendance` หากยังไม่มีแท็บ ให้สร้างแท็บนี้ก่อนกดตรวจการเชื่อมต่อ

## นำขึ้นโฮสต์

นำโฟลเดอร์นี้ขึ้นโฮสต์ที่รองรับ Node.js แล้วกำหนด environment variables จาก `.env.example` ในหน้า settings ของโฮสต์ ตั้ง `BASE_URL` เป็น URL สาธารณะของเว็บ และตั้ง `NODE_ENV=production` เพื่อเปิด cookie แบบ HTTPS จากนั้นสั่ง `npm install` และ `npm start` เก็บ `DATA_FILE` บนพื้นที่ persistent ของโฮสต์ เพราะไฟล์นี้เก็บบัญชีผู้เข้าร่วมและ password hash

### Railway

เชื่อม repo นี้กับ Railway แล้วเลือก deploy เป็น Node.js ได้เลย ระบบอ่าน `process.env.PORT` ที่ Railway กำหนดให้อัตโนมัติ และใช้ `RAILWAY_PUBLIC_DOMAIN` สร้างลิงก์ QR หากยังไม่ได้กำหนด `BASE_URL` เว็บจะเปิดหน้า `/setup` ได้แม้ตั้งค่า Variables ไม่ครบ โดยหน้านี้จะแจ้งค่าที่ต้องเพิ่ม เช่น `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `GOOGLE_SHEET_ID` และ Service Account เมื่อเติมค่าแล้ว Railway จะ restart/deploy และเข้า `/admin/login` ได้

## ข้อมูลสำคัญ

- รหัสผ่านผู้เข้าร่วมเก็บเป็น scrypt hash ส่วนรหัสผ่านผู้ดูแลตั้งผ่าน environment variable
- QR เป็น token ที่เซ็นด้วย `SESSION_SECRET`; รักษาค่านี้ให้คงเดิมหลังสร้าง QR
- ทุกครั้งที่ยืนยันเช็คชื่อจะเพิ่มแถวใหม่ลงชีต
- เก็บ Service Account key และ `.env` เป็นความลับ อย่า commit ขึ้น Git

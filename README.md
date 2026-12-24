# เว็บเช็คชื่อด้วย QR ลง Google Sheets

เว็บแอป Node.js สำหรับสร้างบัญชีผู้เข้าร่วมและรหัส QR เช็คชื่อ บันทึกข้อมูลลง Google Sheets โดยใช้ Google Sheets API จากเซิร์ฟเวอร์ ไม่ใช้ Google Apps Script ค่า default อยู่ใน `config.js`; environment variables มีลำดับความสำคัญเหนือค่า default เสมอ

## ต้องเตรียม

- Node.js 18 ขึ้นไป
- Google Sheet ที่ต้องการใช้
- Google Cloud project ที่เปิด Google Sheets API และสร้าง Service Account พร้อม JSON key

## ติดตั้งและเปิดใช้

1. (ไม่บังคับ) คัดลอก `.env.example` เป็น `.env` เพื่อ override ค่าใน `config.js` และตั้ง `SESSION_SECRET` ให้เป็นค่าคงที่
2. ติดตั้งและเริ่มเว็บ:

   ```bash
   npm install
   npm start
   ```

3. เปิด `http://localhost:3000/admin/login` แล้วล็อกอินด้วย `admin` / `1234` (หรือค่าที่กำหนดใน environment variables)
4. กรอก Google Sheet ID และ Service Account JSON ในส่วน “ตั้งค่า Google Sheets” หลังล็อกอิน แล้วกด “สร้างหัวตาราง / ตรวจการเชื่อมต่อ” จากนั้นเพิ่มผู้เข้าร่วมและกด “ดู QR”

เมื่อผู้เข้าร่วมล็อกอินที่ `/login` จะเห็น QR ของตนเอง สแกน QR แล้วกดยืนยันเพื่อเพิ่มรายการลงแท็บ `Attendance` คอลัมน์เวลา (ไทย), รหัสผู้เข้าร่วม, ชื่อ และสถานะ

## ตั้งค่า Google Sheet

`GOOGLE_SHEET_ID` คือส่วนระหว่าง `/d/` และ `/edit` ใน URL ของชีต เช่น

```
https://docs.google.com/spreadsheets/d/1AbC_example_id/edit
```

ระบบเขียนข้อมูลลงแท็บชื่อ `Attendance` หากยังไม่มีแท็บ ให้สร้างแท็บนี้ก่อนกดตรวจการเชื่อมต่อ

## เมนูหลังบ้าน

- **ภาพรวม** แสดงจำนวนบัญชี สถานะ Sheets และรายการเช็คชื่อล่าสุดของวันนี้
- **ผู้เข้าร่วม** เพิ่ม ค้นหา แก้ไข เปิด/ปิดบัญชี และเปิด QR รายคน
- **ประวัติ** ดูรายการเช็คชื่อย้อนหลังแยกตามวันที่
- **ตั้งค่า** บันทึก Google Sheet ID และ Service Account JSON หลังล็อกอิน

ระบบป้องกันการเช็คชื่อซ้ำของบัญชีเดิมภายในวันเดียวกัน (อิงเวลาไทย)

การล็อกอินใช้ session cookie ที่รองรับ HTTPS หลัง reverse proxy และจะบันทึก session ก่อนเปลี่ยนหน้า

## นำขึ้นโฮสต์

นำโฟลเดอร์นี้ขึ้นโฮสต์ที่รองรับ Node.js แล้วกำหนด environment variables จาก `.env.example` ในหน้า settings ของโฮสต์ ตั้ง `BASE_URL` เป็น URL สาธารณะของเว็บ และตั้ง `NODE_ENV=production` เพื่อเปิด cookie แบบ HTTPS จากนั้นสั่ง `npm install` และ `npm start` เก็บ `DATA_FILE` บนพื้นที่ persistent ของโฮสต์ เพราะไฟล์นี้เก็บบัญชีผู้เข้าร่วมและ password hash

### Railway

เชื่อม repo นี้กับ Railway แล้วเลือก deploy เป็น Node.js ได้เลย ระบบอ่าน `PORT` ที่ Railway กำหนดให้อัตโนมัติ และใช้ `RAILWAY_PUBLIC_DOMAIN` สร้างลิงก์ QR หากยังไม่ได้กำหนด `BASE_URL` เข้า `/admin/login` ด้วย `admin` / `1234` ได้ทันทีเมื่อไม่มี `ADMIN_USERNAME` และ `ADMIN_PASSWORD` ใน Variables ส่วน `GOOGLE_SHEET_ID` และ Service Account JSON กรอกภายหลังได้จากหน้า admin เว็บจะเก็บการตั้งค่าไว้ใน `DATA_FILE`; ควรผูก Railway Volume กับตำแหน่งไฟล์นี้เพื่อเก็บข้อมูลข้าม deploy

## ข้อมูลสำคัญ

- ค่าเริ่มต้นของผู้ดูแลคือ `admin` / `1234` ใน `config.js`; เมื่อกำหนด `ADMIN_USERNAME` หรือ `ADMIN_PASSWORD` ใน environment variables แอปจะใช้ค่าที่กำหนดแทนค่า default
- รหัสผ่านผู้เข้าร่วมเก็บเป็น scrypt hash
- QR เป็น token ที่เซ็นด้วย `SESSION_SECRET`; รักษาค่านี้ให้คงเดิมหลังสร้าง QR
- ทุกครั้งที่ยืนยันเช็คชื่อจะเพิ่มแถวใหม่ลงชีต
- เก็บ Service Account key และ `.env` เป็นความลับ อย่า commit ขึ้น Git

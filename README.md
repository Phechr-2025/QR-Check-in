# QR Check-in Admin

เว็บแอปจัดการฟอร์มเช็คชื่อแบบแอดมินล้วน สร้างฟอร์มกิจกรรมแล้วแชร์ QR หรือลิงก์ให้ผู้เข้าร่วมกรอกชื่อ นามสกุล ชั้น และเลขที่ ข้อมูลส่งเข้า Google Sheets ผ่าน API จากเซิร์ฟเวอร์ ไม่ใช้ Google Apps Script

## วิธีใช้

1. เปิด `/admin/login` แล้วเข้าสู่ระบบแอดมิน ค่าเริ่มต้น `admin` / `1234` (ตั้งค่า override ได้ด้วย environment variables)
2. เข้าเมนู **ฟอร์มและ QR** แล้วเลือก **สร้างฟอร์ม**
3. ตั้งชื่อกิจกรรม เลือกช่องที่ต้องการเก็บ ทำเครื่องหมายช่องที่ต้องบังคับกรอก ใส่ตัวเลือกชั้น และกำหนดเลขที่สูงสุดได้
4. เปิดฟอร์มที่สร้าง แล้วดาวน์โหลดภาพ QR หรือคัดลอก URL ไปส่งให้ผู้เข้าร่วม
5. ผู้เข้าร่วมเปิดลิงก์ กรอกข้อมูล แล้วกดส่ง ระบบจะบันทึกคำตอบลง Google Sheets

เมนูหลังบ้านมีภาพรวม ฟอร์มและ QR รายชื่อเช็คชื่อ และตั้งค่า Google Sheets ผู้เข้าร่วมไม่ต้องสร้างบัญชีหรือล็อกอิน

## ติดตั้งในเครื่อง

ต้องใช้ Node.js 18 ขึ้นไป

```bash
npm install
npm start
```

เปิด `http://localhost:3000/admin/login` ค่า default อยู่ใน `config.js` และ environment variables มีลำดับความสำคัญเหนือค่า default

## ตั้งค่า Google Sheets

หลังล็อกอินแอดมิน เปิดเมนู **ตั้งค่า** แล้วกรอก Sheet ID และ Service Account JSON จาก Google Cloud จากนั้นกดตรวจการเชื่อมต่อ / สร้างหัวตาราง แชร์ชีตให้ `client_email` ของ Service Account ด้วยสิทธิ์ Editor

Sheet ID คือข้อความระหว่าง `/d/` และ `/edit` ใน URL ของชีต ระบบสร้างหัวตารางในแท็บ `Attendance` โดยใช้คอลัมน์ เวลา, ชื่อฟอร์ม, ชื่อ, นามสกุล, ชั้น, เลขที่ และรหัสฟอร์ม

## Deploy บน Railway หรือโฮสต์ Node.js

เชื่อม GitHub repo แล้ว deploy เป็น Node.js ได้ ระบบอ่าน `PORT` ที่โฮสต์กำหนดอัตโนมัติ และใช้ `RAILWAY_PUBLIC_DOMAIN` สร้างลิงก์ QR หากไม่ได้กำหนด `BASE_URL` ตั้ง environment variables ได้ในหน้าโฮสต์ หรือใช้ค่าเริ่มต้นใน `config.js`

Environment variables ที่รองรับ: `PORT`, `BASE_URL`, `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `DATA_FILE`, `NODE_ENV`

ตั้ง `SESSION_SECRET` ให้คงที่เพื่อให้ QR เดิมใช้งานได้หลัง restart และผูก persistent volume ให้ `DATA_FILE` เพื่อเก็บฟอร์มกับรายการที่ส่งข้าม deploy

## ความปลอดภัย

- ค่าแอดมินเริ่มต้นคือ `admin` / `1234`; ตั้งค่า `ADMIN_USERNAME` และ `ADMIN_PASSWORD` เฉพาะของคุณก่อนเปิดเว็บสาธารณะ
- Service Account JSON ที่กรอกหลังล็อกอินจะถูกเก็บใน `DATA_FILE` และไม่แสดงกลับในหน้าเว็บ
- QR ใช้ slug สุ่มยาวสำหรับเปิดฟอร์ม หากปิดฟอร์มแล้วลิงก์จะส่งข้อมูลไม่ได้

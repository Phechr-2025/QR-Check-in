const crypto = require('crypto');

const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN;

// Values in this file are defaults. Environment variables take precedence.
module.exports = {
  port: Number(process.env.PORT ?? 3000),
  baseUrl: (process.env.BASE_URL ?? (railwayDomain ? `https://${railwayDomain}` : '')).replace(/\/$/, ''),
  sessionSecret: process.env.SESSION_SECRET ?? crypto.randomBytes(32).toString('hex'),
  adminUsername: process.env.ADMIN_USERNAME ?? 'admin',
  adminPassword: process.env.ADMIN_PASSWORD ?? '1234',
  googleSheetId: process.env.GOOGLE_SHEET_ID ?? '',
  googleServiceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '',
  dataFile: process.env.DATA_FILE ?? './data.json',
  production: process.env.NODE_ENV === 'production'
};

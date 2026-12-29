const smtpPassword = process.env.SMTP_PASSWORD
  ?? process.env.GMAIL_SMTP_APP_PASSWORD
  ?? (process.env.GMAIL_SMTP_APP_PASSWORD_BASE64
    ? Buffer.from(process.env.GMAIL_SMTP_APP_PASSWORD_BASE64, 'base64').toString('utf8')
    : undefined);

const midtransServerKey = process.env.MIDTRANS_SERVER_KEY
  ?? (process.env.MIDTRANS_SERVER_KEY_BASE64
    ? Buffer.from(process.env.MIDTRANS_SERVER_KEY_BASE64, 'base64').toString('utf8')
    : undefined);

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL,
  storageConnectionString: process.env.STORAGE_CONNECTION_STRING ?? 'UseDevelopmentStorage=true',
  otpTtlSeconds: Number(process.env.OTP_TTL_SECONDS ?? 600),
  otpRateLimit: Number(process.env.OTP_RATE_LIMIT ?? 5),
  smtpHost: process.env.SMTP_HOST?.trim() ?? 'smtp.gmail.com',
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER?.trim() ?? 'nuansainvite.site@gmail.com',
  smtpPassword: smtpPassword?.replace(/\s+/g, ''),
  smtpFrom: process.env.SMTP_FROM?.trim() ?? 'Nuansa Invite <nuansainvite.site@gmail.com>',
  smtpSettingsProvided: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'GMAIL_SMTP_APP_PASSWORD', 'GMAIL_SMTP_APP_PASSWORD_BASE64']
    .some((key) => process.env[key] !== undefined),
  superAdminEmail: process.env.SUPER_ADMIN_EMAIL?.toLowerCase(),
  midtransServerKey: midtransServerKey?.trim(),
  midtransClientKey: process.env.MIDTRANS_CLIENT_KEY,
  midtransIsProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true'
};

export const isDevelopment = config.nodeEnv !== 'production';

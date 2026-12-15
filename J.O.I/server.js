require('dotenv').config();

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const nodemailer = require('nodemailer');
const { createClient } = require('@supabase/supabase-js');
const REGISTRATION_CURRICULUM = require('./registration-curriculum.json');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE_URL = process.env.SITE_URL || `http://localhost:${PORT}`;
const ALLOWED_ORIGINS = new Set(
  [
    SITE_URL,
    ...String(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  ]
    .map((u) => {
      try {
        return new URL(u).origin;
      } catch {
        return '';
      }
    })
    .filter(Boolean)
);
const SKIP_STARTUP_SEEDS = String(process.env.SKIP_STARTUP_SEEDS || '').toLowerCase() === 'true';
const ENABLE_BACKGROUND_JOBS = String(process.env.ENABLE_BACKGROUND_JOBS || 'true').toLowerCase() !== 'false';
const PAYMENT_RECEIPT_BUCKET = 'joi-payment-receipts';
const STUDENT_DOCUMENT_BUCKET = 'joi-student-documents';
const STUDENT_DOCUMENT_ALLOWED_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const MAX_PAYMENT_RECEIPT_BYTES = 3 * 1024 * 1024;
const MAX_STUDENT_DOCUMENT_BYTES = Number(process.env.MAX_STUDENT_DOCUMENT_BYTES || 20 * 1024 * 1024);
const DOCUMENT_CATEGORIES = new Map([
  ['form-138', 'Form 138'],
  ['good-moral', 'Certificate of Good Moral Character'],
  ['birth-certificate', 'Birth Certificate']
]);
const LIFECYCLE_STATUSES = [
  'Officially Enrolled', 'Unofficially Enrolled', 'Pending Application',
  'Dropped', 'Graduated', 'Transferred'
];
const PAYMENT_METHODS = new Set([
  'QR Ph Dynamic (GCash)',
  'QR Ph Dynamic (All Banks / InstaPay)'
]);
const REGISTRATION_MISC_FEES = [
  ['Athletics', 300],
  ['Audio Visual', 400],
  ['Cultural', 150],
  ['E-Learning', 250],
  ['Energy Charge', 350],
  ['Guidance and Counseling', 200],
  ['Insurance', 150],
  ['Medical/Dental', 400],
  ['Publication', 150],
  ['Registration', 400],
  ['Student Council', 100],
  ['Enrichment Program', 200],
  ['Library', 500]
];
const REGISTRATION_MISC_TOTAL = REGISTRATION_MISC_FEES.reduce((sum, [, amount]) => sum + amount, 0);
const APPLICANT_COURSE_CODES = [
  'BSCOE', 'BSCS', 'BSIT', 'BSIE', 'BSARCH',
  'BSBA-FM', 'BSA', 'BSBA-MM', 'BSHM',
  'BSN', 'BSMT', 'BSPHARM', 'BSPSYCH',
  'BSCRIM', 'AB-COMM'
];
const APPLICANT_COURSE_CODE_SET = new Set(APPLICANT_COURSE_CODES);

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error(
    'Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SERVICE_ROLE_KEY in .env before starting the Supabase backend.'
  );
}
if (!Number.isSafeInteger(MAX_STUDENT_DOCUMENT_BYTES) || MAX_STUDENT_DOCUMENT_BYTES < 1) {
  throw new Error('MAX_STUDENT_DOCUMENT_BYTES must be a positive integer.');
}

class NoopWebSocket {}
const supabaseClientOptions = {
  auth: { autoRefreshToken: false, persistSession: false },
  ...(typeof globalThis.WebSocket === 'undefined' ? { realtime: { transport: NoopWebSocket } } : {})
};
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, supabaseClientOptions);
const authClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, supabaseClientOptions);

const PUBLIC_COURSES_CACHE_TTL_MS = 60 * 1000;
let publicCoursesCache = { expiresAt: 0, courses: null };

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return false;
}

function getCorsHeaders(req) {
  const origin = req?.headers?.origin;
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  };
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin, Accept-Encoding';
  } else {
    headers['Vary'] = 'Accept-Encoding';
  }
  return headers;
}

function sendJson(res, status, data) {
  const payload = Buffer.from(JSON.stringify(data), 'utf8');
  const baseHeaders = {
    ...(res._corsHeaders || {}),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };
  if (res._acceptsGzip && payload.length >= 1024) {
    const compressed = zlib.gzipSync(payload, { level: 6 });
    res.writeHead(status, {
      ...baseHeaders,
      'Content-Encoding': 'gzip',
      'Content-Length': compressed.length
    });
    return res.end(compressed);
  }
  res.writeHead(status, {
    ...baseHeaders,
    'Content-Length': payload.length
  });
  res.end(payload);
}

function decodePaymentReceipt(dataUrl, fileName) {
  const match = /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''));
  if (!match) {
    throw new HttpError(400, 'Attach a PNG, JPG, WebP, or PDF receipt file.');
  }

  const [, contentType, encoded] = match;
  const buffer = Buffer.from(encoded, 'base64');
  if (!buffer.length || buffer.length > MAX_PAYMENT_RECEIPT_BYTES) {
    throw new HttpError(400, 'Receipt file must be smaller than 3 MB.');
  }

  const isPng = contentType === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const isJpeg = contentType === 'image/jpeg' && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  const isWebp = contentType === 'image/webp'
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP';
  const isPdf = contentType === 'application/pdf'
    && buffer.subarray(0, 1024).indexOf(Buffer.from('%PDF-', 'ascii')) !== -1;
  if (!isPng && !isJpeg && !isWebp && !isPdf) {
    throw new HttpError(400, 'The uploaded receipt file does not match its declared file type.');
  }

  const safeFileName = path.basename(String(fileName || 'receipt').replace(/\\/g, '/'))
    .replace(/[^a-zA-Z0-9._-]/g, '_') || 'receipt';
  return { buffer, contentType, safeFileName };
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > 5 * 1024 * 1024) {
        reject(new HttpError(413, 'Request payload is too large.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new HttpError(400, 'Invalid JSON payload.'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (declaredLength > maxBytes) {
      req.resume();
      reject(new HttpError(413, 'The uploaded file exceeds the configured size limit.'));
      return;
    }

    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.resume();
        reject(new HttpError(413, 'The uploaded file exceeds the configured size limit.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks, size)));
    req.on('error', reject);
  });
}

async function query(builder) {
  const { data, error } = await builder;
  if (error) throw error;
  return data;
}

async function rows(table, orderColumn) {
  const pageSize = 1000;
  const result = [];
  for (let from = 0; ; from += pageSize) {
    let request = supabase.from(table).select('*');
    if (orderColumn) request = request.order(orderColumn, { ascending: true });
    const page = await query(request.range(from, from + pageSize - 1));
    result.push(...page);
    if (page.length < pageSize) return result;
  }
}

async function one(table, idColumn, id) {
  return query(
    supabase.from(table).select('*').eq(idColumn, id).maybeSingle()
  );
}

async function insertOne(table, record) {
  return query(supabase.from(table).insert(record).select('*').single());
}

async function updateOne(table, idColumn, id, patch) {
  return query(
    supabase.from(table).update(patch).eq(idColumn, id).select('*').maybeSingle()
  );
}

async function ensurePaymentReceiptBucket() {
  const allowedMimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw listError;
  if (buckets.some((bucket) => bucket.name === PAYMENT_RECEIPT_BUCKET)) {
    const { error } = await supabase.storage.updateBucket(PAYMENT_RECEIPT_BUCKET, {
      public: false,
      fileSizeLimit: MAX_PAYMENT_RECEIPT_BYTES,
      allowedMimeTypes
    });
    if (error) throw error;
    return;
  }

  const { error: createError } = await supabase.storage.createBucket(PAYMENT_RECEIPT_BUCKET, {
    public: false,
    fileSizeLimit: MAX_PAYMENT_RECEIPT_BYTES,
    allowedMimeTypes
  });
  if (!createError) return;

  const { data: refreshedBuckets, error: refreshError } = await supabase.storage.listBuckets();
  if (refreshError) throw refreshError;
  if (!refreshedBuckets.some((bucket) => bucket.name === PAYMENT_RECEIPT_BUCKET)) {
    throw createError;
  }
}

async function ensureStudentDocumentBucket() {
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw listError;
  const bucket = buckets.find((item) => item.name === STUDENT_DOCUMENT_BUCKET);
  if (bucket) {
    const { error } = await supabase.storage.updateBucket(STUDENT_DOCUMENT_BUCKET, {
      public: false,
      fileSizeLimit: MAX_STUDENT_DOCUMENT_BYTES,
      allowedMimeTypes: STUDENT_DOCUMENT_ALLOWED_MIME_TYPES
    });
    if (error) throw error;
    return;
  }

  const { error: createError } = await supabase.storage.createBucket(STUDENT_DOCUMENT_BUCKET, {
    public: false,
    fileSizeLimit: MAX_STUDENT_DOCUMENT_BYTES,
    allowedMimeTypes: STUDENT_DOCUMENT_ALLOWED_MIME_TYPES
  });
  if (!createError) return;

  const { data: refreshedBuckets, error: refreshError } = await supabase.storage.listBuckets();
  if (refreshError) throw refreshError;
  if (!refreshedBuckets.some((item) => item.name === STUDENT_DOCUMENT_BUCKET)) {
    throw createError;
  }
}

async function withStudentDocumentUrls(documents) {
  return Promise.all(documents.map(async (document) => {
    if (!document.strStoragePath) return document;
    const { data, error } = await supabase.storage
      .from(STUDENT_DOCUMENT_BUCKET)
      .createSignedUrl(document.strStoragePath, 60 * 60);
    if (error) throw error;
    return { ...document, strFileUrl: data.signedUrl };
  }));
}

function escapeHtmlText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hasSmtpConfig() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function hasResendConfig() {
  return Boolean(String(process.env.RESEND_API_KEY || '').trim());
}

function getResendFromAddress() {
  return String(process.env.EMAIL_FROM || '').trim()
    || String(process.env.SMTP_FROM || '').trim()
    || 'Jewel of Intellect Academy <onboarding@resend.dev>';
}

function getActiveEmailProvider() {
  const preferred = String(process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  if (preferred === 'smtp' && hasSmtpConfig()) return 'smtp';
  if (hasResendConfig()) return 'resend';
  if (hasSmtpConfig()) return 'smtp';
  return 'none';
}

function isEmailConfigured() {
  return hasResendConfig() || hasSmtpConfig();
}

function getRequestBaseUrl(req) {
  const rawHost = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  const host = rawHost ? String(rawHost).split(',')[0].trim() : '';
  if (host) {
    const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = protoHeader || (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return SITE_URL.replace(/\/+$/, '');
}

function getVerificationSecret() {
  return process.env.EMAIL_VERIFICATION_SECRET || SUPABASE_SERVICE_ROLE_KEY || 'joi-email-verify-fallback';
}

function getTempPasswordCipherKey() {
  return crypto.createHash('sha256').update(String(getVerificationSecret())).digest();
}

function encryptTemporaryPassword(plainText) {
  const value = String(plainText || '');
  if (!value) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getTempPasswordCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptTemporaryPassword(token) {
  const raw = String(token || '').trim();
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const data = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getTempPasswordCipherKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

async function getApplicantTemporaryPassword(student, authUserId) {
  if (!student || Number(student.ysnMustChangePassword) !== 1 || !authUserId) {
    return null;
  }
  try {
    const { data, error } = await supabase.auth.admin.getUserById(authUserId);
    if (error || !data?.user?.user_metadata?.temp_password_enc) return null;
    return decryptTemporaryPassword(data.user.user_metadata.temp_password_enc);
  } catch {
    return null;
  }
}

function createEmailVerificationToken({ studentId = null, applicationId = null, studentNo = '', email, applicationReference }) {
  const payload = {
    studentId: studentId ? Number(studentId) : null,
    applicationId: applicationId ? Number(applicationId) : null,
    studentNo: String(studentNo || '').trim(),
    email: String(email || '').trim().toLowerCase(),
    applicationReference: String(applicationReference || '').trim(),
    exp: Date.now() + 72 * 60 * 60 * 1000
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getVerificationSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function createApplicantUploadToken({ studentId, applicationId }) {
  const payload = {
    purpose: 'applicant-upload',
    studentId: Number(studentId),
    applicationId: Number(applicationId),
    exp: Date.now() + 15 * 60 * 1000
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getVerificationSecret()).update(encoded).digest('base64url');
  return `joi_upload.${encoded}.${sig}`;
}

function verifyApplicantUploadToken(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token.startsWith('joi_upload.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getVerificationSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (payload.purpose !== 'applicant-upload' || !payload.exp || Date.now() > Number(payload.exp)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function verifyEmailVerificationToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) throw new HttpError(400, 'Invalid verification token format.');
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getVerificationSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    throw new HttpError(400, 'This email verification link is invalid.');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(400, 'This email verification link is malformed.');
  }
  if (!payload.exp || Date.now() > Number(payload.exp)) {
    throw new HttpError(400, 'This email verification link has expired. Please request a new verification email.');
  }
  return payload;
}

function sendEmailConfigHint() {
  return 'Set RESEND_API_KEY and EMAIL_FROM (or SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS) in .env / Render environment variables.';
}

async function sendEmailViaSmtp(to, subject, html, text = '') {
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const from = String(process.env.SMTP_FROM || process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim();
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 6000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
  const info = await transporter.sendMail({
    from,
    to,
    replyTo: process.env.EMAIL_REPLY_TO || undefined,
    subject,
    html,
    text: text || undefined
  });
  console.log(`[EMAIL] Delivered "${subject}" to ${to} via SMTP (${process.env.SMTP_HOST}:${port}, messageId: ${info.messageId})`);
  return { provider: 'smtp', messageId: info.messageId, from };
}

async function sendEmailViaResend(to, subject, html, text = '') {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const replyTo = String(process.env.EMAIL_REPLY_TO || '').trim() || undefined;
  const sendRequest = async (fromAddress) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [to],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        html,
        ...(text ? { text } : {})
      })
    });
    const detail = await response.text().catch(() => '');
    return { ok: response.ok, status: response.status, detail, from: fromAddress };
  };

  const primaryFrom = getResendFromAddress();
  let attempt = await sendRequest(primaryFrom);
  if (!attempt.ok && /domain is not verified|verify a domain/i.test(attempt.detail) && !primaryFrom.includes('onboarding@resend.dev')) {
    console.warn(`[EMAIL] Resend rejected unverified sender "${primaryFrom}"; retrying with onboarding@resend.dev`);
    attempt = await sendRequest('Jewel of Intellect Academy <onboarding@resend.dev>');
  }
  if (!attempt.ok) {
    let parsedMsg = '';
    try {
      parsedMsg = JSON.parse(attempt.detail)?.message || '';
    } catch (_) {}
    const err = new HttpError(502, parsedMsg || 'Resend could not deliver the email notification.');
    err.statusCode = attempt.status;
    err.detail = attempt.detail;
    throw err;
  }
  let resendId = null;
  try {
    resendId = JSON.parse(attempt.detail)?.id || null;
  } catch (_) {}
  console.log(`[EMAIL] Delivered "${subject}" to ${to} via Resend (from: ${attempt.from}${resendId ? `, id: ${resendId}` : ''})`);
  return { provider: 'resend', id: resendId, from: attempt.from };
}

async function sendEmail(to, subject, html, text = '') {
  const preferred = String(process.env.EMAIL_PROVIDER || '').trim().toLowerCase();

  if (preferred === 'smtp' && hasSmtpConfig()) {
    try {
      return await sendEmailViaSmtp(to, subject, html, text);
    } catch (smtpErr) {
      console.error(`[EMAIL] SMTP delivery failed for "${subject}" to ${to}:`, smtpErr.message || smtpErr);
      if (hasResendConfig()) {
        console.warn(`[EMAIL] Falling back to Resend for "${subject}" to ${to}`);
        return await sendEmailViaResend(to, subject, html, text);
      }
      throw new HttpError(502, `SMTP email delivery failed: ${smtpErr.message || 'Check SMTP credentials in .env.'}`);
    }
  }

  if (hasResendConfig()) {
    try {
      return await sendEmailViaResend(to, subject, html, text);
    } catch (resendErr) {
      console.error(`[EMAIL] Resend delivery failed for "${subject}" to ${to}:`, resendErr.message || resendErr);
      if (hasSmtpConfig()) {
        console.warn(`[EMAIL] Falling back to SMTP for "${subject}" to ${to}`);
        try {
          return await sendEmailViaSmtp(to, subject, html, text);
        } catch (smtpErr) {
          console.error(`[EMAIL] SMTP fallback also failed for "${subject}" to ${to}:`, smtpErr.message || smtpErr);
        }
      }
      throw resendErr instanceof HttpError
        ? resendErr
        : new HttpError(502, resendErr.message || 'Resend could not deliver the email notification.');
    }
  }

  if (hasSmtpConfig()) {
    try {
      return await sendEmailViaSmtp(to, subject, html, text);
    } catch (err) {
      console.error(`[EMAIL] SMTP delivery failed for "${subject}" to ${to}:`, err.message || err);
      throw new HttpError(502, `SMTP email delivery failed: ${err.message || 'Check SMTP credentials in .env.'}`);
    }
  }

  console.error(`[EMAIL] Outbound email delivery is not configured for ${to}. ${sendEmailConfigHint()}`);
  throw new HttpError(503, `Email delivery is not configured. ${sendEmailConfigHint()}`);
}

async function sendApplicantVerificationEmail({ req, student, application, course, temporaryPassword = '' }) {
  const recipient = String(student['hypE-mailAddress'] || student.strAuthEmail || '').trim();
  const fullName = [student.strFirstName, student.strLastName].filter(Boolean).join(' ').trim() || 'Applicant';
  const studentNo = String(student.strStudentNo || '').trim();
  const username = String(student.strUsername || '').trim();
  const programLabel = course
    ? `${course.strCourseCode} — ${course.strCourseDescription}`
    : (student.strCourseCode ? `${student.strCourseCode}${student.strCourseDescription ? ` — ${student.strCourseDescription}` : ''}` : 'Selected Degree Program');
  const token = createEmailVerificationToken({
    studentId: student.lngStudentID,
    applicationId: application.lngApplicationID,
    studentNo,
    email: recipient,
    applicationReference: application.strApplicationReference
  });
  const baseUrl = getRequestBaseUrl(req);
  const verifyUrl = `${baseUrl}/api/verify-email?token=${encodeURIComponent(token)}`;
  console.log(`[EMAIL] Verification link for ${recipient} (${studentNo} / ${username}): ${verifyUrl}`);
  const subject = 'Jewel of Intellect Academy – Verify My Account & Student Login Credentials';
  const passwordHtmlLine = temporaryPassword
    ? `<p style="margin:0 0 6px;"><strong>Temporary Password:</strong> <code style="background:#fef3c7;padding:2px 8px;border-radius:4px;font-size:14px;font-weight:700;color:#92400e;">${escapeHtmlText(temporaryPassword)}</code> <span style="font-size:12px;color:#64748b;">(Change after verifying your email)</span></p>`
    : `<p style="margin:0 0 6px;"><strong>Password:</strong> <em>Use your system-generated temporary password (or the password you set after email verification)</em></p>`;
  const passwordTextLine = temporaryPassword
    ? `Temporary Password: ${temporaryPassword} (You can change both your username and password once your email is verified)`
    : 'Password: Use your system-generated temporary password (or the password you set after email verification)';
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;line-height:1.6;">
      <div style="background:#061c3d;color:#ffffff;padding:20px 24px;border-bottom:4px solid #d4af37;border-radius:8px 8px 0 0;">
        <h2 style="margin:0;font-size:20px;">Jewel of Intellect Academy</h2>
        <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Admissions &amp; Registrar's Office</p>
      </div>
      <div style="padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;background:#ffffff;">
        <p style="margin-top:0;">Dear <strong>${escapeHtmlText(fullName)}</strong>,</p>
        <p>Thank you for choosing <strong>JEWEL OF INTELLECT!</strong> Your application has been successfully submitted and is now under review. Please wait for further updates.</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-left:4px solid #061c3d;border-radius:8px;padding:16px;margin:18px 0;">
          <p style="margin:0 0 10px;font-size:12px;font-weight:700;text-transform:uppercase;color:#475569;letter-spacing:0.04em;">System-Generated Account &amp; Sign-In Credentials</p>
          <p style="margin:0 0 6px;"><strong>Assigned Student ID (Primary Sign-In ID):</strong> <code style="background:#e2e8f0;padding:2px 8px;border-radius:4px;font-size:14px;font-weight:700;color:#061c3d;">${escapeHtmlText(studentNo)}</code></p>
          <p style="margin:0 0 6px;"><strong>Generated Username (Also accepted for Login):</strong> <code style="background:#e2e8f0;padding:2px 8px;border-radius:4px;font-size:14px;font-weight:700;color:#061c3d;">${escapeHtmlText(username)}</code></p>
          ${passwordHtmlLine}
          <p style="margin:0 0 6px;"><strong>Application Reference ID:</strong> <code>${escapeHtmlText(application.strApplicationReference)}</code></p>
          <p style="margin:0;"><strong>Selected Degree Program:</strong> ${escapeHtmlText(programLabel)}</p>
          <p style="margin:10px 0 0;font-size:12.5px;color:#475569;">You can sign in using <strong>either your 8-digit Student ID (${escapeHtmlText(studentNo)}) or your Username (${escapeHtmlText(username)})</strong>. Once your email is verified, you may customize both your username and password in your account.</p>
        </div>
        <p>Please verify that this email address belongs to you by clicking the <strong>Verify My Account</strong> button below:</p>
        <p style="margin:22px 0;text-align:center;">
          <a href="${escapeHtmlText(verifyUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 28px;border-radius:6px;">
            Verify My Account
          </a>
        </p>
        <p style="font-size:12.5px;color:#475569;">If the button above does not work, copy and paste this link into your browser:<br/>
          <a href="${escapeHtmlText(verifyUrl)}" style="color:#1e3a8a;word-break:break-all;">${escapeHtmlText(verifyUrl)}</a>
        </p>
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
        <p style="font-size:12px;color:#64748b;margin:0;">Jewel of Intellect Academy &bull; 121 H.V. Dela Costa Street, Salcedo Village, Barangay Bel-Air, Makati City</p>
      </div>
    </div>
  `;
  const text = [
    `Dear ${fullName},`,
    '',
    'Thank you for choosing JEWEL OF INTELLECT!',
    'Your application has been successfully submitted and is now under review. Please wait for further updates.',
    '',
    'SYSTEM-GENERATED ACCOUNT & SIGN-IN CREDENTIALS',
    `Assigned Student ID (Primary Sign-In ID): ${studentNo}`,
    `Generated Username (Also accepted for Login): ${username}`,
    passwordTextLine,
    `Application Reference ID: ${application.strApplicationReference}`,
    `Selected Degree Program: ${programLabel}`,
    '',
    `You may sign in using either your 8-digit Student ID (${studentNo}) or your Username (${username}). Once your email is verified, you can change your username and password in your account.`,
    '',
    'Please click the link below to Verify My Account:',
    verifyUrl
  ].join('\n');

  if (isEmailConfigured()) {
    const result = await sendEmail(recipient, subject, html, text);
    return { sent: true, provider: result?.provider || getActiveEmailProvider(), verifyUrl };
  }

  const { error: resendErr } = await authClient.auth.resend({
    type: 'signup',
    email: recipient,
    options: { emailRedirectTo: verifyUrl }
  });
  if (resendErr) {
    throw new HttpError(502, `Verification email could not be sent via Supabase Auth (${resendErr.message}). Configure Gmail SMTP or Resend in J.O.I/.env for reliable delivery.`);
  }
  console.log(`[EMAIL] Sent Supabase Auth verification email to ${recipient}`);
  return { sent: true, provider: 'supabase-auth', verifyUrl };
}

async function isApplicantEmailVerified(application, authUserId) {
  if (application && application.email_verified === true) return true;
  const targetUserId = application?.authApplicantUserID || authUserId;
  if (!targetUserId) return false;
  try {
    const { data, error } = await supabase.auth.admin.getUserById(targetUserId);
    if (!error && data?.user?.user_metadata?.email_verified === true) {
      if (application?.lngApplicationID && application.email_verified !== true) {
        const syncedAt = data.user.user_metadata.email_verified_at || new Date().toISOString();
        await supabase
          .from('tblAdmissions')
          .update({ email_verified: true, email_verified_at: syncedAt })
          .eq('lngApplicationID', application.lngApplicationID);
      }
      return true;
    }
  } catch (_) {}
  return false;
}

async function markApplicantEmailVerified(application, student) {
  const verifiedAt = new Date().toISOString();
  const { error: dbError } = await supabase
    .from('tblAdmissions')
    .update({ email_verified: true, email_verified_at: verifiedAt })
    .eq('lngApplicationID', application.lngApplicationID);
  if (dbError && !String(dbError.message || '').includes('email_verified')) {
    console.error('[EMAIL] Failed to update tblAdmissions.email_verified:', dbError.message || dbError);
  }
  const targetUserId = application.authApplicantUserID || student.authUserId;
  if (targetUserId) {
    const { data: userData } = await supabase.auth.admin.getUserById(targetUserId);
    const existingMeta = userData?.user?.user_metadata || {};
    await supabase.auth.admin.updateUserById(targetUserId, {
      email_confirm: true,
      user_metadata: {
        ...existingMeta,
        email_verified: true,
        email_verified_at: verifiedAt
      }
    });
  }
  await insertOne('tblAuditLog', {
    strActorName: `${student.strFirstName} ${student.strLastName} (Applicant)`,
    strAction: 'Applicant email verified',
    strAffectedTable: 'tblAdmissions',
    strAffectedRecord: String(application.lngApplicationID),
    jsonNew: {
      email_verified: true,
      email_verified_at: verifiedAt,
      applicationReference: application.strApplicationReference,
      email: student['hypE-mailAddress']
    }
  });
}

function renderEmailVerificationHtml({ success, title, message, applicationReference, studentNo, username, baseUrl }) {
  const accent = success ? '#157347' : '#b02a37';
  const badgeBg = success ? '#d1e7dd' : '#f8d7da';
  const badgeLabel = success ? 'Account Email Verified' : 'Verification Issue';
  const loginHref = success
    ? `${(baseUrl || '').replace(/\/+$/, '')}/?verified=1${studentNo ? `&studentNo=${encodeURIComponent(studentNo)}` : ''}`
    : (baseUrl || '/');
  const ctaLabel = success ? 'Proceed to Student Login' : 'Return to JOI Portal';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(title)} — Jewel of Intellect Academy</title>
</head>
<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;">
  <div style="max-width:540px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 12px 32px rgba(6,28,61,0.14);border:1px solid #cbd5e1;">
    <div style="background:#061c3d;color:#ffffff;padding:20px 24px;border-bottom:4px solid #d4af37;">
      <h1 style="margin:0;font-size:20px;">Jewel of Intellect Academy</h1>
      <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Online Admissions Portal</p>
    </div>
    <div style="padding:26px 24px;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${badgeBg};color:${accent};margin-bottom:12px;">${badgeLabel}</span>
      <h2 style="margin:0 0 10px;font-size:20px;color:#061c3d;">${escapeHtmlText(title)}</h2>
      <p style="margin:0 0 16px;line-height:1.6;color:#334155;">${escapeHtmlText(message)}</p>
      ${(studentNo || username || applicationReference) ? `
        <div style="margin:0 0 18px;font-size:13.5px;background:#f8fafc;border:1px solid #cbd5e1;border-left:4px solid #061c3d;padding:12px 14px;border-radius:8px;line-height:1.7;">
          ${studentNo ? `<div><strong>Assigned Student ID:</strong> <code>${escapeHtmlText(studentNo)}</code> <span style="color:#64748b;">(Primary Login ID)</span></div>` : ''}
          ${username ? `<div><strong>Registered Username:</strong> <code>${escapeHtmlText(username)}</code> <span style="color:#64748b;">(Also accepted for Login)</span></div>` : ''}
          ${applicationReference ? `<div><strong>Application Reference:</strong> <code>${escapeHtmlText(applicationReference)}</code></div>` : ''}
        </div>
      ` : ''}
      <a href="${escapeHtmlText(loginHref)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 22px;border-radius:6px;">${ctaLabel}</a>
    </div>
  </div>
</body>
</html>`;
}

async function withPaymentReceiptUrls(payments) {
  return Promise.all(payments.map(async (payment) => {
    if (!payment.strReceiptStoragePath) return payment;
    const { data, error } = await supabase.storage
      .from(PAYMENT_RECEIPT_BUCKET)
      .createSignedUrl(payment.strReceiptStoragePath, 60 * 60);
    if (error) throw error;
    return { ...payment, strReceiptUrl: data.signedUrl };
  }));
}

const HISTORICAL_LIFECYCLE_STATUSES = new Set(['Graduated', 'Dropped', 'Transferred']);

function cleanStudent(student) {
  if (!student) return student;
  const { authUserId, strAuthEmail, ...safeStudent } = student;
  if (HISTORICAL_LIFECYCLE_STATUSES.has(String(safeStudent.strLifecycleStatus || '').trim())) {
    safeStudent.strRegistrationStatus = null;
  } else if (!safeStudent.strRegistrationStatus) {
    safeStudent.strRegistrationStatus = 'Regular';
  }
  return safeStudent;
}

function cleanEmployee(employee) {
  if (!employee) return employee;
  const { authUserId, ...safeEmployee } = employee;
  return safeEmployee;
}

function isAdminAccount(employee) {
  if (!employee) return false;
  const access = String(employee.strAccess || '').trim().toUpperCase();
  const empCode = String(employee.strEmpCode || '').trim().toUpperCase();
  const empName = String(employee.strEmpName || '').trim().toLowerCase();
  return (
    access === 'ADMIN' ||
    empCode.startsWith('ADM-') ||
    empCode === 'EMP-FAC-40DE50' ||
    empName === 'admin' ||
    empName === 'system administrator'
  );
}

function isTeachingFacultyAccount(employee) {
  return Boolean(
    employee &&
    employee.strAccess === 'FACULTY' &&
    Number(employee.ysnActive ?? 1) === 1 &&
    !isAdminAccount(employee)
  );
}

async function moveFacultyCollege(employeeId, collegeId, actorId) {
  const targetEmployee = await one('tblEmployees', 'lngEmpID', Number(employeeId));
  if (isAdminAccount(targetEmployee)) {
    throw new HttpError(400, 'System Administrator accounts cannot be assigned to a college or teaching load.');
  }
  const { error } = await supabase.rpc('joi_move_faculty_college', {
    p_employee_id: Number(employeeId),
    p_college_id: Number(collegeId),
    p_actor_id: Number(actorId)
  });
  if (error) {
    throw new HttpError(error.code === 'P0001' ? 409 : 400, error.message);
  }
}

function indexBy(records, key) {
  return new Map(records.map((record) => [String(record[key]), record]));
}

async function contactTypeId(name) {
  const type = query(
    supabase.from('tblContactType')
      .select('lngContactTypeID')
      .eq('strContactType', name)
      .single()
  );
  return (await type).lngContactTypeID;
}

async function addContact(studentId, typeName, details, employeeId = null) {
  const typeId = await contactTypeId(typeName);
  return insertOne('tblContacts', {
    lngStudentID: studentId,
    lngContactTypeID: typeId,
    lngEmployeeID: employeeId,
    memContactDetails: details
  });
}

async function recalculateStudentBalance(studentId) {
  const student = await one('tblStudentInformation', 'lngStudentID', studentId);
  if (!student) return null;

  const [loads, sections, payments, links] = await Promise.all([
    query(supabase.from('tblStudentSubjectLoad').select('*').eq('lngStudentID', studentId)),
    rows('tblSubjectSections', 'lngSectionID'),
    query(supabase.from('tblPayments').select('curAmount').eq('lngStudentID', studentId).eq('strStatus', 'Paid / Verified')),
    query(supabase.from('tblLINKStudent_Course').select('lngCourseID').eq('lngStudentID', studentId).limit(1))
  ]);
  const linkedCourse = links[0] ? await one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null;
  const programBaseAssessment = Number(linkedCourse?.curCourseCost) || 29050;
  const sectionById = indexBy(sections, 'lngSectionID');
  const currentLoads = loads.filter((load) => load.strTerm === student.strSemester);
  let tuitionTotal = 0;
  let labTotal = 0;
  for (const load of currentLoads) {
    const section = sectionById.get(String(load.lngSectionID));
    if (!section) continue;
    tuitionTotal += Number(section.intUnits) * Number(section.curPerUnitFee);
    labTotal += Number(section.curLabFee);
  }

  const miscFee = Number(student.curMiscFee) || 6850;
  const grossAssessment = currentLoads.length > 0
    ? tuitionTotal + labTotal + miscFee
    : programBaseAssessment;
  const verifiedPayments = payments.reduce((total, payment) => total + Number(payment.curAmount), 0);
  const balance = Math.max(0, grossAssessment - verifiedPayments);

  await updateOne('tblStudentInformation', 'lngStudentID', studentId, {
    curOutstandingBalance: balance,
    dtmLastChanged: new Date().toISOString()
  });

  return { tuitionTotal, labTotal, miscFee, baseAssessment: programBaseAssessment, grossAssessment, verifiedPayments, balance };
}

function isHistoricalArchiveSection(section) {
  return String(section?.strSectionName || '').trim().toUpperCase().startsWith('HIST-');
}

async function enrichSections(sections, employees, courses) {
  const employeeById = indexBy(employees, 'lngEmpID');
  const courseById = indexBy(courses, 'lngCourseID');
  return sections.map((section) => ({
    ...section,
    strProfessorName: employeeById.get(String(section.lngFacultyEmpID))?.strEmpName || null,
    strCourseCode: courseById.get(String(section.lngCourseID))?.strCourseCode || null
  }));
}

async function getStudentFullBundle(studentId) {
  const student = await one('tblStudentInformation', 'lngStudentID', studentId);
  if (!student) return null;

  const [
    assessment,
    links,
    courses,
    loads,
    sections,
    employees,
    documents,
    payments,
    contacts,
    contactTypes,
    application
  ] = await Promise.all([
    recalculateStudentBalance(studentId),
    query(supabase.from('tblLINKStudent_Course').select('*').eq('lngStudentID', studentId)),
    rows('tblCourseList', 'lngCourseID'),
    query(supabase.from('tblStudentSubjectLoad').select('*').eq('lngStudentID', studentId).order('lngLoadID')),
    rows('tblSubjectSections', 'lngSectionID'),
    rows('tblEmployees', 'lngEmpID'),
    query(supabase.from('tblAdmissionDocuments').select('*').eq('lngStudentID', studentId).order('lngDocID', { ascending: false })),
    query(supabase.from('tblPayments').select('*').eq('lngStudentID', studentId).order('lngPaymentID', { ascending: false })),
    query(supabase.from('tblContacts').select('*').eq('lngStudentID', studentId).order('lngContactID', { ascending: false })),
    rows('tblContactType', 'lngContactTypeID'),
    query(supabase.from('tblAdmissions').select('*').eq('lngStudentID', studentId).maybeSingle())
  ]);

  const employeeById = indexBy(employees, 'lngEmpID');
  const courseById = indexBy(courses, 'lngCourseID');
  const sectionById = indexBy(sections, 'lngSectionID');
  const typeById = indexBy(contactTypes, 'lngContactTypeID');
  const linkedCourse = links[0] || null;
  const course = linkedCourse ? courseById.get(String(linkedCourse.lngCourseID)) : null;
  const studentPayments = await withPaymentReceiptUrls(payments);
  const documentViews = await withStudentDocumentUrls(documents);

  return {
    student: {
      ...cleanStudent(student),
      lngCourseID: linkedCourse?.lngCourseID ?? null,
      dteCourseStartDate: linkedCourse?.dteCourseStartDate ?? null,
      ysnCourseComplete: linkedCourse?.ysnCourseComplete ?? null,
      strCourseCode: course?.strCourseCode ?? null,
      strCourseDescription: course?.strCourseDescription ?? null,
      curCourseCost: course?.curCourseCost ?? null,
      intCourseDurationYears: course?.intCourseDurationYears ?? null
    },
    assessment,
    enrolledSubjects: loads.map((load) => {
      const section = sectionById.get(String(load.lngSectionID)) || {};
      return {
        ...load,
        ...section,
        lngLoadID: load.lngLoadID,
        lngSectionID: load.lngSectionID,
        strTerm: load.strTerm,
        strStatus: load.strStatus,
        strGrade: load.strGrade,
        dteEncoded: load.dteEncoded,
        strProfessorName: employeeById.get(String(section.lngFacultyEmpID))?.strEmpName || null
      };
    }),
    allSections: await enrichSections(sections.filter((s) => !isHistoricalArchiveSection(s)), employees, courses),
    documents: documentViews.map((document) => ({
      ...document,
      strReviewerName: employeeById.get(String(document.lngReviewedByEmpID))?.strEmpName || null
    })),
    payments: studentPayments.map((payment) => ({
      ...payment,
      strVerifierName: employeeById.get(String(payment.lngVerifiedByEmpID))?.strEmpName || null
    })),
    contacts: contacts.map((contact) => ({
      lngContactID: contact.lngContactID,
      dteContactDate: contact.dteContactDate,
      memContactDetails: contact.memContactDetails,
      strContactType: typeById.get(String(contact.lngContactTypeID))?.strContactType || null,
      strEmpName: employeeById.get(String(contact.lngEmployeeID))?.strEmpName || null
    })),
    application: application ? {
      lngApplicationID: application.lngApplicationID,
      strApplicationReference: application.strApplicationReference,
      emailVerified: Boolean(application.email_verified),
      emailVerifiedAt: application.email_verified_at || null,
      strAdmissionStatus: application.strAdmissionStatus,
      strRegistrarRemarks: application.strRegistrarRemarks,
      jsonCorrectionRequirements: application.jsonCorrectionRequirements,
      dtmSubmitted: application.dtmSubmitted,
      dtmReviewed: application.dtmReviewed,
      dtmTransitionCompleted: application.dtmTransitionCompleted
    } : null,
    curriculum: course ? (REGISTRATION_CURRICULUM[String(course.strCourseCode || '').toUpperCase()] || null) : null
  };
}

function getRequiredAdmissionDocumentCategories(applicantClassification) {
  // Base required admission documents across all applicant classifications.
  // Structured as a helper so classification-specific document rules stay centralized.
  const required = [...DOCUMENT_CATEGORIES.entries()];
  const normalized = String(applicantClassification || '').trim().toLowerCase();
  if (normalized === 'transferee') {
    // All currently configured DOCUMENT_CATEGORIES apply to Transferees as well.
    return required;
  }
  return required;
}

async function checkAllRequiredAdmissionDocumentsApproved(studentId, applicantClassification = '') {
  const requiredCategories = getRequiredAdmissionDocumentCategories(applicantClassification);
  const documents = await query(
    supabase.from('tblAdmissionDocuments')
      .select('lngDocID,strDocumentCategory,strStatus,strStoragePath,intSubmissionVersion')
      .eq('lngStudentID', Number(studentId))
  );
  const missingCategories = [];
  let approvedCount = 0;
  for (const [category, label] of requiredCategories) {
    const latest = (documents || [])
      .filter((doc) => doc.strDocumentCategory === category && doc.strStoragePath)
      .sort((a, b) => {
        const verDiff = Number(b.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0);
        if (verDiff !== 0) return verDiff;
        return Number(b.lngDocID || 0) - Number(a.lngDocID || 0);
      })[0];
    if (latest && latest.strStatus === 'Approved') {
      approvedCount += 1;
    } else {
      missingCategories.push({ category, label, status: latest ? latest.strStatus : 'Not Submitted' });
    }
  }
  return {
    allApproved: requiredCategories.length > 0 && missingCategories.length === 0,
    requiredCount: requiredCategories.length,
    approvedCount,
    missingCategories
  };
}

async function tryAutoPromoteApplicantToUnofficiallyEnrolled(studentId, employee, req = null) {
  const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
  if (!student) {
    return { transitioned: false, reason: 'Student record not found.' };
  }

  const eligibleFromStatuses = ['Pending Application', 'Returned for Correction'];
  if (!eligibleFromStatuses.includes(student.strLifecycleStatus)) {
    return {
      transitioned: false,
      alreadyEnrolled: ['Unofficially Enrolled', 'Officially Enrolled'].includes(student.strLifecycleStatus),
      lifecycleStatus: student.strLifecycleStatus
    };
  }

  const docCheck = await checkAllRequiredAdmissionDocumentsApproved(
    student.lngStudentID,
    student.strApplicantClassification
  );
  if (!docCheck.allApproved) {
    return { transitioned: false, ...docCheck, lifecycleStatus: student.strLifecycleStatus };
  }

  const application = await query(
    supabase.from('tblAdmissions')
      .select('*')
      .eq('lngStudentID', student.lngStudentID)
      .order('lngApplicationID', { ascending: false })
      .limit(1)
      .maybeSingle()
  );

  const previousStatus = student.strLifecycleStatus;
  const transitionReason = 'All required admission documents verified and approved by Registrar';
  const nowIso = new Date().toISOString();

  // Ensure official 8-digit YYYYXXXX Student ID
  let officialStudentNo;
  if (isStandardStudentNo(student.strStudentNo)) {
    officialStudentNo = String(student.strStudentNo).trim();
  } else {
    officialStudentNo = await generateNextStudentNo(new Date().getFullYear());
  }

  // Ensure the student's portal account is provisioned and active
  let authUserId = student.authUserId || application?.authApplicantUserID || null;
  let authEmail = student.strAuthEmail || String(student['hypE-mailAddress'] || '').trim().toLowerCase() || null;
  let provisionedNewAuth = false;
  let generatedTempPassword = null;
  const recipient = String(student['hypE-mailAddress'] || '').trim();

  if (!authUserId) {
    const domain = String(process.env.AUTH_LOGIN_DOMAIN || 'student.joiacademy.edu.ph').trim().toLowerCase();
    const createEmail = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)
      ? `student-${student.lngStudentID}@${domain}`
      : (recipient || `student-${student.lngStudentID}@student.joiacademy.edu.ph`);
    generatedTempPassword = `${crypto.randomBytes(18).toString('base64url')}!A9`;
    const { data: officialAuth, error: createError } = await supabase.auth.admin.createUser({
      email: createEmail,
      password: generatedTempPassword,
      email_confirm: true,
      user_metadata: {
        role: 'student',
        student_id: student.lngStudentID,
        student_no: officialStudentNo,
        contact_email: recipient || createEmail
      }
    });
    if (createError || !officialAuth?.user) {
      throw new HttpError(500, createError?.message || 'Could not provision the official student portal account.');
    }
    authUserId = officialAuth.user.id;
    authEmail = createEmail;
    provisionedNewAuth = true;
  } else {
    try {
      await syncAuthUserStudentNoMetadata(authUserId, officialStudentNo);
    } catch (syncErr) {
      console.error('[AUTO-PROMOTION] Failed to sync student_no metadata:', syncErr?.message || syncErr);
    }
  }

  // Atomic conditional update so concurrent approvals never duplicate the transition
  const updatedStudent = await query(
    supabase.from('tblStudentInformation')
      .update({
        authUserId,
        strAuthEmail: authEmail,
        strStudentNo: officialStudentNo,
        strStudentType: 'Returning',
        strApplicationStatus: 'Approved',
        strEnrollmentStatus: 'Pre-Registered',
        strLifecycleStatus: 'Unofficially Enrolled',
        strLifecycleReason: transitionReason,
        ysnMustChangePassword: provisionedNewAuth ? 1 : (student.ysnMustChangePassword ?? 0),
        dtmLifecycleChanged: nowIso,
        dtmLastChanged: nowIso,
        strUpdatedBy: 'REGISTRAR_AUTO_DOC_APPROVAL'
      })
      .eq('lngStudentID', student.lngStudentID)
      .in('strLifecycleStatus', eligibleFromStatuses)
      .select('*')
      .maybeSingle()
  );

  if (!updatedStudent) {
    // Another concurrent request already transitioned this applicant
    if (provisionedNewAuth && authUserId) {
      await supabase.auth.admin.deleteUser(authUserId).catch(() => {});
    }
    return { transitioned: false, alreadyEnrolled: true, lifecycleStatus: 'Unofficially Enrolled' };
  }

  if (application) {
    await updateOne('tblAdmissions', 'lngApplicationID', application.lngApplicationID, {
      strAdmissionStatus: 'Approved',
      strRegistrarRemarks: transitionReason,
      jsonCorrectionRequirements: [],
      lngReviewedByEmpID: employee.lngEmpID,
      dtmReviewed: nowIso,
      authTransitionUserID: application.authTransitionUserID || authUserId,
      dtmTransitionCompleted: application.dtmTransitionCompleted || nowIso
    });
  }

  await insertOne('tblStudentLifecycleHistory', {
    lngStudentID: student.lngStudentID,
    strFromStatus: previousStatus,
    strToStatus: 'Unofficially Enrolled',
    strReason: transitionReason,
    lngActorEmpID: employee.lngEmpID
  });

  await insertOne('tblAuditLog', {
    lngActorEmpID: employee.lngEmpID,
    strActorName: employee.strEmpName || 'Registrar',
    strAction: 'Auto-promoted applicant to Unofficially Enrolled upon full document approval',
    strAffectedTable: 'tblStudentInformation',
    strAffectedRecord: String(student.lngStudentID),
    jsonPrevious: {
      lifecycleStatus: previousStatus,
      admissionStatus: application?.strAdmissionStatus || null
    },
    jsonNew: {
      lifecycleStatus: 'Unofficially Enrolled',
      admissionStatus: 'Approved',
      studentNo: officialStudentNo,
      reason: transitionReason
    }
  });

  if (recipient && isEmailConfigured()) {
    const portalUrl = `${getRequestBaseUrl(req)}/?portal=student&studentNo=${encodeURIComponent(officialStudentNo)}`;
    const html = provisionedNewAuth && generatedTempPassword
      ? `<p>Hello ${escapeHtmlText(`${student.strFirstName} ${student.strLastName}`)},</p><p>All of your required admission documents have been verified and approved by the Registrar. Your Student ID is <strong>${escapeHtmlText(officialStudentNo)}</strong> and your status is now <strong>Unofficially Enrolled</strong>.</p><p>Your temporary password is <strong>${escapeHtmlText(generatedTempPassword)}</strong>. Sign in through Student Access using your Student ID to complete Pre-Registration and Finance clearance.</p><p style="margin:18px 0;"><a href="${escapeHtmlText(portalUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 22px;border-radius:6px;">Sign In to Student Portal</a></p><p style="font-size:12px;color:#475569;">Direct link: <a href="${escapeHtmlText(portalUrl)}">${escapeHtmlText(portalUrl)}</a></p>`
      : `<p>Hello ${escapeHtmlText(`${student.strFirstName} ${student.strLastName}`)},</p><p>All of your required admission documents have been verified and approved by the Registrar. Your application is now <strong>Approved</strong> and your lifecycle status is <strong>Unofficially Enrolled</strong>.</p><p>Sign in through Student Access using your Student ID (<strong>${escapeHtmlText(officialStudentNo)}</strong>) to proceed with Pre-Registration and Finance clearance.</p><p style="margin:18px 0;"><a href="${escapeHtmlText(portalUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 22px;border-radius:6px;">Sign In to Student Portal</a></p><p style="font-size:12px;color:#475569;">Direct link: <a href="${escapeHtmlText(portalUrl)}">${escapeHtmlText(portalUrl)}</a></p>`;
    try {
      await sendEmail(recipient, 'JOI Academy — Admission Documents Approved (Unofficially Enrolled)', html);
    } catch (emailErr) {
      console.error('[AUTO-PROMOTION] Notification email failed (non-blocking):', emailErr?.message || emailErr);
    }
  }

  return {
    transitioned: true,
    fromStatus: previousStatus,
    toStatus: 'Unofficially Enrolled',
    admissionStatus: 'Approved',
    studentNo: officialStudentNo,
    reason: transitionReason
  };
}

function isVerifiedPaymentStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  if (!s) return false;
  if (s.includes('pending') || s.includes('fail') || s.includes('reject') || s.includes('cancel')) {
    return false;
  }
  return s.includes('paid') || s.includes('verified') || s.includes('approved');
}

async function getEnrollmentRequirements(student) {
  const requiredCategories = getRequiredAdmissionDocumentCategories(student.strApplicantClassification);
  const [documents, loads, approvedNotes, allPayments] = await Promise.all([
    query(
      supabase.from('tblAdmissionDocuments')
        .select('strDocumentCategory,strStatus,strStoragePath,intSubmissionVersion')
        .eq('lngStudentID', student.lngStudentID)
    ),
    query(
      supabase.from('tblStudentSubjectLoad')
        .select('lngLoadID,strStatus,strTerm')
        .eq('lngStudentID', student.lngStudentID)
    ),
    query(
      supabase.from('tblPromissoryNotes')
        .select('curCoveredAmount')
        .eq('lngStudentID', student.lngStudentID)
        .eq('strStatus', 'Approved')
    ),
    query(
      supabase.from('tblPayments')
        .select('curAmount,strStatus')
        .eq('lngStudentID', student.lngStudentID)
    )
  ]);
  const requirements = [];
  for (const [category, label] of requiredCategories) {
    const latest = documents
      .filter((document) => document.strDocumentCategory === category && document.strStoragePath)
      .sort((a, b) => Number(b.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0))[0];
    if (!latest) requirements.push(`${label}: not submitted`);
    else if (latest.strStatus !== 'Approved') {
      requirements.push(`${label}: ${latest.strStatus === 'Rejected' ? 'resubmission required' : 'awaiting Registrar approval'}`);
    }
  }
  const hasExpiredInc = Number(student.ysnHasINC) === 1
    && student.dteINCIncurred
    && (Date.now() - new Date(student.dteINCIncurred).getTime()) > 365 * 24 * 60 * 60 * 1000;
  if (hasExpiredInc) {
    requirements.push('Academic clearance: INC grade exceeded 1-year grace period (auto-expired to 5.00)');
  }
  const hasActiveSubjects = (loads || []).some((load) => {
    const st = String(load.strStatus || '').trim().toLowerCase();
    if (st === 'dropped' || st === 'cancelled' || st === 'canceled' || st === 'withdrawn') return false;
    return !student.strSemester || !load.strTerm || load.strTerm === student.strSemester;
  });
  if (!hasActiveSubjects) requirements.push('Subject enlistment: no active subjects assigned');
  const totalApprovedPn = (approvedNotes || []).reduce((sum, n) => sum + Number(n.curCoveredAmount || 0), 0);
  const totalVerifiedPaid = (allPayments || [])
    .filter((p) => isVerifiedPaymentStatus(p.strStatus))
    .reduce((sum, p) => sum + Number(p.curAmount || 0), 0);
  if (Number(student.curOutstandingBalance || 0) > 0 && totalApprovedPn <= 0 && totalVerifiedPaid <= 0) {
    requirements.push(`Financial clearance: ${formatPHPAmount(student.curOutstandingBalance)} outstanding (at least one Finance-verified downpayment required)`);
  }
  return {
    requirements,
    canConfirm: requirements.length === 0,
    totalVerifiedPaid,
    totalApprovedPn
  };
}

async function tryAutoConfirmEnrollment(studentId, actorId = null, triggerSource = 'FINANCE_AUTO_CLEARANCE') {
  try {
    await recalculateStudentBalance(Number(studentId));
    const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
    if (!student) {
      return {
        transitioned: false,
        status: null,
        missing: ['Student record not found'],
        triggerSource
      };
    }
    if (student.strLifecycleStatus === 'Officially Enrolled') {
      return {
        transitioned: false,
        alreadyOfficiallyEnrolled: true,
        status: 'Officially Enrolled',
        missing: [],
        triggerSource
      };
    }
    if (student.strLifecycleStatus !== 'Unofficially Enrolled') {
      return {
        transitioned: false,
        status: student.strLifecycleStatus,
        missing: ['Student is not in Unofficially Enrolled status'],
        triggerSource
      };
    }

    const reqCheck = await getEnrollmentRequirements(student);
    if (!reqCheck.canConfirm) {
      return {
        transitioned: false,
        status: student.strLifecycleStatus,
        missing: reqCheck.requirements,
        triggerSource
      };
    }

    const nowIso = new Date().toISOString();
    const updatedBy = String(triggerSource || 'FINANCE_AUTO_CLEARANCE').trim() || 'FINANCE_AUTO_CLEARANCE';
    const updated = await query(
      supabase.from('tblStudentInformation')
        .update({
          strLifecycleStatus: 'Officially Enrolled',
          strEnrollmentStatus: 'Officially Enrolled',
          dtmLifecycleChanged: nowIso,
          dtmLastChanged: nowIso,
          strUpdatedBy: updatedBy
        })
        .eq('lngStudentID', student.lngStudentID)
        .eq('strLifecycleStatus', 'Unofficially Enrolled')
        .select('*')
        .maybeSingle()
    );

    if (!updated) {
      return {
        transitioned: false,
        alreadyOfficiallyEnrolled: true,
        status: 'Officially Enrolled',
        missing: [],
        triggerSource
      };
    }

    const isRegistrarConfirm = updatedBy === 'REGISTRAR_ENROLLMENT_CONFIRMATION';
    const reasonText = isRegistrarConfirm
      ? (reqCheck.totalVerifiedPaid > 0 && Number(student.curOutstandingBalance || 0) > 0
        ? `Confirmed Officially Enrolled by Registrar (verified downpayment: ${formatPHPAmount(reqCheck.totalVerifiedPaid)}, remaining installment balance: ${formatPHPAmount(student.curOutstandingBalance)})`
        : 'All enrollment requirements satisfied and confirmed by Registrar.')
      : (reqCheck.totalVerifiedPaid > 0 && Number(student.curOutstandingBalance || 0) > 0
        ? `Automatically tagged Officially Enrolled upon Finance verification of downpayment (${formatPHPAmount(reqCheck.totalVerifiedPaid)}; remaining balance: ${formatPHPAmount(student.curOutstandingBalance)})`
        : 'Automatically tagged Officially Enrolled upon Finance clearance (FR-008).');

    await insertOne('tblStudentLifecycleHistory', {
      lngStudentID: student.lngStudentID,
      strFromStatus: 'Unofficially Enrolled',
      strToStatus: 'Officially Enrolled',
      strReason: reasonText,
      lngActorEmpID: actorId ? Number(actorId) : null
    });

    await insertOne('tblAuditLog', {
      lngActorEmpID: actorId ? Number(actorId) : null,
      strActorName: isRegistrarConfirm ? 'Registrar' : 'Finance / System',
      strAction: isRegistrarConfirm
        ? 'Registrar confirmed Official Enrollment'
        : 'Automatic Official Enrollment confirmation (FR-008)',
      strAffectedTable: 'tblStudentInformation',
      strAffectedRecord: String(student.lngStudentID),
      jsonPrevious: { lifecycleStatus: 'Unofficially Enrolled' },
      jsonNew: {
        lifecycleStatus: 'Officially Enrolled',
        verifiedPayments: reqCheck.totalVerifiedPaid,
        outstandingBalance: Number(student.curOutstandingBalance || 0),
        triggerSource: updatedBy
      }
    });

    return {
      transitioned: true,
      status: 'Officially Enrolled',
      missing: [],
      triggerSource: updatedBy
    };
  } catch (err) {
    console.error('[AUTO-ENROLLMENT] Unexpected error:', err?.message || err);
    return { transitioned: false, error: err?.message || String(err) };
  }
}

function formatPHPAmount(value) {
  return `PHP ${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getRegistrationTerm(semester) {
  const match = String(semester || '').match(/^(1st|2nd) Semester(?:\s+AY\s+(.+))?$/i);
  if (!match) return null;
  return {
    semesterNumber: match[1].toLowerCase() === '1st' ? 1 : 2,
    term: `${match[1]} Semester`,
    schoolYear: match[2] ? `AY ${match[2]}` : ''
  };
}

function getStudentAge(dateOfBirth) {
  if (!dateOfBirth) return '';
  const birthDate = new Date(`${String(dateOfBirth).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(birthDate.getTime())) return '';
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  if (
    today.getMonth() < birthDate.getMonth()
    || (today.getMonth() === birthDate.getMonth() && today.getDate() < birthDate.getDate())
  ) age -= 1;
  return age >= 0 ? age : '';
}

const VALID_STAFF_ROLES = ['ADMIN', 'REGISTRAR', 'FINANCE', 'FACULTY', 'DEAN'];

const DEFAULT_SYSTEM_CONFIG = {
  lngConfigID: 1,
  strActiveSemester: '1st Semester AY 2026-2027',
  curDefaultPerUnitFee: 1850,
  curDefaultMiscFee: 6850,
  intPreRegistrationValidityDays: 7,
  ysnApplicationsOpen: 1,
  strUpdatedBy: 'SYSTEM'
};

async function getSystemConfig() {
  try {
    const { data, error } = await supabase
      .from('tblSystemConfig')
      .select('*')
      .eq('lngConfigID', 1)
      .maybeSingle();
    if (error || !data) return { ...DEFAULT_SYSTEM_CONFIG };
    return data;
  } catch {
    return { ...DEFAULT_SYSTEM_CONFIG };
  }
}

const INACTIVE_CLASS_LOAD_STATUSES = new Set(['dropped', 'cancelled', 'canceled', 'withdrawn', 'completed', 'credited']);
const INACTIVE_CLASS_STUDENT_STATUSES = new Set([
  'graduated',
  'dropped',
  'transferred',
  'pending application',
  'applicant'
]);

function isActiveClassRosterLoad(load, student) {
  if (!load) return false;
  const loadStatus = String(load.strStatus || 'Enrolled').trim().toLowerCase();
  if (INACTIVE_CLASS_LOAD_STATUSES.has(loadStatus)) return false;
  const gradeRemarks = String(load.strGradeRemarks || '').toLowerCase();
  if (gradeRemarks.includes('historical graduated') || gradeRemarks.includes('historical academic record')) return false;
  if (!student) return false;
  if (student.strSemester && load.strTerm && String(load.strTerm).trim() !== String(student.strSemester).trim()) {
    return false;
  }
  const lifecycleStatus = String(student.strLifecycleStatus || '').trim().toLowerCase();
  if (INACTIVE_CLASS_STUDENT_STATUSES.has(lifecycleStatus)) return false;
  const enrollmentStatus = String(student.strEnrollmentStatus || '').trim().toLowerCase();
  if (INACTIVE_CLASS_STUDENT_STATUSES.has(enrollmentStatus)) return false;
  return true;
}

const INQUIRY_OFFICE_ACCESS = {
  'Registrar / Subject Loading': ['ADMIN', 'REGISTRAR'],
  'Admissions / Documents': ['ADMIN', 'REGISTRAR'],
  'Finance / QR Payment': ['ADMIN', 'FINANCE'],
  'Dean / Academic Advising': ['ADMIN', 'DEAN']
};

function parseStudentInquiryEntry(contact, contactTypeName) {
  const details = String(contact?.memContactDetails || '').trim();
  const isInquiryType = String(contactTypeName || '').trim() === 'Student Portal Inquiry & Support';
  const statusMatch = /^\[Status\s+#(\d+)\s*\|\s*([^|\]]+)\|\s*(Done|Open)\]\s*([\s\S]*)$/i.exec(details);
  if (statusMatch) {
    return {
      kind: 'status',
      parentContactId: Number(statusMatch[1]),
      office: statusMatch[2].trim(),
      status: statusMatch[3].trim().toLowerCase() === 'done' ? 'Done' : 'Open',
      message: statusMatch[4].trim()
    };
  }
  const replyMatch = /^\[Reply\s+#(\d+)\s*\|\s*([^\]]+)\]\s*([\s\S]*)$/i.exec(details);
  if (replyMatch) {
    return {
      kind: 'reply',
      parentContactId: Number(replyMatch[1]),
      office: replyMatch[2].trim(),
      message: replyMatch[3].trim()
    };
  }
  const officeMatch = /^\[(Registrar \/ Subject Loading|Finance \/ QR Payment|Dean \/ Academic Advising|Admissions \/ Documents)\]\s*([\s\S]*)$/i.exec(details);
  if (officeMatch) {
    return {
      kind: 'inquiry',
      office: officeMatch[1].trim(),
      message: officeMatch[2].trim()
    };
  }
  if (isInquiryType && !contact?.lngEmployeeID) {
    return {
      kind: 'inquiry',
      office: 'Registrar / Subject Loading',
      message: details
    };
  }
  return null;
}

function buildOfficeInquiries(contacts, contactTypes, studentById, employeeById, role, allowedStudentIds = null) {
  const typeById = indexBy(contactTypes || [], 'lngContactTypeID');
  const inquiriesById = new Map();
  const repliesByParent = new Map();
  const statusesByParent = new Map();

  for (const contact of (contacts || [])) {
    const typeName = typeById.get(String(contact.lngContactTypeID))?.strContactType || '';
    const parsed = parseStudentInquiryEntry(contact, typeName);
    if (!parsed) continue;

    if (parsed.kind === 'status') {
      const key = String(parsed.parentContactId);
      if (!statusesByParent.has(key)) statusesByParent.set(key, []);
      statusesByParent.get(key).push({
        lngContactID: contact.lngContactID,
        status: parsed.status,
        dteContactDate: contact.dteContactDate,
        lngEmployeeID: contact.lngEmployeeID,
        strEmpName: employeeById.get(String(contact.lngEmployeeID))?.strEmpName || 'University Staff'
      });
      continue;
    }

    if (parsed.kind === 'reply') {
      const key = String(parsed.parentContactId);
      if (!repliesByParent.has(key)) repliesByParent.set(key, []);
      repliesByParent.get(key).push({
        lngContactID: contact.lngContactID,
        office: parsed.office,
        message: parsed.message,
        dteContactDate: contact.dteContactDate,
        lngEmployeeID: contact.lngEmployeeID,
        strEmpName: employeeById.get(String(contact.lngEmployeeID))?.strEmpName || 'University Staff'
      });
      continue;
    }

    const allowedRoles = INQUIRY_OFFICE_ACCESS[parsed.office] || ['ADMIN', 'REGISTRAR'];
    if (!allowedRoles.includes(role)) continue;
    if (allowedStudentIds && !allowedStudentIds.has(String(contact.lngStudentID))) continue;

    const student = studentById.get(String(contact.lngStudentID)) || {};
    inquiriesById.set(String(contact.lngContactID), {
      lngContactID: contact.lngContactID,
      lngStudentID: contact.lngStudentID,
      strStudentNo: student.strStudentNo || `#${contact.lngStudentID}`,
      strFirstName: student.strFirstName || '',
      strLastName: student.strLastName || '',
      strEmail: student['hypE-mailAddress'] || '',
      office: parsed.office,
      message: parsed.message,
      dteContactDate: contact.dteContactDate,
      replies: [],
      resolvedAt: null,
      resolvedBy: null
    });
  }

  for (const [id, inquiry] of inquiriesById.entries()) {
    const replies = (repliesByParent.get(id) || []).sort(
      (a, b) => Number(a.lngContactID) - Number(b.lngContactID)
    );
    const statusEvents = (statusesByParent.get(id) || []).sort(
      (a, b) => Number(a.lngContactID) - Number(b.lngContactID)
    );
    const latestStatus = statusEvents[statusEvents.length - 1] || null;
    inquiry.replies = replies;
    if (latestStatus && latestStatus.status === 'Done') {
      inquiry.status = 'Done';
      inquiry.resolvedAt = latestStatus.dteContactDate;
      inquiry.resolvedBy = latestStatus.strEmpName;
    } else if (replies.length > 0) {
      inquiry.status = 'Replied';
    } else {
      inquiry.status = 'Open';
    }
  }

  const rank = { Open: 0, Replied: 1, Done: 2 };
  return [...inquiriesById.values()].sort((a, b) => {
    const rDiff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    return rDiff !== 0 ? rDiff : Number(b.lngContactID) - Number(a.lngContactID);
  });
}

async function getStaffOverview(employee) {
  const role = employee.strAccess;
  if (!VALID_STAFF_ROLES.includes(role)) {
    throw new HttpError(403, 'Unrecognized staff access role.');
  }

  const emptyOverview = {
    students: [],
    courses: [],
    sections: [],
    subjectLoads: [],
    documents: [],
    payments: [],
    promissoryNotes: [],
    contacts: [],
    inquiries: [],
    employees: [],
    colleges: [],
    college: null,
    gradeWindow: null,
    facultyList: [],
    positions: [],
    contactTypes: [],
    studentCourseLinks: [],
    backups: [],
    systemConfig: null,
    curriculum: REGISTRATION_CURRICULUM
  };

  if (role === 'FINANCE') {
    const [studentRows, payments, notes, employeeRows, contactRows, contactTypes] = await Promise.all([
      query(
        supabase.from('tblStudentInformation')
          .select('lngStudentID,strStudentNo,strFirstName,strLastName,"hypE-mailAddress",strEnrollmentStatus,strLifecycleStatus,curOutstandingBalance,curMiscFee,ysnHasINC')
          .order('lngStudentID', { ascending: true })
      ),
      rows('tblPayments', 'lngPaymentID'),
      rows('tblPromissoryNotes', 'lngNoteID'),
      query(supabase.from('tblEmployees').select('lngEmpID,strEmpName').order('lngEmpID', { ascending: true })),
      rows('tblContacts', 'lngContactID'),
      rows('tblContactType', 'lngContactTypeID')
    ]);
    const studentById = indexBy(studentRows, 'lngStudentID');
    const employeeById = indexBy(employeeRows, 'lngEmpID');
    const paymentRows = await withPaymentReceiptUrls(payments);
    const inquiries = buildOfficeInquiries(contactRows, contactTypes, studentById, employeeById, 'FINANCE');

    return {
      ...emptyOverview,
      students: studentRows,
      inquiries,
      payments: paymentRows.map((payment) => {
        const student = studentById.get(String(payment.lngStudentID)) || {};
        return {
          ...payment,
          strStudentNo: student.strStudentNo,
          strFirstName: student.strFirstName,
          strLastName: student.strLastName,
          strEnrollmentStatus: student.strEnrollmentStatus,
          strLifecycleStatus: student.strLifecycleStatus,
          strVerifierName: employeeById.get(String(payment.lngVerifiedByEmpID))?.strEmpName || null
        };
      }).sort((a, b) => {
        const pDiff = Number(a.strStatus !== 'Pending Verification') - Number(b.strStatus !== 'Pending Verification');
        return pDiff !== 0 ? pDiff : Number(b.lngPaymentID || 0) - Number(a.lngPaymentID || 0);
      }),
      promissoryNotes: notes.map((note) => {
        const student = studentById.get(String(note.lngStudentID)) || {};
        return {
          ...note,
          strStudentNo: student.strStudentNo,
          strFirstName: student.strFirstName,
          strLastName: student.strLastName,
          strEnrollmentStatus: student.strEnrollmentStatus,
          strLoggedByName: employeeById.get(String(note.lngLoggedByEmpID))?.strEmpName || null
        };
      }).sort((a, b) => Number(b.lngNoteID) - Number(a.lngNoteID))
    };
  }

  if (role === 'FACULTY') {
    const [assignedSections, allCourses, college, gradeWindow] = await Promise.all([
      query(
        supabase.from('tblSubjectSections')
          .select('*')
          .eq('lngFacultyEmpID', employee.lngEmpID)
          .order('lngSectionID', { ascending: true })
      ),
      rows('tblCourseList', 'lngCourseID'),
      employee.lngCollegeID
        ? one('tblColleges', 'lngCollegeID', employee.lngCollegeID)
        : Promise.resolve(null),
      employee.lngCollegeID
        ? one('tblCollegeGradeWindow', 'lngCollegeID', employee.lngCollegeID)
        : Promise.resolve(null)
    ]);
    const allCourseById = indexBy(allCourses, 'lngCourseID');
    const courses = allCourses.filter((course) => Number(course.lngCollegeID) === Number(employee.lngCollegeID));
    const collegeSections = assignedSections.filter((section) =>
      !isHistoricalArchiveSection(section) &&
      Number(allCourseById.get(String(section.lngCourseID))?.lngCollegeID) === Number(employee.lngCollegeID)
    );

    const sectionIds = collegeSections.map((s) => s.lngSectionID);
    const loads = sectionIds.length > 0
      ? await query(
          supabase.from('tblStudentSubjectLoad')
            .select('*')
            .in('lngSectionID', sectionIds)
            .order('lngLoadID', { ascending: true })
        )
      : [];

    const studentIds = [...new Set(loads.map((l) => l.lngStudentID))];
    const studentRows = studentIds.length > 0
      ? await query(
          supabase.from('tblStudentInformation')
            .select('*')
            .in('lngStudentID', studentIds)
        )
      : [];

    const studentById = indexBy(studentRows, 'lngStudentID');
    const courseById = indexBy(courses, 'lngCourseID');
    const enrichedSections = collegeSections.map((section) => ({
      ...section,
      strProfessorName: employee.strEmpName,
      strCourseCode: courseById.get(String(section.lngCourseID))?.strCourseCode || null
    }));
    const enrichedSectionById = indexBy(enrichedSections, 'lngSectionID');

    return {
      ...emptyOverview,
      college,
      gradeWindow,
      courses,
      sections: enrichedSections,
      subjectLoads: loads
        .filter((load) => isActiveClassRosterLoad(load, studentById.get(String(load.lngStudentID))))
        .map((load) => {
          const student = studentById.get(String(load.lngStudentID)) || {};
          const section = enrichedSectionById.get(String(load.lngSectionID)) || {};
          return {
            ...load,
            strStudentNo: student.strStudentNo,
            strFirstName: student.strFirstName,
            strMiddleName: student.strMiddleName,
            strLastName: student.strLastName,
            strGender: student.strGender,
            strTitle: student.strTitle,
            strEnrollmentStatus: student.strEnrollmentStatus,
            strLifecycleStatus: student.strLifecycleStatus,
            ysnHasINC: student.ysnHasINC,
            strSubjectCode: section.strSubjectCode,
            strSubjectTitle: section.strSubjectTitle,
            strSectionName: section.strSectionName,
            strSchedule: section.strSchedule,
            strRoom: section.strRoom,
            intUnits: section.intUnits,
            lngFacultyEmpID: section.lngFacultyEmpID,
            strProfessorName: section.strProfessorName
          };
        })
    };
  }

  if (role === 'DEAN') {
    if (!employee.lngCollegeID) throw new HttpError(403, 'This Dean account is not assigned to a college.');
    const [college, allCourses, employees, positions, gradeWindow] = await Promise.all([
      one('tblColleges', 'lngCollegeID', employee.lngCollegeID),
      rows('tblCourseList', 'lngCourseID'),
      query(
        supabase.from('tblEmployees')
          .select('lngEmpID,strEmpCode,strEmpName,strEmpEmail,strDepartment,strAccess,ysnActive,lngCollegeID')
          .eq('lngCollegeID', employee.lngCollegeID)
          .eq('ysnActive', 1)
          .order('lngEmpID', { ascending: true })
      ),
      rows('tblEmpJobPosition', 'lngEmpPositionID'),
      one('tblCollegeGradeWindow', 'lngCollegeID', employee.lngCollegeID)
    ]);
    const courses = allCourses.filter((course) => Number(course.lngCollegeID) === Number(employee.lngCollegeID));
    const courseIds = courses.map((course) => Number(course.lngCourseID));
    const sections = courseIds.length
      ? await query(
          supabase.from('tblSubjectSections')
            .select('*')
            .in('lngCourseID', courseIds)
            .order('lngSectionID', { ascending: true })
        )
      : [];
    const sectionIds = sections.map((section) => Number(section.lngSectionID));
    const loads = sectionIds.length
      ? await query(
          supabase.from('tblStudentSubjectLoad')
            .select('*')
            .in('lngSectionID', sectionIds)
            .order('lngLoadID', { ascending: true })
        )
      : [];
    const studentIds = [...new Set(loads.map((load) => Number(load.lngStudentID)))];
    const students = studentIds.length
      ? await query(
          supabase.from('tblStudentInformation')
            .select('*')
            .in('lngStudentID', studentIds)
        )
      : [];
    const employeeById = indexBy(employees, 'lngEmpID');
    const enrichedSections = await enrichSections(
      sections.filter((section) => !isHistoricalArchiveSection(section)),
      employees,
      courses
    );
    const sectionById = indexBy(enrichedSections, 'lngSectionID');
    const facultyList = employees
      .filter((emp) => isTeachingFacultyAccount(emp))
      .map((emp) => ({
        lngEmpID: emp.lngEmpID,
        strEmpCode: emp.strEmpCode,
        strEmpName: emp.strEmpName,
        strEmpEmail: emp.strEmpEmail,
        strDepartment: emp.strDepartment,
        lngCollegeID: emp.lngCollegeID
      }));
    const studentById = indexBy(students, 'lngStudentID');
    const [deanContacts, deanContactTypes, allDeanCourseLinks] = await Promise.all([
      rows('tblContacts', 'lngContactID'),
      rows('tblContactType', 'lngContactTypeID'),
      courseIds.length
        ? query(supabase.from('tblLINKStudent_Course').select('lngStudentID,lngCourseID').in('lngCourseID', courseIds))
        : Promise.resolve([])
    ]);
    const collegeStudentIds = new Set([
      ...students.map((s) => String(s.lngStudentID)),
      ...(allDeanCourseLinks || []).map((l) => String(l.lngStudentID))
    ]);
    const missingCollegeStudentIds = [...collegeStudentIds]
      .filter((id) => !studentById.has(id))
      .map((id) => Number(id));
    if (missingCollegeStudentIds.length) {
      const extraStudents = await query(
        supabase.from('tblStudentInformation')
          .select('lngStudentID,strStudentNo,strFirstName,strLastName,"hypE-mailAddress"')
          .in('lngStudentID', missingCollegeStudentIds)
      );
      for (const s of (extraStudents || [])) {
        studentById.set(String(s.lngStudentID), s);
      }
    }
    const deanInquiries = buildOfficeInquiries(
      deanContacts,
      deanContactTypes,
      studentById,
      employeeById,
      'DEAN',
      collegeStudentIds.size ? collegeStudentIds : null
    );
    return {
      ...emptyOverview,
      college,
      colleges: [college],
      gradeWindow,
      students,
      inquiries: deanInquiries,
      courses,
      sections: enrichedSections,
      facultyList,
      positions,
      employees: employees.map(cleanEmployee),
      subjectLoads: loads
        .filter((load) => isActiveClassRosterLoad(load, studentById.get(String(load.lngStudentID))))
        .map((load) => {
          const student = studentById.get(String(load.lngStudentID)) || {};
          const section = sectionById.get(String(load.lngSectionID)) || {};
          return {
            ...load,
            strStudentNo: student.strStudentNo,
            strFirstName: student.strFirstName,
            strMiddleName: student.strMiddleName,
            strLastName: student.strLastName,
            strGender: student.strGender,
            strTitle: student.strTitle,
            strEnrollmentStatus: student.strEnrollmentStatus,
            strLifecycleStatus: student.strLifecycleStatus,
            strSubjectCode: section.strSubjectCode,
            strSubjectTitle: section.strSubjectTitle,
            strSectionName: section.strSectionName,
            strSchedule: section.strSchedule,
            strRoom: section.strRoom,
            lngFacultyEmpID: section.lngFacultyEmpID,
            strProfessorName: section.strProfessorName
          };
        })
    };
  }

  // REGISTRAR and ADMIN share academic/enrollment tables; Registrar can configure pre-registration validity.
  const basePromises = [
    rows('tblStudentInformation', 'lngStudentID'),
    rows('tblCourseList', 'lngCourseID'),
    rows('tblSubjectSections', 'lngSectionID'),
    rows('tblStudentSubjectLoad', 'lngLoadID'),
    rows('tblAdmissionDocuments', 'lngDocID'),
    rows('tblContacts', 'lngContactID'),
    rows('tblContactType', 'lngContactTypeID'),
    rows('tblLINKStudent_Course', 'lngLinkID'),
    role === 'ADMIN'
      ? rows('tblEmployees', 'lngEmpID')
      : query(
          supabase.from('tblEmployees')
            .select('lngEmpID,strEmpName,strEmpCode,strEmpEmail,strAccess,strDepartment,ysnActive,lngCollegeID,lngEmpPositionID')
            .order('lngEmpID', { ascending: true })
        ),
    rows('tblColleges', 'lngCollegeID')
  ];

  const adminPromises = role === 'ADMIN'
    ? [
        rows('tblPayments', 'lngPaymentID'),
        rows('tblEmpJobPosition', 'lngEmpPositionID'),
        rows('tblDatabaseBackups', 'lngBackupID'),
        (role === 'ADMIN' || role === 'REGISTRAR') ? getSystemConfig() : Promise.resolve(null)
      ]
    : [
        Promise.resolve([]),
        Promise.resolve([]),
        Promise.resolve([]),
        (role === 'REGISTRAR') ? getSystemConfig() : Promise.resolve(null)
      ];

  const [
    [studentRows, courses, sections, loads, documents, contacts, contactTypes, studentCourseLinks, employeeRows, colleges],
    [payments, positions, backups, systemConfig]
  ] = await Promise.all([Promise.all(basePromises), Promise.all(adminPromises)]);

  const studentById = indexBy(studentRows, 'lngStudentID');
  const employeeById = indexBy(employeeRows, 'lngEmpID');
  const courseById = indexBy(courses, 'lngCourseID');
  const typeById = indexBy(contactTypes, 'lngContactTypeID');
  const positionById = indexBy(positions, 'lngEmpPositionID');
  const linkByStudent = new Map();
  for (const link of studentCourseLinks) {
    if (!linkByStudent.has(String(link.lngStudentID))) linkByStudent.set(String(link.lngStudentID), link);
  }

  const students = studentRows.map((student) => {
    const link = linkByStudent.get(String(student.lngStudentID));
    const course = link ? courseById.get(String(link.lngCourseID)) : null;
    return {
      ...cleanStudent(student),
      lngCourseID: link?.lngCourseID ?? null,
      dteCourseStartDate: link?.dteCourseStartDate ?? null,
      ysnCourseComplete: link?.ysnCourseComplete ?? null,
      strCourseCode: course?.strCourseCode ?? null,
      strCourseDescription: course?.strCourseDescription ?? null
    };
  });

  const enrichedSections = await enrichSections(
    sections.filter((section) => !isHistoricalArchiveSection(section)),
    employeeRows,
    courses
  );
  const enrichedSectionById = indexBy(enrichedSections, 'lngSectionID');
  const facultyList = employeeRows
    .filter((emp) => isTeachingFacultyAccount(emp))
    .map((emp) => ({
      lngEmpID: emp.lngEmpID,
      strEmpName: emp.strEmpName,
      strDepartment: emp.strDepartment,
      lngCollegeID: emp.lngCollegeID
    }));
  const overview = {
    ...emptyOverview,
    students,
    courses,
    colleges,
    sections: enrichedSections,
    facultyList,
    subjectLoads: loads.map((load) => {
      const student = studentById.get(String(load.lngStudentID)) || {};
      const section = enrichedSectionById.get(String(load.lngSectionID)) || {};
      return {
        ...load,
        strStudentNo: student.strStudentNo,
        strFirstName: student.strFirstName,
        strLastName: student.strLastName,
        strEnrollmentStatus: student.strEnrollmentStatus,
        ysnHasINC: student.ysnHasINC,
        strSubjectCode: section.strSubjectCode,
        strSubjectTitle: section.strSubjectTitle,
        strSectionName: section.strSectionName,
        strSchedule: section.strSchedule,
        strRoom: section.strRoom,
        intUnits: section.intUnits,
        lngFacultyEmpID: section.lngFacultyEmpID,
        strProfessorName: section.strProfessorName
      };
    }),
    documents: documents.map((document) => {
      const student = studentById.get(String(document.lngStudentID)) || {};
      return {
        ...document,
        strStudentNo: student.strStudentNo,
        strFirstName: student.strFirstName,
        strLastName: student.strLastName,
        strStudentType: student.strStudentType,
        strEmail: student['hypE-mailAddress'],
        strReviewerName: employeeById.get(String(document.lngReviewedByEmpID))?.strEmpName || null
      };
    }).sort((a, b) => Number(a.strStatus !== 'Pending') - Number(b.strStatus !== 'Pending')),
    contacts: contacts.map((contact) => {
      const student = studentById.get(String(contact.lngStudentID)) || {};
      return {
        ...contact,
        strStudentNo: student.strStudentNo,
        strFirstName: student.strFirstName,
        strLastName: student.strLastName,
        strContactType: typeById.get(String(contact.lngContactTypeID))?.strContactType || null,
        strEmpName: employeeById.get(String(contact.lngEmployeeID))?.strEmpName || null
      };
    }).sort((a, b) => Number(b.lngContactID) - Number(a.lngContactID)),
    inquiries: buildOfficeInquiries(contacts, contactTypes, studentById, employeeById, role),
    contactTypes,
    studentCourseLinks
  };

  if (role === 'REGISTRAR') {
    // Least-privilege: Registrar only receives active teaching faculty directory fields
    // needed for college/section assignments — never ADMIN/FINANCE/REGISTRAR roles, emails, or account permissions.
    overview.employees = employeeRows
      .filter((emp) => isTeachingFacultyAccount(emp))
      .map((emp) => ({
        lngEmpID: emp.lngEmpID,
        strEmpName: emp.strEmpName,
        strEmpCode: emp.strEmpCode,
        strAccess: 'FACULTY',
        strDepartment: emp.strDepartment,
        lngCollegeID: emp.lngCollegeID
      }));
    overview.systemConfig = systemConfig
      ? { intPreRegistrationValidityDays: Number(systemConfig.intPreRegistrationValidityDays || 7) }
      : null;
  }

  if (role === 'ADMIN') {
    const paymentRows = await withPaymentReceiptUrls(payments);
    overview.payments = paymentRows.map((payment) => {
      const student = studentById.get(String(payment.lngStudentID)) || {};
      return {
        ...payment,
        strStudentNo: student.strStudentNo,
        strFirstName: student.strFirstName,
        strLastName: student.strLastName,
        strEnrollmentStatus: student.strEnrollmentStatus,
        strLifecycleStatus: student.strLifecycleStatus,
        strVerifierName: employeeById.get(String(payment.lngVerifiedByEmpID))?.strEmpName || null
      };
    }).sort((a, b) => {
      const pDiff = Number(a.strStatus !== 'Pending Verification') - Number(b.strStatus !== 'Pending Verification');
      return pDiff !== 0 ? pDiff : Number(b.lngPaymentID || 0) - Number(a.lngPaymentID || 0);
    });
    overview.employees = employeeRows.map(cleanEmployee).map((emp) => ({
      ...emp,
      strEmpPosition: positionById.get(String(emp.lngEmpPositionID))?.strEmpPosition || null
    }));
    overview.positions = positions;
    overview.backups = backups.sort((a, b) => Number(b.lngBackupID) - Number(a.lngBackupID));
    overview.systemConfig = systemConfig;
  }

  return overview;
}

function overviewForStaffRole(overview, employee) {
  // Strict defense-in-depth sanitizer ensuring System Administrator-only data
  // (user roles/permissions, job positions, database backups, full system config)
  // can never leak into non-ADMIN staff responses.
  if (!VALID_STAFF_ROLES.includes(employee.strAccess)) {
    throw new HttpError(403, 'Unrecognized staff access role.');
  }
  if (employee.strAccess === 'ADMIN') {
    return overview;
  }
  const sanitized = { ...overview };
  delete sanitized.backups;
  delete sanitized.positions;
  if (employee.strAccess === 'REGISTRAR') {
    sanitized.employees = (Array.isArray(sanitized.employees) ? sanitized.employees : [])
      .filter((emp) => isTeachingFacultyAccount(emp))
      .map((emp) => ({
        lngEmpID: emp.lngEmpID,
        strEmpName: emp.strEmpName,
        strEmpCode: emp.strEmpCode,
        strAccess: 'FACULTY',
        strDepartment: emp.strDepartment,
        lngCollegeID: emp.lngCollegeID
      }));
    sanitized.systemConfig = sanitized.systemConfig
      ? { intPreRegistrationValidityDays: Number(sanitized.systemConfig.intPreRegistrationValidityDays || 7) }
      : null;
  } else {
    delete sanitized.employees;
    delete sanitized.systemConfig;
  }
  return sanitized;
}

async function getPrincipal(req) {
  const authorization = req.headers.authorization || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new HttpError(401, 'Please sign in to continue.');

  const { data, error } = await authClient.auth.getUser(match[1]);
  if (error || !data.user) throw new HttpError(401, 'Your session has expired. Please sign in again.');

  const userId = data.user.id;
  const [studentResult, employeeResult, applicationResult] = await Promise.all([
    query(supabase.from('tblStudentInformation').select('*').eq('authUserId', userId).maybeSingle()),
    query(supabase.from('tblEmployees').select('*').eq('authUserId', userId).maybeSingle()),
    query(supabase.from('tblAdmissions').select('*').eq('authApplicantUserID', userId).maybeSingle())
  ]);

  if (studentResult) {
    if (studentResult.strLifecycleStatus === 'Pending Application') {
      return {
        userId,
        type: 'applicant',
        role: 'APPLICANT',
        student: studentResult
      };
    }
    return {
      userId,
      type: 'student',
      role: 'STUDENT',
      student: studentResult
    };
  }
  if (applicationResult && !applicationResult.dtmTransitionCompleted) {
    const applicantStudent = await one('tblStudentInformation', 'lngStudentID', applicationResult.lngStudentID);
    if (applicantStudent) {
      return {
        userId,
        type: 'applicant',
        role: 'APPLICANT',
        student: applicantStudent,
        application: applicationResult
      };
    }
  }
  if (employeeResult) {
    if (employeeResult.ysnActive === 0) {
      throw new HttpError(403, 'This employee account has been deactivated. Contact the System Administrator.');
    }
    if (!VALID_STAFF_ROLES.includes(employeeResult.strAccess)) {
      throw new HttpError(403, 'Unrecognized staff access role.');
    }
    return {
      userId,
      type: 'staff',
      role: employeeResult.strAccess,
      employee: employeeResult
    };
  }
  throw new HttpError(403, 'This Supabase Auth account is not linked to a JOI student or employee profile.');
}

async function requirePrincipal(req) {
  if (!req.principal) req.principal = await getPrincipal(req);
  return req.principal;
}

async function requireStudent(req, requestedId) {
  const principal = await requirePrincipal(req);
  if (principal.type !== 'student' || String(principal.student.lngStudentID) !== String(requestedId)) {
    throw new HttpError(403, 'You can only access your own student account.');
  }
  if (Number(principal.student.ysnMustChangePassword) === 1) {
    throw new HttpError(403, 'Change your temporary password before opening the Student Portal.');
  }
  if (principal.student.strLifecycleStatus === 'Pending Application') {
    throw new HttpError(403, 'Pending applicants can access only the application-status dashboard.');
  }
  return principal.student;
}

async function requireActiveStudent(req, requestedId) {
  const student = await requireStudent(req, requestedId);
  if (!['Unofficially Enrolled', 'Officially Enrolled'].includes(student.strLifecycleStatus)) {
    throw new HttpError(403, 'This student account is read-only and cannot perform current enrollment actions.');
  }
  return student;
}

async function requireApplicant(req) {
  const principal = await requirePrincipal(req);
  if (principal.type !== 'applicant') {
    throw new HttpError(403, 'This account does not have an active application-status session.');
  }
  return principal;
}

async function requireRole(req, roles) {
  const principal = await requirePrincipal(req);
  if (principal.type !== 'staff' || !roles.includes(principal.role)) {
    throw new HttpError(403, 'You do not have permission to perform this action.');
  }
  return principal.employee;
}

const STUDENT_NO_REGEX = /^(20\d{2})(000[1-9]|00[1-9]\d|0[1-9]\d{2}|[1-9]\d{3})$/;

function isStandardStudentNo(value) {
  return STUDENT_NO_REGEX.test(String(value || '').trim());
}

function parsePlausibleYear(dateValue, maxYear) {
  if (!dateValue) return null;
  const match = String(dateValue).match(/^(\d{4})/);
  if (match) {
    const year = Number(match[1]);
    if (Number.isInteger(year) && year >= 2006 && year <= maxYear) return year;
  }
  const parsed = new Date(dateValue);
  if (!Number.isNaN(parsed.valueOf())) {
    const year = parsed.getUTCFullYear();
    if (year >= 2006 && year <= maxYear) return year;
  }
  return null;
}

function deriveEnrollmentYear(student, courseLink, course, currentYear = new Date().getFullYear()) {
  const durationYears = Math.max(1, Number(course?.intCourseDurationYears) || 4);
  const courseStartYear = parsePlausibleYear(courseLink?.dteCourseStartDate, currentYear);
  const enrolledYear = parsePlausibleYear(student?.dtmEnrolled, currentYear);
  const yearLevel = Math.max(1, Number(student?.intYearLevel) || 1);
  const status = String(student?.strLifecycleStatus || '').trim();

  if (status === 'Graduated') {
    if (courseStartYear && courseStartYear < currentYear) return courseStartYear;
    if (enrolledYear && enrolledYear < currentYear) return enrolledYear;
    const gradYear = parsePlausibleYear(student?.dtmLifecycleChanged, currentYear) || currentYear;
    return Math.max(2006, gradYear - durationYears);
  }

  if (status === 'Pending Application') {
    return enrolledYear || currentYear;
  }

  if (courseStartYear && (courseStartYear < currentYear || yearLevel <= 1)) {
    return courseStartYear;
  }
  if (enrolledYear && (enrolledYear < currentYear || yearLevel <= 1)) {
    return enrolledYear;
  }
  return Math.max(2006, currentYear - Math.max(0, yearLevel - 1));
}

function allocateNextStudentNoForYear(year, usedSet, nextSeqByYear = new Map()) {
  const safeYear = Math.max(2006, Math.min(2099, Number(year) || new Date().getFullYear()));
  let seq = nextSeqByYear.get(safeYear) || 1;
  while (seq <= 9999) {
    const candidate = `${safeYear}${String(seq).padStart(4, '0')}`;
    seq += 1;
    if (!usedSet.has(candidate)) {
      usedSet.add(candidate);
      nextSeqByYear.set(safeYear, seq);
      return candidate;
    }
  }
  throw new HttpError(409, `No available 4-digit Student ID sequences remain for enrollment year ${safeYear}.`);
}

async function generateNextStudentNo(preferredYear = new Date().getFullYear()) {
  const students = await query(supabase.from('tblStudentInformation').select('strStudentNo'));
  const usedSet = new Set(
    (students || [])
      .map((row) => String(row.strStudentNo || '').trim())
      .filter((val) => isStandardStudentNo(val))
  );
  return allocateNextStudentNoForYear(preferredYear, usedSet);
}

async function syncAuthUserStudentNoMetadata(authUserId, newStudentNo) {
  if (!authUserId || !newStudentNo) return;
  try {
    const { data, error } = await supabase.auth.admin.getUserById(authUserId);
    if (error || !data?.user) return;
    const existingMeta = data.user.user_metadata || {};
    if (existingMeta.student_no === newStudentNo) return;
    await supabase.auth.admin.updateUserById(authUserId, {
      user_metadata: { ...existingMeta, student_no: newStudentNo }
    });
  } catch (err) {
    console.warn(`[MIGRATION] Skipped Supabase Auth metadata sync for ${authUserId}:`, err?.message || err);
  }
}

let studentIdMigrationInFlight = null;

async function migrateStudentNumbersToYYYYXXXX() {
  if (studentIdMigrationInFlight) return studentIdMigrationInFlight;
  studentIdMigrationInFlight = (async () => {
    const currentYear = new Date().getFullYear();
    const [students, courseLinks, courses, admissions, payments] = await Promise.all([
      rows('tblStudentInformation', 'lngStudentID'),
      rows('tblLINKStudent_Course', 'lngLinkID'),
      rows('tblCourseList', 'lngCourseID'),
      rows('tblAdmissions', 'lngApplicationID'),
      rows('tblPayments', 'lngPaymentID')
    ]);

    const usedSet = new Set();
    const toMigrate = [];
    for (const student of students) {
      const currentNo = String(student.strStudentNo || '').trim();
      if (isStandardStudentNo(currentNo) && !usedSet.has(currentNo)) {
        usedSet.add(currentNo);
      } else {
        toMigrate.push(student);
      }
    }

    if (toMigrate.length === 0) {
      return { migrated: 0, total: students.length };
    }

    const linkByStudentId = new Map();
    for (const link of courseLinks) {
      const key = String(link.lngStudentID);
      if (!linkByStudentId.has(key)) linkByStudentId.set(key, link);
    }
    const courseById = new Map(courses.map((c) => [String(c.lngCourseID), c]));
    const admissionByStudentId = new Map(admissions.map((a) => [String(a.lngStudentID), a]));
    const paymentsByStudentId = new Map();
    for (const payment of payments) {
      const key = String(payment.lngStudentID);
      if (!paymentsByStudentId.has(key)) paymentsByStudentId.set(key, []);
      paymentsByStudentId.get(key).push(payment);
    }

    const nextSeqByYear = new Map();
    const migrationPlan = toMigrate.map((student) => {
      const oldStudentNo = String(student.strStudentNo || '').trim();
      const studentKey = String(student.lngStudentID);
      const courseLink = linkByStudentId.get(studentKey) || null;
      const course = courseLink ? courseById.get(String(courseLink.lngCourseID)) : null;
      const admission = admissionByStudentId.get(studentKey) || null;
      const entryYear = deriveEnrollmentYear(student, courseLink, course, currentYear);
      const newStudentNo = allocateNextStudentNoForYear(entryYear, usedSet, nextSeqByYear);
      return { student, oldStudentNo, studentKey, admission, newStudentNo };
    });

    const BATCH_SIZE = 15;
    let migratedCount = 0;

    for (let i = 0; i < migrationPlan.length; i += BATCH_SIZE) {
      const batch = migrationPlan.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async ({ student, oldStudentNo, studentKey, admission, newStudentNo }) => {
          await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
            strStudentNo: newStudentNo
          });

          if (admission && String(admission.strApplicantStudentNo || '').trim() !== newStudentNo) {
            await updateOne('tblAdmissions', 'lngApplicationID', admission.lngApplicationID, {
              strApplicantStudentNo: newStudentNo
            });
          }

          if (oldStudentNo) {
            const stuPayments = paymentsByStudentId.get(studentKey) || [];
            for (const payment of stuPayments) {
              const payload = String(payment.strQRPayload || '');
              const legacyToken = `STU:${oldStudentNo}|`;
              if (payload.includes(legacyToken)) {
                await updateOne('tblPayments', 'lngPaymentID', payment.lngPaymentID, {
                  strQRPayload: payload.replace(legacyToken, `STU:${newStudentNo}|`)
                });
              }
            }
          }

          const authIds = new Set(
            [student.authUserId, admission?.authApplicantUserID].filter(Boolean).map(String)
          );
          for (const authId of authIds) {
            await syncAuthUserStudentNoMetadata(authId, newStudentNo);
          }
          migratedCount += 1;
        })
      );
    }

    console.log(`[MIGRATION] Standardized ${migratedCount} student ID(s) to YYYYXXXX format (total students: ${students.length}).`);
    return { migrated: migratedCount, total: students.length };
  })();

  try {
    return await studentIdMigrationInFlight;
  } finally {
    studentIdMigrationInFlight = null;
  }
}

async function studentByIdentifier(identifier) {
  const value = String(identifier || '').trim().toLocaleLowerCase();
  if (!value) return null;

  const [candidates, admissions] = await Promise.all([
    rows('tblStudentInformation', 'lngStudentID'),
    rows('tblAdmissions', 'lngApplicationID')
  ]);

  const directMatch = candidates.find((candidate) =>
    String(candidate.strStudentNo || '').trim().toLocaleLowerCase() === value ||
    String(candidate.strUsername || '').trim().toLocaleLowerCase() === value ||
    String(candidate.strAuthEmail || '').trim().toLocaleLowerCase() === value ||
    String(candidate['hypE-mailAddress'] || '').trim().toLocaleLowerCase() === value
  );
  if (directMatch) return directMatch;

  const matchedAdmission = admissions.find(
    (app) =>
      String(app.strApplicationReference || '').trim().toLocaleLowerCase() === value ||
      String(app.strApplicantStudentNo || '').trim().toLocaleLowerCase() === value
  );
  if (matchedAdmission && matchedAdmission.lngStudentID) {
    return candidates.find((candidate) => Number(candidate.lngStudentID) === Number(matchedAdmission.lngStudentID)) || null;
  }

  return null;
}

function empCodePrefix(accessRole) {
  const map = { ADMIN: 'ADM', REGISTRAR: 'REG', FINANCE: 'FIN', FACULTY: 'FAC', DEAN: 'DEA' };
  return map[String(accessRole || '').toUpperCase()] || 'EMP';
}

function maskEmployeeName(name) {
  return String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => (part.length <= 2 ? part[0] + '*' : part[0] + '*'.repeat(Math.min(4, part.length - 1))))
    .join(' ');
}

async function employeeByCode(empCode) {
  const candidates = await rows('tblEmployees', 'lngEmpID');
  const value = String(empCode || '').trim().toLocaleLowerCase();
  return candidates.find((candidate) => String(candidate.strEmpCode || '').trim().toLocaleLowerCase() === value) || null;
}

async function verifyEmployee(req, res) {
  const { empCode } = await parseBody(req);
  if (!empCode || !String(empCode).trim()) {
    throw new HttpError(400, 'Please enter your Employee ID / Code.');
  }
  const employee = await employeeByCode(empCode);
  if (!employee) {
    throw new HttpError(404, 'Employee ID / Code not found in the J.O.I directory.');
  }
  if (employee.ysnActive === 0) {
    throw new HttpError(403, 'This Employee ID has been deactivated. Please contact the System Administrator.');
  }
  if (!VALID_STAFF_ROLES.includes(employee.strAccess)) {
    throw new HttpError(403, 'This Employee ID does not have a valid staff access role.');
  }
  const position = await one('tblEmpJobPosition', 'lngEmpPositionID', employee.lngEmpPositionID);
  const college = employee.lngCollegeID
    ? await one('tblColleges', 'lngCollegeID', employee.lngCollegeID)
    : null;
  return sendJson(res, 200, {
    verified: true,
    empCode: employee.strEmpCode,
    maskedName: maskEmployeeName(employee.strEmpName),
    role: employee.strAccess,
    department: employee.strDepartment || '',
    position: position?.strEmpPosition || '',
    collegeId: employee.lngCollegeID || null,
    collegeName: college?.strCollegeName || ''
  });
}

async function signIn(email, password) {
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    const msg = String(error?.message || '').toLowerCase();
    if (msg.includes('email not confirmed')) {
      throw new HttpError(403, 'Please verify your email address first by clicking the Verify My Account link sent to your inbox.');
    }
    throw new HttpError(401, 'Invalid credentials. Please check your Student ID/Username and password.');
  }
  return { data, error };
}

async function attachAuthUser(table, idColumn, record, userId) {
  if (record.authUserId && record.authUserId !== userId) {
    throw new HttpError(403, 'This account is linked to a different Supabase Auth user.');
  }
  if (!record.authUserId) {
    await updateOne(table, idColumn, record[idColumn], { authUserId: userId });
  }
}

async function login(req, res) {
  const {
    mode,
    identifier: rawIdentifier,
    username: rawUsername,
    studentId: rawStudentId,
    empCode,
    email: staffEmailInput,
    password
  } = await parseBody(req);
  const identifier = String(rawIdentifier ?? rawUsername ?? rawStudentId ?? '').trim();
  const isStudent = mode === 'applicant' || mode === 'student';

  if (isStudent) {
    if (!identifier || !password) {
      throw new HttpError(400, 'Please enter both username/Student ID and password.');
    }
    const profile = await studentByIdentifier(identifier);
    if (!profile) throw new HttpError(401, 'Invalid login identifier or password.');

    const application = await query(
      supabase.from('tblAdmissions').select('*').eq('lngStudentID', profile.lngStudentID).maybeSingle()
    );
    const isPendingApplicant =
      profile.strLifecycleStatus === 'Pending Application' &&
      Boolean(application && !application.dtmTransitionCompleted);
    const applicantLogin = mode === 'applicant' || isPendingApplicant;

    if (mode === 'applicant' && (!application || application.dtmTransitionCompleted)) {
      throw new HttpError(403, 'This applicant login has completed its credential transition. Sign in with your Username or Student ID.');
    }

    const email = applicantLogin
      ? await resolveAuthEmailForUserId(
          application?.authApplicantUserID || profile.authUserId,
          profile['hypE-mailAddress'] || profile.strAuthEmail
        )
      : await resolveAuthEmailForUserId(
          profile.authUserId,
          profile.strAuthEmail || profile['hypE-mailAddress']
        );
    if (!email) {
      throw new HttpError(409, 'This profile needs an email address before it can be linked to Supabase Auth.');
    }
    const { data } = await signIn(email, password);
    const confirmedEmail = String(data.user.email || '').toLocaleLowerCase();
    if (confirmedEmail !== String(email).toLocaleLowerCase()) {
      throw new HttpError(403, 'The Supabase Auth email does not match this profile.');
    }

    if (applicantLogin) {
      if (application?.authApplicantUserID && String(application.authApplicantUserID) !== String(data.user.id)) {
        throw new HttpError(403, 'This applicant account is not linked to the submitted application.');
      }
      return sendJson(res, 200, {
        token: data.session.access_token,
        refreshToken: data.session.refresh_token,
        userType: 'applicant',
        role: 'APPLICANT',
        studentId: profile.lngStudentID,
        name: `${profile.strFirstName} ${profile.strLastName}`,
        studentNo: profile.strStudentNo,
        applicationReference: application?.strApplicationReference || ''
      });
    }

    await attachAuthUser('tblStudentInformation', 'lngStudentID', profile, data.user.id);
    return sendJson(res, 200, {
      token: data.session.access_token,
      refreshToken: data.session.refresh_token,
      userType: 'student',
      role: 'STUDENT',
      studentId: profile.lngStudentID,
      name: `${profile.strFirstName} ${profile.strLastName}`,
      studentNo: profile.strStudentNo,
      mustChangePassword: Number(profile.ysnMustChangePassword) === 1
    });
  }

  if (mode !== 'staff') {
    throw new HttpError(400, 'Unsupported authentication mode.');
  }

  if (!empCode || !staffEmailInput || !password) {
    throw new HttpError(400, 'Employee ID, Email Address, and Password are all required for School Access.');
  }

  const profile = await employeeByCode(empCode);
  if (!profile) {
    throw new HttpError(401, 'Invalid Employee ID / Code.');
  }
  if (profile.ysnActive === 0) {
    throw new HttpError(403, 'This employee account has been deactivated.');
  }
  if (!VALID_STAFF_ROLES.includes(profile.strAccess)) {
    throw new HttpError(403, 'Unrecognized staff access role.');
  }

  const profileEmail = String(profile.strEmpEmail || '').trim();
  if (!profileEmail) {
    throw new HttpError(409, 'This employee profile needs an email address before it can be linked to Supabase Auth.');
  }
  if (profileEmail.toLocaleLowerCase() !== String(staffEmailInput).trim().toLocaleLowerCase()) {
    throw new HttpError(403, 'Credential mismatch: the entered email does not match this Employee ID.');
  }

  const { data } = await signIn(profileEmail, password);
  const confirmedEmail = String(data.user.email || '').toLocaleLowerCase();
  if (confirmedEmail !== profileEmail.toLocaleLowerCase()) {
    throw new HttpError(403, 'The Supabase Auth email does not match this employee profile.');
  }

  if (profile.authUserId && profile.authUserId !== data.user.id) {
    throw new HttpError(403, 'Credential mismatch: this Employee ID is bound to a different Supabase Auth user.');
  }
  await attachAuthUser('tblEmployees', 'lngEmpID', profile, data.user.id);

  const position = await one('tblEmpJobPosition', 'lngEmpPositionID', profile.lngEmpPositionID);
  const college = profile.lngCollegeID
    ? await one('tblColleges', 'lngCollegeID', profile.lngCollegeID)
    : null;
  return sendJson(res, 200, {
    token: data.session.access_token,
    refreshToken: data.session.refresh_token,
    userType: 'staff',
    role: profile.strAccess,
    empId: profile.lngEmpID,
    empCode: profile.strEmpCode,
    name: profile.strEmpName,
    position: position?.strEmpPosition || '',
    department: profile.strDepartment,
    collegeId: profile.lngCollegeID || null,
    collegeName: college?.strCollegeName || ''
  });
}

async function resolveAuthEmailForUserId(userId, fallbackEmail) {
  if (!userId) return fallbackEmail || null;
  try {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (!error && data?.user?.email) {
      return String(data.user.email).trim().toLowerCase();
    }
  } catch (err) {
    console.warn('[AUTH] Unable to resolve Supabase Auth email by userId:', err?.message || err);
  }
  return fallbackEmail ? String(fallbackEmail).trim().toLowerCase() : null;
}

async function resolvePortalForAuthUser(userId, email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const [employeeByAuth, studentByAuth, admissionByAuth] = await Promise.all([
    userId ? query(supabase.from('tblEmployees').select('*').eq('authUserId', userId).maybeSingle()) : null,
    userId ? query(supabase.from('tblStudentInformation').select('*').eq('authUserId', userId).maybeSingle()) : null,
    userId ? query(supabase.from('tblAdmissions').select('*').eq('authApplicantUserID', userId).maybeSingle()) : null
  ]);

  if (employeeByAuth) {
    return {
      portalView: 'faculty-auth',
      roleLabel: employeeByAuth.strAccess || 'STAFF',
      actorName: `${employeeByAuth.strEmpCode || employeeByAuth.strAccess} (${employeeByAuth.strEmpName})`,
      table: 'tblEmployees',
      recordId: String(employeeByAuth.lngEmpID)
    };
  }
  if (admissionByAuth && !admissionByAuth.dtmTransitionCompleted) {
    return {
      portalView: 'applicants-auth',
      roleLabel: 'APPLICANT',
      actorName: admissionByAuth.strApplicationReference || normalizedEmail,
      table: 'tblAdmissions',
      recordId: String(admissionByAuth.lngApplicationID)
    };
  }
  if (studentByAuth) {
    const isPendingApplicant = studentByAuth.strLifecycleStatus === 'Pending Application';
    return {
      portalView: isPendingApplicant ? 'applicants-auth' : 'students-auth',
      roleLabel: isPendingApplicant ? 'APPLICANT' : 'STUDENT',
      actorName: studentByAuth.strStudentNo || studentByAuth.strUsername || normalizedEmail,
      table: 'tblStudentInformation',
      recordId: String(studentByAuth.lngStudentID)
    };
  }

  if (normalizedEmail) {
    const [employees, students] = await Promise.all([
      rows('tblEmployees', 'lngEmpID'),
      rows('tblStudentInformation', 'lngStudentID')
    ]);
    const matchedEmployee = employees.find(
      (emp) => emp.ysnActive !== 0 && String(emp.strEmpEmail || '').trim().toLowerCase() === normalizedEmail
    );
    if (matchedEmployee) {
      return {
        portalView: 'faculty-auth',
        roleLabel: matchedEmployee.strAccess || 'STAFF',
        actorName: `${matchedEmployee.strEmpCode || matchedEmployee.strAccess} (${matchedEmployee.strEmpName})`,
        table: 'tblEmployees',
        recordId: String(matchedEmployee.lngEmpID)
      };
    }
    const matchedStudent = students.find(
      (stu) =>
        String(stu.strAuthEmail || '').trim().toLowerCase() === normalizedEmail ||
        String(stu['hypE-mailAddress'] || '').trim().toLowerCase() === normalizedEmail
    );
    if (matchedStudent) {
      const isPendingApplicant = matchedStudent.strLifecycleStatus === 'Pending Application';
      return {
        portalView: isPendingApplicant ? 'applicants-auth' : 'students-auth',
        roleLabel: isPendingApplicant ? 'APPLICANT' : 'STUDENT',
        actorName: matchedStudent.strStudentNo || matchedStudent.strUsername || normalizedEmail,
        table: 'tblStudentInformation',
        recordId: String(matchedStudent.lngStudentID)
      };
    }
  }

  return {
    portalView: 'landing',
    roleLabel: 'USER',
    actorName: normalizedEmail || String(userId || 'User'),
    table: null,
    recordId: null
  };
}

async function findRecoveryTargetByEmail(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();

  const [employees, students] = await Promise.all([
    rows('tblEmployees', 'lngEmpID'),
    rows('tblStudentInformation', 'lngStudentID')
  ]);

  const emp = employees.find(
    (item) => item.ysnActive !== 0 && String(item.strEmpEmail || '').trim().toLowerCase() === normalizedEmail
  );
  if (emp) {
    const targetAuthEmail = await resolveAuthEmailForUserId(emp.authUserId, emp.strEmpEmail);
    if (targetAuthEmail) return { targetAuthEmail, portalView: 'faculty-auth', role: emp.strAccess };
  }

  const stu = students.find(
    (item) =>
      String(item.strAuthEmail || '').trim().toLowerCase() === normalizedEmail ||
      String(item['hypE-mailAddress'] || '').trim().toLowerCase() === normalizedEmail
  );
  if (stu) {
    const application = await query(
      supabase.from('tblAdmissions').select('*').eq('lngStudentID', stu.lngStudentID).maybeSingle()
    );
    const isApplicant =
      stu.strLifecycleStatus === 'Pending Application' && application && !application.dtmTransitionCompleted;
    if (isApplicant) {
      const targetAuthEmail = await resolveAuthEmailForUserId(
        application?.authApplicantUserID || stu.authUserId,
        stu['hypE-mailAddress'] || stu.strAuthEmail
      );
      if (targetAuthEmail) return { targetAuthEmail, portalView: 'applicants-auth', role: 'APPLICANT' };
    }
    const targetAuthEmail = await resolveAuthEmailForUserId(
      stu.authUserId,
      stu.strAuthEmail || stu['hypE-mailAddress']
    );
    if (targetAuthEmail) return { targetAuthEmail, portalView: 'students-auth', role: 'STUDENT' };
  }

  return null;
}

async function resolveRecoveryUser({ accessToken, tokenHash }) {
  if (accessToken && String(accessToken).trim()) {
    const token = String(accessToken).trim();
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data?.user) {
      throw new HttpError(401, 'This password reset link is invalid or has expired. Please request a new reset link.');
    }
    return { user: data.user, accessToken: token, refreshToken: '' };
  }
  if (tokenHash && String(tokenHash).trim()) {
    const { data, error } = await authClient.auth.verifyOtp({
      token_hash: String(tokenHash).trim(),
      type: 'recovery'
    });
    if (error || !data?.user || !data?.session?.access_token) {
      throw new HttpError(401, 'This password reset link is invalid or has expired. Please request a new reset link.');
    }
    return {
      user: data.user,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token || ''
    };
  }
  throw new HttpError(400, 'Missing password recovery token.');
}

async function forgotPassword(req, res) {
  const { email, redirectTo } = await parseBody(req);
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new HttpError(400, 'Please enter a valid Institutional or Personal Email Address.');
  }

  const baseUrl = getRequestBaseUrl(req);
  let safeRedirectTo = baseUrl;
  if (redirectTo) {
    try {
      const candidate = new URL(String(redirectTo));
      const baseOrigin = new URL(baseUrl).origin;
      if ((candidate.protocol === 'http:' || candidate.protocol === 'https:') && candidate.origin === baseOrigin) {
        safeRedirectTo = candidate.origin;
      }
    } catch (_) {
      safeRedirectTo = baseUrl;
    }
  }

  const target = await findRecoveryTargetByEmail(normalizedEmail);
  const recoveryEmail = target?.targetAuthEmail || normalizedEmail;

  let emailSent = false;
  let emailError = null;
  let fallbackResetUrl = null;

  const generateRecoveryUrl = async () => {
    const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
      type: 'recovery',
      email: recoveryEmail,
      options: { redirectTo: safeRedirectTo }
    });
    if (linkErr || !linkData?.properties?.hashed_token) {
      if (linkErr) console.warn(`[AUTH] generateLink(recovery) skipped for ${recoveryEmail}:`, linkErr.message);
      return null;
    }
    return `${safeRedirectTo}/?token_hash=${encodeURIComponent(linkData.properties.hashed_token)}&type=recovery`;
  };

  if (isEmailConfigured()) {
    const resetUrl = await generateRecoveryUrl();
    if (resetUrl) {
      const subject = 'Jewel of Intellect Academy – Reset Your Password';
      const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;line-height:1.6;">
          <div style="background:#061c3d;color:#ffffff;padding:20px 24px;border-bottom:4px solid #d4af37;border-radius:8px 8px 0 0;">
            <h2 style="margin:0;font-size:20px;">Jewel of Intellect Academy</h2>
            <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Account Password Recovery</p>
          </div>
          <div style="padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;background:#ffffff;">
            <p style="margin-top:0;">We received a request to reset the password for your Jewel of Intellect Academy account (<strong>${escapeHtmlText(normalizedEmail)}</strong>).</p>
            <p style="margin:22px 0;text-align:center;">
              <a href="${escapeHtmlText(resetUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 28px;border-radius:6px;">
                Reset My Password
              </a>
            </p>
            <p style="font-size:12.5px;color:#475569;">If the button above does not work, copy and paste this link into your browser:<br/>
              <a href="${escapeHtmlText(resetUrl)}" style="color:#1e3a8a;word-break:break-all;">${escapeHtmlText(resetUrl)}</a>
            </p>
            <p style="font-size:12px;color:#64748b;">If you did not request a password reset, you may safely ignore this email.</p>
          </div>
        </div>
      `;
      const text = [
        `We received a request to reset the password for your Jewel of Intellect Academy account (${normalizedEmail}).`,
        '',
        'Click the link below to reset your password:',
        resetUrl
      ].join('\n');
      try {
        await sendEmail(normalizedEmail, subject, html, text);
        emailSent = true;
      } catch (err) {
        emailError = err.message || 'Could not send password reset email.';
        console.error(`[AUTH] SMTP/Resend password reset failed for ${normalizedEmail}:`, emailError);
        fallbackResetUrl = resetUrl;
      }
    }
  } else {
    try {
      const { error } = await Promise.race([
        authClient.auth.resetPasswordForEmail(recoveryEmail, { redirectTo: safeRedirectTo }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Email delivery timed out.')), 6000))
      ]);
      if (!error) {
        emailSent = true;
      } else {
        emailError = error.message || 'Direct email delivery is restricted.';
        console.error(`[AUTH] Supabase resetPasswordForEmail failed for ${recoveryEmail}:`, emailError);
      }
    } catch (err) {
      emailError = err.message || 'Direct email delivery timed out.';
      console.error(`[AUTH] Supabase resetPasswordForEmail error for ${recoveryEmail}:`, emailError);
    }
    if (!emailSent) {
      fallbackResetUrl = await generateRecoveryUrl();
    }
  }

  const fallbackMessage = fallbackResetUrl
    ? `Direct inbox delivery could not complete (${emailError || 'outbound email restricted'}). Click Reset Password Now below to create your new password immediately.`
    : null;

  return sendJson(res, 200, {
    ok: true,
    sent: emailSent,
    email: normalizedEmail,
    emailError,
    ...(fallbackResetUrl ? { fallbackResetUrl, localResetUrl: fallbackResetUrl, fallbackMessage } : {}),
    message: emailSent
      ? `If an account exists for ${normalizedEmail}, a password reset link has been sent. Please check your inbox or spam folder.`
      : (fallbackMessage || `If an account exists for ${normalizedEmail}, a password reset link has been prepared. Please check your inbox or spam folder.`)
  });
}

async function verifyRecoveryToken(req, res) {
  const { accessToken, tokenHash } = await parseBody(req);
  const resolved = await resolveRecoveryUser({ accessToken, tokenHash });
  const portalInfo = await resolvePortalForAuthUser(resolved.user.id, resolved.user.email);
  return sendJson(res, 200, {
    valid: true,
    accessToken: resolved.accessToken,
    refreshToken: resolved.refreshToken,
    email: resolved.user.email || '',
    roleLabel: portalInfo.roleLabel,
    redirectView: portalInfo.portalView
  });
}

async function completePasswordRecovery(req, res) {
  const { accessToken, tokenHash, newPassword } = await parseBody(req);
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw new HttpError(400, 'New password must be at least 8 characters long.');
  }
  const resolved = await resolveRecoveryUser({ accessToken, tokenHash });
  const { error: updateError } = await supabase.auth.admin.updateUserById(resolved.user.id, {
    password: newPassword
  });
  if (updateError) {
    throw new HttpError(400, updateError.message || 'Unable to update your password. Please request a new reset link.');
  }

  const portalInfo = await resolvePortalForAuthUser(resolved.user.id, resolved.user.email);
  try {
    await insertOne('tblAuditLog', {
      strActorName: portalInfo.actorName,
      strAction: 'PASSWORD_RECOVERY_COMPLETED',
      strAffectedTable: portalInfo.table || 'auth.users',
      strAffectedRecord: portalInfo.recordId || String(resolved.user.id),
      jsonNew: { passwordResetViaEmail: true }
    });
  } catch (auditErr) {
    console.warn('[AUTH] Password recovery audit log skipped:', auditErr?.message || auditErr);
  }

  return sendJson(res, 200, {
    message: 'Password updated successfully. You may now sign in.',
    redirectView: portalInfo.portalView,
    roleLabel: portalInfo.roleLabel,
    email: resolved.user.email || ''
  });
}

function generateSystemUsername(firstName, lastName, studentNo, existingRows) {
  const slug = (str) => String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 12);
  const firstPart = slug(firstName) || 'student';
  const lastPart = slug(lastName) || 'joi';
  const suffix = String(studentNo || '').slice(-4) || String(Math.floor(1000 + Math.random() * 9000));
  const used = new Set(
    (existingRows || []).map((row) => String(row.strUsername || '').trim().toLowerCase()).filter(Boolean)
  );
  let candidate = `${firstPart}.${lastPart}.${suffix}`.slice(0, 32);
  let attempt = 1;
  while (used.has(candidate.toLowerCase())) {
    const extra = String(attempt++);
    candidate = `${firstPart}.${lastPart}.${suffix}${extra}`.slice(0, 32);
  }
  return candidate;
}

function generateSystemTemporaryPassword() {
  return `JOI-${crypto.randomBytes(4).toString('hex').toUpperCase()}!`;
}

async function createApplicant(body, req = null) {
  const {
    personal = {},
    education = {},
    family = {},
    courseId,
    username,
    password,
    confirmedReview
  } = body;

  if (!confirmedReview) {
    throw new HttpError(400, 'You must review and confirm your application details before final submission.');
  }
  const requiredFieldChecks = [
    ['Applicant Classification', personal.applicantType],
    ['Degree Program Applying For', courseId],
    ['Title', personal.title],
    ['First Name', personal.firstName],
    ['Last Name', personal.lastName],
    ['Date of Birth', personal.dob],
    ['Sex', personal.sex || personal.gender],
    ['Email Address', personal.email],
    ['Mobile Telephone', personal.telephone],
    ['Street Address 1', personal.address1],
    ['Village / Barangay', personal.address2],
    ['City', personal.city],
    ['Postal Code', personal.postCode],
    ['Senior High School / Last School Attended', education.highSchool],
    ['Learner Reference Number (LRN)', education.lrn],
    ['SHS Academic Track / Strand', education.strand],
    ['Year Graduated', education.gradYear],
    ['General Weighted Average (GWA %)', education.gwa],
    ["Father's Full Name", family.fatherName],
    ["Father's Occupation", family.fatherOccupation],
    ["Mother's Full Name", family.motherName],
    ["Mother's Occupation", family.motherOccupation],
    ['Primary Emergency Contact Name', family.emergencyContactName],
    ['Relationship', family.emergencyContactRelation],
    ['Primary Emergency Contact Number', family.emergencyContactPhone],
    ['Household Annual Income Bracket', family.annualIncome]
  ];
  const missingFields = requiredFieldChecks
    .filter(([, value]) => !String(value ?? '').trim())
    .map(([label]) => label);
  if (missingFields.length > 0) {
    throw new HttpError(400, `Missing required fields: ${missingFields.join(', ')}.`);
  }
  const normalizedSex = String(personal.sex || personal.gender || '').trim();
  if (!['Male', 'Female'].includes(normalizedSex)) {
    throw new HttpError(400, 'Select Male or Female for Sex.');
  }
  const normalizedEmail = String(personal.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }
  const PH_MOBILE_RE = /^09\d{9}$/;
  const PH_ALT_PHONE_RE = /^(?:\d{8}|\d{10}|09\d{9})$/;
  const PH_POSTAL_RE = /^\d{4}$/;
  const NAME_CITY_RE = /^[A-Za-zÑñ][A-Za-zÑñ\s'.-]*$/;
  const ADDRESS_RE = /^[A-Za-zÑñ0-9\s.,#/-]+$/;

  if (!PH_MOBILE_RE.test(String(personal.telephone).trim())) {
    throw new HttpError(400, 'Enter a valid 11-digit PH mobile number starting with 09.');
  }
  if (String(personal.altTelephone || '').trim() && !PH_ALT_PHONE_RE.test(String(personal.altTelephone).trim())) {
    throw new HttpError(400, 'Alternate Telephone must be an 8-digit, 10-digit landline, or 11-digit PH mobile number (digits only).');
  }
  if (!PH_POSTAL_RE.test(String(personal.postCode).trim())) {
    throw new HttpError(400, 'Postal Code must be exactly 4 digits (e.g. 1209).');
  }
  const nameCityFields = [
    ['First Name', personal.firstName],
    ['Middle Name', personal.middleName],
    ['Last Name', personal.lastName],
    ['City', personal.city],
    ["Father's Full Name", family.fatherName],
    ["Mother's Full Name", family.motherName],
    ['Primary Emergency Contact Name', family.emergencyContactName]
  ];
  for (const [label, val] of nameCityFields) {
    const trimmed = String(val || '').trim();
    if (trimmed && !NAME_CITY_RE.test(trimmed)) {
      throw new HttpError(400, `${label} may only contain letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods.`);
    }
  }
  const addressFields = [
    ['Street Address 1', personal.address1],
    ['Village / Barangay', personal.address2]
  ];
  for (const [label, val] of addressFields) {
    if (!ADDRESS_RE.test(String(val || '').trim())) {
      throw new HttpError(400, `${label} may only contain letters, numbers, spaces, and standard address punctuation (. , - # /).`);
    }
  }
  if (!PH_ALT_PHONE_RE.test(String(family.emergencyContactPhone).trim())) {
    throw new HttpError(400, 'Primary Emergency Contact Number must be an 11-digit PH mobile (09XXXXXXXXX) or 8/10-digit landline number.');
  }
  const parsedDateOfBirth = new Date(`${personal.dob}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(String(personal.dob)) ||
    Number.isNaN(parsedDateOfBirth.valueOf()) ||
    parsedDateOfBirth.toISOString().slice(0, 10) !== personal.dob
  ) {
    throw new HttpError(400, 'Enter a valid date of birth.');
  }
  const gwa = Number(education.gwa);
  if (!Number.isFinite(gwa) || gwa < 0 || gwa > 100) {
    throw new HttpError(400, 'GWA must be between 0 and 100.');
  }
  const applicantClassification = ['New Applicant', 'Transferee'].includes(personal.applicantType)
    ? personal.applicantType
    : null;
  if (!applicantClassification) {
    throw new HttpError(400, 'Choose New Applicant or Transferee as the applicant classification.');
  }
  const selectedCourse = await one('tblCourseList', 'lngCourseID', Number(courseId));
  if (!selectedCourse || !APPLICANT_COURSE_CODE_SET.has(String(selectedCourse.strCourseCode).toUpperCase())) {
    throw new HttpError(400, 'Please select one of the approved degree programs.');
  }

  const existingRows = await rows('tblStudentInformation', 'lngStudentID');
  const currentYear = new Date().getFullYear();
  const studentNo = await generateNextStudentNo(currentYear);

  // System auto-generates username and temporary password when not supplied by the form
  let normalizedUsername = String(username || '').trim();
  if (normalizedUsername) {
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(normalizedUsername)) {
      throw new HttpError(400, 'Username must be 3–32 characters and use only letters, numbers, periods, underscores, or hyphens.');
    }
    if (existingRows.some((student) => String(student.strUsername || '').toLocaleLowerCase() === normalizedUsername.toLocaleLowerCase())) {
      throw new HttpError(409, 'Username is already taken. Please choose another username.');
    }
  } else {
    normalizedUsername = generateSystemUsername(personal.firstName, personal.lastName, studentNo, existingRows);
  }

  const effectivePassword = String(password || '').trim()
    ? String(password)
    : generateSystemTemporaryPassword();
  const generatedCredentials = !String(password || '').trim();
  if (effectivePassword.length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters long.');
  }

  const applicationReference = `JOI-APP-${currentYear}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const preVerifyToken = createEmailVerificationToken({
    studentNo,
    email: normalizedEmail,
    applicationReference
  });
  const baseUrl = getRequestBaseUrl(req);
  const preVerifyUrl = `${baseUrl}/api/verify-email?token=${encodeURIComponent(preVerifyToken)}`;
  console.log(`[EMAIL] Generated verification URL for ${normalizedEmail} (${studentNo}): ${preVerifyUrl}`);
  const userMetadata = {
    full_name: `${personal.firstName} ${personal.lastName}`,
    role: 'applicant',
    student_no: studentNo,
    username: normalizedUsername,
    application_reference: applicationReference,
    email_verified: false,
    ...(generatedCredentials ? { temp_password_enc: encryptTemporaryPassword(effectivePassword) } : {})
  };

  let authUser = null;
  let initialSession = null;
  let supabaseSignupEmailSent = false;
  let supabaseSignupEmailError = null;

  if (!isEmailConfigured()) {
    const { data: signUpData, error: signUpError } = await authClient.auth.signUp({
      email: normalizedEmail,
      password: effectivePassword,
      options: {
        data: userMetadata,
        emailRedirectTo: preVerifyUrl
      }
    });
    if (!signUpError && signUpData?.user) {
      authUser = signUpData.user;
      initialSession = signUpData.session || null;
      supabaseSignupEmailSent = true;
    } else {
      const signUpMsg = String(signUpError?.message || '');
      if (/already registered|already exists/i.test(signUpMsg)) {
        throw new HttpError(409, 'An account with this email address is already registered. Please sign in or use another email.');
      }
      supabaseSignupEmailError = signUpMsg || 'Supabase Auth signup email could not be sent.';
      console.warn(`[EMAIL] Supabase Auth signUp fallback triggered for ${normalizedEmail}:`, supabaseSignupEmailError);
    }
  }

  if (!authUser) {
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: effectivePassword,
      email_confirm: true,
      user_metadata: userMetadata
    });
    if (authError || !authData.user) {
      throw new HttpError(400, authError?.message || 'Could not create the Supabase Auth account.');
    }
    authUser = authData.user;
  }

  let createdStudentId = null;
  let createdApplicationId = null;
  try {
    if (!initialSession && !supabaseSignupEmailSent) {
      const { data: sessionData, error: sessionError } = await authClient.auth.signInWithPassword({
        email: normalizedEmail,
        password: effectivePassword
      });
      if (sessionError || !sessionData.session) {
        throw new HttpError(401, 'Your applicant account was created, but an application session could not be established. Sign in with Applicant Access.');
      }
      initialSession = sessionData.session;
    }

    const systemConfig = await getSystemConfig();
    const parsedYearLevel = Number(education.yearLevel);
    const defaultYearLevel = Number.isInteger(parsedYearLevel)
      ? Math.max(1, Math.min(6, parsedYearLevel))
      : 1;
    const optionalMiddleName = String(personal.middleName || '').trim() || null;
    const optionalAltTelephone = String(personal.altTelephone || '').trim() || null;
    const optionalHonors = String(education.honors || '').trim() || null;
    const student = await insertOne('tblStudentInformation', {
      authUserId: authUser.id,
      strAuthEmail: normalizedEmail,
      strStudentNo: studentNo,
      strUsername: normalizedUsername,
      strTitle: String(personal.title).trim(),
      strFirstName: String(personal.firstName).trim(),
      strMiddleName: optionalMiddleName,
      strLastName: String(personal.lastName).trim(),
      strAddress1: String(personal.address1).trim(),
      strAddress2: String(personal.address2).trim(),
      strCity: String(personal.city).trim(),
      strCounty: String(personal.county || '').trim() || null,
      strPostCode: String(personal.postCode).trim(),
      strCountry: personal.country || 'Philippines',
      strTelephone: String(personal.telephone).trim(),
      strAltTelephone: optionalAltTelephone,
      'hypE-mailAddress': normalizedEmail,
      dtmDOB: personal.dob,
      strGender: normalizedSex,
      strUpdatedBy: 'APPLICANT_INTAKE_PORTAL',
      strStudentType: 'Applicant',
      strRegistrationStatus: 'Regular',
      strApplicantClassification: applicantClassification,
      intYearLevel: defaultYearLevel,
      strSemester: systemConfig.strActiveSemester,
      strApplicationStatus: 'Pending Application',
      strEnrollmentStatus: 'Pending Application',
      strLifecycleStatus: 'Pending Application',
      curOutstandingBalance: Number(selectedCourse.curCourseCost) || 29050,
      dtmLifecycleChanged: new Date().toISOString(),
      ysnHasINC: 0,
      ysnDeanPreRegReleased: 0,
      ysnMustChangePassword: generatedCredentials ? 1 : 0,
      jsonEducationalBg: {
        ...education,
        highSchool: String(education.highSchool).trim(),
        lrn: String(education.lrn).trim(),
        strand: String(education.strand).trim(),
        gradYear: String(education.gradYear).trim(),
        honors: optionalHonors,
        gwa,
        applicantClassification,
        intendedCourseId: selectedCourse.lngCourseID,
        intendedProgramCode: selectedCourse.strCourseCode
      },
      jsonFamilyInfo: {
        ...family,
        fatherName: String(family.fatherName).trim(),
        fatherOccupation: String(family.fatherOccupation).trim(),
        motherName: String(family.motherName).trim(),
        motherOccupation: String(family.motherOccupation).trim(),
        emergencyContactName: String(family.emergencyContactName).trim(),
        emergencyContactRelation: String(family.emergencyContactRelation).trim(),
        emergencyContactPhone: String(family.emergencyContactPhone).trim(),
        annualIncome: String(family.annualIncome).trim()
      }
    });
    createdStudentId = student.lngStudentID;

    await insertOne('tblLINKStudent_Course', {
      lngStudentID: student.lngStudentID,
      lngCourseID: Number(courseId),
      dteCourseStartDate: new Date().toISOString().slice(0, 10),
      ysnCourseComplete: 0
    });

    const application = await insertOne('tblAdmissions', {
      lngStudentID: student.lngStudentID,
      authApplicantUserID: authUser.id,
      strApplicantStudentNo: studentNo,
      strApplicationReference: applicationReference,
      strAdmissionStatus: 'Pending',
      strRegistrarRemarks: '',
      jsonCorrectionRequirements: []
    });
    createdApplicationId = application.lngApplicationID;
    await insertOne('tblAuditLog', {
      strActorName: `${student.strFirstName} ${student.strLastName} (Applicant)`,
      strAction: 'Initial student application submitted',
      strAffectedTable: 'tblAdmissions',
      strAffectedRecord: String(application.lngApplicationID),
      jsonNew: {
        studentId: student.lngStudentID,
        applicationReference,
        admissionStatus: 'Pending',
        lifecycleStatus: 'Pending Application'
      }
    });

    const uploadToken = createApplicantUploadToken({
      studentId: student.lngStudentID,
      applicationId: application.lngApplicationID
    });

    return {
      student,
      application,
      course: selectedCourse,
      token: initialSession?.access_token || uploadToken,
      refreshToken: initialSession?.refresh_token || null,
      temporaryPassword: generatedCredentials ? effectivePassword : '',
      verifyUrl: preVerifyUrl,
      supabaseSignupEmailSent,
      supabaseSignupEmailError
    };
  } catch (error) {
    if (createdApplicationId !== null) {
      const { error: deleteApplicationError } = await supabase
        .from('tblAdmissions')
        .delete()
        .eq('lngApplicationID', createdApplicationId);
      if (deleteApplicationError) console.error('Failed to clean up incomplete applicant application:', deleteApplicationError);
    }
    if (createdStudentId !== null) {
      await supabase.from('tblLINKStudent_Course').delete().eq('lngStudentID', createdStudentId);
      const { error: deleteProfileError } = await supabase
        .from('tblStudentInformation')
        .delete()
        .eq('lngStudentID', createdStudentId);
      if (deleteProfileError) {
        console.error('Failed to clean up incomplete applicant profile:', deleteProfileError);
      }
    }
    const { error: deleteAuthError } = await supabase.auth.admin.deleteUser(authUser.id);
    if (deleteAuthError) console.error('Failed to clean up incomplete Auth account:', deleteAuthError);
    throw error;
  }
}

function staticFilePath(pathname) {
  const requestedPath = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^[/\\]+/, '');
  const filePath = path.resolve(PUBLIC_DIR, requestedPath);
  const relativePath = path.relative(PUBLIC_DIR, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) return null;
  return filePath;
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;
  res._acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  res._corsHeaders = getCorsHeaders(req);

  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...res._corsHeaders,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-File-Name'
      });
      return res.end();
    }

    if ((pathname === '/healthz' || pathname === '/api/health') && req.method === 'GET') {
      const baseUrl = getRequestBaseUrl(req);
      const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);
      const deep = parsedUrl.searchParams.get('deep') === '1';
      let dbStatus = 'ready';
      if (deep) {
        const { error } = await supabase.from('tblColleges').select('lngCollegeID').limit(1);
        if (error) {
          return sendJson(res, 503, {
            status: 'degraded',
            service: 'joi-academy-portal',
            database: 'error',
            error: error.message
          });
        }
        dbStatus = 'connected';
      }
      return sendJson(res, 200, {
        status: 'ok',
        service: 'joi-academy-portal',
        mode: isLocal ? 'localhost' : 'live',
        origin: baseUrl,
        database: dbStatus,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
      });
    }

    if (pathname === '/api/public/courses' && req.method === 'GET') {
      if (publicCoursesCache.courses && Date.now() < publicCoursesCache.expiresAt) {
        return sendJson(res, 200, { courses: publicCoursesCache.courses });
      }
      const courses = (await rows('tblCourseList', 'lngCourseID'))
        .filter((course) => APPLICANT_COURSE_CODE_SET.has(String(course.strCourseCode).toUpperCase()))
        .sort((a, b) => APPLICANT_COURSE_CODES.indexOf(a.strCourseCode) - APPLICANT_COURSE_CODES.indexOf(b.strCourseCode));
      publicCoursesCache = { courses, expiresAt: Date.now() + PUBLIC_COURSES_CACHE_TTL_MS };
      return sendJson(res, 200, { courses });
    }

    if (pathname === '/api/auth/verify-employee' && req.method === 'POST') {
      return await verifyEmployee(req, res);
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      return await login(req, res);
    }

    if (pathname === '/api/auth/forgot-password' && req.method === 'POST') {
      return await forgotPassword(req, res);
    }

    if (pathname === '/api/auth/verify-recovery' && req.method === 'POST') {
      return await verifyRecoveryToken(req, res);
    }

    if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
      return await completePasswordRecovery(req, res);
    }

    if (pathname === '/api/me' && req.method === 'GET') {
      const principal = await requirePrincipal(req);
      if (principal.type === 'staff') {
        const emp = principal.employee;
        return sendJson(res, 200, {
          userType: 'staff',
          role: principal.role,
          empId: emp.lngEmpID,
          empCode: emp.strEmpCode,
          name: emp.strEmpName,
          department: emp.strDepartment,
          collegeId: emp.lngCollegeID || null
        });
      }
      const student = principal.student;
      return sendJson(res, 200, {
        userType: principal.type,
        role: principal.role,
        studentId: student.lngStudentID,
        name: `${student.strFirstName} ${student.strLastName}`,
        studentNo: student.strStudentNo,
        mustChangePassword: Number(student.ysnMustChangePassword) === 1,
        applicationReference: principal.application?.strApplicationReference || ''
      });
    }

    if (pathname === '/api/auth/refresh' && req.method === 'POST') {
      const { refreshToken } = await parseBody(req);
      if (!refreshToken) throw new HttpError(400, 'A refresh token is required.');
      const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session) throw new HttpError(401, 'Your session expired. Please sign in again.');
      let studentNo = undefined;
      if (data.user?.id) {
        const refreshedStudent = await query(
          supabase.from('tblStudentInformation').select('strStudentNo').eq('authUserId', data.user.id).maybeSingle()
        );
        if (refreshedStudent?.strStudentNo) {
          studentNo = refreshedStudent.strStudentNo;
        } else {
          const refreshedAdmission = await query(
            supabase.from('tblAdmissions').select('lngStudentID').eq('authApplicantUserID', data.user.id).maybeSingle()
          );
          if (refreshedAdmission?.lngStudentID) {
            const appStudent = await one('tblStudentInformation', 'lngStudentID', refreshedAdmission.lngStudentID);
            if (appStudent?.strStudentNo) studentNo = appStudent.strStudentNo;
          }
        }
      }
      return sendJson(res, 200, {
        token: data.session.access_token,
        refreshToken: data.session.refresh_token,
        ...(studentNo ? { studentNo } : {})
      });
    }

    if (pathname === '/api/verify-email' && req.method === 'GET') {
      const token = parsedUrl.searchParams.get('token');
      const baseUrl = getRequestBaseUrl(req);
      try {
        const payload = verifyEmailVerificationToken(token);
        let application = payload.applicationId
          ? await one('tblAdmissions', 'lngApplicationID', payload.applicationId)
          : null;
        let student = payload.studentId
          ? await one('tblStudentInformation', 'lngStudentID', payload.studentId)
          : null;
        if (!application && payload.applicationReference) {
          application = await query(
            supabase.from('tblAdmissions').select('*').eq('strApplicationReference', payload.applicationReference).maybeSingle()
          );
        }
        if (!student && application?.lngStudentID) {
          student = await one('tblStudentInformation', 'lngStudentID', application.lngStudentID);
        }
        if (!student && payload.studentNo) {
          student = await query(
            supabase.from('tblStudentInformation').select('*').eq('strStudentNo', payload.studentNo).maybeSingle()
          );
        }
        if (!application && student?.lngStudentID) {
          application = await query(
            supabase.from('tblAdmissions').select('*').eq('lngStudentID', student.lngStudentID).maybeSingle()
          );
        }
        if (!application || !student || Number(application.lngStudentID) !== Number(student.lngStudentID)) {
          throw new HttpError(404, 'Application record for this verification link was not found.');
        }
        const registeredEmail = String(student['hypE-mailAddress'] || student.strAuthEmail || '').trim().toLowerCase();
        if (registeredEmail !== payload.email) {
          throw new HttpError(400, 'This verification link does not match the registered applicant email.');
        }
        await markApplicantEmailVerified(application, student);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(renderEmailVerificationHtml({
          success: true,
          title: 'Your Account Has Been Verified',
          message: "Thank you for verifying your email address. Your verified status is now reflected in your account, and your application is under review by the Registrar's Office. You may sign in below using either your 8-digit Student ID or your Username.",
          applicationReference: application.strApplicationReference,
          studentNo: student.strStudentNo,
          username: student.strUsername,
          baseUrl
        }));
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 400;
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(renderEmailVerificationHtml({
          success: false,
          title: 'Unable to Verify Email',
          message: err.message || 'This verification link is invalid or has expired. Sign in to Applicant Access and click Resend Verification Email.',
          applicationReference: null,
          studentNo: null,
          username: null,
          baseUrl
        }));
      }
    }

    if (pathname === '/api/auth/confirm-email-callback' && req.method === 'POST') {
      const { accessToken } = await parseBody(req);
      if (!accessToken) throw new HttpError(400, 'Missing verification access token.');
      const { data: userData, error: userErr } = await supabase.auth.getUser(String(accessToken));
      if (userErr || !userData?.user) {
        throw new HttpError(400, 'This email verification link is invalid or has expired.');
      }
      const authUser = userData.user;
      let application = await query(
        supabase.from('tblAdmissions').select('*').eq('authApplicantUserID', authUser.id).maybeSingle()
      );
      let student = application?.lngStudentID
        ? await one('tblStudentInformation', 'lngStudentID', application.lngStudentID)
        : await query(supabase.from('tblStudentInformation').select('*').eq('authUserId', authUser.id).maybeSingle());
      if (!application && student?.lngStudentID) {
        application = await query(
          supabase.from('tblAdmissions').select('*').eq('lngStudentID', student.lngStudentID).maybeSingle()
        );
      }
      if (!student || !application) {
        throw new HttpError(404, 'Matching student application record not found.');
      }
      await markApplicantEmailVerified(application, student);
      return sendJson(res, 200, {
        verified: true,
        studentNo: student.strStudentNo || '',
        username: student.strUsername || '',
        applicationReference: application.strApplicationReference || '',
        message: 'Your email address has been verified! You may now sign in with your Student ID or Username.'
      });
    }

    if ((pathname === '/api/applicant/apply' || pathname === '/api/applicant/submit') && req.method === 'POST') {
      const created = await createApplicant(await parseBody(req), req);
      let emailSent = Boolean(created.supabaseSignupEmailSent);
      let emailError = created.supabaseSignupEmailError || null;
      let emailDeliveryProvider = emailSent ? 'supabase-auth' : 'none';
      let verifyUrl = created.verifyUrl || null;
      if (!emailSent) {
        try {
          const emailRes = await sendApplicantVerificationEmail({
            req,
            student: created.student,
            application: created.application,
            course: created.course,
            temporaryPassword: created.temporaryPassword || ''
          });
          emailSent = true;
          emailError = null;
          emailDeliveryProvider = emailRes?.provider || getActiveEmailProvider();
          if (emailRes?.verifyUrl) verifyUrl = emailRes.verifyUrl;
        } catch (err) {
          emailError = err.message || 'Could not send verification email.';
          console.error(`[EMAIL] Application ${created.application.strApplicationReference} saved, but confirmation email failed:`, emailError);
        }
      }
      const baseUrl = getRequestBaseUrl(req);
      const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);
      return sendJson(res, 201, {
        message: emailSent
          ? 'Application submitted! Please check your email inbox (and spam folder) to verify your account.'
          : 'Application submitted! Configure Gmail SMTP or Resend in J.O.I/.env for direct inbox delivery, or verify your account using the verification link.',
        token: created.token,
        refreshToken: created.refreshToken,
        studentId: created.student.lngStudentID,
        studentNo: created.student.strStudentNo,
        username: created.student.strUsername,
        temporaryPassword: created.temporaryPassword || '',
        email: created.student['hypE-mailAddress'] || created.student.strAuthEmail || '',
        applicationReference: created.application.strApplicationReference,
        emailSent,
        emailError,
        emailDeliveryProvider,
        ...(isLocalhost && !isEmailConfigured() && verifyUrl ? { localVerifyUrl: verifyUrl } : {})
      });
    }

    if (pathname === '/api/account/update-credentials' && req.method === 'POST') {
      const principal = await requirePrincipal(req);
      if (principal.type !== 'applicant' && principal.type !== 'student') {
        throw new HttpError(403, 'Only applicant and student accounts can update their credentials here.');
      }
      const student = principal.student;
      const rawBody = await parseBody(req);
      const ALLOWED_CREDENTIAL_KEYS = new Set(['newUsername', 'newPassword', 'confirmPassword', 'currentPassword']);
      const disallowedKeys = Object.keys(rawBody || {}).filter((k) => !ALLOWED_CREDENTIAL_KEYS.has(k));
      if (disallowedKeys.length > 0) {
        throw new HttpError(
          403,
          `Unauthorized profile modification rejected (${disallowedKeys.join(', ')}). Personal, demographic, and academic profile fields are locked (read-only) for enrolled and returning students (FR-001).`
        );
      }

      const isEnrolledOrReturning = principal.type === 'student'
        || String(student.strStudentType || '').trim() === 'Returning'
        || ['Unofficially Enrolled', 'Officially Enrolled'].includes(String(student.strLifecycleStatus || '').trim());

      const { newUsername: rawNewUsername, newPassword: rawNewPassword } = rawBody;
      const trimmedUsername = String(rawNewUsername || '').trim();
      const newPassword = String(rawNewPassword || '');

      if (isEnrolledOrReturning && trimmedUsername && trimmedUsername.toLowerCase() !== String(student.strUsername || '').trim().toLowerCase()) {
        throw new HttpError(
          403,
          'Returning and enrolled students may only update their account password/security settings; username and profile fields are locked (FR-001).'
        );
      }

      if (!isEnrolledOrReturning) {
        const application = principal.application || await query(
          supabase.from('tblAdmissions').select('*').eq('lngStudentID', student.lngStudentID).maybeSingle()
        );
        const verified = await isApplicantEmailVerified(application, principal.userId);
        if (!verified) {
          throw new HttpError(403, 'Please verify your email address first before changing your username and password.');
        }
      }

      if (!trimmedUsername && !newPassword) {
        throw new HttpError(400, isEnrolledOrReturning ? 'Provide a new password.' : 'Provide a new username and/or a new password.');
      }
      const updates = {};
      const metaUpdates = {};

      if (!isEnrolledOrReturning && trimmedUsername && trimmedUsername.toLowerCase() !== String(student.strUsername || '').trim().toLowerCase()) {
        if (!/^[a-zA-Z0-9._-]{3,32}$/.test(trimmedUsername)) {
          throw new HttpError(400, 'Username must be 3–32 characters and use only letters, numbers, periods, underscores, or hyphens.');
        }
        const allStudents = await rows('tblStudentInformation', 'lngStudentID');
        const conflict = allStudents.find(
          (row) => Number(row.lngStudentID) !== Number(student.lngStudentID) &&
            String(row.strUsername || '').trim().toLowerCase() === trimmedUsername.toLowerCase()
        );
        if (conflict) {
          throw new HttpError(409, 'That username is already taken. Please choose another username.');
        }
        updates.strUsername = trimmedUsername;
        metaUpdates.username = trimmedUsername;
      }

      if (newPassword) {
        if (newPassword.length < 8) {
          throw new HttpError(400, 'New password must be at least 8 characters long.');
        }
        updates.ysnMustChangePassword = 0;
        metaUpdates.temp_password_enc = null;
      }

      if (newPassword || Object.keys(metaUpdates).length > 0) {
        const { data: userData } = await supabase.auth.admin.getUserById(principal.userId);
        const existingMeta = userData?.user?.user_metadata || {};
        const authPatch = {
          user_metadata: { ...existingMeta, ...metaUpdates }
        };
        if (newPassword) authPatch.password = newPassword;
        const { error: authUpdErr } = await supabase.auth.admin.updateUserById(principal.userId, authPatch);
        if (authUpdErr) throw new HttpError(400, authUpdErr.message || 'Could not update credentials in Supabase Auth.');
      }

      if (Object.keys(updates).length > 0) {
        updates.dtmLastChanged = new Date().toISOString();
        await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, updates);
      }

      await insertOne('tblAuditLog', {
        strActorName: `${student.strFirstName} ${student.strLastName} (${student.strStudentNo})`,
        strAction: 'Updated portal username/password after email verification',
        strAffectedTable: 'tblStudentInformation',
        strAffectedRecord: String(student.lngStudentID),
        jsonNew: {
          usernameChanged: Boolean(updates.strUsername),
          newUsername: updates.strUsername || student.strUsername,
          passwordChanged: Boolean(newPassword)
        }
      });

      return sendJson(res, 200, {
        message: 'Your portal username and password have been updated successfully!',
        username: updates.strUsername || student.strUsername,
        mustChangePassword: false
      });
    }

    if (pathname === '/api/applicant/resend-verification' && req.method === 'POST') {
      const principal = await requireApplicant(req);
      const application = principal.application || await query(
        supabase.from('tblAdmissions').select('*').eq('lngStudentID', principal.student.lngStudentID).maybeSingle()
      );
      if (!application) throw new HttpError(404, 'Application record not found.');
      const alreadyVerified = await isApplicantEmailVerified(application, principal.userId);
      if (alreadyVerified) {
        return sendJson(res, 200, {
          alreadyVerified: true,
          message: 'Your email address is already verified.'
        });
      }
      const links = await query(
        supabase.from('tblLINKStudent_Course').select('lngCourseID').eq('lngStudentID', principal.student.lngStudentID).limit(1)
      );
      const course = links[0] ? await one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null;
      const tempPass = await getApplicantTemporaryPassword(principal.student, principal.userId);
      await sendApplicantVerificationEmail({
        req,
        student: principal.student,
        application,
        course,
        temporaryPassword: tempPass || ''
      });
      return sendJson(res, 200, {
        sent: true,
        message: `Verification email resent to ${principal.student['hypE-mailAddress']}. Please check your inbox and spam folder.`
      });
    }

    if (pathname === '/api/applicant/status' && req.method === 'GET') {
      const principal = await requireApplicant(req);
      const application = principal.application || await query(
        supabase.from('tblAdmissions').select('*').eq('lngStudentID', principal.student.lngStudentID).maybeSingle()
      );
      if (!application) throw new HttpError(404, 'Application record not found.');
      const [links, documentRows, paymentRows, assessment, emailVerified, temporaryPassword] = await Promise.all([
        query(supabase.from('tblLINKStudent_Course').select('lngCourseID').eq('lngStudentID', principal.student.lngStudentID).limit(1)),
        query(
          supabase.from('tblAdmissionDocuments')
            .select('lngDocID,strDocType,strDocumentCategory,strFileName,strMimeType,strStatus,strRemarks,dteUploaded,intSubmissionVersion,strStoragePath')
            .eq('lngStudentID', principal.student.lngStudentID)
            .order('intSubmissionVersion', { ascending: false })
        ),
        query(
          supabase.from('tblPayments')
            .select('*')
            .eq('lngStudentID', principal.student.lngStudentID)
            .order('lngPaymentID', { ascending: false })
        ),
        recalculateStudentBalance(principal.student.lngStudentID),
        isApplicantEmailVerified(application, principal.userId),
        getApplicantTemporaryPassword(principal.student, principal.userId)
      ]);
      const course = links[0] ? await one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null;
      const [documents, payments] = await Promise.all([
        withStudentDocumentUrls(documentRows),
        withPaymentReceiptUrls(paymentRows)
      ]);
      const hasCustomPassword = Number(principal.student.ysnMustChangePassword) !== 1 || !temporaryPassword;
      return sendJson(res, 200, {
        application: {
          strApplicationReference: application.strApplicationReference,
          strAdmissionStatus: application.strAdmissionStatus,
          strRegistrarRemarks: application.strRegistrarRemarks,
          jsonCorrectionRequirements: application.jsonCorrectionRequirements,
          dtmSubmitted: application.dtmSubmitted,
          dtmReviewed: application.dtmReviewed,
          emailVerified,
          temporaryPassword: hasCustomPassword ? null : temporaryPassword,
          hasCustomPassword
        },
        student: {
          ...cleanStudent(principal.student),
          curOutstandingBalance: assessment ? assessment.balance : Number(principal.student.curOutstandingBalance || 0),
          strCourseCode: course?.strCourseCode || null,
          strCourseDescription: course?.strCourseDescription || null,
          curCourseCost: course?.curCourseCost ?? null
        },
        assessment,
        payments,
        documents
      });
    }

    if (pathname === '/api/applicant/payment-summary' && req.method === 'GET') {
      const principal = await requireApplicant(req);
      const studentId = principal.student.lngStudentID;
      const [assessment, paymentRows] = await Promise.all([
        recalculateStudentBalance(studentId),
        query(
          supabase.from('tblPayments')
            .select('*')
            .eq('lngStudentID', studentId)
            .order('lngPaymentID', { ascending: false })
        )
      ]);
      const payments = await withPaymentReceiptUrls(paymentRows);
      return sendJson(res, 200, {
        balance: Number(assessment?.balance || 0),
        grossAssessment: Number(assessment?.grossAssessment || 0),
        baseAssessment: Number(assessment?.baseAssessment || assessment?.grossAssessment || 0),
        verifiedPayments: Number(assessment?.verifiedPayments || 0),
        payments
      });
    }

    if (pathname === '/api/applicant/submit-qr-payment' && req.method === 'POST') {
      const principal = await requireApplicant(req);
      const student = principal.student;
      const { amount, paymentMethod, receiptFileName, receiptDataUrl, referenceNo } = await parseBody(req);
      const amountValue = Number(amount);
      if (!Number.isFinite(amountValue) || amountValue <= 0) {
        throw new HttpError(400, 'Enter a valid payment amount greater than 0.');
      }
      const sanitizedRef = String(referenceNo || '')
        .trim()
        .replace(/[^A-Za-z0-9-]/g, '')
        .slice(0, 64);
      if (sanitizedRef.length < 3) {
        throw new HttpError(400, 'Enter a valid Reference / Transaction Number (at least 3 alphanumeric or hyphen characters).');
      }
      const chosenMethod = PAYMENT_METHODS.has(paymentMethod)
        ? paymentMethod
        : 'QR Ph Dynamic (GCash)';
      const receipt = decodePaymentReceipt(receiptDataUrl, receiptFileName);
      const safePathRef = sanitizedRef.replace(/[^A-Za-z0-9._-]/g, '_');
      const qrPayload = `JOI-ACADEMY|STU:${student.strStudentNo}|AMT:${amountValue.toFixed(2)}|REF:${sanitizedRef}`;
      await ensurePaymentReceiptBucket();
      const receiptStoragePath = `${student.lngStudentID}/${safePathRef}/${crypto.randomUUID()}-${receipt.safeFileName}`;
      const { error: uploadError } = await supabase.storage
        .from(PAYMENT_RECEIPT_BUCKET)
        .upload(receiptStoragePath, receipt.buffer, {
          contentType: receipt.contentType,
          upsert: false
        });
      if (uploadError) throw uploadError;

      try {
        await insertOne('tblPayments', {
          lngStudentID: student.lngStudentID,
          strReferenceNo: sanitizedRef,
          strPaymentMethod: chosenMethod,
          curAmount: amountValue,
          strQRPayload: qrPayload,
          strReceiptFileName: receipt.safeFileName,
          strReceiptStoragePath: receiptStoragePath,
          strStatus: 'Pending Verification',
          strRemarks: 'Submitted via Applicant Status Portal (Online QR Payment)'
        });
      } catch (error) {
        const { error: cleanupError } = await supabase.storage
          .from(PAYMENT_RECEIPT_BUCKET)
          .remove([receiptStoragePath]);
        if (cleanupError) {
          console.error('Failed to remove applicant receipt after payment record creation failed:', cleanupError);
        }
        throw error;
      }

      await addContact(
        student.lngStudentID,
        'Financial / QR Payment Notification',
        `Applicant submitted Online QR Payment Receipt (${sanitizedRef}) for PHP ${amountValue.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. Queued for Finance verification.`
      );

      const [assessment, paymentRows] = await Promise.all([
        recalculateStudentBalance(student.lngStudentID),
        query(
          supabase.from('tblPayments')
            .select('*')
            .eq('lngStudentID', student.lngStudentID)
            .order('lngPaymentID', { ascending: false })
        )
      ]);
      const payments = await withPaymentReceiptUrls(paymentRows);
      return sendJson(res, 201, {
        message: `Payment receipt (${sanitizedRef}) submitted! Finance will verify your receipt shortly.`,
        assessment,
        payments
      });
    }

    if (pathname === '/api/applicant/cancel-qr-payment' && req.method === 'POST') {
      const principal = await requireApplicant(req);
      const student = principal.student;
      const { paymentId } = await parseBody(req);
      const id = Number(paymentId);
      if (!Number.isSafeInteger(id) || id < 1) {
        throw new HttpError(400, 'A valid paymentId is required.');
      }
      const payment = await one('tblPayments', 'lngPaymentID', id);
      if (!payment || Number(payment.lngStudentID) !== Number(student.lngStudentID)) {
        throw new HttpError(404, 'Payment submission not found.');
      }
      const statusLower = String(payment.strStatus || '').trim().toLowerCase();
      if (statusLower.includes('paid') || statusLower.includes('verified') || statusLower.includes('approved')) {
        throw new HttpError(409, 'Verified payments cannot be cancelled or undone.');
      }
      if (!statusLower.includes('pending') && !statusLower.includes('for approval')) {
        throw new HttpError(409, 'Only pending payment submissions can be undone.');
      }

      const { error: deleteError } = await supabase
        .from('tblPayments')
        .delete()
        .eq('lngPaymentID', payment.lngPaymentID)
        .eq('lngStudentID', student.lngStudentID);
      if (deleteError) throw deleteError;

      if (payment.strReceiptStoragePath) {
        const { error: storageError } = await supabase.storage
          .from(PAYMENT_RECEIPT_BUCKET)
          .remove([payment.strReceiptStoragePath]);
        if (storageError) {
          console.error('Failed to remove cancelled applicant receipt from storage:', storageError);
        }
      }

      await addContact(
        student.lngStudentID,
        'Financial / QR Payment Notification',
        `Applicant withdrew pending Online QR Payment Receipt (${payment.strReferenceNo}) before Finance verification.`
      );

      const [assessment, paymentRows] = await Promise.all([
        recalculateStudentBalance(student.lngStudentID),
        query(
          supabase.from('tblPayments')
            .select('*')
            .eq('lngStudentID', student.lngStudentID)
            .order('lngPaymentID', { ascending: false })
        )
      ]);
      const payments = await withPaymentReceiptUrls(paymentRows);
      return sendJson(res, 200, {
        message: `Pending payment receipt (${payment.strReferenceNo}) has been undone.`,
        assessment,
        payments
      });
    }

    if (pathname === '/api/student/change-password' && req.method === 'POST') {
      const principal = await requirePrincipal(req);
      const rawBody = await parseBody(req);
      const ALLOWED_PW_KEYS = new Set(['studentId', 'password', 'confirmPassword', 'currentPassword']);
      const disallowedKeys = Object.keys(rawBody || {}).filter((k) => !ALLOWED_PW_KEYS.has(k));
      if (disallowedKeys.length > 0) {
        throw new HttpError(
          403,
          `Unauthorized profile modification rejected (${disallowedKeys.join(', ')}). Profile details are locked (read-only) for enrolled/returning students (FR-001).`
        );
      }
      const { studentId, password } = rawBody;
      if (principal.type !== 'student' || String(principal.student.lngStudentID) !== String(studentId)) {
        throw new HttpError(403, 'You can only change your own student account password.');
      }
      if (typeof password !== 'string' || password.length < 12) {
        throw new HttpError(400, 'Choose a new password with at least 12 characters.');
      }
      const { error: passwordError } = await supabase.auth.admin.updateUserById(principal.userId, { password });
      if (passwordError) throw new HttpError(400, 'Could not update the student password.');
      if (Number(principal.student.ysnMustChangePassword) !== 1) {
        await insertOne('tblAuditLog', {
          strActorName: `Student ${principal.student.strStudentNo}`,
          strAction: 'Student password changed',
          strAffectedTable: 'tblStudentInformation',
          strAffectedRecord: String(principal.student.lngStudentID),
          jsonNew: { passwordChanged: true }
        });
        return sendJson(res, 200, { message: 'Student password changed.', transitionCompleted: false });
      }
      const { error: transitionError } = await supabase.rpc('joi_complete_student_transition', {
        p_student_id: Number(studentId)
      });
      if (transitionError) throw transitionError;

      const application = await query(
        supabase.from('tblAdmissions').select('authApplicantUserID').eq('lngStudentID', Number(studentId)).maybeSingle()
      );
      if (application?.authApplicantUserID && application.authApplicantUserID !== principal.userId) {
        const { error: retireError } = await supabase.auth.admin.deleteUser(application.authApplicantUserID);
        if (retireError) {
          console.error('Failed to retire the completed applicant Auth account:', retireError);
          throw new HttpError(502, 'Your password was changed, but the previous applicant login could not be retired. Contact the Registrar.');
        }
      }
      return sendJson(res, 200, {
        message: 'Password changed and applicant credentials retired. Sign in with your Student ID and new password.',
        transitionCompleted: true
      });
    }

    if (pathname.startsWith('/api/student/dashboard/') && req.method === 'GET') {
      const studentId = pathname.split('/').pop();
      await requireStudent(req, studentId);
      const bundle = await getStudentFullBundle(studentId);
      if (!bundle) throw new HttpError(404, 'Student record not found.');
      return sendJson(res, 200, bundle);
    }

    if (pathname === '/api/student/payment-summary' && req.method === 'GET') {
      const principal = await requirePrincipal(req);
      if (principal.type !== 'student') throw new HttpError(403, 'Student access is required.');
      const student = await requireStudent(req, principal.student.lngStudentID);
      const [balanceRecord, payments] = await Promise.all([
        query(
          supabase.from('tblStudentInformation')
            .select('curOutstandingBalance')
            .eq('lngStudentID', student.lngStudentID)
            .single()
        ),
        query(
          supabase.from('tblPayments')
            .select('lngPaymentID,curAmount,strStatus,dteCreated,dteVerified,strRemarks')
            .eq('lngStudentID', student.lngStudentID)
            .order('lngPaymentID', { ascending: false })
        )
      ]);
      const verifiedPayments = payments
        .filter((payment) => payment.strStatus === 'Paid / Verified')
        .reduce((sum, payment) => sum + Number(payment.curAmount || 0), 0);
      return sendJson(res, 200, {
        balance: Number(balanceRecord.curOutstandingBalance || 0),
        verifiedPayments,
        payments
      });
    }

    if (pathname === '/api/curriculum' && req.method === 'GET') {
      return sendJson(res, 200, { curriculum: REGISTRATION_CURRICULUM });
    }

    if (pathname === '/api/registration-form' && req.method === 'GET') {
      const studentId = Number(parsedUrl.searchParams.get('studentId'));
      const formType = parsedUrl.searchParams.get('type');
      if (!Number.isSafeInteger(studentId) || studentId < 1) {
        throw new HttpError(400, 'A valid student ID is required.');
      }
      if (!['pre-registration', 'official-registration'].includes(formType)) {
        throw new HttpError(400, 'Choose a valid registration form type.');
      }

      const principal = await requirePrincipal(req);
      let student;
      let staffEmployee = null;
      if (principal.type === 'student') {
        student = await requireStudent(req, studentId);
      } else if (
        principal.type === 'staff'
        && ['REGISTRAR', 'DEAN', 'FACULTY'].includes(principal.role)
      ) {
        staffEmployee = principal.employee;
        student = await one('tblStudentInformation', 'lngStudentID', studentId);
      } else {
        throw new HttpError(403, 'Registration forms are available to the student, Registrar, Dean, and assigned Faculty.');
      }
      if (!student) throw new HttpError(404, 'Student record not found.');
      if (
        formType === 'pre-registration' &&
        !['Unofficially Enrolled', 'Officially Enrolled'].includes(student.strLifecycleStatus)
      ) {
        throw new HttpError(403, 'Pre-Registration Forms are not available for graduated, dropped, transferred, or inactive student accounts.');
      }
      if (
        principal.type === 'student' &&
        formType === 'pre-registration' &&
        student.strLifecycleStatus === 'Officially Enrolled'
      ) {
        throw new HttpError(403, 'Pre-Registration is locked once you are Officially Enrolled. Please use the Official Registration Form.');
      }
      if (formType === 'official-registration' && student.strLifecycleStatus !== 'Officially Enrolled') {
        throw new HttpError(403, 'The Official Registration Form is available only after Registrar approval of enrollment.');
      }

      const [links, loads] = await Promise.all([
        query(supabase.from('tblLINKStudent_Course').select('*').eq('lngStudentID', studentId)),
        query(
          supabase.from('tblStudentSubjectLoad')
            .select('*')
            .eq('lngStudentID', studentId)
            .eq('strTerm', student.strSemester)
            .order('lngLoadID', { ascending: true })
        )
      ]);
      const activeLoads = loads.filter((load) => load.strStatus !== 'Dropped');
      const sectionIds = [...new Set(activeLoads.map((load) => load.lngSectionID))];
      const sections = sectionIds.length
        ? await query(supabase.from('tblSubjectSections').select('*').in('lngSectionID', sectionIds))
        : [];
      const sectionById = indexBy(sections, 'lngSectionID');
      const course = links[0] ? await one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null;
      if (!course) throw new HttpError(409, 'A course must be assigned to this student before a registration form can be prepared.');
      if (!Number.isInteger(Number(student.intYearLevel)) || Number(student.intYearLevel) < 1 || Number(student.intYearLevel) > 4) {
        throw new HttpError(409, 'Registration forms support Year Levels 1 through 4 only.');
      }

      const parsedTerm = getRegistrationTerm(student.strSemester);
      if (!parsedTerm) {
        throw new HttpError(409, 'The student record must have a 1st or 2nd Semester term before a registration form can be prepared.');
      }
      const courseCode = String(course.strCourseCode || '').trim().toUpperCase();
      const curriculum = REGISTRATION_CURRICULUM[courseCode];
      const yearLevel = Number(student.intYearLevel);
      const termIndex = (yearLevel - 1) * 2 + parsedTerm.semesterNumber - 1;
      const curriculumTerm = curriculum?.terms?.[`${yearLevel}-${parsedTerm.semesterNumber}`];
      if (!curriculum || !curriculumTerm) {
        throw new HttpError(409, `No registration curriculum is available for ${courseCode}, Year ${yearLevel}, ${parsedTerm.term}.`);
      }

      if (staffEmployee && principal.role === 'FACULTY') {
        if (!sections.some((section) => Number(section.lngFacultyEmpID) === Number(staffEmployee.lngEmpID))) {
          throw new HttpError(403, 'Faculty may view or print forms only for students in their assigned sections.');
        }
      }
      if (staffEmployee && principal.role === 'DEAN') {
        if (Number(course.lngCollegeID) !== Number(staffEmployee.lngCollegeID)) {
          throw new HttpError(403, 'Deans may view or print forms only for students in their college.');
        }
      }

      const loadIds = activeLoads.map((load) => load.lngLoadID);
      const history = loadIds.length
        ? await query(
            supabase.from('tblEnrollmentHistory')
              .select('lngLoadID,lngActorEmpID,dtmChanged,strAction')
              .in('lngLoadID', loadIds)
              .order('dtmChanged', { ascending: true })
          )
        : [];
      const registeredById = new Map();
      for (const event of history) {
        if (event.strAction === 'Assigned' && event.lngActorEmpID) {
          registeredById.set(String(event.lngLoadID), event.lngActorEmpID);
        }
      }
      const employeeIds = [...new Set([
        ...sections.map((section) => section.lngFacultyEmpID),
        ...registeredById.values()
      ].filter(Boolean))];
      const [employees, payments, systemConfig] = await Promise.all([
        query(supabase.from('tblEmployees').select('lngEmpID,strEmpName,strAccess,lngCollegeID,ysnActive').order('lngEmpID', { ascending: true })),
        query(
          supabase.from('tblPayments').select('curAmount,strReferenceNo')
            .eq('lngStudentID', studentId)
            .eq('strStatus', 'Paid / Verified')
            .order('lngPaymentID', { ascending: false })
        ),
        getSystemConfig()
      ]);
      const employeeById = indexBy(employees, 'lngEmpID');
      const assignedSubjects = activeLoads.map((load) => {
        const section = sectionById.get(String(load.lngSectionID));
        if (!section) return null;
        return {
          loadId: load.lngLoadID,
          strSubjectCode: section.strSubjectCode,
          strSubjectTitle: section.strSubjectTitle,
          strSectionName: section.strSectionName,
          intLectureUnits: section.intLectureUnits === null || section.intLectureUnits === undefined ? '' : Number(section.intLectureUnits),
          intLabUnits: section.intLabUnits === null || section.intLabUnits === undefined ? '' : Number(section.intLabUnits),
          intUnits: Number(section.intUnits),
          intTuitionUnits: Number(section.intUnits),
          strProfessorName: employeeById.get(String(section.lngFacultyEmpID))?.strEmpName || '',
          strSchedule: section.strSchedule || '',
          strRegisteredBy: employeeById.get(String(registeredById.get(String(load.lngLoadID))))?.strEmpName || ''
        };
      }).filter(Boolean);
      const status = student.strRegistrationStatus === 'Irregular' || Number(student.ysnHasINC) === 1
        ? 'Irregular'
        : 'Regular';
      const normalizeTitle = (value) => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const sectionByTitle = new Map();
      for (const subject of assignedSubjects) {
        const key = normalizeTitle(subject.strSubjectTitle);
        if (key && !sectionByTitle.has(key)) sectionByTitle.set(key, subject);
      }

      const collegeFaculty = employees.filter(
        (emp) => isTeachingFacultyAccount(emp) && Number(emp.lngCollegeID) === Number(course.lngCollegeID)
      );
      const fallbackFaculty = collegeFaculty.length
        ? collegeFaculty
        : employees.filter((emp) => isTeachingFacultyAccount(emp));
      const registrarEmployee = employees.find((emp) => emp.strAccess === 'REGISTRAR' && emp.ysnActive !== 0);
      const defaultRegistrarName = registrarEmployee?.strEmpName || 'Maria Clara Santos';
      const defaultSectionCode = `${courseCode}-${yearLevel}A`;
      const nonConflictingSchedules = [
        'MWF 07:30 AM - 08:30 AM',
        'MWF 08:30 AM - 09:30 AM',
        'MWF 09:30 AM - 10:30 AM',
        'MWF 10:30 AM - 11:30 AM',
        'TTH 07:30 AM - 09:00 AM',
        'TTH 09:00 AM - 10:30 AM',
        'TTH 10:30 AM - 12:00 PM',
        'TTH 01:00 PM - 02:30 PM',
        'TTH 02:30 PM - 04:00 PM',
        'SAT 08:00 AM - 11:00 AM'
      ];
      const computeLecLabSplit = (title, units) => {
        const u = Number(units || 0);
        if (u <= 1) return { lec: u, lab: 0 };
        const t = String(title || '').toLowerCase();
        const isLabHeavy = /programming|lab|chemistry|physics|drawing|drafting|design|computer|hardware|network|microprocessor|embedded|electronics|circuit|robotics|culinary|baking|kitchen|nursing|anatomy|microbiology|hematology|pharmacology|forensic|photography|production|broadcast|media|internship|related learning|clinical|physical education|pe /i.test(t);
        if (!isLabHeavy) return { lec: u, lab: 0 };
        if (u >= 6) return { lec: 0, lab: u };
        if (u >= 4) return { lec: u - 1, lab: 1 };
        if (u === 3) return { lec: 2, lab: 1 };
        return { lec: 1, lab: 1 };
      };

      const subjects = curriculumTerm.subjects.map((subject, index) => {
        const assigned = sectionByTitle.get(normalizeTitle(subject.name));
        const split = computeLecLabSplit(subject.name, subject.units);
        const hasAssignedLecLab = assigned
          && assigned.intLectureUnits !== '' && assigned.intLectureUnits !== null && assigned.intLectureUnits !== undefined
          && assigned.intLabUnits !== '' && assigned.intLabUnits !== null && assigned.intLabUnits !== undefined
          && Number(assigned.intLectureUnits) + Number(assigned.intLabUnits) === Number(subject.units);
        const defaultProf = fallbackFaculty.length
          ? fallbackFaculty[index % fallbackFaculty.length].strEmpName
          : 'Faculty Assigned';
        return {
          ...assigned,
          strSubjectCode: assigned?.strSubjectCode || `${courseCode}-${yearLevel}${parsedTerm.semesterNumber}-${String(index + 1).padStart(2, '0')}`,
          strSubjectTitle: subject.name,
          strSectionName: assigned?.strSectionName || defaultSectionCode,
          intLectureUnits: hasAssignedLecLab ? Number(assigned.intLectureUnits) : split.lec,
          intLabUnits: hasAssignedLecLab ? Number(assigned.intLabUnits) : split.lab,
          intUnits: Number(subject.units),
          intTuitionUnits: Number(subject.units),
          strProfessorName: assigned?.strProfessorName || defaultProf,
          strSchedule: assigned?.strSchedule || nonConflictingSchedules[index % nonConflictingSchedules.length],
          strRegisteredBy: assigned?.strRegisteredBy || defaultRegistrarName
        };
      });

      const tuitionUnits = subjects.reduce((sum, subject) => sum + Number(subject.intTuitionUnits || 0), 0);
      const tuitionAmount = tuitionUnits * curriculum.rate;
      const othersAmount = curriculum.others[termIndex];
      const calculatedTotal = tuitionAmount + REGISTRATION_MISC_TOTAL + othersAmount;
      if (calculatedTotal !== curriculumTerm.total) {
        throw new HttpError(
          409,
          `Fee mismatch for ${courseCode}, Year ${yearLevel}, ${parsedTerm.term}: tuition + miscellaneous + other fees is ₱${calculatedTotal.toLocaleString('en-PH')}, but the supplied semester total is ₱${curriculumTerm.total.toLocaleString('en-PH')}.`
        );
      }

      // Itemize Others so Other Developmental Fees + Computer Hands On + Laboratory Fee + CWTS Fee === othersAmount
      const hasNstp = subjects.some((s) => /\bnstp\b/i.test(s.strSubjectTitle));
      const hasLab = subjects.some((s) => Number(s.intLabUnits || 0) > 0);
      const cwtsFee = hasNstp && othersAmount >= 500 ? 500 : 0;
      const afterCwts = othersAmount - cwtsFee;
      const compHandsOn = afterCwts >= 1000 ? Math.min(1200, Math.floor((afterCwts * 0.25) / 50) * 50) : 0;
      const afterComp = afterCwts - compHandsOn;
      const labFee = hasLab && afterComp >= 500 ? Math.floor((afterComp * 0.55) / 50) * 50 : 0;
      const otherDevFee = Math.max(0, afterComp - labFee);
      const itemizedOthers = [
        { label: 'Other Developmental Fees', amount: otherDevFee },
        { label: 'Computer Hands On', amount: compHandsOn },
        { label: 'Laboratory Fee', amount: labFee },
        ...(cwtsFee > 0 ? [{ label: 'CWTS Fee', amount: cwtsFee }] : [])
      ];

      const amountPaid = payments.reduce((sum, payment) => sum + Number(payment.curAmount || 0), 0);
      const latestVerifiedPayment = payments[0] || null;
      const balance = Math.max(0, curriculumTerm.total - amountPaid);
      const paymentMode = amountPaid >= curriculumTerm.total ? 'Full Payment' : 'Installment';
      const downpaymentOr = latestVerifiedPayment?.strReferenceNo || '—';
      const installmentBase = Number((curriculumTerm.total / 8).toFixed(2));
      const installments = [
        '1st Installment',
        '2nd Installment - Prelim',
        '3rd Installment',
        '4th Installment',
        '5th Installment - Midterm',
        '6th Installment',
        '7th Installment',
        '8th Installment - Finals'
      ].map((label, idx) => {
        const amount = idx === 7
          ? Number((curriculumTerm.total - installmentBase * 7).toFixed(2))
          : installmentBase;
        return { label, amount };
      });

      const sectionNames = [...new Set(subjects.map((subject) => subject.strSectionName).filter(Boolean))];
      const derivedGender = student.strGender || (student.strTitle === 'Ms.' ? 'Female' : (student.strTitle === 'Mr.' ? 'Male' : '—'));
      const isStudent = principal.type === 'student';

      return sendJson(res, 200, {
        formType,
        canPrint: !(isStudent && formType === 'official-registration'),
        student: {
          strStudentNo: student.strStudentNo,
          strFirstName: student.strFirstName,
          strMiddleName: student.strMiddleName,
          strLastName: student.strLastName,
          strRegistrationStatus: status,
          strGender: derivedGender,
          intAge: getStudentAge(student.dtmDOB),
          strSemester: student.strSemester,
          intYearLevel: yearLevel,
          strSection: sectionNames[0] || defaultSectionCode
        },
        course: course ? {
          strCourseCode: course.strCourseCode,
          strCourseDescription: course.strCourseDescription || '',
          durationNote: curriculum.durationNote || null
        } : null,
        registrationPeriodDays: Number(systemConfig.intPreRegistrationValidityDays || 7),
        fees: {
          ratePerUnit: curriculum.rate,
          tuitionUnits,
          tuitionAmount,
          miscellaneous: REGISTRATION_MISC_FEES.map(([label, amount]) => ({ label, amount })),
          miscellaneousTotal: REGISTRATION_MISC_TOTAL,
          otherFees: othersAmount,
          otherFeesBreakdown: itemizedOthers,
          semesterTotal: curriculumTerm.total,
          amountPaid,
          balance,
          paymentMode,
          downpaymentOr,
          installments
        },
        subjects
      });
    }

    if (pathname === '/api/student/enroll-subject' && req.method === 'POST') {
      throw new HttpError(403, 'Student self-enlistment is disabled. Contact the Registrar.');
    }

    if (pathname === '/api/student/drop-subject' && req.method === 'POST') {
      throw new HttpError(403, 'Student self-drops are disabled. Contact the Registrar.');
    }

    if (pathname === '/api/student/upload-document' && req.method === 'POST') {
      throw new HttpError(410, 'Filename-only document submissions are no longer supported. Upload the actual PDF, PNG, or JPG file.');
    }

    if (pathname.startsWith('/api/student/documents/') && req.method === 'POST') {
      const category = pathname.slice('/api/student/documents/'.length);
      if (!DOCUMENT_CATEGORIES.has(category)) throw new HttpError(400, 'Choose a supported admission document category.');
      const rawContentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const mimeType = rawContentType === 'image/jpg'
        ? 'image/jpeg'
        : (rawContentType === 'application/x-pdf' ? 'application/pdf' : rawContentType);
      const allowedRequestTypes = [...STUDENT_DOCUMENT_ALLOWED_MIME_TYPES, 'application/octet-stream', ''];
      if (!allowedRequestTypes.includes(mimeType)) {
        throw new HttpError(415, 'Admission documents must be uploaded as PDF, PNG, or JPG/JPEG files (max 20 MB).');
      }

      let principal;
      let student;
      const bearerHeader = String(req.headers.authorization || '');
      const bearerValue = bearerHeader.startsWith('Bearer ') ? bearerHeader.slice(7).trim() : '';
      const uploadPayload = verifyApplicantUploadToken(bearerValue);
      if (uploadPayload) {
        const uploadStudent = await one('tblStudentInformation', 'lngStudentID', uploadPayload.studentId);
        if (!uploadStudent || uploadStudent.strLifecycleStatus !== 'Pending Application') {
          throw new HttpError(403, 'Only active applicants can submit admission documents.');
        }
        student = uploadStudent;
        principal = { type: 'applicant', student: uploadStudent };
      } else {
        principal = await requirePrincipal(req);
        if (principal.type === 'applicant') {
          student = principal.student;
          if (student.strLifecycleStatus !== 'Pending Application') {
            throw new HttpError(403, 'Only active applicants can submit admission documents.');
          }
        } else if (principal.type === 'student') {
          student = await requireActiveStudent(req, principal.student.lngStudentID);
        } else {
          throw new HttpError(403, 'Only applicants and active students can submit admission documents.');
        }
      }
      const buffer = await readRawBody(req, MAX_STUDENT_DOCUMENT_BYTES);
      const isPdfSig = buffer.length >= 5 && buffer.subarray(0, 8192).indexOf(Buffer.from('%PDF-', 'ascii')) !== -1;
      const isPngSig = buffer.length >= 8
        && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
        && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
      const isJpegSig = buffer.length >= 3
        && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      let detectedMime = isPdfSig ? 'application/pdf' : (isPngSig ? 'image/png' : (isJpegSig ? 'image/jpeg' : null));
      if (!detectedMime && mimeType === 'application/pdf' && buffer.length >= 5) {
        detectedMime = 'application/pdf';
      }
      if (!detectedMime) {
        throw new HttpError(400, 'The selected file is not a valid PDF, PNG, or JPG/JPEG file.');
      }
      const effectiveMimeType = detectedMime;
      const storageExt = effectiveMimeType === 'application/pdf' ? 'pdf' : (effectiveMimeType === 'image/png' ? 'png' : 'jpg');
      let requestedFileName;
      try {
        requestedFileName = decodeURIComponent(String(req.headers['x-file-name'] || `document.${storageExt}`));
      } catch {
        throw new HttpError(400, 'The uploaded filename is invalid.');
      }
      const safeFileName = path.basename(requestedFileName.replace(/\\/g, '/'))
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .trim();
      const lowerSafeName = safeFileName.toLowerCase();
      const hasAllowedExt = lowerSafeName.endsWith('.pdf')
        || lowerSafeName.endsWith('.png')
        || lowerSafeName.endsWith('.jpg')
        || lowerSafeName.endsWith('.jpeg');
      if (!safeFileName || !hasAllowedExt) {
        throw new HttpError(400, 'Choose a PDF, PNG, or JPG/JPEG file.');
      }

      await ensureStudentDocumentBucket();
      const storagePath = `${student.lngStudentID}/${category}/${crypto.randomUUID()}.${storageExt}`;
      const { error: uploadError } = await supabase.storage
        .from(STUDENT_DOCUMENT_BUCKET)
        .upload(storagePath, buffer, {
          contentType: effectiveMimeType,
          cacheControl: '3600',
          upsert: false
        });
      if (uploadError) throw uploadError;

      let { data: documentId, error: documentError } = await supabase.rpc('joi_create_admission_document', {
        p_student_id: student.lngStudentID,
        p_category: category,
        p_file_name: safeFileName,
        p_storage_path: storagePath,
        p_file_size_bytes: buffer.length,
        p_mime_type: effectiveMimeType
      });
      if (documentError && effectiveMimeType !== 'application/pdf' && String(documentError.message || '').includes('PDF')) {
        try {
          const existingVersions = await query(
            supabase.from('tblAdmissionDocuments')
              .select('intSubmissionVersion')
              .eq('lngStudentID', student.lngStudentID)
              .eq('strDocumentCategory', category)
              .order('intSubmissionVersion', { ascending: false })
              .limit(1)
          );
          const nextVersion = Number(existingVersions?.[0]?.intSubmissionVersion || 0) + 1;
          const insertedDoc = await insertOne('tblAdmissionDocuments', {
            lngStudentID: student.lngStudentID,
            strDocType: DOCUMENT_CATEGORIES.get(category),
            strDocumentCategory: category,
            strFileName: safeFileName,
            strFileSize: `${Math.round(buffer.length / 1024)} KB`,
            strStoragePath: storagePath,
            intFileSizeBytes: buffer.length,
            strMimeType: effectiveMimeType,
            intSubmissionVersion: nextVersion,
            lngUploadedByStudentID: student.lngStudentID,
            strStatus: 'Pending',
            strRemarks: ''
          });
          documentId = insertedDoc.lngDocID;
          await insertOne('tblDocumentHistory', {
            lngDocID: documentId,
            strStatus: 'Pending',
            strRemarks: '',
            strStoragePath: storagePath,
            strFileName: safeFileName,
            intSubmissionVersion: nextVersion,
            strAction: 'Submitted'
          });
          await insertOne('tblAuditLog', {
            strActorName: 'Student',
            strAction: 'Admission document submitted',
            strAffectedTable: 'tblAdmissionDocuments',
            strAffectedRecord: String(documentId),
            jsonNew: { studentId: student.lngStudentID, category, version: nextVersion, status: 'Pending', mimeType: effectiveMimeType }
          });
          documentError = null;
        } catch (fallbackError) {
          documentError = fallbackError;
        }
      }
      if (documentError) {
        const { error: cleanupError } = await supabase.storage
          .from(STUDENT_DOCUMENT_BUCKET)
          .remove([storagePath]);
        if (cleanupError) console.error('Failed to clean up an orphaned admission document:', cleanupError);
        throw documentError;
      }
      const response = {
        message: `${DOCUMENT_CATEGORIES.get(category)} uploaded and queued for Registrar review.`,
        documentId
      };
      if (principal.type === 'student') {
        response.bundle = await getStudentFullBundle(student.lngStudentID);
      }
      return sendJson(res, 201, response);
    }

    if (pathname === '/api/student/submit-qr-payment' && req.method === 'POST') {
      const { studentId, amount, paymentMethod, receiptFileName, receiptDataUrl, referenceNo } = await parseBody(req);
      const principal = await requirePrincipal(req);
      if (
        !['student', 'applicant'].includes(principal.type) ||
        !principal.student ||
        (studentId !== undefined && studentId !== null && String(principal.student.lngStudentID) !== String(studentId))
      ) {
        throw new HttpError(403, 'You can only submit payments for your own account.');
      }
      const student = principal.student;
      if (!['Pending Application', 'Unofficially Enrolled', 'Officially Enrolled'].includes(student.strLifecycleStatus)) {
        throw new HttpError(403, 'This historical student account is read-only and cannot submit new payments.');
      }
      if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        throw new HttpError(400, 'Enter a valid payment amount.');
      }
      if (!PAYMENT_METHODS.has(paymentMethod)) {
        throw new HttpError(400, 'Select a supported QR Ph payment method.');
      }
      const sanitizedRef = String(referenceNo || '')
        .trim()
        .replace(/[^A-Za-z0-9-]/g, '')
        .slice(0, 64);
      if (sanitizedRef.length < 3) {
        throw new HttpError(400, 'Enter a valid Reference / Transaction Number (at least 3 alphanumeric or hyphen characters).');
      }
      const receipt = decodePaymentReceipt(receiptDataUrl, receiptFileName);
      const reference = sanitizedRef;
      const amountValue = Number(amount);
      const qrPayload = `JOI-ACADEMY|STU:${student.strStudentNo}|AMT:${amountValue.toFixed(2)}|REF:${reference}`;
      await ensurePaymentReceiptBucket();
      const receiptStoragePath = `${student.lngStudentID}/${reference}/${crypto.randomUUID()}-${receipt.safeFileName}`;
      const { error: uploadError } = await supabase.storage
        .from(PAYMENT_RECEIPT_BUCKET)
        .upload(receiptStoragePath, receipt.buffer, {
          contentType: receipt.contentType,
          upsert: false
        });
      if (uploadError) throw uploadError;

      try {
        await insertOne('tblPayments', {
          lngStudentID: student.lngStudentID,
          strReferenceNo: reference,
          strPaymentMethod: paymentMethod,
          curAmount: amountValue,
          strQRPayload: qrPayload,
          strReceiptFileName: receipt.safeFileName,
          strReceiptStoragePath: receiptStoragePath,
          strStatus: 'Pending Verification',
          strRemarks: 'Submitted via Student QR Payment Portal (FR-007)'
        });
      } catch (error) {
        const { error: cleanupError } = await supabase.storage
          .from(PAYMENT_RECEIPT_BUCKET)
          .remove([receiptStoragePath]);
        if (cleanupError) {
          console.error('Failed to remove receipt after payment record creation failed:', cleanupError);
        }
        throw error;
      }
      if (student.strEnrollmentStatus !== 'Officially Enrolled') {
        await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
          strEnrollmentStatus: 'Awaiting Payment Verification',
          dtmLastChanged: new Date().toISOString()
        });
      }
      await addContact(
        student.lngStudentID,
        'Financial / QR Payment Notification',
        `Submitted QR Payment Receipt (${reference}) for PHP ${amountValue.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. Queued for Finance verification.`
      );
      return sendJson(res, 201, {
        message: `QR Payment (${reference}) submitted! Finance will verify your receipt.`,
        bundle: await getStudentFullBundle(student.lngStudentID)
      });
    }

    if (pathname === '/api/student/cancel-qr-payment' && req.method === 'POST') {
      const { studentId, paymentId } = await parseBody(req);
      const student = await requireActiveStudent(req, studentId);
      const id = Number(paymentId);
      if (!Number.isSafeInteger(id) || id < 1) {
        throw new HttpError(400, 'A valid paymentId is required.');
      }
      const payment = await one('tblPayments', 'lngPaymentID', id);
      if (!payment || Number(payment.lngStudentID) !== Number(student.lngStudentID)) {
        throw new HttpError(404, 'Payment submission not found.');
      }
      const statusLower = String(payment.strStatus || '').trim().toLowerCase();
      if (statusLower.includes('paid') || statusLower.includes('verified') || statusLower.includes('approved')) {
        throw new HttpError(409, 'Verified payments cannot be cancelled or undone.');
      }
      if (!statusLower.includes('pending') && !statusLower.includes('for approval')) {
        throw new HttpError(409, 'Only pending (For Approval) payment submissions can be cancelled.');
      }

      const { error: deleteError } = await supabase
        .from('tblPayments')
        .delete()
        .eq('lngPaymentID', payment.lngPaymentID)
        .eq('lngStudentID', student.lngStudentID);
      if (deleteError) throw deleteError;

      if (payment.strReceiptStoragePath) {
        const { error: storageError } = await supabase.storage
          .from(PAYMENT_RECEIPT_BUCKET)
          .remove([payment.strReceiptStoragePath]);
        if (storageError) {
          console.error('Failed to remove cancelled receipt from storage:', storageError);
        }
      }

      await addContact(
        student.lngStudentID,
        'Financial / QR Payment Notification',
        `Student withdrew pending QR Payment Receipt (${payment.strReferenceNo}) before Finance verification.`
      );

      return sendJson(res, 200, {
        message: `Pending payment submission (${payment.strReferenceNo}) has been cancelled.`,
        bundle: await getStudentFullBundle(student.lngStudentID)
      });
    }

    if (pathname === '/api/student/inquiry' && req.method === 'POST') {
      const { studentId, category, message } = await parseBody(req);
      if (!studentId || !message) throw new HttpError(400, 'Please enter your inquiry or concern message.');
      const allowedInquiryOffices = new Set([
        'Registrar / Subject Loading',
        'Finance / QR Payment',
        'Dean / Academic Advising',
        'Admissions / Documents'
      ]);
      const normalizedCategory = String(category || '').trim();
      if (!allowedInquiryOffices.has(normalizedCategory)) {
        throw new HttpError(400, 'Please select a valid university office for your inquiry.');
      }
      await requireActiveStudent(req, studentId);
      await addContact(
        Number(studentId),
        'Student Portal Inquiry & Support',
        `[${normalizedCategory}] ${message}`
      );
      return sendJson(res, 201, {
        message: 'Your inquiry has been logged and routed to the appropriate office.',
        bundle: await getStudentFullBundle(studentId)
      });
    }

    if (pathname === '/api/staff/reply-inquiry' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR', 'FINANCE', 'DEAN']);
      const { contactId, reply, markDone = false } = await parseBody(req);
      const trimmedReply = String(reply || '').trim();
      if (!contactId || !trimmedReply) {
        throw new HttpError(400, 'Please enter a reply message.');
      }
      const parentContact = await one('tblContacts', 'lngContactID', Number(contactId));
      if (!parentContact) throw new HttpError(404, 'Student inquiry not found.');
      const contactTypes = await rows('tblContactType', 'lngContactTypeID');
      const typeName = contactTypes.find((t) => Number(t.lngContactTypeID) === Number(parentContact.lngContactTypeID))?.strContactType || '';
      const parsed = parseStudentInquiryEntry(parentContact, typeName);
      if (!parsed || parsed.kind !== 'inquiry') {
        throw new HttpError(400, 'The selected record is not a student inquiry.');
      }
      const allowedRoles = INQUIRY_OFFICE_ACCESS[parsed.office] || ['ADMIN', 'REGISTRAR'];
      if (!allowedRoles.includes(employee.strAccess)) {
        throw new HttpError(403, `Your office (${employee.strAccess}) cannot reply to inquiries routed to ${parsed.office}.`);
      }
      await addContact(
        Number(parentContact.lngStudentID),
        'Student Portal Inquiry & Support',
        `[Reply #${parentContact.lngContactID} | ${parsed.office}] ${trimmedReply}`,
        employee.lngEmpID
      );
      if (markDone) {
        await addContact(
          Number(parentContact.lngStudentID),
          'Student Portal Inquiry & Support',
          `[Status #${parentContact.lngContactID} | ${parsed.office} | Done] Inquiry marked as Done by ${employee.strEmpName || employee.strAccess}.`,
          employee.lngEmpID
        );
      }
      await insertOne('tblAuditLog', {
        lngActorEmpID: employee.lngEmpID,
        strActorName: employee.strEmpName || employee.strAccess,
        strAction: `Replied to student inquiry #${parentContact.lngContactID} (${parsed.office})${markDone ? ' and marked Done' : ''}`,
        strAffectedTable: 'tblContacts',
        strAffectedRecord: String(parentContact.lngContactID),
        jsonNew: { studentId: parentContact.lngStudentID, office: parsed.office, reply: trimmedReply, markDone: Boolean(markDone) }
      });
      return sendJson(res, 201, {
        message: markDone
          ? `Reply sent and inquiry #${parentContact.lngContactID} marked as Done.`
          : `Reply sent to student for inquiry #${parentContact.lngContactID}.`
      });
    }

    if (pathname === '/api/staff/update-inquiry-status' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR', 'FINANCE', 'DEAN']);
      const { contactId, status } = await parseBody(req);
      const normalizedStatus = String(status || '').trim().toLowerCase() === 'done'
        ? 'Done'
        : (String(status || '').trim().toLowerCase() === 'open' ? 'Open' : '');
      if (!contactId || !normalizedStatus) {
        throw new HttpError(400, 'Specify a valid inquiry ID and status (Done or Open).');
      }
      const parentContact = await one('tblContacts', 'lngContactID', Number(contactId));
      if (!parentContact) throw new HttpError(404, 'Student inquiry not found.');
      const contactTypes = await rows('tblContactType', 'lngContactTypeID');
      const typeName = contactTypes.find((t) => Number(t.lngContactTypeID) === Number(parentContact.lngContactTypeID))?.strContactType || '';
      const parsed = parseStudentInquiryEntry(parentContact, typeName);
      if (!parsed || parsed.kind !== 'inquiry') {
        throw new HttpError(400, 'The selected record is not a student inquiry.');
      }
      const allowedRoles = INQUIRY_OFFICE_ACCESS[parsed.office] || ['ADMIN', 'REGISTRAR'];
      if (!allowedRoles.includes(employee.strAccess)) {
        throw new HttpError(403, `Your office (${employee.strAccess}) cannot update inquiries routed to ${parsed.office}.`);
      }
      await addContact(
        Number(parentContact.lngStudentID),
        'Student Portal Inquiry & Support',
        `[Status #${parentContact.lngContactID} | ${parsed.office} | ${normalizedStatus}] Inquiry marked as ${normalizedStatus} by ${employee.strEmpName || employee.strAccess}.`,
        employee.lngEmpID
      );
      await insertOne('tblAuditLog', {
        lngActorEmpID: employee.lngEmpID,
        strActorName: employee.strEmpName || employee.strAccess,
        strAction: `Marked student inquiry #${parentContact.lngContactID} as ${normalizedStatus}`,
        strAffectedTable: 'tblContacts',
        strAffectedRecord: String(parentContact.lngContactID),
        jsonNew: { studentId: parentContact.lngStudentID, office: parsed.office, status: normalizedStatus }
      });
      return sendJson(res, 200, {
        message: `Inquiry #${parentContact.lngContactID} marked as ${normalizedStatus}.`,
        status: normalizedStatus
      });
    }

    if (pathname === '/api/payments/webhook' && req.method === 'POST') {
      const secret = process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET;
      if (!secret) throw new HttpError(503, 'Payment provider sandbox/configuration is incomplete. Set PAYMENT_PROVIDER_WEBHOOK_SECRET and configure the provider.');
      const body = await parseBody(req);
      const signature = String(req.headers['x-joi-signature'] || '');
      const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex');
      if (
        !signature ||
        signature.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
      ) {
        throw new HttpError(401, 'Invalid payment webhook signature.');
      }
      const reference = String(body.reference || body.referenceNo || '');
      const amount = Number(body.amount);
      if (!reference || !Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Invalid provider confirmation payload.');
      const payment = await query(
        supabase.from('tblPayments').select('*').eq('strReferenceNo', reference).maybeSingle()
      );
      if (!payment) throw new HttpError(404, 'Payment reference not found.');
      if (Number(payment.curAmount).toFixed(2) !== amount.toFixed(2)) {
        throw new HttpError(400, 'Confirmed amount does not match the transaction record.');
      }
      if (payment.strStatus !== 'Paid / Verified') {
        await updateOne('tblPayments', 'lngPaymentID', payment.lngPaymentID, {
          strStatus: 'Paid / Verified',
          strRemarks: 'Confirmed by authenticated payment-provider webhook.',
          dteVerified: new Date().toISOString()
        });
        await recalculateStudentBalance(payment.lngStudentID);
        await insertOne('tblAuditLog', {
          strActorName: 'Payment Provider Webhook',
          strAction: 'QR payment confirmed via webhook',
          strAffectedTable: 'tblPayments',
          strAffectedRecord: String(payment.lngPaymentID),
          jsonNew: { reference, amount, status: 'Paid / Verified' }
        });
        await tryAutoConfirmEnrollment(payment.lngStudentID, null, 'PAYMENT_WEBHOOK_VERIFICATION');
      }
      return sendJson(res, 200, { received: true, reference, duplicate: payment.strStatus === 'Paid / Verified' });
    }

    if (pathname === '/api/staff/overview' && req.method === 'GET') {
      const employee = await requireRole(req, VALID_STAFF_ROLES);
      const overview = overviewForStaffRole(await getStaffOverview(employee), employee);
      if (['ADMIN', 'REGISTRAR'].includes(employee.strAccess)) {
        const { data: lifecycleCounts, error } = await supabase.rpc('joi_registrar_lifecycle_counts');
        if (error) throw error;
        overview.lifecycleCounts = Object.fromEntries(
          lifecycleCounts.map((entry) => [entry.strLifecycleStatus, Number(entry.intCount)])
        );
      }
      return sendJson(res, 200, overview);
    }

    if (pathname === '/api/registrar/enlist-curriculum' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, yearLevel: reqYearLevel, semester: reqSemester } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      const links = await query(
        supabase.from('tblLINKStudent_Course').select('lngCourseID').eq('lngStudentID', student.lngStudentID).limit(1)
      );
      const course = links[0] ? await one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null;
      if (!course) throw new HttpError(409, 'Student has no assigned degree program.');
      const courseCode = String(course.strCourseCode || '').trim().toUpperCase();
      const curriculum = REGISTRATION_CURRICULUM[courseCode];
      if (!curriculum) throw new HttpError(404, `No curriculum mapping found for ${courseCode}.`);

      const yearLevel = Math.max(1, Math.min(4, Number(reqYearLevel || student.intYearLevel || 1)));
      const semesterStr = String(reqSemester || student.strSemester || '1st Semester AY 2026-2027').trim();
      const parsedTerm = getRegistrationTerm(semesterStr) || { semesterNumber: 1, term: '1st Semester' };
      const termKey = `${yearLevel}-${parsedTerm.semesterNumber}`;
      const curriculumTerm = curriculum.terms?.[termKey];
      if (!curriculumTerm) {
        throw new HttpError(404, `No curriculum term found for ${courseCode} Year ${yearLevel} Semester ${parsedTerm.semesterNumber}.`);
      }

      const [catalogRows, sectionRows, employeeRows, existingLoads] = await Promise.all([
        rows('tblSubjectCatalog', 'lngSubjectID'),
        rows('tblSubjectSections', 'lngSectionID'),
        rows('tblEmployees', 'lngEmpID'),
        query(
          supabase.from('tblStudentSubjectLoad')
            .select('*')
            .eq('lngStudentID', student.lngStudentID)
            .eq('strTerm', semesterStr)
        )
      ]);
      const catalogByCode = indexBy(catalogRows, 'strSubjectCode');
      const sectionByCode = new Map();
      for (const sec of sectionRows) {
        if (!isHistoricalArchiveSection(sec) && Number(sec.lngCourseID) === Number(course.lngCourseID)) {
          sectionByCode.set(String(sec.strSubjectCode).toUpperCase(), sec);
        }
      }
      const collegeFaculty = employeeRows.filter(
        (emp) => isTeachingFacultyAccount(emp) && Number(emp.lngCollegeID) === Number(course.lngCollegeID)
      );
      const existingSectionIds = new Set(existingLoads.map((l) => Number(l.lngSectionID)));

      let enlistedCount = 0;
      const enlistedSubjects = [];
      for (let idx = 0; idx < curriculumTerm.subjects.length; idx += 1) {
        const subj = curriculumTerm.subjects[idx];
        const subjectCode = `${courseCode}-${yearLevel}${parsedTerm.semesterNumber}-${String(idx + 1).padStart(2, '0')}`;
        let catalog = catalogByCode.get(subjectCode);
        if (!catalog) {
          catalog = await insertOne('tblSubjectCatalog', {
            lngCourseID: course.lngCourseID,
            strSubjectCode: subjectCode,
            strSubjectTitle: subj.name,
            intDefaultUnits: Number(subj.units),
            strPrerequisiteCode: 'NONE',
            ysnActive: 1
          });
          catalogByCode.set(subjectCode, catalog);
        }
        let section = sectionByCode.get(subjectCode.toUpperCase());
        if (!section) {
          const assignedFaculty = collegeFaculty.length ? collegeFaculty[idx % collegeFaculty.length] : null;
          const schedules = [
            'MWF 08:00 AM - 09:00 AM', 'MWF 09:00 AM - 10:00 AM', 'MWF 10:00 AM - 11:00 AM', 'MWF 01:00 PM - 02:00 PM',
            'TTH 08:00 AM - 09:30 AM', 'TTH 09:30 AM - 11:00 AM', 'TTH 01:00 PM - 02:30 PM', 'TTH 02:30 PM - 04:00 PM'
          ];
          section = await insertOne('tblSubjectSections', {
            lngSubjectID: catalog.lngSubjectID,
            lngCourseID: course.lngCourseID,
            strSubjectCode: subjectCode,
            strSubjectTitle: subj.name,
            intUnits: Number(subj.units),
            strSectionName: `${courseCode} ${yearLevel}-${parsedTerm.semesterNumber}A`,
            strSchedule: schedules[idx % schedules.length],
            strRoom: `Salcedo Hall ${yearLevel}0${(idx % 6) + 1}`,
            lngFacultyEmpID: assignedFaculty ? assignedFaculty.lngEmpID : null,
            strPrerequisiteCode: 'NONE',
            intMaxCapacity: 60,
            intEnrolledCount: 0,
            curPerUnitFee: Number(curriculum.rate || 1000),
            curLabFee: 0
          });
          sectionByCode.set(subjectCode.toUpperCase(), section);
        }
        enlistedSubjects.push({ code: subjectCode, name: subj.name, units: subj.units, sectionId: section.lngSectionID });
        if (!existingSectionIds.has(Number(section.lngSectionID))) {
          await insertOne('tblStudentSubjectLoad', {
            lngStudentID: student.lngStudentID,
            lngSectionID: section.lngSectionID,
            strTerm: semesterStr,
            strStatus: 'Enrolled',
            strGrade: 'In Progress',
            strGradeState: 'Draft',
            strGradeRemarks: ''
          });
          await updateOne('tblSubjectSections', 'lngSectionID', section.lngSectionID, {
            intEnrolledCount: Number(section.intEnrolledCount || 0) + 1
          });
          existingSectionIds.add(Number(section.lngSectionID));
          enlistedCount += 1;
        }
      }

      const assessment = await recalculateStudentBalance(student.lngStudentID);
      await insertOne('tblAuditLog', {
        lngActorEmpID: employee.lngEmpID,
        strActorName: employee.strEmpName,
        strAction: 'Auto-enlisted curriculum subjects',
        strAffectedTable: 'tblStudentSubjectLoad',
        strAffectedRecord: String(student.lngStudentID),
        jsonNew: { courseCode, yearLevel, semester: semesterStr, totalUnits: curriculumTerm.units, enlistedCount }
      });

      return sendJson(res, 200, {
        message: `Enlisted ${enlistedCount} curriculum subject(s) for ${student.strStudentNo} (${courseCode} Year ${yearLevel}, ${parsedTerm.term} — ${curriculumTerm.units} total units).`,
        totalUnits: curriculumTerm.units,
        enlistedCount,
        subjects: enlistedSubjects,
        assessment
      });
    }

    if (pathname === '/api/registrar/students/export' && req.method === 'GET') {
      await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const scope = String(parsedUrl.searchParams.get('scope') || 'filtered').toLowerCase();
      const status = String(parsedUrl.searchParams.get('status') || '').trim();
      const search = String(parsedUrl.searchParams.get('search') || '').trim().toLowerCase().slice(0, 100);
      const term = String(parsedUrl.searchParams.get('term') || '').trim().slice(0, 100);
      const parseOptionalId = (key) => {
        const raw = parsedUrl.searchParams.get(key);
        if (!raw) return null;
        const val = Number(raw);
        if (!Number.isSafeInteger(val) || val < 1) throw new HttpError(400, `Invalid ${key} filter.`);
        return val;
      };
      const collegeId = parseOptionalId('collegeId');
      const courseId = parseOptionalId('courseId');
      const yearLevel = parseOptionalId('yearLevel');
      const sectionId = parseOptionalId('sectionId');

      const [students, links, courses, colleges, admissions, loads] = await Promise.all([
        rows('tblStudentInformation', 'lngStudentID'),
        rows('tblLINKStudent_Course', 'lngLinkID'),
        rows('tblCourseList', 'lngCourseID'),
        rows('tblColleges', 'lngCollegeID'),
        rows('tblAdmissions', 'lngApplicationID'),
        rows('tblStudentSubjectLoad', 'lngLoadID')
      ]);

      const courseById = indexBy(courses, 'lngCourseID');
      const collegeById = indexBy(colleges, 'lngCollegeID');
      const linkByStudentId = new Map();
      for (const link of links) {
        if (!linkByStudentId.has(String(link.lngStudentID))) {
          linkByStudentId.set(String(link.lngStudentID), link);
        }
      }
      const admissionByStudentId = indexBy(admissions, 'lngStudentID');
      const loadsByStudentId = new Map();
      for (const load of loads) {
        const key = String(load.lngStudentID);
        if (!loadsByStudentId.has(key)) loadsByStudentId.set(key, []);
        loadsByStudentId.get(key).push(load);
      }

      const filtered = students.filter((student) => {
        if (scope === 'all') return true;
        if (status && LIFECYCLE_STATUSES.includes(status) && student.strLifecycleStatus !== status) {
          return false;
        }
        const link = linkByStudentId.get(String(student.lngStudentID));
        const course = link ? courseById.get(String(link.lngCourseID)) : null;
        const admission = admissionByStudentId.get(String(student.lngStudentID));
        const studentLoads = loadsByStudentId.get(String(student.lngStudentID)) || [];

        if (collegeId && Number(course?.lngCollegeID) !== collegeId) return false;
        if (courseId && Number(course?.lngCourseID) !== courseId) return false;
        if (yearLevel && Number(student.intYearLevel) !== yearLevel) return false;
        if (term && String(student.strSemester || '') !== term) return false;
        if (sectionId && !studentLoads.some((l) => Number(l.lngSectionID) === sectionId && l.strStatus !== 'Dropped')) {
          return false;
        }
        if (search) {
          const haystack = [
            student.strStudentNo,
            student.strUsername,
            student.strFirstName,
            student.strMiddleName,
            student.strLastName,
            `${student.strLastName}, ${student.strFirstName}`,
            student['hypE-mailAddress'],
            admission?.strApplicationReference
          ].filter(Boolean).join(' ').toLowerCase();
          if (!haystack.includes(search)) return false;
        }
        return true;
      });

      const csvCell = (value) => {
        const str = String(value ?? '');
        if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
        return str;
      };

      const headers = [
        'Student ID / Application Ref',
        'Full Name',
        'Email',
        'LRN',
        'College',
        'Degree Program',
        'Year Level & Semester',
        'Enrollment Status'
      ];

      const csvLines = [headers.map(csvCell).join(',')];
      for (const student of filtered) {
        const link = linkByStudentId.get(String(student.lngStudentID));
        const course = link ? courseById.get(String(link.lngCourseID)) : null;
        const college = course?.lngCollegeID ? collegeById.get(String(course.lngCollegeID)) : null;
        const admission = admissionByStudentId.get(String(student.lngStudentID));

        const idOrRef = student.strLifecycleStatus === 'Pending Application'
          ? (admission?.strApplicationReference || student.strStudentNo || '')
          : (student.strStudentNo || admission?.strApplicationReference || '');
        const fullName = `${student.strLastName || ''}, ${student.strFirstName || ''}${student.strMiddleName ? ` ${student.strMiddleName}` : ''}`.trim();
        const edu = student.jsonEducationalBg || {};
        const collegeLabel = college ? `${college.strCollegeCode} — ${college.strCollegeName}` : '';
        const programLabel = course ? `${course.strCourseCode} — ${course.strCourseDescription}` : '';
        const yearSem = `Year ${student.intYearLevel || 1}${student.strSemester ? ` — ${student.strSemester}` : ''}`;

        csvLines.push([
          idOrRef,
          fullName,
          student['hypE-mailAddress'] || '',
          edu.lrn || '',
          collegeLabel,
          programLabel,
          yearSem,
          student.strLifecycleStatus || student.strEnrollmentStatus || ''
        ].map(csvCell).join(','));
      }

      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const scopeSlug = scope === 'all'
        ? 'All'
        : (status ? status.replace(/[^a-zA-Z0-9]+/g, '_') : 'Filtered');
      const fileName = `JOI_Students_Export_${scopeSlug}_${stamp}.csv`;
      const csvBody = `\uFEFF${csvLines.join('\r\n')}\r\n`;

      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store'
      });
      return res.end(csvBody);
    }

    if (pathname === '/api/registrar/students' && req.method === 'GET') {
      await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const status = parsedUrl.searchParams.get('status') || '';
      if (!LIFECYCLE_STATUSES.includes(status)) throw new HttpError(400, 'Choose a valid student lifecycle status.');
      const positiveInteger = (key) => {
        const raw = parsedUrl.searchParams.get(key);
        if (!raw) return null;
        const value = Number(raw);
        if (!Number.isSafeInteger(value) || value < 1) throw new HttpError(400, `Invalid ${key} filter.`);
        return value;
      };
      const page = positiveInteger('page') || 1;
      const pageSize = Math.min(100, positiveInteger('pageSize') || 25);
      const search = String(parsedUrl.searchParams.get('search') || '').trim().slice(0, 100);
      const term = String(parsedUrl.searchParams.get('term') || '').trim().slice(0, 100);
      const { data, error } = await supabase.rpc('joi_registrar_student_page', {
        p_status: status,
        p_search: search,
        p_college_id: positiveInteger('collegeId'),
        p_course_id: positiveInteger('courseId'),
        p_year_level: positiveInteger('yearLevel'),
        p_term: term || null,
        p_section_id: positiveInteger('sectionId'),
        p_page: page,
        p_page_size: pageSize
      });
      if (error) throw error;
      const records = (data || []).map((entry) => ({
        student: entry.student,
        course: entry.course,
        application: entry.application,
        totalCount: Number(entry.total_count || 0)
      }));
      return sendJson(res, 200, {
        status,
        page,
        pageSize,
        totalCount: records[0]?.totalCount || 0,
        records: records.map(({ student, course, application }) => ({ student, course, application }))
      });
    }

    if (pathname === '/api/registrar/student-profile' && req.method === 'GET') {
      await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const studentId = Number(parsedUrl.searchParams.get('studentId'));
      if (!Number.isSafeInteger(studentId) || studentId < 1) throw new HttpError(400, 'A valid student ID is required.');
      const student = await one('tblStudentInformation', 'lngStudentID', studentId);
      if (!student) throw new HttpError(404, 'Student not found.');
      await recalculateStudentBalance(studentId);
      const [bundle, application, lifecycleHistory] = await Promise.all([
        getStudentFullBundle(studentId),
        query(supabase.from('tblAdmissions').select('*').eq('lngStudentID', studentId).maybeSingle()),
        query(
          supabase.from('tblStudentLifecycleHistory')
            .select('strFromStatus,strToStatus,strReason,dtmChanged,lngActorEmpID')
            .eq('lngStudentID', studentId)
            .order('dtmChanged', { ascending: false })
        )
      ]);
      const documentIds = bundle.documents.map((document) => document.lngDocID);
      const documentHistory = documentIds.length
        ? await query(
            supabase.from('tblDocumentHistory')
              .select('lngDocID,strStatus,strRemarks,strFileName,intSubmissionVersion,strAction,dtmChanged,lngActorEmpID')
              .in('lngDocID', documentIds)
              .order('dtmChanged', { ascending: false })
          )
        : [];
      const applicationEmailVerified = application
        ? await isApplicantEmailVerified(application, student.authUserId)
        : false;
      if (bundle?.application) {
        bundle.application.emailVerified = applicationEmailVerified;
      }
      return sendJson(res, 200, {
        bundle,
        application: application ? {
          lngApplicationID: application.lngApplicationID,
          strApplicationReference: application.strApplicationReference,
          strAdmissionStatus: application.strAdmissionStatus,
          strRegistrarRemarks: application.strRegistrarRemarks,
          jsonCorrectionRequirements: application.jsonCorrectionRequirements,
          emailVerified: applicationEmailVerified,
          emailVerifiedAt: application.email_verified_at || null,
          dtmSubmitted: application.dtmSubmitted,
          dtmReviewed: application.dtmReviewed
        } : null,
        requirements: await getEnrollmentRequirements(await one('tblStudentInformation', 'lngStudentID', studentId)),
        lifecycleHistory,
        documentHistory
      });
    }

    if (pathname === '/api/registrar/application-decision' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { applicationId, decision, remarks = '', corrections = [], temporaryPassword } = await parseBody(req);
      const application = await one('tblAdmissions', 'lngApplicationID', Number(applicationId));
      if (!application) throw new HttpError(404, 'Application not found.');
      const student = await one('tblStudentInformation', 'lngStudentID', application.lngStudentID);
      if (!student) throw new HttpError(404, 'Student record not found.');
      if (['Unofficially Enrolled', 'Officially Enrolled'].includes(student.strLifecycleStatus)) {
        throw new HttpError(409, `This student is already ${student.strLifecycleStatus} and does not require duplicate admission approval.`);
      }
      if (!['Pending', 'Correction Required'].includes(application.strAdmissionStatus)) {
        throw new HttpError(409, 'This application is no longer awaiting Registrar review.');
      }
      if (!['Pending Application', 'Returned for Correction'].includes(student.strLifecycleStatus)) {
        throw new HttpError(409, 'This record is no longer in the Pending Application lifecycle state.');
      }

      if (decision === 'approve') {
        const recipient = String(student['hypE-mailAddress'] || '').trim();
        if (!recipient) throw new HttpError(409, 'The applicant has no registered email address.');
        if (!isEmailConfigured()) {
          throw new HttpError(503, 'Email delivery is not configured. Set SMTP credentials or RESEND_API_KEY and EMAIL_FROM in .env before approving and provisioning credentials.');
        }
        const domain = String(process.env.AUTH_LOGIN_DOMAIN || 'student.joiacademy.edu.ph').trim().toLowerCase();
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new HttpError(500, 'AUTH_LOGIN_DOMAIN is not a valid email domain.');
        const authEmail = `student-${student.lngStudentID}@${domain}`;
        const initialPassword = typeof temporaryPassword === 'string' && temporaryPassword.trim()
          ? temporaryPassword.trim()
          : `${crypto.randomBytes(18).toString('base64url')}!A9`;
        if (initialPassword.length < 12) throw new HttpError(400, 'A temporary password must contain at least 12 characters.');

        const { data: officialAuth, error: createError } = await supabase.auth.admin.createUser({
          email: authEmail,
          password: initialPassword,
          email_confirm: true,
          user_metadata: {
            role: 'student',
            student_id: student.lngStudentID,
            contact_email: recipient
          }
        });
        if (createError || !officialAuth.user) {
          throw new HttpError(400, createError?.message || 'Could not provision the official student login.');
        }

        let officialStudentNo;
        let finalized = false;
        try {
          const { data: finalizedNo, error: finalizeError } = await supabase.rpc('joi_finalize_admission', {
            p_application_id: application.lngApplicationID,
            p_official_auth_user_id: officialAuth.user.id,
            p_auth_email: authEmail,
            p_actor_id: employee.lngEmpID
          });
          if (finalizeError) throw finalizeError;
          finalized = true;

          // Ensure official Student ID follows 8-digit YYYYXXXX format
          if (isStandardStudentNo(finalizedNo)) {
            officialStudentNo = String(finalizedNo).trim();
          } else if (isStandardStudentNo(student.strStudentNo)) {
            officialStudentNo = String(student.strStudentNo).trim();
            await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
              strStudentNo: officialStudentNo
            });
          } else {
            officialStudentNo = await generateNextStudentNo(new Date().getFullYear());
            await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
              strStudentNo: officialStudentNo
            });
          }
          await syncAuthUserStudentNoMetadata(officialAuth.user.id, officialStudentNo);

          if (String(remarks).trim()) {
            await updateOne('tblAdmissions', 'lngApplicationID', application.lngApplicationID, {
              strRegistrarRemarks: String(remarks).trim()
            });
          }

          const portalUrl = `${getRequestBaseUrl(req)}/?portal=student&studentNo=${encodeURIComponent(officialStudentNo)}`;
          const html = `<p>Hello ${escapeHtmlText(`${student.strFirstName} ${student.strLastName}`)},</p><p>Your application has been approved. Your Student ID is <strong>${escapeHtmlText(officialStudentNo)}</strong>.</p><p>Your temporary password is <strong>${escapeHtmlText(initialPassword)}</strong>. Sign in through Student Access using your Student ID and this password. You will be required to set a new password before accessing the Student Portal.</p><p>Your account is Unofficially Enrolled. Submit your admission documents and complete enrollment requirements in the Student Portal.</p><p style="margin:18px 0;"><a href="${escapeHtmlText(portalUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 22px;border-radius:6px;">Sign In to Student Portal</a></p><p style="font-size:12px;color:#475569;">Direct link: <a href="${escapeHtmlText(portalUrl)}">${escapeHtmlText(portalUrl)}</a></p>`;
          await sendEmail(recipient, 'JOI Academy admission approval and student credentials', html);
        } catch (error) {
          if (finalized) {
            const { error: rollbackError } = await supabase.rpc('joi_rollback_admission_provisioning', {
              p_application_id: application.lngApplicationID,
              p_actor_id: employee.lngEmpID
            });
            if (rollbackError) {
              console.error('Failed to roll back admission provisioning:', rollbackError);
              throw new HttpError(500, 'Credential delivery failed and admission provisioning could not be rolled back. Contact the System Administrator.');
            }
          }
          const { error: deleteError } = await supabase.auth.admin.deleteUser(officialAuth.user.id);
          if (deleteError) {
            console.error('Failed to clean up an incomplete official student Auth account:', deleteError);
            throw new HttpError(500, 'Admission credential delivery failed and the temporary Auth account could not be removed.');
          }
          throw error;
        }

        return sendJson(res, 200, {
          message: `Application approved. ${officialStudentNo} and temporary login credentials were emailed to the registered address.`,
          studentNo: officialStudentNo
        });
      }

      if (!['return', 'reject'].includes(decision)) throw new HttpError(400, 'Choose approve, return for correction, or reject.');
      if (decision === 'reject' && !String(remarks).trim()) throw new HttpError(400, 'Add a reason before rejecting this application.');
      if (decision === 'return' && (!Array.isArray(corrections) || corrections.length === 0)) {
        throw new HttpError(400, 'Add at least one correction requirement before returning this application.');
      }
      const { error } = await supabase.rpc('joi_review_application', {
        p_application_id: application.lngApplicationID,
        p_status: decision === 'return' ? 'Correction Required' : 'Rejected',
        p_remarks: String(remarks).trim(),
        p_corrections: decision === 'return' ? corrections.map((value) => String(value).trim()).filter(Boolean) : [],
        p_actor_id: employee.lngEmpID
      });
      if (error) throw error;
      return sendJson(res, 200, {
        message: decision === 'return' ? 'Application returned with correction requirements.' : 'Application rejected.'
      });
    }

    if (pathname === '/api/registrar/confirm-enrollment' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      if (student.strLifecycleStatus !== 'Unofficially Enrolled') {
        throw new HttpError(409, 'Only unofficially enrolled students can be confirmed.');
      }
      const confirmResult = await tryAutoConfirmEnrollment(
        student.lngStudentID,
        employee.lngEmpID,
        'REGISTRAR_ENROLLMENT_CONFIRMATION'
      );
      if (confirmResult.error) {
        throw new HttpError(500, confirmResult.error);
      }
      if (!confirmResult.transitioned && !confirmResult.alreadyOfficiallyEnrolled) {
        const missingList = Array.isArray(confirmResult.missing) && confirmResult.missing.length
          ? confirmResult.missing.join('; ')
          : 'Eligibility requirements not met';
        throw new HttpError(409, `Outstanding requirements: ${missingList}.`);
      }
      return sendJson(res, 200, { message: `${student.strFirstName} ${student.strLastName} is now Officially Enrolled.` });
    }

    if (pathname === '/api/registrar/set-lifecycle' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, status, reason } = await parseBody(req);
      const effectiveReason = String(reason || '').trim() || `Lifecycle updated to ${status} by Registrar`;
      const { error } = await supabase.rpc('joi_set_student_lifecycle', {
        p_student_id: Number(studentId),
        p_status: status,
        p_reason: effectiveReason,
        p_actor_id: employee.lngEmpID
      });
      if (error) throw error;
      if (HISTORICAL_LIFECYCLE_STATUSES.has(String(status || '').trim())) {
        await updateOne('tblStudentInformation', 'lngStudentID', Number(studentId), {
          strRegistrationStatus: null
        });
      }
      return sendJson(res, 200, { message: `Student lifecycle status changed to ${status}.` });
    }

    if (pathname === '/api/registrar/set-overload-override' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, approved, maxUnits, reason = '' } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      const isApproved = Boolean(approved);
      const parsedMax = isApproved ? Number(maxUnits || 30) : null;
      if (isApproved && (!Number.isInteger(parsedMax) || parsedMax < 24 || parsedMax > 33)) {
        throw new HttpError(400, 'Overload maximum units must be an integer between 24 and 33.');
      }
      await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
        ysnOverloadApproved: isApproved ? 1 : 0,
        intMaxUnitsOverride: parsedMax,
        dtmLastChanged: new Date().toISOString(),
        strUpdatedBy: `REGISTRAR_OVERLOAD_${employee.strEmpCode || employee.lngEmpID}`
      });
      await insertOne('tblAuditLog', {
        lngActorEmpID: employee.lngEmpID,
        strActorName: employee.strEmpName || 'Registrar',
        strAction: isApproved ? 'Registrar overload override granted (FR-004)' : 'Registrar overload override revoked (FR-004)',
        strAffectedTable: 'tblStudentInformation',
        strAffectedRecord: String(student.lngStudentID),
        jsonNew: { ysnOverloadApproved: isApproved ? 1 : 0, intMaxUnitsOverride: parsedMax, reason }
      });
      return sendJson(res, 200, {
        message: isApproved
          ? `Overload override granted for ${student.strFirstName} ${student.strLastName} (up to ${parsedMax} units).`
          : `Overload override revoked for ${student.strFirstName} ${student.strLastName} (restored to 24-unit cap).`,
        ysnOverloadApproved: isApproved ? 1 : 0,
        intMaxUnitsOverride: parsedMax
      });
    }

    if (pathname === '/api/registrar/document-preview' && req.method === 'GET') {
      await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const docId = Number(parsedUrl.searchParams.get('docId'));
      if (!Number.isSafeInteger(docId) || docId < 1) {
        throw new HttpError(400, 'A valid document ID is required.');
      }
      const document = await one('tblAdmissionDocuments', 'lngDocID', docId);
      if (!document) throw new HttpError(404, 'Document not found.');
      if (!document.strStoragePath) {
        throw new HttpError(409, 'This document record has no uploaded file.');
      }
      const { data, error } = await supabase.storage
        .from(STUDENT_DOCUMENT_BUCKET)
        .createSignedUrl(document.strStoragePath, 60 * 60);
      if (error) throw error;
      return sendJson(res, 200, {
        url: data.signedUrl,
        mimeType: document.strMimeType || null
      });
    }

    if (pathname === '/api/registrar/review-document' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { docId, status, remarks } = await parseBody(req);
      if (!['Approved', 'Rejected'].includes(status)) throw new HttpError(400, 'Invalid document review status.');
      const document = await one('tblAdmissionDocuments', 'lngDocID', Number(docId));
      if (!document) throw new HttpError(404, 'Document not found.');
      if (status === 'Rejected' && !String(remarks || '').trim()) {
        throw new HttpError(400, 'A rejection reason is required.');
      }
      if (!document.strStoragePath) {
        throw new HttpError(409, 'This legacy record has no stored file and cannot be reviewed as a submission.');
      }
      if (status === 'Rejected' && !isEmailConfigured()) {
        throw new HttpError(503, 'Email delivery is not configured. Set SMTP credentials or RESEND_API_KEY and EMAIL_FROM in .env before rejecting a document.');
      }
      const student = await one('tblStudentInformation', 'lngStudentID', document.lngStudentID);
      if (!student) throw new HttpError(404, 'Student record not found.');
      const { error: fileError } = await supabase.storage
        .from(STUDENT_DOCUMENT_BUCKET)
        .createSignedUrl(document.strStoragePath, 60);
      if (fileError) throw fileError;
      const { error: reviewError } = await supabase.rpc('joi_review_admission_document', {
        p_document_id: document.lngDocID,
        p_status: status,
        p_remarks: String(remarks || '').trim(),
        p_actor_id: employee.lngEmpID
      });
      if (reviewError) throw reviewError;

      let autoPromotion = { transitioned: false };
      if (status === 'Approved') {
        autoPromotion = await tryAutoPromoteApplicantToUnofficiallyEnrolled(student.lngStudentID, employee, req);
      }

      if (status === 'Rejected') {
        const name = `${student.strFirstName} ${student.strLastName}`;
        const portalUrl = `${getRequestBaseUrl(req)}/?portal=student${student.strStudentNo ? `&studentNo=${encodeURIComponent(student.strStudentNo)}` : ''}`;
        const html = `<p>Hello ${escapeHtmlText(name)},</p><p>Your ${escapeHtmlText(document.strDocType)} submission was rejected and needs to be resubmitted in the Student Portal.</p><p>Registrar remarks: ${escapeHtmlText(remarks)}</p><p>Application and enrollment status are unchanged by this document decision.</p><p style="margin:18px 0;"><a href="${escapeHtmlText(portalUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 22px;border-radius:6px;">Open Portal to Resubmit</a></p><p style="font-size:12px;color:#475569;">Direct link: <a href="${escapeHtmlText(portalUrl)}">${escapeHtmlText(portalUrl)}</a></p>`;
        try {
          await sendEmail(student['hypE-mailAddress'], 'JOI Academy document resubmission required', html);
        } catch (emailError) {
          throw new HttpError(emailError.status || 502, `Document status was saved, but the rejection email could not be delivered: ${emailError.message}`);
        }
      }
      return sendJson(res, 200, {
        message: autoPromotion.transitioned
          ? `Document marked as Approved. All required admission documents verified — ${student.strFirstName} ${student.strLastName} (${autoPromotion.studentNo}) is now Unofficially Enrolled.`
          : `Document marked as ${status}${status === 'Rejected' ? ' and the student was notified by email' : ''}.`,
        autoPromoted: Boolean(autoPromotion.transitioned),
        lifecycleStatus: autoPromotion.transitioned ? 'Unofficially Enrolled' : student.strLifecycleStatus,
        studentNo: autoPromotion.studentNo || student.strStudentNo
      });
    }

    if (pathname === '/api/registrar/dean-approval' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, releasePreReg, enrollmentStatus } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      if (student.strLifecycleStatus === 'Pending Application') {
        throw new HttpError(409, 'Initial admission approval is managed in the Pending Application workflow.');
      }
      const status = enrollmentStatus || (student.ysnHasINC ? 'Conditionally Enrolled (INC)' : 'Pre-Registered');
      if (!['Pre-Registered', 'Conditionally Enrolled (INC)', 'Awaiting Payment Verification'].includes(status)) {
        throw new HttpError(400, 'This action cannot change a student lifecycle status.');
      }
      await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
        ysnDeanPreRegReleased: releasePreReg ? 1 : 0,
        strEnrollmentStatus: status,
        dtmLastChanged: new Date().toISOString(),
        strUpdatedBy: employee.strAccess
      });
      await addContact(
        student.lngStudentID,
        'Academic Advising & INC Clearance',
        `Academic Approval & Pre-Registration Form ${releasePreReg ? 'RELEASED' : 'HELD'} by Office of the Registrar (${employee.strEmpName}). Enrollment Status: ${status}.`,
        employee.lngEmpID
      );
      return sendJson(res, 200, { message: `Updated Pre-Registration release status for ${student.strFirstName} ${student.strLastName}.` });
    }

    if (pathname === '/api/registrar/student-status' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const {
        studentId, enrollmentStatus, applicationStatus, yearLevel, hasINC, incSubject,
        registrationStatus, gender
      } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      if (applicationStatus) {
        throw new HttpError(400, 'Admission status must be managed in the application review workflow.');
      }
      const patch = {
        dtmLastChanged: new Date().toISOString(),
        strUpdatedBy: `${employee.strAccess}_${employee.strEmpCode || employee.lngEmpID}`
      };
      if (enrollmentStatus) {
        if (!['Pre-Registered', 'Conditionally Enrolled (INC)', 'Awaiting Payment Verification'].includes(enrollmentStatus)) {
          throw new HttpError(400, 'Use lifecycle management to change a student lifecycle status.');
        }
        patch.strEnrollmentStatus = enrollmentStatus;
      }
      if (yearLevel !== undefined && yearLevel !== '') patch.intYearLevel = Number(yearLevel);
      if (hasINC !== undefined) patch.ysnHasINC = Number(hasINC) ? 1 : 0;
      if (incSubject !== undefined) patch.strINCSubject = String(incSubject);
      if (registrationStatus !== undefined) {
        const normalizedStatus = String(registrationStatus || '').trim();
        if (normalizedStatus && !['Regular', 'Irregular'].includes(normalizedStatus)) {
          throw new HttpError(400, 'Registration status must be Regular or Irregular.');
        }
        patch.strRegistrationStatus = normalizedStatus || null;
      }
      if (gender !== undefined) patch.strGender = String(gender || '').trim() || null;

      await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, patch);
      await addContact(
        student.lngStudentID,
        'Academic Advising & INC Clearance',
        `Registrar (${employee.strEmpName}) updated academic/enrollment status to "${patch.strEnrollmentStatus || student.strEnrollmentStatus}".`,
        employee.lngEmpID
      );
      return sendJson(res, 200, { message: `Updated academic status for ${student.strFirstName} ${student.strLastName}.` });
    }

    if (pathname === '/api/registrar/course' && req.method === 'POST') {
      await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { courseId, courseCode, courseDescription, courseCost, durationYears, notes, collegeId } = await parseBody(req);
      if (!courseCode || !courseDescription) {
        throw new HttpError(400, 'Course code and description are required.');
      }
      if (collegeId) {
        const college = await one('tblColleges', 'lngCollegeID', Number(collegeId));
        if (!college || college.ysnActive !== 1) throw new HttpError(400, 'Select an active college.');
      }
      if (courseId) {
        const updated = await updateOne('tblCourseList', 'lngCourseID', Number(courseId), {
          lngCollegeID: collegeId ? Number(collegeId) : undefined,
          strCourseCode: String(courseCode).trim().toUpperCase(),
          strCourseDescription: String(courseDescription).trim(),
          curCourseCost: Number(courseCost || 42500),
          intCourseDurationYears: Number(durationYears || 4),
          memNotes: notes || ''
        });
        if (!updated) throw new HttpError(404, 'Course not found.');
        return sendJson(res, 200, { message: `Updated course ${updated.strCourseCode}.` });
      }
      if (!collegeId) throw new HttpError(400, 'Select the college responsible for this program.');
      const created = await insertOne('tblCourseList', {
        lngCollegeID: Number(collegeId),
        strCourseCode: String(courseCode).trim().toUpperCase(),
        strCourseDescription: String(courseDescription).trim(),
        curCourseCost: Number(courseCost || 42500),
        intCourseDurationYears: Number(durationYears || 4),
        memNotes: notes || ''
      });
      return sendJson(res, 201, { message: `Created course ${created.strCourseCode} — ${created.strCourseDescription}.` });
    }

    if (pathname === '/api/registrar/section' && req.method === 'POST') {
      await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const body = await parseBody(req);
      if (body.facultyEmpId !== undefined) {
        throw new HttpError(403, 'Faculty assignment is managed by the Dean.');
      }
      for (const [label, value] of [
        ['Lecture units', body.lectureUnits],
        ['Lab units', body.labUnits]
      ]) {
        if (value !== undefined && value !== null && (!Number.isInteger(Number(value)) || Number(value) < 0)) {
          throw new HttpError(400, `${label} must be a non-negative whole number or blank.`);
        }
      }
      if (body.sectionId) {
        const existing = await one('tblSubjectSections', 'lngSectionID', Number(body.sectionId));
        if (!existing) throw new HttpError(404, 'Section not found.');
        const patch = {
          lngCourseID: body.courseId ? Number(body.courseId) : existing.lngCourseID,
          strSubjectCode: body.subjectCode ? String(body.subjectCode).trim().toUpperCase() : existing.strSubjectCode,
          strSubjectTitle: body.subjectTitle ? String(body.subjectTitle).trim() : existing.strSubjectTitle,
          intUnits: body.units !== undefined ? Number(body.units) : existing.intUnits,
          strSectionName: body.sectionName !== undefined ? String(body.sectionName).trim() : existing.strSectionName,
          strSchedule: body.schedule !== undefined ? String(body.schedule).trim() : existing.strSchedule,
          strRoom: body.room !== undefined ? String(body.room).trim() : existing.strRoom,
          lngFacultyEmpID: existing.lngFacultyEmpID,
          strPrerequisiteCode: body.prerequisiteCode || 'NONE',
          intMaxCapacity: Number(body.maxCapacity || existing.intMaxCapacity || 35),
          curPerUnitFee: body.perUnitFee !== undefined ? Number(body.perUnitFee) : existing.curPerUnitFee,
          curLabFee: body.labFee !== undefined ? Number(body.labFee) : existing.curLabFee,
          intLectureUnits: body.lectureUnits !== undefined ? body.lectureUnits : existing.intLectureUnits,
          intLabUnits: body.labUnits !== undefined ? body.labUnits : existing.intLabUnits
        };
        if (
          patch.intLectureUnits !== null && patch.intLectureUnits !== undefined
          && patch.intLabUnits !== null && patch.intLabUnits !== undefined
          && Number(patch.intLectureUnits) + Number(patch.intLabUnits) !== Number(patch.intUnits)
        ) {
          throw new HttpError(400, 'Lecture plus lab units must equal the section credit units.');
        }
        const section = await updateOne('tblSubjectSections', 'lngSectionID', existing.lngSectionID, patch);
        return sendJson(res, 200, { message: `Updated section ${section.strSubjectCode} (${section.strSectionName}).` });
      }
      if (!body.subjectCode || !body.subjectTitle) throw new HttpError(400, 'Subject code and title are required.');
      if (!body.sectionName || !body.schedule || !body.room) {
        throw new HttpError(400, 'Section, schedule, and room must come from the Registrar before creating an offering.');
      }
      const lectureUnits = body.lectureUnits ?? null;
      const labUnits = body.labUnits ?? null;
      if (
        lectureUnits !== null && labUnits !== null
        && Number(lectureUnits) + Number(labUnits) !== Number(body.units || 3)
      ) {
        throw new HttpError(400, 'Lecture plus lab units must equal the section credit units.');
      }
      if (body.facultyEmpId) {
        const requestedFaculty = await one('tblEmployees', 'lngEmpID', Number(body.facultyEmpId));
        if (isAdminAccount(requestedFaculty)) {
          throw new HttpError(400, 'System Administrator accounts cannot be assigned to a college or teaching load.');
        }
        if (!requestedFaculty || !isTeachingFacultyAccount(requestedFaculty)) {
          throw new HttpError(400, 'Select an active Faculty account.');
        }
      }
      const config = await getSystemConfig();
      const section = await insertOne('tblSubjectSections', {
        lngCourseID: Number(body.courseId || 1),
        strSubjectCode: String(body.subjectCode).trim().toUpperCase(),
        strSubjectTitle: String(body.subjectTitle).trim(),
        intUnits: Number(body.units || 3),
        intLectureUnits: lectureUnits,
        intLabUnits: labUnits,
        strSectionName: String(body.sectionName).trim(),
        strSchedule: String(body.schedule).trim(),
        strRoom: String(body.room).trim(),
        lngFacultyEmpID: body.facultyEmpId ? Number(body.facultyEmpId) : null,
        strPrerequisiteCode: body.prerequisiteCode || 'NONE',
        intMaxCapacity: Number(body.maxCapacity || 35),
        intEnrolledCount: 0,
        curPerUnitFee: Number(body.perUnitFee || config.curDefaultPerUnitFee || 1850),
        curLabFee: Number(body.labFee || 0)
      });
      return sendJson(res, 201, { message: `Created new section offering ${section.strSubjectCode} (${section.strSectionName}).` });
    }

    if (pathname === '/api/registrar/assign-student-section' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, sectionId } = await parseBody(req);
      if (!studentId || !sectionId) {
        throw new HttpError(400, 'Both student and target section/block are required.');
      }
      const { error } = await supabase.rpc('joi_enroll_subject', {
        p_student_id: Number(studentId),
        p_section_id: Number(sectionId)
      });
      if (error) {
        const status = error.code === 'P0001' ? 409 : 400;
        throw new HttpError(status, error.message);
      }
      const [student, section] = await Promise.all([
        one('tblStudentInformation', 'lngStudentID', Number(studentId)),
        one('tblSubjectSections', 'lngSectionID', Number(sectionId))
      ]);
      const load = await query(
        supabase.from('tblStudentSubjectLoad')
          .select('lngLoadID')
          .eq('lngStudentID', Number(studentId))
          .eq('lngSectionID', Number(sectionId))
          .eq('strTerm', student.strSemester)
          .maybeSingle()
      );
      if (!load) throw new HttpError(500, 'The subject was assigned, but its registration record could not be found.');
      await insertOne('tblEnrollmentHistory', {
        lngLoadID: load.lngLoadID,
        lngStudentID: Number(studentId),
        lngSectionID: Number(sectionId),
        strAction: 'Assigned',
        strRemarks: 'Registrar assigned student to section.',
        lngActorEmpID: employee.lngEmpID
      });
      await addContact(
        Number(studentId),
        'Academic Advising & INC Clearance',
        `Registrar (${employee.strEmpName}) placed student into ${section.strSubjectCode} (${section.strSectionName}).`,
        employee.lngEmpID
      );
      return sendJson(res, 200, {
        message: `Placed ${student.strFirstName} ${student.strLastName} into ${section.strSubjectCode} (${section.strSectionName}).`
      });
    }

    if (pathname === '/api/registrar/transfer-student' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, fromLoadId, toSectionId } = await parseBody(req);
      if (!studentId || !fromLoadId || !toSectionId) {
        throw new HttpError(400, 'Student, current load entry, and destination section are required.');
      }
      const [student, load, toSection] = await Promise.all([
        one('tblStudentInformation', 'lngStudentID', Number(studentId)),
        one('tblStudentSubjectLoad', 'lngLoadID', Number(fromLoadId)),
        one('tblSubjectSections', 'lngSectionID', Number(toSectionId))
      ]);
      if (!student) throw new HttpError(404, 'Student not found.');
      if (!load || Number(load.lngStudentID) !== Number(studentId)) {
        throw new HttpError(404, 'Subject load entry not found for this student.');
      }
      if (!toSection) throw new HttpError(404, 'Destination section not found.');
      if (Number(load.lngSectionID) === Number(toSectionId)) {
        throw new HttpError(400, 'Student is already assigned to that section.');
      }
      if (Number(toSection.intEnrolledCount) >= Number(toSection.intMaxCapacity)) {
        throw new HttpError(409, `Destination section ${toSection.strSectionName} is already at full capacity.`);
      }

      const fromSection = await one('tblSubjectSections', 'lngSectionID', load.lngSectionID);
      const existingInTarget = await query(
        supabase.from('tblStudentSubjectLoad')
          .select('lngLoadID')
          .eq('lngStudentID', Number(studentId))
          .eq('lngSectionID', Number(toSectionId))
          .eq('strTerm', load.strTerm)
      );
      if (existingInTarget.length > 0) {
        throw new HttpError(409, 'Student is already enrolled in the destination section for this term.');
      }

      await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
        lngSectionID: Number(toSectionId),
        dteEncoded: new Date().toISOString()
      });
      if (fromSection) {
        await updateOne('tblSubjectSections', 'lngSectionID', fromSection.lngSectionID, {
          intEnrolledCount: Math.max(0, Number(fromSection.intEnrolledCount) - 1)
        });
      }
      await updateOne('tblSubjectSections', 'lngSectionID', toSection.lngSectionID, {
        intEnrolledCount: Number(toSection.intEnrolledCount) + 1
      });
      await recalculateStudentBalance(Number(studentId));
      await addContact(
        Number(studentId),
        'Academic Advising & INC Clearance',
        `Registrar (${employee.strEmpName}) transferred student from ${fromSection ? `${fromSection.strSubjectCode} (${fromSection.strSectionName})` : 'previous section'} to ${toSection.strSubjectCode} (${toSection.strSectionName}).`,
        employee.lngEmpID
      );
      return sendJson(res, 200, {
        message: `Transferred ${student.strFirstName} ${student.strLastName} to ${toSection.strSubjectCode} (${toSection.strSectionName}).`
      });
    }

    if (pathname === '/api/finance/verify-payment' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FINANCE']);
      const { paymentId, studentId, status, remarks } = await parseBody(req);
      if (!['Paid / Verified', 'Pending Verification', 'Failed / Rejected'].includes(status)) {
        throw new HttpError(400, 'Invalid payment status. Choose Paid, Pending, or Failed.');
      }
      let payment = paymentId ? await one('tblPayments', 'lngPaymentID', Number(paymentId)) : null;
      if (!payment && studentId) {
        const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
        if (!student) throw new HttpError(404, 'Student not found.');
        const existingPayments = await query(
          supabase.from('tblPayments')
            .select('*')
            .eq('lngStudentID', student.lngStudentID)
            .order('lngPaymentID', { ascending: false })
            .limit(1)
        );
        payment = existingPayments?.[0] || null;
        if (!payment) {
          const amount = Math.max(1, Number(student.curOutstandingBalance || 29050));
          const reference = `JOI-FIN-${new Date().getFullYear()}-${crypto.randomInt(10000, 100000)}`;
          payment = await insertOne('tblPayments', {
            lngStudentID: student.lngStudentID,
            strReferenceNo: reference,
            strPaymentMethod: 'Finance Payment Verification',
            curAmount: amount,
            strQRPayload: `FINANCE-STATUS-${reference}`,
            strReceiptFileName: '',
            strReceiptStoragePath: null,
            strStatus: status,
            lngVerifiedByEmpID: status === 'Pending Verification' ? null : employee.lngEmpID,
            strRemarks: remarks || `Marked ${status} by Finance`,
            dteVerified: status === 'Pending Verification' ? null : new Date().toISOString()
          });
        }
      }
      if (!payment) throw new HttpError(404, 'Payment record not found.');
      await updateOne('tblPayments', 'lngPaymentID', payment.lngPaymentID, {
        strStatus: status,
        strRemarks: remarks !== undefined && remarks !== ''
          ? remarks
          : (status === 'Pending Verification' ? 'Returned to Pending Verification by Finance' : `Marked ${status} by Finance`),
        lngVerifiedByEmpID: status === 'Pending Verification' ? null : employee.lngEmpID,
        dteVerified: status === 'Pending Verification' ? null : new Date().toISOString()
      });
      const assessment = await recalculateStudentBalance(payment.lngStudentID);
      const stuRow = await one('tblStudentInformation', 'lngStudentID', payment.lngStudentID);
      if (stuRow && stuRow.strLifecycleStatus !== 'Officially Enrolled') {
        if (status === 'Paid / Verified') {
          await updateOne('tblStudentInformation', 'lngStudentID', payment.lngStudentID, {
            strEnrollmentStatus: Number(assessment?.balance ?? 0) <= 0 ? 'Paid / Cleared' : 'Partial Payment'
          });
        } else if (status === 'Pending Verification') {
          await updateOne('tblStudentInformation', 'lngStudentID', payment.lngStudentID, {
            strEnrollmentStatus: Number(assessment?.balance ?? 0) <= 0 ? 'Paid / Cleared' : 'QR Pending Verification'
          });
        } else if (status === 'Failed / Rejected') {
          await updateOne('tblStudentInformation', 'lngStudentID', payment.lngStudentID, {
            strEnrollmentStatus: Number(assessment?.balance ?? 0) <= 0 ? 'Paid / Cleared' : 'Payment Failed / Retry'
          });
        }
      }
      let autoEnrollment = null;
      if (status === 'Paid / Verified') {
        const studentRecord = await one('tblStudentInformation', 'lngStudentID', payment.lngStudentID);
        const studentLoads = await query(
          supabase.from('tblStudentSubjectLoad')
            .select('lngLoadID,strStatus,strTerm')
            .eq('lngStudentID', payment.lngStudentID)
        );
        for (const load of studentLoads) {
          const loadStatusLower = String(load.strStatus || '').trim().toLowerCase();
          if (INACTIVE_CLASS_LOAD_STATUSES.has(loadStatusLower)) continue;
          if (studentRecord?.strSemester && load.strTerm && load.strTerm !== studentRecord.strSemester) continue;
          await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
            strStatus: load.strStatus.startsWith('Conditional') ? 'Conditional (INC Grace Period)' : 'Enrolled'
          });
        }
        autoEnrollment = await tryAutoConfirmEnrollment(
          payment.lngStudentID,
          employee.lngEmpID,
          'FINANCE_PAYMENT_VERIFICATION'
        );
      }
      await addContact(
        payment.lngStudentID,
        'Financial / QR Payment Notification',
        `QR Payment ${payment.strReferenceNo} (PHP ${Number(payment.curAmount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}) marked ${status} by Finance.${autoEnrollment?.transitioned ? ' Student status automatically tagged Officially Enrolled (FR-008).' : ''} ${remarks || ''}`,
        employee.lngEmpID
      );
      return sendJson(res, 200, {
        message: status === 'Paid / Verified'
          ? (autoEnrollment?.transitioned
            ? 'QR payment verified and student automatically tagged Officially Enrolled (FR-008).'
            : 'QR payment marked Paid. Balance and Student Enrollment Tag updated.')
          : (status === 'Pending Verification'
            ? 'QR payment marked Pending Verification.'
            : 'QR payment marked Failed so the student can retry.'),
        balance: assessment?.balance ?? null,
        autoEnrolled: Boolean(autoEnrollment?.transitioned),
        autoEnrollment
      });
    }

    if (pathname === '/api/finance/settle-onsite' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FINANCE']);
      const { studentId, amount, paymentMethod = 'On-Site Cashier Settlement', remarks = '' } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      const settleAmount = Number(amount || student.curOutstandingBalance || 0);
      if (!Number.isFinite(settleAmount) || settleAmount <= 0) {
        throw new HttpError(400, 'Enter a valid positive settlement amount.');
      }
      const reference = `JOI-CSH-${new Date().getFullYear()}-${crypto.randomInt(10000, 100000)}`;
      const nowIso = new Date().toISOString();
      await insertOne('tblPayments', {
        lngStudentID: student.lngStudentID,
        strReferenceNo: reference,
        strPaymentMethod: paymentMethod,
        curAmount: settleAmount,
        strQRPayload: `ONSITE-CASHIER-${reference}`,
        strReceiptFileName: '',
        strReceiptStoragePath: null,
        strStatus: 'Paid / Verified',
        lngVerifiedByEmpID: employee.lngEmpID,
        strRemarks: remarks || `On-site Cashier settlement recorded by ${employee.strEmpName}`,
        dteVerified: nowIso
      });
      const assessment = await recalculateStudentBalance(student.lngStudentID);
      if (student.strLifecycleStatus !== 'Officially Enrolled') {
        await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
          strEnrollmentStatus: Number(assessment?.balance ?? 0) <= 0 ? 'Paid / Cleared' : 'Partial Payment'
        });
      }
      const autoEnrollment = await tryAutoConfirmEnrollment(
        student.lngStudentID,
        employee.lngEmpID,
        'FINANCE_ONSITE_SETTLEMENT'
      );
      await addContact(
        student.lngStudentID,
        'Financial / QR Payment Notification',
        `On-site Cashier settlement ${reference} for PHP ${settleAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} recorded by ${employee.strEmpName}.${autoEnrollment?.transitioned ? ' Student status automatically tagged Officially Enrolled (FR-008).' : ''}`,
        employee.lngEmpID
      );
      return sendJson(res, 201, {
        message: autoEnrollment?.transitioned
          ? `On-site settlement ${reference} recorded and student automatically tagged Officially Enrolled (FR-008).`
          : `On-site settlement ${reference} (PHP ${settleAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}) recorded.`,
        reference,
        balance: assessment?.balance ?? 0,
        autoEnrolled: Boolean(autoEnrollment?.transitioned),
        autoEnrollment
      });
    }

    if (pathname === '/api/finance/review-promissory-note' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FINANCE']);
      const { noteId, status, remarks = '' } = await parseBody(req);
      if (!['Approved', 'Rejected'].includes(status)) throw new HttpError(400, 'Invalid promissory-note status.');
      const note = await one('tblPromissoryNotes', 'lngNoteID', Number(noteId));
      if (!note) throw new HttpError(404, 'Promissory Note application not found.');
      await updateOne('tblPromissoryNotes', 'lngNoteID', note.lngNoteID, {
        strStatus: status,
        strAgreementTerms: `${note.strAgreementTerms}${remarks ? ` | Finance remarks: ${remarks}` : ''}`,
        lngLoggedByEmpID: employee.lngEmpID
      });
      let autoEnrollment = null;
      if (status === 'Approved') {
        const stuRow = await one('tblStudentInformation', 'lngStudentID', note.lngStudentID);
        if (stuRow && stuRow.strLifecycleStatus !== 'Officially Enrolled') {
          await updateOne('tblStudentInformation', 'lngStudentID', note.lngStudentID, {
            strEnrollmentStatus: 'Promissory Note Approved'
          });
        }
        autoEnrollment = await tryAutoConfirmEnrollment(
          note.lngStudentID,
          employee.lngEmpID,
          'FINANCE_PROMISSORY_APPROVAL'
        );
      }
      await addContact(
        note.lngStudentID,
        'Promissory Note Agreement (FR-005)',
        `Promissory Note ${note.strNoteReferenceNo} marked ${status} by Finance.${autoEnrollment?.transitioned ? ' Student status automatically tagged Officially Enrolled (FR-008).' : ''}${remarks ? ` Remarks: ${remarks}` : ''}`,
        employee.lngEmpID
      );
      return sendJson(res, 200, {
        message: autoEnrollment?.transitioned
          ? `Promissory Note ${note.strNoteReferenceNo} approved and student automatically tagged Officially Enrolled (FR-008).`
          : `Promissory Note ${note.strNoteReferenceNo} marked ${status}.`,
        autoEnrolled: Boolean(autoEnrollment?.transitioned),
        autoEnrollment
      });
    }

    if (pathname === '/api/finance/reconcile-pending-qr' && req.method === 'POST') {
      await requireRole(req, ['ADMIN', 'FINANCE']);
      const summary = await reconcilePendingQrPayments();
      return sendJson(res, 200, {
        message: `Pending QR reconciliation checked ${summary.checked} transaction(s); ${summary.reconciled} synchronized.`,
        ...summary
      });
    }

    if (pathname === '/api/class-list' && req.method === 'GET') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR', 'DEAN', 'FACULTY']);
      const sectionId = Number(parsedUrl.searchParams.get('sectionId'));
      if (!Number.isSafeInteger(sectionId) || sectionId < 1) {
        throw new HttpError(400, 'A valid sectionId query parameter is required.');
      }

      const section = await one('tblSubjectSections', 'lngSectionID', sectionId);
      if (!section) throw new HttpError(404, 'Subject section not found.');

      const [course, professor] = await Promise.all([
        one('tblCourseList', 'lngCourseID', section.lngCourseID),
        section.lngFacultyEmpID
          ? one('tblEmployees', 'lngEmpID', section.lngFacultyEmpID)
          : Promise.resolve(null)
      ]);

      if (employee.strAccess === 'FACULTY') {
        if (Number(section.lngFacultyEmpID) !== Number(employee.lngEmpID)) {
          throw new HttpError(403, 'Faculty can only view Master Class Lists for their assigned sections.');
        }
        if (employee.lngCollegeID && Number(course?.lngCollegeID) !== Number(employee.lngCollegeID)) {
          throw new HttpError(403, 'This section is outside your assigned college.');
        }
      } else if (employee.strAccess === 'DEAN') {
        if (!employee.lngCollegeID) {
          throw new HttpError(403, 'This Dean account is not assigned to a college.');
        }
        if (Number(course?.lngCollegeID) !== Number(employee.lngCollegeID)) {
          throw new HttpError(403, 'Deans can only view Master Class Lists for sections in their college.');
        }
      }

      const college = course?.lngCollegeID
        ? await one('tblColleges', 'lngCollegeID', course.lngCollegeID)
        : null;

      const rawLoads = await query(
        supabase.from('tblStudentSubjectLoad')
          .select('*')
          .eq('lngSectionID', sectionId)
          .order('lngLoadID', { ascending: true })
      );

      const activeLoadsByStudent = new Map();
      for (const load of rawLoads) {
        const loadStatus = String(load.strStatus || 'Enrolled').trim().toLowerCase();
        if (INACTIVE_CLASS_LOAD_STATUSES.has(loadStatus)) continue;
        if (String(load.strGradeRemarks || '').toLowerCase().includes('historical graduated')) continue;
        activeLoadsByStudent.set(String(load.lngStudentID), load);
      }

      const studentIds = [...activeLoadsByStudent.keys()].map(Number);
      const studentRows = studentIds.length > 0
        ? await query(
            supabase.from('tblStudentInformation')
              .select('*')
              .in('lngStudentID', studentIds)
          )
        : [];

      const normalizeGender = (stu) => {
        const raw = String(stu?.strGender || '').trim().toUpperCase();
        if (raw === 'MALE' || raw === 'M') return 'MALE';
        if (raw === 'FEMALE' || raw === 'F') return 'FEMALE';
        const title = String(stu?.strTitle || '').trim().toUpperCase();
        if (title === 'MR.' || title === 'MR') return 'MALE';
        if (title === 'MS.' || title === 'MS' || title === 'MRS.' || title === 'MRS' || title === 'MISS') return 'FEMALE';
        return 'UNSPECIFIED';
      };

      const formatUpperName = (stu) => {
        const last = String(stu?.strLastName || '').trim();
        const first = String(stu?.strFirstName || '').trim();
        const middle = String(stu?.strMiddleName || '').trim();
        const given = [first, middle].filter(Boolean).join(' ');
        return `${last}${given ? `, ${given}` : ''}`.toUpperCase();
      };

      const compareStudents = (a, b) => {
        const lastCmp = String(a.strLastName || '').trim().localeCompare(String(b.strLastName || '').trim(), 'en', { sensitivity: 'base' });
        if (lastCmp !== 0) return lastCmp;
        const firstCmp = String(a.strFirstName || '').trim().localeCompare(String(b.strFirstName || '').trim(), 'en', { sensitivity: 'base' });
        if (firstCmp !== 0) return firstCmp;
        const midCmp = String(a.strMiddleName || '').trim().localeCompare(String(b.strMiddleName || '').trim(), 'en', { sensitivity: 'base' });
        if (midCmp !== 0) return midCmp;
        return String(a.strStudentNo || '').localeCompare(String(b.strStudentNo || ''), 'en', { sensitivity: 'base' });
      };

      const enrolledStudents = studentRows
        .filter((stu) => isActiveClassRosterLoad(activeLoadsByStudent.get(String(stu.lngStudentID)), stu))
        .map((stu) => {
          const load = activeLoadsByStudent.get(String(stu.lngStudentID));
          const genderGroup = normalizeGender(stu);
          return {
            lngStudentID: stu.lngStudentID,
            lngLoadID: load?.lngLoadID || null,
            strStudentNo: stu.strStudentNo || '',
            strFirstName: stu.strFirstName || '',
            strMiddleName: stu.strMiddleName || '',
            strLastName: stu.strLastName || '',
            formattedName: formatUpperName(stu),
            strGender: genderGroup,
            strEnrollmentStatus: stu.strEnrollmentStatus || '',
            strLifecycleStatus: stu.strLifecycleStatus || '',
            strTerm: load?.strTerm || ''
          };
        });

      const male = enrolledStudents.filter((s) => s.strGender === 'MALE').sort(compareStudents);
      const female = enrolledStudents.filter((s) => s.strGender === 'FEMALE').sort(compareStudents);
      const unspecified = enrolledStudents.filter((s) => s.strGender === 'UNSPECIFIED').sort(compareStudents);

      let counter = 1;
      const numberGroup = (group) => group.map((stu) => ({ ...stu, rowNumber: counter++ }));
      const numberedMale = numberGroup(male);
      const numberedFemale = numberGroup(female);
      const numberedUnspecified = numberGroup(unspecified);
      const allStudents = [...numberedMale, ...numberedFemale, ...numberedUnspecified];
      const term = allStudents.find((s) => s.strTerm)?.strTerm
        || rawLoads.find((l) => l.strTerm)?.strTerm
        || '1st Semester AY 2026-2027';

      return sendJson(res, 200, {
        section: {
          lngSectionID: section.lngSectionID,
          lngCourseID: section.lngCourseID,
          strSubjectCode: section.strSubjectCode,
          strSubjectTitle: section.strSubjectTitle,
          strSectionName: section.strSectionName,
          strSchedule: section.strSchedule,
          strRoom: section.strRoom,
          intUnits: section.intUnits,
          intMaxCapacity: section.intMaxCapacity,
          strCourseCode: course?.strCourseCode || '',
          strCourseDescription: course?.strCourseDescription || '',
          strCollegeName: college?.strCollegeName || '',
          strProfessorName: professor?.strEmpName || 'TBA',
          strTerm: term
        },
        counts: {
          total: allStudents.length,
          male: numberedMale.length,
          female: numberedFemale.length,
          unspecified: numberedUnspecified.length
        },
        groups: {
          male: numberedMale,
          female: numberedFemale,
          unspecified: numberedUnspecified
        },
        students: allStudents
      });
    }

    if (pathname === '/api/faculty/encode-grade' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FACULTY']);
      const { loadId, grade, action = 'draft', remarks = '' } = await parseBody(req);
      const normalizedGrade = String(grade || '').trim();
      if (!normalizedGrade) throw new HttpError(400, 'A grade is required.');
      const ALLOWED_GRADES = new Set(['1.00', '1.25', '1.50', '1.75', '2.00', '2.25', '2.50', '2.75', '3.00', '5.00', 'INC', 'OW', 'UW', 'DRP', 'In Progress']);
      if (!ALLOWED_GRADES.has(normalizedGrade)) {
        throw new HttpError(400, `Invalid grade "${normalizedGrade}". Allowed grades: 1.00, 1.25, 1.50, 1.75, 2.00, 3.00, 5.00, INC.`);
      }
      if (!['draft', 'submit'].includes(action)) throw new HttpError(400, 'Invalid grade action.');
      const load = await one('tblStudentSubjectLoad', 'lngLoadID', Number(loadId));
      if (!load) throw new HttpError(404, 'Subject load entry not found.');
      const section = await one('tblSubjectSections', 'lngSectionID', load.lngSectionID);
      if (employee.strAccess !== 'ADMIN' && Number(section.lngFacultyEmpID) !== Number(employee.lngEmpID)) {
        throw new HttpError(403, 'Faculty can only encode grades for their assigned sections.');
      }
      if (action === 'submit') {
        if (employee.strAccess !== 'FACULTY' || !employee.lngCollegeID) {
          throw new HttpError(403, 'Grade submissions are available only to Faculty assigned to a college.');
        }
        const submissionWindow = await one('tblCollegeGradeWindow', 'lngCollegeID', employee.lngCollegeID);
        const now = Date.now();
        const opensAt = Date.parse(submissionWindow?.dtmOpensAt || '');
        const closesAt = Date.parse(submissionWindow?.dtmClosesAt || '');
        if (
          submissionWindow?.ysnEnabled !== 1 ||
          !Number.isFinite(opensAt) ||
          !Number.isFinite(closesAt) ||
          now < opensAt ||
          now >= closesAt
        ) {
          throw new HttpError(409, 'Grade submissions are currently closed for your college.');
        }
        const course = await one('tblCourseList', 'lngCourseID', section.lngCourseID);
        if (!course || Number(course.lngCollegeID) !== Number(employee.lngCollegeID)) {
          throw new HttpError(403, 'This class is outside your assigned college.');
        }
      }
      if (load.strGradeState === 'Registrar Validated' || load.strGradeState === 'Published') {
        throw new HttpError(409, 'Published or validated grades can only be corrected through an approved return workflow.');
      }
      const nextState = action === 'submit' ? 'Submitted' : 'Draft';
      const isINC = normalizedGrade.toUpperCase().includes('INC');
      const isFailed = normalizedGrade === '5.00';
      const status = isINC ? 'INC' : (isFailed ? 'Failed' : (normalizedGrade === 'In Progress' ? 'Enrolled' : 'Completed'));
      await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
        strGrade: normalizedGrade,
        strStatus: status,
        strGradeState: nextState,
        strGradeRemarks: remarks || '',
        lngSubmittedByEmpID: action === 'submit' ? employee.lngEmpID : load.lngSubmittedByEmpID,
        dtmGradeUpdated: new Date().toISOString(),
        dteEncoded: new Date().toISOString()
      });
      await insertOne('tblGradeHistory', {
        lngLoadID: load.lngLoadID,
        strOldGrade: load.strGrade,
        strNewGrade: normalizedGrade,
        strFromState: load.strGradeState || 'Draft',
        strToState: nextState,
        strRemarks: remarks || '',
        lngActorEmpID: employee.lngEmpID
      });
      if (isINC) {
        await updateOne('tblStudentInformation', 'lngStudentID', load.lngStudentID, {
          ysnHasINC: 1,
          strINCSubject: `${section.strSubjectCode} - ${section.strSubjectTitle}`,
          dteINCIncurred: new Date().toISOString().slice(0, 10),
          strEnrollmentStatus: 'Conditionally Enrolled (INC)',
          dtmLastChanged: new Date().toISOString()
        });
      }
      await addContact(
        load.lngStudentID,
        'Academic Advising & INC Clearance',
        `Faculty encoded grade "${normalizedGrade}" for ${section.strSubjectCode} (${section.strSubjectTitle}).`,
        employee.lngEmpID
      );
      return sendJson(res, 200, { message: `Grade "${normalizedGrade}" recorded for ${section.strSubjectCode}.` });
    }

    if (pathname === '/api/dean/assign-faculty' && req.method === 'POST') {
      const dean = await requireRole(req, ['DEAN']);
      const { sectionId, facultyEmpId } = await parseBody(req);
      if (!sectionId) throw new HttpError(400, 'A section is required.');
      const section = await one('tblSubjectSections', 'lngSectionID', Number(sectionId));
      if (!section) throw new HttpError(404, 'Subject section not found.');
      const course = await one('tblCourseList', 'lngCourseID', section.lngCourseID);
      if (!course) throw new HttpError(404, 'Program for this section was not found.');
      if (Number(course.lngCollegeID) !== Number(dean.lngCollegeID)) {
        throw new HttpError(403, 'You can manage assignments only within your college.');
      }

      if (facultyEmpId) {
        const faculty = await one('tblEmployees', 'lngEmpID', Number(facultyEmpId));
        if (isAdminAccount(faculty)) {
          throw new HttpError(400, 'System Administrator accounts cannot be assigned to a college or teaching load.');
        }
        if (!faculty || !isTeachingFacultyAccount(faculty)) {
          throw new HttpError(400, 'Select an active Faculty account.');
        }
        if (Number(faculty.lngCollegeID) !== Number(course.lngCollegeID)) {
          throw new HttpError(400, 'Faculty may only be assigned to subject offerings in their own college.');
        }
        const facultySections = await query(
          supabase.from('tblSubjectSections')
            .select('*')
            .eq('lngFacultyEmpID', faculty.lngEmpID)
            .neq('lngSectionID', Number(sectionId))
        );
        const conflict = facultySections.find((other) =>
          other.strSchedule === section.strSchedule
        );
        if (conflict) {
          throw new HttpError(409, `Scheduling conflict: ${faculty.strEmpName} is already assigned to ${conflict.strSubjectCode} (${conflict.strSectionName}) at ${conflict.strSchedule}.`);
        }
      }

      await updateOne('tblSubjectSections', 'lngSectionID', section.lngSectionID, {
        lngFacultyEmpID: facultyEmpId ? Number(facultyEmpId) : null
      });
      await insertOne('tblAuditLog', {
        lngActorEmpID: dean.lngEmpID,
        strActorName: dean.strEmpName,
        strAction: 'DEAN_ASSIGN_FACULTY',
        strAffectedTable: 'tblSubjectSections',
        strAffectedRecord: String(section.lngSectionID),
        jsonPrevious: { lngFacultyEmpID: section.lngFacultyEmpID },
        jsonNew: { lngFacultyEmpID: facultyEmpId ? Number(facultyEmpId) : null }
      });
      return sendJson(res, 200, { message: facultyEmpId ? 'Faculty assigned successfully.' : 'Faculty assignment removed.' });
    }

    if (pathname === '/api/dean/grade-window' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN', 'DEAN']);
      const { enabled, collegeId: requestedCollegeId, opensAt, closesAt } = await parseBody(req);
      const enabledValue = Number(enabled);
      if (![0, 1].includes(enabledValue)) {
        throw new HttpError(400, 'Choose whether grade submissions are enabled or disabled.');
      }
      const collegeId = actor.strAccess === 'DEAN' ? Number(actor.lngCollegeID) : Number(requestedCollegeId);
      if (!Number.isSafeInteger(collegeId) || collegeId < 1) {
        throw new HttpError(400, 'A valid college is required.');
      }
      if (actor.strAccess === 'DEAN' && !collegeId) {
        throw new HttpError(403, 'Assign this Dean account to a college before configuring submissions.');
      }
      const college = await one('tblColleges', 'lngCollegeID', collegeId);
      if (!college || college.ysnActive !== 1) throw new HttpError(404, 'College not found or inactive.');

      let openDate = null;
      let closeDate = null;
      if (enabledValue === 1) {
        openDate = new Date(opensAt);
        closeDate = new Date(closesAt);
        if (!opensAt || !closesAt || !Number.isFinite(openDate.getTime()) || !Number.isFinite(closeDate.getTime())) {
          throw new HttpError(400, 'Choose valid opening and deadline date-times.');
        }
        if (openDate >= closeDate) throw new HttpError(400, 'The opening date-time must be before the deadline.');
      }

      const previous = await one('tblCollegeGradeWindow', 'lngCollegeID', collegeId);
      const payload = {
        lngCollegeID: collegeId,
        ysnEnabled: enabledValue,
        dtmOpensAt: openDate ? openDate.toISOString() : previous?.dtmOpensAt || null,
        dtmClosesAt: closeDate ? closeDate.toISOString() : previous?.dtmClosesAt || null,
        lngUpdatedByEmpID: actor.lngEmpID,
        dtmUpdated: new Date().toISOString()
      };
      const { data: updated, error } = await supabase
        .from('tblCollegeGradeWindow')
        .upsert(payload, { onConflict: 'lngCollegeID' })
        .select('*')
        .single();
      if (error) throw error;
      await insertOne('tblAuditLog', {
        lngActorEmpID: actor.lngEmpID,
        strActorName: actor.strEmpName,
        strAction: 'DEAN_SET_GRADE_SUBMISSION_WINDOW',
        strAffectedTable: 'tblCollegeGradeWindow',
        strAffectedRecord: String(collegeId),
        jsonPrevious: previous,
        jsonNew: updated
      });
      return sendJson(res, 200, { message: updated.ysnEnabled ? 'Grade submission window saved.' : 'Grade submissions disabled.', gradeWindow: updated });
    }

    if (pathname === '/api/registrar/move-faculty' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { facultyEmpId, collegeId } = await parseBody(req);
      if (!Number.isSafeInteger(Number(facultyEmpId)) || !Number.isSafeInteger(Number(collegeId))) {
        throw new HttpError(400, 'Select a Faculty account and destination college.');
      }
      const targetEmployee = await one('tblEmployees', 'lngEmpID', Number(facultyEmpId));
      if (isAdminAccount(targetEmployee)) {
        throw new HttpError(400, 'System Administrator accounts cannot be assigned to a college or teaching load.');
      }
      if (!targetEmployee || !isTeachingFacultyAccount(targetEmployee)) {
        throw new HttpError(400, 'Select an active Faculty account.');
      }
      await moveFacultyCollege(facultyEmpId, collegeId, actor.lngEmpID);
      return sendJson(res, 200, { message: 'Faculty college updated. Existing cross-college section assignments were released for Dean reassignment.' });
    }

    if (pathname === '/api/dean/grade-review' && req.method === 'POST') {
      const dean = await requireRole(req, ['ADMIN', 'DEAN']);
      const { loadId, action, remarks = '' } = await parseBody(req);
      if (!['approve', 'return'].includes(action)) throw new HttpError(400, 'Invalid grade review action.');
      const load = await one('tblStudentSubjectLoad', 'lngLoadID', Number(loadId));
      if (!load) throw new HttpError(404, 'Subject load entry not found.');
      const section = await one('tblSubjectSections', 'lngSectionID', load.lngSectionID);
      const course = section ? await one('tblCourseList', 'lngCourseID', section.lngCourseID) : null;
      if (dean.strAccess === 'DEAN' && Number(course?.lngCollegeID) !== Number(dean.lngCollegeID)) {
        throw new HttpError(403, 'You can review grades only for your own college.');
      }
      if (load.strGradeState !== 'Submitted') throw new HttpError(409, 'Only submitted grades can be reviewed.');
      const nextState = action === 'approve' ? 'Dean Approved' : 'Returned';
      await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
        strGradeState: nextState,
        strGradeRemarks: remarks,
        lngDeanByEmpID: dean.lngEmpID,
        dtmGradeUpdated: new Date().toISOString()
      });
      await insertOne('tblGradeHistory', {
        lngLoadID: load.lngLoadID,
        strOldGrade: load.strGrade,
        strNewGrade: load.strGrade,
        strFromState: load.strGradeState,
        strToState: nextState,
        strRemarks: remarks,
        lngActorEmpID: dean.lngEmpID
      });
      return sendJson(res, 200, { message: action === 'approve' ? 'Grade approved and forwarded to the Registrar.' : 'Grade returned to Faculty with remarks.' });
    }

    if (pathname === '/api/registrar/grade-validation' && req.method === 'POST') {
      const registrar = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { loadId, action, remarks = '' } = await parseBody(req);
      if (!['publish', 'return'].includes(action)) throw new HttpError(400, 'Invalid grade validation action.');
      const load = await one('tblStudentSubjectLoad', 'lngLoadID', Number(loadId));
      if (!load) throw new HttpError(404, 'Subject load entry not found.');
      if (load.strGradeState !== 'Dean Approved') throw new HttpError(409, 'Only Dean-approved grades can be validated.');
      const nextState = action === 'publish' ? 'Published' : 'Returned';
      await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
        strGradeState: nextState,
        strGradeRemarks: remarks,
        lngRegistrarByEmpID: registrar.lngEmpID,
        dtmGradeUpdated: new Date().toISOString()
      });
      await insertOne('tblGradeHistory', {
        lngLoadID: load.lngLoadID,
        strOldGrade: load.strGrade,
        strNewGrade: load.strGrade,
        strFromState: load.strGradeState,
        strToState: nextState,
        strRemarks: remarks,
        lngActorEmpID: registrar.lngEmpID
      });
      return sendJson(res, 200, { message: action === 'publish' ? 'Grade published to the Student Portal.' : 'Grade returned for correction.' });
    }

    if (pathname.startsWith('/api/admin/')) {
      // Defense-in-depth route prefix guard: every /api/admin/* endpoint
      // (user roles, account permissions, system config, database backups)
      // is strictly restricted to the System Administrator role.
      await requireRole(req, ['ADMIN']);
    }

    if (pathname === '/api/admin/employee' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN']);
      const { empId, empCode, empName, email, positionId, accessRole, department, ysnActive, collegeId } = await parseBody(req);
      if (accessRole && !VALID_STAFF_ROLES.includes(accessRole)) {
        throw new HttpError(400, 'Invalid access role. Allowed roles: ADMIN, REGISTRAR, DEAN, FINANCE, FACULTY.');
      }
      const currentEmployee = empId ? await one('tblEmployees', 'lngEmpID', Number(empId)) : null;
      if (empId && !currentEmployee) throw new HttpError(404, 'Employee not found.');
      const effectiveRole = accessRole || currentEmployee?.strAccess;
      const hasCollegeId = collegeId !== undefined;
      const normalizedCollegeId = hasCollegeId && String(collegeId) !== '' ? Number(collegeId) : null;
      if (normalizedCollegeId !== null && (!Number.isSafeInteger(normalizedCollegeId) || normalizedCollegeId < 1)) {
        throw new HttpError(400, 'Select a valid college.');
      }
      const effectiveCollegeId = hasCollegeId ? normalizedCollegeId : currentEmployee?.lngCollegeID;
      if (['DEAN', 'FACULTY'].includes(effectiveRole) && !effectiveCollegeId) {
        throw new HttpError(400, 'Select a college for Dean and Faculty accounts.');
      }
      let effectiveCollege = null;
      if (effectiveCollegeId) {
        effectiveCollege = await one('tblColleges', 'lngCollegeID', Number(effectiveCollegeId));
        if (!effectiveCollege || effectiveCollege.ysnActive !== 1) throw new HttpError(400, 'Select an active college.');
      }
      const effectiveActive = ysnActive !== undefined
        ? Number(ysnActive)
        : Number(currentEmployee?.ysnActive ?? 1);
      if (effectiveRole === 'DEAN' && effectiveActive === 1) {
        const competingDeans = await query(
          supabase.from('tblEmployees')
            .select('lngEmpID')
            .eq('strAccess', 'DEAN')
            .eq('lngCollegeID', Number(effectiveCollegeId))
            .eq('ysnActive', 1)
            .neq('lngEmpID', Number(currentEmployee?.lngEmpID || 0))
        );
        if (competingDeans.length) throw new HttpError(409, 'An active Dean is already assigned to this college.');
      }
      if (empId) {
        const existing = currentEmployee;
        if (
          existing.strAccess === 'FACULTY' &&
          effectiveRole === 'FACULTY' &&
          hasCollegeId &&
          Number(normalizedCollegeId) !== Number(existing.lngCollegeID)
        ) {
          await moveFacultyCollege(existing.lngEmpID, normalizedCollegeId, actor.lngEmpID);
        }
        if (
          existing.strAccess === 'ADMIN' &&
          (ysnActive !== undefined && Number(ysnActive) === 0 || accessRole && accessRole !== 'ADMIN')
        ) {
          const activeAdmins = await query(
            supabase.from('tblEmployees').select('lngEmpID').eq('strAccess', 'ADMIN').eq('ysnActive', 1).neq('lngEmpID', existing.lngEmpID)
          );
          if (activeAdmins.length === 0) throw new HttpError(409, 'Cannot deactivate or change the last active System Administrator.');
        }
        const employee = await updateOne('tblEmployees', 'lngEmpID', existing.lngEmpID, {
          strEmpCode: empCode ? String(empCode).trim().toUpperCase() : existing.strEmpCode,
          strEmpName: empName || existing.strEmpName,
          strEmpEmail: email ? String(email).trim() : existing.strEmpEmail,
          lngEmpPositionID: positionId ? Number(positionId) : existing.lngEmpPositionID,
          strAccess: accessRole || existing.strAccess,
          strDepartment: ['DEAN', 'FACULTY'].includes(effectiveRole)
            ? effectiveCollege.strCollegeName
            : department !== undefined ? department : existing.strDepartment,
          ysnActive: ysnActive !== undefined ? (Number(ysnActive) ? 1 : 0) : existing.ysnActive,
          lngCollegeID: collegeId !== undefined ? normalizedCollegeId : existing.lngCollegeID
        });
        return sendJson(res, 200, { message: `Updated account & RBAC permissions for ${employee.strEmpName} (${employee.strAccess}).` });
      }
      if (!email || !empName || !positionId || !accessRole) {
        throw new HttpError(400, 'Employee name, email, job position, and access role are required.');
      }
      const code = empCode
        ? String(empCode).trim().toUpperCase()
        : `${empCodePrefix(accessRole)}-${crypto.randomInt(100, 999)}`;
      const { data: invited, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(email, {
        data: { full_name: empName, role: accessRole }
      });
      if (inviteError || !invited.user) {
        throw new HttpError(400, inviteError?.message || 'Could not invite the employee to Supabase Auth.');
      }
      try {
        await insertOne('tblEmployees', {
          authUserId: invited.user.id,
          strEmpCode: code,
          strEmpName: empName,
          strEmpEmail: String(email).trim(),
          lngEmpPositionID: Number(positionId),
          strAccess: accessRole,
          strDepartment: ['DEAN', 'FACULTY'].includes(accessRole)
            ? effectiveCollege.strCollegeName
            : department || 'Academic Affairs',
          lngCollegeID: normalizedCollegeId,
          ysnActive: 1
        });
      } catch (error) {
        const { error: cleanupError } = await supabase.auth.admin.deleteUser(invited.user.id);
        if (cleanupError) console.error('Failed to remove Auth invite after employee creation failed:', cleanupError);
        throw error;
      }
      return sendJson(res, 201, {
        message: `Created staff profile ${code}. Supabase Auth invitation sent to ${email}.`
      });
    }

    if (pathname === '/api/registrar/registration-settings' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { registrationValidityDays } = await parseBody(req);
      const validityDays = Number(registrationValidityDays);
      if (!Number.isInteger(validityDays) || validityDays < 1) {
        throw new HttpError(400, 'Pre-registration validity must be a positive whole number of days.');
      }
      const { data: existing, error: fetchError } = await supabase
        .from('tblSystemConfig')
        .select('lngConfigID')
        .eq('lngConfigID', 1)
        .maybeSingle();
      if (fetchError) throw new HttpError(500, 'Could not load registration settings.');
      const patch = {
        intPreRegistrationValidityDays: validityDays,
        strUpdatedBy: `${actor.strEmpCode || actor.strAccess} (${actor.strEmpName})`,
        dtmUpdated: new Date().toISOString()
      };
      if (existing) {
        await updateOne('tblSystemConfig', 'lngConfigID', 1, patch);
      } else {
        await insertOne('tblSystemConfig', {
          ...DEFAULT_SYSTEM_CONFIG,
          ...patch
        });
      }
      return sendJson(res, 200, { message: 'Pre-registration validity updated.' });
    }

    if (pathname === '/api/admin/system-config' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN']);
      const {
        activeSemester, defaultPerUnitFee, defaultMiscFee, applicationsOpen,
        registrationValidityDays
      } = await parseBody(req);
      if (!activeSemester || !String(activeSemester).trim()) {
        throw new HttpError(400, 'Active semester label is required.');
      }
      const validityDays = Number(registrationValidityDays ?? 7);
      if (!Number.isInteger(validityDays) || validityDays < 1) {
        throw new HttpError(400, 'Pre-registration validity must be a positive whole number of days.');
      }
      const payload = {
        strActiveSemester: String(activeSemester).trim(),
        curDefaultPerUnitFee: Number(defaultPerUnitFee || 1850),
        curDefaultMiscFee: Number(defaultMiscFee || 6850),
        intPreRegistrationValidityDays: validityDays,
        ysnApplicationsOpen: Number(applicationsOpen) ? 1 : 0,
        strUpdatedBy: `${actor.strEmpCode || 'ADMIN'} (${actor.strEmpName})`,
        dtmUpdated: new Date().toISOString()
      };
      const { data: existing, error: fetchErr } = await supabase
        .from('tblSystemConfig')
        .select('lngConfigID')
        .eq('lngConfigID', 1)
        .maybeSingle();
      if (fetchErr) {
        throw new HttpError(500, 'tblSystemConfig table is not initialized yet. Run the SQL migration in supabase_schema.sql.');
      }
      if (existing) {
        await updateOne('tblSystemConfig', 'lngConfigID', 1, payload);
      } else {
        await insertOne('tblSystemConfig', { lngConfigID: 1, ...payload });
      }
      return sendJson(res, 200, { message: 'System configuration updated successfully.' });
    }

    if (pathname === '/api/admin/manage-account' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN']);
      const { accountType, accountId, action, newPassword, empCode, accessRole, ysnActive, enrollmentStatus, collegeId } = await parseBody(req);
      if (!accountType || !accountId || !action) {
        throw new HttpError(400, 'Account type, account ID, and action are required.');
      }
      if (accountType === 'staff') {
        const employee = await one('tblEmployees', 'lngEmpID', Number(accountId));
        if (!employee) throw new HttpError(404, 'Employee account not found.');
        if (action === 'reset-password') {
          if (!employee.authUserId) throw new HttpError(409, 'Employee is not yet linked to Supabase Auth.');
          if (!newPassword || String(newPassword).length < 8) {
            throw new HttpError(400, 'New password must be at least 8 characters long.');
          }
          const { error } = await supabase.auth.admin.updateUserById(employee.authUserId, { password: String(newPassword) });
          if (error) throw new HttpError(400, error.message);
          await insertOne('tblAuditLog', {
            lngActorEmpID: req.principal.employee.lngEmpID,
            strActorName: req.principal.employee.strEmpName,
            strAction: 'ADMIN_RESET_STAFF_PASSWORD',
            strAffectedTable: 'tblEmployees',
            strAffectedRecord: String(employee.lngEmpID),
            jsonPrevious: { password: '[REDACTED]' },
            jsonNew: { password: '[REDACTED]' }
          });
          return sendJson(res, 200, { message: `Password reset for ${employee.strEmpName} (${employee.strEmpCode}).` });
        }
        if (action === 'update') {
          if (accessRole && !VALID_STAFF_ROLES.includes(accessRole)) {
            throw new HttpError(400, 'Invalid access role.');
          }
          const effectiveRole = accessRole || employee.strAccess;
          const hasCollegeId = collegeId !== undefined;
          const normalizedCollegeId = hasCollegeId && String(collegeId) !== '' ? Number(collegeId) : null;
          if (normalizedCollegeId !== null && (!Number.isSafeInteger(normalizedCollegeId) || normalizedCollegeId < 1)) {
            throw new HttpError(400, 'Select a valid college.');
          }
          const effectiveCollegeId = hasCollegeId ? normalizedCollegeId : employee.lngCollegeID;
          if (['DEAN', 'FACULTY'].includes(effectiveRole) && !effectiveCollegeId) {
            throw new HttpError(400, 'Select a college for Dean and Faculty accounts.');
          }
          let effectiveCollege = null;
          if (effectiveCollegeId) {
            effectiveCollege = await one('tblColleges', 'lngCollegeID', Number(effectiveCollegeId));
            if (!effectiveCollege || effectiveCollege.ysnActive !== 1) throw new HttpError(400, 'Select an active college.');
          }
          const effectiveActive = ysnActive !== undefined ? Number(ysnActive) : Number(employee.ysnActive ?? 1);
          if (effectiveRole === 'DEAN' && effectiveActive === 1) {
            const competingDeans = await query(
              supabase.from('tblEmployees')
                .select('lngEmpID')
                .eq('strAccess', 'DEAN')
                .eq('lngCollegeID', Number(effectiveCollegeId))
                .eq('ysnActive', 1)
                .neq('lngEmpID', employee.lngEmpID)
            );
            if (competingDeans.length) throw new HttpError(409, 'An active Dean is already assigned to this college.');
          }
          if (
            employee.strAccess === 'FACULTY' &&
            effectiveRole === 'FACULTY' &&
            hasCollegeId &&
            Number(normalizedCollegeId) !== Number(employee.lngCollegeID)
          ) {
            await moveFacultyCollege(employee.lngEmpID, normalizedCollegeId, actor.lngEmpID);
          }
          if (
            employee.strAccess === 'ADMIN' &&
            ((ysnActive !== undefined && Number(ysnActive) === 0) || (accessRole && accessRole !== 'ADMIN'))
          ) {
            const activeAdmins = await query(
              supabase.from('tblEmployees').select('lngEmpID').eq('strAccess', 'ADMIN').eq('ysnActive', 1).neq('lngEmpID', employee.lngEmpID)
            );
            if (activeAdmins.length === 0) throw new HttpError(409, 'Cannot deactivate or change the last active System Administrator.');
          }
          const updatedEmployee = await updateOne('tblEmployees', 'lngEmpID', employee.lngEmpID, {
            strEmpCode: empCode ? String(empCode).trim().toUpperCase() : employee.strEmpCode,
            strAccess: accessRole || employee.strAccess,
            ysnActive: ysnActive !== undefined ? (Number(ysnActive) ? 1 : 0) : employee.ysnActive,
            lngCollegeID: hasCollegeId ? normalizedCollegeId : employee.lngCollegeID,
            strDepartment: ['DEAN', 'FACULTY'].includes(effectiveRole)
              ? effectiveCollege.strCollegeName
              : employee.strDepartment
          });
          await insertOne('tblAuditLog', {
            lngActorEmpID: req.principal.employee.lngEmpID,
            strActorName: req.principal.employee.strEmpName,
            strAction: 'ADMIN_UPDATE_STAFF_ACCOUNT',
            strAffectedTable: 'tblEmployees',
            strAffectedRecord: String(employee.lngEmpID),
            jsonPrevious: {
              strAccess: employee.strAccess,
              strEmpCode: employee.strEmpCode,
              ysnActive: employee.ysnActive,
              lngCollegeID: employee.lngCollegeID
            },
            jsonNew: {
              strAccess: updatedEmployee.strAccess,
              strEmpCode: updatedEmployee.strEmpCode,
              ysnActive: updatedEmployee.ysnActive,
              lngCollegeID: updatedEmployee.lngCollegeID
            }
          });
          return sendJson(res, 200, { message: `Updated staff account ${employee.strEmpName}.` });
        }
      }
      if (accountType === 'student') {
        const student = await one('tblStudentInformation', 'lngStudentID', Number(accountId));
        if (!student) throw new HttpError(404, 'Student account not found.');
        if (action === 'reset-password') {
          if (!student.authUserId) throw new HttpError(409, 'Student is not yet linked to Supabase Auth.');
          if (!newPassword || String(newPassword).length < 8) {
            throw new HttpError(400, 'New password must be at least 8 characters long.');
          }
          const { error } = await supabase.auth.admin.updateUserById(student.authUserId, { password: String(newPassword) });
          if (error) throw new HttpError(400, error.message);
          return sendJson(res, 200, { message: `Password reset for student ${student.strFirstName} ${student.strLastName} (${student.strStudentNo}).` });
        }
        if (action === 'update') {
          await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
            strEnrollmentStatus: enrollmentStatus || student.strEnrollmentStatus,
            dtmLastChanged: new Date().toISOString(),
            strUpdatedBy: 'ADMIN'
          });
          return sendJson(res, 200, { message: `Updated student account ${student.strStudentNo}.` });
        }
      }
      throw new HttpError(400, 'Unsupported account management action.');
    }

    if (pathname === '/api/admin/migrate-student-ids' && req.method === 'POST') {
      await requireRole(req, ['ADMIN']);
      const result = await migrateStudentNumbersToYYYYXXXX();
      return sendJson(res, 200, {
        message: result.migrated > 0
          ? `Standardized ${result.migrated} student ID(s) to YYYYXXXX format.`
          : 'All student IDs already follow the YYYYXXXX format.',
        ...result
      });
    }

    if (pathname === '/api/admin/backup' && req.method === 'GET') {
      await requireRole(req, ['ADMIN']);
      const backups = await query(
        supabase.from('tblDatabaseBackups').select('*').order('dteCreated', { ascending: false }).limit(50)
      );
      return sendJson(res, 200, {
        schedule: 'Automated Daily (every 24 hours via Supabase pg_cron + server scheduler)',
        latestBackup: backups[0] || null,
        backups
      });
    }

    if (pathname === '/api/admin/backup' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN']);
      const { data, error } = await supabase.rpc('joi_record_daily_backup', {
        p_trigger_type: 'Manual Admin Snapshot (NFR-008)',
        p_actor_emp_id: employee.lngEmpID
      });
      if (error) throw new HttpError(500, error.message || 'Failed to record database backup snapshot.');
      return sendJson(res, 201, {
        message: `Database backup snapshot ${data?.backup?.strBackupFileName || ''} created and logged.`,
        ...(data || {})
      });
    }

    if (pathname.startsWith('/api/')) {
      throw new HttpError(404, 'API endpoint not found.');
    }

    const sendStaticFile = (targetFile) => {
      const stat = fs.statSync(targetFile);
      const ext = path.extname(targetFile).toLowerCase();
      const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
      const isTextAsset = ['.html', '.js', '.css', '.json', '.svg'].includes(ext);
      const cacheControl = isTextAsset ? 'no-cache' : 'public, max-age=86400';
      const baseHeaders = {
        ...res._corsHeaders,
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': cacheControl,
        ETag: etag
      };
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, baseHeaders);
        return res.end();
      }
      if (isTextAsset && res._acceptsGzip && stat.size >= 1024) {
        res.writeHead(200, { ...baseHeaders, 'Content-Encoding': 'gzip' });
        return fs.createReadStream(targetFile).pipe(zlib.createGzip({ level: 6 })).pipe(res);
      }
      res.writeHead(200, { ...baseHeaders, 'Content-Length': stat.size });
      return fs.createReadStream(targetFile).pipe(res);
    };

    const filePath = staticFilePath(pathname);
    if (!filePath) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return sendStaticFile(filePath);
    }
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    return sendStaticFile(indexPath);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    console.error('Supabase API error:', error);
    return sendJson(res, status, { error: error.message || 'Internal Server Error' });
  }
});

const EXPANDED_FACULTY_SEED = [
  // Tech & Engineering (+6 -> 8 Total)
  { strEmpCode: 'FAC-TECH-003', strEmpName: 'Prof. Rafael Villanueva', strEmpEmail: 'rafael.villanueva@joiacademy.edu.ph', collegeCode: 'TECH' },
  { strEmpCode: 'FAC-TECH-004', strEmpName: 'Prof. Bianca Navarro', strEmpEmail: 'bianca.navarro@joiacademy.edu.ph', collegeCode: 'TECH' },
  { strEmpCode: 'FAC-TECH-005', strEmpName: 'Prof. Marco Aquino', strEmpEmail: 'marco.aquino@joiacademy.edu.ph', collegeCode: 'TECH' },
  { strEmpCode: 'FAC-TECH-006', strEmpName: 'Prof. Clarissa Bautista', strEmpEmail: 'clarissa.bautista@joiacademy.edu.ph', collegeCode: 'TECH' },
  { strEmpCode: 'FAC-TECH-007', strEmpName: 'Prof. Jericho Morales', strEmpEmail: 'jericho.morales@joiacademy.edu.ph', collegeCode: 'TECH' },
  { strEmpCode: 'FAC-TECH-008', strEmpName: 'Prof. Denise Ramos', strEmpEmail: 'denise.ramos@joiacademy.edu.ph', collegeCode: 'TECH' },
  // Business & Management (+6 -> 8 Total)
  { strEmpCode: 'FAC-BUS-003', strEmpName: 'Prof. Katrina Soriano', strEmpEmail: 'katrina.soriano@joiacademy.edu.ph', collegeCode: 'BUS' },
  { strEmpCode: 'FAC-BUS-004', strEmpName: 'Prof. Miguel Castillo', strEmpEmail: 'miguel.castillo@joiacademy.edu.ph', collegeCode: 'BUS' },
  { strEmpCode: 'FAC-BUS-005', strEmpName: 'Prof. Patricia Lim', strEmpEmail: 'patricia.lim@joiacademy.edu.ph', collegeCode: 'BUS' },
  { strEmpCode: 'FAC-BUS-006', strEmpName: 'Prof. Enrico Velasco', strEmpEmail: 'enrico.velasco@joiacademy.edu.ph', collegeCode: 'BUS' },
  { strEmpCode: 'FAC-BUS-007', strEmpName: 'Prof. Hannah Domingo', strEmpEmail: 'hannah.domingo@joiacademy.edu.ph', collegeCode: 'BUS' },
  { strEmpCode: 'FAC-BUS-008', strEmpName: 'Prof. Julian Pascual', strEmpEmail: 'julian.pascual@joiacademy.edu.ph', collegeCode: 'BUS' },
  // Allied Health & Sciences (+6 -> 8 Total)
  { strEmpCode: 'FAC-AHS-003', strEmpName: 'Prof. Theresa Mercado', strEmpEmail: 'theresa.mercado@joiacademy.edu.ph', collegeCode: 'AHS' },
  { strEmpCode: 'FAC-AHS-004', strEmpName: 'Prof. Paolo Fernandez', strEmpEmail: 'paolo.fernandez@joiacademy.edu.ph', collegeCode: 'AHS' },
  { strEmpCode: 'FAC-AHS-005', strEmpName: 'Prof. Angela Salazar', strEmpEmail: 'angela.salazar@joiacademy.edu.ph', collegeCode: 'AHS' },
  { strEmpCode: 'FAC-AHS-006', strEmpName: 'Prof. Vincent Ocampo', strEmpEmail: 'vincent.ocampo@joiacademy.edu.ph', collegeCode: 'AHS' },
  { strEmpCode: 'FAC-AHS-007', strEmpName: 'Prof. Bea Tolentino', strEmpEmail: 'bea.tolentino@joiacademy.edu.ph', collegeCode: 'AHS' },
  { strEmpCode: 'FAC-AHS-008', strEmpName: 'Prof. Christian Manalo', strEmpEmail: 'christian.manalo@joiacademy.edu.ph', collegeCode: 'AHS' },
  // Arts, Public Safety & Education (+6 -> 8 Total)
  { strEmpCode: 'FAC-APE-003', strEmpName: 'Prof. Monique De Leon', strEmpEmail: 'monique.deleon@joiacademy.edu.ph', collegeCode: 'APE' },
  { strEmpCode: 'FAC-APE-004', strEmpName: 'Prof. Carlo Evangelista', strEmpEmail: 'carlo.evangelista@joiacademy.edu.ph', collegeCode: 'APE' },
  { strEmpCode: 'FAC-APE-005', strEmpName: 'Prof. Isabelle Guevarra', strEmpEmail: 'isabelle.guevarra@joiacademy.edu.ph', collegeCode: 'APE' },
  { strEmpCode: 'FAC-APE-006', strEmpName: 'Prof. Ramon Pangilinan', strEmpEmail: 'ramon.pangilinan@joiacademy.edu.ph', collegeCode: 'APE' },
  { strEmpCode: 'FAC-APE-007', strEmpName: 'Prof. Stephanie Alcantara', strEmpEmail: 'stephanie.alcantara@joiacademy.edu.ph', collegeCode: 'APE' },
  { strEmpCode: 'FAC-APE-008', strEmpName: 'Prof. Noel Dizon', strEmpEmail: 'noel.dizon@joiacademy.edu.ph', collegeCode: 'APE' }
];

async function seedExpandedFacultyDirectory() {
  const [colleges, positions, existingEmployees] = await Promise.all([
    rows('tblColleges', 'lngCollegeID'),
    rows('tblEmpJobPosition', 'lngEmpPositionID'),
    rows('tblEmployees', 'lngEmpID')
  ]);

  const collegeByCode = new Map(
    colleges.map((c) => [String(c.strCollegeCode || '').trim().toUpperCase(), c])
  );
  const facultyPosition = positions.find((p) => /faculty|professor/i.test(String(p.strEmpPosition || ''))) || positions[0];
  const existingByCode = new Set(existingEmployees.map((e) => String(e.strEmpCode || '').trim().toUpperCase()));
  const existingByEmail = new Set(existingEmployees.map((e) => String(e.strEmpEmail || '').trim().toLowerCase()));

  const toCreate = EXPANDED_FACULTY_SEED.filter(
    (entry) =>
      !existingByCode.has(entry.strEmpCode.toUpperCase()) &&
      !existingByEmail.has(entry.strEmpEmail.toLowerCase())
  );

  if (toCreate.length === 0) {
    return { created: 0, totalSeeded: EXPANDED_FACULTY_SEED.length };
  }

  const defaultPassword = process.env.SEED_FACULTY_DEFAULT_PASSWORD || 'JoiFaculty2026!';
  let createdCount = 0;

  // Build map of existing auth users by email only if we need to seed missing faculty
  const authUserByEmail = new Map();
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    const users = data?.users || [];
    for (const u of users) {
      if (u.email) authUserByEmail.set(String(u.email).trim().toLowerCase(), u);
    }
    if (users.length < 1000) break;
    page += 1;
  }

  for (const entry of toCreate) {
    const college = collegeByCode.get(entry.collegeCode);
    if (!college) continue;
    const emailLower = entry.strEmpEmail.toLowerCase();
    let authUser = authUserByEmail.get(emailLower);
    if (!authUser) {
      const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
        email: emailLower,
        password: defaultPassword,
        email_confirm: true,
        user_metadata: {
          full_name: entry.strEmpName,
          role: 'FACULTY',
          emp_code: entry.strEmpCode
        }
      });
      if (authErr || !authData?.user) {
        console.warn(`[SEED FACULTY] Auth creation skipped for ${entry.strEmpCode}:`, authErr?.message || 'unknown error');
        continue;
      }
      authUser = authData.user;
      authUserByEmail.set(emailLower, authUser);
    }

    await insertOne('tblEmployees', {
      authUserId: authUser.id,
      strEmpCode: entry.strEmpCode,
      strEmpName: entry.strEmpName,
      strEmpEmail: emailLower,
      strAccess: 'FACULTY',
      strDepartment: college.strCollegeName,
      lngCollegeID: college.lngCollegeID,
      lngEmpPositionID: facultyPosition?.lngEmpPositionID || 4,
      ysnActive: 1
    });
    createdCount += 1;
  }

  if (createdCount > 0) {
    console.log(`[SEED FACULTY] Seeded ${createdCount} new teaching faculty account(s) across the 4 colleges.`);
  }
  return { created: createdCount, totalSeeded: EXPANDED_FACULTY_SEED.length };
}

async function ensureDailyBackupSnapshot() {
  try {
    const latest = await query(
      supabase.from('tblDatabaseBackups')
        .select('lngBackupID,strBackupFileName,dteCreated')
        .order('dteCreated', { ascending: false })
        .limit(1)
    );
    const lastCreatedMs = latest?.[0]?.dteCreated ? new Date(latest[0].dteCreated).getTime() : 0;
    const ageMs = Date.now() - lastCreatedMs;
    if (!lastCreatedMs || ageMs >= 24 * 60 * 60 * 1000) {
      const { data, error } = await supabase.rpc('joi_record_daily_backup', {
        p_trigger_type: 'Automated Daily (NFR-008)',
        p_actor_emp_id: null
      });
      if (error) {
        console.error('[BACKUP] Automated daily backup RPC failed:', error.message || error);
      } else {
        console.log(`[BACKUP] Automated daily snapshot logged: ${data?.backup?.strBackupFileName || 'OK'}`);
      }
    }
  } catch (err) {
    console.error('[BACKUP] Daily backup scheduler error:', err?.message || err);
  }
}

async function reconcilePendingQrPayments() {
  const summary = { checked: 0, reconciled: 0, errors: 0 };
  try {
    const pendingPayments = await query(
      supabase.from('tblPayments')
        .select('*')
        .in('strStatus', ['Pending', 'Pending Verification'])
        .order('dteCreated', { ascending: true })
        .limit(100)
    );
    summary.checked = pendingPayments.length;
    if (pendingPayments.length === 0) return summary;

    const webhookLogs = await query(
      supabase.from('tblAuditLog')
        .select('strAffectedRecord,jsonNew,dtmCreated')
        .eq('strAffectedTable', 'tblPayments')
        .ilike('strAction', '%webhook%')
        .order('dtmCreated', { ascending: false })
        .limit(200)
    );
    const confirmedRefs = new Set(
      (webhookLogs || [])
        .filter((log) => String(log?.jsonNew?.status || '') === 'Paid / Verified' && log?.jsonNew?.reference)
        .map((log) => String(log.jsonNew.reference).trim())
    );

    const statusApiUrl = process.env.PAYMENT_PROVIDER_STATUS_URL || '';
    const statusApiKey = process.env.PAYMENT_PROVIDER_API_KEY || '';

    for (const payment of pendingPayments) {
      try {
        let providerConfirmed = confirmedRefs.has(String(payment.strReferenceNo || '').trim());
        if (!providerConfirmed && statusApiUrl) {
          const checkUrl = `${statusApiUrl.replace(/\/+$/, '')}/${encodeURIComponent(payment.strReferenceNo)}`;
          const resp = await fetch(checkUrl, {
            headers: statusApiKey ? { Authorization: `Bearer ${statusApiKey}` } : {}
          });
          if (resp.ok) {
            const payload = await resp.json().catch(() => ({}));
            const remoteStatus = String(payload.status || '').toUpperCase();
            if (['PAID', 'VERIFIED', 'SUCCEEDED', 'COMPLETED'].includes(remoteStatus)) {
              providerConfirmed = true;
            }
          }
        }
        if (providerConfirmed) {
          await updateOne('tblPayments', 'lngPaymentID', payment.lngPaymentID, {
            strStatus: 'Paid / Verified',
            strRemarks: 'Reconciled automatically by background Pending QR re-check (NFR-005).',
            dteVerified: new Date().toISOString()
          });
          await recalculateStudentBalance(payment.lngStudentID);
          await tryAutoConfirmEnrollment(payment.lngStudentID, null, 'QR_AUTO_RECHECK_RECONCILIATION');
          await insertOne('tblAuditLog', {
            strActorName: 'System QR Reconciler (NFR-005)',
            strAction: 'Pending QR payment synchronized to Paid / Verified',
            strAffectedTable: 'tblPayments',
            strAffectedRecord: String(payment.lngPaymentID),
            jsonNew: { reference: payment.strReferenceNo, status: 'Paid / Verified' }
          });
          summary.reconciled += 1;
        }
      } catch (innerErr) {
        summary.errors += 1;
        console.error(`[QR-RECONCILE] Failed checking ${payment.strReferenceNo}:`, innerErr?.message || innerErr);
      }
    }
    if (summary.reconciled > 0) {
      console.log(`[QR-RECONCILE] Synchronized ${summary.reconciled}/${summary.checked} pending QR payment(s).`);
    }
  } catch (err) {
    summary.errors += 1;
    console.error('[QR-RECONCILE] Background reconciliation failed:', err?.message || err);
  }
  return summary;
}

const DAILY_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const QR_RECONCILE_INTERVAL_MS = 5 * 60 * 1000;

server.listen(PORT, HOST, () => {
  console.log(`J.O.I Academy Supabase API running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (!isEmailConfigured()) {
    console.warn(`[EMAIL] Outbound email is not configured yet. ${sendEmailConfigHint()}`);
  } else {
    const activeProvider = getActiveEmailProvider();
    const senderLabel = activeProvider === 'resend'
      ? getResendFromAddress()
      : (process.env.SMTP_FROM || process.env.EMAIL_FROM || process.env.SMTP_USER || '');
    console.log(`[EMAIL] Active outbound provider: ${activeProvider.toUpperCase()} (from: ${senderLabel})`);
  }
  if (!SKIP_STARTUP_SEEDS) {
    migrateStudentNumbersToYYYYXXXX().catch((err) => {
      console.error('[MIGRATION] Student ID YYYYXXXX migration failed on startup:', err?.message || err);
    });
    seedExpandedFacultyDirectory().catch((err) => {
      console.error('[SEED FACULTY] Startup faculty seed failed:', err?.message || err);
    });
  }
  if (ENABLE_BACKGROUND_JOBS) {
    ensureDailyBackupSnapshot().catch(() => {});
    reconcilePendingQrPayments().catch(() => {});
    setInterval(() => { ensureDailyBackupSnapshot().catch(() => {}); }, DAILY_BACKUP_INTERVAL_MS).unref();
    setInterval(() => { reconcilePendingQrPayments().catch(() => {}); }, QR_RECONCILE_INTERVAL_MS).unref();
  }
});

function gracefulShutdown(signal) {
  console.log(`[SERVER] Received ${signal}. Closing HTTP server gracefully...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

require('dotenv').config();

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const nodemailer = require('nodemailer');
const { createClient } = require('@supabase/supabase-js');
const REGISTRATION_CURRICULUM = require('./registration-curriculum.json');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE_URL = process.env.SITE_URL || `http://localhost:${PORT}`;
const PAYMENT_RECEIPT_BUCKET = 'joi-payment-receipts';
const STUDENT_DOCUMENT_BUCKET = 'joi-student-documents';
const STUDENT_DOCUMENT_ALLOWED_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const MAX_PAYMENT_RECEIPT_BYTES = 3 * 1024 * 1024;
const MAX_STUDENT_DOCUMENT_BYTES = Number(process.env.MAX_STUDENT_DOCUMENT_BYTES || 10 * 1024 * 1024);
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

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});
const authClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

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

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function decodePaymentReceipt(dataUrl, fileName) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''));
  if (!match) {
    throw new HttpError(400, 'Attach a PNG, JPG, or WebP receipt image.');
  }

  const [, contentType, encoded] = match;
  const buffer = Buffer.from(encoded, 'base64');
  if (!buffer.length || buffer.length > MAX_PAYMENT_RECEIPT_BYTES) {
    throw new HttpError(400, 'Receipt image must be smaller than 3 MB.');
  }

  const isPng = contentType === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const isJpeg = contentType === 'image/jpeg' && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  const isWebp = contentType === 'image/webp'
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!isPng && !isJpeg && !isWebp) {
    throw new HttpError(400, 'The uploaded file does not match its image type.');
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
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw listError;
  if (buckets.some((bucket) => bucket.name === PAYMENT_RECEIPT_BUCKET)) return;

  const { error: createError } = await supabase.storage.createBucket(PAYMENT_RECEIPT_BUCKET, {
    public: false,
    fileSizeLimit: MAX_PAYMENT_RECEIPT_BYTES,
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp']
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
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

function isEmailConfigured() {
  return hasSmtpConfig() || hasResendConfig();
}

function getRequestBaseUrl(req) {
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  if (host) {
    const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = protoHeader || (String(host).startsWith('localhost') || String(host).startsWith('127.0.0.1') ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return SITE_URL.replace(/\/+$/, '');
}

function getVerificationSecret() {
  return process.env.EMAIL_VERIFICATION_SECRET || SUPABASE_SERVICE_ROLE_KEY || 'joi-email-verify-fallback';
}

function createEmailVerificationToken({ studentId, applicationId, email, applicationReference }) {
  const payload = {
    studentId: Number(studentId),
    applicationId: Number(applicationId),
    email: String(email || '').trim().toLowerCase(),
    applicationReference: String(applicationReference || ''),
    exp: Date.now() + 72 * 60 * 60 * 1000
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getVerificationSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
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
  return 'Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM (or EMAIL_FROM) in .env.';
}

async function sendEmail(to, subject, html, text = '') {
  if (hasSmtpConfig()) {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
    const from = process.env.SMTP_FROM || process.env.EMAIL_FROM || process.env.SMTP_USER;
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });
    try {
      const info = await transporter.sendMail({
        from,
        to,
        replyTo: process.env.EMAIL_REPLY_TO || undefined,
        subject,
        html,
        text: text || undefined
      });
      console.log(`[EMAIL] Delivered "${subject}" to ${to} via SMTP (${process.env.SMTP_HOST}:${port}, messageId: ${info.messageId})`);
      return info;
    } catch (err) {
      console.error(`[EMAIL] SMTP delivery failed for "${subject}" to ${to}:`, err.message || err);
      throw new HttpError(502, `SMTP email delivery failed: ${err.message || 'Check SMTP credentials in .env.'}`);
    }
  }

  if (hasResendConfig()) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.SMTP_FROM || process.env.EMAIL_FROM,
        to: [to],
        reply_to: process.env.EMAIL_REPLY_TO || undefined,
        subject,
        html
      })
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error(`[EMAIL] Resend delivery failed for "${subject}" to ${to}: ${response.status} ${detail}`);
      throw new HttpError(502, 'The configured email provider could not deliver the notification.');
    }
    console.log(`[EMAIL] Delivered "${subject}" to ${to} via Resend`);
    return;
  }

  console.error(`[EMAIL] Real SMTP email delivery is not configured for ${to}. ${sendEmailConfigHint()}`);
  throw new HttpError(503, `Email delivery is not configured. ${sendEmailConfigHint()}`);
}

async function sendApplicantVerificationEmail({ req, student, application, course }) {
  const recipient = String(student['hypE-mailAddress'] || student.strAuthEmail || '').trim();
  const fullName = [student.strFirstName, student.strLastName].filter(Boolean).join(' ').trim() || 'Applicant';
  const programLabel = course
    ? `${course.strCourseCode} — ${course.strCourseDescription}`
    : (student.strCourseCode ? `${student.strCourseCode}${student.strCourseDescription ? ` — ${student.strCourseDescription}` : ''}` : 'Selected Degree Program');
  const token = createEmailVerificationToken({
    studentId: student.lngStudentID,
    applicationId: application.lngApplicationID,
    email: recipient,
    applicationReference: application.strApplicationReference
  });
  const baseUrl = getRequestBaseUrl(req);
  const verifyUrl = `${baseUrl}/api/verify-email?token=${encodeURIComponent(token)}`;
  const subject = 'Jewel of Intellect Academy – Application Received & Under Review';
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;line-height:1.6;">
      <div style="background:#061c3d;color:#ffffff;padding:20px 24px;border-bottom:4px solid #d4af37;border-radius:8px 8px 0 0;">
        <h2 style="margin:0;font-size:20px;">Jewel of Intellect Academy</h2>
        <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Admissions &amp; Registrar's Office</p>
      </div>
      <div style="padding:24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;background:#ffffff;">
        <p style="margin-top:0;">Dear <strong>${escapeHtmlText(fullName)}</strong>,</p>
        <p>Thank you for choosing Jewel of Intellect! Your application has been received and <strong>Your application is being reviewed</strong> by our admissions team.</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:14px 16px;margin:18px 0;">
          <p style="margin:0 0 6px;"><strong>Application Reference ID:</strong> <code>${escapeHtmlText(application.strApplicationReference)}</code></p>
          <p style="margin:0;"><strong>Selected Degree Program:</strong> ${escapeHtmlText(programLabel)}</p>
        </div>
        <p>Please verify your email address by clicking the link below so we can notify you once your requirements have been verified and your application status is updated:</p>
        <p style="margin:22px 0;text-align:center;">
          <a href="${escapeHtmlText(verifyUrl)}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:6px;">
            Verify Email Address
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
    'Thank you for choosing Jewel of Intellect!',
    'Your application has been received and Your application is being reviewed by our admissions team.',
    '',
    `Application Reference ID: ${application.strApplicationReference}`,
    `Selected Degree Program: ${programLabel}`,
    '',
    'Please click the link below to verify your email address:',
    verifyUrl
  ].join('\n');

  await sendEmail(recipient, subject, html, text);
  return { sent: true };
}

async function isApplicantEmailVerified(application, authUserId) {
  if (application && application.email_verified === true) return true;
  const targetUserId = application?.authApplicantUserID || authUserId;
  if (!targetUserId) return false;
  try {
    const { data, error } = await supabase.auth.admin.getUserById(targetUserId);
    if (!error && data?.user?.user_metadata?.email_verified === true) {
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

function renderEmailVerificationHtml({ success, title, message, applicationReference, baseUrl }) {
  const accent = success ? '#157347' : '#b02a37';
  const badgeBg = success ? '#d1e7dd' : '#f8d7da';
  const badgeLabel = success ? 'Email Verified' : 'Verification Issue';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(title)} — Jewel of Intellect Academy</title>
</head>
<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px;">
  <div style="max-width:520px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 12px 32px rgba(6,28,61,0.14);border:1px solid #cbd5e1;">
    <div style="background:#061c3d;color:#ffffff;padding:20px 24px;border-bottom:4px solid #d4af37;">
      <h1 style="margin:0;font-size:20px;">Jewel of Intellect Academy</h1>
      <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Online Admissions Portal</p>
    </div>
    <div style="padding:26px 24px;">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${badgeBg};color:${accent};margin-bottom:12px;">${badgeLabel}</span>
      <h2 style="margin:0 0 10px;font-size:20px;color:#061c3d;">${escapeHtmlText(title)}</h2>
      <p style="margin:0 0 14px;line-height:1.6;color:#334155;">${escapeHtmlText(message)}</p>
      ${applicationReference ? `<p style="margin:0 0 18px;font-size:13.5px;background:#f8fafc;border:1px solid #e2e8f0;padding:10px 12px;border-radius:8px;"><strong>Application Reference:</strong> <code>${escapeHtmlText(applicationReference)}</code></p>` : ''}
      <a href="${escapeHtmlText(baseUrl || '/')}" style="display:inline-block;background:#061c3d;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 20px;border-radius:6px;">Return to JOI Portal</a>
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

function cleanStudent(student) {
  if (!student) return student;
  const { authUserId, strAuthEmail, ...safeStudent } = student;
  return safeStudent;
}

function cleanEmployee(employee) {
  if (!employee) return employee;
  const { authUserId, ...safeEmployee } = employee;
  return safeEmployee;
}

async function moveFacultyCollege(employeeId, collegeId, actorId) {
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

  const [loads, sections, payments] = await Promise.all([
    query(supabase.from('tblStudentSubjectLoad').select('*').eq('lngStudentID', studentId)),
    rows('tblSubjectSections', 'lngSectionID'),
    query(supabase.from('tblPayments').select('curAmount').eq('lngStudentID', studentId).eq('strStatus', 'Paid / Verified'))
  ]);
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
    : 29050;
  const verifiedPayments = payments.reduce((total, payment) => total + Number(payment.curAmount), 0);
  const balance = Math.max(0, grossAssessment - verifiedPayments);

  await updateOne('tblStudentInformation', 'lngStudentID', studentId, {
    curOutstandingBalance: balance,
    dtmLastChanged: new Date().toISOString()
  });

  return { tuitionTotal, labTotal, miscFee, grossAssessment, verifiedPayments, balance };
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
    allSections: await enrichSections(sections, employees, courses),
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
      strAdmissionStatus: application.strAdmissionStatus,
      strRegistrarRemarks: application.strRegistrarRemarks,
      jsonCorrectionRequirements: application.jsonCorrectionRequirements,
      dtmSubmitted: application.dtmSubmitted,
      dtmReviewed: application.dtmReviewed,
      dtmTransitionCompleted: application.dtmTransitionCompleted
    } : null
  };
}

async function getEnrollmentRequirements(student) {
  const [documents, loads] = await Promise.all([
    query(
      supabase.from('tblAdmissionDocuments')
        .select('strDocumentCategory,strStatus,strStoragePath,intSubmissionVersion')
        .eq('lngStudentID', student.lngStudentID)
    ),
    query(
      supabase.from('tblStudentSubjectLoad')
        .select('lngLoadID,strStatus')
        .eq('lngStudentID', student.lngStudentID)
        .eq('strTerm', student.strSemester)
    )
  ]);
  const requirements = [];
  for (const [category, label] of DOCUMENT_CATEGORIES) {
    const latest = documents
      .filter((document) => document.strDocumentCategory === category && document.strStoragePath)
      .sort((a, b) => Number(b.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0))[0];
    if (!latest) requirements.push(`${label}: not submitted`);
    else if (latest.strStatus !== 'Approved') {
      requirements.push(`${label}: ${latest.strStatus === 'Rejected' ? 'resubmission required' : 'awaiting Registrar approval'}`);
    }
  }
  if (Number(student.ysnHasINC) === 1) requirements.push('Academic clearance: incomplete grade outstanding');
  if (!loads.some((load) => load.strStatus !== 'Dropped')) requirements.push('Subject enlistment: no active subjects assigned');
  if (Number(student.curOutstandingBalance || 0) > 0) {
    requirements.push(`Financial clearance: ${formatPHPAmount(student.curOutstandingBalance)} outstanding`);
  }
  return {
    requirements,
    canConfirm: requirements.length === 0
  };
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
    contacts: [],
    employees: [],
    colleges: [],
    college: null,
    gradeWindow: null,
    facultyList: [],
    positions: [],
    contactTypes: [],
    studentCourseLinks: [],
    backups: [],
    systemConfig: null
  };

  if (role === 'FINANCE') {
    const [studentRows, payments, employeeRows] = await Promise.all([
      query(
        supabase.from('tblStudentInformation')
          .select('lngStudentID,strStudentNo,strFirstName,strLastName,strEnrollmentStatus,strLifecycleStatus,curOutstandingBalance,curMiscFee,ysnHasINC')
          .order('lngStudentID', { ascending: true })
      ),
      rows('tblPayments', 'lngPaymentID'),
      query(supabase.from('tblEmployees').select('lngEmpID,strEmpName').order('lngEmpID', { ascending: true }))
    ]);
    const studentById = indexBy(studentRows, 'lngStudentID');
    const employeeById = indexBy(employeeRows, 'lngEmpID');
    const paymentRows = await withPaymentReceiptUrls(payments);

    return {
      ...emptyOverview,
      students: studentRows,
      payments: paymentRows.map((payment) => {
        const student = studentById.get(String(payment.lngStudentID)) || {};
        return {
          ...payment,
          strStudentNo: student.strStudentNo,
          strFirstName: student.strFirstName,
          strLastName: student.strLastName,
          strEnrollmentStatus: student.strEnrollmentStatus,
          strVerifierName: employeeById.get(String(payment.lngVerifiedByEmpID))?.strEmpName || null
        };
      }).sort((a, b) => Number(a.strStatus !== 'Pending Verification') - Number(b.strStatus !== 'Pending Verification'))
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
            .select('lngStudentID,strStudentNo,strFirstName,strLastName,strEnrollmentStatus,ysnHasINC')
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
            .select('lngStudentID,strStudentNo,strFirstName,strLastName,strEnrollmentStatus,ysnHasINC')
            .in('lngStudentID', studentIds)
        )
      : [];
    const employeeById = indexBy(employees, 'lngEmpID');
    const enrichedSections = await enrichSections(sections, employees, courses);
    const sectionById = indexBy(enrichedSections, 'lngSectionID');
    const facultyList = employees
      .filter((emp) => emp.strAccess === 'FACULTY')
      .map((emp) => ({
        lngEmpID: emp.lngEmpID,
        strEmpCode: emp.strEmpCode,
        strEmpName: emp.strEmpName,
        strEmpEmail: emp.strEmpEmail,
        strDepartment: emp.strDepartment,
        lngCollegeID: emp.lngCollegeID
      }));
    const studentById = indexBy(students, 'lngStudentID');
    return {
      ...emptyOverview,
      college,
      colleges: [college],
      gradeWindow,
      students,
      courses,
      sections: enrichedSections,
      facultyList,
      positions,
      employees: employees.map(cleanEmployee),
      subjectLoads: loads.map((load) => {
        const student = studentById.get(String(load.lngStudentID)) || {};
        const section = sectionById.get(String(load.lngSectionID)) || {};
        return {
          ...load,
          strStudentNo: student.strStudentNo,
          strFirstName: student.strFirstName,
          strLastName: student.strLastName,
          strEnrollmentStatus: student.strEnrollmentStatus,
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

  const enrichedSections = await enrichSections(sections, employeeRows, courses);
  const enrichedSectionById = indexBy(enrichedSections, 'lngSectionID');
  const facultyList = employeeRows
    .filter((emp) => emp.strAccess === 'FACULTY' && emp.ysnActive !== 0)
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
    contactTypes,
    studentCourseLinks
  };

  if (role === 'REGISTRAR') {
    overview.employees = employeeRows.map(cleanEmployee);
    overview.systemConfig = systemConfig;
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
        strVerifierName: employeeById.get(String(payment.lngVerifiedByEmpID))?.strEmpName || null
      };
    }).sort((a, b) => Number(a.strStatus !== 'Pending Verification') - Number(b.strStatus !== 'Pending Verification'));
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
  // Defense-in-depth wrapper; getStaffOverview already performs least-privilege queries.
  if (!VALID_STAFF_ROLES.includes(employee.strAccess)) {
    throw new HttpError(403, 'Unrecognized staff access role.');
  }
  return overview;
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

async function studentByIdentifier(identifier) {
  const candidates = await rows('tblStudentInformation', 'lngStudentID');
  const value = String(identifier).trim().toLocaleLowerCase();
  return candidates.find((candidate) =>
    String(candidate.strUsername || '').toLocaleLowerCase() === value ||
    String(candidate.strStudentNo || '').toLocaleLowerCase() === value
  ) || null;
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
    throw new HttpError(401, 'Invalid credentials. If this account existed in the SQLite app, set/reset its password in Supabase Auth first.');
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
  const { mode, identifier, empCode, email: staffEmailInput, password } = await parseBody(req);
  const isStudent = mode === 'applicant' || mode === 'student';

  if (isStudent) {
    if (!identifier || !password) {
      throw new HttpError(400, 'Please enter both identifier/username and password.');
    }
    const profile = await studentByIdentifier(identifier);
    if (!profile) throw new HttpError(401, 'Invalid login identifier or password.');

    const applicantLogin = mode === 'applicant';
    const application = applicantLogin
      ? await query(supabase.from('tblAdmissions').select('*').eq('lngStudentID', profile.lngStudentID).maybeSingle())
      : null;
    if (applicantLogin && (!application || application.dtmTransitionCompleted)) {
      throw new HttpError(403, 'This applicant login has completed its credential transition. Sign in with your Student ID.');
    }
    const email = applicantLogin
      ? profile['hypE-mailAddress']
      : (profile.strAuthEmail || profile['hypE-mailAddress']);
    if (!email) {
      throw new HttpError(409, 'This profile needs an email address before it can be linked to Supabase Auth.');
    }
    const { data } = await signIn(email, password);
    const confirmedEmail = String(data.user.email || '').toLocaleLowerCase();
    if (confirmedEmail !== String(email).toLocaleLowerCase()) {
      throw new HttpError(403, 'The Supabase Auth email does not match this profile.');
    }

    if (applicantLogin) {
      if (String(application.authApplicantUserID) !== String(data.user.id)) {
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
        applicationReference: application.strApplicationReference
      });
    }

    if (profile.strLifecycleStatus === 'Pending Application') {
      throw new HttpError(403, 'Pending applicants must use Applicant Access.');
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

async function createApplicant(body) {
  const {
    personal = {},
    education = {},
    family = {},
    courseId = 1,
    username,
    password,
    confirmedReview
  } = body;

  if (!confirmedReview) {
    throw new HttpError(400, 'You must review and confirm your application details before final submission.');
  }
  const requiredValues = [
    personal.firstName, personal.lastName, personal.dob, personal.email,
    personal.telephone, personal.address1, personal.address2, personal.city,
    personal.postCode, education.highSchool, education.strand, education.gradYear,
    education.gwa, family.emergencyContactName, family.emergencyContactPhone, family.annualIncome,
    username, password
  ];
  if (requiredValues.some((value) => !String(value || '').trim())) {
    throw new HttpError(400, 'Complete all required personal, academic, family, and account fields before submitting.');
  }
  if (String(password).length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters long.');
  }
  const normalizedEmail = String(personal.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }
  const normalizedUsername = String(username).trim();
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(normalizedUsername)) {
    throw new HttpError(400, 'Username must be 3–32 characters and use only letters, numbers, periods, underscores, or hyphens.');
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
  if (existingRows.some((student) => String(student.strUsername || '').toLocaleLowerCase() === normalizedUsername.toLocaleLowerCase())) {
    throw new HttpError(409, 'Username is already taken. Please choose another username.');
  }

  const studentNo = `APP-${new Date().getFullYear()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const applicationReference = `JOI-APP-${new Date().getFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email: normalizedEmail,
    password: String(password),
    email_confirm: true,
    user_metadata: { full_name: `${personal.firstName} ${personal.lastName}`, role: 'applicant', email_verified: false }
  });
  if (authError || !authData.user) {
    throw new HttpError(400, authError?.message || 'Could not create the Supabase Auth account.');
  }

  let createdStudentId = null;
  let createdApplicationId = null;
  try {
    const { data: sessionData, error: sessionError } = await authClient.auth.signInWithPassword({
      email: normalizedEmail,
      password: String(password)
    });
    if (sessionError || !sessionData.session) {
      throw new HttpError(401, 'Your applicant account was created, but an application session could not be established. Sign in with Applicant Access.');
    }

    const systemConfig = await getSystemConfig();
    const parsedYearLevel = Number(education.yearLevel);
    const defaultYearLevel = Number.isInteger(parsedYearLevel)
      ? Math.max(1, Math.min(6, parsedYearLevel))
      : 1;
    const student = await insertOne('tblStudentInformation', {
      authUserId: authData.user.id,
      strAuthEmail: normalizedEmail,
      strStudentNo: studentNo,
      strUsername: normalizedUsername,
      strTitle: personal.title || 'Mr./Ms.',
      strFirstName: String(personal.firstName).trim(),
      strMiddleName: String(personal.middleName || '').trim(),
      strLastName: String(personal.lastName).trim(),
      strAddress1: String(personal.address1).trim(),
      strAddress2: String(personal.address2).trim(),
      strCity: String(personal.city).trim(),
      strCounty: String(personal.county || '').trim(),
      strPostCode: String(personal.postCode).trim(),
      strCountry: personal.country || 'Philippines',
      strTelephone: String(personal.telephone).trim(),
      strAltTelephone: String(personal.altTelephone || '').trim(),
      'hypE-mailAddress': normalizedEmail,
      dtmDOB: personal.dob,
      strUpdatedBy: 'APPLICANT_INTAKE_PORTAL',
      strStudentType: 'Applicant',
      strApplicantClassification: applicantClassification,
      intYearLevel: defaultYearLevel,
      strSemester: systemConfig.strActiveSemester,
      strApplicationStatus: 'Pending Application',
      strEnrollmentStatus: 'Pending Application',
      strLifecycleStatus: 'Pending Application',
      dtmLifecycleChanged: new Date().toISOString(),
      ysnHasINC: 0,
      ysnDeanPreRegReleased: 0,
      ysnMustChangePassword: 0,
      jsonEducationalBg: {
        ...education,
        gwa,
        applicantClassification,
        intendedCourseId: selectedCourse.lngCourseID,
        intendedProgramCode: selectedCourse.strCourseCode
      },
      jsonFamilyInfo: {
        ...family,
        emergencyContactName: String(family.emergencyContactName).trim(),
        emergencyContactPhone: String(family.emergencyContactPhone).trim()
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
      authApplicantUserID: authData.user.id,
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

    return {
      student,
      application,
      course: selectedCourse,
      token: sessionData.session.access_token,
      refreshToken: sessionData.session.refresh_token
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
    const { error: deleteAuthError } = await supabase.auth.admin.deleteUser(authData.user.id);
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

  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-File-Name'
      });
      return res.end();
    }

    if (pathname === '/api/public/courses' && req.method === 'GET') {
      const courses = (await rows('tblCourseList', 'lngCourseID'))
        .filter((course) => APPLICANT_COURSE_CODE_SET.has(String(course.strCourseCode).toUpperCase()))
        .sort((a, b) => APPLICANT_COURSE_CODES.indexOf(a.strCourseCode) - APPLICANT_COURSE_CODES.indexOf(b.strCourseCode));
      return sendJson(res, 200, { courses });
    }

    if (pathname === '/api/auth/verify-employee' && req.method === 'POST') {
      return await verifyEmployee(req, res);
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      return await login(req, res);
    }

    if (pathname === '/api/auth/refresh' && req.method === 'POST') {
      const { refreshToken } = await parseBody(req);
      if (!refreshToken) throw new HttpError(400, 'A refresh token is required.');
      const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session) throw new HttpError(401, 'Your session expired. Please sign in again.');
      return sendJson(res, 200, {
        token: data.session.access_token,
        refreshToken: data.session.refresh_token
      });
    }

    if (pathname === '/api/verify-email' && req.method === 'GET') {
      const token = parsedUrl.searchParams.get('token');
      const baseUrl = getRequestBaseUrl(req);
      try {
        const payload = verifyEmailVerificationToken(token);
        const application = await one('tblAdmissions', 'lngApplicationID', payload.applicationId);
        const student = await one('tblStudentInformation', 'lngStudentID', payload.studentId);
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
          title: 'Your Email Has Been Verified',
          message: "Thank you for verifying your email address. Your application is being reviewed by the Registrar's Office, and you can sign in to Applicant Access anytime to check your status.",
          applicationReference: application.strApplicationReference,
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
          baseUrl
        }));
      }
    }

    if (pathname === '/api/applicant/apply' && req.method === 'POST') {
      const created = await createApplicant(await parseBody(req));
      let emailSent = false;
      let emailError = null;
      try {
        await sendApplicantVerificationEmail({
          req,
          student: created.student,
          application: created.application,
          course: created.course
        });
        emailSent = true;
      } catch (err) {
        emailError = err.message || 'Could not send verification email.';
        console.error(`[EMAIL] Application ${created.application.strApplicationReference} saved, but confirmation email failed:`, emailError);
      }
      return sendJson(res, 201, {
        message: emailSent
          ? 'Application submitted! Please check your email inbox (and spam folder) to verify your email address.'
          : 'Application submitted! Your verification email could not be sent automatically yet—please check server email settings or use Resend Verification Email.',
        token: created.token,
        refreshToken: created.refreshToken,
        studentId: created.student.lngStudentID,
        studentNo: created.student.strStudentNo,
        username: created.student.strUsername,
        applicationReference: created.application.strApplicationReference,
        emailSent,
        emailError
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
      await sendApplicantVerificationEmail({
        req,
        student: principal.student,
        application,
        course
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
      const [links, documentRows, emailVerified] = await Promise.all([
        query(supabase.from('tblLINKStudent_Course').select('lngCourseID').eq('lngStudentID', principal.student.lngStudentID).limit(1)),
        query(
          supabase.from('tblAdmissionDocuments')
            .select('lngDocID,strDocType,strDocumentCategory,strFileName,strMimeType,strStatus,strRemarks,dteUploaded,intSubmissionVersion,strStoragePath')
            .eq('lngStudentID', principal.student.lngStudentID)
            .order('intSubmissionVersion', { ascending: false })
        ),
        isApplicantEmailVerified(application, principal.userId)
      ]);
      const course = links[0] ? await one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null;
      const documents = await withStudentDocumentUrls(documentRows);
      return sendJson(res, 200, {
        application: {
          strApplicationReference: application.strApplicationReference,
          strAdmissionStatus: application.strAdmissionStatus,
          strRegistrarRemarks: application.strRegistrarRemarks,
          jsonCorrectionRequirements: application.jsonCorrectionRequirements,
          dtmSubmitted: application.dtmSubmitted,
          dtmReviewed: application.dtmReviewed,
          emailVerified
        },
        student: {
          ...cleanStudent(principal.student),
          strCourseCode: course?.strCourseCode || null,
          strCourseDescription: course?.strCourseDescription || null
        },
        documents
      });
    }

    if (pathname === '/api/student/change-password' && req.method === 'POST') {
      const principal = await requirePrincipal(req);
      const { studentId, password } = await parseBody(req);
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
        principal.type === 'student' &&
        formType === 'pre-registration' &&
        !['Unofficially Enrolled', 'Officially Enrolled'].includes(student.strLifecycleStatus)
      ) {
        throw new HttpError(403, 'Historical student accounts cannot print current pre-registration forms.');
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
        employeeIds.length
          ? query(supabase.from('tblEmployees').select('lngEmpID,strEmpName').in('lngEmpID', employeeIds))
          : [],
        query(
          supabase.from('tblPayments').select('curAmount')
            .eq('lngStudentID', studentId)
            .eq('strStatus', 'Paid / Verified')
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
      const status = student.strRegistrationStatus === 'Regular'
        ? 'Regular'
        : (student.strRegistrationStatus === 'Irregular' ? 'Irregular' : '');
      const normalizeTitle = (value) => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const sectionByTitle = new Map();
      for (const subject of assignedSubjects) {
        const key = normalizeTitle(subject.strSubjectTitle);
        if (key && !sectionByTitle.has(key)) sectionByTitle.set(key, subject);
      }
      const subjects = status === 'Regular'
        ? curriculumTerm.subjects.map((subject, index) => {
            const assigned = sectionByTitle.get(normalizeTitle(subject.name));
            if (assigned && assigned.intUnits !== subject.units) {
              throw new HttpError(
                409,
                `Unit mismatch for ${subject.name}: curriculum lists ${subject.units}, but the Registrar's schedule lists ${assigned.intUnits}.`
              );
            }
            return {
              ...assigned,
              strSubjectCode: assigned?.strSubjectCode || `${courseCode}-${yearLevel}${parsedTerm.semesterNumber}-${String(index + 1).padStart(2, '0')}`,
              strSubjectTitle: subject.name,
              strSectionName: assigned?.strSectionName || '',
              intLectureUnits: assigned?.intLectureUnits ?? '',
              intLabUnits: assigned?.intLabUnits ?? '',
              intUnits: subject.units,
              intTuitionUnits: subject.units,
              strProfessorName: assigned?.strProfessorName || '',
              strSchedule: assigned?.strSchedule || '',
              strRegisteredBy: assigned?.strRegisteredBy || ''
            };
          })
        : assignedSubjects.map((subject, index) => ({
            ...subject,
            strSubjectCode: subject.strSubjectCode || `${courseCode}-${yearLevel}${parsedTerm.semesterNumber}-${String(index + 1).padStart(2, '0')}`
          }));

      for (const subject of subjects) {
        if (
          subject.intLectureUnits !== ''
          && subject.intLectureUnits !== null
          && subject.intLectureUnits !== undefined
          && subject.intLabUnits !== ''
          && subject.intLabUnits !== null
          && subject.intLabUnits !== undefined
          && Number(subject.intLectureUnits) + Number(subject.intLabUnits) !== Number(subject.intUnits)
        ) {
          throw new HttpError(
            409,
            `Unit mismatch for ${subject.strSubjectCode}: the Registrar's lecture and lab units do not equal the credited units.`
          );
        }
      }
      const tuitionUnits = subjects.reduce((sum, subject) => sum + Number(subject.intTuitionUnits || 0), 0);
      if (tuitionUnits !== curriculumTerm.units) {
        throw new HttpError(
          409,
          `Unit mismatch for ${courseCode}, Year ${yearLevel}, ${parsedTerm.term}: the selected subjects total ${tuitionUnits} units; the supplied curriculum states ${curriculumTerm.units}.`
        );
      }
      const tuitionAmount = tuitionUnits * curriculum.rate;
      const othersAmount = curriculum.others[termIndex];
      const calculatedTotal = tuitionAmount + REGISTRATION_MISC_TOTAL + othersAmount;
      if (calculatedTotal !== curriculumTerm.total) {
        throw new HttpError(
          409,
          `Fee mismatch for ${courseCode}, Year ${yearLevel}, ${parsedTerm.term}: tuition + miscellaneous + other fees is ₱${calculatedTotal.toLocaleString('en-PH')}, but the supplied semester total is ₱${curriculumTerm.total.toLocaleString('en-PH')}.`
        );
      }
      const amountPaid = payments.reduce((sum, payment) => sum + Number(payment.curAmount || 0), 0);
      const sectionNames = [...new Set(subjects.map((subject) => subject.strSectionName).filter(Boolean))];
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
          strGender: student.strGender || '',
          intAge: getStudentAge(student.dtmDOB),
          strSemester: student.strSemester,
          intYearLevel: yearLevel,
          strSection: sectionNames.join(', ')
        },
        course: course ? {
          strCourseCode: course.strCourseCode,
          strCourseDescription: course.strCourseDescription || ''
        } : null,
        registrationPeriodDays: Number(systemConfig.intPreRegistrationValidityDays || 7),
        fees: {
          ratePerUnit: curriculum.rate,
          tuitionUnits,
          tuitionAmount,
          miscellaneous: REGISTRATION_MISC_FEES.map(([label, amount]) => ({ label, amount })),
          miscellaneousTotal: REGISTRATION_MISC_TOTAL,
          otherFees: othersAmount,
          semesterTotal: curriculumTerm.total,
          amountPaid,
          balance: Math.max(0, curriculumTerm.total - amountPaid)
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
      const mimeType = rawContentType === 'image/jpg' ? 'image/jpeg' : rawContentType;
      if (!STUDENT_DOCUMENT_ALLOWED_MIME_TYPES.includes(mimeType)) {
        throw new HttpError(415, 'Admission documents must be uploaded as PDF, PNG, or JPG/JPEG files.');
      }

      const principal = await requirePrincipal(req);
      let student;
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
      const buffer = await readRawBody(req, MAX_STUDENT_DOCUMENT_BYTES);
      const isPdfSig = buffer.length >= 5 && buffer.subarray(0, 1024).indexOf(Buffer.from('%PDF-', 'ascii')) !== -1;
      const isPngSig = buffer.length >= 8
        && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
        && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
      const isJpegSig = buffer.length >= 3
        && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      const detectedMime = isPdfSig ? 'application/pdf' : (isPngSig ? 'image/png' : (isJpegSig ? 'image/jpeg' : null));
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
      const student = await requireActiveStudent(req, studentId);
      if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        throw new HttpError(400, 'Enter a valid payment amount.');
      }
      if (!student.ysnDeanPreRegReleased) {
        throw new HttpError(400, 'Pre-Registration Form has not yet been released. Please await clearance before settling payment.');
      }
      if (!PAYMENT_METHODS.has(paymentMethod)) {
        throw new HttpError(400, 'Select a supported QR Ph payment method.');
      }
      const receipt = decodePaymentReceipt(receiptDataUrl, receiptFileName);
      const reference = referenceNo || `JOI-QR-${new Date().getFullYear()}-${crypto.randomInt(10000, 100000)}`;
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

    if (pathname === '/api/student/inquiry' && req.method === 'POST') {
      const { studentId, category, message } = await parseBody(req);
      if (!studentId || !message) throw new HttpError(400, 'Please enter your inquiry or concern message.');
      await requireActiveStudent(req, studentId);
      await addContact(
        Number(studentId),
        'Student Portal Inquiry & Support',
        `[${category || 'General Inquiry'}] ${message}`
      );
      return sendJson(res, 201, {
        message: 'Your inquiry has been logged and routed to the appropriate office.',
        bundle: await getStudentFullBundle(studentId)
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
      return sendJson(res, 200, {
        bundle,
        application: application ? {
          lngApplicationID: application.lngApplicationID,
          strApplicationReference: application.strApplicationReference,
          strAdmissionStatus: application.strAdmissionStatus,
          strRegistrarRemarks: application.strRegistrarRemarks,
          jsonCorrectionRequirements: application.jsonCorrectionRequirements,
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
      if (!['Pending', 'Correction Required'].includes(application.strAdmissionStatus)) {
        throw new HttpError(409, 'This application is no longer awaiting Registrar review.');
      }
      const student = await one('tblStudentInformation', 'lngStudentID', application.lngStudentID);
      if (!student || student.strLifecycleStatus !== 'Pending Application') {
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
          officialStudentNo = finalizedNo;
          finalized = true;
          if (String(remarks).trim()) {
            await updateOne('tblAdmissions', 'lngApplicationID', application.lngApplicationID, {
              strRegistrarRemarks: String(remarks).trim()
            });
          }

          const html = `<p>Hello ${escapeHtmlText(`${student.strFirstName} ${student.strLastName}`)},</p><p>Your application has been approved. Your Student ID is <strong>${escapeHtmlText(officialStudentNo)}</strong>.</p><p>Your temporary password is <strong>${escapeHtmlText(initialPassword)}</strong>. Sign in through Student Access using your Student ID and this password. You will be required to set a new password before accessing the Student Portal.</p><p>Your account is Unofficially Enrolled. Submit your admission documents and complete enrollment requirements in the Student Portal.</p>`;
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
      await recalculateStudentBalance(student.lngStudentID);
      const updatedStudent = await one('tblStudentInformation', 'lngStudentID', student.lngStudentID);
      const requirements = await getEnrollmentRequirements(updatedStudent);
      if (!requirements.canConfirm) {
        throw new HttpError(409, `Outstanding requirements: ${requirements.requirements.join('; ')}.`);
      }
      const { error } = await supabase.rpc('joi_confirm_student_enrollment', {
        p_student_id: student.lngStudentID,
        p_actor_id: employee.lngEmpID
      });
      if (error) throw error;
      return sendJson(res, 200, { message: `${student.strFirstName} ${student.strLastName} is now Officially Enrolled.` });
    }

    if (pathname === '/api/registrar/set-lifecycle' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, status, reason } = await parseBody(req);
      const { error } = await supabase.rpc('joi_set_student_lifecycle', {
        p_student_id: Number(studentId),
        p_status: status,
        p_reason: String(reason || '').trim(),
        p_actor_id: employee.lngEmpID
      });
      if (error) throw error;
      return sendJson(res, 200, { message: `Student lifecycle status changed to ${status}.` });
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

      if (status === 'Rejected') {
        const name = `${student.strFirstName} ${student.strLastName}`;
        const html = `<p>Hello ${escapeHtmlText(name)},</p><p>Your ${escapeHtmlText(document.strDocType)} submission was rejected and needs to be resubmitted in the Student Portal.</p><p>Registrar remarks: ${escapeHtmlText(remarks)}</p><p>Application and enrollment status are unchanged by this document decision.</p>`;
        try {
          await sendEmail(student['hypE-mailAddress'], 'JOI Academy document resubmission required', html);
        } catch (emailError) {
          throw new HttpError(emailError.status || 502, `Document status was saved, but the rejection email could not be delivered: ${emailError.message}`);
        }
      }
      return sendJson(res, 200, {
        message: `Document marked as ${status}${status === 'Rejected' ? ' and the student was notified by email' : ''}.`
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
      const { paymentId, status, remarks } = await parseBody(req);
      if (!['Paid / Verified', 'Failed / Rejected'].includes(status)) throw new HttpError(400, 'Invalid payment status.');
      const payment = await one('tblPayments', 'lngPaymentID', Number(paymentId));
      if (!payment) throw new HttpError(404, 'Payment record not found.');
      await updateOne('tblPayments', 'lngPaymentID', payment.lngPaymentID, {
        strStatus: status,
        strRemarks: remarks || `Verified by Finance (${status})`,
        lngVerifiedByEmpID: employee.lngEmpID,
        dteVerified: new Date().toISOString()
      });
      const assessment = await recalculateStudentBalance(payment.lngStudentID);
      if (status === 'Paid / Verified') {
        const studentLoads = await query(
          supabase.from('tblStudentSubjectLoad')
            .select('lngLoadID,strStatus')
            .eq('lngStudentID', payment.lngStudentID)
        );
        for (const load of studentLoads) {
          await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
            strStatus: load.strStatus.startsWith('Conditional') ? 'Conditional (INC Grace Period)' : 'Enrolled'
          });
        }
      }
      await addContact(
        payment.lngStudentID,
        'Financial / QR Payment Notification',
        `QR Payment ${payment.strReferenceNo} (PHP ${Number(payment.curAmount).toLocaleString('en-PH', { minimumFractionDigits: 2 })}) marked ${status} by Finance. ${remarks || ''}`,
        employee.lngEmpID
      );
      return sendJson(res, 200, {
        message: status === 'Paid / Verified'
          ? 'Payment approved and verified. Official enrollment still requires Registrar confirmation after all requirements are satisfied.'
          : `Payment marked as ${status}.`,
        balance: assessment?.balance ?? null
      });
    }

    if (pathname === '/api/faculty/encode-grade' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FACULTY']);
      const { loadId, grade, action = 'draft', remarks = '' } = await parseBody(req);
      if (!grade) throw new HttpError(400, 'A grade is required.');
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
      const isINC = String(grade).toUpperCase().includes('INC');
      const status = isINC ? 'INC' : (grade === 'In Progress' ? 'Enrolled' : 'Completed');
      await updateOne('tblStudentSubjectLoad', 'lngLoadID', load.lngLoadID, {
        strGrade: grade,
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
        strNewGrade: grade,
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
        `Faculty encoded grade "${grade}" for ${section.strSubjectCode} (${section.strSubjectTitle}).`,
        employee.lngEmpID
      );
      return sendJson(res, 200, { message: `Grade "${grade}" recorded for ${section.strSubjectCode}.` });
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
        if (!faculty || faculty.strAccess !== 'FACULTY' || faculty.ysnActive !== 1) {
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

    if (pathname === '/api/admin/backup' && req.method === 'POST') {
      await requireRole(req, ['ADMIN']);
      throw new HttpError(501, 'Local SQLite file backups are not available with Supabase. Configure Supabase project backups in the dashboard.');
    }

    if (pathname.startsWith('/api/')) {
      throw new HttpError(404, 'API endpoint not found.');
    }

    const filePath = staticFilePath(pathname);
    if (!filePath) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
      if (['.html', '.js', '.css'].includes(ext)) {
        headers['Cache-Control'] = 'no-store';
      }
      res.writeHead(200, headers);
      return fs.createReadStream(filePath).pipe(res);
    }
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, {
      'Content-Type': MIME_TYPES['.html'],
      'Cache-Control': 'no-store'
    });
    return fs.createReadStream(indexPath).pipe(res);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    console.error('Supabase API error:', error);
    return sendJson(res, status, { error: error.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`J.O.I Academy Supabase API running at http://localhost:${PORT}`);
  if (!isEmailConfigured()) {
    console.warn('[EMAIL] Outbound SMTP is not configured yet. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in .env to deliver real emails.');
  }
});

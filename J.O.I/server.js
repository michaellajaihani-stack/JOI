require('dotenv').config();

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE_URL = process.env.SITE_URL || `http://localhost:${PORT}`;
const PAYMENT_RECEIPT_BUCKET = 'joi-payment-receipts';
const REGISTRATION_FINANCIAL_TEMPLATE_PATH = path.join(__dirname, 'registration-financial-template.png');
const MAX_PAYMENT_RECEIPT_BYTES = 3 * 1024 * 1024;
const PAYMENT_METHODS = new Set([
  'QR Ph Dynamic (GCash)',
  'QR Ph Dynamic (All Banks / InstaPay)'
]);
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
  const { authUserId, ...safeStudent } = student;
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
    notes,
    contacts,
    contactTypes
  ] = await Promise.all([
    recalculateStudentBalance(studentId),
    query(supabase.from('tblLINKStudent_Course').select('*').eq('lngStudentID', studentId)),
    rows('tblCourseList', 'lngCourseID'),
    query(supabase.from('tblStudentSubjectLoad').select('*').eq('lngStudentID', studentId).order('lngLoadID')),
    rows('tblSubjectSections', 'lngSectionID'),
    rows('tblEmployees', 'lngEmpID'),
    query(supabase.from('tblAdmissionDocuments').select('*').eq('lngStudentID', studentId).order('lngDocID', { ascending: false })),
    query(supabase.from('tblPayments').select('*').eq('lngStudentID', studentId).order('lngPaymentID', { ascending: false })),
    query(supabase.from('tblPromissoryNotes').select('*').eq('lngStudentID', studentId).order('lngNoteID', { ascending: false })),
    query(supabase.from('tblContacts').select('*').eq('lngStudentID', studentId).order('lngContactID', { ascending: false })),
    rows('tblContactType', 'lngContactTypeID')
  ]);

  const employeeById = indexBy(employees, 'lngEmpID');
  const courseById = indexBy(courses, 'lngCourseID');
  const sectionById = indexBy(sections, 'lngSectionID');
  const typeById = indexBy(contactTypes, 'lngContactTypeID');
  const linkedCourse = links[0] || null;
  const course = linkedCourse ? courseById.get(String(linkedCourse.lngCourseID)) : null;
  const studentPayments = await withPaymentReceiptUrls(payments);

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
    documents: documents.map((document) => ({
      ...document,
      strReviewerName: employeeById.get(String(document.lngReviewedByEmpID))?.strEmpName || null
    })),
    payments: studentPayments.map((payment) => ({
      ...payment,
      strVerifierName: employeeById.get(String(payment.lngVerifiedByEmpID))?.strEmpName || null
    })),
    promissoryNotes: notes.map((note) => ({
      ...note,
      strLoggedByName: employeeById.get(String(note.lngLoggedByEmpID))?.strEmpName || null
    })),
    contacts: contacts.map((contact) => ({
      lngContactID: contact.lngContactID,
      dteContactDate: contact.dteContactDate,
      memContactDetails: contact.memContactDetails,
      strContactType: typeById.get(String(contact.lngContactTypeID))?.strContactType || null,
      strEmpName: employeeById.get(String(contact.lngEmployeeID))?.strEmpName || null
    }))
  };
}

const VALID_STAFF_ROLES = ['ADMIN', 'REGISTRAR', 'FINANCE', 'FACULTY', 'DEAN'];

const DEFAULT_SYSTEM_CONFIG = {
  lngConfigID: 1,
  strActiveSemester: '1st Semester AY 2026-2027',
  curDefaultPerUnitFee: 1850,
  curDefaultMiscFee: 6850,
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
    promissoryNotes: [],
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
    const [studentRows, payments, notes, employeeRows] = await Promise.all([
      query(
        supabase.from('tblStudentInformation')
          .select('lngStudentID,strStudentNo,strFirstName,strLastName,strEnrollmentStatus,curOutstandingBalance,curMiscFee,ysnHasINC')
          .order('lngStudentID', { ascending: true })
      ),
      rows('tblPayments', 'lngPaymentID'),
      rows('tblPromissoryNotes', 'lngNoteID'),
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
      }).sort((a, b) => Number(a.strStatus !== 'Pending Verification') - Number(b.strStatus !== 'Pending Verification')),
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

  // REGISTRAR and ADMIN share academic/enrollment tables; only ADMIN loads employee accounts, payments, promissory notes, backups, and systemConfig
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
        rows('tblPromissoryNotes', 'lngNoteID'),
        rows('tblEmpJobPosition', 'lngEmpPositionID'),
        rows('tblDatabaseBackups', 'lngBackupID'),
        getSystemConfig()
      ]
    : [Promise.resolve([]), Promise.resolve([]), Promise.resolve([]), Promise.resolve([]), Promise.resolve(null)];

  const [
    [studentRows, courses, sections, loads, documents, contacts, contactTypes, studentCourseLinks, employeeRows, colleges],
    [payments, notes, positions, backups, systemConfig]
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
    }).sort((a, b) => Number(a.strStatus !== 'Pending Review') - Number(b.strStatus !== 'Pending Review')),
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
    overview.promissoryNotes = notes.map((note) => {
      const student = studentById.get(String(note.lngStudentID)) || {};
      return {
        ...note,
        strStudentNo: student.strStudentNo,
        strFirstName: student.strFirstName,
        strLastName: student.strLastName,
        strEnrollmentStatus: student.strEnrollmentStatus,
        strLoggedByName: employeeById.get(String(note.lngLoggedByEmpID))?.strEmpName || null
      };
    }).sort((a, b) => Number(b.lngNoteID) - Number(a.lngNoteID));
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
  const [studentResult, employeeResult] = await Promise.all([
    query(supabase.from('tblStudentInformation').select('*').eq('authUserId', userId).maybeSingle()),
    query(supabase.from('tblEmployees').select('*').eq('authUserId', userId).maybeSingle())
  ]);

  if (studentResult) {
    return {
      userId,
      type: 'student',
      role: studentResult.strStudentType === 'Applicant' ? 'APPLICANT' : 'STUDENT',
      student: studentResult
    };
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
  return principal.student;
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

    const email = profile['hypE-mailAddress'];
    if (!email) {
      throw new HttpError(409, 'This profile needs an email address before it can be linked to Supabase Auth.');
    }
    const { data } = await signIn(email, password);
    const confirmedEmail = String(data.user.email || '').toLocaleLowerCase();
    if (confirmedEmail !== String(email).toLocaleLowerCase()) {
      throw new HttpError(403, 'The Supabase Auth email does not match this profile.');
    }

    await attachAuthUser('tblStudentInformation', 'lngStudentID', profile, data.user.id);
    const role = profile.strStudentType === 'Applicant' ? 'APPLICANT' : 'STUDENT';
    return sendJson(res, 200, {
      token: data.session.access_token,
      refreshToken: data.session.refresh_token,
      userType: 'student',
      role,
      studentId: profile.lngStudentID,
      name: `${profile.strFirstName} ${profile.strLastName}`,
      studentNo: profile.strStudentNo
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
    documents = [],
    courseId = 1,
    username,
    password,
    confirmedReview
  } = body;

  if (!confirmedReview) {
    throw new HttpError(400, 'You must review and confirm your application details before final submission.');
  }
  if (!personal.firstName || !personal.lastName || !username || !password || !personal.email) {
    throw new HttpError(400, 'First Name, Last Name, email, Username, and Password are required.');
  }
  if (String(password).length < 8) {
    throw new HttpError(400, 'Password must be at least 8 characters long.');
  }
  const selectedCourse = await one('tblCourseList', 'lngCourseID', Number(courseId));
  if (!selectedCourse || !APPLICANT_COURSE_CODE_SET.has(String(selectedCourse.strCourseCode).toUpperCase())) {
    throw new HttpError(400, 'Please select one of the approved degree programs.');
  }

  const existingRows = await rows('tblStudentInformation', 'lngStudentID');
  if (existingRows.some((student) => String(student.strUsername || '').toLocaleLowerCase() === String(username).trim().toLocaleLowerCase())) {
    throw new HttpError(409, 'Username is already taken. Please choose another username.');
  }

  const studentNo = `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const { data: authData, error: authError } = await authClient.auth.signUp({
    email: String(personal.email).trim(),
    password: String(password),
    options: {
      data: { full_name: `${personal.firstName} ${personal.lastName}`, role: 'applicant' },
      emailRedirectTo: SITE_URL
    }
  });
  if (authError || !authData.user) {
    throw new HttpError(400, authError?.message || 'Could not create the Supabase Auth account.');
  }
  if (!authData.user.email || !(authData.user.identities || []).length) {
    throw new HttpError(409, 'That email is already registered. Sign in or use the account recovery process.');
  }

  let createdStudentId = null;
  try {
    const student = await insertOne('tblStudentInformation', {
      authUserId: authData.user.id,
      strStudentNo: studentNo,
      strUsername: String(username).trim(),
      strTitle: personal.title || 'Mr./Ms.',
      strFirstName: String(personal.firstName).trim(),
      strMiddleName: personal.middleName || '',
      strLastName: String(personal.lastName).trim(),
      strAddress1: personal.address1 || '121 H.V. Dela Costa Street',
      strAddress2: personal.address2 || 'Salcedo Village',
      strCity: personal.city || 'Makati City',
      strCounty: personal.county || 'Metro Manila',
      strPostCode: personal.postCode || '1209',
      strCountry: personal.country || 'Philippines',
      strTelephone: personal.telephone || '',
      strAltTelephone: personal.altTelephone || '',
      'hypE-mailAddress': String(personal.email).trim(),
      dtmDOB: personal.dob || '2007-01-01',
      strUpdatedBy: 'APPLICANT_INTAKE_PORTAL',
      strStudentType: 'Applicant',
      intYearLevel: Number(education.yearLevel || 1),
      strSemester: '1st Semester AY 2026-2027',
      strApplicationStatus: 'Submitted - Pending Registrar Review',
      strEnrollmentStatus: 'Applicant',
      ysnHasINC: 0,
      ysnDeanPreRegReleased: 0,
      curMiscFee: 6850,
      curOutstandingBalance: 29050,
      jsonEducationalBg: education,
      jsonFamilyInfo: family
    });
    createdStudentId = student.lngStudentID;

    await insertOne('tblLINKStudent_Course', {
      lngStudentID: student.lngStudentID,
      lngCourseID: Number(courseId),
      dteCourseStartDate: new Date().toISOString().slice(0, 10),
      ysnCourseComplete: 0
    });

    const docsToSave = Array.isArray(documents) && documents.length > 0
      ? documents
      : [
          { docType: 'Form 138 (Report Card)', fileName: `${personal.lastName}_Form138.pdf`, fileSize: '1.4 MB' },
          { docType: 'Good Moral Certificate', fileName: `${personal.lastName}_GoodMoral.pdf`, fileSize: '890 KB' },
          { docType: 'Transcript of Records / PSA Birth Cert', fileName: `${personal.lastName}_BirthCert.pdf`, fileSize: '1.1 MB' }
        ];
    const documentRows = docsToSave.map((document) => ({
      lngStudentID: student.lngStudentID,
      strDocType: String(document.docType || 'Other'),
      strFileName: String(document.fileName || 'uploaded-document'),
      strFileSize: document.fileSize || '1.1 MB',
      strStatus: 'Pending Review',
      strRemarks: 'Uploaded via 4-Page Digital Intake Form'
    }));
    await query(supabase.from('tblAdmissionDocuments').insert(documentRows));
    await addContact(
      student.lngStudentID,
      'Admission Document Review (FR-003)',
      `New ${personal.applicantType || 'Applicant'} intake form submitted (${studentNo}). ${documentRows.length} digital admission documents queued for Registrar review.`
    );

    return {
      student,
      token: authData.session?.access_token || null,
      refreshToken: authData.session?.refresh_token || null,
      requiresEmailConfirmation: !authData.session
    };
  } catch (error) {
    if (createdStudentId !== null) {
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
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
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

    if (pathname === '/api/applicant/apply' && req.method === 'POST') {
      const created = await createApplicant(await parseBody(req));
      return sendJson(res, 201, {
        message: 'Application submitted successfully!',
        token: created.token,
        refreshToken: created.refreshToken,
        requiresEmailConfirmation: created.requiresEmailConfirmation,
        studentId: created.student.lngStudentID,
        studentNo: created.student.strStudentNo,
        username: created.student.strUsername
      });
    }

    if (pathname.startsWith('/api/student/dashboard/') && req.method === 'GET') {
      const studentId = pathname.split('/').pop();
      await requireStudent(req, studentId);
      const bundle = await getStudentFullBundle(studentId);
      if (!bundle) throw new HttpError(404, 'Student record not found.');
      return sendJson(res, 200, bundle);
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
      let facultyEmployee = null;
      if (principal.type === 'student') {
        student = await requireStudent(req, studentId);
      } else if (principal.type === 'staff' && principal.role === 'REGISTRAR') {
        student = await one('tblStudentInformation', 'lngStudentID', studentId);
      } else if (principal.type === 'staff' && principal.role === 'FACULTY') {
        facultyEmployee = principal.employee;
        student = await one('tblStudentInformation', 'lngStudentID', studentId);
      } else {
        throw new HttpError(403, 'Only students, Registrar, and assigned Faculty may print registration forms.');
      }
      if (!student) throw new HttpError(404, 'Student record not found.');
      if (
        principal.type === 'student' &&
        formType === 'official-registration' &&
        Number(student.ysnDeanPreRegReleased) !== 1
      ) {
        throw new HttpError(403, 'The Official Registration Form is available after Dean release.');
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
      const sectionIds = [...new Set(loads.map((load) => load.lngSectionID))];
      const sections = sectionIds.length
        ? await query(supabase.from('tblSubjectSections').select('*').in('lngSectionID', sectionIds))
        : [];
      const sectionById = indexBy(sections, 'lngSectionID');

      if (
        facultyEmployee &&
        !sections.some((section) => Number(section.lngFacultyEmpID) === Number(facultyEmployee.lngEmpID))
      ) {
        throw new HttpError(403, 'Faculty may print forms only for students in their assigned sections.');
      }

      const facultyIds = [...new Set(sections.map((section) => section.lngFacultyEmpID).filter(Boolean))];
      const [course, employees] = await Promise.all([
        links[0] ? one('tblCourseList', 'lngCourseID', links[0].lngCourseID) : null,
        facultyIds.length
          ? query(supabase.from('tblEmployees').select('lngEmpID,strEmpName').in('lngEmpID', facultyIds))
          : []
      ]);
      const employeeById = indexBy(employees, 'lngEmpID');
      const subjects = loads.map((load) => {
        const section = sectionById.get(String(load.lngSectionID));
        if (!section) return null;
        const units = Math.max(0, Number(section.intUnits) || 0);
        const code = String(section.strSubjectCode || '').trim().toUpperCase();
        const hasLabCode = /LAB$/.test(code);
        const hasLectureCode = /LEC$/.test(code);
        const hasLabFee = Number(section.curLabFee) > 0;
        const labUnits = hasLabCode ? units : (hasLectureCode ? 0 : (hasLabFee ? Math.min(units, 1) : 0));
        const lectureUnits = hasLabCode ? 0 : (hasLectureCode ? units : units - labUnits);
        return {
          strSubjectCode: section.strSubjectCode,
          strSubjectTitle: section.strSubjectTitle,
          strPrerequisiteCode: section.strPrerequisiteCode || 'NONE',
          strSectionName: section.strSectionName,
          intLectureUnits: lectureUnits,
          intLabUnits: labUnits,
          intUnits: units,
          intTuitionUnits: units,
          strProfessorName: employeeById.get(String(section.lngFacultyEmpID))?.strEmpName || 'TBA',
          strSchedule: section.strSchedule
        };
      }).filter(Boolean);

      return sendJson(res, 200, {
        formType,
        financialTemplateDataUrl: `data:image/png;base64,${fs.readFileSync(REGISTRATION_FINANCIAL_TEMPLATE_PATH).toString('base64')}`,
        student: {
          strStudentNo: student.strStudentNo,
          strFirstName: student.strFirstName,
          strMiddleName: student.strMiddleName,
          strLastName: student.strLastName,
          strEnrollmentStatus: student.strEnrollmentStatus,
          strSemester: student.strSemester,
          intYearLevel: student.intYearLevel,
          ysnDeanPreRegReleased: student.ysnDeanPreRegReleased
        },
        course: course ? {
          strCourseCode: course.strCourseCode,
          strCourseDescription: course.strCourseDescription
        } : null,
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
      const { studentId, docType, fileName, fileSize } = await parseBody(req);
      if (!studentId || !docType || !fileName) {
        throw new HttpError(400, 'Document type and file name are required.');
      }
      await requireStudent(req, studentId);
      await insertOne('tblAdmissionDocuments', {
        lngStudentID: Number(studentId),
        strDocType: docType,
        strFileName: fileName,
        strFileSize: fileSize || '1.2 MB',
        strStatus: 'Pending Review',
        strRemarks: 'Uploaded via Student/Applicant Portal (FR-002)'
      });
      await addContact(
        Number(studentId),
        'Admission Document Review (FR-003)',
        `Student uploaded digital admission document: ${docType} (${fileName}) for Registrar verification.`
      );
      return sendJson(res, 201, {
        message: 'Document uploaded and queued for Registrar review.',
        bundle: await getStudentFullBundle(studentId)
      });
    }

    if (pathname === '/api/student/submit-qr-payment' && req.method === 'POST') {
      const { studentId, amount, paymentMethod, receiptFileName, receiptDataUrl, referenceNo } = await parseBody(req);
      const student = await requireStudent(req, studentId);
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

    if (pathname === '/api/student/promissory-note' && req.method === 'POST') {
      const { studentId, coveredAmount, agreementTerms, deferredDueDate } = await parseBody(req);
      const student = await requireStudent(req, studentId);
      const amount = Number(coveredAmount);
      if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Enter a valid promissory-note amount.');
      if (!deferredDueDate) throw new HttpError(400, 'Select a deferred due date.');
      const reference = `PN-JOI-${new Date().getFullYear()}-${crypto.randomInt(100000, 1000000)}`;
      await insertOne('tblPromissoryNotes', {
        lngStudentID: student.lngStudentID,
        strNoteReferenceNo: reference,
        curCoveredAmount: amount,
        strAgreementTerms: agreementTerms || 'Student promissory note application',
        dteDeferredDueDate: deferredDueDate,
        strStatus: 'Pending',
        lngLoggedByEmpID: null
      });
      await addContact(
        student.lngStudentID,
        'Promissory Note Agreement (FR-005)',
        `Submitted Promissory Note application ${reference} for PHP ${amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}; pending Finance review.`,
        null
      );
      return sendJson(res, 201, {
        message: `Promissory Note application ${reference} submitted for Finance review.`,
        bundle: await getStudentFullBundle(student.lngStudentID)
      });
    }

    if (pathname === '/api/student/inquiry' && req.method === 'POST') {
      const { studentId, category, message } = await parseBody(req);
      if (!studentId || !message) throw new HttpError(400, 'Please enter your inquiry or concern message.');
      await requireStudent(req, studentId);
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
      return sendJson(res, 200, overviewForStaffRole(await getStaffOverview(employee), employee));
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
      await updateOne('tblAdmissionDocuments', 'lngDocID', document.lngDocID, {
        strStatus: status,
        strRemarks: remarks || `Reviewed by Registrar (${status})`,
        lngReviewedByEmpID: employee.lngEmpID,
        dteReviewed: new Date().toISOString()
      });
      await insertOne('tblDocumentHistory', {
        lngDocID: document.lngDocID,
        strStatus: status,
        strRemarks: remarks || '',
        lngActorEmpID: employee.lngEmpID
      });
      const student = await one('tblStudentInformation', 'lngStudentID', document.lngStudentID);
      const pending = await query(
        supabase.from('tblAdmissionDocuments')
          .select('lngDocID')
          .eq('lngStudentID', document.lngStudentID)
          .neq('strStatus', 'Approved')
      );
      if (pending.length === 0 && student.strStudentType === 'Applicant') {
        await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
          strApplicationStatus: 'Docs Verified & Approved',
          strEnrollmentStatus: 'Pre-Registered',
          ysnDeanPreRegReleased: 1,
          dtmLastChanged: new Date().toISOString(),
          strUpdatedBy: 'REGISTRAR'
        });
      } else if (status === 'Rejected') {
        await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
          strApplicationStatus: 'Action Required: Document Rejected',
          dtmLastChanged: new Date().toISOString(),
          strUpdatedBy: 'REGISTRAR'
        });
      }
      const email = student['hypE-mailAddress'] || 'student@joi.edu.ph';
      await addContact(
        student.lngStudentID,
        'Admission Document Review (FR-003)',
        `[EMAIL NOTIFICATION] Admission Document "${document.strDocType}" (${document.strFileName}) marked ${status.toUpperCase()} for ${email}. Remarks: ${remarks || 'Verified by Office of the Registrar.'}`,
        employee.lngEmpID
      );
      return sendJson(res, 200, {
        message: `Document marked as ${status}. Notification recorded for ${email}.`
      });
    }

    if (pathname === '/api/registrar/dean-approval' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'REGISTRAR']);
      const { studentId, releasePreReg, enrollmentStatus } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      const status = enrollmentStatus || (student.ysnHasINC ? 'Conditionally Enrolled (INC)' : 'Pre-Registered');
      await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
        ysnDeanPreRegReleased: releasePreReg ? 1 : 0,
        strEnrollmentStatus: status,
        strApplicationStatus: 'Approved',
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
      const { studentId, enrollmentStatus, applicationStatus, yearLevel, hasINC, incSubject } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      const patch = {
        dtmLastChanged: new Date().toISOString(),
        strUpdatedBy: `${employee.strAccess}_${employee.strEmpCode || employee.lngEmpID}`
      };
      if (enrollmentStatus) patch.strEnrollmentStatus = enrollmentStatus;
      if (applicationStatus) patch.strApplicationStatus = applicationStatus;
      if (yearLevel !== undefined && yearLevel !== '') patch.intYearLevel = Number(yearLevel);
      if (hasINC !== undefined) patch.ysnHasINC = Number(hasINC) ? 1 : 0;
      if (incSubject !== undefined) patch.strINCSubject = String(incSubject);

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
      if (body.sectionId) {
        const existing = await one('tblSubjectSections', 'lngSectionID', Number(body.sectionId));
        if (!existing) throw new HttpError(404, 'Section not found.');
        const patch = {
          lngCourseID: body.courseId ? Number(body.courseId) : existing.lngCourseID,
          strSubjectCode: body.subjectCode ? String(body.subjectCode).trim().toUpperCase() : existing.strSubjectCode,
          strSubjectTitle: body.subjectTitle ? String(body.subjectTitle).trim() : existing.strSubjectTitle,
          intUnits: body.units ? Number(body.units) : existing.intUnits,
          strSectionName: body.sectionName ? String(body.sectionName).trim() : existing.strSectionName,
          strSchedule: body.schedule || existing.strSchedule,
          strRoom: body.room || existing.strRoom,
          lngFacultyEmpID: existing.lngFacultyEmpID,
          strPrerequisiteCode: body.prerequisiteCode || 'NONE',
          intMaxCapacity: Number(body.maxCapacity || existing.intMaxCapacity || 35),
          curPerUnitFee: body.perUnitFee !== undefined ? Number(body.perUnitFee) : existing.curPerUnitFee,
          curLabFee: body.labFee !== undefined ? Number(body.labFee) : existing.curLabFee
        };
        const section = await updateOne('tblSubjectSections', 'lngSectionID', existing.lngSectionID, patch);
        return sendJson(res, 200, { message: `Updated section ${section.strSubjectCode} (${section.strSectionName}).` });
      }
      if (!body.subjectCode || !body.subjectTitle) throw new HttpError(400, 'Subject code and title are required.');
      const config = await getSystemConfig();
      const section = await insertOne('tblSubjectSections', {
        lngCourseID: Number(body.courseId || 1),
        strSubjectCode: String(body.subjectCode).trim().toUpperCase(),
        strSubjectTitle: String(body.subjectTitle).trim(),
        intUnits: Number(body.units || 3),
        strSectionName: body.sectionName || 'BSCOE 3-1',
        strSchedule: body.schedule || 'MWF 02:00 PM - 03:30 PM',
        strRoom: body.room || 'Salcedo Hall 301',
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
      await recalculateStudentBalance(payment.lngStudentID);
      if (status === 'Paid / Verified') {
        const student = await one('tblStudentInformation', 'lngStudentID', payment.lngStudentID);
        const assignedStudentNo = String(student.strStudentNo).startsWith('APP-')
          ? `2026-00${100 + Number(student.lngStudentID)}`
          : student.strStudentNo;
        await updateOne('tblStudentInformation', 'lngStudentID', student.lngStudentID, {
          strEnrollmentStatus: 'Officially Enrolled',
          strStudentType: student.strStudentType === 'Applicant' ? 'Returning' : student.strStudentType,
          strStudentNo: assignedStudentNo,
          dtmLastChanged: new Date().toISOString(),
          strUpdatedBy: 'FINANCE_QR_VERIFIED'
        });
        const studentLoads = await query(
          supabase.from('tblStudentSubjectLoad')
            .select('lngLoadID,strStatus')
            .eq('lngStudentID', student.lngStudentID)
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
          ? 'Payment verified and student tagged as Officially Enrolled.'
          : `Payment marked as ${status}.`
      });
    }

    if (pathname === '/api/finance/review-promissory-note' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FINANCE']);
      const { noteId, status, remarks = '' } = await parseBody(req);
      if (!['Approved', 'Rejected'].includes(status)) throw new HttpError(400, 'Invalid promissory-note status.');
      const note = await one('tblPromissoryNotes', 'lngNoteID', Number(noteId));
      if (!note) throw new HttpError(404, 'Promissory Note not found.');
      await updateOne('tblPromissoryNotes', 'lngNoteID', note.lngNoteID, {
        strStatus: status,
        strAgreementTerms: `${note.strAgreementTerms}${remarks ? ` | Finance remarks: ${remarks}` : ''}`,
        lngLoggedByEmpID: employee.lngEmpID
      });
      await addContact(
        note.lngStudentID,
        'Promissory Note Agreement (FR-005)',
        `Promissory Note ${note.strNoteReferenceNo} marked ${status} by Finance.${remarks ? ` Remarks: ${remarks}` : ''}`,
        employee.lngEmpID
      );
      return sendJson(res, 200, { message: `Promissory Note ${note.strNoteReferenceNo} marked ${status}.` });
    }

    if (pathname === '/api/finance/promissory-note' && req.method === 'POST') {
      const employee = await requireRole(req, ['ADMIN', 'FINANCE']);
      const { studentId, coveredAmount, agreementTerms, deferredDueDate } = await parseBody(req);
      const student = await one('tblStudentInformation', 'lngStudentID', Number(studentId));
      if (!student) throw new HttpError(404, 'Student not found.');
      const reference = `PN-JOI-${new Date().getFullYear()}-${crypto.randomInt(1000, 10000)}`;
      const amount = Number(coveredAmount || student.curOutstandingBalance || 15000);
      const dueDate = deferredDueDate || `${new Date().getFullYear()}-12-15`;
      await insertOne('tblPromissoryNotes', {
        lngStudentID: student.lngStudentID,
        strNoteReferenceNo: reference,
        curCoveredAmount: amount,
        strAgreementTerms: agreementTerms || 'Approved paper Promissory Note with deferred installment schedule.',
        dteDeferredDueDate: dueDate,
        strStatus: 'Approved',
        lngLoggedByEmpID: employee.lngEmpID
      });
      await addContact(
        student.lngStudentID,
        'Promissory Note Agreement (FR-005)',
        `Logged approved paper Promissory Note ${reference} covering PHP ${amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} (Due: ${dueDate}).`,
        employee.lngEmpID
      );
      return sendJson(res, 201, { message: `Promissory Note ${reference} recorded.` });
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

    if (pathname === '/api/admin/system-config' && req.method === 'POST') {
      const actor = await requireRole(req, ['ADMIN']);
      const { activeSemester, defaultPerUnitFee, defaultMiscFee, applicationsOpen } = await parseBody(req);
      if (!activeSemester || !String(activeSemester).trim()) {
        throw new HttpError(400, 'Active semester label is required.');
      }
      const payload = {
        strActiveSemester: String(activeSemester).trim(),
        curDefaultPerUnitFee: Number(defaultPerUnitFee || 1850),
        curDefaultMiscFee: Number(defaultMiscFee || 6850),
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
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return fs.createReadStream(filePath).pipe(res);
    }
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
    return fs.createReadStream(indexPath).pipe(res);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    console.error('Supabase API error:', error);
    return sendJson(res, status, { error: error.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`J.O.I Academy Supabase API running at http://localhost:${PORT}`);
});

#!/usr/bin/env node
/* =========================================================================
   J.O.I ACADEMY — HISTORICAL ACADEMIC RECORDS SEEDER
   Seeds realistic completed prior-semester subject loads and Dean-approved
   grades (1.00–3.00) in tblStudentSubjectLoad ONLY for Old / Continuing /
   Graduated / Returning / Transfer students.
   Strictly keeps New Applicants and incoming 2026XXXX freshmen empty of
   historical grades.
   ========================================================================= */

require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const CURRICULUM = require('./registration-curriculum.json');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in J.O.I/.env.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const ACTIVE_YEAR = 2026;
const ACTIVE_TERM = '1st Semester AY 2026-2027';
const HIST_SECTION_NAME = 'HIST-ARCHIVE';
const SUBJECTS_PER_PRIOR_TERM = 5;

// Weighted realistic collegiate passing grades (1.00 to 3.00)
const GRADE_POOL = [
  '1.00',
  '1.25', '1.25',
  '1.50', '1.50', '1.50',
  '1.75', '1.75', '1.75',
  '2.00', '2.00', '2.00',
  '2.25', '2.25',
  '2.50', '2.50',
  '2.75',
  '3.00'
];

async function fetchAll(table, orderCol) {
  const out = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(orderCol, { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return out;
}

function deterministicHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function getStudentEntryYear(student) {
  const raw = String(student.strStudentNo || '').trim();
  if (/^20\d{6}$/.test(raw)) {
    return Number(raw.slice(0, 4));
  }
  return ACTIVE_YEAR;
}

function isEligibleForHistoricalRecords(student) {
  const lifecycle = String(student.strLifecycleStatus || '').trim();
  const studentType = String(student.strStudentType || '').trim();
  const classification = String(student.strApplicantClassification || '').trim();
  const entryYear = getStudentEntryYear(student);

  // Never seed historical records for pending applicants
  if (lifecycle === 'Pending Application' || studentType === 'Applicant') {
    return false;
  }

  // Old / Continuing students with Student ID starting before 2026 (2021XXXX-2025XXXX)
  if (entryYear < ACTIVE_YEAR) {
    return true;
  }

  // Graduated students always have prior academic history
  if (lifecycle === 'Graduated') {
    return true;
  }

  // Returning or Transfer students (enrolled/continuing, not pending)
  if (studentType === 'Returning' || classification === 'Transferee') {
    return true;
  }

  // Incoming 2026XXXX New Applicants / Freshmen stay clean/empty of historical grades
  return false;
}

function computePriorTerms(student) {
  const lifecycle = String(student.strLifecycleStatus || '').trim();
  const entryYear = getStudentEntryYear(student);
  const yearLevel = Math.max(1, Math.min(5, Number(student.intYearLevel) || 1));

  // Build ordered list of { termLabel, curriculumTermKey } from oldest to most recent prior semester
  const completedYears = lifecycle === 'Graduated'
    ? Math.min(4, Math.max(2, ACTIVE_YEAR - entryYear + 1))
    : Math.max(0, Math.min(4, ACTIVE_YEAR - entryYear));

  const terms = [];
  if (completedYears > 0) {
    const startAy = ACTIVE_YEAR - completedYears;
    for (let yrOffset = 0; yrOffset < completedYears; yrOffset += 1) {
      const ayStart = startAy + yrOffset;
      const ayEnd = ayStart + 1;
      const currYear = Math.min(4, yrOffset + 1);
      terms.push({
        termLabel: `1st Semester AY ${ayStart}-${ayEnd}`,
        curriculumKey: `${currYear}-1`
      });
      terms.push({
        termLabel: `2nd Semester AY ${ayStart}-${ayEnd}`,
        curriculumKey: `${currYear}-2`
      });
    }
  } else {
    // 2026 Transferee or Returning student entering in 2026: 1 prior credited semester
    const currYear = Math.min(4, Math.max(1, yearLevel));
    terms.push({
      termLabel: `2nd Semester AY ${ACTIVE_YEAR - 1}-${ACTIVE_YEAR}`,
      curriculumKey: `${currYear}-1`
    });
  }

  return terms;
}

async function main() {
  console.log('Loading Supabase academic tables...');
  const [students, links, courses, catalogRows, sectionRows, existingLoads, employees] = await Promise.all([
    fetchAll('tblStudentInformation', 'lngStudentID'),
    fetchAll('tblLINKStudent_Course', 'lngLinkID'),
    fetchAll('tblCourseList', 'lngCourseID'),
    fetchAll('tblSubjectCatalog', 'lngSubjectID'),
    fetchAll('tblSubjectSections', 'lngSectionID'),
    fetchAll('tblStudentSubjectLoad', 'lngLoadID'),
    fetchAll('tblEmployees', 'lngEmpID')
  ]);

  const courseById = new Map(courses.map((c) => [String(c.lngCourseID), c]));
  const linkByStudentId = new Map();
  for (const link of links) {
    if (!linkByStudentId.has(String(link.lngStudentID))) {
      linkByStudentId.set(String(link.lngStudentID), link);
    }
  }
  const catalogByCode = new Map(catalogRows.map((c) => [String(c.strSubjectCode).toUpperCase(), c]));

  const deanByCollegeId = new Map();
  const facultyByCollegeId = new Map();
  for (const emp of employees) {
    if (emp.ysnActive === 0) continue;
    const cid = String(emp.lngCollegeID || '');
    if (emp.strAccess === 'DEAN' && cid && !deanByCollegeId.has(cid)) {
      deanByCollegeId.set(cid, emp);
    }
    if (emp.strAccess === 'FACULTY' && cid) {
      if (!facultyByCollegeId.has(cid)) facultyByCollegeId.set(cid, []);
      facultyByCollegeId.get(cid).push(emp);
    }
  }

  // Index existing HIST-ARCHIVE sections by subject code
  const histSectionByCode = new Map();
  for (const sec of sectionRows) {
    if (String(sec.strSectionName || '').toUpperCase() === HIST_SECTION_NAME) {
      histSectionByCode.set(String(sec.strSubjectCode).toUpperCase(), sec);
    }
  }

  // Track existing (studentId, term) and (studentId, sectionId, term) to ensure idempotency
  const existingLoadKeys = new Set();
  const existingTermsByStudent = new Map();
  for (const load of existingLoads) {
    existingLoadKeys.add(`${load.lngStudentID}|${load.lngSectionID}|${load.strTerm}`);
    const sid = String(load.lngStudentID);
    if (!existingTermsByStudent.has(sid)) existingTermsByStudent.set(sid, new Set());
    existingTermsByStudent.get(sid).add(load.strTerm);
  }

  // Ensure HIST-ARCHIVE sections exist for the first SUBJECTS_PER_PRIOR_TERM subjects of each curriculum term
  const sectionsToCreate = [];
  for (const [courseCode, prog] of Object.entries(CURRICULUM)) {
    const course = courses.find((c) => String(c.strCourseCode || '').toUpperCase() === courseCode.toUpperCase());
    if (!course) continue;
    const collegeFaculty = facultyByCollegeId.get(String(course.lngCollegeID || '')) || [];

    for (const [termKey, termData] of Object.entries(prog.terms || {})) {
      const [yStr, sStr] = termKey.split('-');
      const subjects = (termData.subjects || []).slice(0, SUBJECTS_PER_PRIOR_TERM);
      subjects.forEach((subj, idx) => {
        const subjectCode = `${courseCode}-${yStr}${sStr}-${String(idx + 1).padStart(2, '0')}`;
        const upperCode = subjectCode.toUpperCase();
        if (histSectionByCode.has(upperCode)) return;
        const catalog = catalogByCode.get(upperCode);
        const faculty = collegeFaculty.length ? collegeFaculty[idx % collegeFaculty.length] : null;
        sectionsToCreate.push({
          lngSubjectID: catalog?.lngSubjectID || null,
          lngCourseID: course.lngCourseID,
          strSubjectCode: subjectCode,
          strSubjectTitle: subj.name,
          intUnits: Number(subj.units) || 3,
          strSectionName: HIST_SECTION_NAME,
          strSchedule: 'Historical Record',
          strRoom: 'Archive',
          lngFacultyEmpID: faculty?.lngEmpID || null,
          strPrerequisiteCode: 'NONE',
          intMaxCapacity: 999,
          intEnrolledCount: 0,
          curPerUnitFee: Number(prog.rate) || 1850,
          curLabFee: 0
        });
        histSectionByCode.set(upperCode, null); // reserve
      });
    }
  }

  if (sectionsToCreate.length > 0) {
    console.log(`Creating ${sectionsToCreate.length} historical archive subject sections...`);
    for (let i = 0; i < sectionsToCreate.length; i += 100) {
      const batch = sectionsToCreate.slice(i, i + 100);
      const { data, error } = await supabase
        .from('tblSubjectSections')
        .insert(batch)
        .select('*');
      if (error) throw new Error(`Failed creating archive sections at ${i}: ${error.message}`);
      for (const sec of data || []) {
        histSectionByCode.set(String(sec.strSubjectCode).toUpperCase(), sec);
      }
    }
  }

  // Build historical loads ONLY for eligible Old / Continuing / Graduated / Transfer / Returning students
  const loadsToInsert = [];
  let eligibleCount = 0;
  let skippedFreshmenCount = 0;

  for (const student of students) {
    if (!isEligibleForHistoricalRecords(student)) {
      skippedFreshmenCount += 1;
      continue;
    }

    const link = linkByStudentId.get(String(student.lngStudentID));
    const course = link ? courseById.get(String(link.lngCourseID)) : null;
    const courseCode = String(course?.strCourseCode || '').toUpperCase();
    const prog = CURRICULUM[courseCode];
    if (!course || !prog) continue;

    eligibleCount += 1;
    const dean = deanByCollegeId.get(String(course.lngCollegeID || '')) || null;
    const collegeFaculty = facultyByCollegeId.get(String(course.lngCollegeID || '')) || [];
    const priorTerms = computePriorTerms(student);
    const existingStudentTerms = existingTermsByStudent.get(String(student.lngStudentID)) || new Set();

    for (const { termLabel, curriculumKey } of priorTerms) {
      if (termLabel === ACTIVE_TERM) continue;
      // If student already has completed records for this exact prior term, skip duplicating
      if (existingStudentTerms.has(termLabel)) continue;

      const termData = prog.terms?.[curriculumKey];
      if (!termData || !Array.isArray(termData.subjects)) continue;
      const [yStr, sStr] = curriculumKey.split('-');
      const subjects = termData.subjects.slice(0, SUBJECTS_PER_PRIOR_TERM);

      subjects.forEach((subj, idx) => {
        const subjectCode = `${courseCode}-${yStr}${sStr}-${String(idx + 1).padStart(2, '0')}`;
        const sec = histSectionByCode.get(subjectCode.toUpperCase());
        if (!sec) return;
        const key = `${student.lngStudentID}|${sec.lngSectionID}|${termLabel}`;
        if (existingLoadKeys.has(key)) return;
        existingLoadKeys.add(key);

        const hash = deterministicHash(`${student.strStudentNo || student.lngStudentID}|${termLabel}|${subjectCode}`);
        const grade = GRADE_POOL[hash % GRADE_POOL.length];
        const faculty = collegeFaculty.length ? collegeFaculty[idx % collegeFaculty.length] : null;

        loadsToInsert.push({
          lngStudentID: student.lngStudentID,
          lngSectionID: sec.lngSectionID,
          strTerm: termLabel,
          strStatus: 'Completed',
          strGrade: grade,
          strGradeState: 'Dean Approved',
          strGradeRemarks: 'Historical academic record (Prior Semester)',
          lngSubmittedByEmpID: faculty?.lngEmpID || null,
          lngDeanByEmpID: dean?.lngEmpID || null
        });
      });
    }
  }

  console.log(`Eligible old/continuing/graduated/transfer students: ${eligibleCount}`);
  console.log(`Skipped new applicants / incoming 2026 freshmen: ${skippedFreshmenCount}`);
  console.log(`Inserting ${loadsToInsert.length} Dean-approved historical subject load rows...`);

  let inserted = 0;
  for (let i = 0; i < loadsToInsert.length; i += 200) {
    const batch = loadsToInsert.slice(i, i + 200);
    const { error } = await supabase
      .from('tblStudentSubjectLoad')
      .upsert(batch, { onConflict: 'lngStudentID,lngSectionID,strTerm', ignoreDuplicates: true });
    if (error) throw new Error(`Failed inserting historical loads at ${i}: ${error.message}`);
    inserted += batch.length;
  }

  console.log(`Done! Seeded ${inserted} historical subject load rows.`);
}

main().catch((err) => {
  console.error('[SEED HISTORY ERROR]', err.message || err);
  process.exit(1);
});

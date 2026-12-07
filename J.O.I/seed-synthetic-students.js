#!/usr/bin/env node
/* =========================================================================
   JEWEL OF INTELLECT (J.O.I) ACADEMY — SYNTHETIC STUDENT POPULATION SEEDER
   Deterministic, idempotent, resumable 600-identity population & verifier.

   Usage:
     npm run seed:students -- --dry-run
     npm run seed:students -- --apply
     npm run seed:students -- --verify
     npm run seed:students -- --cleanup
   ========================================================================= */

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');

const DATASET_MARKER = 'SYNTHETIC_DEMO_V1';
const SYNTHETIC_SECTION_PREFIX = 'SYN-';
const ALLOWED_DEMO_PROJECT_HOSTS = new Set([
  'itqrzlpdywsxfcelksaz.supabase.co',
  'localhost',
  '127.0.0.1'
]);

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const PRIVATE_DIR = path.join(__dirname, 'private');
const FULL_MANIFEST_PATH = path.join(PRIVATE_DIR, 'synthetic-student-credentials.csv');
const SAMPLE_MANIFEST_PATH = path.join(PRIVATE_DIR, 'demo-credentials-sample.csv');

const ACTIVE_TERM = '1st Semester AY 2026-2027';
const PRIOR_TERMS = ['2nd Semester AY 2025-2026', '1st Semester AY 2025-2026'];

const COLLEGE_QUOTAS = [
  {
    code: 'TECH',
    programs: ['BSCOE', 'BSCS', 'BSIT', 'BSIE', 'BSARCH'],
    counts: {
      'Officially Enrolled': 100,
      'Unofficially Enrolled': 34,
      'Pending Application': 34,
      'Dropped': 10,
      'Graduated': 12,
      'Transferred': 10
    }
  },
  {
    code: 'BUS',
    programs: ['BSBA-FM', 'BSA', 'BSBA-MM', 'BSHM'],
    counts: {
      'Officially Enrolled': 80,
      'Unofficially Enrolled': 26,
      'Pending Application': 26,
      'Dropped': 8,
      'Graduated': 12,
      'Transferred': 8
    }
  },
  {
    code: 'AHS',
    programs: ['BSN', 'BSMT', 'BSPHARM', 'BSPSYCH'],
    counts: {
      'Officially Enrolled': 80,
      'Unofficially Enrolled': 26,
      'Pending Application': 26,
      'Dropped': 8,
      'Graduated': 12,
      'Transferred': 8
    }
  },
  {
    code: 'APE',
    programs: ['BSCRIM', 'AB-COMM'],
    counts: {
      'Officially Enrolled': 40,
      'Unofficially Enrolled': 14,
      'Pending Application': 14,
      'Dropped': 4,
      'Graduated': 4,
      'Transferred': 4
    }
  }
];

const STATUS_ORDER = [
  'Officially Enrolled',
  'Unofficially Enrolled',
  'Pending Application',
  'Dropped',
  'Graduated',
  'Transferred'
];

const FIRST_NAMES_M = [
  'Miguel', 'Rafael', 'Gabriel', 'Mateo', 'Daniel', 'Lorenzo', 'Lucas', 'Adrian',
  'Paolo', 'Marco', 'Enzo', 'Carlo', 'Andres', 'Joaquin', 'Diego', 'Nathan',
  'Joshua', 'Christian', 'Kenneth', 'Jericho', 'Francis', 'Vincent', 'Angelo', 'Emmanuel',
  'Dominic', 'Sebastian', 'Elijah', 'Julian', 'Patrick', 'Raymond', 'Alfonso', 'Arturo',
  'Benoit', 'Cedric', 'Dante', 'Eduardo', 'Ferdinand', 'Gideon', 'Hector', 'Ignacio'
];

const FIRST_NAMES_F = [
  'Maria', 'Sofia', 'Camille', 'Isabella', 'Gabriela', 'Beatriz', 'Clarisse', 'Andrea',
  'Patricia', 'Nicole', 'Bianca', 'Francesca', 'Katrina', 'Therese', 'Angelica', 'Mikaela',
  'Danica', 'Clarissa', 'Jillian', 'Marisol', 'Valerie', 'Hannah', 'Samantha', 'Victoria',
  'Alyssa', 'Denise', 'Erica', 'Felicia', 'Giselle', 'Helena', 'Irene', 'Jasmine',
  'Kristine', 'Larissa', 'Monique', 'Nadine', 'Olivia', 'Pauline', 'Regina', 'Teresita'
];

const MIDDLE_AND_LAST_NAMES = [
  'Santos', 'Reyes', 'Cruz', 'Bautista', 'Ocampo', 'Garcia', 'Mendoza', 'Torres',
  'Tomas', 'Andres', 'Marquez', 'Navarro', 'Villanueva', 'Salazar', 'Ramos', 'Aquino',
  'Castillo', 'De Leon', 'Del Rosario', 'Fernandez', 'Flores', 'Gonzales', 'Guzman', 'Hernandez',
  'Jimenez', 'Lopez', 'Luna', 'Mercado', 'Morales', 'Natividad', 'Ortega', 'Padilla',
  'Pascual', 'Perez', 'Pineda', 'Quintero', 'Rivera', 'Robles', 'Romero', 'Rosales',
  'Santiago', 'Serrano', 'Soriano', 'Tolentino', 'Valdez', 'Vargas', 'Velasco', 'Vergara',
  'Zamora', 'Alvarez', 'Cabrera', 'Corpuz', 'Dizon', 'Espiritu', 'Evangelista', 'Francisco'
];

const CITIES = [
  { city: 'Makati City', county: 'Metro Manila', barangay: 'Barangay Bel-Air', postCode: '1209' },
  { city: 'Makati City', county: 'Metro Manila', barangay: 'Barangay San Lorenzo', postCode: '1223' },
  { city: 'Taguig City', county: 'Metro Manila', barangay: 'Fort Bonifacio', postCode: '1634' },
  { city: 'Quezon City', county: 'Metro Manila', barangay: 'Barangay Loyola Heights', postCode: '1108' },
  { city: 'Quezon City', county: 'Metro Manila', barangay: 'Barangay Diliman', postCode: '1101' },
  { city: 'Pasig City', county: 'Metro Manila', barangay: 'Barangay Kapitolyo', postCode: '1603' },
  { city: 'Mandaluyong City', county: 'Metro Manila', barangay: 'Barangay Wack-Wack', postCode: '1555' },
  { city: 'Manila', county: 'Metro Manila', barangay: 'Barangay Malate', postCode: '1004' },
  { city: 'Paranaque City', county: 'Metro Manila', barangay: 'Barangay BF Homes', postCode: '1720' },
  { city: 'Muntinlupa City', county: 'Metro Manila', barangay: 'Barangay Alabang', postCode: '1780' },
  { city: 'Las Pinas City', county: 'Metro Manila', barangay: 'Barangay Talon Uno', postCode: '1747' },
  { city: 'Marikina City', county: 'Metro Manila', barangay: 'Barangay Concepcion Uno', postCode: '1807' },
  { city: 'San Juan City', county: 'Metro Manila', barangay: 'Barangay Greenhills', postCode: '1502' },
  { city: 'Pasay City', county: 'Metro Manila', barangay: 'Barangay San Isidro', postCode: '1300' },
  { city: 'Antipolo City', county: 'Rizal', barangay: 'Barangay Dela Paz', postCode: '1870' },
  { city: 'Bacoor City', county: 'Cavite', barangay: 'Barangay Molino III', postCode: '4102' },
  { city: 'Santa Rosa City', county: 'Laguna', barangay: 'Barangay Balibago', postCode: '4026' },
  { city: 'Malolos City', county: 'Bulacan', barangay: 'Barangay Mojon', postCode: '3000' }
];

const STREETS = [
  'H.V. Dela Costa Street', 'Valero Street', 'Leviste Street', 'Rufino Street',
  'Katipunan Avenue', 'Shaw Boulevard', 'Ortigas Avenue', 'Taft Avenue',
  'Aguirre Avenue', 'Alabang-Zapote Road', 'Marcos Highway', 'Aurora Boulevard',
  'Timog Avenue', 'Tomas Morato Avenue', 'Jupiter Street', 'Sen. Gil Puyat Avenue'
];

const HIGH_SCHOOLS = [
  'Makati Science High School',
  'Manila Science High School',
  'Quezon City Science High School',
  'Pasig City Science High School',
  'Taguig Science High School',
  'Philippine Science High School Main Campus',
  'Marikina Science High School',
  'San Juan National High School',
  'Muntinlupa Science High School',
  'Paranaque National High School',
  'Las Pinas City National Science High School',
  'Rizal National Science High School',
  'Cavite National High School',
  'Laguna Science Integrated High School',
  'Bulacan State Laboratory High School',
  'St. Jude Catholic High School',
  'San Beda Alabang Senior High School',
  'Lourdes School of Mandaluyong'
];

const PREVIOUS_COLLEGES = [
  'Polytechnic College of Makati',
  'Metro Manila Institute of Technology',
  'Southern Luzon State College',
  'Pasig Valley College',
  'Laguna Polytechnic Institute',
  'Rizal Technological College'
];

const OCCUPATIONS = [
  'Civil Engineer', 'Certified Public Accountant', 'Registered Nurse', 'Software Developer',
  'Public School Teacher', 'Small Business Owner', 'Mechanical Engineer', 'Bank Manager',
  'Pharmacist', 'Architect', 'Operations Manager', 'Human Resources Officer',
  'Logistics Coordinator', 'Administrative Officer', 'Marketing Specialist', 'Electrician',
  'Medical Technologist', 'Government Employee', 'Sales Supervisor', 'IT Consultant'
];

const INCOME_BRACKETS = [
  'Below PHP 300,000',
  'PHP 300,000 - PHP 600,000',
  'PHP 600,000 - PHP 900,000',
  'Above PHP 900,000'
];

const STRAND_BY_COLLEGE = {
  TECH: ['STEM', 'ICT / TVL'],
  BUS: ['ABM', 'STEM'],
  AHS: ['STEM', 'HUMSS'],
  APE: ['HUMSS', 'ABM']
};

const PROGRAM_SUBJECTS = {
  BSCOE: [
    { code: 'SYN-COE101', title: 'Computer Engineering Fundamentals', units: 3, lab: 900, schedule: 'MWF 08:00 AM - 09:00 AM', room: 'Salcedo Hall 201' },
    { code: 'SYN-COE201', title: 'Digital Logic & Microprocessors', units: 3, lab: 1200, schedule: 'TTH 09:00 AM - 10:30 AM', room: 'EngLab 202' }
  ],
  BSCS: [
    { code: 'SYN-CS101', title: 'Data Structures & Discrete Math', units: 3, lab: 800, schedule: 'MWF 09:00 AM - 10:00 AM', room: 'CompLab 301' },
    { code: 'SYN-CS201', title: 'Operating Systems & Architecture', units: 3, lab: 900, schedule: 'TTH 10:30 AM - 12:00 PM', room: 'CompLab 302' }
  ],
  BSIT: [
    { code: 'SYN-IT101', title: 'Web Application Development', units: 3, lab: 1000, schedule: 'MWF 10:00 AM - 11:00 AM', room: 'CompLab 205' },
    { code: 'SYN-IT201', title: 'Enterprise Networking & Security', units: 3, lab: 1100, schedule: 'TTH 01:00 PM - 02:30 PM', room: 'NetLab 206' }
  ],
  BSIE: [
    { code: 'SYN-IE101', title: 'Industrial Systems & Ergonomics', units: 3, lab: 600, schedule: 'MWF 11:00 AM - 12:00 PM', room: 'Salcedo Hall 204' },
    { code: 'SYN-IE201', title: 'Operations Research & Supply Chain', units: 3, lab: 600, schedule: 'TTH 02:30 PM - 04:00 PM', room: 'Salcedo Hall 205' }
  ],
  BSARCH: [
    { code: 'SYN-AR101', title: 'Architectural Design Studio I', units: 3, lab: 1200, schedule: 'MWF 01:00 PM - 02:00 PM', room: 'Design Studio 101' },
    { code: 'SYN-AR201', title: 'Building Technology & Utilities', units: 3, lab: 900, schedule: 'TTH 03:00 PM - 04:30 PM', room: 'Design Studio 102' }
  ],
  'BSBA-FM': [
    { code: 'SYN-FM101', title: 'Corporate Financial Management', units: 3, lab: 0, schedule: 'MWF 08:00 AM - 09:00 AM', room: 'Bel-Air Hall 101' },
    { code: 'SYN-FM201', title: 'Capital Markets & Investments', units: 3, lab: 0, schedule: 'TTH 09:00 AM - 10:30 AM', room: 'Bel-Air Hall 102' }
  ],
  BSA: [
    { code: 'SYN-AC101', title: 'Intermediate Financial Accounting', units: 3, lab: 0, schedule: 'MWF 09:00 AM - 10:00 AM', room: 'Bel-Air Hall 201' },
    { code: 'SYN-AC201', title: 'Auditing & Assurance Principles', units: 3, lab: 0, schedule: 'TTH 10:30 AM - 12:00 PM', room: 'Bel-Air Hall 202' }
  ],
  'BSBA-MM': [
    { code: 'SYN-MM101', title: 'Consumer Behavior & Brand Strategy', units: 3, lab: 0, schedule: 'MWF 10:00 AM - 11:00 AM', room: 'Bel-Air Hall 203' },
    { code: 'SYN-MM201', title: 'Digital Marketing Analytics', units: 3, lab: 500, schedule: 'TTH 01:00 PM - 02:30 PM', room: 'Bel-Air Hall 204' }
  ],
  BSHM: [
    { code: 'SYN-HM101', title: 'Hospitality & Front Office Operations', units: 3, lab: 1000, schedule: 'MWF 01:00 PM - 02:00 PM', room: 'Hospitality Lab 101' },
    { code: 'SYN-HM201', title: 'Culinary Management & Food Safety', units: 3, lab: 1200, schedule: 'TTH 02:30 PM - 04:00 PM', room: 'Hospitality Lab 102' }
  ],
  BSN: [
    { code: 'SYN-NU101', title: 'Fundamentals of Nursing Practice', units: 3, lab: 1500, schedule: 'MWF 08:00 AM - 09:00 AM', room: 'Health Wing 101' },
    { code: 'SYN-NU201', title: 'Anatomy, Physiology & Clinical Care', units: 3, lab: 1500, schedule: 'TTH 09:00 AM - 10:30 AM', room: 'Health Wing 102' }
  ],
  BSMT: [
    { code: 'SYN-MT101', title: 'Clinical Chemistry & Lab Methods', units: 3, lab: 1400, schedule: 'MWF 09:00 AM - 10:00 AM', room: 'MedLab 201' },
    { code: 'SYN-MT201', title: 'Hematology & Diagnostic Microbiology', units: 3, lab: 1400, schedule: 'TTH 10:30 AM - 12:00 PM', room: 'MedLab 202' }
  ],
  BSPHARM: [
    { code: 'SYN-PH101', title: 'Pharmaceutical Dosage Forms', units: 3, lab: 1300, schedule: 'MWF 10:00 AM - 11:00 AM', room: 'PharmLab 301' },
    { code: 'SYN-PH201', title: 'Pharmacology & Dispensing Practice', units: 3, lab: 1300, schedule: 'TTH 01:00 PM - 02:30 PM', room: 'PharmLab 302' }
  ],
  BSPSYCH: [
    { code: 'SYN-PS101', title: 'Developmental & Cognitive Psychology', units: 3, lab: 400, schedule: 'MWF 01:00 PM - 02:00 PM', room: 'Health Wing 203' },
    { code: 'SYN-PS201', title: 'Psychological Assessment & Research', units: 3, lab: 500, schedule: 'TTH 02:30 PM - 04:00 PM', room: 'Health Wing 204' }
  ],
  BSCRIM: [
    { code: 'SYN-CR101', title: 'Criminal Law & Jurisprudence', units: 3, lab: 0, schedule: 'MWF 08:00 AM - 09:00 AM', room: 'Justice Hall 101' },
    { code: 'SYN-CR201', title: 'Forensic Science & Investigation', units: 3, lab: 800, schedule: 'TTH 09:00 AM - 10:30 AM', room: 'Justice Hall 102' }
  ],
  'AB-COMM': [
    { code: 'SYN-CM101', title: 'Journalism & Multimedia Production', units: 3, lab: 700, schedule: 'MWF 10:00 AM - 11:00 AM', room: 'Media Studio 101' },
    { code: 'SYN-CM201', title: 'Strategic Public Relations & Ethics', units: 3, lab: 0, schedule: 'TTH 01:00 PM - 02:30 PM', room: 'Media Studio 102' }
  ]
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

function derivePassword(secret, identifier) {
  const digest = crypto.createHmac('sha256', secret).update(`${DATASET_MARKER}:${identifier}`).digest('base64url');
  return `Joi#${digest.slice(0, 10)}!9`;
}

function csvEscape(value) {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function withRetry(label, fn, retries = 5) {
  let delayMs = 350;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      const status = err?.status || err?.statusCode || 0;
      const msg = String(err?.message || err || '');
      const retryable = status === 429 || status >= 500 || /rate limit|timeout|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg);
      if (!retryable || attempt === retries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, delayMs));
      delayMs = Math.min(delayMs * 2, 5000);
    }
  }
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  const errors = [];
  let index = 0;
  async function runner() {
    while (index < items.length) {
      const current = index;
      index += 1;
      try {
        results[current] = await worker(items[current], current);
      } catch (err) {
        errors.push({ item: items[current], error: err });
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return { results, errors };
}

function assertAuthorizedDemoEnvironment(args) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in J.O.I/.env before running the seeder.');
  }
  const allowTarget = args.includes('--allow-target') || process.env.ALLOW_SYNTHETIC_SEED === 'true';
  if (process.env.NODE_ENV === 'production' && !allowTarget) {
    throw new Error('Refusing to run synthetic seeder when NODE_ENV=production. Pass ALLOW_SYNTHETIC_SEED=true for an authorized demo.');
  }
  let host;
  try {
    host = new URL(SUPABASE_URL).hostname.toLowerCase();
  } catch {
    throw new Error(`Invalid SUPABASE_URL: ${SUPABASE_URL}`);
  }
  if (!ALLOWED_DEMO_PROJECT_HOSTS.has(host) && !allowTarget) {
    throw new Error(`Refusing to populate unidentified Supabase host "${host}". Pass --allow-target only for an authorized demo database.`);
  }
}

function buildSyntheticPopulation() {
  const rng = mulberry32(20260600);
  const secret = process.env.SYNTHETIC_SEED_SECRET || SUPABASE_SERVICE_ROLE_KEY || 'dry-run-seed-secret';

  const records = [];
  let officialCounter = 1000;
  let pendingCounter = 0;
  let globalIndex = 0;

  for (const status of STATUS_ORDER) {
    for (const collegeSpec of COLLEGE_QUOTAS) {
      const count = collegeSpec.counts[status];
      for (let i = 0; i < count; i += 1) {
        globalIndex += 1;
        const isFemale = rng() < 0.52;
        const firstName = pick(rng, isFemale ? FIRST_NAMES_F : FIRST_NAMES_M);
        const middleName = pick(rng, MIDDLE_AND_LAST_NAMES);
        let lastName = pick(rng, MIDDLE_AND_LAST_NAMES);
        if (lastName === middleName) {
          lastName = MIDDLE_AND_LAST_NAMES[(MIDDLE_AND_LAST_NAMES.indexOf(lastName) + 7) % MIDDLE_AND_LAST_NAMES.length];
        }
        const title = isFemale ? 'Ms.' : 'Mr.';
        const gender = isFemale ? 'Female' : 'Male';
        const fullName = `${firstName} ${middleName} ${lastName}`;

        const programCode = collegeSpec.programs[i % collegeSpec.programs.length];
        const isPending = status === 'Pending Application';

        let studentNo;
        let officialStudentId = '';
        let username;
        let applicantUsername = '';
        let loginIdentifier;
        let contactEmail;
        let authEmail;
        let applicationReference;

        const nameSlug = `${slugify(firstName)}.${slugify(lastName)}`;
        const seq4 = String(globalIndex).padStart(4, '0');

        if (isPending) {
          pendingCounter += 1;
          const p4 = String(pendingCounter).padStart(4, '0');
          studentNo = `APP-2026-SYN${p4}`;
          username = `${nameSlug}.app${p4}`;
          applicantUsername = username;
          loginIdentifier = username;
          contactEmail = `${username}@applicant.joi-demo.example`;
          authEmail = contactEmail;
          applicationReference = `JOI-APP-2026-SYN${p4}`;
        } else {
          officialCounter += 1;
          studentNo = `STU-2026-${officialCounter}`;
          officialStudentId = studentNo;
          username = `${nameSlug}.stu${officialCounter}`;
          loginIdentifier = studentNo;
          contactEmail = `${username}@student.joi-demo.example`;
          authEmail = `syn-${officialCounter}@auth.joi-demo.example`;
          applicationReference = `JOI-ADM-2026-SYN${seq4}`;
        }

        const password = derivePassword(secret, loginIdentifier);

        // Year level consistent with lifecycle status
        let yearLevel = 1;
        if (status === 'Pending Application') {
          yearLevel = 1;
        } else if (status === 'Graduated') {
          yearLevel = programCode === 'BSARCH' ? 5 : 4;
        } else if (status === 'Dropped' || status === 'Transferred') {
          yearLevel = (i % 3) + 1;
        } else {
          const maxYr = programCode === 'BSARCH' ? 5 : 4;
          yearLevel = (i % maxYr) + 1;
        }

        // DOB consistent with year level
        const birthYear = 2008 - yearLevel - (i % 2);
        const birthMonth = String((Math.floor(rng() * 12) + 1)).padStart(2, '0');
        const birthDay = String((Math.floor(rng() * 28) + 1)).padStart(2, '0');
        const dob = `${birthYear}-${birthMonth}-${birthDay}`;

        // Unique 12-digit DepEd LRN
        const lrn = `109260${String(100000 + globalIndex)}`;

        // Address & Contact
        const loc = pick(rng, CITIES);
        const streetNo = 10 + Math.floor(rng() * 880);
        const address1 = `${streetNo} ${pick(rng, STREETS)}`;
        const mobilePrefix = pick(rng, ['0917', '0918', '0919', '0927', '0939', '0945', '0966', '0995']);
        const telephone = `${mobilePrefix}${String(1000000 + ((globalIndex * 7919) % 8999999)).slice(0, 7)}`;
        const altTelephone = `028${String(1000000 + ((globalIndex * 6131) % 8999999)).slice(0, 7)}`;

        // Classification & Education
        const isTransferee = !isPending && status !== 'Graduated' ? (i % 6 === 0) : (i % 8 === 0);
        const applicantClassification = isTransferee ? 'Transferee' : 'New Applicant';
        const highSchool = pick(rng, HIGH_SCHOOLS);
        const previousCollege = isTransferee ? pick(rng, PREVIOUS_COLLEGES) : '';
        const strand = pick(rng, STRAND_BY_COLLEGE[collegeSpec.code]);
        const gradYear = String(Math.min(2026, birthYear + 18));
        const gwaNum = Number((83.5 + rng() * 15.2).toFixed(2));
        const gwa = gwaNum.toFixed(2);
        const honors = gwaNum >= 96 ? 'With Highest Honors' : (gwaNum >= 93 ? 'With High Honors' : (gwaNum >= 90 ? 'With Honors' : 'None'));

        // Family
        const fatherFirst = pick(rng, FIRST_NAMES_M);
        const motherFirst = pick(rng, FIRST_NAMES_F);
        const fatherName = `${fatherFirst} ${lastName}`;
        const motherName = `${motherFirst} ${middleName}-${lastName}`;
        const fatherOccupation = pick(rng, OCCUPATIONS);
        const motherOccupation = pick(rng, OCCUPATIONS);
        const useMotherEmergency = i % 2 === 0;
        const emergencyContactName = useMotherEmergency ? motherName : fatherName;
        const emergencyContactRelation = useMotherEmergency ? 'Mother' : 'Father';
        const emergencyContactPhone = `${pick(rng, ['0917', '0920', '0928', '0956'])}${String(2000000 + ((globalIndex * 4999) % 7999999)).slice(0, 7)}`;
        const annualIncome = pick(rng, INCOME_BRACKETS);

        // Cohort metadata for Unofficially Enrolled (varied outstanding requirements)
        let ueCohort = null;
        if (status === 'Unofficially Enrolled') {
          if (i % 10 < 4) ueCohort = 'FINANCIAL_PENDING';
          else if (i % 10 < 7) ueCohort = 'DOCUMENT_OUTSTANDING';
          else if (i % 10 < 9) ueCohort = 'ACADEMIC_INC';
          else ueCohort = 'COMBINED_HOLD';
        }

        records.push({
          globalIndex,
          collegeCode: collegeSpec.code,
          programCode,
          lifecycleStatus: status,
          ueCohort,
          isPending,
          title,
          firstName,
          middleName,
          lastName,
          fullName,
          gender,
          dob,
          studentNo,
          officialStudentId,
          username,
          applicantUsername,
          loginIdentifier,
          contactEmail,
          authEmail,
          password,
          applicationReference,
          yearLevel,
          lrn,
          address1,
          address2: loc.barangay,
          city: loc.city,
          county: loc.county,
          postCode: loc.postCode,
          country: 'Philippines',
          telephone,
          altTelephone,
          applicantClassification,
          highSchool,
          previousCollege,
          strand,
          gradYear,
          gwa,
          honors,
          fatherName,
          fatherOccupation,
          motherName,
          motherOccupation,
          emergencyContactName,
          emergencyContactRelation,
          emergencyContactPhone,
          annualIncome
        });
      }
    }
  }

  return records;
}

function writeCredentialManifests(records, collegeNameByCode) {
  fs.mkdirSync(PRIVATE_DIR, { recursive: true });
  const header = [
    'Full Name',
    'Login Identifier',
    'Student ID',
    'Applicant Username',
    'Login Password',
    'College',
    'Program',
    'Year Level',
    'Lifecycle Status'
  ].join(',');

  const toCsvRow = (r) => [
    r.fullName,
    r.loginIdentifier,
    r.officialStudentId || '',
    r.applicantUsername || '',
    r.password,
    collegeNameByCode.get(r.collegeCode) || r.collegeCode,
    r.programCode,
    r.yearLevel,
    r.lifecycleStatus
  ].map(csvEscape).join(',');

  fs.writeFileSync(FULL_MANIFEST_PATH, `${header}\n${records.map(toCsvRow).join('\n')}\n`, 'utf8');

  // Demo sample: 4 per lifecycle status (1 from each college) = 24 representative accounts
  const sampleRows = [];
  for (const status of STATUS_ORDER) {
    for (const collegeSpec of COLLEGE_QUOTAS) {
      const match = records.find((r) => r.lifecycleStatus === status && r.collegeCode === collegeSpec.code);
      if (match) sampleRows.push(match);
    }
  }
  fs.writeFileSync(SAMPLE_MANIFEST_PATH, `${header}\n${sampleRows.map(toCsvRow).join('\n')}\n`, 'utf8');
  return { fullCount: records.length, sampleCount: sampleRows.length, sampleRows };
}

async function listAllAuthUsers(supabase) {
  const byEmail = new Map();
  let page = 1;
  while (true) {
    const { data, error } = await withRetry(`listUsers page ${page}`, () =>
      supabase.auth.admin.listUsers({ page, perPage: 1000 })
    );
    if (error) throw error;
    const users = data?.users || [];
    for (const u of users) {
      if (u.email) byEmail.set(u.email.toLowerCase(), u);
    }
    if (users.length < 1000) break;
    page += 1;
  }
  return byEmail;
}

async function fetchAllRows(supabase, table, orderCol) {
  const result = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let q = supabase.from(table).select('*');
    if (orderCol) q = q.order(orderCol, { ascending: true });
    const { data, error } = await q.range(from, from + pageSize - 1);
    if (error) throw error;
    result.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return result;
}

async function batchInsert(supabase, table, rowsToInsert, chunkSize = 100) {
  if (!rowsToInsert.length) return [];
  const inserted = [];
  for (let i = 0; i < rowsToInsert.length; i += chunkSize) {
    const chunk = rowsToInsert.slice(i, i + chunkSize);
    const { data, error } = await withRetry(`insert ${table} [${i}..${i + chunk.length}]`, () =>
      supabase.from(table).insert(chunk).select()
    );
    if (error) throw new Error(`${table} insert failed: ${error.message}`);
    inserted.push(...(data || []));
  }
  return inserted;
}

async function ensureSyntheticSections(supabase, courses, employees) {
  const courseByCode = new Map(courses.map((c) => [c.strCourseCode, c]));
  const facultyByCollege = new Map();
  for (const emp of employees) {
    if (emp.strAccess === 'FACULTY' && emp.ysnActive !== 0 && emp.lngCollegeID) {
      const key = String(emp.lngCollegeID);
      if (!facultyByCollege.has(key)) facultyByCollege.set(key, []);
      facultyByCollege.get(key).push(emp);
    }
  }

  const existingCatalog = await fetchAllRows(supabase, 'tblSubjectCatalog', 'lngSubjectID');
  const existingSections = await fetchAllRows(supabase, 'tblSubjectSections', 'lngSectionID');
  const catalogByCode = new Map(existingCatalog.map((c) => [c.strSubjectCode, c]));
  const sectionByCode = new Map(existingSections.map((s) => [`${s.lngCourseID}:${s.strSubjectCode}:${s.strSectionName}`, s]));

  const sectionsByProgram = new Map();
  for (const [programCode, subjList] of Object.entries(PROGRAM_SUBJECTS)) {
    const course = courseByCode.get(programCode);
    if (!course) continue;
    const collegeFaculty = facultyByCollege.get(String(course.lngCollegeID)) || [];
    const programSections = [];

    for (let idx = 0; idx < subjList.length; idx += 1) {
      const subj = subjList[idx];
      let catalogRow = catalogByCode.get(subj.code);
      if (!catalogRow) {
        const { data, error } = await supabase
          .from('tblSubjectCatalog')
          .insert({
            lngCourseID: course.lngCourseID,
            strSubjectCode: subj.code,
            strSubjectTitle: subj.title,
            intDefaultUnits: subj.units,
            strPrerequisiteCode: 'NONE',
            ysnActive: 1
          })
          .select()
          .single();
        if (error) throw new Error(`tblSubjectCatalog insert failed for ${subj.code}: ${error.message}`);
        catalogRow = data;
        catalogByCode.set(subj.code, catalogRow);
      }

      const sectionName = `${SYNTHETIC_SECTION_PREFIX}${programCode}-${idx + 1}A`;
      const secKey = `${course.lngCourseID}:${subj.code}:${sectionName}`;
      let sectionRow = sectionByCode.get(secKey);
      const assignedFaculty = collegeFaculty.length ? collegeFaculty[idx % collegeFaculty.length] : null;
      if (!sectionRow) {
        const { data, error } = await supabase
          .from('tblSubjectSections')
          .insert({
            lngSubjectID: catalogRow.lngSubjectID,
            lngCourseID: course.lngCourseID,
            strSubjectCode: subj.code,
            strSubjectTitle: subj.title,
            intUnits: subj.units,
            strSectionName: sectionName,
            strSchedule: subj.schedule,
            strRoom: subj.room,
            lngFacultyEmpID: assignedFaculty ? assignedFaculty.lngEmpID : null,
            strPrerequisiteCode: 'NONE',
            intMaxCapacity: 120,
            intEnrolledCount: 0,
            curPerUnitFee: 1850,
            curLabFee: subj.lab
          })
          .select()
          .single();
        if (error) throw new Error(`tblSubjectSections insert failed for ${sectionName}: ${error.message}`);
        sectionRow = data;
        sectionByCode.set(secKey, sectionRow);
      }
      programSections.push(sectionRow);
    }
    sectionsByProgram.set(programCode, programSections);
  }
  return sectionsByProgram;
}

async function runDryRun(records, supabase) {
  const colleges = await fetchAllRows(supabase, 'tblColleges', 'lngCollegeID');
  const courses = await fetchAllRows(supabase, 'tblCourseList', 'lngCourseID');
  const existingStudents = await fetchAllRows(supabase, 'tblStudentInformation', 'lngStudentID');
  const existingSynthetic = existingStudents.filter((s) => s.strUpdatedBy === DATASET_MARKER);

  const byStatus = {};
  const byCollege = {};
  for (const r of records) {
    byStatus[r.lifecycleStatus] = (byStatus[r.lifecycleStatus] || 0) + 1;
    byCollege[r.collegeCode] = (byCollege[r.collegeCode] || 0) + 1;
  }

  console.log('=== DRY RUN: JOI SYNTHETIC STUDENT POPULATION ===');
  console.log(`Target Supabase host: ${new URL(SUPABASE_URL).hostname}`);
  console.log(`Catalog verified: ${colleges.length} colleges, ${courses.length} courses`);
  console.log(`Existing genuine students preserved: ${existingStudents.length - existingSynthetic.length}`);
  console.log(`Existing synthetic students (${DATASET_MARKER}): ${existingSynthetic.length}`);
  console.log(`Planned total synthetic identities: ${records.length}`);
  console.log(`Official Student IDs: ${records.filter((r) => r.officialStudentId).length}`);
  console.log(`Pending applicant usernames: ${records.filter((r) => r.applicantUsername).length}`);
  console.log('By Lifecycle Status:', JSON.stringify(byStatus, null, 2));
  console.log('By College:', JSON.stringify(byCollege, null, 2));
  console.log('Dry-run complete. No database writes were performed.');
}

async function runCleanup(supabase) {
  console.log(`=== CLEANUP: Removing synthetic records marked ${DATASET_MARKER} ===`);
  const allStudents = await fetchAllRows(supabase, 'tblStudentInformation', 'lngStudentID');
  const syntheticStudents = allStudents.filter((s) => s.strUpdatedBy === DATASET_MARKER);
  const syntheticIds = syntheticStudents.map((s) => s.lngStudentID);

  if (syntheticIds.length > 0) {
    console.log(`Found ${syntheticIds.length} synthetic student records to remove...`);
    // Delete dependent tables that have ON DELETE RESTRICT first
    for (let i = 0; i < syntheticIds.length; i += 100) {
      const chunk = syntheticIds.slice(i, i + 100);
      await supabase.from('tblStudentLifecycleHistory').delete().in('lngStudentID', chunk);
      await supabase.from('tblAdmissions').delete().in('lngStudentID', chunk);
      await supabase.from('tblStudentAssessment').delete().in('lngStudentID', chunk);
      await supabase.from('tblPayments').delete().in('lngStudentID', chunk);
      await supabase.from('tblAdmissionDocuments').delete().in('lngStudentID', chunk);
      await supabase.from('tblStudentSubjectLoad').delete().in('lngStudentID', chunk);
      await supabase.from('tblLINKStudent_Course').delete().in('lngStudentID', chunk);
      await supabase.from('tblContacts').delete().in('lngStudentID', chunk);
      await supabase.from('tblEnrollmentHistory').delete().in('lngStudentID', chunk);
      const { error: delErr } = await supabase.from('tblStudentInformation').delete().in('lngStudentID', chunk);
      if (delErr) throw new Error(`Failed deleting synthetic students: ${delErr.message}`);
    }
  } else {
    console.log('No synthetic student rows found in tblStudentInformation.');
  }

  // Delete synthetic Auth users (identified by user_metadata.synthetic_dataset === DATASET_MARKER)
  const authUsers = await listAllAuthUsers(supabase);
  const syntheticAuthUsers = Array.from(authUsers.values()).filter(
    (u) => u.user_metadata?.synthetic_dataset === DATASET_MARKER
  );
  console.log(`Deleting ${syntheticAuthUsers.length} synthetic Supabase Auth accounts...`);
  const { errors: authDelErrors } = await runPool(syntheticAuthUsers, 8, async (u) => {
    const { error } = await withRetry(`deleteUser ${u.email}`, () => supabase.auth.admin.deleteUser(u.id));
    if (error) throw error;
  });
  if (authDelErrors.length) {
    console.error(`Encountered ${authDelErrors.length} Auth delete errors; rerun --cleanup to retry.`);
  }

  // Delete synthetic sections & catalog entries
  const allSections = await fetchAllRows(supabase, 'tblSubjectSections', 'lngSectionID');
  const synSections = allSections.filter((s) => String(s.strSectionName || '').startsWith(SYNTHETIC_SECTION_PREFIX));
  if (synSections.length) {
    const synSecIds = synSections.map((s) => s.lngSectionID);
    await supabase.from('tblSubjectSections').delete().in('lngSectionID', synSecIds);
    console.log(`Removed ${synSecIds.length} synthetic sections.`);
  }
  const allCatalog = await fetchAllRows(supabase, 'tblSubjectCatalog', 'lngSubjectID');
  const synCatalog = allCatalog.filter((c) => String(c.strSubjectCode || '').startsWith(SYNTHETIC_SECTION_PREFIX));
  if (synCatalog.length) {
    const synCatIds = synCatalog.map((c) => c.lngSubjectID);
    await supabase.from('tblSubjectCatalog').delete().in('lngSubjectID', synCatIds);
    console.log(`Removed ${synCatIds.length} synthetic subject catalog entries.`);
  }

  console.log('Cleanup complete. Genuine accounts and records were preserved.');
}

async function runApply(records, supabase) {
  console.log(`=== APPLY: Provisioning ${records.length} synthetic student/applicant records (${DATASET_MARKER}) ===`);

  const [colleges, courses, employees, contactTypes, sysCfg] = await Promise.all([
    fetchAllRows(supabase, 'tblColleges', 'lngCollegeID'),
    fetchAllRows(supabase, 'tblCourseList', 'lngCourseID'),
    fetchAllRows(supabase, 'tblEmployees', 'lngEmpID'),
    fetchAllRows(supabase, 'tblContactType', 'lngContactTypeID'),
    fetchAllRows(supabase, 'tblSystemConfig', 'lngConfigID')
  ]);

  const activeTerm = sysCfg[0]?.strActiveSemester || ACTIVE_TERM;
  const collegeNameByCode = new Map(colleges.map((c) => [c.strCollegeCode, c.strCollegeName]));
  const courseByCode = new Map(courses.map((c) => [c.strCourseCode, c]));
  const registrarEmp = employees.find((e) => e.strAccess === 'REGISTRAR') || employees[0];
  const financeEmp = employees.find((e) => e.strAccess === 'FINANCE') || employees[0];
  const facultyByCollegeId = new Map();
  for (const emp of employees) {
    if (emp.strAccess === 'FACULTY' && emp.lngCollegeID) {
      const k = String(emp.lngCollegeID);
      if (!facultyByCollegeId.has(k)) facultyByCollegeId.set(k, []);
      facultyByCollegeId.get(k).push(emp);
    }
  }
  const contactTypeIdByName = new Map(contactTypes.map((t) => [t.strContactType, t.lngContactTypeID]));
  const docReviewContactTypeId = contactTypeIdByName.get('Admission Document Review (FR-003)') || contactTypes[0]?.lngContactTypeID || 1;
  const financeContactTypeId = contactTypeIdByName.get('Financial / QR Payment Notification') || contactTypes[0]?.lngContactTypeID || 1;

  // Step 1: Ensure synthetic sections for all 15 active programs
  console.log('Step 1/5: Ensuring program subject catalog & sections...');
  const sectionsByProgram = await ensureSyntheticSections(supabase, courses, employees);

  // Step 2: Provision Supabase Auth accounts (idempotent + resumable)
  console.log('Step 2/5: Provisioning 600 Supabase Auth accounts (concurrency=8)...');
  const existingAuthByEmail = await listAllAuthUsers(supabase);
  let createdAuthCount = 0;
  let reusedAuthCount = 0;

  const { errors: authErrors } = await runPool(records, 8, async (rec) => {
    const emailKey = rec.authEmail.toLowerCase();
    const existing = existingAuthByEmail.get(emailKey);
    if (existing) {
      rec.authUserId = existing.id;
      reusedAuthCount += 1;
      return;
    }
    const { data, error } = await withRetry(`createUser ${rec.authEmail}`, () =>
      supabase.auth.admin.createUser({
        email: rec.authEmail,
        password: rec.password,
        email_confirm: true,
        user_metadata: {
          full_name: rec.fullName,
          role: rec.isPending ? 'applicant' : 'student',
          synthetic_dataset: DATASET_MARKER,
          email_verified: true,
          contact_email: rec.contactEmail,
          login_identifier: rec.loginIdentifier
        }
      })
    );
    if (error || !data?.user) {
      throw new Error(`createUser failed for ${rec.authEmail}: ${error?.message || 'no user returned'}`);
    }
    rec.authUserId = data.user.id;
    existingAuthByEmail.set(emailKey, data.user);
    createdAuthCount += 1;
  });

  console.log(`Auth accounts ready: ${createdAuthCount} created, ${reusedAuthCount} reused, ${authErrors.length} errors.`);
  if (authErrors.length > 0) {
    console.error('Sample Auth errors:', authErrors.slice(0, 5).map((e) => `${e.item.authEmail}: ${e.error.message}`));
    throw new Error(`Aborting before DB inserts: ${authErrors.length} Auth accounts failed. Re-run --apply to resume.`);
  }

  // Step 3: Upsert/Insert tblStudentInformation (idempotent by strStudentNo)
  console.log('Step 3/5: Creating/verifying tblStudentInformation rows...');
  const existingStudents = await fetchAllRows(supabase, 'tblStudentInformation', 'lngStudentID');
  const existingByStudentNo = new Map(existingStudents.map((s) => [s.strStudentNo, s]));

  const studentsToInsert = [];
  for (const rec of records) {
    const existing = existingByStudentNo.get(rec.studentNo);
    if (existing) {
      rec.lngStudentID = existing.lngStudentID;
      continue;
    }
    const course = courseByCode.get(rec.programCode);
    const hasINC = rec.ueCohort === 'ACADEMIC_INC' ? 1 : 0;
    const progSections = sectionsByProgram.get(rec.programCode) || [];
    const incSubject = hasINC && progSections[0] ? `${progSections[0].strSubjectCode} — ${progSections[0].strSubjectTitle}` : '';

    const appStatus = rec.isPending ? 'Pending Application' : 'Approved';
    let enrollStatus = 'Officially Enrolled';
    let studentType = 'Returning';
    let lifecycleReason = '';
    if (rec.lifecycleStatus === 'Pending Application') {
      enrollStatus = 'Pending Application';
      studentType = 'Applicant';
    } else if (rec.lifecycleStatus === 'Unofficially Enrolled') {
      enrollStatus = 'Pre-Registered';
      studentType = rec.yearLevel === 1 ? 'New' : 'Returning';
      lifecycleReason = rec.ueCohort === 'FINANCIAL_PENDING'
        ? 'Outstanding tuition balance awaiting payment verification'
        : (rec.ueCohort === 'DOCUMENT_OUTSTANDING'
          ? 'Document validation outstanding'
          : (rec.ueCohort === 'ACADEMIC_INC'
            ? 'Incomplete grade clearance required'
            : 'Document validation and balance clearance pending'));
    } else if (rec.lifecycleStatus === 'Officially Enrolled') {
      enrollStatus = 'Officially Enrolled';
      studentType = rec.yearLevel === 1 ? 'New' : 'Returning';
    } else if (rec.lifecycleStatus === 'Dropped') {
      enrollStatus = 'Dropped';
      lifecycleReason = 'Formal withdrawal filed prior to current academic term';
    } else if (rec.lifecycleStatus === 'Graduated') {
      enrollStatus = 'Graduated';
      lifecycleReason = 'Completed all degree curriculum requirements and conferred diploma';
    } else if (rec.lifecycleStatus === 'Transferred') {
      enrollStatus = 'Transferred';
      lifecycleReason = 'Honorable dismissal and official transfer credentials released';
    }

    studentsToInsert.push({
      authUserId: rec.authUserId,
      strAuthEmail: rec.authEmail,
      strStudentNo: rec.studentNo,
      strUsername: rec.username,
      strTitle: rec.title,
      strFirstName: rec.firstName,
      strMiddleName: rec.middleName,
      strLastName: rec.lastName,
      strAddress1: rec.address1,
      strAddress2: rec.address2,
      strCity: rec.city,
      strCounty: rec.county,
      strPostCode: rec.postCode,
      strCountry: rec.country,
      strTelephone: rec.telephone,
      strAltTelephone: rec.altTelephone,
      'hypE-mailAddress': rec.contactEmail,
      dtmDOB: rec.dob,
      strUpdatedBy: DATASET_MARKER,
      strStudentType: studentType,
      strApplicantClassification: rec.applicantClassification,
      intYearLevel: rec.yearLevel,
      strSemester: activeTerm,
      strApplicationStatus: appStatus,
      strEnrollmentStatus: enrollStatus,
      strLifecycleStatus: rec.lifecycleStatus,
      strLifecycleReason: lifecycleReason,
      ysnMustChangePassword: 0,
      ysnHasINC: hasINC,
      strINCSubject: incSubject,
      dteINCIncurred: hasINC ? '2026-05-15' : null,
      ysnDeanPreRegReleased: rec.isPending ? 0 : 1,
      curMiscFee: 6850,
      curOutstandingBalance: 0,
      jsonEducationalBg: {
        highSchool: rec.highSchool,
        lrn: rec.lrn,
        strand: rec.strand,
        gradYear: rec.gradYear,
        gwa: Number(rec.gwa),
        honors: rec.honors,
        previousCollege: rec.previousCollege,
        applicantClassification: rec.applicantClassification,
        intendedCourseId: course?.lngCourseID || null,
        intendedProgramCode: rec.programCode,
        syntheticDataset: DATASET_MARKER
      },
      jsonFamilyInfo: {
        fatherName: rec.fatherName,
        fatherOccupation: rec.fatherOccupation,
        motherName: rec.motherName,
        motherOccupation: rec.motherOccupation,
        emergencyContactName: rec.emergencyContactName,
        emergencyContactRelation: rec.emergencyContactRelation,
        emergencyContactPhone: rec.emergencyContactPhone,
        annualIncome: rec.annualIncome
      }
    });
  }

  if (studentsToInsert.length) {
    const insertedStudents = await batchInsert(supabase, 'tblStudentInformation', studentsToInsert, 100);
    for (const row of insertedStudents) {
      existingByStudentNo.set(row.strStudentNo, row);
    }
    for (const rec of records) {
      if (!rec.lngStudentID) {
        rec.lngStudentID = existingByStudentNo.get(rec.studentNo)?.lngStudentID;
      }
    }
  }
  console.log(`tblStudentInformation ready: ${studentsToInsert.length} inserted, ${records.length - studentsToInsert.length} existing.`);

  // Step 4: Populate dependent records idempotently
  console.log('Step 4/5: Populating course links, admissions, subject loads, documents, payments, assessments, and lifecycle history...');
  const [
    existingLinks,
    existingAdmissions,
    existingLoads,
    existingDocs,
    existingPayments,
    existingAssessments,
    existingLifecycle
  ] = await Promise.all([
    fetchAllRows(supabase, 'tblLINKStudent_Course', 'lngLinkID'),
    fetchAllRows(supabase, 'tblAdmissions', 'lngApplicationID'),
    fetchAllRows(supabase, 'tblStudentSubjectLoad', 'lngLoadID'),
    fetchAllRows(supabase, 'tblAdmissionDocuments', 'lngDocID'),
    fetchAllRows(supabase, 'tblPayments', 'lngPaymentID'),
    fetchAllRows(supabase, 'tblStudentAssessment', 'lngAssessmentID'),
    fetchAllRows(supabase, 'tblStudentLifecycleHistory', 'lngLifecycleHistoryID')
  ]);

  const linkedStudentIds = new Set(existingLinks.map((l) => Number(l.lngStudentID)));
  const admissionStudentIds = new Set(existingAdmissions.map((a) => Number(a.lngStudentID)));
  const loadStudentIds = new Set(existingLoads.map((l) => Number(l.lngStudentID)));
  const docStudentIds = new Set(existingDocs.map((d) => Number(d.lngStudentID)));
  const paymentStudentIds = new Set(existingPayments.map((p) => Number(p.lngStudentID)));
  const assessmentStudentIds = new Set(existingAssessments.map((a) => Number(a.lngStudentID)));
  const lifecycleStudentIds = new Set(existingLifecycle.map((h) => Number(h.lngStudentID)));

  const linksToInsert = [];
  const admissionsToInsert = [];
  const loadsToInsert = [];
  const docsToInsert = [];
  const paymentsToInsert = [];
  const assessmentsToInsert = [];
  const lifecycleToInsert = [];
  const contactsToInsert = [];
  const balanceUpdates = [];

  const nowIso = new Date().toISOString();
  const docCategories = [
    ['form-138', 'Form 138'],
    ['good-moral', 'Certificate of Good Moral Character'],
    ['birth-certificate', 'Birth Certificate']
  ];
  const passingGrades = ['1.00', '1.25', '1.50', '1.75', '2.00', '2.25'];

  for (const rec of records) {
    const sid = Number(rec.lngStudentID);
    const course = courseByCode.get(rec.programCode);
    const progSections = sectionsByProgram.get(rec.programCode) || [];
    const collegeFaculty = facultyByCollegeId.get(String(course?.lngCollegeID)) || [];
    const facultyEmpId = collegeFaculty[0]?.lngEmpID || null;

    // 4a. Course link
    if (!linkedStudentIds.has(sid) && course) {
      const startYear = Math.max(2022, 2026 - (rec.yearLevel - 1));
      linksToInsert.push({
        lngStudentID: sid,
        lngCourseID: course.lngCourseID,
        dteCourseStartDate: `${startYear}-08-15`,
        ysnCourseComplete: rec.lifecycleStatus === 'Graduated' ? 1 : 0
      });
    }

    // 4b. Admissions row
    if (!admissionStudentIds.has(sid)) {
      const isCorrection = rec.isPending && rec.globalIndex % 10 === 0;
      admissionsToInsert.push({
        lngStudentID: sid,
        authApplicantUserID: rec.isPending ? rec.authUserId : null,
        strApplicantStudentNo: rec.isPending ? rec.studentNo : `APP-HIST-${rec.officialStudentId}`,
        strApplicationReference: rec.applicationReference,
        strAdmissionStatus: rec.isPending ? (isCorrection ? 'Correction Required' : 'Pending') : 'Approved',
        strRegistrarRemarks: isCorrection ? 'Please re-verify high school credentials and birth certificate.' : '',
        jsonCorrectionRequirements: isCorrection ? ['Birth Certificate clarity check'] : [],
        lngReviewedByEmpID: rec.isPending ? null : (registrarEmp?.lngEmpID || null),
        dtmSubmitted: nowIso,
        dtmReviewed: rec.isPending ? null : nowIso,
        dtmTransitionCompleted: rec.isPending ? null : nowIso,
        authTransitionUserID: rec.isPending ? null : rec.authUserId
      });
    }

    // 4c. Subject Loads (ONLY active term for Officially/Unofficially Enrolled; historical terms ONLY for Dropped/Graduated/Transferred; NONE for Pending)
    let grossAssessment = 29050;
    if (!loadStudentIds.has(sid) && progSections.length > 0) {
      if (rec.lifecycleStatus === 'Officially Enrolled') {
        let tuition = 0;
        let lab = 0;
        for (const sec of progSections) {
          tuition += Number(sec.intUnits) * Number(sec.curPerUnitFee);
          lab += Number(sec.curLabFee);
          loadsToInsert.push({
            lngStudentID: sid,
            lngSectionID: sec.lngSectionID,
            strTerm: activeTerm,
            strStatus: 'Enrolled',
            strGrade: 'In Progress',
            strGradeState: 'Draft',
            strGradeRemarks: '',
            lngSubmittedByEmpID: null
          });
        }
        grossAssessment = tuition + lab + 6850;
      } else if (rec.lifecycleStatus === 'Unofficially Enrolled') {
        const assignCount = rec.ueCohort === 'COMBINED_HOLD' ? 1 : progSections.length;
        let tuition = 0;
        let lab = 0;
        for (let k = 0; k < assignCount; k += 1) {
          const sec = progSections[k];
          tuition += Number(sec.intUnits) * Number(sec.curPerUnitFee);
          lab += Number(sec.curLabFee);
          loadsToInsert.push({
            lngStudentID: sid,
            lngSectionID: sec.lngSectionID,
            strTerm: activeTerm,
            strStatus: 'Enrolled',
            strGrade: rec.ueCohort === 'ACADEMIC_INC' && k === 0 ? 'INC' : 'In Progress',
            strGradeState: rec.ueCohort === 'ACADEMIC_INC' && k === 0 ? 'Submitted' : 'Draft',
            strGradeRemarks: rec.ueCohort === 'ACADEMIC_INC' && k === 0 ? 'Pending completion requirement' : '',
            lngSubmittedByEmpID: rec.ueCohort === 'ACADEMIC_INC' && k === 0 ? facultyEmpId : null
          });
        }
        grossAssessment = tuition + lab + 6850;
      } else if (['Dropped', 'Graduated', 'Transferred'].includes(rec.lifecycleStatus)) {
        // Historical terms only — NO active enrollment in current term
        const histTerm = PRIOR_TERMS[rec.globalIndex % PRIOR_TERMS.length];
        for (let k = 0; k < progSections.length; k += 1) {
          const sec = progSections[k];
          const histGrade = rec.lifecycleStatus === 'Dropped'
            ? 'DRP'
            : passingGrades[(rec.globalIndex + k) % passingGrades.length];
          loadsToInsert.push({
            lngStudentID: sid,
            lngSectionID: sec.lngSectionID,
            strTerm: histTerm,
            strStatus: rec.lifecycleStatus === 'Dropped' ? 'Dropped' : 'Completed',
            strGrade: histGrade,
            strGradeState: 'Published',
            strGradeRemarks: `Historical ${rec.lifecycleStatus.toLowerCase()} academic record (${DATASET_MARKER})`,
            lngSubmittedByEmpID: facultyEmpId,
            lngRegistrarByEmpID: registrarEmp?.lngEmpID || null
          });
        }
        grossAssessment = 0;
      }
    } else if (rec.lifecycleStatus === 'Officially Enrolled' || rec.lifecycleStatus === 'Unofficially Enrolled') {
      let tuition = 0;
      let lab = 0;
      const assignCount = rec.ueCohort === 'COMBINED_HOLD' ? 1 : progSections.length;
      for (let k = 0; k < Math.min(assignCount, progSections.length); k += 1) {
        tuition += Number(progSections[k].intUnits) * Number(progSections[k].curPerUnitFee);
        lab += Number(progSections[k].curLabFee);
      }
      grossAssessment = tuition + lab + 6850;
    }

    // 4d. Simulated Document Metadata (NO fabricated strStoragePath — always null)
    if (!docStudentIds.has(sid)) {
      for (let dIdx = 0; dIdx < docCategories.length; dIdx += 1) {
        const [category, label] = docCategories[dIdx];
        let docStatus = 'Approved';
        let remarks = `Synthetic historical verification record (${DATASET_MARKER})`;
        let reviewedBy = registrarEmp?.lngEmpID || null;

        if (rec.lifecycleStatus === 'Pending Application') {
          docStatus = (rec.globalIndex + dIdx) % 5 === 0 ? 'Not Submitted' : 'Pending';
          remarks = docStatus === 'Pending'
            ? `Simulated applicant submission metadata (${DATASET_MARKER})`
            : `Awaiting applicant upload (${DATASET_MARKER})`;
          reviewedBy = null;
        } else if (rec.lifecycleStatus === 'Unofficially Enrolled') {
          if (rec.ueCohort === 'DOCUMENT_OUTSTANDING' || rec.ueCohort === 'COMBINED_HOLD') {
            if (dIdx === 0) {
              docStatus = 'Approved';
              remarks = `Verified synthetic metadata (${DATASET_MARKER})`;
            } else if (dIdx === 1) {
              docStatus = rec.globalIndex % 2 === 0 ? 'Pending' : 'Rejected';
              remarks = docStatus === 'Rejected'
                ? 'Simulated review: illegible scan, resubmission required'
                : 'Awaiting Registrar review';
            } else {
              docStatus = 'Not Submitted';
              remarks = 'Required document not yet submitted';
              reviewedBy = null;
            }
          } else {
            docStatus = dIdx === 2 && rec.globalIndex % 3 === 0 ? 'Pending' : 'Approved';
            remarks = docStatus === 'Approved'
              ? `Verified synthetic metadata (${DATASET_MARKER})`
              : 'Pending final Registrar check';
            if (docStatus === 'Pending') reviewedBy = null;
          }
        }

        docsToInsert.push({
          lngStudentID: sid,
          strDocType: label,
          strDocumentCategory: category,
          strFileName: docStatus === 'Not Submitted' ? 'Not Submitted' : `[SIMULATED] ${rec.studentNo}_${category}.meta`,
          strFileSize: docStatus === 'Not Submitted' ? '0 KB' : 'Metadata Only',
          strStoragePath: null,
          intFileSizeBytes: null,
          strMimeType: null,
          intSubmissionVersion: docStatus === 'Not Submitted' ? 0 : 1,
          lngUploadedByStudentID: docStatus === 'Not Submitted' ? null : sid,
          strStatus: docStatus,
          strRemarks: remarks,
          lngReviewedByEmpID: reviewedBy,
          dteReviewed: reviewedBy ? nowIso : null
        });
      }
    }

    // 4e. Financial Records (Simulated, zero external payment calls)
    let outstandingBalance = 0;
    if (!paymentStudentIds.has(sid)) {
      if (rec.lifecycleStatus === 'Officially Enrolled') {
        paymentsToInsert.push({
          lngStudentID: sid,
          strReferenceNo: `JOI-QR-SYN-${String(rec.globalIndex).padStart(4, '0')}`,
          strPaymentMethod: rec.globalIndex % 2 === 0 ? 'QR Ph Dynamic (GCash)' : 'QR Ph Dynamic (All Banks / InstaPay)',
          curAmount: grossAssessment,
          strQRPayload: `SIMULATED-QR-${DATASET_MARKER}-${rec.studentNo}`,
          strReceiptFileName: '',
          strReceiptStoragePath: null,
          strStatus: 'Paid / Verified',
          lngVerifiedByEmpID: financeEmp?.lngEmpID || null,
          strRemarks: `Simulated full tuition settlement (${DATASET_MARKER})`,
          dteVerified: nowIso
        });
        outstandingBalance = 0;
      } else if (rec.lifecycleStatus === 'Unofficially Enrolled') {
        if (rec.ueCohort === 'FINANCIAL_PENDING' || rec.ueCohort === 'COMBINED_HOLD') {
          const partialPaid = Math.round(grossAssessment * 0.4);
          const pendingAmt = Math.round(grossAssessment * 0.3);
          paymentsToInsert.push({
            lngStudentID: sid,
            strReferenceNo: `JOI-QR-SYN-${String(rec.globalIndex).padStart(4, '0')}A`,
            strPaymentMethod: 'QR Ph Dynamic (GCash)',
            curAmount: partialPaid,
            strQRPayload: `SIMULATED-QR-${DATASET_MARKER}-${rec.studentNo}-PARTIAL`,
            strReceiptFileName: '',
            strReceiptStoragePath: null,
            strStatus: 'Paid / Verified',
            lngVerifiedByEmpID: financeEmp?.lngEmpID || null,
            strRemarks: `Simulated partial downpayment (${DATASET_MARKER})`,
            dteVerified: nowIso
          });
          if (rec.globalIndex % 2 === 0) {
            paymentsToInsert.push({
              lngStudentID: sid,
              strReferenceNo: `JOI-QR-SYN-${String(rec.globalIndex).padStart(4, '0')}B`,
              strPaymentMethod: 'QR Ph Dynamic (All Banks / InstaPay)',
              curAmount: pendingAmt,
              strQRPayload: `SIMULATED-QR-${DATASET_MARKER}-${rec.studentNo}-PENDING`,
              strReceiptFileName: '',
              strReceiptStoragePath: null,
              strStatus: 'Pending Verification',
              lngVerifiedByEmpID: null,
              strRemarks: `Simulated receipt awaiting Finance verification (${DATASET_MARKER})`,
              dteVerified: null
            });
          }
          outstandingBalance = Math.max(0, grossAssessment - partialPaid);
        } else {
          // Paid in full, held on document or academic INC
          paymentsToInsert.push({
            lngStudentID: sid,
            strReferenceNo: `JOI-QR-SYN-${String(rec.globalIndex).padStart(4, '0')}`,
            strPaymentMethod: 'QR Ph Dynamic (All Banks / InstaPay)',
            curAmount: grossAssessment,
            strQRPayload: `SIMULATED-QR-${DATASET_MARKER}-${rec.studentNo}`,
            strReceiptFileName: '',
            strReceiptStoragePath: null,
            strStatus: 'Paid / Verified',
            lngVerifiedByEmpID: financeEmp?.lngEmpID || null,
            strRemarks: `Simulated full settlement (${DATASET_MARKER})`,
            dteVerified: nowIso
          });
          outstandingBalance = 0;
        }
      } else if (['Graduated', 'Transferred'].includes(rec.lifecycleStatus)) {
        paymentsToInsert.push({
          lngStudentID: sid,
          strReferenceNo: `JOI-QR-SYN-HIST-${String(rec.globalIndex).padStart(4, '0')}`,
          strPaymentMethod: 'QR Ph Dynamic (All Banks / InstaPay)',
          curAmount: 29050,
          strQRPayload: `SIMULATED-QR-${DATASET_MARKER}-HIST-${rec.studentNo}`,
          strReceiptFileName: '',
          strReceiptStoragePath: null,
          strStatus: 'Paid / Verified',
          lngVerifiedByEmpID: financeEmp?.lngEmpID || null,
          strRemarks: `Historical cleared ledger (${DATASET_MARKER})`,
          dteVerified: nowIso
        });
        outstandingBalance = 0;
      } else if (rec.lifecycleStatus === 'Dropped') {
        outstandingBalance = 0;
      }
    }

    // 4f. Assessment record
    if (!assessmentStudentIds.has(sid) && !rec.isPending) {
      assessmentsToInsert.push({
        lngStudentID: sid,
        curGrossAssessment: ['Dropped', 'Graduated', 'Transferred'].includes(rec.lifecycleStatus) ? 29050 : grossAssessment,
        curBalance: outstandingBalance,
        strStatus: outstandingBalance === 0 ? 'Cleared' : 'Pending',
        lngLoggedByEmpID: financeEmp?.lngEmpID || null
      });
    }

    // 4g. Lifecycle history
    if (!lifecycleStudentIds.has(sid)) {
      lifecycleToInsert.push({
        lngStudentID: sid,
        strFromStatus: rec.isPending ? null : 'Pending Application',
        strToStatus: rec.lifecycleStatus,
        strReason: `Synthetic dataset initialization (${DATASET_MARKER})`,
        lngActorEmpID: registrarEmp?.lngEmpID || null
      });
    }

    // 4h. Sample contacts for a subset
    if (rec.globalIndex % 15 === 0) {
      contactsToInsert.push({
        lngStudentID: sid,
        lngContactTypeID: rec.ueCohort === 'FINANCIAL_PENDING' ? financeContactTypeId : docReviewContactTypeId,
        lngEmployeeID: rec.ueCohort === 'FINANCIAL_PENDING' ? (financeEmp?.lngEmpID || null) : (registrarEmp?.lngEmpID || null),
        memContactDetails: `Synthetic status log for ${rec.studentNo} (${rec.lifecycleStatus}) — ${DATASET_MARKER}`
      });
    }

    if (outstandingBalance > 0) {
      balanceUpdates.push({ sid, outstandingBalance });
    }
  }

  await batchInsert(supabase, 'tblLINKStudent_Course', linksToInsert, 100);
  await batchInsert(supabase, 'tblAdmissions', admissionsToInsert, 100);
  await batchInsert(supabase, 'tblStudentSubjectLoad', loadsToInsert, 100);
  await batchInsert(supabase, 'tblAdmissionDocuments', docsToInsert, 150);
  await batchInsert(supabase, 'tblPayments', paymentsToInsert, 100);
  await batchInsert(supabase, 'tblStudentAssessment', assessmentsToInsert, 100);
  await batchInsert(supabase, 'tblStudentLifecycleHistory', lifecycleToInsert, 100);
  await batchInsert(supabase, 'tblContacts', contactsToInsert, 100);

  if (balanceUpdates.length) {
    await runPool(balanceUpdates, 10, async ({ sid, outstandingBalance }) => {
      const { error } = await supabase
        .from('tblStudentInformation')
        .update({ curOutstandingBalance: outstandingBalance })
        .eq('lngStudentID', sid);
      if (error) throw error;
    });
  }

  // Step 5: Sync section enrolled counts & write Git-ignored credential manifests
  console.log('Step 5/5: Syncing section enrolled counts & writing private credential manifests...');
  const allActiveLoads = await fetchAllRows(supabase, 'tblStudentSubjectLoad', 'lngLoadID');
  const countBySection = new Map();
  for (const load of allActiveLoads) {
    if (load.strTerm === activeTerm && load.strStatus !== 'Dropped') {
      const k = String(load.lngSectionID);
      countBySection.set(k, (countBySection.get(k) || 0) + 1);
    }
  }
  const allSections = await fetchAllRows(supabase, 'tblSubjectSections', 'lngSectionID');
  await runPool(allSections, 8, async (sec) => {
    const actual = countBySection.get(String(sec.lngSectionID)) || 0;
    if (Number(sec.intEnrolledCount) !== actual) {
      await supabase.from('tblSubjectSections').update({ intEnrolledCount: actual }).eq('lngSectionID', sec.lngSectionID);
    }
  });

  const manifestInfo = writeCredentialManifests(records, collegeNameByCode);
  console.log(`Wrote full credential manifest (${manifestInfo.fullCount} rows): ${FULL_MANIFEST_PATH}`);
  console.log(`Wrote demo sample manifest (${manifestInfo.sampleCount} rows): ${SAMPLE_MANIFEST_PATH}`);
  console.log('=== APPLY COMPLETE ===');
}

async function runVerify(records, supabase) {
  console.log('=== VERIFICATION: Synthetic Student Population & Auth Checks ===');
  const [colleges, courses, students, links, admissions, loads, docs, payments, assessments, lifecycle] = await Promise.all([
    fetchAllRows(supabase, 'tblColleges', 'lngCollegeID'),
    fetchAllRows(supabase, 'tblCourseList', 'lngCourseID'),
    fetchAllRows(supabase, 'tblStudentInformation', 'lngStudentID'),
    fetchAllRows(supabase, 'tblLINKStudent_Course', 'lngLinkID'),
    fetchAllRows(supabase, 'tblAdmissions', 'lngApplicationID'),
    fetchAllRows(supabase, 'tblStudentSubjectLoad', 'lngLoadID'),
    fetchAllRows(supabase, 'tblAdmissionDocuments', 'lngDocID'),
    fetchAllRows(supabase, 'tblPayments', 'lngPaymentID'),
    fetchAllRows(supabase, 'tblStudentAssessment', 'lngAssessmentID'),
    fetchAllRows(supabase, 'tblStudentLifecycleHistory', 'lngLifecycleHistoryID')
  ]);

  const synStudents = students.filter((s) => s.strUpdatedBy === DATASET_MARKER);
  const synIdSet = new Set(synStudents.map((s) => Number(s.lngStudentID)));
  const collegeById = new Map(colleges.map((c) => [Number(c.lngCollegeID), c]));
  const courseById = new Map(courses.map((c) => [Number(c.lngCourseID), c]));
  const linkByStudentId = new Map(links.map((l) => [Number(l.lngStudentID), l]));
  const admissionByStudentId = new Map(admissions.map((a) => [Number(a.lngStudentID), a]));

  const authUsersByEmail = await listAllAuthUsers(supabase);
  const authIds = new Set(Array.from(authUsersByEmail.values()).map((u) => u.id));

  const statusCounts = {};
  const collegeCounts = {};
  let linkedAuthCount = 0;
  let officialStudentIdCount = 0;
  let pendingApplicantUsernameCount = 0;
  let missingFieldsCount = 0;
  const uniqueStudentNos = new Set();
  const uniqueUsernames = new Set();
  const uniqueLrns = new Set();

  for (const s of synStudents) {
    statusCounts[s.strLifecycleStatus] = (statusCounts[s.strLifecycleStatus] || 0) + 1;
    const link = linkByStudentId.get(Number(s.lngStudentID));
    const course = link ? courseById.get(Number(link.lngCourseID)) : null;
    const college = course ? collegeById.get(Number(course.lngCollegeID)) : null;
    const colKey = college ? `${college.strCollegeCode} (${college.strCollegeName})` : 'UNMAPPED';
    collegeCounts[colKey] = (collegeCounts[colKey] || 0) + 1;

    if (s.authUserId && authIds.has(s.authUserId)) linkedAuthCount += 1;
    if (String(s.strStudentNo || '').startsWith('STU-2026-')) officialStudentIdCount += 1;
    if (s.strLifecycleStatus === 'Pending Application' && s.strUsername) pendingApplicantUsernameCount += 1;

    uniqueStudentNos.add(s.strStudentNo);
    uniqueUsernames.add(s.strUsername);
    const edu = s.jsonEducationalBg || {};
    const fam = s.jsonFamilyInfo || {};
    if (edu.lrn) uniqueLrns.add(edu.lrn);
    if (!s.strFirstName || !s.strLastName || !s['hypE-mailAddress'] || !edu.highSchool || !fam.emergencyContactName) {
      missingFieldsCount += 1;
    }
  }

  const synLoads = loads.filter((l) => synIdSet.has(Number(l.lngStudentID)));
  const synActiveLoadsForInactive = synLoads.filter((l) => {
    const s = synStudents.find((st) => Number(st.lngStudentID) === Number(l.lngStudentID));
    return s && ['Pending Application', 'Dropped', 'Graduated', 'Transferred'].includes(s.strLifecycleStatus)
      && l.strTerm === ACTIVE_TERM;
  });
  const synDocs = docs.filter((d) => synIdSet.has(Number(d.lngStudentID)));
  const fabricatedStoragePaths = synDocs.filter((d) => d.strStoragePath !== null);
  const synPayments = payments.filter((p) => synIdSet.has(Number(p.lngStudentID)));
  const synAssessments = assessments.filter((a) => synIdSet.has(Number(a.lngStudentID)));
  const synAdmissions = admissions.filter((a) => synIdSet.has(Number(a.lngStudentID)));
  const synLifecycle = lifecycle.filter((h) => synIdSet.has(Number(h.lngStudentID)));

  // Representative live login tests across all 6 lifecycle statuses (1 per status)
  const authClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const loginChecks = [];
  for (const status of STATUS_ORDER) {
    const rec = records.find((r) => r.lifecycleStatus === status);
    const studentRow = synStudents.find((s) => s.strStudentNo === rec.studentNo);
    const admRow = studentRow ? admissionByStudentId.get(Number(studentRow.lngStudentID)) : null;
    const { data, error } = await authClient.auth.signInWithPassword({
      email: rec.authEmail,
      password: rec.password
    });
    const ok = Boolean(!error && data?.session && data?.user?.id === studentRow?.authUserId);
    const applicantMappingOk = rec.isPending
      ? Boolean(admRow && String(admRow.authApplicantUserID) === String(data?.user?.id) && !admRow.dtmTransitionCompleted)
      : Boolean(admRow && admRow.strAdmissionStatus === 'Approved' && admRow.dtmTransitionCompleted);
    loginChecks.push({
      status,
      identifier: rec.loginIdentifier,
      college: rec.collegeCode,
      program: rec.programCode,
      authSignInOk: ok,
      roleMappingOk: applicantMappingOk,
      error: error?.message || null
    });
  }

  const summary = {
    totalSyntheticStudents: synStudents.length,
    totalLinkedAuthAccounts: linkedAuthCount,
    uniqueOfficialStudentIds: officialStudentIdCount,
    uniquePendingApplicantUsernames: pendingApplicantUsernameCount,
    uniqueStudentNos: uniqueStudentNos.size,
    uniqueUsernames: uniqueUsernames.size,
    uniqueLrns: uniqueLrns.size,
    missingRequiredFields: missingFieldsCount,
    activeLoadsOnInactiveStatuses: synActiveLoadsForInactive.length,
    fabricatedDocumentStoragePaths: fabricatedStoragePaths.length,
    countsByStatus: statusCounts,
    countsByCollege: collegeCounts,
    relatedRecords: {
      courseLinks: links.filter((l) => synIdSet.has(Number(l.lngStudentID))).length,
      admissions: synAdmissions.length,
      subjectLoads: synLoads.length,
      simulatedDocuments: synDocs.length,
      simulatedPayments: synPayments.length,
      assessments: synAssessments.length,
      lifecycleHistory: synLifecycle.length
    },
    representativeLoginChecks: loginChecks
  };

  console.log(JSON.stringify(summary, null, 2));

  const assertions = [
    [synStudents.length === 600, `Expected 600 synthetic students, got ${synStudents.length}`],
    [linkedAuthCount === 600, `Expected 600 linked Auth accounts, got ${linkedAuthCount}`],
    [officialStudentIdCount === 500, `Expected 500 official Student IDs, got ${officialStudentIdCount}`],
    [pendingApplicantUsernameCount === 100, `Expected 100 pending applicant usernames, got ${pendingApplicantUsernameCount}`],
    [statusCounts['Officially Enrolled'] === 300, 'Officially Enrolled must be 300'],
    [statusCounts['Unofficially Enrolled'] === 100, 'Unofficially Enrolled must be 100'],
    [statusCounts['Pending Application'] === 100, 'Pending Application must be 100'],
    [statusCounts['Dropped'] === 30, 'Dropped must be 30'],
    [statusCounts['Graduated'] === 40, 'Graduated must be 40'],
    [statusCounts['Transferred'] === 30, 'Transferred must be 30'],
    [uniqueLrns.size === 600, `Expected 600 unique LRNs, got ${uniqueLrns.size}`],
    [missingFieldsCount === 0, `Missing required fields on ${missingFieldsCount} records`],
    [synActiveLoadsForInactive.length === 0, 'Inactive statuses must have 0 active-term enrollments'],
    [fabricatedStoragePaths.length === 0, 'Simulated documents must never fabricate strStoragePath'],
    [loginChecks.every((c) => c.authSignInOk && c.roleMappingOk), 'All 6 representative login checks must pass']
  ];

  const failed = assertions.filter(([ok]) => !ok).map(([, msg]) => msg);
  if (failed.length) {
    throw new Error(`Verification failed:\n- ${failed.join('\n- ')}`);
  }
  console.log('ALL VERIFICATION ASSERTIONS PASSED!');
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes('--cleanup')
    ? 'cleanup'
    : (args.includes('--apply')
      ? 'apply'
      : (args.includes('--verify') ? 'verify' : 'dry-run'));

  assertAuthorizedDemoEnvironment(args);

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const records = buildSyntheticPopulation();

  if (mode === 'dry-run') {
    await runDryRun(records, supabase);
  } else if (mode === 'cleanup') {
    await runCleanup(supabase);
  } else if (mode === 'apply') {
    await runApply(records, supabase);
  } else if (mode === 'verify') {
    await runVerify(records, supabase);
  }
}

main().catch((err) => {
  console.error('Seeder failed:', err.message || err);
  process.exit(1);
});

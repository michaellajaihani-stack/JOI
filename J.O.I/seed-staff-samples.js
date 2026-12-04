require('dotenv').config();

const { createClient } = require('@supabase/supabase-js');
const crypto = require('node:crypto');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in J.O.I/.env before running seed-staff-samples.js.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const securePassword = (envName) => (
  process.env[envName] ||
  crypto.randomBytes(18).toString('base64url')
);

const SAMPLE_STAFF = [
  {
    strAccess: 'ADMIN',
    strEmpCode: 'ADM-2026-001',
    strEmpName: 'System Administrator',
    strEmpEmail: 'admin@joiacademy.edu.ph',
    password: securePassword('SEED_ADMIN_PASSWORD'),
    strDepartment: 'IT & Systems Administration',
    positionName: 'System Administrator'
  },
  {
    strAccess: 'REGISTRAR',
    strEmpCode: 'REG-2026-001',
    strEmpName: 'Maria Clara Santos',
    strEmpEmail: 'registrar@joiacademy.edu.ph',
    password: securePassword('SEED_REGISTRAR_PASSWORD'),
    strDepartment: 'Office of the University Registrar',
    positionName: 'University Registrar'
  },
  {
    strAccess: 'FINANCE',
    strEmpCode: 'FIN-2026-001',
    strEmpName: 'Rafael Mendoza',
    strEmpEmail: 'finance@joiacademy.edu.ph',
    password: securePassword('SEED_FINANCE_PASSWORD'),
    strDepartment: 'Student Accounts & Treasury',
    positionName: 'Finance & Accounting Officer'
  },
  {
    strAccess: 'DEAN',
    strEmpCode: 'DEA-2026-001',
    strEmpName: 'Dr. Elena Marquez',
    strEmpEmail: 'dean@joiacademy.edu.ph',
    password: securePassword('SEED_DEAN_PASSWORD'),
    strDepartment: 'Tech & Engineering',
    positionName: 'Department Dean',
    collegeCode: 'TECH'
  },
  {
    strAccess: 'DEAN',
    strEmpCode: 'DEA-BUS-001',
    strEmpName: 'Dr. Victoria Navarro',
    strEmpEmail: 'dean.business@joiacademy.edu.ph',
    password: securePassword('SEED_DEAN_BUSINESS_PASSWORD'),
    strDepartment: 'Business & Management',
    positionName: 'Department Dean',
    collegeCode: 'BUS'
  },
  {
    strAccess: 'DEAN',
    strEmpCode: 'DEA-AHS-001',
    strEmpName: 'Dr. Nina Villanueva',
    strEmpEmail: 'dean.health@joiacademy.edu.ph',
    password: securePassword('SEED_DEAN_HEALTH_PASSWORD'),
    strDepartment: 'Allied Health & Sciences',
    positionName: 'Department Dean',
    collegeCode: 'AHS'
  },
  {
    strAccess: 'DEAN',
    strEmpCode: 'DEA-APE-001',
    strEmpName: 'Dr. Mateo Salazar',
    strEmpEmail: 'dean.arts@joiacademy.edu.ph',
    password: securePassword('SEED_DEAN_ARTS_PASSWORD'),
    strDepartment: 'Arts, Public Safety & Education',
    positionName: 'Department Dean',
    collegeCode: 'APE'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-2026-001',
    strEmpName: 'Prof. Gabriel Reyes',
    strEmpEmail: 'faculty@joiacademy.edu.ph',
    password: securePassword('SEED_TECH_FACULTY_1_PASSWORD'),
    strDepartment: 'Tech & Engineering',
    positionName: 'College Professor / Faculty',
    collegeCode: 'TECH'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-TECH-002',
    strEmpName: 'Prof. Lucas Ortiz',
    strEmpEmail: 'faculty.tech2@joiacademy.edu.ph',
    password: securePassword('SEED_TECH_FACULTY_2_PASSWORD'),
    strDepartment: 'Tech & Engineering',
    positionName: 'College Professor / Faculty',
    collegeCode: 'TECH'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-2026-002',
    strEmpName: 'Prof. Amanda Cruz',
    strEmpEmail: 'mathematics.faculty@joiacademy.edu.ph',
    password: securePassword('SEED_BUS_FACULTY_1_PASSWORD'),
    strDepartment: 'Business & Management',
    positionName: 'College Professor / Faculty',
    collegeCode: 'BUS'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-BUS-002',
    strEmpName: 'Prof. Daniel Flores',
    strEmpEmail: 'faculty.business2@joiacademy.edu.ph',
    password: securePassword('SEED_BUS_FACULTY_2_PASSWORD'),
    strDepartment: 'Business & Management',
    positionName: 'College Professor / Faculty',
    collegeCode: 'BUS'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-2026-003',
    strEmpName: 'Prof. Lorenzo Garcia',
    strEmpEmail: 'humanities.faculty@joiacademy.edu.ph',
    password: securePassword('SEED_HEALTH_FACULTY_1_PASSWORD'),
    strDepartment: 'Allied Health & Sciences',
    positionName: 'College Professor / Faculty',
    collegeCode: 'AHS'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-AHS-002',
    strEmpName: 'Prof. Camille Santos',
    strEmpEmail: 'faculty.health2@joiacademy.edu.ph',
    password: securePassword('SEED_HEALTH_FACULTY_2_PASSWORD'),
    strDepartment: 'Allied Health & Sciences',
    positionName: 'College Professor / Faculty',
    collegeCode: 'AHS'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-2026-004',
    strEmpName: 'Prof. Sofia Mendoza',
    strEmpEmail: 'general.faculty@joiacademy.edu.ph',
    password: securePassword('SEED_ARTS_FACULTY_1_PASSWORD'),
    strDepartment: 'Arts, Public Safety & Education',
    positionName: 'College Professor / Faculty',
    collegeCode: 'APE'
  },
  {
    strAccess: 'FACULTY',
    strEmpCode: 'FAC-APE-002',
    strEmpName: 'Prof. Adrian Reyes',
    strEmpEmail: 'faculty.arts2@joiacademy.edu.ph',
    password: securePassword('SEED_ARTS_FACULTY_2_PASSWORD'),
    strDepartment: 'Arts, Public Safety & Education',
    positionName: 'College Professor / Faculty',
    collegeCode: 'APE'
  }
];

async function ensurePositions() {
  const defaults = [
    'System Administrator',
    'University Registrar',
    'Finance & Accounting Officer',
    'College Professor / Faculty',
    'Department Dean'
  ];
  const { data: existing, error } = await supabase.from('tblEmpJobPosition').select('*');
  if (error) throw error;

  const byName = new Map(existing.map((p) => [p.strEmpPosition, p.lngEmpPositionID]));
  for (const name of defaults) {
    if (!byName.has(name)) {
      const { data: inserted, error: insErr } = await supabase
        .from('tblEmpJobPosition')
        .insert({ strEmpPosition: name })
        .select('*')
        .single();
      if (insErr) throw insErr;
      byName.set(name, inserted.lngEmpPositionID);
    }
  }
  return byName;
}

async function ensureColleges() {
  const defaults = [
    { code: 'TECH', name: 'Tech & Engineering' },
    { code: 'BUS', name: 'Business & Management' },
    { code: 'AHS', name: 'Allied Health & Sciences' },
    { code: 'APE', name: 'Arts, Public Safety & Education' }
  ];
  const { data: existing, error } = await supabase.from('tblColleges').select('lngCollegeID,strCollegeCode');
  if (error) throw error;

  const byCode = new Map(existing.map((college) => [college.strCollegeCode, college.lngCollegeID]));
  for (const college of defaults) {
    if (byCode.has(college.code)) continue;
    const { data, error: insertError } = await supabase
      .from('tblColleges')
      .insert({ strCollegeCode: college.code, strCollegeName: college.name })
      .select('lngCollegeID')
      .single();
    if (insertError) throw insertError;
    byCode.set(college.code, data.lngCollegeID);
  }
  return byCode;
}

async function listAllAuthUsers() {
  const users = [];
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...(data.users || []));
    if (!data.users || data.users.length < 200) break;
    page += 1;
  }
  return users;
}

async function ensureAuthUser(staff, existingUsers) {
  const emailLower = staff.strEmpEmail.toLowerCase();
  const existing = existingUsers.find((u) => String(u.email || '').toLowerCase() === emailLower);
  const rotateCredential = process.argv.includes('--rotate-college-sample-passwords')
    && ['DEAN', 'FACULTY'].includes(staff.strAccess);
  if (existing) {
    if (rotateCredential) {
      if (staff.password.length < 12) throw new Error(`Password for ${staff.strEmpEmail} must be at least 12 characters long.`);
      const { error } = await supabase.auth.admin.updateUserById(existing.id, {
        password: staff.password,
        user_metadata: { full_name: staff.strEmpName, role: staff.strAccess, college: staff.strDepartment }
      });
      if (error) throw error;
      console.log(`  [CREDENTIAL] ${staff.strEmpCode} / ${staff.strEmpEmail}: ${staff.password}`);
    }
    return existing.id;
  }
  if (staff.password.length < 12) throw new Error(`Password for ${staff.strEmpEmail} must be at least 12 characters long.`);
  const { data, error } = await supabase.auth.admin.createUser({
    email: staff.strEmpEmail,
    password: staff.password,
    email_confirm: true,
    user_metadata: { full_name: staff.strEmpName, role: staff.strAccess, college: staff.strDepartment }
  });
  if (error || !data.user) throw error || new Error(`Failed to create auth user for ${staff.strEmpEmail}`);
  console.log(`  [CREDENTIAL] ${staff.strEmpCode} / ${staff.strEmpEmail}: ${staff.password}`);
  return data.user.id;
}

async function upsertEmployee(staff, authUserId, positionId, collegeId) {
  const { data: existing, error: findErr } = await supabase
    .from('tblEmployees')
    .select('*')
    .or(`strEmpCode.eq.${staff.strEmpCode},strEmpEmail.eq.${staff.strEmpEmail}`)
    .maybeSingle();
  if (findErr) throw findErr;

  const baseRecord = {
    authUserId,
    strEmpCode: staff.strEmpCode,
    strEmpName: staff.strEmpName,
    strEmpEmail: staff.strEmpEmail,
    lngEmpPositionID: positionId,
    strAccess: staff.strAccess,
    strDepartment: staff.strDepartment,
    lngCollegeID: collegeId || null,
    ysnActive: existing?.ysnActive ?? 1
  };

  const writeOp = async (payload) => {
    if (existing) {
      return supabase
        .from('tblEmployees')
        .update(payload)
        .eq('lngEmpID', existing.lngEmpID)
        .select('*')
        .single();
    }
    return supabase
      .from('tblEmployees')
      .insert(payload)
      .select('*')
      .single();
  };

  let { data, error } = await writeOp(baseRecord);
  if (error && String(error.message || '').includes('ysnActive')) {
    const { ysnActive, ...withoutActive } = baseRecord;
    ({ data, error } = await writeOp(withoutActive));
  }
  if (error) throw error;
  return data;
}

async function main() {
  console.log('Seeding J.O.I Academy sample staff accounts...');
  const positionByName = await ensurePositions();
  const collegeByCode = await ensureColleges();
  const existingUsers = await listAllAuthUsers();

  for (const staff of SAMPLE_STAFF) {
    const collegeId = staff.collegeCode ? collegeByCode.get(staff.collegeCode) : null;
    if (['DEAN', 'FACULTY'].includes(staff.strAccess) && !collegeId) {
      throw new Error(`Missing college mapping for ${staff.strEmpEmail} (${staff.collegeCode}).`);
    }
    const authUserId = await ensureAuthUser(staff, existingUsers);
    const positionId = positionByName.get(staff.positionName);
    const employee = await upsertEmployee(staff, authUserId, positionId, collegeId);
    console.log(`  [OK] ${staff.strAccess} -> ${staff.strEmpCode} (${staff.strEmpEmail}) | lngEmpID=${employee.lngEmpID}`);
  }
  if (process.argv.includes('--rotate-college-sample-passwords')) {
    console.log('College Dean and Faculty sample credentials were rotated; share terminal output privately.');
  } else {
    console.log('Run with --rotate-college-sample-passwords to issue and print credentials for existing sample Dean and Faculty accounts.');
  }
  console.log('Staff sample seeding complete.');
}

main().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});

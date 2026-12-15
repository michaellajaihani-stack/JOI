/* =========================================================================
   JEWEL OF INTELLECT (J.O.I) ACADEMY — FRONTEND PORTAL APPLICATION
   Implements Landing, Applicants Module, Students Module, Faculty/Staff Module,
   5-Page Applicant Intake Wizard, and Multi-Role Real-Time Dashboards
   ========================================================================= */

(function () {
  const DRAFT_STORAGE_KEY = 'joi_applicant_intake_draft_v1';
  const MAX_ADMISSION_DOC_BYTES = 20 * 1024 * 1024;
  const ADMISSION_DOCUMENTS = [
    { category: 'form-138', label: 'Form 138' },
    { category: 'good-moral', label: 'Certificate of Good Moral Character' },
    { category: 'birth-certificate', label: 'Birth Certificate' }
  ];
  const ADMISSION_DOC_ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';

  const defaultDraft = {
    step: 1,
    courseId: '',
    username: '',
    password: '',
    confirmedReview: false,
    personal: {
      applicantType: '',
      title: '',
      firstName: '',
      middleName: '',
      lastName: '',
      dob: '',
      sex: '',
      email: '',
      telephone: '',
      altTelephone: '',
      address1: '',
      address2: '',
      city: '',
      county: '',
      postCode: '',
      country: 'Philippines'
    },
    education: {
      highSchool: '',
      lrn: '',
      strand: '',
      gradYear: '',
      gwa: '',
      honors: '',
      previousCollege: ''
    },
    family: {
      fatherName: '',
      fatherOccupation: '',
      motherName: '',
      motherOccupation: '',
      emergencyContactName: '',
      emergencyContactRelation: '',
      emergencyContactPhone: '',
      annualIncome: ''
    }
  };

  const REGISTRAR_LIFECYCLE_TABS = [
    { id: 'registrar-official', status: 'Officially Enrolled', label: 'Officially Enrolled' },
    { id: 'registrar-unofficial', status: 'Unofficially Enrolled', label: 'Unofficially Enrolled' },
    { id: 'registrar-pending', status: 'Pending Application', label: 'Pending Application' },
    { id: 'registrar-dropped', status: 'Dropped', label: 'Dropped' },
    { id: 'registrar-graduated', status: 'Graduated', label: 'Graduated' },
    { id: 'registrar-transferred', status: 'Transferred', label: 'Transferred' }
  ];

  const ROLE_TABS = {
    ADMIN: [
      ...REGISTRAR_LIFECYCLE_TABS,
      { id: 'admin-dashboard', label: 'System Config & Accounts' },
      { id: 'admin-colleges', label: 'Colleges & Staff' },
      { id: 'admin-database', label: 'Database Management' },
      { id: 'registrar-documents', label: 'Registrar: Docs & Clearance' },
      { id: 'registrar-sections', label: 'Registrar: Courses & Sections' },
      { id: 'registrar-placement', label: 'Registrar: Placement & Master Lists' },
      { id: 'finance-payments', label: 'Finance: Payments & Balances' },
      { id: 'faculty-grades', label: 'Faculty: Classes & Grades' },
      { id: 'office-inquiries', label: 'Student Inquiries' }
    ],
    REGISTRAR: [
      ...REGISTRAR_LIFECYCLE_TABS,
      { id: 'registrar-sections', label: 'Courses, Blocks & Sections' },
      { id: 'registrar-placement', label: 'Student Placement & Master Lists' },
      { id: 'registrar-colleges', label: 'Colleges & Staff' },
      { id: 'office-inquiries', label: 'Student Inquiries' }
    ],
    FINANCE: [
      { id: 'finance-payments', label: 'Balances & Payments' },
      { id: 'office-inquiries', label: 'Student Inquiries' }
    ],
    DEAN: [
      { id: 'dean-faculty', label: 'Faculty' },
      { id: 'dean-workloads', label: 'Workloads' },
      { id: 'dean-class-list', label: 'Master Class List' },
      { id: 'dean-grade-approvals', label: 'Grades Approval' },
      { id: 'dean-grade-window', label: 'Grade Submission Window' },
      { id: 'office-inquiries', label: 'Student Inquiries' }
    ],
    FACULTY: [
      { id: 'faculty-classes', label: 'My College & Classes' },
      { id: 'faculty-class-list', label: 'Master Class List' },
      { id: 'faculty-grades', label: 'Grade Submission' }
    ]
  };

  const state = {
    view: 'landing', // 'landing' | 'applicants-auth' | 'students-auth' | 'faculty-auth' | 'password-recovery' | 'applicant-intake' | 'student-portal' | 'staff-portal'
    authNotice: null,
    authInput: {
      identifier: '',
      password: '',
      showPassword: false,
      staffEmpCode: '',
      staffEmail: '',
      staffVerified: null
    },
    forgotPasswordModal: {
      open: false,
      returnView: 'landing',
      email: '',
      submitting: false,
      sentEmail: '',
      confirmationMessage: '',
      error: ''
    },
    passwordRecovery: {
      active: false,
      verifying: false,
      valid: false,
      accessToken: '',
      refreshToken: '',
      tokenHash: '',
      email: '',
      roleLabel: '',
      redirectView: 'landing',
      newPassword: '',
      confirmPassword: '',
      showNewPassword: false,
      showConfirmPassword: false,
      submitting: false,
      error: ''
    },
    currentUser: null,
    studentBundle: null,
    studentPaymentSummaryRefreshInFlight: false,
    applicantPaymentSummaryRefreshInFlight: false,
    applicantPaymentBusy: false,
    applicantReceiptPreviewUrl: null,
    applicantStatus: null,
    staffOverview: null,
    registrarPage: null,
    registrarProfile: null,
    registrarFilters: { search: '', collegeId: '', courseId: '', yearLevel: '', term: '', sectionId: '', page: 1 },
    financeFilters: { category: 'all', search: '', qrStatus: 'ALL' },
    publicCourses: [],
    studentTab: 'overview', // 'overview' | 'grades' | 'courses' | 'payments' | 'documents' | 'profile' | 'contacts'
    studentPaymentStatusFilter: 'ALL',
    officeInquiriesFilter: {
      office: 'ALL',
      status: 'ALL',
      search: ''
    },
    studentDocCategoryFilter: 'ALL',
    studentGradesTermFilter: 'ALL',
    lastStudentInquiryNotice: null,
    staffTab: 'registrar-pending',
    lastRegistrarLifecycleTab: 'registrar-official',
    masterListSectionFilter: 'ALL',
    masterListSearch: '',
    masterClassList: {
      programCode: 'ALL',
      subjectCode: '',
      sectionId: '',
      loading: false,
      error: '',
      data: null
    },
    facultyGradesFilter: {
      subjectCode: '',
      sectionId: '',
      bulkBusy: false
    },
    deanWorkloadsFilter: {
      programCode: 'ALL',
      status: 'ALL',
      search: ''
    },
    deanFacultyFilter: {
      programCode: 'ALL',
      search: ''
    },
    deanFacultySubjectsModalEmpId: null,
    deanGradesFilter: {
      subjectCode: 'ALL',
      sectionId: 'ALL',
      status: 'Submitted',
      search: '',
      bulkBusy: false
    },
    registrarCollegesFilter: {
      collegeId: 'ALL',
      search: ''
    },
    registrarSectionsFilter: {
      courseId: 'ALL',
      sectionName: 'ALL',
      search: ''
    },
    adminSelectedTable: 'tblEmployees',
    registrarEditSection: null,
    registrarTransferLoad: null,
    financeReceiptPreviewPaymentId: null,
    registrarDocumentPreview: null,
    paymentReceiptPreviewUrl: null,
    documentPreviewUrls: {},
    applicationDocuments: {},
    applicationDocumentErrors: {},
    intakeErrors: {},
    intakeSavedAt: null,
    credentialUpdateBusy: false,
    showApplicantTempPassword: false,
    verificationEmailResending: false,
    lastVerificationEmailNotice: null,
    submissionConfirmationModal: null,
    curriculumBrowser: { courseCode: '', yearLevel: 1, semester: 1 },
    intakeDraft: JSON.parse(JSON.stringify(defaultDraft))
  };

  function loadSavedIntakeDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const draft = parsed.draft || parsed;
      const merged = {
        ...JSON.parse(JSON.stringify(defaultDraft)),
        ...draft,
        personal: { ...defaultDraft.personal, ...(draft.personal || {}) },
        education: { ...defaultDraft.education, ...(draft.education || {}) },
        family: { ...defaultDraft.family, ...(draft.family || {}) }
      };
      return { draft: merged, savedAt: parsed.savedAt || null };
    } catch (_) {
      return null;
    }
  }

  function persistIntakeDraft(showFeedback = false) {
    const savedAt = new Date().toISOString();
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
        draft: state.intakeDraft,
        savedAt
      }));
      state.intakeSavedAt = savedAt;
    } catch (_) {
      if (showFeedback) {
        showToast('Could not save draft in browser storage.', 'error');
      }
      return false;
    }
    if (showFeedback) {
      showToast(`Application progress saved (Step ${state.intakeDraft.step} of 5). You can return anytime to continue.`, 'success');
      render();
    }
    return true;
  }

  function resetIntakeForm() {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch (_) {}
    state.intakeDraft = JSON.parse(JSON.stringify(defaultDraft));
    state.intakeSavedAt = null;
    state.intakeErrors = {};
    state.applicationDocuments = {};
    state.applicationDocumentErrors = {};
  }

  function clearIntakeFieldError(fieldKey) {
    if (state.intakeErrors && state.intakeErrors[fieldKey]) {
      delete state.intakeErrors[fieldKey];
      const input = document.querySelector(`[data-intake-field="${fieldKey}"]`);
      if (input) {
        input.setAttribute('aria-invalid', 'false');
        const container = input.closest('.form-field');
        if (container) container.classList.remove('has-error');
        const errEl = container?.querySelector('.field-error-msg');
        if (errEl) {
          errEl.textContent = '';
          errEl.hidden = true;
        }
      }
    }
  }

  const INTAKE_FIELD_LABELS = {
    'personal.applicantType': 'Applicant Classification',
    courseId: 'Degree Program Applying For',
    'personal.title': 'Title',
    'personal.firstName': 'First Name',
    'personal.middleName': 'Middle Name',
    'personal.lastName': 'Last Name',
    'personal.dob': 'Date of Birth',
    'personal.sex': 'Sex',
    'personal.email': 'Email Address',
    'personal.telephone': 'Mobile Telephone',
    'personal.altTelephone': 'Alternate Telephone',
    'personal.address1': 'Street Address 1',
    'personal.address2': 'Village / Barangay',
    'personal.city': 'City',
    'personal.postCode': 'Postal Code',
    'education.highSchool': 'Senior High School / Last School Attended',
    'education.lrn': 'Learner Reference Number (LRN)',
    'education.strand': 'SHS Academic Track / Strand',
    'education.gradYear': 'Year Graduated',
    'education.gwa': 'General Weighted Average (GWA %)',
    'family.fatherName': "Father's Full Name",
    'family.fatherOccupation': "Father's Occupation",
    'family.motherName': "Mother's Full Name",
    'family.motherOccupation': "Mother's Occupation",
    'family.emergencyContactName': 'Primary Emergency Contact Name',
    'family.emergencyContactRelation': 'Relationship',
    'family.emergencyContactPhone': 'Primary Emergency Contact Number',
    'family.annualIncome': 'Household Annual Income Bracket'
  };

  function getIntakeMissingFieldLabels(errors) {
    return Object.keys(errors || {}).map((key) => INTAKE_FIELD_LABELS[key] || key);
  }

  function validateIntakeStep(stepNum) {
    const d = state.intakeDraft;
    const errors = {};
    const req = (key, value, label = 'This field is required.') => {
      if (!String(value ?? '').trim()) {
        errors[key] = label;
        return false;
      }
      return true;
    };

    const PH_MOBILE_RE = /^09\d{9}$/;
    const PH_ALT_PHONE_RE = /^(?:\d{8}|\d{10}|09\d{9})$/;
    const PH_POSTAL_RE = /^\d{4}$/;
    const NAME_CITY_RE = /^[A-Za-zÑñ][A-Za-zÑñ\s'.-]*$/;
    const ADDRESS_RE = /^[A-Za-zÑñ0-9\s.,#/-]+$/;

    if (stepNum === 1) {
      req('personal.applicantType', d.personal.applicantType);
      req('courseId', d.courseId);
      req('personal.title', d.personal.title);
      if (req('personal.firstName', d.personal.firstName) && !NAME_CITY_RE.test(String(d.personal.firstName).trim())) {
        errors['personal.firstName'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      if (String(d.personal.middleName || '').trim() && !NAME_CITY_RE.test(String(d.personal.middleName).trim())) {
        errors['personal.middleName'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      if (req('personal.lastName', d.personal.lastName) && !NAME_CITY_RE.test(String(d.personal.lastName).trim())) {
        errors['personal.lastName'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      if (req('personal.dob', d.personal.dob)) {
        const parsedDob = new Date(`${d.personal.dob}T00:00:00Z`);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(String(d.personal.dob)) ||
          Number.isNaN(parsedDob.valueOf()) ||
          parsedDob.toISOString().slice(0, 10) !== d.personal.dob
        ) {
          errors['personal.dob'] = 'Enter a valid date of birth.';
        }
      }
      if (req('personal.sex', d.personal.sex)) {
        if (!['Male', 'Female'].includes(String(d.personal.sex).trim())) {
          errors['personal.sex'] = 'Select Male or Female.';
        }
      }
      if (req('personal.email', d.personal.email)) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(d.personal.email).trim())) {
          errors['personal.email'] = 'Enter a valid email address.';
        }
      }
      if (req('personal.telephone', d.personal.telephone) && !PH_MOBILE_RE.test(String(d.personal.telephone).trim())) {
        errors['personal.telephone'] = 'Enter a valid 11-digit PH mobile number starting with 09.';
      }
      if (String(d.personal.altTelephone || '').trim() && !PH_ALT_PHONE_RE.test(String(d.personal.altTelephone).trim())) {
        errors['personal.altTelephone'] = 'Enter a valid 8-digit, 10-digit landline (e.g. 0288124400), or 11-digit PH mobile number (09XXXXXXXXX).';
      }
      if (req('personal.address1', d.personal.address1) && !ADDRESS_RE.test(String(d.personal.address1).trim())) {
        errors['personal.address1'] = 'Use only letters, numbers, spaces, and standard address punctuation (. , - # /).';
      }
      if (req('personal.address2', d.personal.address2) && !ADDRESS_RE.test(String(d.personal.address2).trim())) {
        errors['personal.address2'] = 'Use only letters, numbers, spaces, and standard address punctuation (. , - # /).';
      }
      if (req('personal.city', d.personal.city) && !NAME_CITY_RE.test(String(d.personal.city).trim())) {
        errors['personal.city'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      if (req('personal.postCode', d.personal.postCode) && !PH_POSTAL_RE.test(String(d.personal.postCode).trim())) {
        errors['personal.postCode'] = 'Enter a valid 4-digit Philippine postal code (e.g. 1209).';
      }
    } else if (stepNum === 2) {
      req('education.highSchool', d.education.highSchool);
      req('education.lrn', d.education.lrn);
      req('education.strand', d.education.strand);
      if (req('education.gradYear', d.education.gradYear)) {
        const y = Number(d.education.gradYear);
        const maxYear = new Date().getFullYear();
        if (!Number.isInteger(y) || y < 1950 || y > maxYear) {
          errors['education.gradYear'] = `Enter a valid graduation year (1950–${maxYear}).`;
        }
      }
      if (req('education.gwa', d.education.gwa)) {
        const gwa = Number(d.education.gwa);
        if (!Number.isFinite(gwa) || gwa < 0 || gwa > 100) {
          errors['education.gwa'] = 'GWA must be between 0 and 100.';
        }
      }
    } else if (stepNum === 3) {
      if (req('family.fatherName', d.family.fatherName) && !NAME_CITY_RE.test(String(d.family.fatherName).trim())) {
        errors['family.fatherName'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      req('family.fatherOccupation', d.family.fatherOccupation);
      if (req('family.motherName', d.family.motherName) && !NAME_CITY_RE.test(String(d.family.motherName).trim())) {
        errors['family.motherName'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      req('family.motherOccupation', d.family.motherOccupation);
      if (req('family.emergencyContactName', d.family.emergencyContactName) && !NAME_CITY_RE.test(String(d.family.emergencyContactName).trim())) {
        errors['family.emergencyContactName'] = 'Use letters (A–Z, Ñ), spaces, hyphens, apostrophes, or periods only.';
      }
      req('family.emergencyContactRelation', d.family.emergencyContactRelation);
      if (req('family.emergencyContactPhone', d.family.emergencyContactPhone) && !PH_ALT_PHONE_RE.test(String(d.family.emergencyContactPhone).trim())) {
        errors['family.emergencyContactPhone'] = 'Enter a valid 11-digit PH mobile (09XXXXXXXXX) or 8/10-digit landline number.';
      }
      req('family.annualIncome', d.family.annualIncome);
    }

    return {
      valid: Object.keys(errors).length === 0,
      errors,
      missingLabels: getIntakeMissingFieldLabels(errors)
    };
  }

  function focusFirstInvalidIntakeField(errors) {
    const firstKey = Object.keys(errors || {})[0];
    if (!firstKey) return;
    window.requestAnimationFrame(() => {
      const el = document.querySelector(`[data-intake-field="${firstKey}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      }
    });
  }

  function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    if (type === 'error') el.style.borderLeftColor = '#ef4444';
    if (type === 'success') el.style.borderLeftColor = '#22c55e';
    el.innerHTML = `<div style="font-weight:700;margin-bottom:2px;">${type === 'error' ? 'System Alert' : 'JOI Portal Notification'}</div><div>${escapeHtml(msg)}</div>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 4200);
  }

  const OFFICIAL_PASSING_GRADES = new Set(['1.00', '1.0', '1.25', '1.50', '1.5', '1.75', '2.00', '2.0', '2.25', '2.50', '2.5', '2.75', '3.00', '3.0']);
  const OFFICIAL_DROPPED_CODES = new Set(['DRP', 'DROPPED', 'OW', 'UW', 'WITHDRAWN']);

  function getOfficialGradeRemark(rawGrade, rawStatus = '') {
    const statusUpper = String(rawStatus || '').trim().toUpperCase();
    const gradeUpper = String(rawGrade || '').trim().toUpperCase();
    if (statusUpper === 'DROPPED' || statusUpper === 'WITHDRAWN' || OFFICIAL_DROPPED_CODES.has(gradeUpper)) {
      return { label: 'Dropped', cls: 'badge-remark-dropped' };
    }
    if (gradeUpper === 'INC') {
      return { label: 'INC', cls: 'badge-remark-inc' };
    }
    if (gradeUpper === '5.00' || gradeUpper === '5.0' || gradeUpper === '5') {
      return { label: 'Failed', cls: 'badge-remark-failed' };
    }
    if (OFFICIAL_PASSING_GRADES.has(gradeUpper)) {
      return { label: 'Passed', cls: 'badge-remark-passed' };
    }
    const num = Number(gradeUpper);
    if (gradeUpper && Number.isFinite(num) && num >= 1.0 && num <= 3.0) {
      return { label: 'Passed', cls: 'badge-remark-passed' };
    }
    if (gradeUpper && Number.isFinite(num) && num > 3.0 && num <= 5.0) {
      return { label: 'Failed', cls: 'badge-remark-failed' };
    }
    return { label: 'In Progress', cls: 'badge-slate' };
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatPHP(val) {
    const num = Number(val || 0);
    return 'PHP ' + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatSubmittedDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? ''
      : date.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function registrarDocumentFileCell(document) {
    if (!document.strStoragePath) {
      return '<span class="badge badge-warning">No stored file</span>';
    }
    return `
      <div class="document-file-cell">
        <span>${escapeHtml(document.strFileName || 'Uploaded document')}</span>
        <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.openRegistrarDocument(${Number(document.lngDocID)})">View Document</button>
      </div>
    `;
  }

  function paymentStatusLabel(status) {
    if (status === 'Pending Verification') return 'For Approval';
    if (status === 'Paid / Verified') return 'Paid / Approved';
    if (status === 'Failed / Rejected') return 'Rejected / Failed';
    return String(status || '');
  }

  function paymentStatusBadgeClass(status) {
    if (status === 'Paid / Verified') return 'badge-success';
    if (status === 'Pending Verification') return 'badge-warning';
    return 'badge-danger';
  }

  function applicantPaymentStatusLabel(status) {
    const s = String(status || '').trim().toLowerCase();
    if (s.includes('paid') || s.includes('verified') || s.includes('approved')) return 'Verified / Paid';
    if (s.includes('fail') || s.includes('reject')) return 'Failed';
    return 'Pending Verification';
  }

  function registrationFormDocument(data) {
    const student = data.student || {};
    const semester = String(student.strSemester || '');
    const schoolYear = semester.match(/\bAY\s+(.+)$/i)?.[1] || '2026-2027';
    const term = semester.match(/^(1st|2nd) Semester/i)?.[0] || '1st Semester';
    const lastName = String(student.strLastName || '').trim();
    const firstName = String(student.strFirstName || '').trim();
    const middleName = String(student.strMiddleName || '').trim();
    const studentName = [lastName, firstName, middleName].filter(Boolean).join(', ');
    const subjects = Array.isArray(data.subjects) ? data.subjects : [];
    const fees = data.fees || {};
    const totals = subjects.reduce((acc, subject) => ({
      lecture: acc.lecture + Number(subject.intLectureUnits || 0),
      lab: acc.lab + Number(subject.intLabUnits || 0),
      credited: acc.credited + Number(subject.intUnits || 0),
      tuition: acc.tuition + Number(subject.intTuitionUnits || 0)
    }), { lecture: 0, lab: 0, credited: 0, tuition: 0 });
    const safe = (value) => escapeHtml(value ?? '');
    const money = (value) => `₱${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const isOfficial = data.formType === 'official-registration';
    const title = isOfficial ? 'REGISTRATION FORM' : 'PRE - REGISTRATION FORM';
    const formColumns = isOfficial
      ? '<col style="width:3.5%"><col style="width:11.5%"><col style="width:23.5%"><col style="width:10%"><col style="width:5%"><col style="width:5%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:12.5%"><col style="width:14%">'
      : '<col style="width:4%"><col style="width:13%"><col style="width:28%"><col style="width:19%"><col style="width:12%"><col style="width:9%"><col style="width:15%">';
    const headers = isOfficial
      ? '<th>#</th><th>SUBJECT CODE</th><th>DESCRIPTION</th><th>SECTION</th><th>LEC</th><th>LAB</th><th>CREDITED UNITS</th><th>TUITION UNITS</th><th>PROFESSOR</th><th>SCHEDULE</th>'
      : '<th>#</th><th>SUBJECT CODE</th><th>DESCRIPTION</th><th>SCHEDULE</th><th>SECTION</th><th>TOTAL UNITS</th><th>REGISTERED BY</th>';
    const rows = subjects.length ? subjects.map((subject, index) => `
      <tr>
        <td class="c">${index + 1}</td>
        <td class="c">${safe(subject.strSubjectCode)}</td>
        <td>${safe(subject.strSubjectTitle)}</td>
        ${isOfficial ? `
          <td class="c">${safe(subject.strSectionName)}</td>
          <td class="c">${safe(subject.intLectureUnits)}</td>
          <td class="c">${safe(subject.intLabUnits)}</td>
          <td class="c">${safe(subject.intUnits)}</td>
          <td class="c">${safe(subject.intTuitionUnits)}</td>
          <td>${safe(subject.strProfessorName)}</td>
          <td>${safe(subject.strSchedule)}</td>
        ` : `
          <td>${safe(subject.strSchedule)}</td>
          <td class="c">${safe(subject.strSectionName)}</td>
          <td class="c">${safe(subject.intTuitionUnits)}</td>
          <td>${safe(subject.strRegisteredBy)}</td>
        `}
      </tr>
    `).join('') : `<tr><td class="empty-row" colspan="${isOfficial ? 10 : 7}">No subjects assigned for this term.</td></tr>`;

    // Pad up to 8 rows so the table fits comfortably on one A4/Letter page without overflowing
    const padCount = Math.max(0, 8 - subjects.length);
    const padRows = Array.from({ length: padCount }, () => (
      `<tr>${Array.from({ length: isOfficial ? 10 : 7 }, () => '<td>&nbsp;</td>').join('')}</tr>`
    )).join('');

    const totalsRow = isOfficial
      ? `<td colspan="4" class="total-label">TOTAL</td><td class="c">${totals.lecture}</td><td class="c">${totals.lab}</td><td class="c">${totals.credited}</td><td class="c">${totals.tuition}</td><td colspan="2"></td>`
      : `<td colspan="5" class="total-label">TOTAL</td><td class="c">${totals.tuition}</td><td></td>`;
    const miscRows = (fees.miscellaneous || []).map((fee) => `
      <div class="fee-row fee-sub"><span>${safe(fee.label)}</span><span class="colon">:</span><strong>${money(fee.amount)}</strong></div>
    `).join('');
    const otherRows = (fees.otherFeesBreakdown && fees.otherFeesBreakdown.length
      ? fees.otherFeesBreakdown
      : [{ label: 'Other Developmental Fees', amount: fees.otherFees || 0 }]
    ).map((fee) => `
      <div class="fee-row fee-sub"><span>${safe(fee.label)}</span><span class="colon">:</span><strong>${money(fee.amount)}</strong></div>
    `).join('');
    const installmentRows = (fees.installments || []).map((inst) => {
      const isHighlight = /Prelim|Midterm|Finals/i.test(inst.label);
      return `<div class="fee-row ${isHighlight ? 'fee-bold' : ''}"><span>${safe(inst.label)}</span><span class="colon">:</span><strong>${money(inst.amount)}</strong></div>`;
    }).join('');
    const registrationMessage = `Your Pre-Registration is valid for (${Number(data.registrationPeriodDays || 7)}) days only!`;

    return `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <title>${safe(title)}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
        <link href="https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@400;700;900&display=swap" rel="stylesheet" />
        <style>
          @page { size: A4 portrait; margin: 6mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          html, body { margin: 0; padding: 0; background: #fff; color: #0f172a; font: 7.2pt Georgia, "Times New Roman", serif; }
          .page { position: relative; width: 198mm; margin: 0 auto; display: block; }
          .page-content { position: relative; z-index: 2; }
          .watermark { position: absolute; z-index: 0; top: 64mm; left: 50%; transform: translateX(-50%); width: 112mm; height: 112mm; opacity: 0.12; pointer-events: none; object-fit: contain; }
          .brand { display: grid; grid-template-columns: 19mm 1fr 19mm; align-items: center; padding-bottom: 2px; border-bottom: 1.5px solid #C9A227; }
          .brand img { width: 16mm; height: 16mm; object-fit: contain; }
          .brand img.star { justify-self: end; width: 15mm; height: 15mm; }
          .brand-center { text-align: center; }
          .school-name { margin: 0; color: #0B1F3A; font: 700 15.5pt "Cinzel Decorative", Georgia, "Times New Roman", serif; letter-spacing: 0.6px; }
          .school-estd { margin: 1px 0 1px; font: 700 6.2pt Georgia, serif; color: #C9A227; letter-spacing: 1.4px; text-transform: uppercase; }
          .school-address { margin: 1px 0 3px; font: 5.7pt Arial, sans-serif; color: #334155; letter-spacing: 0.4px; text-transform: uppercase; }
          h1 { margin: 1px 0 0; color: #102A4C; font: 700 13.5pt "Cinzel Decorative", Georgia, "Times New Roman", serif; letter-spacing: 0.6px; }
          .form-subtitle { margin-top: 1px; color: #0f172a; font: 6.8pt Georgia, serif; letter-spacing: 0.5px; text-transform: uppercase; }
          .student-info { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 2px 14px; margin: 5px 0 4px; font: 7.2pt Georgia, serif; }
          .info-col { display: flex; flex-direction: column; gap: 2.5px; }
          .field { display: grid; grid-template-columns: 27mm 4mm 1fr; align-items: baseline; }
          .field strong { color: #061c3d; font-weight: 700; }
          .field-val { border-bottom: 0.7px solid #334155; padding: 0 3px 1px; min-height: 3.5mm; font-family: Arial, sans-serif; font-size: 7.1pt; }
          .field-val.plain { border-bottom: none; }
          .name-sub { display: grid; grid-template-columns: 1fr 1fr 1fr; font: 5.4pt Arial, sans-serif; color: #475569; margin-left: 31mm; margin-top: -1.5px; }
          .age-gender-row { display: grid; grid-template-columns: 27mm 4mm 16mm 14mm 4mm 1fr; align-items: baseline; }
          .notice { margin: 3px 0 4px; text-align: center; font: 7.3pt Georgia, serif; color: #061c3d; }
          .arch-note { margin: 2px 0 4px; padding: 2px 6px; background: #fff8e6; border-left: 2.5px solid #d4af37; color: #5d4918; font: italic 6.3pt Arial, sans-serif; }
          table.subjects { display: table !important; width: 100%; border-collapse: collapse; table-layout: fixed; font: 6.4pt Arial, sans-serif; background: transparent; margin: 0; }
          table.subjects thead { display: table-header-group !important; }
          table.subjects tbody { display: table-row-group !important; }
          table.subjects tr { break-inside: avoid; page-break-inside: avoid; }
          table.subjects th { color: #fff; background: #061c3d; font: 700 6.1pt Georgia, serif; text-align: center; padding: 3.5px 2px; border: 1px solid #061c3d; }
          table.subjects td { height: 4.8mm; padding: 1.5px 3px; border: 0.8px solid #1e293b; vertical-align: middle; overflow-wrap: anywhere; background: rgba(255, 255, 255, 0.55); }
          table.subjects td.c { text-align: center; }
          table.subjects tr.total-row td { height: 4.6mm; font-weight: 700; background: rgba(241, 245, 249, 0.9); }
          table.subjects td.total-label { font-family: Georgia, serif; font-weight: 700; padding-left: 4px; }
          .fees { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm; margin-top: 5px; font: 6.6pt Georgia, serif; break-inside: avoid; page-break-inside: avoid; }
          .fees h2 { margin: 0 0 3px; text-align: center; color: #061c3d; font: 700 7pt Georgia, serif; letter-spacing: 0.4px; }
          .fee-row { display: grid; grid-template-columns: 1fr 4mm 22mm; align-items: baseline; min-height: 2.9mm; line-height: 1.24; }
          .fee-row .colon { text-align: center; }
          .fee-row strong { text-align: right; font-family: Arial, sans-serif; font-weight: 600; white-space: nowrap; }
          .fee-row.fee-bold span, .fee-row.fee-bold strong { font-weight: 700; color: #061c3d; }
          .fee-row.fee-sub span:first-child { padding-left: 10px; }
          .fee-total { border-top: 1.4px solid #061c3d; margin-top: 2.5px; padding-top: 2.5px; font-weight: 700; color: #061c3d; font-size: 7.2pt; }
          .permit-box { margin-top: 6px; font: 6.4pt Georgia, serif; line-height: 1.32; color: #0f172a; }
          .permit-title { font-weight: 700; margin-bottom: 3px; }
          .permit-grid { display: grid; grid-template-columns: 24mm 1fr; gap: 1px 8px; margin: 2px 0 5px 10mm; font-weight: 700; }
          .permit-note { font: 5.9pt Georgia, serif; color: #334155; }
          .footer { margin-top: 6px; padding: 2.5mm 14mm; color: #fff; background: #061c3d; display: flex; justify-content: space-between; align-items: center; font: 700 10pt Arial, sans-serif; letter-spacing: 2.2px; break-inside: avoid; page-break-inside: avoid; }
          .footer img { width: 6mm; height: 6mm; object-fit: contain; }
          .student-preview { margin: 4px 0; padding: 4px; color: #664b08; background: #fff7db; border: 1px solid #e8cc77; text-align: center; font-family: Arial, sans-serif; }
          @media screen {
            body { background: #e2e8f0; padding: 14px 0; }
            .page { background: #fff; padding: 6mm; box-shadow: 0 4px 20px rgba(6, 28, 61, 0.18); }
          }
          @media print {
            body { background: #fff; }
            .page { width: 100%; padding: 0; }
            .student-preview { display: none; }
            body.student-readonly { display: none !important; }
          }
        </style>
      </head>
      <body class="${data.canPrint === false ? 'student-readonly' : ''}">
        <div class="page">
          <img class="watermark" src="${window.location.origin}/assets/crest.png" alt="" />
          <div class="page-content">
            <header class="brand">
              <img src="${window.location.origin}/assets/crest.png" alt="Jewel of Intellect Academy crest" />
              <div class="brand-center">
                <p class="school-name">JEWEL OF INTELLECT ACADEMY</p>
                <p class="school-estd">ESTD 2006</p>
                <p class="school-address">121 H.V. DELA COSTA STREET, SALCEDO VILLAGE, BARANGAY BEL-AIR, MAKATI CITY</p>
                <h1>${safe(title)}</h1>
                ${isOfficial ? '<div class="form-subtitle">OFFICIAL REGISTRATION FORM</div>' : ''}
              </div>
              <img class="star" src="${window.location.origin}/assets/star.png" alt="" />
            </header>

            ${!data.canPrint ? '<div class="student-preview">Student preview — printing is available to authorized Registrar, Dean, and Faculty accounts.</div>' : ''}

            <div class="student-info">
              ${isOfficial ? `
                <div class="info-col">
                  <div class="field"><strong>Student Name</strong><span>:</span><span class="field-val plain">${safe(studentName)}</span></div>
                  <div class="field"><strong>Program</strong><span>:</span><span class="field-val plain">${safe(data.course?.strCourseCode ? `${data.course.strCourseCode} — ${data.course.strCourseDescription}` : data.course?.strCourseDescription)}</span></div>
                  <div class="field"><strong>Status</strong><span>:</span><span class="field-val plain">${safe(student.strRegistrationStatus || 'Regular')}</span></div>
                  <div class="field"><strong>School Year</strong><span>:</span><span class="field-val plain">${safe(schoolYear)}</span></div>
                </div>
                <div class="info-col">
                  <div class="field"><strong>Student No.</strong><span>:</span><span class="field-val plain">${safe(student.strStudentNo)}</span></div>
                  <div class="field"><strong>Year Level</strong><span>:</span><span class="field-val plain">${safe(student.intYearLevel ? `Year ${student.intYearLevel}` : 'Year 1')}</span></div>
                  <div class="field"><strong>Section</strong><span>:</span><span class="field-val plain">${safe(student.strSection)}</span></div>
                  <div class="field"><strong>Term</strong><span>:</span><span class="field-val plain">${safe(term)}</span></div>
                </div>
              ` : `
                <div class="info-col">
                  <div class="field"><strong>Student No.</strong><span>:</span><span class="field-val">${safe(student.strStudentNo)}</span></div>
                  <div class="field"><strong>Name</strong><span>:</span><span class="field-val">${safe(studentName)}</span></div>
                  <div class="name-sub"><span>(Last)</span><span>(First)</span><span>(Middle)</span></div>
                  <div class="field"><strong>Course &amp; Year</strong><span>:</span><span class="field-val">${safe(data.course?.strCourseCode)} / ${safe(student.intYearLevel ? `Year ${student.intYearLevel}` : 'Year 1')}</span></div>
                </div>
                <div class="info-col">
                  <div class="field"><strong>Status</strong><span>:</span><span class="field-val">${safe(student.strRegistrationStatus || 'Regular')}</span></div>
                  <div class="age-gender-row">
                    <strong>Age</strong><span>:</span><span class="field-val">${safe(student.intAge)}</span>
                    <strong>Gender</strong><span>:</span><span class="field-val">${safe(student.strGender)}</span>
                  </div>
                  <div class="field"><strong>Semester/School Year</strong><span>:</span><span class="field-val">${safe(term)} / ${safe(schoolYear)}</span></div>
                </div>
              `}
            </div>

            ${!isOfficial ? `<div class="notice">${safe(registrationMessage)}</div>` : ''}
            ${data.course?.strCourseCode === 'BSARCH' ? `<div class="arch-note">${safe(data.course.durationNote || 'Note: Actual Architecture programs may have a longer duration (typically 5 years).')}</div>` : ''}

            <table class="subjects">
              <colgroup>${formColumns}</colgroup>
              <thead><tr>${headers}</tr></thead>
              <tbody>
                ${rows}
                ${padRows}
                <tr class="total-row">${totalsRow}</tr>
              </tbody>
            </table>

            <section class="fees">
              <div>
                <h2>FEE DETAILS</h2>
                <div class="fee-row fee-bold"><span>Tuition (${Number(fees.tuitionUnits || 0)} units × ${money(fees.ratePerUnit || 0)})</span><span class="colon">:</span><strong>${money(fees.tuitionAmount)}</strong></div>
                <div class="fee-row fee-bold"><span>Total Tuition</span><span class="colon">:</span><strong>${money(fees.tuitionAmount)}</strong></div>
                <div class="fee-row fee-bold"><span>Miscellaneous</span><span class="colon">:</span><strong>${money(fees.miscellaneousTotal)}</strong></div>
                ${miscRows}
                <div class="fee-row fee-bold"><span>Others</span><span class="colon">:</span><strong>${money(fees.otherFees)}</strong></div>
                ${otherRows}
                <div class="fee-row fee-total"><span>TOTAL TUITION &amp; FEES</span><span class="colon">:</span><strong>${money(fees.semesterTotal)}</strong></div>
              </div>
              <div>
                <h2>PAYMENT DETAILS</h2>
                <div class="fee-row fee-bold"><span>Payment Mode</span><span class="colon">:</span><strong>${safe(fees.paymentMode || 'Installment')}</strong></div>
                <div class="fee-row fee-bold"><span>Downpayment OR#</span><span class="colon">:</span><strong>${safe(fees.downpaymentOr || '—')}</strong></div>
                ${installmentRows}
                <div class="permit-box">
                  <div class="permit-title">Release of Examination Permit is subject to the full settlement of installment dues, as follows:</div>
                  <div class="permit-grid">
                    <span>PRELIM</span><span>Installment 1 - 3</span>
                    <span>MIDTERM</span><span>Installment 1 - 6</span>
                    <span>FINALS</span><span>Installment 1 - 8</span>
                  </div>
                  <div class="permit-note">(NOTE: Above installment schedule may change based on actual payment and after enrollment adjustments.)</div>
                </div>
              </div>
            </section>
          </div>
          <footer class="footer">
            <span>HONOR</span>
            <img src="${window.location.origin}/assets/star.png" alt="" />
            <span>SERVICE</span>
            <img src="${window.location.origin}/assets/star.png" alt="" />
            <span>PATRIOTISM</span>
          </footer>
        </div>
      </body>
      </html>`;
  }

  async function printRegistrationForm(studentId, formType) {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      showToast('Allow pop-ups to open the registration form for printing.', 'error');
      return;
    }

    try {
      const data = await apiFetch(
        `/api/registration-form?studentId=${encodeURIComponent(studentId)}&type=${encodeURIComponent(formType)}`
      );
      printWindow.document.open();
      printWindow.document.write(registrationFormDocument(data));
      printWindow.document.close();
      if (data.canPrint === false) return;
      const images = [...printWindow.document.images];
      Promise.all(images.map((image) => image.complete
        ? Promise.resolve()
        : new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          }))).then(() => printWindow.setTimeout(() => {
        printWindow.focus();
        printWindow.print();
      }, 150));
    } catch (err) {
      printWindow.close();
      showToast(err.message, 'error');
    }
  }

  // Deterministic SVG QR Code Generator for FR-007
  function generateQRCodeSVG(payload) {
    const size = 21;
    const grid = Array.from({ length: size }, () => Array(size).fill(0));

    function drawFinder(r0, c0) {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = (isBorder || isInner) ? 1 : 0;
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    let hash = 2166136261;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inTopLeft = r < 8 && c < 8;
        const inTopRight = r < 8 && c >= size - 8;
        const inBotLeft = r >= size - 8 && c < 8;
        if (inTopLeft || inTopRight || inBotLeft) continue;
        if (r === 6 || c === 6) {
          grid[r][c] = (r + c) % 2 === 0 ? 1 : 0;
          continue;
        }
        hash ^= (r * 31 + c * 17) & 0xff;
        hash = Math.imul(hash, 16777619);
        grid[r][c] = (Math.abs(hash) % 10) < 5 ? 1 : 0;
      }
    }

    const cell = 8;
    const pad = 12;
    const total = size * cell + pad * 2;
    let rects = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c]) {
          rects += `<rect x="${pad + c * cell}" y="${pad + r * cell}" width="${cell}" height="${cell}" fill="#051938"/>`;
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="190" height="190" style="border-radius:8px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,0.08);">
      <rect width="${total}" height="${total}" fill="#ffffff"/>
      ${rects}
    </svg>`;
  }

  async function apiFetch(url, options = {}) {
    const makeRequest = (accessToken) => fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
      }
    });
    let res = await makeRequest(state.currentUser?.token);
    let data = await res.json().catch(() => ({ error: `Server returned HTTP ${res.status}` }));
    if (res.status === 401 && state.currentUser?.refreshToken && url !== '/api/auth/refresh') {
      const refreshResponse = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: state.currentUser.refreshToken })
      });
      const refreshed = await refreshResponse.json().catch(() => ({}));
      if (refreshResponse.ok) {
        state.currentUser.token = refreshed.token;
        state.currentUser.refreshToken = refreshed.refreshToken;
        if (refreshed.studentNo) {
          state.currentUser.studentNo = refreshed.studentNo;
        }
        persistSessionState();
        res = await makeRequest(state.currentUser.token);
        data = await res.json().catch(() => ({ error: `Server returned HTTP ${res.status}` }));
      }
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  function isImageDocument(doc) {
    const mime = String(doc?.strMimeType || '').toLowerCase();
    const name = String(doc?.strFileName || '');
    return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name);
  }

  async function readFileHeaderBytes(file, length = 8) {
    const slice = file.slice(0, length);
    if (typeof slice.arrayBuffer === 'function') {
      return new Uint8Array(await slice.arrayBuffer());
    }
    const text = await slice.text();
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i += 1) {
      bytes[i] = text.charCodeAt(i) & 0xff;
    }
    return bytes;
  }

  function hasPdfSignature(bytes) {
    const limit = Math.min(bytes.length, 8192);
    for (let i = 0; i <= limit - 5; i += 1) {
      if (
        bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44
        && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d
      ) {
        return true;
      }
    }
    return false;
  }

  async function validateAdmissionDocument(category, file) {
    if (!ADMISSION_DOCUMENTS.some((document) => document.category === category)) {
      throw new Error('Choose a supported admission document category.');
    }
    if (!file) throw new Error('Choose a PDF, PNG, or JPG file to upload.');
    if (!file.size || file.size > MAX_ADMISSION_DOC_BYTES) {
      throw new Error('Admission documents must be between 1 byte and 20 MB.');
    }
    const lowerName = String(file.name || '').toLowerCase();
    const hasAllowedExt = lowerName.endsWith('.pdf')
      || lowerName.endsWith('.png')
      || lowerName.endsWith('.jpg')
      || lowerName.endsWith('.jpeg');
    if (!hasAllowedExt) {
      throw new Error('Accepted formats are PDF, PNG, or JPG/JPEG (.pdf, .png, .jpg, .jpeg).');
    }

    const bytes = await readFileHeaderBytes(file, 8192);
    const isPdfSig = hasPdfSignature(bytes);
    const isPngSig = bytes.length >= 8
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isJpegSig = bytes.length >= 3
      && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const browserMime = String(file.type || '').toLowerCase();

    let detectedMime = null;
    if (isPdfSig || (lowerName.endsWith('.pdf') && (browserMime === 'application/pdf' || browserMime === 'application/x-pdf' || browserMime === ''))) {
      detectedMime = 'application/pdf';
    } else if (isPngSig) {
      detectedMime = 'image/png';
    } else if (isJpegSig) {
      detectedMime = 'image/jpeg';
    } else {
      throw new Error('The selected file is not a valid PDF, PNG, or JPG/JPEG file.');
    }

    return { mimeType: detectedMime };
  }

  async function validateAllRequiredAdmissionDocuments() {
    const errors = {};
    for (const { category, label } of ADMISSION_DOCUMENTS) {
      const file = state.applicationDocuments[category];
      if (!file) {
        errors[category] = `${label} is required. Please attach a valid PDF, PNG, or JPG file.`;
        continue;
      }
      try {
        await validateAdmissionDocument(category, file);
      } catch (err) {
        delete state.applicationDocuments[category];
        errors[category] = err.message || `${label} must be a valid PDF, PNG, or JPG file.`;
      }
    }
    state.applicationDocumentErrors = errors;
    return {
      valid: Object.keys(errors).length === 0,
      errors
    };
  }

  async function submitAdmissionDocument(category, file) {
    const { mimeType } = await validateAdmissionDocument(category, file);
    return apiFetch(`/api/student/documents/${encodeURIComponent(category)}`, {
      method: 'POST',
      headers: {
        'Content-Type': mimeType,
        'X-File-Name': encodeURIComponent(file.name)
      },
      body: file
    });
  }

  async function loadPublicBootstrap() {
    try {
      const data = await apiFetch('/api/public/courses');
      state.publicCourses = data.courses || [];
      render();
    } catch (err) {
      console.error(err);
    }
  }

  function navigate(viewName, presetAuth = null) {
    state.view = viewName;
    if (!presetAuth || !presetAuth.keepNotice) {
      state.authNotice = null;
    }
    if (viewName === 'applicant-intake') {
      const saved = loadSavedIntakeDraft();
      if (saved && !(presetAuth && presetAuth.freshStart)) {
        state.intakeDraft = saved.draft;
        state.intakeSavedAt = saved.savedAt;
        state.intakeErrors = {};
      } else {
        resetIntakeForm();
      }
    }
    if (presetAuth) {
      state.authInput.identifier = presetAuth.identifier || '';
      state.authInput.password = presetAuth.password || '';
      state.authInput.showPassword = false;
      state.authInput.staffEmpCode = presetAuth.staffEmpCode || '';
      state.authInput.staffEmail = presetAuth.staffEmail || '';
      state.authInput.staffVerified = null;
    } else if (viewName.endsWith('-auth')) {
      state.authInput.identifier = '';
      state.authInput.password = '';
      state.authInput.showPassword = false;
      state.authInput.staffEmpCode = '';
      state.authInput.staffEmail = '';
      state.authInput.staffVerified = null;
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function normalizeRoleLabel(role) {
    const key = String(role || '').trim().toUpperCase();
    const map = {
      STUDENT: 'Student',
      APPLICANT: 'Applicant',
      FACULTY: 'Faculty',
      DEAN: 'Dean',
      FINANCE: 'Finance',
      REGISTRAR: 'Registrar',
      ADMIN: 'Admin'
    };
    return map[key] || 'Student';
  }

  function openForgotPassword(prefillEmail = '', returnView = null) {
    const targetReturnView = returnView || (state.view.endsWith('-auth') ? state.view : 'landing');
    let resolvedEmail = String(prefillEmail || '').trim();
    if (!resolvedEmail) {
      if (targetReturnView === 'faculty-auth' && state.authInput.staffEmail) {
        resolvedEmail = String(state.authInput.staffEmail).trim();
      } else if (state.authInput.identifier && state.authInput.identifier.includes('@')) {
        resolvedEmail = String(state.authInput.identifier).trim();
      }
    }
    state.forgotPasswordModal = {
      open: true,
      returnView: targetReturnView,
      email: resolvedEmail,
      submitting: false,
      sentEmail: '',
      confirmationMessage: '',
      error: ''
    };
    render();
    const input = document.getElementById('forgot-password-email-input');
    if (input) input.focus();
  }

  function closeForgotPassword() {
    const returnView = state.forgotPasswordModal.returnView;
    state.forgotPasswordModal = {
      open: false,
      returnView: 'landing',
      email: '',
      submitting: false,
      sentEmail: '',
      confirmationMessage: '',
      error: ''
    };
    if (state.view === 'password-recovery' && returnView && returnView !== 'password-recovery') {
      state.view = returnView;
    }
    render();
  }

  async function submitForgotPassword() {
    const modal = state.forgotPasswordModal;
    if (modal.submitting) return;
    const email = String(modal.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      modal.error = 'Please enter a valid Institutional or Personal Email Address.';
      render();
      return;
    }
    modal.submitting = true;
    modal.error = '';
    render();
    try {
      try {
        window.localStorage.setItem('joi_password_reset_portal', modal.returnView || 'landing');
      } catch (_) {}
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          email,
          redirectTo: window.location.origin
        })
      });
      modal.submitting = false;
      modal.sentEmail = email;
      modal.fallbackResetUrl = res.fallbackResetUrl || res.localResetUrl || '';
      modal.emailError = res.emailError || '';
      modal.confirmationMessage =
        res.fallbackMessage ||
        res.message ||
        `If an account exists for ${email}, a password reset link has been sent. Please check your inbox or spam folder.`;
      render();
    } catch (err) {
      modal.submitting = false;
      modal.error = err.message || 'Unable to process password reset request. Please try again.';
      render();
    }
  }

  function getWebmailProviderInfo(email) {
    const clean = String(email || '').trim().toLowerCase();
    const domain = clean.includes('@') ? clean.split('@').pop() : '';
    if (domain === 'gmail.com' || domain === 'googlemail.com') {
      return { url: 'https://mail.google.com/', label: 'Open Gmail Inbox' };
    }
    if (domain === 'outlook.com' || domain === 'hotmail.com' || domain === 'live.com' || domain === 'msn.com') {
      return { url: 'https://outlook.live.com/mail/', label: 'Open Outlook Inbox' };
    }
    if (domain === 'yahoo.com' || domain === 'ymail.com' || domain === 'rocketmail.com') {
      return { url: 'https://mail.yahoo.com/', label: 'Open Yahoo Mail' };
    }
    if (domain === 'icloud.com' || domain === 'me.com' || domain === 'mac.com') {
      return { url: 'https://www.icloud.com/mail', label: 'Open iCloud Mail' };
    }
    if (domain === 'proton.me' || domain === 'protonmail.com') {
      return { url: 'https://mail.proton.me/', label: 'Open Proton Mail' };
    }
    return { url: 'https://mail.google.com/', label: 'Open Email Inbox' };
  }

  async function detectEmailVerificationCallback() {
    const hashRaw = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
    const hashParams = new URLSearchParams(hashRaw);
    const searchParams = new URLSearchParams(window.location.search || '');

    const verifiedFlag = searchParams.get('verified');
    const portalTarget = String(searchParams.get('portal') || '').trim().toLowerCase();
    const verifiedStudentNo = String(searchParams.get('studentNo') || '').trim();
    if (verifiedFlag === '1') {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (_) {}
      state.view = 'students-auth';
      if (verifiedStudentNo) {
        state.authInput.identifier = verifiedStudentNo;
      }
      state.authNotice = {
        type: 'success',
        text: verifiedStudentNo
          ? `Your email address has been verified and updated on your account! Sign in below using your Student ID (${verifiedStudentNo}) or your chosen Username.`
          : 'Your email address has been verified and updated on your account! Sign in below using your Student ID or Username.'
      };
      render();
      return true;
    }

    if (portalTarget === 'student') {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (_) {}
      state.view = 'students-auth';
      if (verifiedStudentNo) {
        state.authInput.identifier = verifiedStudentNo;
      }
      render();
      return true;
    }

    const type = (hashParams.get('type') || searchParams.get('type') || '').toLowerCase();
    const accessToken = hashParams.get('access_token') || searchParams.get('access_token') || '';
    if (type === 'signup' && accessToken) {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (_) {}
      try {
        const res = await apiFetch('/api/auth/confirm-email-callback', {
          method: 'POST',
          body: JSON.stringify({ accessToken })
        });
        state.view = 'students-auth';
        if (res.studentNo) {
          state.authInput.identifier = res.studentNo;
        }
        state.authNotice = {
          type: 'success',
          text: res.studentNo
            ? `Your email address has been verified! Sign in below using your Student ID (${res.studentNo}) or Username (${res.username || 'your username'}).`
            : (res.message || 'Your email address has been verified! You may now sign in.')
        };
      } catch (err) {
        state.view = 'students-auth';
        state.authNotice = {
          type: 'error',
          text: err.message || 'Could not complete email verification. Please try again or request a new link.'
        };
      }
      render();
      return true;
    }

    return false;
  }

  async function detectPasswordRecoveryCallback() {
    const hashRaw = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
    const hashParams = new URLSearchParams(hashRaw);
    const searchParams = new URLSearchParams(window.location.search || '');

    const errorCode = hashParams.get('error_code') || searchParams.get('error_code') || hashParams.get('error') || searchParams.get('error');
    const errorDescription = hashParams.get('error_description') || searchParams.get('error_description') || '';
    const type = (hashParams.get('type') || searchParams.get('type') || '').toLowerCase();
    const accessToken = hashParams.get('access_token') || searchParams.get('access_token') || '';
    const refreshToken = hashParams.get('refresh_token') || searchParams.get('refresh_token') || '';
    const tokenHash = hashParams.get('token_hash') || searchParams.get('token_hash') || '';

    let storedPortal = 'landing';
    try {
      storedPortal = window.localStorage.getItem('joi_password_reset_portal') || 'landing';
    } catch (_) {}

    if (errorCode && (type === 'recovery' || errorCode === 'otp_expired' || /reset|recover|expired|invalid/i.test(errorDescription))) {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch (_) {}
      state.passwordRecovery = {
        active: true,
        verifying: false,
        valid: false,
        accessToken: '',
        refreshToken: '',
        tokenHash: '',
        email: '',
        roleLabel: '',
        redirectView: storedPortal,
        newPassword: '',
        confirmPassword: '',
        showNewPassword: false,
        showConfirmPassword: false,
        submitting: false,
        error: errorDescription
          ? decodeURIComponent(errorDescription.replace(/\+/g, ' '))
          : 'This password reset link is invalid or has expired. Please request a new reset link.'
      };
      state.view = 'password-recovery';
      render();
      return true;
    }

    const isRecovery = type === 'recovery' && Boolean(accessToken || tokenHash);
    if (!isRecovery) return false;

    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch (_) {}

    state.passwordRecovery = {
      active: true,
      verifying: true,
      valid: false,
      accessToken,
      refreshToken,
      tokenHash,
      email: '',
      roleLabel: '',
      redirectView: storedPortal,
      newPassword: '',
      confirmPassword: '',
      showNewPassword: false,
      showConfirmPassword: false,
      submitting: false,
      error: ''
    };
    state.view = 'password-recovery';
    render();

    try {
      const res = await apiFetch('/api/auth/verify-recovery', {
        method: 'POST',
        body: JSON.stringify({ accessToken, tokenHash })
      });
      state.passwordRecovery.verifying = false;
      state.passwordRecovery.valid = true;
      state.passwordRecovery.accessToken = res.accessToken || accessToken;
      state.passwordRecovery.refreshToken = res.refreshToken || refreshToken;
      state.passwordRecovery.email = res.email || '';
      state.passwordRecovery.roleLabel = normalizeRoleLabel(res.roleLabel);
      if (res.redirectView && res.redirectView !== 'landing') {
        state.passwordRecovery.redirectView = res.redirectView;
      }
      render();
      const input = document.getElementById('recovery-new-password-input');
      if (input) input.focus();
    } catch (err) {
      state.passwordRecovery.verifying = false;
      state.passwordRecovery.valid = false;
      state.passwordRecovery.error = err.message || 'This password reset link is invalid or has expired. Please request a new reset link.';
      render();
    }
    return true;
  }

  async function submitPasswordRecovery() {
    const rec = state.passwordRecovery;
    if (rec.submitting || !rec.valid) return;
    const newPassword = String(rec.newPassword || '');
    const confirmPassword = String(rec.confirmPassword || '');

    if (newPassword.length < 8) {
      rec.error = 'New password must be at least 8 characters long.';
      render();
      return;
    }
    if (newPassword !== confirmPassword) {
      rec.error = 'Passwords do not match. Please re-enter both fields.';
      render();
      return;
    }

    rec.submitting = true;
    rec.error = '';
    render();
    try {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          accessToken: rec.accessToken,
          tokenHash: rec.tokenHash,
          newPassword
        })
      });
      const targetView =
        (res.redirectView && res.redirectView !== 'landing' ? res.redirectView : rec.redirectView) || 'landing';
      const userEmail = res.email || rec.email || '';
      try {
        window.localStorage.removeItem('joi_password_reset_portal');
      } catch (_) {}

      state.passwordRecovery = {
        active: false,
        verifying: false,
        valid: false,
        accessToken: '',
        refreshToken: '',
        tokenHash: '',
        email: '',
        roleLabel: '',
        redirectView: 'landing',
        newPassword: '',
        confirmPassword: '',
        showNewPassword: false,
        showConfirmPassword: false,
        submitting: false,
        error: ''
      };
      state.authNotice = {
        type: 'success',
        text: res.message || 'Password updated successfully. You may now sign in.'
      };
      navigate(targetView, {
        keepNotice: true,
        staffEmail: targetView === 'faculty-auth' ? userEmail : ''
      });
      showToast(state.authNotice.text, 'success');
    } catch (err) {
      rec.submitting = false;
      rec.error = err.message || 'Unable to update your password. Please try again.';
      render();
    }
  }

  async function verifyStaffEmployeeId() {
    try {
      const empCode = String(state.authInput.staffEmpCode || '').trim();
      if (!empCode) {
        showToast('Please enter your Employee ID / Code first.', 'error');
        return;
      }
      const res = await apiFetch('/api/auth/verify-employee', {
        method: 'POST',
        body: JSON.stringify({ empCode })
      });
      state.authInput.staffVerified = res;
      state.authInput.staffEmpCode = res.empCode;
      render();
      showToast(`Employee ID verified — Role Detected: ${res.role}`, 'success');
    } catch (err) {
      state.authInput.staffVerified = null;
      render();
      showToast(err.message, 'error');
    }
  }

  async function loginWithCredentials(mode, identifier, password) {
    try {
      const trimmedIdentifier = String(identifier || '').trim();
      const payload = mode === 'staff'
        ? {
            mode: 'staff',
            empCode: state.authInput.staffEmpCode,
            email: state.authInput.staffEmail,
            password
          }
        : { mode, identifier: trimmedIdentifier, password };

      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      state.currentUser = res;

      if (res.userType === 'applicant') {
        state.applicantStatus = await apiFetch('/api/applicant/status');
        state.view = 'application-status';
        showToast(`Application ${state.applicantStatus.application.strApplicationReference} submitted for Registrar review.`, 'success');
      } else if (res.userType === 'student' && res.mustChangePassword) {
        state.view = 'student-password-change';
      } else if (res.userType === 'student') {
        const bundle = await apiFetch(`/api/student/dashboard/${res.studentId}`);
        state.studentBundle = bundle;
        state.studentTab = 'overview';
        state.view = 'student-portal';
        showToast(`Welcome, ${res.name} (${res.studentNo})!`, 'success');
      } else {
        const overview = await apiFetch('/api/staff/overview');
        state.staffOverview = overview;
        const allowedTabs = ROLE_TABS[res.role] || [];
        state.staffTab = allowedTabs[0]?.id || 'registrar-pending';
        const lifecycleTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === state.staffTab);
        if (lifecycleTab) await loadRegistrarPage(lifecycleTab.status);
        state.view = 'staff-portal';
        showToast(`Authenticated as ${res.name} — ${res.position} (${res.role})`, 'success');
      }
      render();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function refreshStudentPortal() {
    if (!state.currentUser || !state.currentUser.studentId) return;
    state.studentBundle = await apiFetch(`/api/student/dashboard/${state.currentUser.studentId}`);
    if (state.studentBundle?.student?.strStudentNo) {
      state.currentUser.studentNo = state.studentBundle.student.strStudentNo;
    }
    render();
  }

  async function refreshStudentPaymentSummary() {
    if (
      state.view !== 'student-portal'
      || !state.currentUser?.studentId
      || !state.studentBundle
      || state.studentPaymentSummaryRefreshInFlight
      || document.visibilityState !== 'visible'
    ) return;

    state.studentPaymentSummaryRefreshInFlight = true;
    try {
      const summary = await apiFetch('/api/student/payment-summary');
      if (state.view !== 'student-portal' || !state.studentBundle) return;
      state.studentBundle.assessment.balance = Number(summary.balance || 0);
      state.studentBundle.assessment.verifiedPayments = Number(summary.verifiedPayments || 0);

      const paymentById = new Map(
        (summary.payments || []).map((payment) => [String(payment.lngPaymentID), payment])
      );
      state.studentBundle.payments = state.studentBundle.payments.map((payment) => ({
        ...payment,
        ...(paymentById.get(String(payment.lngPaymentID)) || {})
      }));

      const balance = state.studentBundle.assessment.balance;
      document.querySelectorAll('[data-student-outstanding]').forEach((element) => {
        element.textContent = formatPHP(balance);
        element.style.color = balance > 0 ? '#b45309' : '#157347';
      });
      document.querySelectorAll('[data-student-verified-payments]').forEach((element) => {
        element.textContent = `- ${formatPHP(state.studentBundle.assessment.verifiedPayments)}`;
      });
      document.querySelectorAll('[data-student-payment-balance]').forEach((element) => {
        element.textContent = balance === 0 ? 'Fully Settled' : `Outstanding: ${formatPHP(balance)}`;
        element.className = `badge ${balance === 0 ? 'badge-success' : 'badge-warning'}`;
      });
      for (const element of document.querySelectorAll('[data-payment-status-id]')) {
        const payment = paymentById.get(element.dataset.paymentStatusId);
        if (!payment) continue;
        element.textContent = paymentStatusLabel(payment.strStatus);
        element.className = `badge ${paymentStatusBadgeClass(payment.strStatus)}`;
      }
    } catch (error) {
      console.error('Could not refresh the Student Portal payment summary:', error);
    } finally {
      state.studentPaymentSummaryRefreshInFlight = false;
    }
  }

  async function refreshApplicantPaymentSummary() {
    if (
      state.view !== 'applicant-status'
      || !state.applicantStatus
      || state.applicantPaymentSummaryRefreshInFlight
      || document.visibilityState !== 'visible'
    ) return;

    state.applicantPaymentSummaryRefreshInFlight = true;
    try {
      const summary = await apiFetch('/api/applicant/payment-summary');
      if (state.view !== 'applicant-status' || !state.applicantStatus) return;

      const prevPayments = Array.isArray(state.applicantStatus.payments) ? state.applicantStatus.payments : [];
      const nextPayments = Array.isArray(summary.payments) ? summary.payments : [];
      const prevSig = prevPayments.map((p) => `${p.lngPaymentID}:${p.strStatus}:${p.strRemarks || ''}`).join('|');
      const nextSig = nextPayments.map((p) => `${p.lngPaymentID}:${p.strStatus}:${p.strRemarks || ''}`).join('|');

      state.applicantStatus.assessment = {
        ...(state.applicantStatus.assessment || {}),
        baseAssessment: Number(summary.baseAssessment || summary.grossAssessment || 0),
        grossAssessment: Number(summary.grossAssessment || 0),
        verifiedPayments: Number(summary.verifiedPayments || 0),
        balance: Number(summary.balance || 0)
      };
      if (state.applicantStatus.student) {
        state.applicantStatus.student.curOutstandingBalance = Number(summary.balance || 0);
      }
      state.applicantStatus.payments = nextPayments;

      const balance = Number(summary.balance || 0);
      const verifiedPayments = Number(summary.verifiedPayments || 0);

      document.querySelectorAll('[data-applicant-verified-payments]').forEach((el) => {
        el.textContent = `- ${formatPHP(verifiedPayments)}`;
      });
      document.querySelectorAll('[data-applicant-remaining-balance]').forEach((el) => {
        el.textContent = formatPHP(balance);
        el.style.color = balance > 0 ? '#b45309' : '#157347';
      });
      document.querySelectorAll('[data-applicant-payment-balance]').forEach((el) => {
        el.textContent = balance === 0 ? 'Fully Settled' : `Remaining Balance: ${formatPHP(balance)}`;
        el.className = `badge ${balance === 0 ? 'badge-success' : 'badge-warning'}`;
      });

      const paymentById = new Map(nextPayments.map((p) => [String(p.lngPaymentID), p]));
      for (const el of document.querySelectorAll('[data-applicant-payment-status-id]')) {
        const payment = paymentById.get(el.dataset.applicantPaymentStatusId);
        if (!payment) continue;
        el.textContent = applicantPaymentStatusLabel(payment.strStatus);
        el.className = `badge ${paymentStatusBadgeClass(payment.strStatus)}`;
      }

      if (prevSig !== nextSig) {
        const activeEl = document.activeElement;
        const editingPaymentForm = activeEl && activeEl.closest && activeEl.closest('#applicant-qr-payment-form');
        if (!editingPaymentForm) {
          render();
        }
      }
    } catch (error) {
      console.error('Could not refresh the Applicant Status Portal payment summary:', error);
    } finally {
      state.applicantPaymentSummaryRefreshInFlight = false;
    }
  }

  async function refreshStaffPortal({ preserveProfile = false, skipRender = false } = {}) {
    state.staffOverview = await apiFetch('/api/staff/overview');
    const activeLifecycleTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === state.staffTab);
    if (activeLifecycleTab) {
      const currentPage = preserveProfile ? (state.registrarPage?.page || 1) : 1;
      await loadRegistrarPage(activeLifecycleTab.status, currentPage, { preserveProfile });
    }
    if (state.staffTab === 'faculty-class-list' || state.staffTab === 'dean-class-list') {
      ensureMasterClassListSelection();
      if (state.masterClassList.sectionId) {
        await loadMasterClassList(state.masterClassList.sectionId);
        return;
      }
    }
    if (!skipRender) render();
  }

  function getMasterClassListFilteredSections() {
    const sections = state.staffOverview?.sections || [];
    if (state.currentUser?.role === 'DEAN' && state.masterClassList.programCode && state.masterClassList.programCode !== 'ALL') {
      return sections.filter((s) => String(s.strCourseCode || '') === String(state.masterClassList.programCode));
    }
    return sections;
  }

  function ensureMasterClassListSelection(preferredSectionId = null) {
    const allSections = state.staffOverview?.sections || [];
    const mcl = state.masterClassList;
    if (!allSections.length) {
      mcl.subjectCode = '';
      mcl.sectionId = '';
      mcl.data = null;
      mcl.error = '';
      return;
    }

    if (preferredSectionId !== null && preferredSectionId !== undefined && String(preferredSectionId) !== '') {
      const target = allSections.find((s) => String(s.lngSectionID) === String(preferredSectionId));
      if (target) {
        if (state.currentUser?.role === 'DEAN') {
          mcl.programCode = target.strCourseCode || 'ALL';
        }
        mcl.subjectCode = target.strSubjectCode;
        mcl.sectionId = String(target.lngSectionID);
        return;
      }
    }

    let filtered = getMasterClassListFilteredSections();
    if (!filtered.length) {
      mcl.programCode = 'ALL';
      filtered = allSections;
    }

    const matchingSubject = filtered.some((s) => s.strSubjectCode === mcl.subjectCode);
    if (!matchingSubject) {
      mcl.subjectCode = filtered[0].strSubjectCode;
    }

    const sectionsForSubject = filtered.filter((s) => s.strSubjectCode === mcl.subjectCode);
    const matchingSection = sectionsForSubject.some((s) => String(s.lngSectionID) === String(mcl.sectionId));
    if (!matchingSection) {
      mcl.sectionId = sectionsForSubject[0] ? String(sectionsForSubject[0].lngSectionID) : '';
    }
  }

  async function loadMasterClassList(sectionId) {
    const mcl = state.masterClassList;
    if (!sectionId) {
      mcl.data = null;
      mcl.loading = false;
      mcl.error = '';
      render();
      return;
    }
    mcl.loading = true;
    mcl.error = '';
    render();
    try {
      const data = await apiFetch(`/api/class-list?sectionId=${encodeURIComponent(sectionId)}`);
      if (String(state.masterClassList.sectionId) !== String(sectionId)) return;
      state.masterClassList.data = data;
      state.masterClassList.loading = false;
      state.masterClassList.error = '';
      render();
    } catch (err) {
      if (String(state.masterClassList.sectionId) !== String(sectionId)) return;
      state.masterClassList.loading = false;
      state.masterClassList.error = err.message || 'Unable to load Master Class List.';
      render();
    }
  }

  function renderMasterClassListPanel(ov, role = state.currentUser?.role) {
    const currentRole = role || state.currentUser?.role;
    const isDean = currentRole === 'DEAN';
    const allSections = ov.sections || [];
    const mcl = state.masterClassList;

    if (!allSections.length) {
      return `
        <div class="panel-card">
          <div class="panel-header"><h3>Master Class List</h3></div>
          <div class="panel-body">
            <p style="margin:0;color:#475569;">
              ${isDean
                ? 'No subject sections are currently available in your college.'
                : 'No subjects or sections are currently assigned to you. Contact your Department Dean.'}
            </p>
          </div>
        </div>
      `;
    }

    ensureMasterClassListSelection();
    const filteredSections = getMasterClassListFilteredSections();
    const subjectMap = new Map();
    for (const sec of filteredSections) {
      if (!subjectMap.has(sec.strSubjectCode)) {
        subjectMap.set(sec.strSubjectCode, sec.strSubjectTitle);
      }
    }
    const subjects = [...subjectMap.entries()].map(([code, title]) => ({ code, title }));
    const sectionsForSubject = filteredSections.filter((s) => s.strSubjectCode === mcl.subjectCode);
    const activeSectionMeta = sectionsForSubject.find((s) => String(s.lngSectionID) === String(mcl.sectionId)) || sectionsForSubject[0];

    const data = mcl.data && String(mcl.data.section?.lngSectionID) === String(mcl.sectionId) ? mcl.data : null;
    const sec = data?.section || activeSectionMeta || {};
    const counts = data?.counts || { total: 0, male: 0, female: 0, unspecified: 0 };
    const maleRows = data?.groups?.male || [];
    const femaleRows = data?.groups?.female || [];
    const unspecifiedRows = data?.groups?.unspecified || [];

    const courses = (ov.courses || []).filter((c) => !ov.college || Number(c.lngCollegeID) === Number(ov.college.lngCollegeID));

    const renderStudentRows = (list, emptyLabel) => {
      if (!list.length) {
        return `<tr class="mcl-empty-row"><td colspan="3">${escapeHtml(emptyLabel)}</td></tr>`;
      }
      return list.map((stu) => `
        <tr>
          <td class="mcl-col-num">${stu.rowNumber}</td>
          <td class="mcl-col-sno">${escapeHtml(stu.strStudentNo || '—')}</td>
          <td class="mcl-col-name">${escapeHtml(stu.formattedName)}</td>
        </tr>
      `).join('');
    };

    const generatedAt = new Date().toLocaleString('en-PH', {
      year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit'
    });

    return `
      <div class="panel-card">
        <div class="panel-header">
          <h3>${escapeHtml(ov.college?.strCollegeName || 'Academic')} — Official Master Class List</h3>
        </div>
        <div class="panel-body">
          <div class="mcl-controls-bar no-print">
            <div class="mcl-selectors">
              ${isDean ? `
                <div class="mcl-field">
                  <label for="mcl-program-select">Program</label>
                  <select id="mcl-program-select" onchange="window.JOIApp.setMasterClassListProgram(this.value)">
                    <option value="ALL" ${mcl.programCode === 'ALL' ? 'selected' : ''}>All College Programs (${allSections.length} sections)</option>
                    ${courses.map((c) => `
                      <option value="${escapeHtml(c.strCourseCode)}" ${mcl.programCode === c.strCourseCode ? 'selected' : ''}>
                        ${escapeHtml(c.strCourseCode)} — ${escapeHtml(c.strCourseDescription)}
                      </option>
                    `).join('')}
                  </select>
                </div>
              ` : ''}
              <div class="mcl-field">
                <label for="mcl-subject-select">Subject</label>
                <select id="mcl-subject-select" onchange="window.JOIApp.setMasterClassListSubject(this.value)">
                  ${subjects.map((sub) => `
                    <option value="${escapeHtml(sub.code)}" ${mcl.subjectCode === sub.code ? 'selected' : ''}>
                      ${escapeHtml(sub.code)} — ${escapeHtml(sub.title)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field">
                <label for="mcl-section-select">Section</label>
                <select id="mcl-section-select" onchange="window.JOIApp.setMasterClassListSection(this.value)">
                  ${sectionsForSubject.map((s) => `
                    <option value="${s.lngSectionID}" ${String(mcl.sectionId) === String(s.lngSectionID) ? 'selected' : ''}>
                      ${escapeHtml(s.strSectionName)}${s.strSchedule ? ` (${escapeHtml(s.strSchedule)})` : ''}
                    </option>
                  `).join('')}
                </select>
              </div>
            </div>
            <div class="mcl-actions">
              <button class="btn btn-outline btn-sm" ${!data || mcl.loading ? 'disabled' : ''} onclick="window.JOIApp.exportMasterClassListCsv()">Export CSV</button>
              <button class="btn btn-primary btn-sm" ${!data || mcl.loading ? 'disabled' : ''} onclick="window.JOIApp.printMasterClassList()">Print Class List</button>
            </div>
          </div>

          ${mcl.error ? `<div class="alert-banner alert-inc">${escapeHtml(mcl.error)}</div>` : ''}

          <div class="mcl-sheet" id="master-class-list-sheet">
            <div class="mcl-print-masthead">
              <div>
                <div class="mcl-school-name">Jewel of Intellect Academy</div>
                <div class="mcl-school-sub">${escapeHtml(sec.strCollegeName || ov.college?.strCollegeName || 'Office of Academic Affairs')} &bull; Official Master Class List</div>
              </div>
              <div class="mcl-meta-right">
                <div><strong>Instructor:</strong> ${escapeHtml(sec.strProfessorName || 'TBA')}</div>
                <div><strong>Schedule &amp; Room:</strong> ${escapeHtml(sec.strSchedule || 'TBA')}${sec.strRoom ? ` &bull; ${escapeHtml(sec.strRoom)}` : ''}</div>
                <div><strong>Term:</strong> ${escapeHtml(sec.strTerm || '1st Semester AY 2026-2027')}</div>
              </div>
            </div>

            <div class="mcl-title-block">
              <h2 class="mcl-doc-title">1. Class List</h2>
              <p class="mcl-subject-banner">
                Subject Code: ${escapeHtml(sec.strSubjectCode || '—')} | Subject: ${escapeHtml(sec.strSubjectTitle || '—')} | Section: ${escapeHtml(sec.strSectionName || '—')}
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Total Students: ${counts.total}</span>
              <span class="mcl-stat-pill mcl-stat-male">Male: ${counts.male}</span>
              <span class="mcl-stat-pill mcl-stat-female">Female: ${counts.female}</span>
              ${counts.unspecified > 0 ? `<span class="mcl-stat-pill">Unspecified: ${counts.unspecified}</span>` : ''}
            </div>

            ${mcl.loading ? `
              <div style="padding:28px;text-align:center;color:#475569;">Loading Master Class List...</div>
            ` : `
              <div class="data-table-wrap">
                <table class="mcl-table">
                  <thead>
                    <tr>
                      <th class="mcl-col-num">#</th>
                      <th class="mcl-col-sno">Student No.</th>
                      <th>Student Name</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr class="mcl-gender-row"><td colspan="3">MALE</td></tr>
                    ${renderStudentRows(maleRows, 'No male students enrolled in this section.')}
                    <tr class="mcl-gender-row"><td colspan="3">FEMALE</td></tr>
                    ${renderStudentRows(femaleRows, 'No female students enrolled in this section.')}
                    ${unspecifiedRows.length > 0 ? `
                      <tr class="mcl-gender-row"><td colspan="3">UNSPECIFIED</td></tr>
                      ${renderStudentRows(unspecifiedRows, '')}
                    ` : ''}
                  </tbody>
                </table>
              </div>
            `}

            <div class="mcl-print-footer">
              <span>Generated: ${escapeHtml(generatedAt)}</span>
              <span>Certified by: _______________________________ (${escapeHtml(sec.strProfessorName || 'Instructor / Dean')})</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  const INACTIVE_CLASS_LOAD_STATUSES = new Set(['dropped', 'cancelled', 'canceled', 'withdrawn']);
  const INACTIVE_CLASS_STUDENT_STATUSES = new Set([
    'graduated',
    'dropped',
    'transferred',
    'pending application',
    'applicant'
  ]);

  function isActiveClassRosterLoad(load) {
    if (!load) return false;
    const loadStatus = String(load.strStatus || 'Enrolled').trim().toLowerCase();
    if (INACTIVE_CLASS_LOAD_STATUSES.has(loadStatus)) return false;
    if (String(load.strGradeRemarks || '').toLowerCase().includes('historical graduated')) return false;
    const lifecycleStatus = String(load.strLifecycleStatus || '').trim().toLowerCase();
    if (INACTIVE_CLASS_STUDENT_STATUSES.has(lifecycleStatus)) return false;
    const enrollmentStatus = String(load.strEnrollmentStatus || '').trim().toLowerCase();
    if (INACTIVE_CLASS_STUDENT_STATUSES.has(enrollmentStatus)) return false;
    return true;
  }

  function countActiveSectionStudents(subjectLoads, sectionId) {
    const uniqueIds = new Set();
    for (const load of (subjectLoads || [])) {
      if (Number(load.lngSectionID) !== Number(sectionId)) continue;
      if (!isActiveClassRosterLoad(load)) continue;
      uniqueIds.add(String(load.lngStudentID));
    }
    return uniqueIds.size;
  }

  function ensureFacultyGradesSelection(sections = state.staffOverview?.sections || []) {
    const fg = state.facultyGradesFilter;
    if (!sections.length) {
      fg.subjectCode = '';
      fg.sectionId = '';
      return;
    }
    if (fg.sectionId) {
      const current = sections.find((s) => String(s.lngSectionID) === String(fg.sectionId));
      if (current) {
        fg.subjectCode = current.strSubjectCode;
        return;
      }
    }
    const subjects = [...new Set(sections.map((s) => s.strSubjectCode))];
    if (!fg.subjectCode || !subjects.includes(fg.subjectCode)) {
      fg.subjectCode = subjects[0] || '';
    }
    const sectionsForSubject = sections.filter((s) => s.strSubjectCode === fg.subjectCode);
    fg.sectionId = sectionsForSubject[0] ? String(sectionsForSubject[0].lngSectionID) : '';
  }

  function renderFacultyGradesPanel(ov, canSubmit) {
    const allSections = ov.sections || [];
    const fg = state.facultyGradesFilter;

    if (!allSections.length) {
      return `
        <div class="panel-card">
          <div class="panel-header"><h3>Grade Drafts &amp; Submissions</h3></div>
          <div class="panel-body">
            <p style="margin:0;color:#475569;">No subjects or sections are currently assigned to you. Contact your Department Dean.</p>
          </div>
        </div>
      `;
    }

    ensureFacultyGradesSelection(allSections);
    const subjectMap = new Map();
    for (const sec of allSections) {
      if (!subjectMap.has(sec.strSubjectCode)) {
        subjectMap.set(sec.strSubjectCode, sec.strSubjectTitle);
      }
    }
    const subjects = [...subjectMap.entries()].map(([code, title]) => ({ code, title }));
    const sectionsForSubject = allSections.filter((s) => s.strSubjectCode === fg.subjectCode);
    const activeSection = sectionsForSubject.find((s) => String(s.lngSectionID) === String(fg.sectionId)) || sectionsForSubject[0];

    const sectionLoadsRaw = (ov.subjectLoads || []).filter((l) => Number(l.lngSectionID) === Number(activeSection?.lngSectionID));
    const activeLoadsByStudent = new Map();
    for (const load of sectionLoadsRaw) {
      if (!isActiveClassRosterLoad(load)) continue;
      activeLoadsByStudent.set(String(load.lngStudentID), load);
    }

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

    const enrichedLoads = [...activeLoadsByStudent.values()].map((l) => ({
      ...l,
      genderGroup: normalizeGender(l),
      formattedName: formatUpperName(l)
    }));

    const male = enrichedLoads.filter((s) => s.genderGroup === 'MALE').sort(compareStudents);
    const female = enrichedLoads.filter((s) => s.genderGroup === 'FEMALE').sort(compareStudents);
    const unspecified = enrichedLoads.filter((s) => s.genderGroup === 'UNSPECIFIED').sort(compareStudents);

    let counter = 1;
    const numberGroup = (group) => group.map((stu) => ({ ...stu, rowNumber: counter++ }));
    const numberedMale = numberGroup(male);
    const numberedFemale = numberGroup(female);
    const numberedUnspecified = numberGroup(unspecified);
    const totalStudents = numberedMale.length + numberedFemale.length + numberedUnspecified.length;

    const gradeOptions = [
      { value: '1.00', label: '1.00 Passed' },
      { value: '1.25', label: '1.25 Passed' },
      { value: '1.50', label: '1.50 Passed' },
      { value: '1.75', label: '1.75 Passed' },
      { value: '2.00', label: '2.00 Passed' },
      { value: '2.25', label: '2.25 Passed' },
      { value: '2.50', label: '2.50 Passed' },
      { value: '2.75', label: '2.75 Passed' },
      { value: '3.00', label: '3.00 Passed' },
      { value: '5.00', label: '5.00 Failed' },
      { value: 'INC', label: 'INC' },
      { value: 'OW', label: 'OW (Dropped)' },
      { value: 'UW', label: 'UW (Dropped)' }
    ];

    const workflowBadgeClass = (gradeState) => {
      const s = String(gradeState || 'Draft').toLowerCase();
      if (s.includes('approved') || s.includes('posted') || s.includes('final')) return 'badge-success';
      if (s.includes('submitted')) return 'badge-navy';
      if (s.includes('returned') || s.includes('rejected')) return 'badge-danger';
      return 'badge-warning';
    };

    const renderGradeRows = (list, emptyLabel) => {
      if (!list.length) {
        return `<tr class="mcl-empty-row"><td colspan="7">${escapeHtml(emptyLabel)}</td></tr>`;
      }
      return list.map((l) => {
        const currentGradeVal = String(l.strGrade || '').trim();
        const hasValidGradeOption = gradeOptions.some((opt) => opt.value === currentGradeVal);
        const selectedGrade = hasValidGradeOption ? currentGradeVal : '1.00';
        const workflowText = `${l.strGradeState || 'Draft'}${l.strGradeRemarks ? ` — ${l.strGradeRemarks}` : ''}`;
        return `
          <tr>
            <td class="mcl-col-num">${l.rowNumber}</td>
            <td class="mcl-col-sno"><code>${escapeHtml(l.strStudentNo || '—')}</code></td>
            <td class="mcl-col-name">${escapeHtml(l.formattedName)}</td>
            <td class="fg-col-grade">${(() => {
              const rmk = getOfficialGradeRemark(currentGradeVal, l.strStatus);
              if (!currentGradeVal || currentGradeVal === 'In Progress') return '<span class="badge badge-slate">In Progress</span>';
              return `<strong>${escapeHtml(currentGradeVal)}</strong> <span class="badge ${rmk.cls}" style="margin-left:4px;">${escapeHtml(rmk.label)}</span>`;
            })()}</td>
            <td class="fg-col-status">
              <span class="badge ${workflowBadgeClass(l.strGradeState)}">${escapeHtml(workflowText)}</span>
            </td>
            <td class="fg-col-encode">
              <div class="fg-action-group">
                <select id="grade-sel-${l.lngLoadID}" class="fg-grade-select" data-load-id="${l.lngLoadID}">
                  ${gradeOptions.map((opt) => `<option value="${opt.value}" ${selectedGrade === opt.value ? 'selected' : ''}>${opt.label}</option>`).join('')}
                </select>
                <button class="btn btn-outline btn-sm" onclick="window.JOIApp.facultySaveGrade(${l.lngLoadID}, 'draft')">Save Draft</button>
                <button class="btn btn-primary btn-sm" ${canSubmit ? '' : 'disabled'} onclick="window.JOIApp.facultySaveGrade(${l.lngLoadID}, 'submit')">Submit to Dean</button>
              </div>
            </td>
            <td class="fg-col-forms">
              <div class="fg-action-group">
                <button class="btn btn-outline btn-sm" onclick="window.JOIApp.printRegistrationForm(${l.lngStudentID}, 'pre-registration')">Pre-Reg</button>
                <button class="btn btn-primary btn-sm" onclick="window.JOIApp.printRegistrationForm(${l.lngStudentID}, 'official-registration')">Official</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    };

    return `
      <div class="panel-card">
        <div class="panel-header"><h3>Grade Drafts &amp; Submissions</h3></div>
        <div class="panel-body">
          <div class="mcl-controls-bar">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="fg-subject-select">Subject</label>
                <select id="fg-subject-select" onchange="window.JOIApp.setFacultyGradesSubject(this.value)">
                  ${subjects.map((sub) => `
                    <option value="${escapeHtml(sub.code)}" ${fg.subjectCode === sub.code ? 'selected' : ''}>
                      ${escapeHtml(sub.code)} — ${escapeHtml(sub.title)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field">
                <label for="fg-section-select">Section</label>
                <select id="fg-section-select" onchange="window.JOIApp.setFacultyGradesSection(this.value)">
                  ${sectionsForSubject.map((s) => `
                    <option value="${s.lngSectionID}" ${String(fg.sectionId) === String(s.lngSectionID) ? 'selected' : ''}>
                      ${escapeHtml(s.strSectionName)}${s.strSchedule ? ` (${escapeHtml(s.strSchedule)})` : ''}
                    </option>
                  `).join('')}
                </select>
              </div>
            </div>
            <div class="mcl-actions">
              <button class="btn btn-outline btn-sm" ${!totalStudents || fg.bulkBusy ? 'disabled' : ''} onclick="window.JOIApp.facultySaveAllGrades('draft')">
                ${fg.bulkBusy ? 'Saving...' : 'Save All Drafts'}
              </button>
              <button class="btn btn-primary btn-sm" ${!canSubmit || !totalStudents || fg.bulkBusy ? 'disabled' : ''} onclick="window.JOIApp.facultySaveAllGrades('submit')">
                ${fg.bulkBusy ? 'Submitting...' : 'Submit All to Dean'}
              </button>
            </div>
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">
                Subject Code: ${escapeHtml(activeSection?.strSubjectCode || '—')} | Subject: ${escapeHtml(activeSection?.strSubjectTitle || '—')} | Section: ${escapeHtml(activeSection?.strSectionName || '—')}
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Total Students: ${totalStudents}</span>
              <span class="mcl-stat-pill mcl-stat-male">Male: ${numberedMale.length}</span>
              <span class="mcl-stat-pill mcl-stat-female">Female: ${numberedFemale.length}</span>
              ${numberedUnspecified.length > 0 ? `<span class="mcl-stat-pill">Unspecified: ${numberedUnspecified.length}</span>` : ''}
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table fg-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="mcl-col-sno">Student No.</th>
                    <th>Student Name</th>
                    <th class="fg-col-grade">Current Grade</th>
                    <th class="fg-col-status">Workflow Status</th>
                    <th class="fg-col-encode">Encode / Submit</th>
                    <th class="fg-col-forms">Registration Forms</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="mcl-gender-row"><td colspan="7">MALE</td></tr>
                  ${renderGradeRows(numberedMale, 'No male students enrolled in this section.')}
                  <tr class="mcl-gender-row"><td colspan="7">FEMALE</td></tr>
                  ${renderGradeRows(numberedFemale, 'No female students enrolled in this section.')}
                  ${numberedUnspecified.length > 0 ? `
                    <tr class="mcl-gender-row"><td colspan="7">UNSPECIFIED</td></tr>
                    ${renderGradeRows(numberedUnspecified, '')}
                  ` : ''}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderRegistrarSectionsTablePanel(ov) {
    const rsf = state.registrarSectionsFilter;
    const allSections = ov.sections || [];
    const allCourses = ov.courses || [];
    const courseById = new Map(allCourses.map((c) => [String(c.lngCourseID), c]));
    const courseOrder = new Map(allCourses.map((c, idx) => [String(c.lngCourseID), idx]));

    const sectionsInProgram = rsf.courseId === 'ALL'
      ? allSections
      : allSections.filter((s) => String(s.lngCourseID) === String(rsf.courseId));

    const sectionNameOptions = [...new Set(sectionsInProgram.map((s) => s.strSectionName).filter(Boolean))]
      .sort((a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base', numeric: true }));

    if (rsf.sectionName !== 'ALL' && !sectionNameOptions.includes(rsf.sectionName)) {
      rsf.sectionName = 'ALL';
    }

    const searchTerm = String(rsf.search || '').trim().toLowerCase();
    const filteredSections = sectionsInProgram.filter((s) => {
      if (rsf.sectionName !== 'ALL' && s.strSectionName !== rsf.sectionName) return false;
      if (searchTerm) {
        const course = courseById.get(String(s.lngCourseID));
        const haystack = [
          course?.strCourseCode,
          course?.strCourseDescription,
          s.strSubjectCode,
          s.strSubjectTitle,
          s.strSectionName,
          s.strProfessorName || 'TBA',
          s.strRoom,
          s.strSchedule
        ].join(' ').toLowerCase();
        if (!haystack.includes(searchTerm)) return false;
      }
      return true;
    });

    const compareSections = (a, b) => {
      const c = String(a.strSubjectCode || '').localeCompare(String(b.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
      return c !== 0 ? c : String(a.strSectionName || '').localeCompare(String(b.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
    };

    const groupedByCourse = new Map();
    for (const s of filteredSections) {
      const key = String(s.lngCourseID || 'OTHER');
      if (!groupedByCourse.has(key)) groupedByCourse.set(key, []);
      groupedByCourse.get(key).push(s);
    }

    const sortedCourseKeys = [...groupedByCourse.keys()].sort((a, b) => {
      const ia = courseOrder.has(a) ? courseOrder.get(a) : 9999;
      const ib = courseOrder.has(b) ? courseOrder.get(b) : 9999;
      if (ia !== ib) return ia - ib;
      return a.localeCompare(b);
    });

    const formatLecLab = (lec, lab) => {
      const hasLec = lec !== null && lec !== undefined && lec !== '';
      const hasLab = lab !== null && lab !== undefined && lab !== '';
      if (!hasLec && !hasLab) return '—';
      return `${hasLec ? lec : 0} / ${hasLab ? lab : 0}`;
    };

    let rowCounter = 1;
    let totalActiveEnrolled = 0;
    let fullSectionsCount = 0;

    const groupedRowsHtml = sortedCourseKeys.map((courseKey) => {
      const list = groupedByCourse.get(courseKey).slice().sort(compareSections);
      const course = courseById.get(courseKey);
      const groupHeading = course
        ? `${course.strCourseCode} — ${course.strCourseDescription}`
        : 'Other / General Offerings';

      const rowsHtml = list.map((s) => {
        const rowNum = rowCounter++;
        const activeCount = countActiveSectionStudents(ov.subjectLoads, s.lngSectionID);
        totalActiveEnrolled += activeCount;
        const isFull = activeCount >= Number(s.intMaxCapacity || 0) && Number(s.intMaxCapacity || 0) > 0;
        if (isFull) fullSectionsCount += 1;

        return `
          <tr>
            <td class="mcl-col-num">${rowNum}</td>
            <td class="rs-col-block"><span class="badge badge-navy">${escapeHtml(s.strSectionName || '—')}</span></td>
            <td class="rs-col-subject">
              <strong>${escapeHtml(s.strSubjectCode)}</strong>
              <div class="rml-subj-title">${escapeHtml(s.strSubjectTitle)}</div>
            </td>
            <td class="rs-col-units">${s.intUnits}</td>
            <td class="rs-col-leclab">${escapeHtml(formatLecLab(s.intLectureUnits, s.intLabUnits))}</td>
            <td class="rs-col-schedule">
              ${escapeHtml(s.strSchedule || 'TBA')}
              ${s.strRoom ? `<div class="rml-room-sub">${escapeHtml(s.strRoom)}</div>` : ''}
            </td>
            <td class="rs-col-faculty">${escapeHtml(s.strProfessorName || 'TBA')}</td>
            <td class="rs-col-prereq"><code>${escapeHtml(s.strPrerequisiteCode || 'NONE')}</code></td>
            <td class="rs-col-cap">
              <span class="badge ${isFull ? 'badge-danger' : 'badge-success'}">
                ${activeCount} / ${s.intMaxCapacity}
              </span>
            </td>
            <td class="rs-col-action">
              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarEditSection(${s.lngSectionID})">Edit</button>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <tr class="mcl-gender-row">
          <td colspan="10">${escapeHtml(groupHeading)} (${list.length} ${list.length === 1 ? 'section' : 'sections'})</td>
        </tr>
        ${rowsHtml}
      `;
    }).join('');

    const activeProgramLabel = rsf.courseId === 'ALL'
      ? 'All Programs'
      : (courseById.get(String(rsf.courseId))?.strCourseCode || 'Selected Program');
    const hasActiveFilters = rsf.courseId !== 'ALL' || rsf.sectionName !== 'ALL' || Boolean(searchTerm);

    return `
      <div class="panel-card">
        <div class="panel-header">
          <h3>Active Subject Sections &amp; Blocks (${allSections.length})</h3>
        </div>
        <div class="panel-body">
          <div class="mcl-controls-bar">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="rs-program-select">Program</label>
                <select id="rs-program-select" onchange="window.JOIApp.setRegistrarSectionsFilter('courseId', this.value)">
                  <option value="ALL" ${rsf.courseId === 'ALL' ? 'selected' : ''}>All Programs (${allSections.length})</option>
                  ${allCourses.map((c) => `
                    <option value="${c.lngCourseID}" ${String(rsf.courseId) === String(c.lngCourseID) ? 'selected' : ''}>
                      ${escapeHtml(c.strCourseCode)} — ${escapeHtml(c.strCourseDescription)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field">
                <label for="rs-section-select">Block / Section</label>
                <select id="rs-section-select" onchange="window.JOIApp.setRegistrarSectionsFilter('sectionName', this.value)">
                  <option value="ALL" ${rsf.sectionName === 'ALL' ? 'selected' : ''}>All Sections</option>
                  ${sectionNameOptions.map((name) => `
                    <option value="${escapeHtml(name)}" ${rsf.sectionName === name ? 'selected' : ''}>${escapeHtml(name)}</option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field dw-search-field">
                <label for="rs-search-input">Search</label>
                <input
                  id="rs-search-input"
                  type="search"
                  class="dw-search-input"
                  placeholder="Subject code, title, block/section, or faculty..."
                  value="${escapeHtml(rsf.search || '')}"
                  oninput="window.JOIApp.setRegistrarSectionsSearch(this.value)"
                />
              </div>
            </div>
            ${hasActiveFilters ? `
              <div class="mcl-actions">
                <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.resetRegistrarSectionsFilters()">Reset Filters</button>
              </div>
            ` : ''}
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">
                Active Subject Sections &amp; Blocks | Program: ${escapeHtml(activeProgramLabel)} | Showing ${filteredSections.length} of ${allSections.length} Section${allSections.length === 1 ? '' : 's'}
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Sections Shown: ${filteredSections.length}</span>
              <span class="mcl-stat-pill mcl-stat-male">Programs: ${sortedCourseKeys.length}</span>
              <span class="mcl-stat-pill dw-stat-students">Active Enrolled: ${totalActiveEnrolled}</span>
              ${fullSectionsCount > 0 ? `<span class="mcl-stat-pill dg-stat-returned">Full Sections: ${fullSectionsCount}</span>` : ''}
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table rs-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="rs-col-block">Block / Section</th>
                    <th class="rs-col-subject">Subject</th>
                    <th class="rs-col-units">Units</th>
                    <th class="rs-col-leclab">LEC / LAB</th>
                    <th class="rs-col-schedule">Schedule &amp; Room</th>
                    <th class="rs-col-faculty">Faculty</th>
                    <th class="rs-col-prereq">Prerequisite</th>
                    <th class="rs-col-cap">Capacity</th>
                    <th class="rs-col-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${groupedRowsHtml || '<tr class="mcl-empty-row"><td colspan="10">No subject sections match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderRegistrarMasterListsPanel(ov) {
    const allSections = ov.sections || [];
    const allLoads = ov.subjectLoads || [];
    const studentById = new Map((ov.students || []).map((s) => [String(s.lngStudentID), s]));

    const sectionNames = [...new Set(allSections.map((s) => s.strSectionName).filter(Boolean))]
      .sort((a, b) => String(a).localeCompare(String(b), 'en', { sensitivity: 'base', numeric: true }));

    const searchTerm = String(state.masterListSearch || '').trim().toLowerCase();

    const normalizeGender = (stu) => {
      const raw = String(stu?.strGender || '').trim().toUpperCase();
      if (raw === 'MALE' || raw === 'M') return 'MALE';
      if (raw === 'FEMALE' || raw === 'F') return 'FEMALE';
      const title = String(stu?.strTitle || '').trim().toUpperCase();
      if (title === 'MR.' || title === 'MR') return 'MALE';
      if (title === 'MS.' || title === 'MS' || title === 'MRS.' || title === 'MRS' || title === 'MISS') return 'FEMALE';
      return 'UNSPECIFIED';
    };

    const formatUpperName = (l, stu) => {
      const last = String(l.strLastName || stu?.strLastName || '').trim();
      const first = String(l.strFirstName || stu?.strFirstName || '').trim();
      const middle = String(l.strMiddleName || stu?.strMiddleName || '').trim();
      const given = [first, middle].filter(Boolean).join(' ');
      return `${last}${given ? `, ${given}` : ''}`.toUpperCase();
    };

    const compareLoads = (a, b) => {
      const lastCmp = String(a.strLastName || '').trim().localeCompare(String(b.strLastName || '').trim(), 'en', { sensitivity: 'base' });
      if (lastCmp !== 0) return lastCmp;
      const firstCmp = String(a.strFirstName || '').trim().localeCompare(String(b.strFirstName || '').trim(), 'en', { sensitivity: 'base' });
      if (firstCmp !== 0) return firstCmp;
      const midCmp = String(a.strMiddleName || '').trim().localeCompare(String(b.strMiddleName || '').trim(), 'en', { sensitivity: 'base' });
      if (midCmp !== 0) return midCmp;
      return String(a.strStudentNo || '').localeCompare(String(b.strStudentNo || ''), 'en', { sensitivity: 'base' });
    };

    const statusBadgeClass = (statusText) => {
      const s = String(statusText || '').toLowerCase();
      if (s.includes('officially')) return 'badge-success';
      if (s.includes('dropped') || s.includes('failed')) return 'badge-danger';
      if (s.includes('graduated')) return 'badge-navy';
      if (s.includes('transferred')) return 'badge-slate';
      return 'badge-warning';
    };

    const enrichedLoads = allLoads
      .filter((l) => state.masterListSectionFilter === 'ALL' || l.strSectionName === state.masterListSectionFilter)
      .map((l) => {
        const stu = studentById.get(String(l.lngStudentID)) || {};
        return {
          ...l,
          strMiddleName: l.strMiddleName || stu.strMiddleName || '',
          genderGroup: normalizeGender({
            strGender: l.strGender || stu.strGender,
            strTitle: l.strTitle || stu.strTitle
          }),
          formattedName: formatUpperName(l, stu)
        };
      })
      .filter((l) => {
        if (!searchTerm) return true;
        const haystack = [
          l.strStudentNo,
          l.formattedName,
          l.strSectionName,
          l.strSubjectCode,
          l.strSubjectTitle,
          l.strProfessorName || 'TBA',
          l.strEnrollmentStatus
        ].join(' ').toLowerCase();
        return haystack.includes(searchTerm);
      });

    let rowCounter = 1;
    const renderRow = (l) => {
      const rowNum = rowCounter++;
      return `
        <tr>
          <td class="mcl-col-num">${rowNum}</td>
          <td class="rml-col-section"><span class="badge badge-navy">${escapeHtml(l.strSectionName || '—')}</span></td>
          <td class="rml-col-subject">
            <strong>${escapeHtml(l.strSubjectCode || '')}</strong>
            ${l.strSubjectTitle ? `<div class="rml-subj-title">${escapeHtml(l.strSubjectTitle)}</div>` : ''}
          </td>
          <td class="mcl-col-sno"><code>${escapeHtml(l.strStudentNo || '—')}</code></td>
          <td class="mcl-col-name">${escapeHtml(l.formattedName)}</td>
          <td class="rml-col-status">
            <span class="badge ${statusBadgeClass(l.strEnrollmentStatus)}">${escapeHtml(l.strEnrollmentStatus || 'Pending')}</span>
          </td>
          <td class="rml-col-schedule">
            ${escapeHtml(l.strSchedule || 'TBA')}
            ${l.strRoom ? `<div class="rml-room-sub">${escapeHtml(l.strRoom)}</div>` : ''}
          </td>
          <td class="rml-col-prof">${escapeHtml(l.strProfessorName || 'TBA')}</td>
          <td class="rml-col-transfer">
            <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarOpenTransfer(${l.lngLoadID})">Transfer</button>
          </td>
        </tr>
      `;
    };

    const isSingleSection = state.masterListSectionFilter !== 'ALL';
    let groupedBodyHtml = '';
    let maleCount = 0;
    let femaleCount = 0;
    let groupCount = 0;

    if (enrichedLoads.length > 0) {
      if (isSingleSection) {
        const male = enrichedLoads.filter((l) => l.genderGroup === 'MALE').sort(compareLoads);
        const female = enrichedLoads.filter((l) => l.genderGroup === 'FEMALE').sort(compareLoads);
        const unspecified = enrichedLoads.filter((l) => l.genderGroup === 'UNSPECIFIED').sort(compareLoads);
        maleCount = male.length;
        femaleCount = female.length;
        groupedBodyHtml = `
          <tr class="mcl-gender-row"><td colspan="9">MALE (${male.length})</td></tr>
          ${male.length ? male.map(renderRow).join('') : '<tr class="mcl-empty-row"><td colspan="9">No male students in this section.</td></tr>'}
          <tr class="mcl-gender-row"><td colspan="9">FEMALE (${female.length})</td></tr>
          ${female.length ? female.map(renderRow).join('') : '<tr class="mcl-empty-row"><td colspan="9">No female students in this section.</td></tr>'}
          ${unspecified.length ? `
            <tr class="mcl-gender-row"><td colspan="9">UNSPECIFIED (${unspecified.length})</td></tr>
            ${unspecified.map(renderRow).join('')}
          ` : ''}
        `;
      } else {
        const bySectionSubject = new Map();
        for (const l of enrichedLoads) {
          const key = `${l.strSectionName || ''}||${l.strSubjectCode || ''}`;
          if (!bySectionSubject.has(key)) {
            bySectionSubject.set(key, {
              sectionName: l.strSectionName || 'Unassigned Section',
              subjectCode: l.strSubjectCode || '',
              subjectTitle: l.strSubjectTitle || '',
              rows: []
            });
          }
          bySectionSubject.get(key).rows.push(l);
        }
        const sortedGroups = [...bySectionSubject.values()].sort((a, b) => {
          const s = String(a.sectionName).localeCompare(String(b.sectionName), 'en', { sensitivity: 'base', numeric: true });
          return s !== 0 ? s : String(a.subjectCode).localeCompare(String(b.subjectCode), 'en', { sensitivity: 'base', numeric: true });
        });
        groupCount = sortedGroups.length;
        groupedBodyHtml = sortedGroups.map((group) => {
          const sortedRows = group.rows.slice().sort(compareLoads);
          return `
            <tr class="mcl-gender-row">
              <td colspan="9">${escapeHtml(group.sectionName)} | ${escapeHtml(group.subjectCode)}${group.subjectTitle ? ` — ${escapeHtml(group.subjectTitle)}` : ''} (${sortedRows.length})</td>
            </tr>
            ${sortedRows.map(renderRow).join('')}
          `;
        }).join('');
      }
    }

    const hasActiveFilters = isSingleSection || Boolean(searchTerm);

    return `
      <div class="panel-card">
        <div class="panel-header">
          <h3>Official Class Master Lists &amp; Section Transfers</h3>
        </div>
        <div class="panel-body">
          <div class="mcl-controls-bar no-print">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="rml-section-select">Section</label>
                <select id="rml-section-select" onchange="window.JOIApp.setMasterListFilter(this.value)">
                  <option value="ALL" ${state.masterListSectionFilter === 'ALL' ? 'selected' : ''}>All Sections (${allLoads.length})</option>
                  ${sectionNames.map((name) => `
                    <option value="${escapeHtml(name)}" ${state.masterListSectionFilter === name ? 'selected' : ''}>${escapeHtml(name)}</option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field dw-search-field">
                <label for="rml-search-input">Search</label>
                <input
                  id="rml-search-input"
                  type="search"
                  class="dw-search-input"
                  placeholder="Student ID No., Student Name, Subject, or Professor..."
                  value="${escapeHtml(state.masterListSearch || '')}"
                  oninput="window.JOIApp.setMasterListSearch(this.value)"
                />
              </div>
            </div>
            <div class="mcl-actions">
              ${hasActiveFilters ? '<button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.resetMasterListFilters()">Reset Filters</button>' : ''}
              <button type="button" class="btn btn-primary btn-sm" onclick="window.print()">Export / Print Master List</button>
            </div>
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">
                ${isSingleSection
                  ? `Section: ${escapeHtml(state.masterListSectionFilter)} | ${enrichedLoads.length} Enrolled Record${enrichedLoads.length === 1 ? '' : 's'}`
                  : `All Sections Master List | Showing ${enrichedLoads.length} Record${enrichedLoads.length === 1 ? '' : 's'} across ${groupCount} Section${groupCount === 1 ? '' : 's'}`}
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Total Records: ${enrichedLoads.length}</span>
              ${isSingleSection ? `
                <span class="mcl-stat-pill mcl-stat-male">Male: ${maleCount}</span>
                <span class="mcl-stat-pill mcl-stat-female">Female: ${femaleCount}</span>
              ` : `
                <span class="mcl-stat-pill mcl-stat-male">Sections Shown: ${groupCount}</span>
              `}
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table rml-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="rml-col-section">Section</th>
                    <th class="rml-col-subject">Subject</th>
                    <th class="mcl-col-sno">Student ID No.</th>
                    <th>Student Name</th>
                    <th class="rml-col-status">Official Status</th>
                    <th class="rml-col-schedule">Schedule &amp; Room</th>
                    <th class="rml-col-prof">Professor</th>
                    <th class="rml-col-transfer">Transfer</th>
                  </tr>
                </thead>
                <tbody>
                  ${groupedBodyHtml || '<tr class="mcl-empty-row"><td colspan="9">No class master list records match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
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

  function renderRegistrarFacultyTransfersPanel(ov) {
    const rcf = state.registrarCollegesFilter;
    const colleges = ov.colleges || [];
    const collegeById = new Map(colleges.map((c) => [String(c.lngCollegeID), c]));
    const allFaculty = (ov.employees || []).filter((employee) => isTeachingFacultyAccount(employee));

    const collegeBadgeClass = (college) => {
      if (!college) return 'badge-warning';
      const code = String(college.strCollegeCode || '').toUpperCase();
      if (code === 'TECH') return 'rft-badge-tech';
      if (code === 'BUS') return 'rft-badge-bus';
      if (code === 'AHS') return 'rft-badge-ahs';
      if (code === 'APE') return 'rft-badge-ape';
      return 'badge-navy';
    };

    const headcountByGroup = new Map();
    headcountByGroup.set('UNASSIGNED', 0);
    for (const c of colleges) {
      headcountByGroup.set(String(c.lngCollegeID), 0);
    }
    for (const f of allFaculty) {
      const key = f.lngCollegeID && collegeById.has(String(f.lngCollegeID))
        ? String(f.lngCollegeID)
        : 'UNASSIGNED';
      headcountByGroup.set(key, (headcountByGroup.get(key) || 0) + 1);
    }

    const searchTerm = String(rcf.search || '').trim().toLowerCase();
    const filteredFaculty = allFaculty.filter((f) => {
      const groupKey = f.lngCollegeID && collegeById.has(String(f.lngCollegeID))
        ? String(f.lngCollegeID)
        : 'UNASSIGNED';
      if (rcf.collegeId !== 'ALL' && groupKey !== String(rcf.collegeId)) {
        return false;
      }
      if (searchTerm) {
        const collegeName = collegeById.get(groupKey)?.strCollegeName || 'Unassigned';
        const haystack = [f.strEmpName, f.strEmpCode, f.strEmpEmail, collegeName].join(' ').toLowerCase();
        if (!haystack.includes(searchTerm)) return false;
      }
      return true;
    });

    const compareFaculty = (a, b) => {
      const nameCmp = String(a.strEmpName || '').trim().localeCompare(String(b.strEmpName || '').trim(), 'en', { sensitivity: 'base' });
      if (nameCmp !== 0) return nameCmp;
      return String(a.strEmpCode || '').localeCompare(String(b.strEmpCode || ''), 'en', { sensitivity: 'base', numeric: true });
    };

    const groupOrder = [
      { key: 'UNASSIGNED', label: 'UNASSIGNED', college: null },
      ...colleges.map((c) => ({
        key: String(c.lngCollegeID),
        label: String(c.strCollegeName || '').toUpperCase(),
        college: c
      }))
    ];

    let rowCounter = 1;
    const groupedRowsHtml = groupOrder.map((group) => {
      const members = filteredFaculty
        .filter((f) => {
          const k = f.lngCollegeID && collegeById.has(String(f.lngCollegeID))
            ? String(f.lngCollegeID)
            : 'UNASSIGNED';
          return k === group.key;
        })
        .sort(compareFaculty);
      if (!members.length) return '';

      const rowsHtml = members.map((faculty) => {
        const rowNum = rowCounter++;
        const currentCollege = group.college;
        const collegeName = currentCollege?.strCollegeName || 'Unassigned';
        return `
          <tr>
            <td class="mcl-col-num">${rowNum}</td>
            <td class="mcl-col-sno"><code>${escapeHtml(faculty.strEmpCode || '—')}</code></td>
            <td class="rft-col-name"><strong>${escapeHtml(faculty.strEmpName || '')}</strong></td>
            <td class="rft-col-college">
              <span class="badge ${collegeBadgeClass(currentCollege)}">${escapeHtml(collegeName)}</span>
            </td>
            <td class="rft-col-move">
              <select id="faculty-college-${faculty.lngEmpID}" class="fg-grade-select rft-college-select">
                ${colleges.map((college) => `<option value="${college.lngCollegeID}" ${Number(college.lngCollegeID) === Number(faculty.lngCollegeID) ? 'selected' : ''}>${escapeHtml(college.strCollegeName)}</option>`).join('')}
              </select>
            </td>
            <td class="rft-col-action">
              <button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.registrarMoveFacultyCollege(${faculty.lngEmpID})">Move Faculty</button>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <tr class="mcl-gender-row">
          <td colspan="6">${escapeHtml(group.label)} (${members.length} ${members.length === 1 ? 'faculty' : 'faculty'})</td>
        </tr>
        ${rowsHtml}
      `;
    }).join('');

    const activeCollegeLabel = rcf.collegeId === 'ALL'
      ? 'All Colleges'
      : (rcf.collegeId === 'UNASSIGNED' ? 'Unassigned' : (collegeById.get(String(rcf.collegeId))?.strCollegeName || 'Selected College'));
    const hasActiveFilters = rcf.collegeId !== 'ALL' || Boolean(searchTerm);

    return `
      <div class="panel-card">
        <div class="panel-header"><h3>Faculty Transfers</h3></div>
        <div class="panel-body">
          <div class="mcl-controls-bar">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="rft-college-select">College</label>
                <select id="rft-college-select" onchange="window.JOIApp.setRegistrarCollegesFilter('collegeId', this.value)">
                  <option value="ALL" ${rcf.collegeId === 'ALL' ? 'selected' : ''}>All Colleges (${allFaculty.length})</option>
                  <option value="UNASSIGNED" ${rcf.collegeId === 'UNASSIGNED' ? 'selected' : ''}>Unassigned (${headcountByGroup.get('UNASSIGNED') || 0})</option>
                  ${colleges.map((c) => `
                    <option value="${c.lngCollegeID}" ${String(rcf.collegeId) === String(c.lngCollegeID) ? 'selected' : ''}>
                      ${escapeHtml(c.strCollegeName)} (${headcountByGroup.get(String(c.lngCollegeID)) || 0})
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field dw-search-field">
                <label for="rft-search-input">Search</label>
                <input
                  id="rft-search-input"
                  type="search"
                  class="dw-search-input"
                  placeholder="Search by Faculty Name or Employee ID..."
                  value="${escapeHtml(rcf.search || '')}"
                  oninput="window.JOIApp.setRegistrarCollegesSearch(this.value)"
                />
              </div>
            </div>
            ${hasActiveFilters ? `
              <div class="mcl-actions">
                <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.resetRegistrarCollegesFilters()">Reset Filters</button>
              </div>
            ` : ''}
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">
                Faculty College Directory &amp; Transfers | Scope: ${escapeHtml(activeCollegeLabel)} | Showing ${filteredFaculty.length} of ${allFaculty.length} Active Faculty
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Total Faculty: ${allFaculty.length}</span>
              ${(headcountByGroup.get('UNASSIGNED') || 0) > 0 ? `<span class="mcl-stat-pill dw-stat-unassigned">Unassigned: ${headcountByGroup.get('UNASSIGNED')}</span>` : ''}
              ${colleges.map((c) => `
                <span class="mcl-stat-pill rft-pill-${String(c.strCollegeCode || '').toLowerCase()}">
                  ${escapeHtml(c.strCollegeName)}: ${headcountByGroup.get(String(c.lngCollegeID)) || 0}
                </span>
              `).join('')}
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table rft-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="mcl-col-sno">Employee ID</th>
                    <th class="rft-col-name">Faculty</th>
                    <th class="rft-col-college">Current College</th>
                    <th class="rft-col-move">Move To</th>
                    <th class="rft-col-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${groupedRowsHtml || '<tr class="mcl-empty-row"><td colspan="6">No active Faculty accounts match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderDeanGradeApprovalsPanel(ov) {
    const dg = state.deanGradesFilter;
    const allSections = ov.sections || [];
    const activeLoads = (ov.subjectLoads || []).filter((load) => isActiveClassRosterLoad(load));

    const classifyStatus = (gradeState) => {
      const s = String(gradeState || '').trim().toLowerCase();
      if (s === 'submitted') return 'Submitted';
      if (s === 'dean approved' || s === 'approved' || s === 'published' || s === 'registrar validated') return 'Approved';
      if (s === 'returned') return 'Returned';
      return 'Other';
    };

    const reviewableLoads = activeLoads.filter((l) => classifyStatus(l.strGradeState) !== 'Other');

    const subjectMap = new Map();
    for (const sec of allSections) {
      if (!subjectMap.has(sec.strSubjectCode)) {
        subjectMap.set(sec.strSubjectCode, sec.strSubjectTitle);
      }
    }
    const subjects = [...subjectMap.entries()]
      .map(([code, title]) => ({ code, title }))
      .sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { sensitivity: 'base', numeric: true }));

    const sectionsForSubject = (dg.subjectCode && dg.subjectCode !== 'ALL'
      ? allSections.filter((s) => String(s.strSubjectCode) === String(dg.subjectCode))
      : allSections
    ).slice().sort((a, b) => {
      const c = String(a.strSubjectCode || '').localeCompare(String(b.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
      return c !== 0 ? c : String(a.strSectionName || '').localeCompare(String(b.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
    });

    if (dg.sectionId !== 'ALL' && !sectionsForSubject.some((s) => String(s.lngSectionID) === String(dg.sectionId))) {
      dg.sectionId = 'ALL';
    }

    const searchTerm = String(dg.search || '').trim().toLowerCase();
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

    const scopedByClass = reviewableLoads.filter((l) => {
      if (dg.subjectCode !== 'ALL' && String(l.strSubjectCode) !== String(dg.subjectCode)) return false;
      if (dg.sectionId !== 'ALL' && String(l.lngSectionID) !== String(dg.sectionId)) return false;
      if (searchTerm) {
        const haystack = [
          l.strStudentNo,
          l.strLastName,
          l.strFirstName,
          l.strMiddleName,
          l.strSubjectCode,
          l.strSectionName
        ].join(' ').toLowerCase();
        if (!haystack.includes(searchTerm)) return false;
      }
      return true;
    });

    const submittedTotal = scopedByClass.filter((l) => classifyStatus(l.strGradeState) === 'Submitted').length;
    const approvedTotal = scopedByClass.filter((l) => classifyStatus(l.strGradeState) === 'Approved').length;
    const returnedTotal = scopedByClass.filter((l) => classifyStatus(l.strGradeState) === 'Returned').length;

    const filteredLoads = scopedByClass
      .filter((l) => dg.status === 'ALL' || classifyStatus(l.strGradeState) === dg.status)
      .map((l) => ({
        ...l,
        statusBucket: classifyStatus(l.strGradeState),
        genderGroup: normalizeGender(l),
        formattedName: formatUpperName(l)
      }));

    const actionableLoadIds = filteredLoads
      .filter((l) => l.statusBucket === 'Submitted')
      .map((l) => Number(l.lngLoadID));

    const statusBadgeHtml = (l) => {
      if (l.statusBucket === 'Approved') {
        return `<span class="badge badge-success">${escapeHtml(l.strGradeState === 'Dean Approved' ? 'Approved' : l.strGradeState)}</span>`;
      }
      if (l.statusBucket === 'Returned') {
        return '<span class="badge badge-danger">Returned</span>';
      }
      return '<span class="badge badge-warning">Submitted</span>';
    };

    const gradeCellHtml = (grade, loadStatus = '') => {
      const g = String(grade || '').trim();
      const rmk = getOfficialGradeRemark(g, loadStatus);
      if (!g || g === 'In Progress') return '<span class="badge badge-slate">In Progress</span>';
      return `<strong>${escapeHtml(g)}</strong> <span class="badge ${rmk.cls}" style="margin-left:4px;">${escapeHtml(rmk.label)}</span>`;
    };

    let rowCounter = 1;
    const renderRow = (l) => {
      const isSubmitted = l.statusBucket === 'Submitted';
      const rowNum = rowCounter++;
      return `
        <tr data-review-load-id="${l.lngLoadID}" data-review-status="${escapeHtml(l.statusBucket)}">
          <td class="mcl-col-num">${rowNum}</td>
          <td class="mcl-col-sno"><code>${escapeHtml(l.strStudentNo || '—')}</code></td>
          <td class="mcl-col-name">${escapeHtml(l.formattedName)}</td>
          <td class="dg-col-subject">
            <strong>${escapeHtml(l.strSubjectCode)}</strong>
            <span class="badge badge-navy" style="margin-left:4px;">${escapeHtml(l.strSectionName)}</span>
          </td>
          <td class="dg-col-grade">${gradeCellHtml(l.strGrade, l.strStatus)}</td>
          <td class="dg-col-status">${statusBadgeHtml(l)}</td>
          <td class="dg-col-action">
            <div class="fg-action-group">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                ${isSubmitted && !dg.bulkBusy ? '' : 'disabled'}
                onclick="window.JOIApp.deanReviewGrade(${l.lngLoadID}, 'approve')"
              >Approve</button>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                ${isSubmitted && !dg.bulkBusy ? '' : 'disabled'}
                onclick="window.JOIApp.deanReviewGrade(${l.lngLoadID}, 'return')"
              >Return</button>
            </div>
          </td>
        </tr>
      `;
    };

    let groupedBodyHtml = '';
    const isSingleSectionView = dg.sectionId !== 'ALL';
    if (filteredLoads.length > 0) {
      if (isSingleSectionView) {
        const male = filteredLoads.filter((l) => l.genderGroup === 'MALE').sort(compareStudents);
        const female = filteredLoads.filter((l) => l.genderGroup === 'FEMALE').sort(compareStudents);
        const unspecified = filteredLoads.filter((l) => l.genderGroup === 'UNSPECIFIED').sort(compareStudents);
        groupedBodyHtml = `
          <tr class="mcl-gender-row"><td colspan="7">MALE (${male.length})</td></tr>
          ${male.length ? male.map(renderRow).join('') : '<tr class="mcl-empty-row"><td colspan="7">No male students match the current filter.</td></tr>'}
          <tr class="mcl-gender-row"><td colspan="7">FEMALE (${female.length})</td></tr>
          ${female.length ? female.map(renderRow).join('') : '<tr class="mcl-empty-row"><td colspan="7">No female students match the current filter.</td></tr>'}
          ${unspecified.length ? `
            <tr class="mcl-gender-row"><td colspan="7">UNSPECIFIED (${unspecified.length})</td></tr>
            ${unspecified.map(renderRow).join('')}
          ` : ''}
        `;
      } else {
        const bySection = new Map();
        for (const l of filteredLoads) {
          const key = `${l.strSubjectCode}||${l.strSectionName}||${l.lngSectionID}`;
          if (!bySection.has(key)) {
            bySection.set(key, {
              subjectCode: l.strSubjectCode,
              subjectTitle: l.strSubjectTitle,
              sectionName: l.strSectionName,
              rows: []
            });
          }
          bySection.get(key).rows.push(l);
        }
        const sortedGroups = [...bySection.values()].sort((a, b) => {
          const c = String(a.subjectCode || '').localeCompare(String(b.subjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
          return c !== 0 ? c : String(a.sectionName || '').localeCompare(String(b.sectionName || ''), 'en', { sensitivity: 'base', numeric: true });
        });
        groupedBodyHtml = sortedGroups.map((group) => {
          const sortedRows = group.rows.slice().sort(compareStudents);
          return `
            <tr class="mcl-gender-row">
              <td colspan="7">${escapeHtml(group.subjectCode)} — ${escapeHtml(group.subjectTitle || '')} | Section: ${escapeHtml(group.sectionName)} (${sortedRows.length})</td>
            </tr>
            ${sortedRows.map(renderRow).join('')}
          `;
        }).join('');
      }
    }

    const activeSectionObj = dg.sectionId !== 'ALL'
      ? allSections.find((s) => String(s.lngSectionID) === String(dg.sectionId))
      : null;
    const bannerLabel = activeSectionObj
      ? `Subject Code: ${activeSectionObj.strSubjectCode} | Subject: ${activeSectionObj.strSubjectTitle} | Section: ${activeSectionObj.strSectionName}`
      : `${ov.college?.strCollegeName || 'College'} | ${dg.subjectCode === 'ALL' ? 'All Subjects' : dg.subjectCode} | Status: ${dg.status === 'ALL' ? 'All Statuses' : dg.status}`;
    const hasCustomFilters = dg.subjectCode !== 'ALL' || dg.sectionId !== 'ALL' || dg.status !== 'Submitted' || Boolean(searchTerm);

    return `
      <div class="panel-card">
        <div class="panel-header"><h3>Submitted Grades — ${escapeHtml(ov.college?.strCollegeName || 'College')}</h3></div>
        <div class="panel-body">
          <div class="mcl-controls-bar">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="dg-subject-select">Subject</label>
                <select id="dg-subject-select" onchange="window.JOIApp.setDeanGradesFilter('subjectCode', this.value)">
                  <option value="ALL" ${dg.subjectCode === 'ALL' ? 'selected' : ''}>All Subjects</option>
                  ${subjects.map((sub) => `
                    <option value="${escapeHtml(sub.code)}" ${dg.subjectCode === sub.code ? 'selected' : ''}>
                      ${escapeHtml(sub.code)} — ${escapeHtml(sub.title)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field">
                <label for="dg-section-select">Section</label>
                <select id="dg-section-select" onchange="window.JOIApp.setDeanGradesFilter('sectionId', this.value)">
                  <option value="ALL" ${dg.sectionId === 'ALL' ? 'selected' : ''}>All Sections</option>
                  ${sectionsForSubject.map((s) => `
                    <option value="${s.lngSectionID}" ${String(dg.sectionId) === String(s.lngSectionID) ? 'selected' : ''}>
                      ${escapeHtml(s.strSectionName)} (${escapeHtml(s.strSubjectCode)})
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field">
                <label for="dg-status-select">Status</label>
                <select id="dg-status-select" onchange="window.JOIApp.setDeanGradesFilter('status', this.value)">
                  <option value="ALL" ${dg.status === 'ALL' ? 'selected' : ''}>All (${scopedByClass.length})</option>
                  <option value="Submitted" ${dg.status === 'Submitted' ? 'selected' : ''}>Submitted (${submittedTotal})</option>
                  <option value="Approved" ${dg.status === 'Approved' ? 'selected' : ''}>Approved (${approvedTotal})</option>
                  <option value="Returned" ${dg.status === 'Returned' ? 'selected' : ''}>Returned (${returnedTotal})</option>
                </select>
              </div>
              <div class="mcl-field dw-search-field">
                <label for="dg-search-input">Search</label>
                <input
                  id="dg-search-input"
                  type="search"
                  class="dw-search-input"
                  placeholder="Student No. or Student Name..."
                  value="${escapeHtml(dg.search || '')}"
                  oninput="window.JOIApp.setDeanGradesSearch(this.value)"
                />
              </div>
            </div>
            <div class="mcl-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                ${actionableLoadIds.length && !dg.bulkBusy ? '' : 'disabled'}
                onclick="window.JOIApp.deanBulkReviewGrades('approve')"
              >${dg.bulkBusy ? 'Processing...' : `Approve All (${actionableLoadIds.length})`}</button>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                ${actionableLoadIds.length && !dg.bulkBusy ? '' : 'disabled'}
                onclick="window.JOIApp.deanBulkReviewGrades('return')"
              >Return All</button>
              ${hasCustomFilters ? `<button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.resetDeanGradesFilters()">Reset</button>` : ''}
            </div>
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">${escapeHtml(bannerLabel)}</p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Showing: ${filteredLoads.length}</span>
              <span class="mcl-stat-pill dw-stat-unassigned">Submitted: ${submittedTotal}</span>
              <span class="mcl-stat-pill dw-stat-students">Approved: ${approvedTotal}</span>
              <span class="mcl-stat-pill dg-stat-returned">Returned: ${returnedTotal}</span>
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table dg-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="mcl-col-sno">Student No.</th>
                    <th>Student Name</th>
                    <th class="dg-col-subject">Subject / Section</th>
                    <th class="dg-col-grade">Grade</th>
                    <th class="dg-col-status">Status</th>
                    <th class="dg-col-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${groupedBodyHtml || '<tr><td colspan="7" class="mcl-empty-row" style="text-align:center;color:#64748b;font-style:italic;padding:18px;">No grade records match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderDeanFacultyPanel(ov) {
    const df = state.deanFacultyFilter;
    const allFaculty = (ov.facultyList || []).filter((f) => !isAdminAccount(f));
    const allSections = ov.sections || [];
    const courses = (ov.courses || []).filter(
      (c) => !ov.college || Number(c.lngCollegeID) === Number(ov.college.lngCollegeID)
    );
    const courseByCode = new Map(courses.map((c) => [String(c.strCourseCode || ''), c]));

    const compareSections = (a, b) => {
      const codeCmp = String(a.strSubjectCode || '').localeCompare(String(b.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
      if (codeCmp !== 0) return codeCmp;
      return String(a.strSectionName || '').localeCompare(String(b.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
    };

    const dedupeAssignments = (sections) => {
      const seen = new Map();
      for (const sec of sections) {
        const key = `${String(sec.strSubjectCode || '').trim().toUpperCase()}||${String(sec.strSectionName || '').trim().toUpperCase()}`;
        if (!seen.has(key)) {
          seen.set(key, sec);
        }
      }
      return [...seen.values()].sort(compareSections);
    };

    const searchTerm = String(df.search || '').trim().toLowerCase();
    const enrichedFaculty = allFaculty
      .map((f) => {
        const rawAssigned = allSections.filter((sec) => Number(sec.lngFacultyEmpID) === Number(f.lngEmpID));
        const uniqueAll = dedupeAssignments(rawAssigned);
        const uniqueFiltered = df.programCode && df.programCode !== 'ALL'
          ? uniqueAll.filter((sec) => String(sec.strCourseCode || '') === String(df.programCode))
          : uniqueAll;
        return {
          ...f,
          uniqueAll,
          uniqueFiltered
        };
      })
      .filter((f) => {
        if (df.programCode && df.programCode !== 'ALL' && f.uniqueFiltered.length === 0) {
          return false;
        }
        if (searchTerm) {
          const subjectText = f.uniqueFiltered
            .map((s) => `${s.strSubjectCode} ${s.strSubjectTitle} ${s.strSectionName} ${s.strCourseCode || ''}`)
            .join(' ');
          const haystack = [f.strEmpCode, f.strEmpName, f.strEmpEmail, subjectText].join(' ').toLowerCase();
          if (!haystack.includes(searchTerm)) return false;
        }
        return true;
      })
      .sort((a, b) => String(a.strEmpCode || '').localeCompare(String(b.strEmpCode || ''), 'en', { sensitivity: 'base', numeric: true }));

    const totalAssignedClasses = enrichedFaculty.reduce((sum, f) => sum + f.uniqueFiltered.length, 0);
    const activeInstructors = enrichedFaculty.filter((f) => f.uniqueFiltered.length > 0).length;
    const activeProgramLabel = df.programCode === 'ALL'
      ? 'All Programs'
      : `${df.programCode}${courseByCode.get(df.programCode)?.strCourseDescription ? ` — ${courseByCode.get(df.programCode).strCourseDescription}` : ''}`;
    const hasActiveFilters = df.programCode !== 'ALL' || Boolean(searchTerm);

    const rowsHtml = enrichedFaculty.map((f, idx) => {
      const loadCount = f.uniqueFiltered.length;
      const loadBadgeClass = loadCount > 0 ? 'badge-navy' : 'badge-warning';
      const subjectsActionHtml = loadCount > 0
        ? `<button
            type="button"
            class="btn btn-primary btn-sm df-view-subjects-btn"
            onclick="window.JOIApp.openDeanFacultySubjectsModal(${f.lngEmpID})"
          >
            View Assigned Subjects (${loadCount})
          </button>`
        : '<span class="df-no-subjects-muted">No Assigned Subjects</span>';

      return `
        <tr>
          <td class="mcl-col-num">${idx + 1}</td>
          <td class="mcl-col-sno"><code>${escapeHtml(f.strEmpCode || '—')}</code></td>
          <td class="df-col-name"><strong>${escapeHtml(f.strEmpName || '')}</strong></td>
          <td class="df-col-email">${escapeHtml(f.strEmpEmail || '')}</td>
          <td class="df-col-load">
            <span class="badge ${loadBadgeClass}">${loadCount} ${loadCount === 1 ? 'Class' : 'Classes'}</span>
          </td>
          <td class="df-col-subjects">${subjectsActionHtml}</td>
        </tr>
      `;
    }).join('');

    return `
      <div class="panel-card">
        <div class="panel-header"><h3>Faculty in ${escapeHtml(ov.college?.strCollegeName || 'your college')}</h3></div>
        <div class="panel-body">
          <div class="mcl-controls-bar">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="df-program-select">Program</label>
                <select id="df-program-select" onchange="window.JOIApp.setDeanFacultyFilter('programCode', this.value)">
                  <option value="ALL" ${df.programCode === 'ALL' ? 'selected' : ''}>All Programs (${allFaculty.length} faculty)</option>
                  ${courses.map((c) => `
                    <option value="${escapeHtml(c.strCourseCode)}" ${df.programCode === c.strCourseCode ? 'selected' : ''}>
                      ${escapeHtml(c.strCourseCode)} — ${escapeHtml(c.strCourseDescription)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field dw-search-field">
                <label for="df-search-input">Search</label>
                <input
                  id="df-search-input"
                  type="search"
                  class="dw-search-input"
                  placeholder="Employee ID, professor name, email, or subject/section..."
                  value="${escapeHtml(df.search || '')}"
                  oninput="window.JOIApp.setDeanFacultySearch(this.value)"
                />
              </div>
            </div>
            ${hasActiveFilters ? `
              <div class="mcl-actions">
                <button class="btn btn-outline btn-sm" onclick="window.JOIApp.resetDeanFacultyFilters()">Reset Filters</button>
              </div>
            ` : ''}
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">
                ${escapeHtml(ov.college?.strCollegeName || 'College')} — Faculty Directory | Program: ${escapeHtml(activeProgramLabel)} | ${enrichedFaculty.length} Faculty ${enrichedFaculty.length === 1 ? 'Member' : 'Members'} &bull; ${totalAssignedClasses} Assigned ${totalAssignedClasses === 1 ? 'Class' : 'Classes'}
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Total Faculty: ${enrichedFaculty.length}</span>
              <span class="mcl-stat-pill mcl-stat-male">Assigned Classes: ${totalAssignedClasses}</span>
              <span class="mcl-stat-pill dw-stat-students">With Teaching Load: ${activeInstructors}</span>
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table df-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="mcl-col-sno">Employee ID</th>
                    <th class="df-col-name">Professor</th>
                    <th class="df-col-email">Email</th>
                    <th class="df-col-load">Load</th>
                    <th class="df-col-subjects">Assigned Subjects</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHtml || '<tr><td colspan="6" class="mcl-empty-row" style="text-align:center;color:#64748b;font-style:italic;padding:18px;">No faculty members match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderDeanWorkloadsPanel(ov) {
    const dw = state.deanWorkloadsFilter;
    const allSections = ov.sections || [];
    const courses = (ov.courses || []).filter(
      (c) => !ov.college || Number(c.lngCollegeID) === Number(ov.college.lngCollegeID)
    );
    const courseByCode = new Map(courses.map((c) => [String(c.strCourseCode || ''), c]));
    const courseOrder = new Map(courses.map((c, idx) => [String(c.strCourseCode || ''), idx]));

    const searchTerm = String(dw.search || '').trim().toLowerCase();
    const filteredSections = allSections.filter((s) => {
      const code = String(s.strCourseCode || '');
      if (dw.programCode && dw.programCode !== 'ALL' && code !== String(dw.programCode)) {
        return false;
      }
      const isAssigned = Boolean(s.lngFacultyEmpID && s.strProfessorName);
      if (dw.status === 'ASSIGNED' && !isAssigned) return false;
      if (dw.status === 'UNASSIGNED' && isAssigned) return false;
      if (searchTerm) {
        const haystack = [
          code,
          s.strSubjectCode,
          s.strSubjectTitle,
          s.strSectionName,
          s.strSchedule,
          s.strRoom,
          s.strProfessorName || 'Unassigned'
        ].join(' ').toLowerCase();
        if (!haystack.includes(searchTerm)) return false;
      }
      return true;
    });

    const compareSections = (a, b) => {
      const codeCmp = String(a.strSubjectCode || '').localeCompare(String(b.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
      if (codeCmp !== 0) return codeCmp;
      return String(a.strSectionName || '').localeCompare(String(b.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
    };

    const groupedMap = new Map();
    for (const sec of filteredSections) {
      const code = String(sec.strCourseCode || 'OTHER');
      if (!groupedMap.has(code)) groupedMap.set(code, []);
      groupedMap.get(code).push(sec);
    }

    const sortedProgramCodes = [...groupedMap.keys()].sort((a, b) => {
      const ia = courseOrder.has(a) ? courseOrder.get(a) : 9999;
      const ib = courseOrder.has(b) ? courseOrder.get(b) : 9999;
      if (ia !== ib) return ia - ib;
      return a.localeCompare(b);
    });

    let totalClasses = 0;
    let assignedCount = 0;
    let unassignedCount = 0;
    let totalActiveStudents = 0;
    let rowCounter = 1;

    const groupedRowsHtml = sortedProgramCodes.map((code) => {
      const list = groupedMap.get(code).slice().sort(compareSections);
      const courseMeta = courseByCode.get(code);
      const groupTitle = courseMeta?.strCourseDescription
        ? `${code} — ${courseMeta.strCourseDescription}`
        : code;

      const rowsHtml = list.map((s) => {
        const activeStudentCount = countActiveSectionStudents(ov.subjectLoads, s.lngSectionID);
        const isAssigned = Boolean(s.lngFacultyEmpID && s.strProfessorName);
        totalClasses += 1;
        if (isAssigned) assignedCount += 1;
        else unassignedCount += 1;
        totalActiveStudents += activeStudentCount;
        const rowNum = rowCounter++;

        return `
          <tr>
            <td class="mcl-col-num">${rowNum}</td>
            <td class="dw-col-subject">
              <strong>${escapeHtml(s.strSubjectCode)}</strong> &mdash; ${escapeHtml(s.strSubjectTitle)}
              <div style="margin-top:4px;"><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></div>
            </td>
            <td class="dw-col-schedule">
              ${escapeHtml(s.strSchedule || 'TBA')}<br/>
              <small style="color:#475569;">${escapeHtml(s.strRoom || 'TBA')}</small>
            </td>
            <td class="dw-col-students">
              <strong>${activeStudentCount}</strong> / ${s.intMaxCapacity}
            </td>
            <td class="dw-col-faculty">
              ${isAssigned
                ? `<span class="dw-faculty-name">${escapeHtml(s.strProfessorName)}</span>`
                : '<span class="badge badge-warning">Unassigned</span>'}
            </td>
            <td class="dw-col-assign">
              <div class="dw-assign-group">
                <select id="dean-faculty-${s.lngSectionID}" class="fg-grade-select dw-faculty-select">
                  <option value="">Unassigned</option>
                  ${(ov.facultyList || []).filter((f) => !isAdminAccount(f)).map((f) => `<option value="${f.lngEmpID}" ${Number(s.lngFacultyEmpID) === Number(f.lngEmpID) ? 'selected' : ''}>${escapeHtml(f.strEmpName)}</option>`).join('')}
                </select>
                <div class="fg-action-group">
                  <button class="btn btn-primary btn-sm" onclick="window.JOIApp.deanAssignFaculty(${s.lngSectionID})">Assign</button>
                  <button class="btn btn-outline btn-sm" onclick="window.JOIApp.openMasterClassList(${s.lngSectionID})">Class List</button>
                </div>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <tr class="mcl-gender-row">
          <td colspan="6">${escapeHtml(groupTitle)} (${list.length} ${list.length === 1 ? 'section' : 'sections'})</td>
        </tr>
        ${rowsHtml}
      `;
    }).join('');

    const activeProgramLabel = dw.programCode === 'ALL'
      ? 'All Programs'
      : `${dw.programCode}${courseByCode.get(dw.programCode)?.strCourseDescription ? ` — ${courseByCode.get(dw.programCode).strCourseDescription}` : ''}`;
    const hasActiveFilters = dw.programCode !== 'ALL' || dw.status !== 'ALL' || Boolean(searchTerm);

    return `
      <div class="panel-card">
        <div class="panel-header"><h3>${escapeHtml(ov.college?.strCollegeName || 'College')} Workloads &amp; Faculty Assignments</h3></div>
        <div class="panel-body">
          <div class="mcl-controls-bar">
            <div class="mcl-selectors">
              <div class="mcl-field">
                <label for="dw-program-select">Program</label>
                <select id="dw-program-select" onchange="window.JOIApp.setDeanWorkloadsFilter('programCode', this.value)">
                  <option value="ALL" ${dw.programCode === 'ALL' ? 'selected' : ''}>All Programs (${allSections.length} classes)</option>
                  ${courses.map((c) => `
                    <option value="${escapeHtml(c.strCourseCode)}" ${dw.programCode === c.strCourseCode ? 'selected' : ''}>
                      ${escapeHtml(c.strCourseCode)} — ${escapeHtml(c.strCourseDescription)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="mcl-field">
                <label for="dw-status-select">Assignment Status</label>
                <select id="dw-status-select" onchange="window.JOIApp.setDeanWorkloadsFilter('status', this.value)">
                  <option value="ALL" ${dw.status === 'ALL' ? 'selected' : ''}>All Classes</option>
                  <option value="ASSIGNED" ${dw.status === 'ASSIGNED' ? 'selected' : ''}>Assigned</option>
                  <option value="UNASSIGNED" ${dw.status === 'UNASSIGNED' ? 'selected' : ''}>Unassigned</option>
                </select>
              </div>
              <div class="mcl-field dw-search-field">
                <label for="dw-search-input">Search</label>
                <input
                  id="dw-search-input"
                  type="search"
                  class="dw-search-input"
                  placeholder="Subject code, title, section, or professor..."
                  value="${escapeHtml(dw.search || '')}"
                  oninput="window.JOIApp.setDeanWorkloadsSearch(this.value)"
                />
              </div>
            </div>
            ${hasActiveFilters ? `
              <div class="mcl-actions">
                <button class="btn btn-outline btn-sm" onclick="window.JOIApp.resetDeanWorkloadsFilters()">Reset Filters</button>
              </div>
            ` : ''}
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="mcl-title-block">
              <p class="mcl-subject-banner">
                ${escapeHtml(ov.college?.strCollegeName || 'College')} | Program: ${escapeHtml(activeProgramLabel)} | ${totalClasses} ${totalClasses === 1 ? 'Class' : 'Classes'} (${assignedCount} Assigned, ${unassignedCount} Unassigned)
              </p>
            </div>

            <div class="mcl-summary-bar">
              <span class="mcl-stat-pill mcl-stat-total">Total Classes: ${totalClasses}</span>
              <span class="mcl-stat-pill mcl-stat-male">Assigned: ${assignedCount}</span>
              <span class="mcl-stat-pill dw-stat-unassigned">Unassigned: ${unassignedCount}</span>
              <span class="mcl-stat-pill dw-stat-students">Active Student Load: ${totalActiveStudents}</span>
            </div>

            <div class="data-table-wrap">
              <table class="mcl-table dw-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="dw-col-subject">Subject / Section</th>
                    <th class="dw-col-schedule">Schedule</th>
                    <th class="dw-col-students">Students</th>
                    <th class="dw-col-faculty">Assigned Faculty</th>
                    <th class="dw-col-assign">Assign</th>
                  </tr>
                </thead>
                <tbody>
                  ${groupedRowsHtml || '<tr><td colspan="6" class="mcl-empty-row" style="text-align:center;color:#64748b;font-style:italic;padding:18px;">No subject offerings match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  async function loadRegistrarPage(status, page = 1, { preserveProfile = false } = {}) {
    const filters = state.registrarFilters;
    const params = new URLSearchParams({ status, page: String(page), pageSize: '25' });
    for (const [key, value] of Object.entries({
      search: filters.search,
      collegeId: filters.collegeId,
      courseId: filters.courseId,
      yearLevel: filters.yearLevel,
      term: filters.term,
      sectionId: filters.sectionId
    })) {
      if (value) params.set(key, value);
    }
    const fetchedPage = await apiFetch(`/api/registrar/students?${params.toString()}`);
    if (fetchedPage && Array.isArray(fetchedPage.records) && fetchedPage.records.length === 0 && page > 1) {
      return loadRegistrarPage(status, page - 1, { preserveProfile });
    }
    state.registrarPage = fetchedPage;
    if (!preserveProfile) state.registrarProfile = null;
  }

  // =========================================================================
  // VIEW 1: LANDING GATEWAY (Two-Module Separation: School Access vs Student Access)
  // =========================================================================
  function renderLandingView() {
    return `
      <section class="campus-stage landing-tint">
        <div class="stage-content">
          <div class="landing-crest-wrap">
            <img src="/assets/crest.png" alt="Jewel of Intellect Academy Est. 2006 Crest" class="landing-crest-img" />
          </div>

          <div class="landing-actions-row">
            <button type="button" class="landing-pill-btn" onclick="window.JOIApp.navigate('faculty-auth')">
              Faculty
            </button>
            <button type="button" class="landing-pill-btn" onclick="window.JOIApp.navigate('students-auth')">
              Student
            </button>
          </div>

          <div class="landing-applicant-sub">
            <button class="landing-applicant-btn" onclick="window.JOIApp.navigate('applicants-auth')">
              Student Access &bull; Applicant Intake &amp; New Admissions
            </button>
          </div>
        </div>
      </section>
    `;
  }

  function renderAuthNoticeBanner() {
    if (!state.authNotice || !state.authNotice.text) return '';
    const isSuccess = state.authNotice.type === 'success';
    return `
      <div class="auth-status-banner ${isSuccess ? 'auth-status-success' : 'auth-status-error'}" role="status">
        <span>${escapeHtml(state.authNotice.text)}</span>
        <button type="button" class="auth-status-dismiss" onclick="window.JOIApp.dismissAuthNotice()" aria-label="Dismiss notice">&times;</button>
      </div>
    `;
  }

  // =========================================================================
  // VIEW 2: APPLICANTS ACCESS MODULE (Matches Image 2 Mockup)
  // =========================================================================
  function renderApplicantsAuthView() {
    const pwType = state.authInput.showPassword ? 'text' : 'password';
    const savedDraftInfo = loadSavedIntakeDraft();
    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <h1 class="auth-module-heading">Applicants Access Module</h1>

          <div class="auth-card">
            <div class="auth-card-title">User Authentication</div>
            ${renderAuthNoticeBanner()}

            <div class="auth-field-group">
              <label class="auth-field-label" for="app-username-input">Username:</label>
              <div class="auth-input-wrap">
                <input
                  id="app-username-input"
                  type="text"
                  class="auth-input"
                  value="${escapeHtml(state.authInput.identifier)}"
                  oninput="window.JOIApp.setAuthField('identifier', this.value)"
                  autocomplete="username"
                  autofocus
                />
              </div>
            </div>

            <div class="auth-field-group">
              <label class="auth-field-label" for="app-password-input">Password:</label>
              <div class="auth-input-wrap">
                <input
                  id="app-password-input"
                  type="${pwType}"
                  class="auth-input"
                  value="${escapeHtml(state.authInput.password)}"
                  oninput="window.JOIApp.setAuthField('password', this.value)"
                  onkeydown="if(event.key==='Enter') window.JOIApp.submitAuth('applicant')"
                  autocomplete="current-password"
                />
                <button type="button" class="eye-toggle-btn" onclick="window.JOIApp.togglePassword()" title="Toggle Password Visibility">
                  ${renderEyeSvg(state.authInput.showPassword)}
                </button>
              </div>
              <div class="auth-forgot-row">
                <button type="button" class="auth-forgot-link" onclick="window.JOIApp.openForgotPassword('', 'applicants-auth')">
                  Forgot Password?
                </button>
              </div>
            </div>

            <div class="auth-btn-row">
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.clearAuth()">Clear</button>
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.submitAuth('applicant')">Enter</button>
            </div>

            <p class="auth-applicant-notice">
              For new applicant and applicants who have not completed the requirements, click APPLY. The Apply button is only visible during the official application period.
            </p>

            <div class="auth-apply-row">
              ${savedDraftInfo ? `
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.navigate('applicant-intake')">Resume Saved Application (Step ${escapeHtml(savedDraftInfo.draft?.step || 1)} of 5)</button>
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.navigate('applicant-intake', { freshStart: true })">Start New Application</button>
              ` : `
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.navigate('applicant-intake')">Apply</button>
              `}
            </div>

            <button type="button" class="auth-nav-link" onclick="window.JOIApp.navigate('landing')">
              &larr; Return to Academy Portal Gateway
            </button>
          </div>
        </div>
      </section>
    `;
  }

  // =========================================================================
  // VIEW 3: STUDENTS ACCESS MODULE (Matches Image 3 Mockup)
  // =========================================================================
  function renderStudentsAuthView() {
    const pwType = state.authInput.showPassword ? 'text' : 'password';
    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <h1 class="auth-module-heading">Students Access Module</h1>

          <div class="auth-card">
            <div class="auth-card-title">User Authentication</div>
            ${renderAuthNoticeBanner()}

            <div class="auth-field-group">
              <label class="auth-field-label" for="stu-id-input">Student ID:</label>
              <div class="auth-input-wrap">
                <input
                  id="stu-id-input"
                  type="text"
                  class="auth-input"
                  value="${escapeHtml(state.authInput.identifier)}"
                  placeholder="e.g. 20260004"
                  oninput="window.JOIApp.setAuthField('identifier', this.value)"
                  autocomplete="username"
                  autofocus
                />
              </div>
            </div>

            <div class="auth-field-group">
              <label class="auth-field-label" for="stu-password-input">Password:</label>
              <div class="auth-input-wrap">
                <input
                  id="stu-password-input"
                  type="${pwType}"
                  class="auth-input"
                  value="${escapeHtml(state.authInput.password)}"
                  oninput="window.JOIApp.setAuthField('password', this.value)"
                  onkeydown="if(event.key==='Enter') window.JOIApp.submitAuth('student')"
                  autocomplete="current-password"
                />
                <button type="button" class="eye-toggle-btn" onclick="window.JOIApp.togglePassword()" title="Toggle Password Visibility">
                  ${renderEyeSvg(state.authInput.showPassword)}
                </button>
              </div>
              <div class="auth-forgot-row">
                <button type="button" class="auth-forgot-link" onclick="window.JOIApp.openForgotPassword('', 'students-auth')">
                  Forgot Password?
                </button>
              </div>
            </div>

            <div class="auth-btn-row">
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.clearAuth()">Clear</button>
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.submitAuth('student')">Enter</button>
            </div>

            <button type="button" class="auth-nav-link" onclick="window.JOIApp.navigate('landing')">
              &larr; Return to Academy Portal Gateway
            </button>
          </div>
        </div>
      </section>
    `;
  }

  // =========================================================================
  // VIEW 4: SCHOOL ACCESS MODULE (Two-Step: Employee ID Gate + Email/Password)
  // =========================================================================
  function renderFacultyAuthView() {
    const pwType = state.authInput.showPassword ? 'text' : 'password';
    const verified = state.authInput.staffVerified;
    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <h1 class="auth-module-heading">Faculty Access Module</h1>

          <div class="auth-card">
            <div class="auth-card-title">Verified Staff Authentication</div>
            ${renderAuthNoticeBanner()}

            <div class="auth-field-group">
              <label class="auth-field-label" for="staff-empcode-input">Faculty ID:</label>
              <div class="auth-inline-row">
                <input
                  id="staff-empcode-input"
                  type="text"
                  class="auth-input"
                  value="${escapeHtml(state.authInput.staffEmpCode)}"
                  placeholder="Enter Employee ID (e.g. REG-001)"
                  oninput="window.JOIApp.setAuthField('staffEmpCode', this.value)"
                  onkeydown="if(event.key==='Enter') window.JOIApp.verifyStaffEmployeeId()"
                  ${verified ? 'readonly' : 'autofocus'}
                />
                ${verified
                  ? `<button type="button" class="auth-action-btn auth-verify-btn" onclick="window.JOIApp.resetStaffVerification()">Change</button>`
                  : `<button type="button" class="auth-action-btn auth-verify-btn" onclick="window.JOIApp.verifyStaffEmployeeId()">Verify ID</button>`
                }
              </div>
            </div>

            ${verified ? `
              <div class="staff-verified-badge">
                <div>
                  <strong>Employee Verified:</strong> ${escapeHtml(verified.maskedName)}
                  <span class="role-pill">Role Detected: ${escapeHtml(verified.role)}</span>
                </div>
                <div style="margin-top:4px;color:#475569;font-size:11.5px;">
                  ${escapeHtml(verified.position || verified.role)} &bull; ${escapeHtml(verified.department || 'J.O.I Academy')}
                </div>
              </div>

              <div class="auth-field-group">
                <label class="auth-field-label" for="staff-email-input">Email:</label>
                <div class="auth-input-wrap">
                  <input
                    id="staff-email-input"
                    type="email"
                    class="auth-input"
                    value="${escapeHtml(state.authInput.staffEmail)}"
                    placeholder="staff@joi.edu.ph"
                    oninput="window.JOIApp.setAuthField('staffEmail', this.value)"
                    autocomplete="email"
                    autofocus
                  />
                </div>
              </div>

              <div class="auth-field-group">
                <label class="auth-field-label" for="staff-password-input">Password:</label>
                <div class="auth-input-wrap">
                  <input
                    id="staff-password-input"
                    type="${pwType}"
                    class="auth-input"
                    value="${escapeHtml(state.authInput.password)}"
                    oninput="window.JOIApp.setAuthField('password', this.value)"
                    onkeydown="if(event.key==='Enter') window.JOIApp.submitAuth('staff')"
                    autocomplete="current-password"
                  />
                  <button type="button" class="eye-toggle-btn" onclick="window.JOIApp.togglePassword()" title="Toggle Password Visibility">
                    ${renderEyeSvg(state.authInput.showPassword)}
                  </button>
                </div>
                <div class="auth-forgot-row">
                  <button type="button" class="auth-forgot-link" onclick="window.JOIApp.openForgotPassword('', 'faculty-auth')">
                    Forgot Password?
                  </button>
                </div>
              </div>

              <div class="auth-btn-row">
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.clearAuth()">Clear</button>
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.submitAuth('staff')">Sign In</button>
              </div>
            ` : `
              <p class="auth-applicant-notice" style="margin-top:10px;margin-bottom:4px;">
                Enter your assigned Employee ID first. Your department and role (<strong>REGISTRAR</strong>, <strong>DEAN</strong>, <strong>FINANCE</strong>, or <strong>FACULTY</strong>) will be auto-detected before credential entry.
              </p>
              <div class="auth-forgot-row" style="margin-top:8px;">
                <button type="button" class="auth-forgot-link" onclick="window.JOIApp.openForgotPassword('', 'faculty-auth')">
                  Forgot Password?
                </button>
              </div>
            `}

            <button type="button" class="auth-nav-link" onclick="window.JOIApp.navigate('landing')">
              &larr; Return to Academy Portal Gateway
            </button>
          </div>
        </div>
      </section>
    `;
  }

  function renderForgotPasswordModal() {
    const m = state.forgotPasswordModal;
    if (!m || !m.open) return '';

    return `
      <div class="auth-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="forgot-pw-title" onclick="if(event.target===this) window.JOIApp.closeForgotPassword()">
        <div class="auth-card auth-modal-card">
          <div class="auth-modal-header">
            <div id="forgot-pw-title" class="auth-card-title" style="margin-bottom:0;border-bottom:none;padding-bottom:0;">
              Reset Your Password
            </div>
            <button type="button" class="auth-modal-close" onclick="window.JOIApp.closeForgotPassword()" aria-label="Close">&times;</button>
          </div>
          <div class="auth-modal-divider"></div>

          ${m.confirmationMessage ? `
            <div class="auth-status-banner ${m.emailError && !m.fallbackResetUrl ? 'auth-status-error' : 'auth-status-success'}" role="status" style="margin-top:4px;">
              <span>${escapeHtml(m.confirmationMessage)}</span>
            </div>
            <p class="auth-reset-helper">
              Open the reset link in your email to create a new password. If you do not see the email within a few minutes, check your spam or junk folder.
            </p>
            <div class="auth-reset-actions" style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
              ${m.sentEmail ? `
                <a href="${escapeHtml(getWebmailProviderInfo(m.sentEmail).url)}" target="_blank" rel="noopener noreferrer" class="auth-secondary-btn" style="text-decoration:none;display:inline-flex;align-items:center;">
                  ${escapeHtml(getWebmailProviderInfo(m.sentEmail).label)} &rarr;
                </a>
              ` : ''}
              ${m.fallbackResetUrl ? `
                <a href="${escapeHtml(m.fallbackResetUrl)}" class="auth-action-btn auth-action-btn-wide" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;">
                  Reset Password Now
                </a>
              ` : ''}
              <button type="button" class="auth-secondary-btn" onclick="window.JOIApp.closeForgotPassword()">
                Back to Sign In
              </button>
            </div>
          ` : `
            <p class="auth-reset-helper">
              Enter your registered Institutional or Personal Email Address and we will send you a secure password recovery link.
            </p>

            ${m.error ? `
              <div class="auth-status-banner auth-status-error" role="alert">
                <span>${escapeHtml(m.error)}</span>
              </div>
            ` : ''}

            <div class="auth-field-group">
              <label class="auth-field-label" for="forgot-password-email-input">Email:</label>
              <div class="auth-input-wrap">
                <input
                  id="forgot-password-email-input"
                  type="email"
                  class="auth-input"
                  value="${escapeHtml(m.email)}"
                  placeholder="name@joi.edu.ph or personal@email.com"
                  oninput="window.JOIApp.setForgotPasswordField('email', this.value)"
                  onkeydown="if(event.key==='Enter') window.JOIApp.submitForgotPassword()"
                  autocomplete="email"
                  ${m.submitting ? 'disabled' : ''}
                />
              </div>
            </div>

            <div class="auth-btn-row" style="margin-top:18px;gap:10px;">
              <button type="button" class="auth-secondary-btn" onclick="window.JOIApp.closeForgotPassword()" ${m.submitting ? 'disabled' : ''}>
                Back to Sign In
              </button>
              <button type="button" class="auth-action-btn auth-action-btn-wide" onclick="window.JOIApp.submitForgotPassword()" ${m.submitting ? 'disabled' : ''}>
                ${m.submitting ? 'Sending...' : 'Email me!'}
              </button>
            </div>
          `}
        </div>
      </div>
    `;
  }

  function renderPasswordRecoveryView() {
    const rec = state.passwordRecovery;
    const newPwType = rec.showNewPassword ? 'text' : 'password';
    const confirmPwType = rec.showConfirmPassword ? 'text' : 'password';
    const backView = rec.redirectView && rec.redirectView !== 'password-recovery' ? rec.redirectView : 'landing';

    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <h1 class="auth-module-heading">Account Password Recovery</h1>

          <div class="auth-card">
            <div class="auth-card-title">Create New Password</div>

            ${rec.verifying ? `
              <p class="auth-reset-helper" style="text-align:center;padding:18px 0;">
                Verifying your password recovery link...
              </p>
            ` : !rec.valid ? `
              <div class="auth-status-banner auth-status-error" role="alert">
                <span>${escapeHtml(rec.error || 'This password reset link is invalid or has expired. Please request a new reset link.')}</span>
              </div>
              <div class="auth-btn-row" style="margin-top:18px;gap:10px;">
                <button type="button" class="auth-secondary-btn" onclick="window.JOIApp.navigate('${escapeHtml(backView)}')">
                  Back to Sign In
                </button>
                <button type="button" class="auth-action-btn auth-action-btn-wide" onclick="window.JOIApp.openForgotPassword('${escapeHtml(rec.email || '')}', '${escapeHtml(backView)}')">
                  Request New Reset Link
                </button>
              </div>
            ` : `
              ${rec.email ? `
                <div class="staff-verified-badge" style="margin-bottom:14px;">
                  <div>
                    <strong>Account Verified:</strong> ${escapeHtml(rec.email)}
                    ${rec.roleLabel ? `<span class="role-pill">${escapeHtml(rec.roleLabel)}</span>` : ''}
                  </div>
                </div>
              ` : ''}

              ${rec.error ? `
                <div class="auth-status-banner auth-status-error" role="alert">
                  <span>${escapeHtml(rec.error)}</span>
                </div>
              ` : ''}

              <div class="auth-field-group">
                <label class="auth-field-label" for="recovery-new-password-input">New Password:</label>
                <div class="auth-input-wrap">
                  <input
                    id="recovery-new-password-input"
                    type="${newPwType}"
                    class="auth-input"
                    value="${escapeHtml(rec.newPassword)}"
                    minlength="8"
                    placeholder="Minimum 8 characters"
                    oninput="window.JOIApp.setRecoveryField('newPassword', this.value)"
                    onkeydown="if(event.key==='Enter') window.JOIApp.submitPasswordRecovery()"
                    autocomplete="new-password"
                    ${rec.submitting ? 'disabled' : ''}
                  />
                  <button type="button" class="eye-toggle-btn" onclick="window.JOIApp.toggleRecoveryPassword('showNewPassword')" title="Toggle New Password Visibility">
                    ${renderEyeSvg(rec.showNewPassword)}
                  </button>
                </div>
              </div>

              <div class="auth-field-group">
                <label class="auth-field-label" for="recovery-confirm-password-input">Confirm New Password:</label>
                <div class="auth-input-wrap">
                  <input
                    id="recovery-confirm-password-input"
                    type="${confirmPwType}"
                    class="auth-input"
                    value="${escapeHtml(rec.confirmPassword)}"
                    minlength="8"
                    placeholder="Re-enter your new password"
                    oninput="window.JOIApp.setRecoveryField('confirmPassword', this.value)"
                    onkeydown="if(event.key==='Enter') window.JOIApp.submitPasswordRecovery()"
                    autocomplete="new-password"
                    ${rec.submitting ? 'disabled' : ''}
                  />
                  <button type="button" class="eye-toggle-btn" onclick="window.JOIApp.toggleRecoveryPassword('showConfirmPassword')" title="Toggle Confirm Password Visibility">
                    ${renderEyeSvg(rec.showConfirmPassword)}
                  </button>
                </div>
                <div class="auth-password-hint">Password must be at least 8 characters long.</div>
              </div>

              <div class="auth-btn-row" style="margin-top:18px;gap:10px;">
                <button type="button" class="auth-secondary-btn" onclick="window.JOIApp.navigate('${escapeHtml(backView)}')" ${rec.submitting ? 'disabled' : ''}>
                  Cancel
                </button>
                <button type="button" class="auth-action-btn auth-action-btn-wide" onclick="window.JOIApp.submitPasswordRecovery()" ${rec.submitting ? 'disabled' : ''}>
                  ${rec.submitting ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            `}
          </div>
        </div>
      </section>
    `;
  }

  function renderPasswordEyeIcon(visible) {
    if (visible) {
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94"/>
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/>
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>
        <line x1="1" y1="1" x2="23" y2="23"/>
      </svg>`;
    }
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>`;
  }

  function renderEyeSvg(isOpen) {
    if (isOpen) {
      return `<svg width="20" height="14" viewBox="0 0 24 16" fill="none" stroke="#111" stroke-width="1.8">
        <path d="M1 8C3.8 2.8 8 1 12 1C16 1 20.2 2.8 23 8C20.2 13.2 16 15 12 15C8 15 3.8 13.2 1 8Z"/>
        <circle cx="12" cy="8" r="3.5" fill="#111"/>
      </svg>`;
    }
    return `<svg width="20" height="14" viewBox="0 0 24 16" fill="none" stroke="#111" stroke-width="1.8">
      <path d="M1 8C3.8 2.8 8 1 12 1C16 1 20.2 2.8 23 8C20.2 13.2 16 15 12 15C8 15 3.8 13.2 1 8Z"/>
      <circle cx="12" cy="8" r="3.2"/>
    </svg>`;
  }

  // =========================================================================
  // VIEW 5: 5-PAGE DIGITAL APPLICANT INTAKE WIZARD + MANDATORY DOCUMENTS & REVIEW (FR-001, FR-002, NFR-006, NFR-007)
  // =========================================================================
  function renderApplicantIntakeWizard() {
    const d = state.intakeDraft;
    const step = d.step || 1;
    const errs = state.intakeErrors || {};
    const fieldCls = (key) => `form-field${errs[key] ? ' has-error' : ''}`;
    const errMsg = (key) => `<div class="field-error-msg" role="alert" ${errs[key] ? '' : 'hidden'}>${escapeHtml(errs[key] || '')}</div>`;
    const reqStar = '<span class="required-asterisk" aria-hidden="true">*</span>';
    const optTag = '<span class="optional-tag">(Optional)</span>';
    const steps = [
      { num: 1, label: '1. Personal Details' },
      { num: 2, label: '2. Educational Background' },
      { num: 3, label: '3. Family Information' },
      { num: 4, label: '4. Admission Documents' },
      { num: 5, label: '5. Review & Confirm' }
    ];

    let stepBody = '';
    if (step === 1) {
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 1 of 5 — Personal Details &amp; Degree Selection:</strong>
            Enter your legal name and contact information as they appear on your PSA Birth Certificate.
          </div>
          <span class="badge badge-info"></span>
        </div>

        <div class="form-grid">
          <div class="${fieldCls('personal.applicantType')}">
            <label for="intake-applicant-type">Applicant Classification ${reqStar}</label>
            <select id="intake-applicant-type" data-intake-field="personal.applicantType" required aria-required="true" aria-invalid="${errs['personal.applicantType'] ? 'true' : 'false'}" autocomplete="off" onchange="window.JOIApp.updateDraft('personal','applicantType',this.value)">
              <option value="" ${!d.personal.applicantType ? 'selected' : ''}>Select classification</option>
              <option value="New Applicant" ${d.personal.applicantType === 'New Applicant' ? 'selected' : ''}>New Applicant (Freshman)</option>
              <option value="Transferee" ${d.personal.applicantType === 'Transferee' ? 'selected' : ''}>Transferee Applicant</option>
            </select>
            ${errMsg('personal.applicantType')}
          </div>
          <div class="${fieldCls('courseId')}">
            <label for="intake-course-id">Degree Program Applying For ${reqStar}</label>
            <select id="intake-course-id" data-intake-field="courseId" required aria-required="true" aria-invalid="${errs['courseId'] ? 'true' : 'false'}" autocomplete="off" onchange="window.JOIApp.updateDraftRoot('courseId', this.value ? Number(this.value) : '')">
              <option value="" ${!d.courseId ? 'selected' : ''}>Select a degree program</option>
              ${(function () {
                const courses = (state.publicCourses && state.publicCourses.length > 0) ? state.publicCourses : (window.JOI_FALLBACK_COURSES || []);
                const allowedCodes = [
                  'BSCOE', 'BSCS', 'BSIT', 'BSIE', 'BSARCH',
                  'BSBA-FM', 'BSA', 'BSBA-MM', 'BSHM',
                  'BSN', 'BSMT', 'BSPHARM', 'BSPSYCH',
                  'BSCRIM', 'AB-COMM'
                ];
                const groupedCourses = [
                  ['Tech & Engineering', ['BSCOE', 'BSCS', 'BSIT', 'BSIE', 'BSARCH']],
                  ['Business & Management', ['BSBA-FM', 'BSA', 'BSBA-MM', 'BSHM']],
                  ['Allied Health & Sciences', ['BSN', 'BSMT', 'BSPHARM', 'BSPSYCH']],
                  ['Arts, Public Safety & Education', ['BSCRIM', 'AB-COMM']]
                ];
                const byCode = new Map(
                  courses
                    .filter((c) => allowedCodes.includes(c.strCourseCode))
                    .map((c) => [c.strCourseCode, c])
                );
                return groupedCourses.map(([groupName, codes]) => {
                  const options = codes.map((code) => {
                    const c = byCode.get(code);
                    if (!c) return '';
                    const id = c.lngCourseID !== undefined ? c.lngCourseID : c[0];
                    const desc = c.strCourseDescription !== undefined ? c.strCourseDescription : c[2];
                    return `<option value="${id}" ${d.courseId && Number(d.courseId) === Number(id) ? 'selected' : ''}>${escapeHtml(code)} — ${escapeHtml(desc)}</option>`;
                  }).join('');
                  return options ? `<optgroup label="${escapeHtml(groupName)}">${options}</optgroup>` : '';
                }).join('');
              })()}
            </select>
            ${errMsg('courseId')}
          </div>
          <div class="${fieldCls('personal.title')}">
            <label for="intake-title">Title ${reqStar}</label>
            <select id="intake-title" data-intake-field="personal.title" required aria-required="true" aria-invalid="${errs['personal.title'] ? 'true' : 'false'}" autocomplete="off" onchange="window.JOIApp.updateDraft('personal','title',this.value)">
              <option value="" ${!d.personal.title ? 'selected' : ''}>Select title</option>
              <option value="Mr." ${d.personal.title === 'Mr.' ? 'selected' : ''}>Mr.</option>
              <option value="Ms." ${d.personal.title === 'Ms.' ? 'selected' : ''}>Ms.</option>
              <option value="Mx." ${d.personal.title === 'Mx.' ? 'selected' : ''}>Mx.</option>
            </select>
            ${errMsg('personal.title')}
          </div>
        </div>

        <div class="form-grid">
          <div class="${fieldCls('personal.firstName')}">
            <label for="intake-first-name">First Name ${reqStar}</label>
            <input id="intake-first-name" type="text" class="name-only" data-intake-field="personal.firstName" data-section="personal" data-key="firstName" required aria-required="true" aria-invalid="${errs['personal.firstName'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.firstName)}" placeholder="e.g. Maria Clara" />
            ${errMsg('personal.firstName')}
          </div>
          <div class="${fieldCls('personal.middleName')}">
            <label for="intake-middle-name">Middle Name ${optTag}</label>
            <input id="intake-middle-name" type="text" class="name-only" data-intake-field="personal.middleName" data-section="personal" data-key="middleName" aria-invalid="${errs['personal.middleName'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.middleName)}" placeholder="e.g. Santos" />
            ${errMsg('personal.middleName')}
          </div>
          <div class="${fieldCls('personal.lastName')}">
            <label for="intake-last-name">Last Name ${reqStar}</label>
            <input id="intake-last-name" type="text" class="name-only" data-intake-field="personal.lastName" data-section="personal" data-key="lastName" required aria-required="true" aria-invalid="${errs['personal.lastName'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.lastName)}" placeholder="e.g. Reyes" />
            ${errMsg('personal.lastName')}
          </div>
          <div class="${fieldCls('personal.dob')}">
            <label for="intake-dob">Date of Birth ${reqStar}</label>
            <input id="intake-dob" type="date" data-intake-field="personal.dob" required aria-required="true" aria-invalid="${errs['personal.dob'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.dob)}" oninput="window.JOIApp.updateDraft('personal','dob',this.value)" />
            ${errMsg('personal.dob')}
          </div>
          <div class="${fieldCls('personal.sex')}">
            <label for="intake-sex">Sex ${reqStar}</label>
            <select id="intake-sex" data-intake-field="personal.sex" required aria-required="true" aria-invalid="${errs['personal.sex'] ? 'true' : 'false'}" autocomplete="off" onchange="window.JOIApp.updateDraft('personal','sex',this.value)">
              <option value="" ${!d.personal.sex ? 'selected' : ''}>Select sex</option>
              <option value="Male" ${d.personal.sex === 'Male' ? 'selected' : ''}>Male</option>
              <option value="Female" ${d.personal.sex === 'Female' ? 'selected' : ''}>Female</option>
            </select>
            ${errMsg('personal.sex')}
          </div>
        </div>

        <div class="form-grid">
          <div class="${fieldCls('personal.email')}">
            <label for="intake-email">Email Address ${reqStar}</label>
            <input id="intake-email" type="email" data-intake-field="personal.email" required aria-required="true" aria-invalid="${errs['personal.email'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.email)}" placeholder="applicant@email.com" oninput="window.JOIApp.updateDraft('personal','email',this.value)" />
            ${errMsg('personal.email')}
          </div>
          <div class="${fieldCls('personal.telephone')}">
            <label for="intake-telephone">Mobile Telephone ${reqStar}</label>
            <input id="intake-telephone" type="tel" inputmode="numeric" maxlength="11" pattern="09[0-9]{9}" class="tel-only" data-intake-field="personal.telephone" data-section="personal" data-key="telephone" required aria-required="true" aria-invalid="${errs['personal.telephone'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.telephone)}" placeholder="e.g. 09175550192" />
            ${errMsg('personal.telephone')}
          </div>
          <div class="${fieldCls('personal.altTelephone')}">
            <label for="intake-alt-telephone">Alternate Telephone ${optTag}</label>
            <input id="intake-alt-telephone" type="tel" inputmode="numeric" maxlength="11" class="tel-only" data-intake-field="personal.altTelephone" data-section="personal" data-key="altTelephone" aria-invalid="${errs['personal.altTelephone'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.altTelephone)}" placeholder="e.g. 0288124400" />
            ${errMsg('personal.altTelephone')}
          </div>
        </div>

        <div class="form-grid">
          <div class="${fieldCls('personal.address1')}">
            <label for="intake-address1">Street Address 1 ${reqStar}</label>
            <input id="intake-address1" type="text" class="address-only" data-intake-field="personal.address1" data-section="personal" data-key="address1" required aria-required="true" aria-invalid="${errs['personal.address1'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.address1)}" />
            ${errMsg('personal.address1')}
          </div>
          <div class="${fieldCls('personal.address2')}">
            <label for="intake-address2">Village / Barangay ${reqStar}</label>
            <input id="intake-address2" type="text" class="address-only" data-intake-field="personal.address2" data-section="personal" data-key="address2" required aria-required="true" aria-invalid="${errs['personal.address2'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.address2)}" />
            ${errMsg('personal.address2')}
          </div>
          <div class="${fieldCls('personal.city')}">
            <label for="intake-city">City ${reqStar}</label>
            <input id="intake-city" type="text" class="name-only" data-intake-field="personal.city" data-section="personal" data-key="city" required aria-required="true" aria-invalid="${errs['personal.city'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.city)}" />
            ${errMsg('personal.city')}
          </div>
          <div class="${fieldCls('personal.postCode')}">
            <label for="intake-postcode">Postal Code ${reqStar}</label>
            <input id="intake-postcode" type="text" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" class="postal-only" data-intake-field="personal.postCode" data-section="personal" data-key="postCode" required aria-required="true" aria-invalid="${errs['personal.postCode'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.personal.postCode)}" placeholder="e.g. 1209" />
            ${errMsg('personal.postCode')}
          </div>
        </div>
      `;
    } else if (step === 2) {
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 2 of 5 — Educational Background:</strong>
            Provide your Senior High School (or previous college for transferees) academic credentials for Registrar evaluation.
          </div>
        </div>
        <div class="form-grid">
          <div class="${fieldCls('education.highSchool')}">
            <label for="intake-highschool">Senior High School / Last School Attended ${reqStar}</label>
            <input id="intake-highschool" type="text" data-intake-field="education.highSchool" required aria-required="true" aria-invalid="${errs['education.highSchool'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.education.highSchool)}" placeholder="e.g. Makati Science High School" oninput="this.value=this.value.replace(/[^a-zA-ZÀ-ÿ -]/g,'');window.JOIApp.updateDraft('education','highSchool',this.value)" />
            ${errMsg('education.highSchool')}
          </div>
          <div class="${fieldCls('education.lrn')}">
            <label for="intake-lrn">Learner Reference Number (LRN) ${reqStar}</label>
            <input id="intake-lrn" type="text" class="lrn-only" data-intake-field="education.lrn" data-section="education" data-key="lrn" required aria-required="true" aria-invalid="${errs['education.lrn'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.education.lrn)}" placeholder="12-digit DepEd LRN" />
            ${errMsg('education.lrn')}
          </div>
          <div class="${fieldCls('education.strand')}">
            <label for="intake-strand">SHS Academic Track / Strand ${reqStar}</label>
            <select id="intake-strand" data-intake-field="education.strand" required aria-required="true" aria-invalid="${errs['education.strand'] ? 'true' : 'false'}" autocomplete="off" onchange="window.JOIApp.updateDraft('education','strand',this.value)">
              <option value="" ${d.education.strand ? '' : 'selected'}>Select an academic track</option>
              <option value="STEM" ${d.education.strand.includes('STEM') ? 'selected' : ''}>STEM (Science, Technology, Engineering &amp; Math)</option>
              <option value="ABM" ${d.education.strand.includes('ABM') ? 'selected' : ''}>ABM (Accountancy, Business &amp; Management)</option>
              <option value="HUMSS" ${d.education.strand.includes('HUMSS') ? 'selected' : ''}>HUMSS</option>
              <option value="ICT / TVL" ${d.education.strand.includes('ICT') ? 'selected' : ''}>TVL - Information &amp; Communications Technology</option>
            </select>
            ${errMsg('education.strand')}
          </div>
        </div>
        <div class="form-grid">
          <div class="${fieldCls('education.gradYear')}">
            <label for="intake-grad-year">Year Graduated ${reqStar}</label>
            <input id="intake-grad-year" type="number" min="1950" max="${new Date().getFullYear()}" data-intake-field="education.gradYear" required aria-required="true" aria-invalid="${errs['education.gradYear'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.education.gradYear)}" oninput="window.JOIApp.updateDraft('education','gradYear',this.value)" />
            ${errMsg('education.gradYear')}
          </div>
          <div class="${fieldCls('education.gwa')}">
            <label for="intake-gwa">General Weighted Average (GWA %) ${reqStar}</label>
            <input id="intake-gwa" type="text" data-intake-field="education.gwa" required aria-required="true" aria-invalid="${errs['education.gwa'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.education.gwa)}" oninput="this.value=this.value.replace(/[^0-9.]/g,'');window.JOIApp.updateDraft('education','gwa',this.value)" />
            ${errMsg('education.gwa')}
          </div>
          <div class="form-field">
            <label for="intake-honors">Academic Honors / Distinction ${optTag}</label>
            <input id="intake-honors" type="text" autocomplete="off" value="${escapeHtml(d.education.honors)}" oninput="window.JOIApp.updateDraft('education','honors',this.value)" />
          </div>
        </div>
      `;
    } else if (step === 3) {
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 3 of 5 — Family Information &amp; Emergency Guardian:</strong>
            Provide family details, household income, and a primary emergency contact.
          </div>
        </div>
        <div class="form-grid">
          <div class="${fieldCls('family.fatherName')}">
            <label for="intake-father-name">Father's Full Name ${reqStar}</label>
            <input id="intake-father-name" type="text" class="name-only" data-intake-field="family.fatherName" data-section="family" data-key="fatherName" required aria-required="true" aria-invalid="${errs['family.fatherName'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.fatherName)}" placeholder="e.g. Roberto Reyes" />
            ${errMsg('family.fatherName')}
          </div>
          <div class="${fieldCls('family.fatherOccupation')}">
            <label for="intake-father-occ">Father's Occupation ${reqStar}</label>
            <input id="intake-father-occ" type="text" class="name-only" data-intake-field="family.fatherOccupation" data-section="family" data-key="fatherOccupation" required aria-required="true" aria-invalid="${errs['family.fatherOccupation'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.fatherOccupation)}" placeholder="e.g. Mechanical Engineer" />
            ${errMsg('family.fatherOccupation')}
          </div>
          <div class="${fieldCls('family.motherName')}">
            <label for="intake-mother-name">Mother's Full Name ${reqStar}</label>
            <input id="intake-mother-name" type="text" class="name-only" data-intake-field="family.motherName" data-section="family" data-key="motherName" required aria-required="true" aria-invalid="${errs['family.motherName'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.motherName)}" placeholder="e.g. Teresa Santos-Reyes" />
            ${errMsg('family.motherName')}
          </div>
          <div class="${fieldCls('family.motherOccupation')}">
            <label for="intake-mother-occ">Mother's Occupation ${reqStar}</label>
            <input id="intake-mother-occ" type="text" class="name-only" data-intake-field="family.motherOccupation" data-section="family" data-key="motherOccupation" required aria-required="true" aria-invalid="${errs['family.motherOccupation'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.motherOccupation)}" placeholder="e.g. Certified Public Accountant" />
            ${errMsg('family.motherOccupation')}
          </div>
        </div>
        <div class="form-grid">
          <div class="${fieldCls('family.emergencyContactName')}">
            <label for="intake-emerg-name">Primary Emergency Contact Name ${reqStar}</label>
            <input id="intake-emerg-name" type="text" class="name-only" data-intake-field="family.emergencyContactName" data-section="family" data-key="emergencyContactName" required aria-required="true" aria-invalid="${errs['family.emergencyContactName'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.emergencyContactName)}" />
            ${errMsg('family.emergencyContactName')}
          </div>
          <div class="${fieldCls('family.emergencyContactRelation')}">
            <label for="intake-emerg-rel">Relationship ${reqStar}</label>
            <input id="intake-emerg-rel" type="text" data-intake-field="family.emergencyContactRelation" required aria-required="true" aria-invalid="${errs['family.emergencyContactRelation'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.emergencyContactRelation)}" placeholder="e.g. Parent / Guardian" oninput="window.JOIApp.updateDraft('family','emergencyContactRelation',this.value)" />
            ${errMsg('family.emergencyContactRelation')}
          </div>
          <div class="${fieldCls('family.emergencyContactPhone')}">
            <label for="intake-emerg-phone">Primary Emergency Contact Number ${reqStar}</label>
            <input id="intake-emerg-phone" type="tel" inputmode="numeric" maxlength="11" class="tel-only" data-intake-field="family.emergencyContactPhone" data-section="family" data-key="emergencyContactPhone" required aria-required="true" aria-invalid="${errs['family.emergencyContactPhone'] ? 'true' : 'false'}" autocomplete="off" value="${escapeHtml(d.family.emergencyContactPhone)}" placeholder="e.g. 09178880144" />
            ${errMsg('family.emergencyContactPhone')}
          </div>
          <div class="${fieldCls('family.annualIncome')}">
            <label for="intake-annual-income">Household Annual Income Bracket ${reqStar}</label>
            <select id="intake-annual-income" data-intake-field="family.annualIncome" required aria-required="true" aria-invalid="${errs['family.annualIncome'] ? 'true' : 'false'}" autocomplete="off" onchange="window.JOIApp.updateDraft('family','annualIncome',this.value)">
              <option value="" ${!d.family.annualIncome ? 'selected' : ''}>Select an income bracket</option>
              ${['Below PHP 300,000', 'PHP 300,000 - PHP 600,000', 'PHP 600,000 - PHP 900,000', 'Above PHP 900,000'].map((bracket) => `<option value="${bracket}" ${d.family.annualIncome === bracket ? 'selected' : ''}>${bracket}</option>`).join('')}
            </select>
            ${errMsg('family.annualIncome')}
          </div>
        </div>
      `;
    } else if (step === 4) {
      const docErrors = state.applicationDocumentErrors || {};
      const hasDocErrors = Object.keys(docErrors).length > 0;
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 4 of 5 — Admission Documents:</strong>
            All three admission documents are required before proceeding to Review &amp; Confirm. Accepted formats: PDF, PNG, or JPG (max 20 MB each).
          </div>
        </div>

        <div id="application-docs-error-summary" class="alert-banner alert-danger" role="alert" ${hasDocErrors ? '' : 'hidden'}>
          <div>
            <strong>Required Documents Incomplete:</strong>
            Please attach valid PDF, PNG, or JPG files for all three required admission documents below before proceeding to Step 5 (Review &amp; Confirm).
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header"><h3>Admission Documents (Required)</h3></div>
          <div class="panel-body">
            <p style="margin-top:0;margin-bottom:14px;font-size:13px;color:#475569;">Accepted formats: PDF, PNG, or JPG (max 20 MB each).</p>
            <div class="form-grid">
              ${ADMISSION_DOCUMENTS.map(({ category, label }) => {
                const attachedFile = state.applicationDocuments[category];
                const errorMessage = docErrors[category] || '';
                return `
                  <div class="form-field ${errorMessage ? 'has-error' : ''}">
                    <label for="application-doc-file-${category}">
                      ${escapeHtml(label)} <span class="required-asterisk" aria-hidden="true">*</span>
                    </label>
                    <input id="application-doc-file-${category}" type="file" accept="${ADMISSION_DOC_ACCEPT}" required
                      aria-required="true"
                      aria-invalid="${errorMessage ? 'true' : 'false'}"
                      aria-describedby="application-doc-name-${category} application-doc-error-${category}"
                      data-filename-target="application-doc-name-${category}"
                      data-error-target="application-doc-error-${category}"
                      onchange="window.JOIApp.selectApplicationDocument('${category}', this)" />
                    <small id="application-doc-name-${category}" class="doc-file-status ${attachedFile ? 'is-attached' : ''}">
                      ${attachedFile ? `Attached: ${escapeHtml(attachedFile.name)}` : 'No file selected'}
                    </small>
                    <div id="application-doc-error-${category}" class="field-error-msg" role="alert" ${errorMessage ? '' : 'hidden'}>
                      ${escapeHtml(errorMessage)}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    } else if (step === 5) {
      const courseList = (state.publicCourses && state.publicCourses.length > 0) ? state.publicCourses : (window.JOI_FALLBACK_COURSES || []);
      const selectedCourse = courseList.find((c) => Number(c.lngCourseID) === Number(d.courseId)) || { strCourseCode: 'BSCOE', strCourseDescription: 'BS Computer Engineering' };
      const docErrors = state.applicationDocumentErrors || {};
      const missingDocs = ADMISSION_DOCUMENTS.filter(({ category }) => !state.applicationDocuments[category] || docErrors[category]);
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 5 of 5 — Review &amp; Confirm:</strong>
            Verify your personal, academic, family information, and uploaded admission documents before final submission.
          </div>
        </div>

        ${missingDocs.length > 0 ? `
          <div class="alert-banner alert-danger" role="alert">
            <div>
              <strong>Missing Required Admission Documents:</strong>
              ${escapeHtml(missingDocs.map((doc) => doc.label).join(', '))}. Please return to Step 4 to upload valid PDF, PNG, or JPG files before submitting.
            </div>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.setWizardStep(4)">Go to Step 4</button>
          </div>
        ` : ''}

        <div class="review-summary-stack" role="region" aria-label="Application Review Summary">
          <div class="review-section-card">
            <div class="review-section-head">
              <h4>1. Selected Degree Program &amp; Classification</h4>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.setWizardStep(1)">Edit</button>
            </div>
            <div class="review-kv-grid">
              <div class="review-kv-item">
                <span class="review-kv-label">Applicant Classification</span>
                <span class="review-kv-val">${escapeHtml(d.personal.applicantType || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Selected Degree Program</span>
                <span class="review-kv-val">${escapeHtml(selectedCourse.strCourseCode)} &mdash; ${escapeHtml(selectedCourse.strCourseDescription)}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Portal Credentials</span>
                <span class="review-kv-val" style="color:var(--joi-navy);">Auto-generated upon submission (editable after email verification)</span>
              </div>
            </div>
          </div>

          <div class="review-section-card">
            <div class="review-section-head">
              <h4>2. Personal Details &amp; Contact Information</h4>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.setWizardStep(1)">Edit</button>
            </div>
            <div class="review-kv-grid">
              <div class="review-kv-item">
                <span class="review-kv-label">Full Legal Name</span>
                <span class="review-kv-val">${escapeHtml([d.personal.title, d.personal.firstName, d.personal.middleName, d.personal.lastName].filter(Boolean).join(' ') || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Sex</span>
                <span class="review-kv-val">${escapeHtml(d.personal.sex || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Date of Birth</span>
                <span class="review-kv-val">${escapeHtml(d.personal.dob || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Email Address</span>
                <span class="review-kv-val">${escapeHtml(d.personal.email || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Mobile Telephone</span>
                <span class="review-kv-val">${escapeHtml(d.personal.telephone || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Alternate Telephone</span>
                <span class="review-kv-val">${escapeHtml(d.personal.altTelephone || 'None provided')}</span>
              </div>
              <div class="review-kv-item" style="grid-column: 1 / -1;">
                <span class="review-kv-label">Residential Address</span>
                <span class="review-kv-val">${escapeHtml([d.personal.address1, d.personal.address2, d.personal.city, d.personal.postCode].filter(Boolean).join(', ') || 'Not specified')}</span>
              </div>
            </div>
          </div>

          <div class="review-section-card">
            <div class="review-section-head">
              <h4>3. Educational Background</h4>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.setWizardStep(2)">Edit</button>
            </div>
            <div class="review-kv-grid">
              <div class="review-kv-item">
                <span class="review-kv-label">Senior High School / Last School</span>
                <span class="review-kv-val">${escapeHtml(d.education.highSchool || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Learner Reference Number (LRN)</span>
                <span class="review-kv-val">${escapeHtml(d.education.lrn || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Academic Track / Strand</span>
                <span class="review-kv-val">${escapeHtml(d.education.strand || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Year Graduated</span>
                <span class="review-kv-val">${escapeHtml(d.education.gradYear || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">General Weighted Average (GWA %)</span>
                <span class="review-kv-val">${escapeHtml(d.education.gwa || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Academic Honors / Distinction</span>
                <span class="review-kv-val">${escapeHtml(d.education.honors || 'None')}</span>
              </div>
            </div>
          </div>

          <div class="review-section-card">
            <div class="review-section-head">
              <h4>4. Family Information &amp; Emergency Guardian</h4>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.setWizardStep(3)">Edit</button>
            </div>
            <div class="review-kv-grid">
              <div class="review-kv-item">
                <span class="review-kv-label">Father's Name &amp; Occupation</span>
                <span class="review-kv-val">${escapeHtml(d.family.fatherName || 'Not specified')} (${escapeHtml(d.family.fatherOccupation || 'N/A')})</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Mother's Name &amp; Occupation</span>
                <span class="review-kv-val">${escapeHtml(d.family.motherName || 'Not specified')} (${escapeHtml(d.family.motherOccupation || 'N/A')})</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Household Annual Income Bracket</span>
                <span class="review-kv-val">${escapeHtml(d.family.annualIncome || 'Not specified')}</span>
              </div>
              <div class="review-kv-item">
                <span class="review-kv-label">Primary Emergency Contact</span>
                <span class="review-kv-val">${escapeHtml(d.family.emergencyContactName || 'Not specified')} (${escapeHtml(d.family.emergencyContactRelation || 'Guardian')}) &mdash; ${escapeHtml(d.family.emergencyContactPhone || 'N/A')}</span>
              </div>
            </div>
          </div>

          <div class="review-section-card">
            <div class="review-section-head">
              <h4>5. Uploaded Admission Documents</h4>
              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.setWizardStep(4)">Edit</button>
            </div>
            <div class="review-docs-list">
              ${ADMISSION_DOCUMENTS.map(({ category, label }) => {
                const file = state.applicationDocuments[category];
                return `
                  <div class="review-doc-item ${file ? '' : 'is-missing'}">
                    <div class="review-doc-label">${escapeHtml(label)}</div>
                    <div class="review-doc-filename">${file ? escapeHtml(file.name) : 'Missing required file'}</div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <label style="display:flex;align-items:center;gap:10px;margin-top:16px;font-size:13.5px;font-weight:600;cursor:pointer;">
          <input type="checkbox" ${d.confirmedReview ? 'checked' : ''} onchange="window.JOIApp.updateDraftRoot('confirmedReview', this.checked)" style="width:18px;height:18px;" />
          I certify that all personal, academic, family information, and uploaded admission documents provided are true and accurate.
        </label>
      `;
    }

    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <div class="wizard-container">
            <div class="wizard-header">
              <div>
                <h2>Jewel of Intellect Academy — Student Application</h2>
                <p>121 H.V. Dela Costa Street, Salcedo Village, Barangay Bel-Air, Makati City &bull; AY 2026–2027</p>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${state.intakeSavedAt ? `<span class="badge badge-success" title="Saved in browser">Draft Saved ${escapeHtml(new Date(state.intakeSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</span>` : ''}
                <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.navigate('applicants-auth')">Back to Login</button>
              </div>
            </div>

            <div class="wizard-steps-bar">
              ${steps.map((s) => `
                <div class="wizard-step-item ${step === s.num ? 'active' : (step > s.num ? 'completed' : '')}" onclick="window.JOIApp.setWizardStep(${s.num})">
                  ${s.label}
                </div>
              `).join('')}
            </div>

            <form id="applicant-intake-form" class="wizard-body" autocomplete="off" novalidate onsubmit="return false;">
              ${Object.keys(errs).length > 0 ? `
                <div class="alert-banner alert-danger" role="alert" style="margin-bottom:14px;">
                  <div>
                    <strong>Missing or Invalid Required Fields:</strong>
                    ${escapeHtml(getIntakeMissingFieldLabels(errs).join(', '))}.
                  </div>
                </div>
              ` : ''}
              ${stepBody}
            </form>

            <div class="wizard-footer">
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${step > 1 ? `<button type="button" class="btn btn-outline" onclick="window.JOIApp.setWizardStep(${step - 1})">&larr; Previous Page</button>` : ''}
                <button type="button" class="btn btn-outline" onclick="window.JOIApp.saveIntakeApplication()">Save Application</button>
              </div>
              <div style="display:flex;gap:10px;">
                ${step < 5
                  ? `<button type="button" class="btn btn-primary" onclick="window.JOIApp.setWizardStep(${step + 1})">Next Page &rarr;</button>`
                  : `<button type="button" class="btn btn-gold" onclick="window.JOIApp.submitApplicantIntake()">Confirm &amp; Submit Application</button>`
                }
              </div>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderApplicantStatus() {
    const data = state.applicantStatus;
    if (!data) {
      return `<div style="padding:40px;color:#fff;text-align:center;">
        <h2>Application Submitted</h2>
        <p>Application ${escapeHtml(state.currentUser?.applicationReference || '')} was submitted, but its latest status could not be loaded.</p>
        <button class="btn btn-primary" onclick="window.JOIApp.refreshApplicantStatus()">Retry</button>
        <button class="btn btn-outline" onclick="window.JOIApp.logout()">Sign Out</button>
      </div>`;
    }
    const application = data.application;
    const student = data.student;
    const education = student.jsonEducationalBg || {};
    const family = student.jsonFamilyInfo || {};
    const corrections = Array.isArray(application.jsonCorrectionRequirements)
      ? application.jsonCorrectionRequirements
      : [];
    const latestDocuments = new Map();
    for (const document of data.documents || []) {
      const current = latestDocuments.get(document.strDocumentCategory);
      if (!current || Number(document.intSubmissionVersion || 0) > Number(current.intSubmissionVersion || 0)) {
        latestDocuments.set(document.strDocumentCategory, document);
      }
    }
    const canSubmitDocuments = ['Pending', 'Correction Required'].includes(application.strAdmissionStatus);
    const statusClass = application.strAdmissionStatus === 'Approved'
      ? 'badge-success'
      : (application.strAdmissionStatus === 'Rejected' ? 'badge-danger' : 'badge-warning');

    const formatReadableDateTime = (iso) => {
      if (!iso) return 'Not available';
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) return String(iso);
      const dateStr = parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = parsed.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
      return `${dateStr} • ${timeStr}`;
    };

    const formatReadableDate = (raw) => {
      if (!raw) return 'Not specified';
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) return String(raw);
      return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    const cleanVal = (val, fallback = 'Not specified') => {
      const s = String(val ?? '').trim();
      return s || fallback;
    };

    const fullApplicantName = [student.strTitle, student.strFirstName, student.strMiddleName, student.strLastName]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' ') || 'Not specified';

    const addressLine = [
      student.strAddress1,
      student.strAddress2,
      [student.strCity, student.strPostCode].map((v) => String(v || '').trim()).filter(Boolean).join(' ')
    ].map((v) => String(v || '').trim()).filter(Boolean).join(', ') || 'Not provided';

    const intendedProgram = [student.strCourseCode, student.strCourseDescription]
      .map((v) => String(v || '').trim())
      .filter(Boolean)
      .join(' — ') || 'Not specified';

    const lastSchoolTrack = [education.highSchool, education.strand]
      .map((v) => String(v || '').trim())
      .filter(Boolean)
      .join(' / ') || 'Not provided';

    const gradGwaLrn = [
      education.gradYear ? `Year ${String(education.gradYear).trim()}` : '',
      education.gwa ? `GWA ${String(education.gwa).trim()}` : '',
      education.lrn ? `LRN ${String(education.lrn).trim()}` : ''
    ].filter(Boolean).join(' • ') || 'Not provided';

    const formatParentLine = (name, occupation) => {
      const n = String(name || '').trim();
      const o = String(occupation || '').trim();
      if (!n && !o) return 'Not provided';
      if (n && o) return `${n} — ${o}`;
      return n || o;
    };

    const formatEmergencyContact = (name, relation, phone) => {
      const n = String(name || '').trim();
      const r = String(relation || '').trim();
      const p = String(phone || '').trim();
      if (!n && !r && !p) return 'Not provided';
      const left = [n, r ? `(${r})` : ''].filter(Boolean).join(' ');
      if (left && p) return `${left} — ${p}`;
      return left || p;
    };

    const decisionTimestamp = formatReadableDateTime(application.dtmReviewed || application.dtmSubmitted);

    return `
      <div class="portal-shell">
        <div class="portal-topbar">
          <div class="portal-brand">
            <img src="/assets/crest.png" alt="JOI Crest" />
            <div><h1>Application Status</h1><p>${escapeHtml(student.strFirstName)} ${escapeHtml(student.strLastName)} &bull; Applicant Access</p></div>
          </div>
          <div class="portal-user-controls">
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.refreshApplicantStatus()">Refresh</button>
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.logout()">Sign Out</button>
          </div>
        </div>
        <div class="portal-container">
          <div class="app-kpi-grid">
            <div class="kpi-card app-kpi-card app-kpi-ref">
              <div class="kpi-label">Application Reference</div>
              <div class="kpi-value app-kpi-code">${escapeHtml(application.strApplicationReference || '—')}</div>
              <div class="kpi-sub">Keep this reference for inquiries</div>
            </div>
            <div class="kpi-card app-kpi-card app-kpi-decision">
              <div class="kpi-label">Application Decision</div>
              <div class="kpi-value"><span class="badge ${statusClass}">${escapeHtml(application.strAdmissionStatus || 'Pending')}</span></div>
              <div class="kpi-sub">${escapeHtml(decisionTimestamp)}</div>
            </div>
            <div class="kpi-card app-kpi-card app-kpi-lifecycle">
              <div class="kpi-label">Student Lifecycle</div>
              <div class="kpi-value app-kpi-code">${escapeHtml(student.strLifecycleStatus || 'Pending Application')}</div>
              <div class="kpi-sub"><code>${escapeHtml(student.strStudentNo || '—')}</code></div>
            </div>
          </div>

          <div class="panel-card app-cred-summary-card">
            <div class="panel-header">
              <h3>Portal Credentials Summary</h3>
              <span class="badge ${application.hasCustomPassword ? 'badge-success' : 'badge-warning'}">${application.hasCustomPassword ? 'Custom Password Set' : 'Temporary Password Active'}</span>
            </div>
            <div class="panel-body">
              <div class="app-cred-grid">
                <div class="app-cred-item">
                  <span class="app-cred-label">Official Student ID</span>
                  <div class="app-cred-val">
                    <code>${escapeHtml(student.strStudentNo || '—')}</code>
                    <span class="app-cred-hint">(Primary Login ID)</span>
                  </div>
                </div>
                <div class="app-cred-item">
                  <span class="app-cred-label">System-Generated Username</span>
                  <div class="app-cred-val">
                    <code>${escapeHtml(student.strUsername || '—')}</code>
                    <span class="app-cred-hint">(Also accepted for Login)</span>
                  </div>
                </div>
                <div class="app-cred-item">
                  <span class="app-cred-label">Temporary Password</span>
                  <div class="app-cred-val">
                    ${application.temporaryPassword ? `
                      <code id="applicant-temp-pw-display" class="app-temp-pw-code">${escapeHtml(state.showApplicantTempPassword ? application.temporaryPassword : '••••••••••••')}</code>
                      <button type="button" class="pw-toggle-inline-btn" aria-label="Toggle temporary password visibility" title="${state.showApplicantTempPassword ? 'Hide' : 'Show'} Temporary Password" onclick="window.JOIApp.toggleApplicantTempPassword()">
                        ${renderPasswordEyeIcon(state.showApplicantTempPassword)}
                      </button>
                    ` : `
                      <span class="badge badge-success">Custom Password Set</span>
                    `}
                  </div>
                </div>
              </div>
            </div>
          </div>

          ${application.emailVerified ? `
            <div class="alert-banner alert-info app-status-banner">
              <div>
                <strong>Email Verified:</strong>
                Your email address (<code>${escapeHtml(student['hypE-mailAddress'] || '')}</code>) is verified. Your application is being reviewed by the Registrar's Office.
              </div>
              <span class="badge badge-success">Verified</span>
            </div>
            <div class="panel-card" style="margin-bottom:18px;border:1px solid #cbd5e1;">
              <div class="panel-header">
                <h3>Customize Portal Username &amp; Password</h3>
                <span class="badge badge-success">Unlocked (Email Verified)</span>
              </div>
              <div class="panel-body">
                <p style="margin-top:0;font-size:13px;color:#475569;">
                  Your email is verified! You may customize your portal username (currently <code>${escapeHtml(student.strUsername || '—')}</code>) and set your own password below. Both your Student ID and Username are accepted for sign-in.
                </p>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="verified-new-username">Portal Username</label>
                    <input id="verified-new-username" type="text" value="${escapeHtml(student.strUsername || '')}" placeholder="3–32 chars (letters, numbers, ., _, -)" autocomplete="username" />
                  </div>
                  <div class="form-field">
                    <label for="verified-new-password">New Password (leave blank to keep current)</label>
                    <div class="pw-toggle-wrap">
                      <input id="verified-new-password" type="password" placeholder="Minimum 8 characters" autocomplete="new-password" />
                      <button type="button" class="pw-toggle-btn" aria-label="Toggle password visibility" aria-pressed="false" title="Show / Hide Password" onclick="window.JOIApp.toggleFieldPassword('verified-new-password', this)">
                        ${renderPasswordEyeIcon(false)}
                      </button>
                    </div>
                  </div>
                  <div class="form-field">
                    <label for="verified-confirm-password">Confirm New Password</label>
                    <div class="pw-toggle-wrap">
                      <input id="verified-confirm-password" type="password" placeholder="Re-enter new password" autocomplete="new-password" />
                      <button type="button" class="pw-toggle-btn" aria-label="Toggle password visibility" aria-pressed="false" title="Show / Hide Password" onclick="window.JOIApp.toggleFieldPassword('verified-confirm-password', this)">
                        ${renderPasswordEyeIcon(false)}
                      </button>
                    </div>
                  </div>
                </div>
                <div style="margin-top:12px;">
                  <button type="button" class="btn btn-primary btn-sm" ${state.credentialUpdateBusy ? 'disabled' : ''} onclick="window.JOIApp.updateVerifiedCredentials()">
                    ${state.credentialUpdateBusy ? 'Saving...' : 'Save Username & Password'}
                  </button>
                </div>
              </div>
            </div>
          ` : `
            <div class="alert-banner alert-inc app-status-banner">
              <div>
                <strong>Check Your Email to Verify Your Address:</strong>
                We sent an application confirmation email with a clickable <strong>Verify My Account</strong> link to
                <a href="${escapeHtml(getWebmailProviderInfo(student['hypE-mailAddress']).url)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;font-weight:700;">${escapeHtml(student['hypE-mailAddress'] || 'your registered email')} ↗</a>.
                Please check your <strong>inbox and spam/junk folder</strong> and click <strong>Verify My Account</strong>. Once verified, you will be able to change your system-generated username and password here.
                ${state.lastVerificationEmailNotice ? `<div style="margin-top:6px;font-size:12.5px;color:#991b1b;"><strong>Note:</strong> ${escapeHtml(state.lastVerificationEmailNotice)}</div>` : ''}
              </div>
              <button type="button" class="btn btn-primary btn-sm" style="flex-shrink:0;" ${state.verificationEmailResending ? 'disabled' : ''} onclick="window.JOIApp.resendVerificationEmail()">
                ${state.verificationEmailResending ? 'Sending...' : 'Resend Verification Email'}
              </button>
            </div>
          `}

          ${application.strAdmissionStatus === 'Approved' ? `
            <div class="alert-banner alert-info app-status-banner"><div><strong>Admission approved.</strong> Your official Student ID and temporary password were sent to your registered email. Use Student Access to sign in with that Student ID. Your applicant account remains limited to this status page until the official password transition is complete.</div></div>
          ` : ''}

          ${(() => {
            const appPayments = (Array.isArray(data.payments) ? [...data.payments] : []).sort((a, b) => {
              const tDiff = (Date.parse(b.dteCreated || '') || 0) - (Date.parse(a.dteCreated || '') || 0);
              return tDiff !== 0 ? tDiff : Number(b.lngPaymentID || 0) - Number(a.lngPaymentID || 0);
            });
            const appAssess = data.assessment || {};
            const baseAssessment = Number(appAssess.baseAssessment || appAssess.grossAssessment || student.curCourseCost || 29050);
            const verifiedPayments = Number(appAssess.verifiedPayments || 0);
            const remainingBalance = Number(
              appAssess.balance !== undefined ? appAssess.balance : Math.max(0, baseAssessment - verifiedPayments)
            );
            const latestAppPay = appPayments[0] || null;
            const selectedAppMethod = latestAppPay?.strPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)'
              ? 'QR Ph Dynamic (All Banks / InstaPay)'
              : 'QR Ph Dynamic (GCash)';
            const selectedAppQrImg = selectedAppMethod === 'QR Ph Dynamic (All Banks / InstaPay)'
              ? '/assets/onlinepayment-all-banks.png'
              : '/assets/onlinepayment.jpg';
            const isPdfFile = (p) => String(p?.strReceiptFileName || '').toLowerCase().endsWith('.pdf');
            const isPendingReceipt = (statusStr) => {
              const s = String(statusStr || '').trim().toLowerCase();
              return s.includes('pending') || s.includes('for approval');
            };
            return `
              <div class="panel-card app-qr-payment-card">
                <div class="panel-header">
                  <h3>Online QR Payment (Downpayment / Tuition)</h3>
                  <span class="badge ${remainingBalance === 0 ? 'badge-success' : 'badge-warning'}" data-applicant-payment-balance>
                    ${remainingBalance === 0 ? 'Fully Settled' : `Remaining Balance: ${formatPHP(remainingBalance)}`}
                  </span>
                </div>
                <div class="panel-body">
                  <div class="stu-pay-layout">
                    <div class="stu-qr-box">
                      <div class="stu-qr-heading">JOI ACADEMY OFFICIAL QR PH</div>
                      <div class="stu-qr-frame">
                        <img id="app-qr-payment-image" src="${selectedAppQrImg}" alt="${escapeHtml(selectedAppMethod)} payment QR code" class="stu-qr-img" />
                      </div>
                      <div class="stu-qr-channel">
                        <span id="app-qr-payment-channel-label" class="badge badge-navy">${escapeHtml(selectedAppMethod)}</span>
                      </div>
                      <div class="app-qr-instructions">
                        <strong>Payment Instructions</strong>
                        <ol>
                          <li>Scan the official Jewel of Intellect Academy QR code using GCash or any InstaPay / QR Ph banking app.</li>
                          <li>Pay a partial downpayment, or full tuition amount.</li>
                          <li>Enter your exact payment amount and reference number, then upload your receipt below for Finance verification.</li>
                        </ol>
                      </div>
                    </div>

                    <div class="stu-pay-right">
                      <div class="stu-ledger-card">
                        <h4 class="stu-subcard-title">Assessment &amp; Payment Summary</h4>
                        <table class="mcl-table stu-ledger-table">
                          <tbody>
                            <tr>
                              <td>
                                <strong>Degree Program Base Assessment</strong>
                                <div class="app-pay-program-sub">${escapeHtml(intendedProgram)}</div>
                              </td>
                              <td class="stu-ledger-amt">${formatPHP(baseAssessment)}</td>
                            </tr>
                            <tr>
                              <td>Total Verified Payments</td>
                              <td data-applicant-verified-payments class="stu-ledger-amt stu-ledger-paid">- ${formatPHP(verifiedPayments)}</td>
                            </tr>
                            <tr class="stu-ledger-net">
                              <td><strong>Remaining Balance</strong></td>
                              <td data-applicant-remaining-balance class="stu-ledger-amt" style="font-weight:800;font-size:15px;color:${remainingBalance > 0 ? '#b45309' : '#157347'};">${formatPHP(remainingBalance)}</td>
                            </tr>
                          </tbody>
                        </table>
                        <p class="app-pay-optional-note">
                          Optional: You may pay partial downpayment, or full tuition online without visiting the campus. Verified payments are linked directly to your Student ID (<code>${escapeHtml(student.strStudentNo || '—')}</code>) and automatically carry over once enrolled.
                        </p>
                      </div>

                      <div id="applicant-qr-payment-form" class="stu-receipt-card">
                        <h4 class="stu-subcard-title">Submit Payment Receipt</h4>
                        <div class="app-pay-receipt-grid">
                          <div class="form-field">
                            <label for="app-qr-pay-amount">Payment Amount (PHP) <span style="color:#dc2626;">*</span></label>
                            <input id="app-qr-pay-amount" type="number" min="0.01" step="0.01" inputmode="decimal" required placeholder="e.g. 5000.00" oninput="window.JOIApp.sanitizePaymentAmount(this)" />
                          </div>
                          <div class="form-field">
                            <label for="app-qr-pay-ref">Reference / Transaction Number <span style="color:#dc2626;">*</span></label>
                            <input id="app-qr-pay-ref" type="text" required maxlength="64" placeholder="e.g. GCASH-9021847521" oninput="window.JOIApp.sanitizePaymentReference(this)" />
                          </div>
                          <div class="form-field">
                            <label for="app-qr-pay-method">Payment Channel</label>
                            <select id="app-qr-pay-method" onchange="window.JOIApp.updateApplicantPaymentQR(this.value)">
                              <option value="QR Ph Dynamic (GCash)" ${selectedAppMethod === 'QR Ph Dynamic (GCash)' ? 'selected' : ''}>QR Ph Dynamic (GCash)</option>
                              <option value="QR Ph Dynamic (All Banks / InstaPay)" ${selectedAppMethod === 'QR Ph Dynamic (All Banks / InstaPay)' ? 'selected' : ''}>QR Ph Dynamic (All Banks / InstaPay)</option>
                            </select>
                          </div>
                          <div class="form-field">
                            <label for="app-qr-pay-receipt">Upload Payment Receipt (PNG, JPG, WebP, or PDF) <span style="color:#dc2626;">*</span></label>
                            <input id="app-qr-pay-receipt" type="file" required accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf" onchange="window.JOIApp.previewApplicantReceipt(this)" />
                            <small style="color:#64748b;">PNG, JPG, WebP, or PDF; max 3 MB.</small>
                            <div id="app-qr-pay-receipt-preview" class="stu-receipt-preview-box" style="display:none;">
                              <img id="app-qr-pay-receipt-preview-image" alt="Receipt preview" style="width:44px;height:44px;object-fit:cover;border:1px solid #cbd5e1;border-radius:6px;flex-shrink:0;" />
                              <span id="app-qr-pay-receipt-file-name" class="stu-receipt-preview-name"></span>
                              <button
                                type="button"
                                class="stu-remove-file-btn"
                                title="Remove / Undo selected file"
                                aria-label="Remove selected file"
                                onclick="window.JOIApp.removeApplicantReceiptFile()"
                              >&times; Remove</button>
                            </div>
                          </div>
                        </div>
                        <div class="stu-receipt-submit-row">
                          <button id="app-qr-pay-submit-btn" type="button" class="btn btn-primary" ${state.applicantPaymentBusy ? 'disabled' : ''} onclick="window.JOIApp.submitApplicantQRPayment()">
                            ${state.applicantPaymentBusy ? 'Submitting...' : 'Submit Payment Receipt'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div class="app-pay-history-wrap">
                    <div class="app-pay-history-head">
                      <h4 class="stu-subcard-title" style="margin:0;">Payment &amp; Receipt History</h4>
                      <span class="badge badge-info">${appPayments.length} ${appPayments.length === 1 ? 'Receipt' : 'Receipts'}</span>
                    </div>
                    <div class="mcl-sheet fg-sheet">
                      <div class="data-table-wrap">
                        <table class="mcl-table stu-pay-table">
                          <thead>
                            <tr>
                              <th class="stu-pay-col-date">Date</th>
                              <th class="stu-pay-col-ref">Reference No.</th>
                              <th class="stu-pay-col-amt">Amount</th>
                              <th class="stu-pay-col-receipt">Receipt Preview</th>
                              <th class="stu-pay-col-status">Status</th>
                              <th class="stu-pay-col-remarks">Action / Remarks</th>
                            </tr>
                          </thead>
                          <tbody>
                            ${appPayments.length === 0 ? `
                              <tr class="mcl-empty-row"><td colspan="6">No payment receipts submitted yet.</td></tr>
                            ` : appPayments.map((p) => `
                              <tr>
                                <td class="stu-pay-col-date">${escapeHtml(formatReadableDateTime(p.dteCreated))}</td>
                                <td class="stu-pay-col-ref"><code>${escapeHtml(p.strReferenceNo || '—')}</code></td>
                                <td class="stu-pay-col-amt"><strong>${formatPHP(p.curAmount)}</strong></td>
                                <td class="stu-pay-col-receipt">
                                  ${p.strReceiptUrl ? `
                                    <div class="stu-latest-receipt-cell">
                                      ${!isPdfFile(p) ? `
                                        <a href="${escapeHtml(p.strReceiptUrl)}" target="_blank" rel="noopener noreferrer" class="stu-receipt-thumb-link" title="Open uploaded receipt">
                                          <img src="${escapeHtml(p.strReceiptUrl)}" alt="Uploaded payment receipt" class="stu-receipt-thumb" />
                                        </a>
                                      ` : ''}
                                      <a class="btn btn-outline btn-sm app-doc-link" href="${escapeHtml(p.strReceiptUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(p.strReceiptFileName || 'View receipt')}">
                                        ${isPdfFile(p) ? 'View PDF' : 'View'}
                                      </a>
                                    </div>
                                  ` : `<span style="color:#64748b;font-size:12px;">${escapeHtml(p.strReceiptFileName || 'No file')}</span>`}
                                </td>
                                <td class="stu-pay-col-status">
                                  <span class="badge ${paymentStatusBadgeClass(p.strStatus)}" data-applicant-payment-status-id="${Number(p.lngPaymentID)}">
                                    ${escapeHtml(applicantPaymentStatusLabel(p.strStatus))}
                                  </span>
                                </td>
                                <td class="stu-pay-col-remarks">
                                  <div class="app-pay-action-cell">
                                    ${isPendingReceipt(p.strStatus) ? `
                                      <button
                                        type="button"
                                        class="btn btn-outline btn-sm stu-cancel-pay-btn"
                                        onclick="window.JOIApp.cancelApplicantQRPayment(${Number(p.lngPaymentID)}, '${escapeHtml(p.strReferenceNo || '')}')"
                                      >Undo Upload</button>
                                    ` : `
                                      <span style="font-size:12px;color:#475569;">${escapeHtml(p.strRemarks || '—')}</span>
                                    `}
                                  </div>
                                </td>
                              </tr>
                            `).join('')}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            `;
          })()}
          ${application.strAdmissionStatus === 'Rejected' ? `
            <div class="alert-banner alert-inc app-status-banner"><div><strong>Application decision:</strong> ${escapeHtml(application.strRegistrarRemarks || 'Please contact the Registrar for information.')}</div></div>
          ` : ''}
          ${corrections.length ? `
            <div class="panel-card app-remarks-card">
              <div class="panel-header"><h3>Correction Requirements</h3></div>
              <div class="panel-body">
                <ul class="app-corrections-list">${corrections.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
                ${application.strRegistrarRemarks ? `<p class="app-remarks-text">${escapeHtml(application.strRegistrarRemarks)}</p>` : ''}
              </div>
            </div>
          ` : ''}
          ${application.strRegistrarRemarks && application.strAdmissionStatus !== 'Rejected' && !corrections.length ? `
            <div class="panel-card app-remarks-card">
              <div class="panel-header"><h3>Registrar Remarks</h3></div>
              <div class="panel-body">
                <p class="app-remarks-text">${escapeHtml(application.strRegistrarRemarks)}</p>
              </div>
            </div>
          ` : ''}

          <div class="panel-card">
            <div class="panel-header"><h3>Admission Documents</h3></div>
            <div class="panel-body">
              <p class="app-section-hint">Accepted formats: PDF, PNG, or JPG (max 20 MB each). Rejected documents can be replaced while your application is pending.</p>
              <div class="app-doc-grid">
                ${ADMISSION_DOCUMENTS.map(({ category, label }) => {
                  const submitted = latestDocuments.get(category);
                  const canUpload = canSubmitDocuments && (!submitted || submitted.strStatus === 'Rejected');
                  const submittedIsImage = submitted && isImageDocument(submitted);
                  const docBadgeClass = !submitted
                    ? 'badge-slate'
                    : (submitted.strStatus === 'Approved' || submitted.strStatus === 'Verified'
                      ? 'badge-success'
                      : (submitted.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning'));
                  const docStatusLabel = submitted ? submitted.strStatus : 'Not Submitted';
                  return `
                    <div class="app-doc-card">
                      <div class="app-doc-card-head">
                        <label class="app-doc-title" for="applicant-status-doc-file-${category}">${escapeHtml(label)}</label>
                        <span class="badge ${docBadgeClass}">${escapeHtml(docStatusLabel)}</span>
                      </div>
                      <div class="app-doc-card-body">
                        ${submitted ? `
                          <div class="app-doc-filename" title="${escapeHtml(submitted.strFileName || '')}">${escapeHtml(submitted.strFileName || 'Uploaded file')}</div>
                          ${submitted.strFileUrl ? `
                            <div class="app-doc-actions">
                              <a class="btn btn-outline btn-sm app-doc-link" href="${escapeHtml(submitted.strFileUrl)}" target="_blank" rel="noopener noreferrer">View Submitted File</a>
                            </div>
                            <details class="app-doc-preview">
                              <summary>Preview Submitted ${submittedIsImage ? 'Image' : 'Document'}</summary>
                              ${submittedIsImage
                                ? `<img src="${escapeHtml(submitted.strFileUrl)}" alt="${escapeHtml(submitted.strFileName || label)}" class="app-doc-preview-img" />`
                                : `<iframe title="${escapeHtml(label)} preview" src="${escapeHtml(submitted.strFileUrl)}" class="app-doc-preview-frame"></iframe>`}
                            </details>
                          ` : ''}
                          ${submitted.strRemarks ? `<div class="app-doc-remarks">${escapeHtml(submitted.strRemarks)}</div>` : ''}
                        ` : '<div class="app-doc-empty">No file submitted yet.</div>'}

                        ${canUpload ? `
                          <div class="app-doc-upload">
                            <input id="applicant-status-doc-file-${category}" type="file" accept="${ADMISSION_DOC_ACCEPT}"
                              data-filename-target="applicant-status-doc-name-${category}"
                              onchange="window.JOIApp.selectApplicationDocument('${category}', this)" />
                            <small id="applicant-status-doc-name-${category}" class="app-doc-selected">${escapeHtml(state.applicationDocuments[category]?.name || 'No file selected')}</small>
                            <button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.uploadApplicantDocument('${category}')">Upload ${submitted?.strStatus === 'Rejected' ? 'Replacement' : 'Document'}</button>
                          </div>
                        ` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
              ${!canSubmitDocuments ? '<small class="app-upload-note">Further uploads are available from the Student Portal after admission approval.</small>' : ''}
            </div>
          </div>

          <div class="panel-card">
            <div class="panel-header"><h3>Submitted Application Information</h3></div>
            <div class="panel-body">
              <div class="app-info-sections">
                <section class="app-info-section">
                  <h4 class="app-info-section-title">Personal &amp; Contact Details</h4>
                  <div class="app-info-grid">
                    <div class="app-info-field">
                      <span class="app-info-label">Applicant Full Name</span>
                      <span class="app-info-value">${escapeHtml(fullApplicantName)}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Date of Birth</span>
                      <span class="app-info-value">${escapeHtml(formatReadableDate(student.dtmDOB))}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Email Address</span>
                      <span class="app-info-value">${escapeHtml(cleanVal(student['hypE-mailAddress'], 'Not provided'))}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Mobile Number</span>
                      <span class="app-info-value">${escapeHtml(cleanVal(student.strTelephone, 'Not provided'))}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Alternate Telephone</span>
                      <span class="app-info-value">${escapeHtml(cleanVal(student.strAltTelephone, 'Not provided'))}</span>
                    </div>
                    <div class="app-info-field app-info-field-wide">
                      <span class="app-info-label">Residential Address</span>
                      <span class="app-info-value">${escapeHtml(addressLine)}</span>
                    </div>
                  </div>
                </section>

                <section class="app-info-section">
                  <h4 class="app-info-section-title">Academic Background</h4>
                  <div class="app-info-grid">
                    <div class="app-info-field">
                      <span class="app-info-label">Applicant Classification</span>
                      <span class="app-info-value">${escapeHtml(cleanVal(student.strApplicantClassification, 'Not specified'))}</span>
                    </div>
                    <div class="app-info-field app-info-field-wide">
                      <span class="app-info-label">Intended Program</span>
                      <span class="app-info-value">${escapeHtml(intendedProgram)}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Last School / Track</span>
                      <span class="app-info-value">${escapeHtml(lastSchoolTrack)}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Year Graduated / GWA / LRN</span>
                      <span class="app-info-value">${escapeHtml(gradGwaLrn)}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Academic Honors</span>
                      <span class="app-info-value">${escapeHtml(cleanVal(education.honors, 'None specified'))}</span>
                    </div>
                  </div>
                </section>

                <section class="app-info-section">
                  <h4 class="app-info-section-title">Family &amp; Emergency Contact</h4>
                  <div class="app-info-grid">
                    <div class="app-info-field">
                      <span class="app-info-label">Father (Name — Occupation)</span>
                      <span class="app-info-value">${escapeHtml(formatParentLine(family.fatherName, family.fatherOccupation))}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Mother (Name — Occupation)</span>
                      <span class="app-info-value">${escapeHtml(formatParentLine(family.motherName, family.motherOccupation))}</span>
                    </div>
                    <div class="app-info-field">
                      <span class="app-info-label">Household Annual Income</span>
                      <span class="app-info-value">${escapeHtml(cleanVal(family.annualIncome, 'Not provided'))}</span>
                    </div>
                    <div class="app-info-field app-info-field-wide">
                      <span class="app-info-label">Emergency Contact</span>
                      <span class="app-info-value">${escapeHtml(formatEmergencyContact(family.emergencyContactName, family.emergencyContactRelation, family.emergencyContactPhone))}</span>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderStudentPasswordChange() {
    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <div class="wizard-container" style="max-width:620px;">
            <div class="wizard-header"><div><h2>Set Your Student Portal Password</h2><p>Sign-in transition for ${escapeHtml(state.currentUser?.studentNo || 'your official student account')}</p></div><button class="btn btn-outline btn-sm" onclick="window.JOIApp.logout()">Sign Out</button></div>
            <div class="wizard-body">
              <div class="alert-banner alert-info"><div>Choose a password with at least 12 characters. Your previous applicant login will be retired after the change succeeds.</div></div>
              <div class="form-grid">
                <div class="form-field"><label>New Password</label><input id="student-new-password" type="password" minlength="12" autocomplete="new-password" /></div>
                <div class="form-field"><label>Confirm New Password</label><input id="student-confirm-password" type="password" minlength="12" autocomplete="new-password" /></div>
              </div>
              <button class="btn btn-primary" onclick="window.JOIApp.completeStudentPasswordChange()">Change Password &amp; Continue</button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function parseAcademicTermMeta(termLabel, list, student) {
    const rawTerm = String(termLabel || '').trim();
    const ayMatch = rawTerm.match(/AY\s*(\d{4})\s*-\s*(\d{4})/i) || rawTerm.match(/(\d{4})\s*-\s*(\d{4})/);
    const ayStart = ayMatch ? Number(ayMatch[1]) : null;
    let semOrder = 9;
    if (/1st\s+sem/i.test(rawTerm)) semOrder = 1;
    else if (/2nd\s+sem/i.test(rawTerm)) semOrder = 2;
    else if (/summer|midyear|3rd\s+sem/i.test(rawTerm)) semOrder = 3;

    let yearNum = null;
    const explicitItem = (list || []).find((item) => Number.isInteger(Number(item?.intYearLevel)) && Number(item.intYearLevel) >= 1 && Number(item.intYearLevel) <= 6);
    if (explicitItem) {
      yearNum = Number(explicitItem.intYearLevel);
    }

    if (!yearNum && ayStart !== null) {
      const sno = String(student?.strStudentNo || '').trim();
      if (/^20\d{6}$/.test(sno)) {
        const entryYear = Number(sno.slice(0, 4));
        const computed = (ayStart - entryYear) + 1;
        if (computed >= 1 && computed <= 6) {
          yearNum = computed;
        }
      }
    }

    if (!yearNum && Array.isArray(list)) {
      for (const item of list) {
        const code = String(item?.strSubjectCode || '').trim();
        const currMatch = code.match(/-([1-6])[1-3]-/);
        if (currMatch) {
          yearNum = Number(currMatch[1]);
          break;
        }
      }
    }

    if (!yearNum) {
      yearNum = Math.max(1, Math.min(6, Number(student?.intYearLevel) || 1));
    }

    const ordinalMap = { 1: '1ST YEAR', 2: '2ND YEAR', 3: '3RD YEAR', 4: '4TH YEAR', 5: '5TH YEAR', 6: '6TH YEAR' };
    return {
      ayStart: ayStart !== null ? ayStart : 9999,
      semOrder,
      yearNum,
      yearLabel: ordinalMap[yearNum] || `${yearNum}TH YEAR`
    };
  }

  function sortTranscriptTermEntries(entries, student) {
    return entries
      .map(([term, list]) => ({
        term,
        list,
        meta: parseAcademicTermMeta(term, list, student)
      }))
      .sort((a, b) => {
        if (a.meta.ayStart !== b.meta.ayStart) return a.meta.ayStart - b.meta.ayStart;
        if (a.meta.semOrder !== b.meta.semOrder) return a.meta.semOrder - b.meta.semOrder;
        if (a.meta.yearNum !== b.meta.yearNum) return a.meta.yearNum - b.meta.yearNum;
        return String(a.term).localeCompare(String(b.term), 'en', { sensitivity: 'base', numeric: true });
      });
  }

  // =========================================================================
  // VIEW 6: STUDENT & APPLICANT PORTAL WORKSPACE
  // =========================================================================
  function renderStudentPortal() {
    const b = state.studentBundle;
    if (!b) return `<div style="padding:40px;color:#fff;text-align:center;">Loading Student Portal...</div>`;
    const stu = b.student;
    const assess = b.assessment;
    const currentTermSubjects = (b.enrolledSubjects || []).filter((s) => {
      const statusLower = String(s.strStatus || '').trim().toLowerCase();
      if (statusLower === 'completed' || statusLower === 'credited' || statusLower === 'dropped') return false;
      if (stu.strSemester && s.strTerm && String(s.strTerm).trim() !== String(stu.strSemester).trim()) return false;
      return true;
    });
    const totalUnits = currentTermSubjects.reduce((acc, s) => acc + (s.intUnits || 0), 0);
    const activeStudent = ['Unofficially Enrolled', 'Officially Enrolled'].includes(stu.strLifecycleStatus);

    const statusBadgeClass = stu.strLifecycleStatus === 'Officially Enrolled'
      ? 'badge-success'
      : (activeStudent ? 'badge-info' : 'badge-warning');

    const tabs = [
      { id: 'overview', label: 'Dashboard & Schedule' },
      { id: 'grades', label: 'My Grades' },
      { id: 'payments', label: 'Online QR Payment' },
      { id: 'documents', label: 'Admission Documents', count: b.documents.length },
      { id: 'profile', label: 'Student Profile' },
      { id: 'contacts', label: 'Student Inquiries' }
    ];

    let tabContent = '';

    if (state.studentTab === 'overview') {
      const sortedSubjects = currentTermSubjects.slice().sort((a, bItem) => {
        const c = String(a.strSubjectCode || '').localeCompare(String(bItem.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
        return c !== 0 ? c : String(a.strSectionName || '').localeCompare(String(bItem.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
      });
      const subjectCountLabel = `${sortedSubjects.length} ${sortedSubjects.length === 1 ? 'subject' : 'subjects'} loaded`;
      const programBannerLabel = [stu.strCourseCode, stu.strCourseDescription].filter(Boolean).join(' — ') || 'Not specified';

      const formatStudentGradeBadge = (s) => {
        const statusStr = String(s.strStatus || 'Enrolled').trim();
        const gradeStr = String(s.strGrade || 'In Progress').trim();
        if (statusStr.includes('Failed') || gradeStr === '5.00') {
          return { cls: 'badge-danger', text: '5.00 Failed' };
        }
        if (statusStr.includes('Conditional') || gradeStr.toUpperCase().includes('INC')) {
          return { cls: 'badge-warning', text: `${statusStr} • ${gradeStr}` };
        }
        return { cls: 'badge-success', text: `${statusStr} • ${gradeStr}` };
      };

      tabContent = `
        ${stu.ysnHasINC ? `
          <div class="alert-banner alert-inc">
            <div>
              <strong>FR-004 Conditional Enrollment Active — Incomplete (INC) Grade Grace Period:</strong><br/>
              Record shows an active <strong>INC</strong> in <code>${escapeHtml(stu.strINCSubject)}</code> incurred on <strong>${escapeHtml(stu.dteINCIncurred)}</strong>.
              Under Academy policy, you are granted a <strong>1-Academic-Year Grace Period (Deadline: March 15, 2027)</strong> to complete missing requirements while conditionally enrolling in non-dependent subjects.
              Department Dean Pre-Registration Release Status: <strong>${stu.ysnDeanPreRegReleased ? 'RELEASED (Cleared for Payment)' : 'PENDING DEAN RELEASE'}</strong>.
            </div>
          </div>
        ` : ''}

        <div class="stu-kpi-grid">
          <div class="kpi-card stu-kpi-card stu-kpi-status">
            <div class="kpi-label">Enrollment Status</div>
            <div class="kpi-value" style="font-size:18px;">
              <span class="badge ${statusBadgeClass}" style="font-size:13px;padding:5px 12px;">${escapeHtml(stu.strEnrollmentStatus)}</span>
            </div>
            <div class="kpi-sub">
              ${escapeHtml(stu.strSemester)} &bull; Year ${stu.intYearLevel}
              ${!['Graduated', 'Dropped', 'Transferred'].includes(String(stu.strLifecycleStatus || '').trim()) ? `
                &bull; <span class="badge ${stu.strRegistrationStatus === 'Irregular' ? 'badge-warning' : 'badge-navy'}" style="font-size:10.5px;padding:2px 7px;">${escapeHtml(stu.strRegistrationStatus === 'Irregular' ? 'Irregular' : 'Regular')}</span>
              ` : ''}
            </div>
          </div>
          <div class="kpi-card stu-kpi-card stu-kpi-program">
            <div class="kpi-label">Degree Program &amp; Year Level &amp; Status</div>
            ${(() => {
              const isHistorical = ['Graduated', 'Dropped', 'Transferred'].includes(String(stu.strLifecycleStatus || '').trim());
              const clsLabel = stu.strRegistrationStatus === 'Irregular' ? 'Irregular' : 'Regular';
              const clsBadge = stu.strRegistrationStatus === 'Irregular' ? 'badge-warning' : 'badge-success';
              return `
                <div class="kpi-value" style="font-size:17px;line-height:1.3;display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
                  <span>${escapeHtml(stu.strCourseCode || 'BSCOE')} &mdash; Year ${escapeHtml(stu.intYearLevel || '1')}</span>
                  ${!isHistorical ? `<span style="color:#94a3b8;font-weight:600;">&bull;</span><span class="badge ${clsBadge}" style="font-size:11.5px;padding:3px 9px;">${escapeHtml(clsLabel)}</span>` : ''}
                </div>
              `;
            })()}
            <div class="kpi-sub">${escapeHtml(stu.strCourseDescription || 'BS Computer Engineering')}</div>
          </div>
          <div class="kpi-card stu-kpi-card stu-kpi-units">
            <div class="kpi-label">Enrolled Credit Units</div>
            <div class="kpi-value">${totalUnits} <span style="font-size:13.5px;color:#64748b;font-weight:600;">/ 24 Max Units</span></div>
            <div class="kpi-sub">${escapeHtml(subjectCountLabel)}</div>
          </div>
          <button type="button" class="kpi-card stu-kpi-card stu-kpi-balance stu-kpi-clickable" onclick="window.JOIApp.setStudentTab('payments')" title="Open Online QR Payment">
            <div class="kpi-label">Outstanding Balance</div>
            <div class="kpi-value" data-student-outstanding style="color:${assess.balance > 0 ? '#b45309' : '#157347'};">${formatPHP(assess.balance)}</div>
            <div class="kpi-sub">Total Assessment: <span data-student-gross-assessment>${formatPHP(assess.grossAssessment)}</span> &bull; Pay Online &rarr;</div>
          </button>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Official Class Schedule, Room &amp; Professor Assignment</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${(() => {
                const isOfficiallyEnrolled = stu.strLifecycleStatus === 'Officially Enrolled';
                const canPreRegister = activeStudent && !isOfficiallyEnrolled;
                const preRegBtn = canPreRegister
                  ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.printRegistrationForm(${stu.lngStudentID}, 'pre-registration')">Pre-Registration Form</button>`
                  : `<button type="button" class="btn btn-outline btn-sm btn-locked" disabled title="${isOfficiallyEnrolled ? 'Locked — You are already Officially Enrolled.' : 'Pre-Registration is not available for your current status.'}">Pre-Registration Form (Locked)</button>`;
                const officialRegBtn = isOfficiallyEnrolled
                  ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.printRegistrationForm(${stu.lngStudentID}, 'official-registration')">View Official Registration Form</button>`
                  : `<button type="button" class="btn btn-outline btn-sm btn-locked" disabled title="Locked — Unlocks once you are Officially Enrolled.">Registration Form (Locked)</button>`;
                return `${preRegBtn}${officialRegBtn}`;
              })()}
            </div>
          </div>
          <div class="panel-body">
            <div class="mcl-sheet fg-sheet">
              <div class="mcl-title-block">
                <p class="mcl-subject-banner">
                  Term: ${escapeHtml(stu.strSemester || '—')} | Program: ${escapeHtml(programBannerLabel)} | Total Enrolled Units: ${totalUnits} / 24
                </p>
              </div>

              <div class="mcl-summary-bar">
                <span class="mcl-stat-pill mcl-stat-total">${escapeHtml(subjectCountLabel)}</span>
                <span class="mcl-stat-pill mcl-stat-male">Total Units: ${totalUnits} / 24</span>
                <span class="mcl-stat-pill dw-stat-students">Year Level: Year ${escapeHtml(stu.intYearLevel || '—')}${!['Graduated', 'Dropped', 'Transferred'].includes(String(stu.strLifecycleStatus || '').trim()) ? ` &bull; ${escapeHtml(stu.strRegistrationStatus === 'Irregular' ? 'Irregular' : 'Regular')}` : ''}</span>
              </div>

              <div class="data-table-wrap">
                <table class="mcl-table stu-sched-table">
                  <thead>
                    <tr>
                      <th class="mcl-col-num">#</th>
                      <th class="stu-col-code">Subject Code</th>
                      <th>Subject Description</th>
                      <th class="stu-col-section">Section</th>
                      <th class="stu-col-units">Units</th>
                      <th class="stu-col-schedule">Schedule</th>
                      <th class="stu-col-room">Assigned Room</th>
                      <th class="stu-col-prof">Professor</th>
                      <th class="stu-col-grade">Status / Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${sortedSubjects.length === 0 ? `
                      <tr class="mcl-empty-row"><td colspan="9">No subjects are assigned by the Registrar.</td></tr>
                    ` : sortedSubjects.map((s, idx) => {
                      const badge = formatStudentGradeBadge(s);
                      return `
                        <tr>
                          <td class="mcl-col-num">${idx + 1}</td>
                          <td class="stu-col-code"><strong>${escapeHtml(s.strSubjectCode)}</strong></td>
                          <td class="stu-col-desc">${escapeHtml(s.strSubjectTitle)}</td>
                          <td class="stu-col-section"><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></td>
                          <td class="stu-col-units">${s.intUnits}</td>
                          <td class="stu-col-schedule">${escapeHtml(s.strSchedule || 'TBA')}</td>
                          <td class="stu-col-room">${escapeHtml(s.strRoom || 'TBA')}</td>
                          <td class="stu-col-prof">${escapeHtml(s.strProfessorName || 'TBA')}</td>
                          <td class="stu-col-grade">
                            <span class="badge ${badge.cls}">${escapeHtml(badge.text)}</span>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                  ${sortedSubjects.length > 0 ? `
                    <tfoot>
                      <tr class="stu-total-row">
                        <td colspan="4" style="text-align:right;font-weight:800;">Total Enrolled Units</td>
                        <td class="stu-col-units" style="font-weight:800;">${totalUnits}</td>
                        <td colspan="4" style="color:#475569;font-size:12px;">${escapeHtml(subjectCountLabel)} &bull; Maximum Allowed: 24 Units</td>
                      </tr>
                    </tfoot>
                  ` : ''}
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'grades') {
      const approvedStates = new Set(['dean approved', 'approved', 'registrar validated', 'published']);
      const resolveOfficialGrade = (s) => {
        const gState = String(s.strGradeState || '').trim().toLowerCase();
        const rawGrade = String(s.strGrade || '').trim();
        const rawStatus = String(s.strStatus || '').trim();
        const isApproved = approvedStates.has(gState);
        const upper = rawGrade.toUpperCase();
        const statusUpper = rawStatus.toUpperCase();

        if (statusUpper === 'DROPPED' || statusUpper === 'WITHDRAWN' || OFFICIAL_DROPPED_CODES.has(upper)) {
          return {
            published: true,
            displayGrade: OFFICIAL_DROPPED_CODES.has(upper) ? upper : 'DRP',
            numericGrade: null,
            remark: getOfficialGradeRemark(upper, rawStatus)
          };
        }

        if (isApproved && (upper === 'INC' || upper === '5.00' || OFFICIAL_PASSING_GRADES.has(upper))) {
          const numVal = upper === 'INC' ? null : Number(upper);
          return {
            published: true,
            displayGrade: Number.isFinite(numVal) ? numVal.toFixed(2) : upper,
            numericGrade: Number.isFinite(numVal) ? numVal : null,
            remark: getOfficialGradeRemark(upper, rawStatus)
          };
        }
        return {
          published: false,
          displayGrade: 'In Progress',
          numericGrade: null,
          remark: { label: 'In Progress', cls: 'badge-slate' }
        };
      };

      const allEnrolled = (b.enrolledSubjects || []).map((s) => ({
        ...s,
        termLabel: String(s.strTerm || stu.strSemester || '1st Semester AY 2026-2027').trim(),
        resolved: resolveOfficialGrade(s)
      }));

      const distinctTermMap = new Map();
      for (const s of allEnrolled) {
        if (!s.termLabel) continue;
        if (!distinctTermMap.has(s.termLabel)) distinctTermMap.set(s.termLabel, []);
        distinctTermMap.get(s.termLabel).push(s);
      }
      const distinctTermEntries = sortTranscriptTermEntries([...distinctTermMap.entries()], stu);
      const distinctTermsByYear = new Map();
      for (const entry of distinctTermEntries) {
        if (!distinctTermsByYear.has(entry.meta.yearLabel)) {
          distinctTermsByYear.set(entry.meta.yearLabel, []);
        }
        distinctTermsByYear.get(entry.meta.yearLabel).push(entry.term);
      }
      const activeTermFilter = state.studentGradesTermFilter || 'ALL';
      const termSelectOptionsHtml = [...distinctTermsByYear.entries()].map(([yearLabel, terms]) => `
        <optgroup label="${escapeHtml(yearLabel)}">
          ${terms.map((term) => `
            <option value="${escapeHtml(term)}" ${activeTermFilter === term ? 'selected' : ''}>${escapeHtml(term)}</option>
          `).join('')}
        </optgroup>
      `).join('');
      const filteredGrades = activeTermFilter === 'ALL'
        ? allEnrolled
        : allEnrolled.filter((s) => s.termLabel === activeTermFilter);

      let overallWeightedSum = 0;
      let overallGradedUnits = 0;
      let overallEarnedUnits = 0;
      let overallEnrolledUnits = 0;
      let hasOfficialFailed = false;
      let hasOfficialINC = Boolean(stu.ysnHasINC);

      for (const s of allEnrolled) {
        const units = Number(s.intUnits || 0);
        overallEnrolledUnits += units;
        if (s.resolved.published) {
          if (s.resolved.displayGrade === 'INC') {
            hasOfficialINC = true;
          } else if (s.resolved.numericGrade !== null) {
            overallWeightedSum += s.resolved.numericGrade * units;
            overallGradedUnits += units;
            if (s.resolved.numericGrade <= 3.0) {
              overallEarnedUnits += units;
            } else {
              hasOfficialFailed = true;
            }
          }
        }
      }

      const overallGwa = overallGradedUnits > 0 ? (overallWeightedSum / overallGradedUnits).toFixed(2) : '—';
      let standingLabel = 'In Progress';
      let standingBadge = 'badge-slate';
      if (hasOfficialFailed || (overallGradedUnits > 0 && Number(overallGwa) > 3.0)) {
        standingLabel = 'Academic Probation';
        standingBadge = 'badge-danger';
      } else if (hasOfficialINC) {
        standingLabel = 'Conditional (INC)';
        standingBadge = 'badge-warning';
      } else if (overallGradedUnits > 0) {
        standingLabel = Number(overallGwa) <= 1.75 ? 'Dean’s List Standing' : 'Good Standing';
        standingBadge = 'badge-success';
      }

      const formatTermHeading = (termStr) => String(termStr || '')
        .replace(/\s+(AY\s+)/i, ' • $1')
        .toUpperCase();

      const groupedTerms = new Map();
      for (const s of filteredGrades) {
        if (!groupedTerms.has(s.termLabel)) groupedTerms.set(s.termLabel, []);
        groupedTerms.get(s.termLabel).push(s);
      }

      const sortedTermEntries = sortTranscriptTermEntries([...groupedTerms.entries()], stu);
      let rowCounter = 1;
      let lastYearLabel = null;
      const termGroupsHtml = sortedTermEntries.map(({ term, list, meta }) => {
        const sorted = list.slice().sort((a, bItem) => {
          const c = String(a.strSubjectCode || '').localeCompare(String(bItem.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
          return c !== 0 ? c : String(a.strSectionName || '').localeCompare(String(bItem.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
        });

        let termUnits = 0;
        let termWeightedSum = 0;
        let termGradedUnits = 0;
        for (const item of sorted) {
          const uVal = Number(item.intUnits || 0);
          termUnits += uVal;
          if (item.resolved.published && item.resolved.numericGrade !== null) {
            termWeightedSum += item.resolved.numericGrade * uVal;
            termGradedUnits += uVal;
          }
        }
        const termGwa = termGradedUnits > 0 ? (termWeightedSum / termGradedUnits).toFixed(2) : '—';

        const yearHeaderHtml = meta.yearLabel !== lastYearLabel
          ? `<tr class="transcript-year-row"><td colspan="8">${escapeHtml(meta.yearLabel)}</td></tr>`
          : '';
        lastYearLabel = meta.yearLabel;

        const rowsHtml = sorted.map((s) => {
          const rowNum = rowCounter++;
          const gradeBadgeHtml = s.resolved.displayGrade === '5.00'
            ? '<span class="badge badge-danger">5.00</span>'
            : (s.resolved.displayGrade === 'INC'
              ? '<span class="badge badge-warning">INC</span>'
              : (s.resolved.published
                ? `<strong class="stu-grade-num">${escapeHtml(s.resolved.displayGrade)}</strong>`
                : '<span class="stu-grade-pending">In Progress</span>'));
          return `
            <tr>
              <td class="mcl-col-num">${rowNum}</td>
              <td class="stu-col-code"><strong>${escapeHtml(s.strSubjectCode)}</strong></td>
              <td class="stu-col-desc">${escapeHtml(s.strSubjectTitle)}</td>
              <td class="stu-col-section"><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></td>
              <td class="stu-col-units">${s.intUnits}</td>
              <td class="stu-col-prof">${escapeHtml(s.strProfessorName || 'TBA')}</td>
              <td class="stu-col-final">${gradeBadgeHtml}</td>
              <td class="stu-col-remark">
                <span class="badge ${s.resolved.remark.cls}">${escapeHtml(s.resolved.remark.label)}</span>
              </td>
            </tr>
          `;
        }).join('');

        return `
          ${yearHeaderHtml}
          <tr class="mcl-gender-row">
            <td colspan="8">${escapeHtml(formatTermHeading(term))} (${sorted.length} ${sorted.length === 1 ? 'subject' : 'subjects'})</td>
          </tr>
          ${rowsHtml}
          <tr class="stu-term-summary-row">
            <td colspan="4" style="text-align:right;font-weight:700;">Term Summary (${escapeHtml(term)})</td>
            <td class="stu-col-units" style="font-weight:800;">${termUnits}</td>
            <td style="text-align:right;color:#475569;font-size:12px;">Term GWA:</td>
            <td class="stu-col-final" style="font-weight:800;">${escapeHtml(termGwa)}</td>
            <td style="font-size:12px;color:#475569;">${termGradedUnits > 0 ? `${termGradedUnits} graded units` : 'Awaiting approval'}</td>
          </tr>
        `;
      }).join('');

      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Official Copy of Grades</h3>
          </div>
          <div class="panel-body">
            <div class="mcl-controls-bar stu-grades-controls-bar">
              <div class="mcl-selectors">
                <div class="mcl-field">
                  <label for="stu-grades-term-select">Academic Year / Semester</label>
                  <select id="stu-grades-term-select" onchange="window.JOIApp.setStudentGradesTermFilter(this.value)">
                    <option value="ALL" ${activeTermFilter === 'ALL' ? 'selected' : ''}>All Terms (${allEnrolled.length})</option>
                    ${termSelectOptionsHtml}
                  </select>
                </div>
              </div>
            </div>

            <div class="mcl-sheet fg-sheet" id="student-grade-slip-sheet">
              <div class="mcl-print-masthead">
                <div>
                  <div class="mcl-school-name">Jewel of Intellect Academy</div>
                  <div class="mcl-school-sub">Office of the University Registrar &bull; Official Copy of Grades</div>
                </div>
                <div class="mcl-meta-right">
                  <div><strong>Student:</strong> ${escapeHtml(stu.strLastName)}, ${escapeHtml(stu.strFirstName)} ${escapeHtml(stu.strMiddleName || '')}</div>
                  <div><strong>Student No.:</strong> ${escapeHtml(stu.strStudentNo || '—')}</div>
                  <div><strong>Program:</strong> ${escapeHtml(stu.strCourseCode || '—')} &bull; Year ${escapeHtml(stu.intYearLevel || '—')}</div>
                </div>
              </div>

              <div class="mcl-title-block">
                <p class="mcl-subject-banner">
                  Student: ${escapeHtml(`${stu.strLastName || ''}, ${stu.strFirstName || ''}`.toUpperCase())} (${escapeHtml(stu.strStudentNo || '—')}) | Program: ${escapeHtml(stu.strCourseCode || '—')} | Cumulative GWA: ${escapeHtml(overallGwa)}
                </p>
              </div>

              <div class="data-table-wrap">
                <table class="mcl-table stu-grades-table">
                  <thead>
                    <tr>
                      <th class="mcl-col-num">#</th>
                      <th class="stu-col-code">Subject Code</th>
                      <th>Subject Description</th>
                      <th class="stu-col-section">Section</th>
                      <th class="stu-col-units">Units</th>
                      <th class="stu-col-prof">Professor</th>
                      <th class="stu-col-final">Final Grade</th>
                      <th class="stu-col-remark">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${termGroupsHtml || '<tr class="mcl-empty-row"><td colspan="8">No enrolled subjects or grade records available for the selected term.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'courses') {
      const enrolledIds = new Set(currentTermSubjects.map((x) => x.lngSectionID));
      tabContent = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Automated Prerequisite, Unit-Load &amp; Capacity Control Engine:</strong>
            The system automatically verifies prerequisite subjects, enforces the <strong>24-unit maximum load limit</strong>, checks <strong>INC grace-period restrictions (FR-004)</strong>, and locks class sections immediately when maximum capacity is reached.
          </div>
          <span class="badge badge-navy">Current Load: ${totalUnits} / 24 Units</span>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Current Pre-Registered / Enrolled Subject Load</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Title</th>
                    <th>Section</th>
                    <th>Units</th>
                    <th>Schedule &amp; Room</th>
                    <th>Tuition + Lab Fee</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${currentTermSubjects.map((s) => `
                    <tr>
                      <td><strong>${escapeHtml(s.strSubjectCode)}</strong></td>
                      <td>${escapeHtml(s.strSubjectTitle)}</td>
                      <td>${escapeHtml(s.strSectionName)}</td>
                      <td>${s.intUnits}</td>
                      <td>${escapeHtml(s.strSchedule)} &bull; ${escapeHtml(s.strRoom)}</td>
                      <td>${formatPHP(s.intUnits * s.curPerUnitFee + s.curLabFee)}</td>
                      <td>
                        ${activeStudent ? `<button class="btn btn-danger btn-sm" onclick="window.JOIApp.dropSubject(${s.lngLoadID})">Drop</button>` : 'Read-only'}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Available Course Section Offerings (Real-Time Capacity &amp; Prerequisite Check)</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Subject Code</th>
                    <th>Subject Title</th>
                    <th>Section</th>
                    <th>Units</th>
                    <th>Prerequisite</th>
                    <th>Schedule &amp; Room</th>
                    <th>Professor</th>
                    <th>Section Capacity (NFR-005)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${b.allSections.map((sec) => {
                    const isFull = sec.intEnrolledCount >= sec.intMaxCapacity;
                    const alreadyIn = enrolledIds.has(sec.lngSectionID);
                    const hasIncBlock = stu.ysnHasINC && sec.strPrerequisiteCode !== 'NONE' && stu.strINCSubject.includes(sec.strPrerequisiteCode);
                    return `
                      <tr>
                        <td><strong>${escapeHtml(sec.strSubjectCode)}</strong></td>
                        <td>${escapeHtml(sec.strSubjectTitle)}</td>
                        <td><span class="badge badge-navy">${escapeHtml(sec.strSectionName)}</span></td>
                        <td>${sec.intUnits}</td>
                        <td><code>${escapeHtml(sec.strPrerequisiteCode)}</code></td>
                        <td>${escapeHtml(sec.strSchedule)}<br/><small style="color:#64748b;">${escapeHtml(sec.strRoom)}</small></td>
                        <td>${escapeHtml(sec.strProfessorName || 'TBA')}</td>
                        <td>
                          <span class="badge ${isFull ? 'badge-danger' : 'badge-success'}">
                            ${sec.intEnrolledCount} / ${sec.intMaxCapacity} ${isFull ? 'LOCKED' : 'OPEN'}
                          </span>
                        </td>
                        <td>
                          ${alreadyIn
                            ? `<span class="badge badge-info">Added</span>`
                            : `<button class="btn ${isFull || hasIncBlock ? 'btn-outline' : 'btn-primary'} btn-sm" onclick="window.JOIApp.enrollSubject(${sec.lngSectionID})">
                                ${isFull ? 'Locked' : (hasIncBlock ? 'Blocked by INC' : '+ Add Section')}
                              </button>`
                          }
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        ${b.curriculum ? renderCurriculumPanel({ [stu.strCourseCode]: b.curriculum }, [stu.strCourseCode], `${stu.strCourseCode} — Official Program Curriculum`) : ''}
      `;
    } else if (state.studentTab === 'payments') {
      const latestPayment = b.payments.find((payment) => payment.strReceiptStoragePath) || null;
      const selectedPaymentMethod = latestPayment?.strPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)'
        ? 'QR Ph Dynamic (All Banks / InstaPay)'
        : 'QR Ph Dynamic (GCash)';
      const selectedQrImage = selectedPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)'
        ? '/assets/onlinepayment-all-banks.png'
        : '/assets/onlinepayment.jpg';

      const formatPaymentDateTime = (iso) => {
        if (!iso) return 'Not available';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        return `${datePart} • ${timePart}`;
      };

      const classifyPaymentBucket = (statusStr) => {
        const s = String(statusStr || '').toLowerCase();
        if (s.includes('paid') || s.includes('verified') || s.includes('approved')) return 'PAID';
        if (s.includes('fail') || s.includes('reject')) return 'FAILED';
        return 'PENDING';
      };

      const paidCount = b.payments.filter((p) => classifyPaymentBucket(p.strStatus) === 'PAID').length;
      const pendingCount = b.payments.filter((p) => classifyPaymentBucket(p.strStatus) === 'PENDING').length;
      const failedCount = b.payments.filter((p) => classifyPaymentBucket(p.strStatus) === 'FAILED').length;
      const activePayFilter = state.studentPaymentStatusFilter || 'ALL';
      const filteredPayments = activePayFilter === 'ALL'
        ? b.payments
        : b.payments.filter((p) => classifyPaymentBucket(p.strStatus) === activePayFilter);

      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Online QR Payment &amp; Itemized Financial Assessment Breakdown</h3>
            <span class="badge ${assess.balance === 0 ? 'badge-success' : 'badge-warning'}" data-student-payment-balance>
              ${assess.balance === 0 ? 'Fully Settled' : `Outstanding: ${formatPHP(assess.balance)}`}
            </span>
          </div>
          <div class="panel-body">
            ${latestPayment ? `
              <div class="stu-latest-pay-card">
                <div class="stu-latest-pay-head">
                  <div class="stu-latest-pay-title-wrap">
                    <strong>Latest Payment Submission</strong>
                    ${latestPayment.strStatus === 'Pending Verification'
                      ? '<span class="stu-latest-pay-note">&bull; Your receipt is awaiting Finance review.</span>'
                      : ''}
                  </div>
                  <div class="stu-latest-pay-head-actions">
                    <span class="badge ${paymentStatusBadgeClass(latestPayment.strStatus)}" data-payment-status-id="${Number(latestPayment.lngPaymentID)}">
                      ${escapeHtml(paymentStatusLabel(latestPayment.strStatus))}
                    </span>
                    ${activeStudent && classifyPaymentBucket(latestPayment.strStatus) === 'PENDING' ? `
                      <button
                        type="button"
                        class="btn btn-outline btn-sm stu-cancel-pay-btn"
                        onclick="window.JOIApp.cancelStudentQRPayment(${Number(latestPayment.lngPaymentID)}, '${escapeHtml(latestPayment.strReferenceNo || '')}')"
                      >Undo / Cancel Submission</button>
                    ` : ''}
                  </div>
                </div>
                <div class="stu-latest-pay-grid">
                  <div class="stu-latest-pay-item">
                    <span class="stu-latest-pay-label">Amount Paid</span>
                    <span class="stu-latest-pay-val">${formatPHP(latestPayment.curAmount)}</span>
                  </div>
                  <div class="stu-latest-pay-item">
                    <span class="stu-latest-pay-label">Payment Method</span>
                    <span class="stu-latest-pay-val">${escapeHtml(latestPayment.strPaymentMethod)}</span>
                  </div>
                  <div class="stu-latest-pay-item">
                    <span class="stu-latest-pay-label">Date Submitted</span>
                    <span class="stu-latest-pay-val">${escapeHtml(formatPaymentDateTime(latestPayment.dteCreated))}</span>
                  </div>
                  <div class="stu-latest-pay-item">
                    <span class="stu-latest-pay-label">Uploaded Receipt</span>
                    <div class="stu-latest-receipt-cell">
                      ${latestPayment.strReceiptUrl ? `
                        <a href="${escapeHtml(latestPayment.strReceiptUrl)}" target="_blank" rel="noopener noreferrer" class="stu-receipt-thumb-link" title="Open uploaded receipt">
                          <img src="${escapeHtml(latestPayment.strReceiptUrl)}" alt="Submitted payment receipt" class="stu-receipt-thumb" />
                        </a>
                        <a href="${escapeHtml(latestPayment.strReceiptUrl)}" target="_blank" rel="noopener noreferrer" class="stu-receipt-file-link">
                          ${escapeHtml(latestPayment.strReceiptFileName || 'View receipt')}
                        </a>
                      ` : `<span class="stu-latest-pay-val">${escapeHtml(latestPayment.strReceiptFileName || 'No receipt attached')}</span>`}
                    </div>
                  </div>
                </div>
              </div>
            ` : ''}

            <div class="stu-pay-layout">
              <div class="stu-qr-box">
                <div class="stu-qr-heading">JOI ACADEMY DYNAMIC QR PH</div>
                <div class="stu-qr-frame">
                  <img id="qr-payment-image" src="${selectedQrImage}" alt="${escapeHtml(selectedPaymentMethod)} payment QR code" class="stu-qr-img" />
                </div>
                <div class="stu-qr-channel">
                  <span id="qr-payment-channel-label" class="badge badge-navy">${escapeHtml(selectedPaymentMethod)}</span>
                </div>
              </div>

              <div class="stu-pay-right">
                <div class="stu-ledger-card">
                  <h4 class="stu-subcard-title">Itemized Semester Fee Breakdown</h4>
                  <table class="mcl-table stu-ledger-table">
                    <tbody>
                      <tr>
                        <td>Tuition Fees (${totalUnits} Credit ${totalUnits === 1 ? 'Unit' : 'Units'} &times; PHP 1,850.00)</td>
                        <td class="stu-ledger-amt">${formatPHP(assess.tuitionTotal)}</td>
                      </tr>
                      <tr>
                        <td>Computer &amp; Engineering Laboratory Fees</td>
                        <td class="stu-ledger-amt">${formatPHP(assess.labTotal)}</td>
                      </tr>
                      <tr>
                        <td>Miscellaneous, Library, Medical &amp; Registration Fees</td>
                        <td class="stu-ledger-amt">${formatPHP(assess.miscFee)}</td>
                      </tr>
                      <tr class="stu-ledger-gross">
                        <td><strong>Gross Semester Assessment</strong></td>
                        <td class="stu-ledger-amt"><strong>${formatPHP(assess.grossAssessment)}</strong></td>
                      </tr>
                      <tr>
                        <td>Less: Verified QR Payments</td>
                        <td data-student-verified-payments class="stu-ledger-amt stu-ledger-paid">- ${formatPHP(assess.verifiedPayments)}</td>
                      </tr>
                      <tr class="stu-ledger-net">
                        <td><strong>Net Outstanding Balance</strong></td>
                        <td data-student-outstanding class="stu-ledger-amt" style="font-weight:800;font-size:15px;color:${assess.balance > 0 ? '#b45309' : '#157347'};">${formatPHP(assess.balance)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                ${activeStudent ? `
                  <div class="stu-receipt-card">
                    <h4 class="stu-subcard-title">Submit QR Payment Transaction Receipt</h4>
                    <div class="stu-receipt-grid">
                      <div class="form-field">
                        <label for="qr-pay-amount">Amount Paid (PHP) <span style="color:#dc2626;">*</span></label>
                        <input id="qr-pay-amount" type="text" inputmode="decimal" required placeholder="e.g. 5000.00" oninput="window.JOIApp.sanitizePaymentAmount(this)" />
                      </div>
                      <div class="form-field">
                        <label for="qr-pay-ref">Reference / Transaction Number <span style="color:#dc2626;">*</span></label>
                        <input id="qr-pay-ref" type="text" required maxlength="64" placeholder="e.g. GCASH-9021847521" oninput="window.JOIApp.sanitizePaymentReference(this)" />
                      </div>
                      <div class="form-field">
                        <label for="qr-pay-method">Payment Method</label>
                        <select id="qr-pay-method" onchange="window.JOIApp.updatePaymentQR(this.value)">
                          <option value="QR Ph Dynamic (GCash)" ${selectedPaymentMethod === 'QR Ph Dynamic (GCash)' ? 'selected' : ''}>QR Ph Dynamic (GCash)</option>
                          <option value="QR Ph Dynamic (All Banks / InstaPay)" ${selectedPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)' ? 'selected' : ''}>QR Ph Dynamic (All Banks / InstaPay)</option>
                        </select>
                      </div>
                      <div class="form-field">
                        <label for="qr-pay-receipt">Upload Receipt / Screenshot (PNG, JPG, WebP, or PDF) <span style="color:#dc2626;">*</span></label>
                        <input id="qr-pay-receipt" type="file" required accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf" onchange="window.JOIApp.previewStudentReceipt(this)" />
                        <small style="color:#64748b;">PNG, JPG, WebP, or PDF; max 3 MB.</small>
                        <div id="qr-pay-receipt-preview" class="stu-receipt-preview-box" style="display:none;">
                          <img id="qr-pay-receipt-preview-image" alt="Receipt preview" style="width:44px;height:44px;object-fit:cover;border:1px solid #cbd5e1;border-radius:6px;flex-shrink:0;" />
                          <span id="qr-pay-receipt-file-name" class="stu-receipt-preview-name"></span>
                          <button
                            type="button"
                            class="stu-remove-file-btn"
                            title="Remove / Undo selected file"
                            aria-label="Remove selected file"
                            onclick="window.JOIApp.removeStudentReceiptFile()"
                          >&times; Remove</button>
                        </div>
                      </div>
                    </div>
                    <div class="stu-receipt-submit-row">
                      <button type="button" class="btn btn-primary" onclick="window.JOIApp.submitStudentQRPayment()">
                        Submit QR Payment Receipt for Finance Verification
                      </button>
                    </div>
                  </div>
                ` : '<p style="margin:0;color:#64748b;">This historical student account is read-only; payment actions are unavailable.</p>'}
              </div>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Submitted QR Payment History</h3>
          </div>
          <div class="panel-body">
            <div class="mcl-controls-bar">
              <div class="mcl-selectors">
                <div class="mcl-field">
                  <label for="stu-pay-status-filter">Status Filter</label>
                  <select id="stu-pay-status-filter" onchange="window.JOIApp.setStudentPaymentFilter(this.value)">
                    <option value="ALL" ${activePayFilter === 'ALL' ? 'selected' : ''}>All (${b.payments.length})</option>
                    <option value="PAID" ${activePayFilter === 'PAID' ? 'selected' : ''}>Paid / Approved (${paidCount})</option>
                    <option value="PENDING" ${activePayFilter === 'PENDING' ? 'selected' : ''}>For Approval (${pendingCount})</option>
                    <option value="FAILED" ${activePayFilter === 'FAILED' ? 'selected' : ''}>Failed / Rejected (${failedCount})</option>
                  </select>
                </div>
              </div>
              <div class="mcl-summary-bar" style="margin-bottom:0;">
                <span class="mcl-stat-pill mcl-stat-total">Showing: ${filteredPayments.length}</span>
                <span class="mcl-stat-pill dw-stat-students">Paid / Approved: ${paidCount}</span>
                <span class="mcl-stat-pill dw-stat-unassigned">For Approval: ${pendingCount}</span>
                ${failedCount > 0 ? `<span class="mcl-stat-pill dg-stat-returned">Failed: ${failedCount}</span>` : ''}
              </div>
            </div>

            <div class="mcl-sheet fg-sheet">
              <div class="data-table-wrap">
                <table class="mcl-table stu-pay-table">
                  <thead>
                    <tr>
                      <th class="mcl-col-num">#</th>
                      <th class="stu-pay-col-ref">Reference No.</th>
                      <th class="stu-pay-col-date">Date Submitted</th>
                      <th class="stu-pay-col-method">Payment Method</th>
                      <th class="stu-pay-col-amt">Amount</th>
                      <th class="stu-pay-col-receipt">Receipt File</th>
                      <th class="stu-pay-col-status">Status</th>
                      <th class="stu-pay-col-remarks">Verified By / Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredPayments.length === 0 ? `
                      <tr class="mcl-empty-row"><td colspan="8">No payment transactions match the selected filter.</td></tr>
                    ` : filteredPayments.map((p, idx) => `
                      <tr>
                        <td class="mcl-col-num">${idx + 1}</td>
                        <td class="stu-pay-col-ref"><code>${escapeHtml(p.strReferenceNo || '—')}</code></td>
                        <td class="stu-pay-col-date">${escapeHtml(formatPaymentDateTime(p.dteCreated))}</td>
                        <td class="stu-pay-col-method">${escapeHtml(p.strPaymentMethod || '—')}</td>
                        <td class="stu-pay-col-amt"><strong>${formatPHP(p.curAmount)}</strong></td>
                        <td class="stu-pay-col-receipt">
                          ${p.strReceiptUrl
                            ? `<a class="btn btn-outline btn-sm app-doc-link" href="${escapeHtml(p.strReceiptUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(p.strReceiptFileName || 'View receipt')}">View Receipt</a>`
                            : `<span style="color:#64748b;font-size:12px;">${escapeHtml(p.strReceiptFileName || 'No file')}</span>`}
                        </td>
                        <td class="stu-pay-col-status">
                          <div class="stu-pay-status-cell">
                            <span class="badge ${paymentStatusBadgeClass(p.strStatus)}" data-payment-status-id="${Number(p.lngPaymentID)}">
                              ${escapeHtml(paymentStatusLabel(p.strStatus))}
                            </span>
                            ${activeStudent && classifyPaymentBucket(p.strStatus) === 'PENDING' ? `
                              <button
                                type="button"
                                class="btn btn-outline btn-sm stu-cancel-pay-btn"
                                onclick="window.JOIApp.cancelStudentQRPayment(${Number(p.lngPaymentID)}, '${escapeHtml(p.strReferenceNo || '')}')"
                              >Undo / Cancel</button>
                            ` : ''}
                          </div>
                        </td>
                        <td class="stu-pay-col-remarks">
                          <strong>${escapeHtml(p.strVerifierName || 'Pending Finance Review')}</strong>
                          ${p.strRemarks ? `<div class="rml-room-sub">${escapeHtml(p.strRemarks)}</div>` : ''}
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'documents') {
      const documentCategories = [
        ['form-138', 'Form 138'],
        ['good-moral', 'Certificate of Good Moral Character'],
        ['birth-certificate', 'Birth Certificate']
      ];

      const formatDocDateTime = (iso) => {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        return `${datePart} • ${timePart}`;
      };

      const docStatusBadgeClass = (st) => {
        const s = String(st || '').toLowerCase();
        if (s === 'approved' || s === 'verified') return 'badge-success';
        if (s === 'rejected') return 'badge-danger';
        if (s === 'not submitted') return 'badge-slate';
        return 'badge-warning';
      };

      const inferDocCategory = (doc) => {
        if (doc.strDocumentCategory) return doc.strDocumentCategory;
        const t = String(doc.strDocType || '').toLowerCase();
        if (t.includes('138') || t.includes('report card')) return 'form-138';
        if (t.includes('good moral')) return 'good-moral';
        if (t.includes('birth')) return 'birth-certificate';
        return 'other';
      };

      const cardSummaries = documentCategories.map(([category, label]) => {
        const submissions = b.documents
          .filter((document) => document.strDocumentCategory === category)
          .sort((a, bDoc) => Number(bDoc.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0));
        const latest = submissions[0];
        const status = latest?.strStoragePath ? latest.strStatus : 'Not Submitted';
        return { category, label, latest, status };
      });

      const verifiedCount = cardSummaries.filter((c) => ['Approved', 'Verified'].includes(c.status)).length;
      const actionRequiredCount = cardSummaries.filter((c) => ['Not Submitted', 'Rejected'].includes(c.status)).length;
      const pendingDocCount = cardSummaries.length - verifiedCount - actionRequiredCount;

      const activeCatFilter = state.studentDocCategoryFilter || 'ALL';
      const filteredDocs = activeCatFilter === 'ALL'
        ? b.documents
        : b.documents.filter((doc) => inferDocCategory(doc) === activeCatFilter);

      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Admission Documents &amp; Registrar Verification</h3>
            <span class="badge ${verifiedCount === 3 ? 'badge-success' : (actionRequiredCount > 0 ? 'badge-warning' : 'badge-navy')}">
              ${verifiedCount === 3
                ? '3 of 3 Verified'
                : `${verifiedCount} of 3 Verified${actionRequiredCount > 0 ? ` • ${actionRequiredCount} Action Required` : ` • ${pendingDocCount} Pending`}`}
            </span>
          </div>
          <div class="panel-body">
            <p class="app-section-hint">Accepted formats: PDF, PNG, or JPG (max 20 MB each). Rejected files can be replaced; every submission and review remains in history.</p>
            <div class="stu-doc-grid">
              ${cardSummaries.map(({ category, label, latest, status }) => {
                const canUpload = activeStudent && (!latest || ['Rejected', 'Not Submitted'].includes(status));
                const latestIsImage = latest && isImageDocument(latest);
                return `
                  <section class="stu-doc-card">
                    <div class="app-doc-card-head">
                      <h4 class="app-doc-title">${escapeHtml(label)}</h4>
                      <span class="badge ${docStatusBadgeClass(status)}">${escapeHtml(status)}</span>
                    </div>
                    <div class="stu-doc-card-body">
                      ${latest?.strStoragePath ? `
                        <div class="app-doc-filename" title="${escapeHtml(latest.strFileName || '')}">${escapeHtml(latest.strFileName || 'Uploaded file')}</div>
                        <div class="stu-doc-meta">
                          ${escapeHtml(formatDocDateTime(latest.dteUploaded))}${latest.strFileSize ? ` &bull; ${escapeHtml(latest.strFileSize)}` : ''}
                        </div>
                        ${latest.strFileUrl ? `
                          <div class="app-doc-actions">
                            <a class="btn btn-outline btn-sm app-doc-link" href="${escapeHtml(latest.strFileUrl)}" target="_blank" rel="noopener noreferrer">View Submitted File</a>
                          </div>
                          <details class="app-doc-preview">
                            <summary>Preview Submitted ${latestIsImage ? 'Image' : 'Document'}</summary>
                            ${latestIsImage
                              ? `<img src="${escapeHtml(latest.strFileUrl)}" alt="${escapeHtml(latest.strFileName || label)}" class="app-doc-preview-img" />`
                              : `<iframe title="${escapeHtml(label)} preview" src="${escapeHtml(latest.strFileUrl)}" class="app-doc-preview-frame"></iframe>`}
                          </details>
                        ` : ''}
                      ` : '<p class="stu-doc-empty">No file submitted. Legacy filename records are not treated as uploaded documents.</p>'}
                      ${latest?.strRemarks ? `<div class="app-doc-remarks"><strong>Registrar remarks:</strong> ${escapeHtml(latest.strRemarks)}</div>` : ''}
                    </div>
                    <div class="stu-doc-card-footer">
                      <label class="stu-doc-picker-label" for="stu-doc-file-${category}">Choose PDF, PNG, or JPG file</label>
                      <input id="stu-doc-file-${category}" class="stu-doc-file-input" type="file" accept="${ADMISSION_DOC_ACCEPT}" onchange="window.JOIApp.previewStudentDocument('${category}',this)" ${canUpload ? '' : 'disabled'} />
                      <a id="stu-doc-preview-${category}" class="stu-doc-selected-preview" style="display:none;" target="_blank" rel="noopener noreferrer">Preview selected file</a>
                      <button type="button" class="btn btn-primary btn-sm stu-doc-upload-btn" onclick="window.JOIApp.uploadStudentDocument('${category}')" ${canUpload ? '' : 'disabled'}>
                        ${status === 'Rejected' ? 'Replace Rejected Document' : 'Upload Document'}
                      </button>
                    </div>
                  </section>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>All Submissions &amp; Validation History</h3>
          </div>
          <div class="panel-body">
            <div class="mcl-controls-bar">
              <div class="mcl-selectors">
                <div class="mcl-field">
                  <label for="stu-doc-cat-filter">Category Filter</label>
                  <select id="stu-doc-cat-filter" onchange="window.JOIApp.setStudentDocCategoryFilter(this.value)">
                    <option value="ALL" ${activeCatFilter === 'ALL' ? 'selected' : ''}>All Categories (${b.documents.length})</option>
                    <option value="form-138" ${activeCatFilter === 'form-138' ? 'selected' : ''}>Form 138</option>
                    <option value="good-moral" ${activeCatFilter === 'good-moral' ? 'selected' : ''}>Certificate of Good Moral Character</option>
                    <option value="birth-certificate" ${activeCatFilter === 'birth-certificate' ? 'selected' : ''}>Birth Certificate</option>
                  </select>
                </div>
              </div>
              <div class="mcl-summary-bar" style="margin-bottom:0;">
                <span class="mcl-stat-pill mcl-stat-total">Showing: ${filteredDocs.length} of ${b.documents.length}</span>
              </div>
            </div>

            <div class="mcl-sheet fg-sheet">
              <div class="data-table-wrap">
                <table class="mcl-table stu-doc-table">
                  <thead>
                    <tr>
                      <th class="mcl-col-num">#</th>
                      <th class="stu-doc-col-cat">Category</th>
                      <th class="stu-doc-col-ver">Version</th>
                      <th class="stu-doc-col-file">File</th>
                      <th class="stu-doc-col-date">Uploaded</th>
                      <th class="stu-doc-col-status">Status</th>
                      <th class="stu-doc-col-remarks">Registrar Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredDocs.length === 0 ? `
                      <tr class="mcl-empty-row"><td colspan="7">No document submissions match the selected category.</td></tr>
                    ` : filteredDocs.map((document, idx) => {
                      const hasVersion = Boolean(document.intSubmissionVersion && document.strStoragePath);
                      const versionLabel = hasVersion ? `v${document.intSubmissionVersion}` : 'Legacy';
                      const effectiveStatus = document.strStoragePath ? document.strStatus : (document.strStatus || 'Not Submitted');
                      return `
                        <tr>
                          <td class="mcl-col-num">${idx + 1}</td>
                          <td class="stu-doc-col-cat"><strong>${escapeHtml(document.strDocType || 'Admission Document')}</strong></td>
                          <td class="stu-doc-col-ver">
                            <span class="badge ${hasVersion ? 'badge-navy' : 'badge-slate'}">${escapeHtml(versionLabel)}</span>
                          </td>
                          <td class="stu-doc-col-file">
                            ${document.strFileUrl
                              ? `<a class="btn btn-outline btn-sm app-doc-link" href="${escapeHtml(document.strFileUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(document.strFileName || '')}">${escapeHtml(document.strFileName || 'View File')}</a>`
                              : '<span class="stu-doc-legacy-note">Not Submitted — replace this legacy record</span>'}
                          </td>
                          <td class="stu-doc-col-date">${escapeHtml(formatDocDateTime(document.dteUploaded))}</td>
                          <td class="stu-doc-col-status">
                            <span class="badge ${docStatusBadgeClass(effectiveStatus)}">${escapeHtml(effectiveStatus)}</span>
                          </td>
                          <td class="stu-doc-col-remarks">${escapeHtml(document.strRemarks || '—')}</td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'profile') {
      const isLocked = stu.strStudentType === 'Returning'
        || ['Unofficially Enrolled', 'Officially Enrolled'].includes(String(stu.strLifecycleStatus || '').trim());

      const formatProfileDate = (raw) => {
        if (!raw) return 'Not specified';
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) return String(raw);
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      };

      const formatProfileDateTime = (raw) => {
        if (!raw) return '';
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) return String(raw);
        const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        return `${datePart} • ${timePart}`;
      };

      const cleanProfileVal = (val, fallback = 'Not provided') => {
        const s = String(val ?? '').trim();
        return s || fallback;
      };

      const fullStudentName = [stu.strTitle, stu.strFirstName, stu.strMiddleName, stu.strLastName]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(' ') || 'Not specified';

      const cityCounty = [stu.strCity, stu.strCounty]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(', ') || 'Not provided';

      const postCountry = [stu.strPostCode, stu.strCountry]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(' • ') || 'Not provided';

      const lastUpdatedFormatted = [
        cleanProfileVal(stu.strUpdatedBy, 'System'),
        formatProfileDateTime(stu.dtmLastChanged)
      ].filter(Boolean).join(' • ');

      const programLabel = b.course
        ? `${b.course.strCourseCode || ''} — ${b.course.strCourseDescription || ''}`.replace(/^ — /, '')
        : 'Not assigned';

      tabContent = `
        ${isLocked ? `
          <div class="alert-banner alert-info" role="status" style="margin-bottom:16px;">
            <div>
              <strong>Read-Only Profile Lock Active (FR-001):</strong>
              Personal, demographic, and academic profile details are locked for enrolled and returning students to preserve official Registrar records. To request profile corrections, contact the Office of the Registrar. You may update your account password below.
            </div>
            <span class="badge badge-navy">Read-Only</span>
          </div>
        ` : ''}

        <div class="panel-card">
          <div class="panel-header">
            <h3>Master Student Record (Read-Only)</h3>
            <span class="badge badge-navy">${escapeHtml(stu.strStudentNo || '—')}</span>
          </div>
          <div class="panel-body">
            <div class="app-info-sections">
              <section class="app-info-section">
                <h4 class="app-info-section-title">Identity &amp; Academic Info</h4>
                <div class="app-info-grid">
                  <div class="app-info-field">
                    <span class="app-info-label">Student ID / Student Number</span>
                    <span class="app-info-value"><code>#${stu.lngStudentID}</code> &bull; <code>${escapeHtml(stu.strStudentNo || '—')}</code></span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Full Name</span>
                    <span class="app-info-value">${escapeHtml(fullStudentName)}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Degree Program</span>
                    <span class="app-info-value">${escapeHtml(programLabel)}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Year Level</span>
                    <span class="app-info-value">Year ${escapeHtml(String(stu.intYearLevel || 1))} (${escapeHtml(cleanProfileVal(stu.strStudentType, 'Returning'))})</span>
                  </div>
                  ${!['Graduated', 'Dropped', 'Transferred'].includes(String(stu.strLifecycleStatus || '').trim()) ? `
                    <div class="app-info-field">
                      <span class="app-info-label">Student Classification / Type</span>
                      <span class="app-info-value">
                        <span class="badge ${stu.strRegistrationStatus === 'Irregular' ? 'badge-warning' : 'badge-success'}">${escapeHtml(stu.strRegistrationStatus === 'Irregular' ? 'Irregular' : 'Regular')}</span>
                      </span>
                    </div>
                  ` : ''}
                  <div class="app-info-field">
                    <span class="app-info-label">Active Semester &amp; Lifecycle Status</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu.strSemester, '1st Semester AY 2026-2027'))} &bull; ${escapeHtml(cleanProfileVal(stu.strLifecycleStatus, 'Unofficially Enrolled'))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Date of Birth</span>
                    <span class="app-info-value">${escapeHtml(formatProfileDate(stu.dtmDOB))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Sex</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu.strGender, 'Not specified'))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Date Enrolled</span>
                    <span class="app-info-value">${escapeHtml(formatProfileDate(stu.dtmEnrolled))}</span>
                  </div>
                  <div class="app-info-field app-info-field-wide">
                    <span class="app-info-label">Last Updated By</span>
                    <span class="app-info-value">${escapeHtml(lastUpdatedFormatted)}</span>
                  </div>
                </div>
              </section>

              <section class="app-info-section">
                <h4 class="app-info-section-title">Contact &amp; Residential Address</h4>
                <div class="app-info-grid">
                  <div class="app-info-field">
                    <span class="app-info-label">Email</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu['hypE-mailAddress']))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Telephone</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu.strTelephone))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Alt Telephone</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu.strAltTelephone))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Address 1</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu.strAddress1))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Address 2</span>
                    <span class="app-info-value">${escapeHtml(cleanProfileVal(stu.strAddress2))}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">City &amp; County</span>
                    <span class="app-info-value">${escapeHtml(cityCounty)}</span>
                  </div>
                  <div class="app-info-field">
                    <span class="app-info-label">Post Code &amp; Country</span>
                    <span class="app-info-value">${escapeHtml(postCountry)}</span>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header"><h3>Account Security</h3></div>
          <div class="panel-body">
            <div class="stu-security-grid">
              <div class="form-field">
                <label for="student-new-password">New Password</label>
                <div class="pw-toggle-wrap">
                  <input id="student-new-password" type="password" minlength="12" autocomplete="new-password" placeholder="Minimum 12 characters" />
                  <button type="button" class="pw-toggle-btn" aria-label="Toggle password visibility" aria-pressed="false" title="Show / Hide Password" onclick="window.JOIApp.toggleFieldPassword('student-new-password', this)">
                    ${renderPasswordEyeIcon(false)}
                  </button>
                </div>
              </div>
              <div class="form-field">
                <label for="student-confirm-password">Confirm New Password</label>
                <div class="pw-toggle-wrap">
                  <input id="student-confirm-password" type="password" minlength="12" autocomplete="new-password" placeholder="Re-enter new password" />
                  <button type="button" class="pw-toggle-btn" aria-label="Toggle password visibility" aria-pressed="false" title="Show / Hide Password" onclick="window.JOIApp.toggleFieldPassword('student-confirm-password', this)">
                    ${renderPasswordEyeIcon(false)}
                  </button>
                </div>
              </div>
              <div class="form-field rs-submit-cell">
                <button type="button" class="btn btn-primary rs-submit-btn" onclick="window.JOIApp.changeStudentPassword()">Update Password</button>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'contacts') {
      const notice = state.lastStudentInquiryNotice;
      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <div>
              <h3>Submit Student Inquiry or Concern</h3>
              <p class="stu-inquiry-subtitle">Need help with enrollment, subject loading, grades, or payments? Send a message directly to the concerned office.</p>
            </div>
          </div>
          <div class="panel-body">
            ${notice ? `
              <div class="alert-banner alert-info app-status-banner" role="status">
                <div>
                  <strong>Inquiry Sent (${escapeHtml(notice.category)}):</strong>
                  ${escapeHtml(notice.message)} &bull; <small>${escapeHtml(notice.sentAt)}</small>
                </div>
                <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.dismissStudentInquiryNotice()">Dismiss</button>
              </div>
            ` : ''}

            <div class="stu-inquiry-form">
              <div class="form-field stu-inquiry-cat-field">
                <label for="stu-inq-cat">Concern Category</label>
                <select id="stu-inq-cat">
                  <option value="Registrar / Subject Loading">Registrar / Subject Loading</option>
                  <option value="Finance / QR Payment">Finance / QR Payment</option>
                  <option value="Dean / Academic Advising">Dean / Academic Advising</option>
                  <option value="Admissions / Documents">Admissions / Documents</option>
                </select>
              </div>
              <div class="form-field">
                <label for="stu-inq-msg">Message Details</label>
                <textarea id="stu-inq-msg" class="stu-inquiry-textarea" rows="5" placeholder="Describe your inquiry, concern, or follow-up details clearly (include subject code, reference number, or document name if applicable)..."></textarea>
              </div>
              <div class="stu-inquiry-actions">
                <button type="button" class="btn btn-primary" onclick="window.JOIApp.submitStudentInquiry()">Send Inquiry to Office</button>
              </div>
            </div>
          </div>
        </div>

        ${(() => {
          const allContacts = b.contacts || [];
          const inquiryList = [];
          const repliesByParent = new Map();
          const statusesByParent = new Map();
          for (const c of allContacts) {
            const details = String(c.memContactDetails || '').trim();
            const statusMatch = /^\[Status\s+#(\d+)\s*\|\s*([^|\]]+)\|\s*(Done|Open)\]\s*([\s\S]*)$/i.exec(details);
            if (statusMatch) {
              const pid = String(statusMatch[1]);
              if (!statusesByParent.has(pid)) statusesByParent.set(pid, []);
              statusesByParent.get(pid).push({
                id: Number(c.lngContactID),
                status: statusMatch[3].trim().toLowerCase() === 'done' ? 'Done' : 'Open',
                date: c.dteContactDate,
                staff: c.strEmpName || 'University Staff'
              });
              continue;
            }
            const replyMatch = /^\[Reply\s+#(\d+)\s*\|\s*([^\]]+)\]\s*([\s\S]*)$/i.exec(details);
            if (replyMatch) {
              const pid = String(replyMatch[1]);
              if (!repliesByParent.has(pid)) repliesByParent.set(pid, []);
              repliesByParent.get(pid).push({
                id: Number(c.lngContactID),
                office: replyMatch[2].trim(),
                message: replyMatch[3].trim(),
                date: c.dteContactDate,
                staff: c.strEmpName || 'University Staff'
              });
              continue;
            }
            const officeMatch = /^\[(Registrar \/ Subject Loading|Finance \/ QR Payment|Dean \/ Academic Advising|Admissions \/ Documents)\]\s*([\s\S]*)$/i.exec(details);
            if (officeMatch) {
              inquiryList.push({
                id: c.lngContactID,
                office: officeMatch[1].trim(),
                message: officeMatch[2].trim(),
                date: c.dteContactDate
              });
            }
          }
          inquiryList.sort((a, bItem) => Number(bItem.id) - Number(a.id));
          return `
            <div class="panel-card" style="margin-top:18px;">
              <div class="panel-header">
                <h3>My Inquiry History &amp; Office Replies</h3>
                <span class="badge badge-navy">${inquiryList.length} Inquir${inquiryList.length === 1 ? 'y' : 'ies'}</span>
              </div>
              <div class="panel-body">
                ${inquiryList.length === 0
                  ? '<p style="color:#64748b;margin:0;">You have not submitted any inquiries yet. Use the form above to message a university office.</p>'
                  : inquiryList.map((inq) => {
                      const replies = (repliesByParent.get(String(inq.id)) || []).slice().sort((a, bItem) => a.id - bItem.id);
                      const statusEvents = (statusesByParent.get(String(inq.id)) || []).slice().sort((a, bItem) => a.id - bItem.id);
                      const latestStatus = statusEvents[statusEvents.length - 1] || null;
                      const isDone = latestStatus && latestStatus.status === 'Done';
                      const statusCls = isDone ? 'badge-success' : (replies.length > 0 ? 'badge-info' : 'badge-warning');
                      const statusText = isDone ? 'Done / Resolved' : (replies.length > 0 ? 'Replied' : 'Open / Awaiting Reply');
                      const borderColor = isDone ? '#157347' : (replies.length > 0 ? '#102A4C' : '#C9A227');
                      return `
                        <div style="border:1px solid #cbd5e1;border-left:4px solid ${borderColor};border-radius:8px;padding:12px 14px;margin-bottom:12px;background:#f8fafc;">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                            <div>
                              <span class="badge badge-info">${escapeHtml(inq.office)}</span>
                              <small style="color:#64748b;margin-left:8px;">#${inq.id} &bull; ${escapeHtml(formatSubmittedDate(inq.date))}</small>
                            </div>
                            <span class="badge ${statusCls}">${statusText}</span>
                          </div>
                          <div style="font-size:13.5px;color:#0f172a;white-space:pre-wrap;">${escapeHtml(inq.message)}</div>
                          ${isDone ? `
                            <div style="margin-top:8px;font-size:12px;font-weight:600;color:#157347;">
                              &#10003; Marked Done by ${escapeHtml(latestStatus.staff)} &bull; ${escapeHtml(formatSubmittedDate(latestStatus.date))}
                            </div>
                          ` : ''}
                          ${replies.length > 0 ? `
                            <div style="margin-top:10px;padding-top:10px;border-top:1px dashed #cbd5e1;display:flex;flex-direction:column;gap:8px;">
                              ${replies.map((r) => `
                                <div style="background:#ffffff;border:1px solid #d1fae5;border-radius:6px;padding:8px 10px;">
                                  <div style="font-size:11.5px;font-weight:700;color:#157347;margin-bottom:3px;">
                                    ${escapeHtml(r.office)} Reply &mdash; ${escapeHtml(r.staff)} &bull; ${escapeHtml(formatSubmittedDate(r.date))}
                                  </div>
                                  <div style="font-size:13px;color:#1e293b;white-space:pre-wrap;">${escapeHtml(r.message)}</div>
                                </div>
                              `).join('')}
                            </div>
                          ` : ''}
                        </div>
                      `;
                    }).join('')}
              </div>
            </div>
          `;
        })()}
      `;
    }

    return `
      <div class="portal-shell">
        <div class="portal-topbar">
          <div class="portal-brand">
            <img src="/assets/crest.png" alt="JOI Crest" />
            <div>
              <h1>Jewel of Intellect Academy &mdash; Online Student Portal</h1>
              <p>Welcome <strong>${escapeHtml(stu.strFirstName)} ${escapeHtml(stu.strLastName)}</strong> (${escapeHtml(stu.strStudentNo)})</p>
            </div>
          </div>
          <div class="portal-user-controls">
            <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.refreshCurrentPortal()" title="Refresh latest updates without signing out">&#x21bb; Refresh</button>
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.logout()">Sign Out</button>
          </div>
        </div>

        <div class="portal-container">
          <div class="portal-tabs">
            ${tabs.map((t) => `
              <button class="portal-tab-btn ${state.studentTab === t.id ? 'active' : ''}" onclick="window.JOIApp.setStudentTab('${t.id}')">
                <span>${escapeHtml(t.label)}</span>
                ${t.count !== undefined ? `<span class="tab-count-pill">${t.count}</span>` : ''}
              </button>
            `).join('')}
          </div>

          ${tabContent}
        </div>
      </div>
    `;
  }

  // =========================================================================
  // VIEW 7: SCHOOL ACCESS PORTAL (Strict RBAC & Tab Isolation)
  // =========================================================================
  function renderRegistrarLifecycleTab(ov) {
    const activeTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === state.staffTab);
    const page = state.registrarPage;
    if (!activeTab) return '';
    const filters = state.registrarFilters;
    const profile = state.registrarProfile;
    const student = profile?.bundle?.student;
    const profileDocuments = profile?.bundle?.documents || [];

    const renderProfile = () => {
      if (!student) return '';
      const education = student.jsonEducationalBg || {};
      const family = student.jsonFamilyInfo || {};
      const fullName = [student.strTitle, student.strFirstName, student.strMiddleName, student.strLastName].filter(Boolean).join(' ').trim() || `${student.strFirstName || ''} ${student.strLastName || ''}`.trim();
      const residentialAddress = [student.strAddress1, student.strAddress2, student.strCity, student.strPostCode].filter(Boolean).join(', ') || '—';
      const programDisplay = [student.strCourseCode, student.strCourseDescription].filter(Boolean).join(' — ') || '—';
      const gwaHonorsDisplay = [education.gwa, education.honors && education.honors !== 'None' ? education.honors : null].filter(Boolean).join(' — ') || '—';
      const fatherDisplay = [family.fatherName, family.fatherOccupation].filter(Boolean).join(' — ') || '—';
      const motherDisplay = [family.motherName, family.motherOccupation].filter(Boolean).join(' — ') || '—';
      const lifecycleCls = student.strLifecycleStatus === 'Officially Enrolled'
        ? 'badge-success'
        : (student.strLifecycleStatus === 'Graduated'
          ? 'badge-navy'
          : (student.strLifecycleStatus === 'Dropped' ? 'badge-danger' : 'badge-warning'));
      const admissionStatus = profile.application?.strAdmissionStatus || '—';
      const admissionCls = admissionStatus === 'Approved'
        ? 'badge-success'
        : (admissionStatus === 'Rejected' ? 'badge-danger' : 'badge-warning');

      return `
        <div class="panel-card csp-master-card">
          <div class="csp-header">
            <div class="csp-header-top">
              <div>
                <h3 class="csp-title">Student Profile &mdash; ${escapeHtml(student.strLastName)}, ${escapeHtml(student.strFirstName)}</h3>
                <div class="csp-pills-row">
                  <span class="csp-pill"><strong>Student ID:</strong> <code>${escapeHtml(student.strStudentNo || '—')}</code></span>
                  <span class="csp-pill"><strong>Application Ref:</strong> <code>${escapeHtml(profile.application?.strApplicationReference || '—')}</code></span>
                  <span class="csp-pill"><strong>Lifecycle Status:</strong> <span class="badge ${lifecycleCls}">${escapeHtml(student.strLifecycleStatus || '—')}</span></span>
                  ${!['Graduated', 'Dropped', 'Transferred'].includes(String(student.strLifecycleStatus || '').trim()) ? `
                    <span class="csp-pill"><strong>Student Classification / Type:</strong> <span class="badge ${student.strRegistrationStatus === 'Irregular' ? 'badge-warning' : 'badge-success'}">${escapeHtml(student.strRegistrationStatus === 'Irregular' ? 'Irregular' : 'Regular')}</span></span>
                  ` : ''}
                  <span class="csp-pill"><strong>Admission:</strong> <span class="badge ${admissionCls}">${escapeHtml(admissionStatus)}</span></span>
                </div>
              </div>
              <button class="btn btn-outline btn-sm" onclick="window.JOIApp.closeRegistrarProfile()">Close</button>
            </div>
          </div>

          <div class="panel-body csp-body">
            <div class="csp-section-card">
              <div class="csp-section-head">Personal &amp; Contact Information</div>
              <div class="csp-grid-3">
                <div class="csp-field">
                  <span class="csp-label">Full Name</span>
                  <span class="csp-value">${escapeHtml(fullName)}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Date of Birth</span>
                  <span class="csp-value">${escapeHtml(student.dtmDOB || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Sex</span>
                  <span class="csp-value">${escapeHtml(student.strGender || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Email Address</span>
                  <span class="csp-value csp-break">
                    ${escapeHtml(student['hypE-mailAddress'] || '—')}
                    ${profile.application ? `<span class="badge ${profile.application.emailVerified ? 'badge-success' : 'badge-warning'}" style="margin-left:6px;font-size:11px;">${profile.application.emailVerified ? 'Email Verified' : 'Unverified'}</span>` : ''}
                  </span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Mobile Telephone</span>
                  <span class="csp-value">${escapeHtml(student.strTelephone || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Alternate Telephone</span>
                  <span class="csp-value">${escapeHtml(student.strAltTelephone || '—')}</span>
                </div>
                <div class="csp-field csp-span-2">
                  <span class="csp-label">Residential Address</span>
                  <span class="csp-value">${escapeHtml(residentialAddress)}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Registrar Remarks</span>
                  <span class="csp-value">${escapeHtml(profile.application?.strRegistrarRemarks || '—')}</span>
                </div>
              </div>
            </div>

            <div class="csp-section-card">
              <div class="csp-section-head">Academic &amp; Enrollment Information</div>
              <div class="csp-grid-3">
                <div class="csp-field">
                  <span class="csp-label">Degree Program</span>
                  <span class="csp-value">${escapeHtml(programDisplay)}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Year Level</span>
                  <span class="csp-value">Year ${escapeHtml(student.intYearLevel || '1')}</span>
                </div>
                ${!['Graduated', 'Dropped', 'Transferred'].includes(String(student.strLifecycleStatus || '').trim()) ? `
                  <div class="csp-field">
                    <span class="csp-label">Student Classification / Type</span>
                    <span class="csp-value">
                      <span class="badge ${student.strRegistrationStatus === 'Irregular' ? 'badge-warning' : 'badge-success'}">${escapeHtml(student.strRegistrationStatus === 'Irregular' ? 'Irregular' : 'Regular')}</span>
                    </span>
                  </div>
                ` : ''}
                <div class="csp-field">
                  <span class="csp-label">Academic Term</span>
                  <span class="csp-value">${escapeHtml(student.strSemester || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Applicant Classification</span>
                  <span class="csp-value">${escapeHtml(student.strApplicantClassification || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">LRN</span>
                  <span class="csp-value"><code>${escapeHtml(education.lrn || '—')}</code></span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">GWA / Honors</span>
                  <span class="csp-value">${escapeHtml(gwaHonorsDisplay)}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Last School Attended</span>
                  <span class="csp-value">${escapeHtml(education.highSchool || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">SHS Track / Strand</span>
                  <span class="csp-value">${escapeHtml(education.strand || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Year Graduated</span>
                  <span class="csp-value">${escapeHtml(education.gradYear || '—')}</span>
                </div>
              </div>
            </div>

            <div class="csp-section-card">
              <div class="csp-section-head">Family &amp; Emergency Contact</div>
              <div class="csp-grid-3">
                <div class="csp-field">
                  <span class="csp-label">Father's Name &amp; Occupation</span>
                  <span class="csp-value">${escapeHtml(fatherDisplay)}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Mother's Name &amp; Occupation</span>
                  <span class="csp-value">${escapeHtml(motherDisplay)}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Household Income</span>
                  <span class="csp-value">${escapeHtml(family.annualIncome || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Emergency Contact Person</span>
                  <span class="csp-value">${escapeHtml(family.emergencyContactName || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Relationship</span>
                  <span class="csp-value">${escapeHtml(family.emergencyContactRelation || '—')}</span>
                </div>
                <div class="csp-field">
                  <span class="csp-label">Emergency Contact Number</span>
                  <span class="csp-value">${escapeHtml(family.emergencyContactPhone || '—')}</span>
                </div>
              </div>
            </div>

            ${profile.requirements ? `
              <div class="alert-banner ${profile.requirements.canConfirm ? 'alert-info' : 'alert-inc'} csp-requirements-card">
                <div style="width:100%;">
                  <strong>Outstanding Enrollment Requirements</strong>
                  ${profile.requirements.requirements.length ? `
                    <ul class="csp-req-list">
                      ${profile.requirements.requirements.map((reqItem) => `<li>${escapeHtml(reqItem)}</li>`).join('')}
                    </ul>
                  ` : '<p style="margin:6px 0 0;">All required documents, academic, subject, and financial checks are complete.</p>'}
                </div>
              </div>
            ` : ''}

            ${profile.lifecycleHistory?.length ? `
              <div class="csp-section-card">
                <div class="csp-section-head">Lifecycle History</div>
                <div class="data-table-wrap">
                  <table class="data-table csp-lifecycle-table">
                    <thead>
                      <tr>
                        <th style="width:18%;">From Status</th>
                        <th style="width:19%;">To Status</th>
                        <th style="width:43%;">Reason / Remarks</th>
                        <th style="width:20%;">Date Changed</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${profile.lifecycleHistory.map((item) => `
                        <tr>
                          <td>${escapeHtml(item.strFromStatus || 'New')}</td>
                          <td><strong>${escapeHtml(item.strToStatus || '—')}</strong></td>
                          <td class="csp-wrap-cell">${escapeHtml(item.strReason || '—')}</td>
                          <td>${escapeHtml(formatSubmittedDate(item.dtmChanged) || item.dtmChanged || '—')}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            ` : ''}

            <div class="csp-section-card">
              <div class="csp-section-head">Admission Documents &amp; Review History</div>
              <div class="data-table-wrap"><table class="data-table">
                <thead><tr><th>Category / Version</th><th>File</th><th>Uploaded</th><th>Status</th><th>Registrar Remarks</th><th>Review</th></tr></thead>
                <tbody>
                  ${profileDocuments.map((document) => {
                    const history = (profile.documentHistory || []).filter((entry) => Number(entry.lngDocID) === Number(document.lngDocID));
                    return `<tr>
                      <td>${escapeHtml(document.strDocType)}<br/><small>Version ${escapeHtml(document.intSubmissionVersion || '—')}</small></td>
                      <td>${registrarDocumentFileCell(document)}</td>
                      <td>${escapeHtml(formatSubmittedDate(document.dteUploaded) || '—')}</td>
                      <td><span class="badge ${document.strStatus === 'Approved' ? 'badge-success' : (document.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning')}">${escapeHtml(document.strStatus)}</span></td>
                      <td class="csp-wrap-cell">${escapeHtml(document.strRemarks || '—')}<br/><small>${history.map((entry) => `${escapeHtml(entry.strAction)}: ${escapeHtml(entry.strStatus)} — ${escapeHtml(entry.strRemarks || '')}`).join('<br/>')}</small></td>
                      <td>${document.strStoragePath && ['Pending', 'Rejected'].includes(document.strStatus) ? `
                        <input id="doc-review-remarks-${document.lngDocID}" type="text" placeholder="Required rejection reason" />
                        <button class="btn btn-success btn-sm" onclick="window.JOIApp.registrarReviewDoc(${document.lngDocID}, 'Approved')">Approve</button>
                        <button class="btn btn-danger btn-sm" onclick="window.JOIApp.registrarReviewDoc(${document.lngDocID}, 'Rejected')">Reject</button>
                      ` : '—'}</td>
                    </tr>`;
                  }).join('') || '<tr><td colspan="6">No document submissions yet.</td></tr>'}
                </tbody>
              </table></div>
            </div>

            <div class="csp-section-card">
              <div class="csp-section-head">Financial &amp; Payment History</div>
              <p style="margin:0 0 10px;font-size:13.5px;color:#334155;">
                Base / Gross Assessment: <strong>${formatPHP(profile.bundle.assessment?.grossAssessment ?? student.curCourseCost ?? 0)}</strong>
                &bull; Verified Payments: <strong style="color:#15803d;">${formatPHP(profile.bundle.assessment?.verifiedPayments ?? 0)}</strong>
                &bull; Outstanding Balance: <strong>${formatPHP(student.curOutstandingBalance)}</strong>
                &bull; Current Lifecycle: <strong>${escapeHtml(student.strLifecycleStatus)}</strong>
              </p>
              ${profile.bundle.payments.length ? `
                <div class="data-table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Reference No.</th>
                        <th>Amount</th>
                        <th>Receipt</th>
                        <th>Status</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${profile.bundle.payments.map((payment) => `
                        <tr>
                          <td>${escapeHtml(formatSubmittedDate(payment.dteCreated))}</td>
                          <td><code>${escapeHtml(payment.strReferenceNo || '—')}</code></td>
                          <td><strong>${formatPHP(payment.curAmount)}</strong></td>
                          <td>${payment.strReceiptUrl ? `<a class="btn btn-outline btn-sm app-doc-link" href="${escapeHtml(payment.strReceiptUrl)}" target="_blank" rel="noopener noreferrer">View</a>` : '—'}</td>
                          <td><span class="badge ${paymentStatusBadgeClass(payment.strStatus)}">${escapeHtml(payment.strStatus || '—')}</span></td>
                          <td class="csp-wrap-cell">${escapeHtml(payment.strRemarks || '—')}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              ` : '<p class="text-muted" style="margin:0;">No payment records yet.</p>'}
            </div>

            <div class="csp-section-card">
              <div class="csp-section-head">Academic History &amp; Past Grades (Official Transcript Table)</div>
            ${(() => {
              const allLoads = profile.bundle.enrolledSubjects || [];
              if (!allLoads.length) {
                return '<p class="text-muted">No subject loads or historical academic records yet.</p>';
              }
              const byTerm = new Map();
              for (const load of allLoads) {
                const term = String(load.strTerm || student.strSemester || 'Unassigned Term').trim();
                if (!byTerm.has(term)) byTerm.set(term, []);
                byTerm.get(term).push(load);
              }
              const sortedTermEntries = sortTranscriptTermEntries([...byTerm.entries()], student);
              let lastYearLabel = null;
              const termBlocks = sortedTermEntries.map(({ term, list, meta }) => {
                let units = 0;
                let wSum = 0;
                let gradedUnits = 0;
                for (const item of list) {
                  const u = Number(item.intUnits || 0);
                  units += u;
                  const num = Number(item.strGrade);
                  if (Number.isFinite(num) && num >= 1 && num <= 5) {
                    wSum += num * u;
                    gradedUnits += u;
                  }
                }
                const gwa = gradedUnits > 0 ? (wSum / gradedUnits).toFixed(2) : '—';
                const yearHeaderHtml = meta.yearLabel !== lastYearLabel
                  ? `<tr class="transcript-year-row"><td colspan="7">${escapeHtml(meta.yearLabel)}</td></tr>`
                  : '';
                lastYearLabel = meta.yearLabel;
                return `
                  ${yearHeaderHtml}
                  <tr class="mcl-gender-row">
                    <td colspan="7">${escapeHtml(term.toUpperCase())} (${list.length} ${list.length === 1 ? 'subject' : 'subjects'} &bull; ${units} units &bull; Term GWA: ${gwa})</td>
                  </tr>
                  ${list.map((load, idx) => {
                    const rmk = getOfficialGradeRemark(load.strGrade, load.strStatus);
                    return `
                    <tr>
                      <td>${idx + 1}</td>
                      <td><strong>${escapeHtml(load.strSubjectCode || '—')}</strong></td>
                      <td>${escapeHtml(load.strSubjectTitle || '—')}</td>
                      <td>${escapeHtml(load.intUnits ?? '—')}</td>
                      <td><strong>${escapeHtml(load.strGrade || 'In Progress')}</strong></td>
                      <td><span class="badge ${rmk.cls}">${escapeHtml(rmk.label)}</span></td>
                      <td><span class="badge ${['Dean Approved', 'Registrar Validated', 'Published'].includes(load.strGradeState) ? 'badge-success' : 'badge-slate'}">${escapeHtml(load.strGradeState || 'Draft')}</span></td>
                    </tr>
                  `;
                  }).join('')}
                `;
              }).join('');
              return `
                <div class="data-table-wrap">
                  <table class="data-table mcl-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Subject Code</th>
                        <th>Subject Title</th>
                        <th>Units</th>
                        <th>Final Grade</th>
                        <th>Load Status</th>
                        <th>Approval State</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${termBlocks}
                    </tbody>
                  </table>
                </div>
              `;
            })()}
            </div>
          </div>
        </div>
      `;
    };

    const lifecycleBadgeClass = (status) => {
      const s = String(status || '').trim();
      if (s === 'Officially Enrolled') return 'badge-success';
      if (s === 'Graduated') return 'badge-navy';
      if (s === 'Dropped') return 'badge-danger';
      if (s === 'Transferred') return 'badge-slate';
      return 'badge-warning';
    };

    const lifecycleAccentKey = (status) => String(status || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

    const formatUpperStudentName = (rec) => {
      const last = String(rec?.strLastName || '').trim();
      const first = String(rec?.strFirstName || '').trim();
      const middle = String(rec?.strMiddleName || '').trim();
      const given = [first, middle].filter(Boolean).join(' ');
      return `${last}${given ? `, ${given}` : ''}`.toUpperCase();
    };

    const compareStudentRecords = (a, b) => {
      const sa = a.student || {};
      const sb = b.student || {};
      const lastCmp = String(sa.strLastName || '').trim().localeCompare(String(sb.strLastName || '').trim(), 'en', { sensitivity: 'base' });
      if (lastCmp !== 0) return lastCmp;
      const firstCmp = String(sa.strFirstName || '').trim().localeCompare(String(sb.strFirstName || '').trim(), 'en', { sensitivity: 'base' });
      if (firstCmp !== 0) return firstCmp;
      const midCmp = String(sa.strMiddleName || '').trim().localeCompare(String(sb.strMiddleName || '').trim(), 'en', { sensitivity: 'base' });
      if (midCmp !== 0) return midCmp;
      return String(sa.strStudentNo || '').localeCompare(String(sb.strStudentNo || ''), 'en', { sensitivity: 'base' });
    };

    const sortedPageRecords = page?.records ? page.records.slice().sort(compareStudentRecords) : [];
    const pageOffset = page ? (Math.max(1, Number(page.page || 1)) - 1) * Number(page.pageSize || 25) : 0;
    const totalPages = page ? Math.max(1, Math.ceil(Number(page.totalCount || 0) / Number(page.pageSize || 25))) : 1;

    return `
      ${renderProfile()}
      <div class="reg-kpi-grid">
        ${REGISTRAR_LIFECYCLE_TABS.map((tab) => {
          const isActive = tab.id === state.staffTab;
          const accent = lifecycleAccentKey(tab.status);
          return `
            <button
              type="button"
              class="kpi-card reg-kpi-card reg-kpi-${accent} ${isActive ? 'active' : ''}"
              onclick="window.JOIApp.setStaffTab('${tab.id}')"
              title="View ${escapeHtml(tab.status)} records"
            >
              <div class="kpi-label">${escapeHtml(tab.status)}</div>
              <div class="kpi-value">${Number(ov.lifecycleCounts?.[tab.status] || 0)}</div>
              <div class="kpi-sub">Database records</div>
            </button>
          `;
        }).join('')}
      </div>
      <div class="panel-card">
        <div class="panel-header"><h3>${escapeHtml(activeTab.status)} &mdash; Student / Applicant Records</h3></div>
        <div class="panel-body">
          <div class="reg-toolbar-box">
            <div class="reg-filter-grid">
              <div class="form-field">
                <label>Name / Student ID</label>
                <input value="${escapeHtml(filters.search)}" oninput="window.JOIApp.setRegistrarFilter('search',this.value)" placeholder="Search name or ID" />
              </div>
              <div class="form-field">
                <label>College</label>
                <select onchange="window.JOIApp.setRegistrarFilter('collegeId',this.value);window.JOIApp.setRegistrarFilter('courseId','')">
                  <option value="">All Colleges</option>
                  ${ov.colleges.map((college) => `<option value="${college.lngCollegeID}" ${String(filters.collegeId) === String(college.lngCollegeID) ? 'selected' : ''}>${escapeHtml(college.strCollegeName)}</option>`).join('')}
                </select>
              </div>
              <div class="form-field">
                <label>Program</label>
                <select onchange="window.JOIApp.setRegistrarFilter('courseId',this.value)">
                  <option value="">All Programs</option>
                  ${ov.courses.filter((course) => !filters.collegeId || String(course.lngCollegeID) === String(filters.collegeId)).map((course) => `<option value="${course.lngCourseID}" ${String(filters.courseId) === String(course.lngCourseID) ? 'selected' : ''}>${escapeHtml(course.strCourseCode)}</option>`).join('')}
                </select>
              </div>
              <div class="form-field">
                <label>Year Level</label>
                <select onchange="window.JOIApp.setRegistrarFilter('yearLevel',this.value)">
                  <option value="">All Years</option>
                  ${[1,2,3,4,5,6].map((year) => `<option value="${year}" ${String(filters.yearLevel) === String(year) ? 'selected' : ''}>Year ${year}</option>`).join('')}
                </select>
              </div>
              <div class="form-field">
                <label>Academic Term</label>
                <select onchange="window.JOIApp.setRegistrarFilter('term',this.value)">
                  <option value="">All Terms</option>
                  ${[...new Set(ov.students.map((record) => record.strSemester).filter(Boolean))].map((term) => `<option value="${escapeHtml(term)}" ${filters.term === term ? 'selected' : ''}>${escapeHtml(term)}</option>`).join('')}
                </select>
              </div>
              <div class="form-field">
                <label>Section</label>
                <select onchange="window.JOIApp.setRegistrarFilter('sectionId',this.value)">
                  <option value="">All Sections</option>
                  ${ov.sections.map((section) => `<option value="${section.lngSectionID}" ${String(filters.sectionId) === String(section.lngSectionID) ? 'selected' : ''}>${escapeHtml(section.strSectionName)} — ${escapeHtml(section.strSubjectCode)}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="reg-action-bar">
              <div class="reg-action-buttons">
                <button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.loadRegistrarPage(1)">Apply Filters</button>
                <button type="button" class="btn btn-success btn-sm" onclick="window.JOIApp.exportRegistrarStudents('filtered')">Export to CSV / Excel (Filtered)</button>
                <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.exportRegistrarStudents('all')">Export All Students (CSV / Excel)</button>
              </div>
              ${page ? `<div class="reg-record-summary">${page.totalCount} record${page.totalCount === 1 ? '' : 's'} &bull; Page ${page.page} of ${totalPages}</div>` : ''}
            </div>
          </div>

          <div class="mcl-sheet fg-sheet">
            <div class="data-table-wrap">
              <table class="mcl-table reg-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th class="mcl-col-sno">Student No.</th>
                    <th>Student Name</th>
                    <th class="reg-col-program">Program &amp; Year</th>
                    <th class="reg-col-section">Section &amp; Term</th>
                    <th class="reg-col-status">Lifecycle Status</th>
                    <th class="reg-col-actions">Record Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${!page ? '<tr class="mcl-empty-row"><td colspan="7">Loading records...</td></tr>' : sortedPageRecords.map(({ student: record, course, application }, idx) => {
                    const loads = ov.subjectLoads.filter((load) => Number(load.lngStudentID) === Number(record.lngStudentID));
                    const uniqueSections = [...new Set(loads.map((load) => String(load.strSectionName || '').trim()).filter(Boolean))];
                    const studentDocs = ov.documents.filter((doc) => Number(doc.lngStudentID) === Number(record.lngStudentID));
                    const studentPayments = (ov.payments || []).filter((pay) => Number(pay.lngStudentID) === Number(record.lngStudentID));
                    const verifiedPaidTotal = studentPayments.reduce((sum, pay) => {
                      const st = String(pay.strStatus || '').trim().toLowerCase();
                      const isVerified = st && !st.includes('pending') && !st.includes('fail') && !st.includes('reject') && !st.includes('cancel')
                        && (st.includes('paid') || st.includes('verified') || st.includes('approved'));
                      return isVerified ? sum + Number(pay.curAmount || 0) : sum;
                    }, 0);
                    const remainingBal = Number(record.curOutstandingBalance || 0);
                    const financialState = remainingBal <= 0
                      ? 'Cleared'
                      : (verifiedPaidTotal > 0
                        ? `Downpayment Verified (${formatPHP(verifiedPaidTotal)} paid • Bal: ${formatPHP(remainingBal)})`
                        : `Outstanding ${formatPHP(remainingBal)}`);
                    const documentLabels = ['form-138', 'good-moral', 'birth-certificate'].map((category) => {
                      const latest = studentDocs.filter((doc) => doc.strDocumentCategory === category).sort((a, b) => Number(b.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0))[0];
                      return latest?.strStatus === 'Approved' && latest.strStoragePath ? 'Approved' : (latest?.strStatus === 'Rejected' ? 'Resubmit' : (latest?.strStoragePath ? 'Pending' : 'Not Submitted'));
                    });
                    const rowNumber = pageOffset + idx + 1;
                    return `
                      <tr>
                        <td class="mcl-col-num">${rowNumber}</td>
                        <td class="mcl-col-sno"><code>${escapeHtml(record.strStudentNo || '—')}</code></td>
                        <td class="mcl-col-name">${escapeHtml(formatUpperStudentName(record))}</td>
                        <td class="reg-col-program">
                          <strong>${escapeHtml(course?.strCourseCode || '—')}</strong>
                          <span class="reg-year-sep">&bull;</span>
                          <span>Year ${escapeHtml(record.intYearLevel || '—')}</span>
                        </td>
                        <td class="reg-col-section">
                          <div class="reg-section-badges">
                            ${uniqueSections.length
                              ? uniqueSections.map((secName) => `<span class="badge badge-navy">${escapeHtml(secName)}</span>`).join('')
                              : '<span class="reg-muted-note">No section</span>'}
                          </div>
                          ${record.strSemester ? `<div class="reg-term-sub">${escapeHtml(record.strSemester)}</div>` : ''}
                        </td>
                        <td class="reg-col-status">
                          <span class="badge ${lifecycleBadgeClass(record.strLifecycleStatus)}">${escapeHtml(record.strLifecycleStatus)}</span>
                          ${activeTab.status === 'Pending Application' && application ? `<div class="reg-status-meta">${escapeHtml(application.strApplicationReference || '')} &bull; ${escapeHtml(application.strAdmissionStatus || 'Pending')}</div>` : ''}
                          ${activeTab.status === 'Unofficially Enrolled' ? `<div class="reg-status-meta">Docs: ${documentLabels.map(escapeHtml).join(' / ')}<br/>Subjects: ${loads.length ? 'Enlisted' : 'Outstanding'} &bull; Finance: ${escapeHtml(financialState)}${record.strLifecycleReason ? `<br/>Reason: ${escapeHtml(record.strLifecycleReason)}` : ''}</div>` : ''}
                          ${['Dropped','Graduated','Transferred'].includes(activeTab.status) && (record.dtmLifecycleChanged || record.strLifecycleReason) ? `<div class="reg-status-meta">${record.dtmLifecycleChanged ? `${escapeHtml(formatSubmittedDate(record.dtmLifecycleChanged))}<br/>` : ''}${escapeHtml(record.strLifecycleReason || '')}</div>` : ''}
                        </td>
                        <td class="reg-col-actions">
                          <div class="reg-actions-stack">
                            <div class="reg-actions-row">
                              <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarOpenProfile(${record.lngStudentID})">View Student Profile</button>
                              ${activeTab.status === 'Unofficially Enrolled' ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.registrarConfirmEnrollment(${record.lngStudentID})">Confirm Official Enrollment</button>` : ''}
                            </div>
                            ${activeTab.status === 'Pending Application' && application?.lngApplicationID && application.strAdmissionStatus !== 'Rejected' ? `
                              <div class="reg-pending-controls">
                                <textarea id="application-remarks-${application.lngApplicationID}" placeholder="Registrar remarks"></textarea>
                                <textarea id="application-corrections-${application.lngApplicationID}" placeholder="Correction requirements, one per line (for return)"></textarea>
                                <input id="application-password-${application.lngApplicationID}" type="password" autocomplete="new-password" placeholder="Optional temporary password; blank generates one" />
                                <div class="reg-actions-row">
                                  <button type="button" class="btn btn-success btn-sm" onclick="window.JOIApp.registrarApplicationDecision(${application.lngApplicationID}, 'approve')">Approve &amp; Provision</button>
                                  <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarApplicationDecision(${application.lngApplicationID}, 'return')">Return for Correction</button>
                                  <button type="button" class="btn btn-danger btn-sm" onclick="window.JOIApp.registrarApplicationDecision(${application.lngApplicationID}, 'reject')">Reject</button>
                                </div>
                              </div>
                            ` : ''}
                            ${['Officially Enrolled','Unofficially Enrolled'].includes(activeTab.status) ? `
                              <div class="reg-lifecycle-row">
                                <select id="lifecycle-status-${record.lngStudentID}" class="fg-grade-select">
                                  <option value="Dropped">Dropped</option>
                                  <option value="Graduated">Graduated</option>
                                  <option value="Transferred">Transferred</option>
                                </select>
                                <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarSetLifecycle(${record.lngStudentID}, document.getElementById('lifecycle-status-${record.lngStudentID}').value)">Update Lifecycle</button>
                              </div>
                            ` : ''}
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('') || (page ? '<tr class="mcl-empty-row"><td colspan="7">No records match this lifecycle status and filter.</td></tr>' : '')}
                </tbody>
              </table>
            </div>
            ${page ? `
              <div class="reg-pagination-bar">
                <button type="button" class="btn btn-outline btn-sm" ${page.page <= 1 ? 'disabled' : ''} onclick="window.JOIApp.loadRegistrarPage(${page.page - 1})">Previous</button>
                <span class="reg-record-summary">Page ${page.page} of ${totalPages} (${page.totalCount} total)</span>
                <button type="button" class="btn btn-outline btn-sm" ${page.page * page.pageSize >= page.totalCount ? 'disabled' : ''} onclick="window.JOIApp.loadRegistrarPage(${page.page + 1})">Next</button>
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function renderStaffPortal() {
    const ov = state.staffOverview;
    if (!ov) return `<div style="padding:40px;color:#fff;text-align:center;">Loading Staff Management Console...</div>`;
    const u = state.currentUser;
    const tabs = ROLE_TABS[u.role] || [];
    if (tabs.length === 0) {
      return `<div style="padding:40px;color:#fff;text-align:center;">Unauthorized role: ${escapeHtml(u.role)}</div>`;
    }
    if (!tabs.some((t) => t.id === state.staffTab)) {
      state.staffTab = tabs[0].id;
    }

    let content = '';

    if (REGISTRAR_LIFECYCLE_TABS.some((tab) => tab.id === state.staffTab)) {
      content = renderRegistrarLifecycleTab(ov);
    } else if (state.staffTab === 'registrar-documents') {
      content = `
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Total Student Records</div>
            <div class="kpi-value">${ov.students.length}</div>
            <div class="kpi-sub">Master Directory</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Pending Document Reviews</div>
            <div class="kpi-value" style="color:#b45309;">${ov.documents.filter((d) => d.strStatus === 'Pending').length}</div>
            <div class="kpi-sub">Admission Queue</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Conditional INC Students</div>
            <div class="kpi-value">${ov.students.filter((s) => s.ysnHasINC).length}</div>
            <div class="kpi-sub">1-Year Grace Period</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Auto-Locked Full Sections</div>
            <div class="kpi-value" style="color:#b02a37;">${ov.sections.filter((s) => s.intEnrolledCount >= s.intMaxCapacity).length}</div>
            <div class="kpi-sub">Capacity Control</div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Applicant &amp; Transferee Admission Document Verification Queue</h3>
            <span class="badge badge-info">Auto-Dispatches Notification on Review</span>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Student / Applicant</th>
                    <th>Document Type</th>
                    <th>Digital File</th>
                    <th>Uploaded</th>
                    <th>Status</th>
                    <th>Remarks</th>
                    <th>Registrar Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.documents.map((d) => `
                    <tr>
                      <td>
                        <strong>${escapeHtml(d.strFirstName)} ${escapeHtml(d.strLastName)}</strong><br/>
                        <small style="color:#64748b;">${escapeHtml(d.strStudentNo)} &bull; ${escapeHtml(d.strEmail)}</small>
                      </td>
                      <td>${escapeHtml(d.strDocType)}</td>
                      <td>${registrarDocumentFileCell(d)}</td>
                      <td>${escapeHtml(formatSubmittedDate(d.dteUploaded) || '—')}</td>
                      <td>
                        <span class="badge ${d.strStatus === 'Approved' ? 'badge-success' : (d.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning')}">
                          ${escapeHtml(d.strStatus)}
                        </span>
                      </td>
                      <td>${escapeHtml(d.strRemarks)}</td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <input id="doc-review-remarks-${d.lngDocID}" type="text" placeholder="Rejection reason" />
                          <button class="btn btn-success btn-sm" ${d.strStoragePath ? '' : 'disabled'} onclick="window.JOIApp.registrarReviewDoc(${d.lngDocID}, 'Approved')">Approve</button>
                          <button class="btn btn-danger btn-sm" ${d.strStoragePath ? '' : 'disabled'} onclick="window.JOIApp.registrarReviewDoc(${d.lngDocID}, 'Rejected')">Reject</button>
                        </div>
                      </td>
                    </tr>
                  `).join('') || '<tr><td colspan="7">No document submissions yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Student Academic Clearance, INC Grace Period &amp; Pre-Registration Release</h3>
          </div>
          <div class="panel-body">
            <div style="display:flex;align-items:end;gap:10px;flex-wrap:wrap;margin-bottom:16px;padding:12px;background:#f8fafc;border:1px solid #dbe3ee;border-radius:8px;">
              <div class="form-field" style="margin:0;">
                <label for="reg-pre-reg-days">Pre-Registration Validity (days)</label>
                <input id="reg-pre-reg-days" type="number" min="1" step="1" value="${Number(ov.systemConfig?.intPreRegistrationValidityDays || 7)}" />
              </div>
              <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarSaveRegistrationSettings()">Save Form Setting</button>
            </div>
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Student No.</th>
                    <th>Student Name</th>
                    <th>Type &amp; Program</th>
                    <th>Registration Form Data</th>
                    <th>INC Grade Status</th>
                    <th>Pre-Reg Form</th>
                    <th>Enrollment Status</th>
                    <th>Registrar Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.students.map((s) => `
                    <tr>
                      <td><code>${escapeHtml(s.strStudentNo)}</code></td>
                      <td><strong>${escapeHtml(s.strFirstName)} ${escapeHtml(s.strLastName)}</strong></td>
                      <td>${escapeHtml(s.strStudentType)} &bull; ${escapeHtml(s.strCourseCode || '')}${s.intYearLevel ? ` (Yr ${escapeHtml(s.intYearLevel)})` : ''}</td>
                      <td>
                        <select id="reg-stu-type-${s.lngStudentID}" aria-label="Regular or irregular status">
                          <option value="" ${!s.strRegistrationStatus ? 'selected' : ''}>Select status</option>
                          ${['Regular', 'Irregular'].map((value) => `
                            <option value="${value}" ${s.strRegistrationStatus === value ? 'selected' : ''}>${value}</option>
                          `).join('')}
                        </select>
                        <input id="reg-stu-gender-${s.lngStudentID}" type="text" value="${escapeHtml(s.strGender || '')}" placeholder="Gender (optional)" aria-label="Gender" />
                      </td>
                      <td>
                        ${s.ysnHasINC
                          ? `<span class="badge badge-warning">INC: ${escapeHtml(s.strINCSubject)}</span>`
                          : `<span class="badge badge-success">Cleared</span>`}
                      </td>
                      <td>
                        <span class="badge ${s.ysnDeanPreRegReleased ? 'badge-success' : 'badge-warning'}">
                          ${s.ysnDeanPreRegReleased ? 'Released' : 'Held'}
                        </span>
                      </td>
                      <td>
                        <select id="reg-stu-status-${s.lngStudentID}" style="padding:4px 6px;border-radius:4px;border:1px solid #cbd5e1;font-size:12px;">
                          ${['Pre-Registered', 'Conditionally Enrolled (INC)', 'Awaiting Payment Verification'].map((st) => `
                            <option value="${st}" ${s.strEnrollmentStatus === st ? 'selected' : ''}>${st}</option>
                          `).join('')}
                        </select>
                      </td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarUpdateStudentStatus(${s.lngStudentID})">Save Status</button>
                          <button class="btn btn-primary btn-sm" onclick="window.JOIApp.toggleDeanRelease(${s.lngStudentID}, ${s.ysnDeanPreRegReleased ? 0 : 1})">
                            ${s.ysnDeanPreRegReleased ? 'Hold Pre-Reg' : 'Release Pre-Reg'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'registrar-sections') {
      const editSec = state.registrarEditSection;
      content = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>${editSec ? `Edit Section / Block #${editSec.lngSectionID}` : 'Create New Subject Section / Block'}</h3>
            ${editSec ? `<button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarClearSectionForm()">Cancel Edit</button>` : ''}
          </div>
          <div class="panel-body">
            <div class="rs-form-grid">
              <div class="form-field">
                <label>Degree Program</label>
                <select id="sec-course-id">
                  ${ov.courses.map((c) => `
                    <option value="${c.lngCourseID}" ${editSec && Number(editSec.lngCourseID) === Number(c.lngCourseID) ? 'selected' : ''}>
                      ${escapeHtml(c.strCourseCode)} &mdash; ${escapeHtml(c.strCourseDescription)}
                    </option>
                  `).join('')}
                </select>
              </div>
              <div class="form-field">
                <label>Subject Code</label>
                <input id="sec-subj-code" type="text" value="${escapeHtml(editSec ? editSec.strSubjectCode : '')}" placeholder="e.g. CPE 301" />
              </div>
              <div class="form-field">
                <label>Subject Title</label>
                <input id="sec-subj-title" type="text" value="${escapeHtml(editSec ? editSec.strSubjectTitle : '')}" placeholder="e.g. Microprocessor Systems" />
              </div>
              <div class="form-field">
                <label>Block / Section Name</label>
                <input id="sec-name" type="text" value="${escapeHtml(editSec ? editSec.strSectionName : '')}" placeholder="e.g. BSCOE 3-1" />
              </div>
              <div class="form-field">
                <label>Units</label>
                <input id="sec-units" type="number" min="1" max="6" value="${editSec ? editSec.intUnits : 3}" />
              </div>
              <div class="form-field">
                <label>Lecture Units (leave blank if unknown)</label>
                <input id="sec-lec-units" type="number" min="0" step="1" value="${editSec && editSec.intLectureUnits !== null ? editSec.intLectureUnits : ''}" />
              </div>
              <div class="form-field">
                <label>Lab Units (leave blank if unknown)</label>
                <input id="sec-lab-units" type="number" min="0" step="1" value="${editSec && editSec.intLabUnits !== null ? editSec.intLabUnits : ''}" />
              </div>
              <div class="form-field">
                <label>Schedule</label>
                <input id="sec-schedule" type="text" value="${escapeHtml(editSec ? editSec.strSchedule : '')}" placeholder="e.g. MWF 09:00 AM - 10:00 AM" />
              </div>
              <div class="form-field">
                <label>Assigned Room</label>
                <input id="sec-room" type="text" value="${escapeHtml(editSec ? editSec.strRoom : '')}" placeholder="e.g. Salcedo Hall 201" />
              </div>
              <div class="form-field">
                <label>Prerequisite Code</label>
                <input id="sec-prereq" type="text" value="${escapeHtml(editSec ? editSec.strPrerequisiteCode : 'NONE')}" />
              </div>
              <div class="form-field">
                <label>Max Capacity</label>
                <input id="sec-capacity" type="number" min="1" value="${editSec ? editSec.intMaxCapacity : 35}" />
              </div>
              <div class="form-field rs-submit-cell">
                <button type="button" class="btn btn-primary rs-submit-btn" onclick="window.JOIApp.registrarSaveSection()">
                  ${editSec ? 'Save Section Changes' : '+ Create Section / Block'}
                </button>
              </div>
            </div>
          </div>
        </div>

        ${renderRegistrarSectionsTablePanel(ov)}

        <div class="panel-card">
          <div class="panel-header">
            <h3>Degree Programs / Course Catalog (${ov.courses.length})</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Description</th>
                    <th>Duration</th>
                    <th>Base Cost</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.courses.map((c) => `
                    <tr>
                      <td><strong>${escapeHtml(c.strCourseCode)}</strong></td>
                      <td>${escapeHtml(c.strCourseDescription)}</td>
                      <td>${c.intCourseDurationYears} yrs</td>
                      <td>${formatPHP(c.curCourseCost)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'registrar-placement') {
      const transferLoad = state.registrarTransferLoad;

      content = `
        ${u.role === 'REGISTRAR' ? `
          <div class="panel-card">
            <div class="panel-header">
              <h3>Print Student Registration Forms</h3>
            </div>
            <div class="panel-body" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <select id="registration-print-student" style="min-width:280px;padding:8px;border:1px solid #cbd5e1;border-radius:6px;">
                ${ov.students.map((s) => `
                  <option value="${s.lngStudentID}">${escapeHtml(s.strStudentNo)} &mdash; ${escapeHtml(s.strLastName)}, ${escapeHtml(s.strFirstName)}</option>
                `).join('')}
              </select>
              <button class="btn btn-outline btn-sm" ${ov.students.length ? '' : 'disabled'} onclick="window.JOIApp.printSelectedRegistrationForm('pre-registration')">Print Pre-Registration Form</button>
              <button class="btn btn-primary btn-sm" ${ov.students.length ? '' : 'disabled'} onclick="window.JOIApp.printSelectedRegistrationForm('official-registration')">Print Official Registration Form</button>
            </div>
          </div>
        ` : ''}

        <div class="panel-card">
          <div class="panel-header">
            <h3>Place Student into Subject / Block</h3>
          </div>
          <div class="panel-body">
            <div class="form-grid">
              <div class="form-field">
                <label>Select Student</label>
                <select id="assign-student-id">
                  ${ov.students.map((s) => `
                    <option value="${s.lngStudentID}">${escapeHtml(s.strStudentNo)} &mdash; ${escapeHtml(s.strLastName)}, ${escapeHtml(s.strFirstName)} (${escapeHtml(s.strCourseCode || 'N/A')})</option>
                  `).join('')}
                </select>
              </div>
              <div class="form-field">
                <label>Target Section / Block</label>
                <select id="assign-section-id">
                  ${ov.sections.map((sec) => `
                    <option value="${sec.lngSectionID}">${escapeHtml(sec.strSectionName)} &bull; ${escapeHtml(sec.strSubjectCode)} (${sec.intEnrolledCount}/${sec.intMaxCapacity})</option>
                  `).join('')}
                </select>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <button type="button" class="btn btn-primary" onclick="window.JOIApp.registrarAssignStudentSection()">Assign Student to Section</button>
              <button type="button" class="btn btn-success" onclick="window.JOIApp.registrarAutoEnlistCurriculum()">Auto-Enlist Curriculum Subjects</button>
            </div>
          </div>
        </div>

        ${transferLoad ? `
          <div class="panel-card" style="border:2px solid var(--joi-gold);">
            <div class="panel-header">
              <h3>Transfer Student Between Sections</h3>
              <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarCancelTransfer()">Cancel Transfer</button>
            </div>
            <div class="panel-body">
              <p style="font-size:13px;margin-bottom:12px;">
                Transferring <strong>${escapeHtml(transferLoad.strFirstName)} ${escapeHtml(transferLoad.strLastName)}</strong>
                (<code>${escapeHtml(transferLoad.strStudentNo)}</code>) from
                <span class="badge badge-navy">${escapeHtml(transferLoad.strSubjectCode)} (${escapeHtml(transferLoad.strSectionName)})</span>
              </p>
              <div class="form-grid">
                <div class="form-field">
                  <label>Destination Section / Block</label>
                  <select id="transfer-to-section-id">
                    ${ov.sections
                      .filter((sec) => Number(sec.lngSectionID) !== Number(transferLoad.lngSectionID))
                      .map((sec) => `
                        <option value="${sec.lngSectionID}">
                          ${escapeHtml(sec.strSectionName)} &bull; ${escapeHtml(sec.strSubjectCode)} (${sec.intEnrolledCount}/${sec.intMaxCapacity}) &mdash; ${escapeHtml(sec.strSchedule)}
                        </option>
                      `).join('')}
                  </select>
                </div>
              </div>
              <button class="btn btn-gold" onclick="window.JOIApp.registrarTransferStudent()">Confirm Section Transfer</button>
            </div>
          </div>
        ` : ''}

        ${renderRegistrarMasterListsPanel(ov)}
      `;
    } else if (state.staffTab === 'finance-payments') {
      const ff = state.financeFilters || { category: 'all', search: '', qrStatus: 'ALL' };
      const notes = Array.isArray(ov.promissoryNotes) ? ov.promissoryNotes : [];
      const parseTs = (val) => {
        const t = Date.parse(val || '');
        return Number.isFinite(t) ? t : 0;
      };
      const formatFinDateTime = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        const datePart = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const timePart = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        return `${datePart} • ${timePart}`;
      };

      const paymentsByStudent = new Map();
      for (const p of ov.payments || []) {
        const key = String(p.lngStudentID);
        if (!paymentsByStudent.has(key)) paymentsByStudent.set(key, []);
        paymentsByStudent.get(key).push(p);
      }
      for (const list of paymentsByStudent.values()) {
        list.sort((a, b) => {
          const tDiff = parseTs(b.dteCreated) - parseTs(a.dteCreated);
          return tDiff !== 0 ? tDiff : Number(b.lngPaymentID || 0) - Number(a.lngPaymentID || 0);
        });
      }

      const notesByStudent = new Map();
      for (const n of notes) {
        const key = String(n.lngStudentID);
        if (!notesByStudent.has(key)) notesByStudent.set(key, []);
        notesByStudent.get(key).push(n);
      }

      const matchesQrStatus = (statusStr, filterVal) => {
        if (filterVal === 'ALL') return true;
        const s = String(statusStr || '').toLowerCase();
        if (filterVal === 'Paid') return s.includes('paid') || s.includes('verified');
        if (filterVal === 'Pending') return s.includes('pending');
        if (filterVal === 'Failed') return s.includes('failed') || s.includes('rejected');
        return true;
      };

      const isPendingPayment = (p) => String(p?.strStatus || '').toLowerCase().includes('pending');

      const studentEntries = (ov.students || []).map((s) => {
        const bal = Number(s.curOutstandingBalance || 0);
        const sPayments = paymentsByStudent.get(String(s.lngStudentID)) || [];
        const sNotes = notesByStudent.get(String(s.lngStudentID)) || [];
        const latestPending = sPayments.find((p) => isPendingPayment(p)) || null;
        const latestQrPayment = latestPending
          || sPayments.find((p) => !String(p.strPaymentMethod || '').toLowerCase().includes('on-site'))
          || sPayments[0]
          || null;
        const latestReceipt = (latestPending && latestPending.strReceiptUrl ? latestPending : null)
          || sPayments.find((p) => p.strReceiptUrl)
          || null;
        const hasPromissory = sNotes.length > 0 || String(s.strEnrollmentStatus || '').toLowerCase().includes('promissory');
        const priorityRank = latestPending ? 0 : ((bal > 0 || hasPromissory) ? 1 : 2);
        const pendingTs = latestPending ? parseTs(latestPending.dteCreated) : 0;
        const pendingId = latestPending ? Number(latestPending.lngPaymentID || 0) : 0;
        return {
          s,
          bal,
          sPayments,
          sNotes,
          latestPending,
          latestQrPayment,
          latestReceipt,
          hasPromissory,
          priorityRank,
          pendingTs,
          pendingId
        };
      });

      const countAll = studentEntries.length;
      const countPendingReceipts = studentEntries.filter((e) => Boolean(e.latestPending)).length;
      const countOutstanding = studentEntries.filter((e) => e.bal > 0).length;
      const countPaid = studentEntries.filter((e) => e.bal <= 0).length;
      const countPromissory = studentEntries.filter((e) => e.hasPromissory).length;

      const q = String(ff.search || '').trim().toLowerCase();
      const filteredStudents = studentEntries
        .filter((e) => {
          if (ff.category === 'pending-receipts' && !e.latestPending) return false;
          if (ff.category === 'outstanding' && !(e.bal > 0)) return false;
          if (ff.category === 'paid' && !(e.bal <= 0)) return false;
          if (ff.category === 'promissory' && !e.hasPromissory) return false;
          if (ff.qrStatus !== 'ALL' && !e.sPayments.some((p) => matchesQrStatus(p.strStatus, ff.qrStatus))) return false;
          if (q) {
            const hay = `${e.s.strStudentNo || ''} ${e.s.strFirstName || ''} ${e.s.strLastName || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
          if (a.priorityRank === 0) {
            const tsDiff = b.pendingTs - a.pendingTs;
            if (tsDiff !== 0) return tsDiff;
            return b.pendingId - a.pendingId;
          }
          const lastCmp = String(a.s.strLastName || '').trim().localeCompare(String(b.s.strLastName || '').trim(), 'en', { sensitivity: 'base' });
          if (lastCmp !== 0) return lastCmp;
          const firstCmp = String(a.s.strFirstName || '').trim().localeCompare(String(b.s.strFirstName || '').trim(), 'en', { sensitivity: 'base' });
          if (firstCmp !== 0) return firstCmp;
          return String(a.s.strStudentNo || '').localeCompare(String(b.s.strStudentNo || ''), 'en', { sensitivity: 'base' });
        });

      const filteredPayments = (ov.payments || [])
        .filter((p) => {
          if (!matchesQrStatus(p.strStatus, ff.qrStatus)) return false;
          if (q) {
            const hay = `${p.strReferenceNo || ''} ${p.strStudentNo || ''} ${p.strFirstName || ''} ${p.strLastName || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          const aPend = isPendingPayment(a) ? 0 : 1;
          const bPend = isPendingPayment(b) ? 0 : 1;
          if (aPend !== bPend) return aPend - bPend;
          const tsDiff = parseTs(b.dteCreated) - parseTs(a.dteCreated);
          return tsDiff !== 0 ? tsDiff : Number(b.lngPaymentID || 0) - Number(a.lngPaymentID || 0);
        });

      const enrollmentStatusBadgeClass = (statusText) => {
        const s = String(statusText || '').toLowerCase();
        if (s.includes('officially')) return 'badge-success';
        if (s.includes('dropped')) return 'badge-danger';
        if (s.includes('graduated')) return 'badge-navy';
        if (s.includes('transferred')) return 'badge-slate';
        return 'badge-warning';
      };

      content = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Student Balances &amp; Assessment Overview</h3>
            <span class="badge badge-info">Showing ${filteredStudents.length} of ${countAll} students</span>
          </div>
          <div class="panel-body">
            <div class="fin-category-pills">
              <button type="button" class="btn ${ff.category === 'pending-receipts' ? 'btn-primary' : 'btn-outline'} btn-sm ${countPendingReceipts > 0 && ff.category !== 'pending-receipts' ? 'fin-pending-pill-highlight' : ''}" onclick="window.JOIApp.setFinanceFilter('category', 'pending-receipts')">
                Pending Receipt Verification (${countPendingReceipts})
              </button>
              <button type="button" class="btn ${ff.category === 'all' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.setFinanceFilter('category', 'all')">All Students (${countAll})</button>
              <button type="button" class="btn ${ff.category === 'outstanding' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.setFinanceFilter('category', 'outstanding')">With Outstanding Balance (${countOutstanding})</button>
              <button type="button" class="btn ${ff.category === 'paid' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.setFinanceFilter('category', 'paid')">No Balance / Fully Paid (${countPaid})</button>
              <button type="button" class="btn ${ff.category === 'promissory' ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.setFinanceFilter('category', 'promissory')">Promissory Note Applications (${countPromissory})</button>
            </div>

            <div class="mcl-controls-bar">
              <div class="mcl-selectors">
                <div class="mcl-field dw-search-field">
                  <label for="fin-search-input">Search Student No. or Name</label>
                  <input id="fin-search-input" type="search" class="dw-search-input" value="${escapeHtml(ff.search || '')}" placeholder="e.g. 20240895 or Santos" oninput="window.JOIApp.setFinanceFilter('search', this.value)" />
                </div>
                <div class="mcl-field">
                  <label for="fin-qr-status-select">QR Payment Status Filter</label>
                  <select id="fin-qr-status-select" onchange="window.JOIApp.setFinanceFilter('qrStatus', this.value)">
                    <option value="ALL" ${ff.qrStatus === 'ALL' ? 'selected' : ''}>All QR Statuses</option>
                    <option value="Paid" ${ff.qrStatus === 'Paid' ? 'selected' : ''}>Paid</option>
                    <option value="Pending" ${ff.qrStatus === 'Pending' ? 'selected' : ''}>Pending</option>
                    <option value="Failed" ${ff.qrStatus === 'Failed' ? 'selected' : ''}>Failed</option>
                  </select>
                </div>
              </div>
              <div class="mcl-summary-bar" style="margin-bottom:0;">
                <span class="mcl-stat-pill dw-stat-unassigned">Pending Receipts: ${countPendingReceipts}</span>
                <span class="mcl-stat-pill mcl-stat-total">Showing: ${filteredStudents.length}</span>
              </div>
            </div>

            <div class="mcl-sheet fg-sheet">
              <div class="data-table-wrap">
                <table class="mcl-table fin-table">
                  <thead>
                    <tr>
                      <th class="mcl-col-num">#</th>
                      <th class="mcl-col-sno">Student No.</th>
                      <th>Student Name</th>
                      <th class="fin-col-enroll">Enrollment Status</th>
                      <th class="fin-col-tag">Student Enrollment Tag</th>
                      <th class="fin-col-latest">Latest Receipt / Payment</th>
                      <th class="fin-col-bal">Outstanding Balance</th>
                      <th class="fin-col-action">Finance Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredStudents.map((entry, idx) => {
                      const { s, bal, sPayments, sNotes, latestPending, latestQrPayment, latestReceipt } = entry;
                      const pendingNote = sNotes.find((n) => n.strStatus === 'Pending') || null;
                      const approvedNote = sNotes.find((n) => n.strStatus === 'Approved') || null;
                      const hasPendingQr = Boolean(latestPending);
                      const hasFailedQr = !hasPendingQr && sPayments.some((p) => String(p.strStatus || '').includes('Failed') || String(p.strStatus || '').includes('Rejected'));
                      const enrollmentTag = approvedNote
                        ? 'Promissory Note Approved'
                        : (pendingNote
                          ? 'Promissory Note Pending'
                          : (bal <= 0
                            ? 'Paid / Cleared'
                            : (hasPendingQr
                              ? 'QR Pending Verification'
                              : (hasFailedQr ? 'QR Payment Failed' : 'Balance Outstanding'))));
                      const tagClass = enrollmentTag === 'Paid / Cleared' || enrollmentTag === 'Promissory Note Approved'
                        ? 'badge-success'
                        : (enrollmentTag.includes('Pending') ? 'badge-warning' : 'badge-danger');
                      const qrIsPaid = latestQrPayment ? latestQrPayment.strStatus === 'Paid / Verified' : bal <= 0;
                      const qrIsPending = latestQrPayment ? isPendingPayment(latestQrPayment) : false;
                      const qrIsFailed = latestQrPayment ? (String(latestQrPayment.strStatus || '').includes('Failed') || String(latestQrPayment.strStatus || '').includes('Rejected')) : false;
                      const payIdArg = latestQrPayment ? Number(latestQrPayment.lngPaymentID) : 0;
                      const upperName = `${String(s.strLastName || '').trim()}, ${String(s.strFirstName || '').trim()}`.toUpperCase();
                      const displayPayment = latestPending || latestQrPayment;
                      return `
                        <tr class="${hasPendingQr ? 'fin-row-pending' : ''}">
                          <td class="mcl-col-num">${idx + 1}</td>
                          <td class="mcl-col-sno"><code>${escapeHtml(s.strStudentNo)}</code></td>
                          <td class="mcl-col-name">${escapeHtml(upperName)}</td>
                          <td class="fin-col-enroll">
                            <span class="badge ${enrollmentStatusBadgeClass(s.strEnrollmentStatus)}">${escapeHtml(s.strEnrollmentStatus || '—')}</span>
                            ${['Pending Application', 'Pre-Registered'].includes(String(s.strLifecycleStatus || '')) && s.strLifecycleStatus !== s.strEnrollmentStatus ? `
                              <div style="margin-top:4px;"><span class="badge badge-info">${escapeHtml(s.strLifecycleStatus)}</span></div>
                            ` : ''}
                          </td>
                          <td class="fin-col-tag">
                            <span class="badge ${tagClass}">${escapeHtml(enrollmentTag)}</span>
                          </td>
                          <td class="fin-col-latest">
                            ${displayPayment ? `
                              <div class="fin-latest-cell">
                                <span class="badge ${hasPendingQr ? 'badge-warning' : (qrIsPaid ? 'badge-success' : 'badge-slate')}">
                                  ${formatPHP(displayPayment.curAmount)}
                                </span>
                                ${displayPayment.dteCreated ? `<div class="rml-room-sub">${escapeHtml(formatFinDateTime(displayPayment.dteCreated))}</div>` : ''}
                              </div>
                            ` : '<span style="color:#94a3b8;">—</span>'}
                          </td>
                          <td class="fin-col-bal">
                            <strong style="color:${bal > 0 ? '#b45309' : '#157347'};">${formatPHP(bal)}</strong>
                          </td>
                          <td class="fin-col-action">
                            <div class="fg-action-group">
                              ${latestReceipt ? `<button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.openFinanceReceipt(${Number(latestReceipt.lngPaymentID)})">View Receipt</button>` : ''}
                              <button type="button" class="btn ${qrIsPaid ? 'btn-success' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${payIdArg}, 'Paid / Verified', ${Number(s.lngStudentID)})">Paid</button>
                              <button type="button" class="btn ${qrIsPending ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${payIdArg}, 'Pending Verification', ${Number(s.lngStudentID)})">Pending</button>
                              <button type="button" class="btn ${qrIsFailed ? 'btn-danger' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${payIdArg}, 'Failed / Rejected', ${Number(s.lngStudentID)})">Failed</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('') || '<tr class="mcl-empty-row"><td colspan="8">No student records match the current filter.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>QR Payment Receipt Verification Queue</h3>
            <span class="badge badge-info">Showing ${filteredPayments.length} transaction${filteredPayments.length === 1 ? '' : 's'}</span>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Reference No.</th>
                    <th>Student</th>
                    <th>Payment Method</th>
                    <th>Amount</th>
                    <th>Receipt</th>
                    <th>Date Submitted</th>
                    <th>Payment Status</th>
                    <th>Student Enrollment Tag</th>
                    <th>Finance Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredPayments.map((p) => `
                    <tr>
                      <td><code>${escapeHtml(p.strReferenceNo)}</code></td>
                      <td><strong>${escapeHtml(p.strFirstName)} ${escapeHtml(p.strLastName)}</strong><br/><small>${escapeHtml(p.strStudentNo)}</small></td>
                      <td>${escapeHtml(p.strPaymentMethod)}</td>
                      <td><strong>${formatPHP(p.curAmount)}</strong></td>
                      <td>
                        ${p.strReceiptUrl
                          ? `<button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.openFinanceReceipt(${Number(p.lngPaymentID)})">View Receipt</button>`
                          : '<span class="text-muted">No receipt uploaded</span>'}
                      </td>
                      <td>${escapeHtml(formatSubmittedDate(p.dteCreated))}</td>
                      <td>
                        <span class="badge ${p.strStatus === 'Paid / Verified' ? 'badge-success' : (p.strStatus.includes('Pending') ? 'badge-warning' : 'badge-danger')}">
                          ${escapeHtml(paymentStatusLabel(p.strStatus))}
                        </span>
                      </td>
                      <td>
                        <span class="badge badge-navy">${escapeHtml(p.strEnrollmentStatus || '—')}</span>
                        ${['Pending Application', 'Pre-Registered'].includes(String(p.strLifecycleStatus || '')) && p.strLifecycleStatus !== p.strEnrollmentStatus ? `
                          <div style="margin-top:4px;"><span class="badge badge-info">${escapeHtml(p.strLifecycleStatus)}</span></div>
                        ` : ''}
                      </td>
                      <td>
                        <div style="display:flex;gap:5px;flex-wrap:wrap;">
                          <button type="button" class="btn ${p.strStatus === 'Paid / Verified' ? 'btn-success' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${p.lngPaymentID}, 'Paid / Verified')">
                            Paid
                          </button>
                          <button type="button" class="btn ${String(p.strStatus || '').includes('Pending') ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${p.lngPaymentID}, 'Pending Verification')">
                            Pending
                          </button>
                          <button type="button" class="btn ${String(p.strStatus || '').includes('Failed') || String(p.strStatus || '').includes('Rejected') ? 'btn-danger' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${p.lngPaymentID}, 'Failed / Rejected')">
                            Failed
                          </button>
                        </div>
                      </td>
                    </tr>
                  `).join('') || '<tr><td colspan="9" style="text-align:center;">No payment transactions match this filter.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'faculty-classes') {
      const facultyCourseCodes = ov.courses
        .filter((c) => !ov.college || Number(c.lngCollegeID) === Number(ov.college.lngCollegeID))
        .map((c) => c.strCourseCode);
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>${escapeHtml(ov.college?.strCollegeName || 'My College')} — Assigned Classes &amp; Workload</h3></div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead><tr><th>Program</th><th>Subject / Section</th><th>Schedule / Room</th><th>Students</th><th>Class List</th></tr></thead>
                <tbody>
                  ${ov.sections.map((s) => {
                    const activeStudentCount = countActiveSectionStudents(ov.subjectLoads, s.lngSectionID);
                    return `<tr>
                      <td>${escapeHtml(s.strCourseCode || '')}</td>
                      <td><strong>${escapeHtml(s.strSubjectCode)}</strong> — ${escapeHtml(s.strSubjectTitle)}<br/><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></td>
                      <td>${escapeHtml(s.strSchedule)}<br/><small>${escapeHtml(s.strRoom)}</small></td>
                      <td>${activeStudentCount} / ${s.intMaxCapacity}</td>
                      <td>
                        <button class="btn btn-primary btn-sm" onclick="window.JOIApp.openMasterClassList(${s.lngSectionID})">Open Master Class List</button>
                      </td>
                    </tr>`;
                  }).join('') || '<tr><td colspan="5" style="text-align:center;">No sections assigned yet. Contact your Dean.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        ${renderCurriculumPanel(ov.curriculum, facultyCourseCodes, `${ov.college?.strCollegeName || 'Assigned College'} — Program Curriculum Reference`)}
      `;
    } else if (state.staffTab === 'faculty-class-list' || state.staffTab === 'dean-class-list') {
      content = renderMasterClassListPanel(ov, u?.role);
    } else if (state.staffTab === 'faculty-grades') {
      const submissionWindow = ov.gradeWindow;
      const canSubmit = Boolean(
        submissionWindow?.ysnEnabled === 1 &&
        Date.now() >= Date.parse(submissionWindow.dtmOpensAt) &&
        Date.now() < Date.parse(submissionWindow.dtmClosesAt)
      );
      content = `
        <div class="alert-banner ${canSubmit ? 'alert-info' : 'alert-inc'}">
          Grade submissions ${canSubmit ? 'are open' : 'are closed'} for ${escapeHtml(ov.college?.strCollegeName || 'your college')}.
          ${submissionWindow?.ysnEnabled
            ? `Window: ${escapeHtml(new Date(submissionWindow.dtmOpensAt).toLocaleString())} – ${escapeHtml(new Date(submissionWindow.dtmClosesAt).toLocaleString())}.`
            : 'Your Dean has not scheduled a submission window yet.'}
        </div>
        ${renderFacultyGradesPanel(ov, canSubmit)}
      `;
    } else if (state.staffTab === 'dean-faculty') {
      content = renderDeanFacultyPanel(ov);
    } else if (state.staffTab === 'dean-workloads') {
      const deanCourseCodes = ov.courses
        .filter((c) => !ov.college || Number(c.lngCollegeID) === Number(ov.college.lngCollegeID))
        .map((c) => c.strCourseCode);
      content = `
        ${renderDeanWorkloadsPanel(ov)}
        ${renderCurriculumPanel(ov.curriculum, deanCourseCodes, `${ov.college?.strCollegeName || 'College'} — Assigned Program Curricula`)}
      `;
    } else if (state.staffTab === 'dean-grade-approvals') {
      const excludedPrintStatuses = new Set(['graduated', 'dropped', 'drop out', 'transferred']);
      const studentById = new Map((ov.students || []).map((s) => [String(s.lngStudentID), s]));
      const activeDeanLoads = (ov.subjectLoads || []).filter((load) => {
        if (!isActiveClassRosterLoad(load)) return false;
        const studentRec = studentById.get(String(load.lngStudentID)) || {};
        const lifecycle = String(load.strLifecycleStatus || studentRec.strLifecycleStatus || '').trim().toLowerCase();
        const enrollment = String(load.strEnrollmentStatus || studentRec.strEnrollmentStatus || '').trim().toLowerCase();
        if (excludedPrintStatuses.has(lifecycle) || excludedPrintStatuses.has(enrollment)) return false;
        return ['unofficially enrolled', 'officially enrolled'].includes(lifecycle);
      });
      const deanStudents = [...new Map(activeDeanLoads.map((load) => [
        String(load.lngStudentID),
        load
      ])).values()];
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>Print Registration Forms</h3></div>
          <div class="panel-body" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <select id="dean-registration-print-student" style="min-width:280px;padding:8px;border:1px solid #cbd5e1;border-radius:6px;">
              ${deanStudents.length
                ? deanStudents.map((s) => `
                  <option value="${s.lngStudentID}">${escapeHtml(s.strStudentNo)} &mdash; ${escapeHtml(s.strLastName)}, ${escapeHtml(s.strFirstName)}</option>
                `).join('')
                : '<option value="">No active enrolled students available</option>'}
            </select>
            <button class="btn btn-outline btn-sm" ${deanStudents.length ? '' : 'disabled'} onclick="window.JOIApp.printSelectedRegistrationForm('pre-registration', 'dean-registration-print-student')">Pre-Registration Form</button>
            <button class="btn btn-primary btn-sm" ${deanStudents.length ? '' : 'disabled'} onclick="window.JOIApp.printSelectedRegistrationForm('official-registration', 'dean-registration-print-student')">Official Registration Form</button>
          </div>
        </div>
        ${renderDeanGradeApprovalsPanel(ov)}
      `;
    } else if (state.staffTab === 'dean-grade-window') {
      const window = ov.gradeWindow || {};
      const formatLocal = (value) => {
        if (!value) return '';
        const date = new Date(value);
        const pad = (part) => String(part).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
      };
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>Grade Submission Window — ${escapeHtml(ov.college?.strCollegeName || 'College')}</h3></div>
          <div class="panel-body">
            <p>Faculty may save drafts at any time. Formal grade submissions open at the scheduled start and close automatically at the deadline.</p>
            <div class="form-grid">
              <div class="form-field"><label>Open submissions</label><select id="dean-grade-window-enabled"><option value="1" ${window.ysnEnabled === 1 ? 'selected' : ''}>Enabled</option><option value="0" ${window.ysnEnabled !== 1 ? 'selected' : ''}>Disabled</option></select></div>
              <div class="form-field"><label>Opening date and time</label><input id="dean-grade-window-open" type="datetime-local" value="${formatLocal(window.dtmOpensAt)}" /></div>
              <div class="form-field"><label>Submission deadline</label><input id="dean-grade-window-close" type="datetime-local" value="${formatLocal(window.dtmClosesAt)}" /></div>
            </div>
            <button class="btn btn-primary" onclick="window.JOIApp.deanSaveGradeWindow()">Save Submission Window</button>
          </div>
        </div>
      `;
    } else if ((state.staffTab === 'registrar-colleges' && u.role === 'REGISTRAR') || (state.staffTab === 'admin-colleges' && u.role === 'ADMIN')) {
      content = renderRegistrarFacultyTransfersPanel(ov);
    } else if (state.staffTab === 'admin-dashboard' && u.role === 'ADMIN') {
      const cfg = ov.systemConfig || {
        strActiveSemester: '1st Semester AY 2026-2027',
        curDefaultPerUnitFee: 1850,
        curDefaultMiscFee: 6850,
        intPreRegistrationValidityDays: 7,
        ysnApplicationsOpen: 1
      };
      content = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>System Configuration &amp; Academic Parameters</h3>
            <span class="badge badge-navy">Admin Exclusive</span>
          </div>
          <div class="panel-body">
            <div class="form-grid">
              <div class="form-field">
                <label>Active Semester Label</label>
                <input id="cfg-semester" type="text" value="${escapeHtml(cfg.strActiveSemester)}" />
              </div>
              <div class="form-field">
                <label>Default Per-Unit Tuition Fee (PHP)</label>
                <input id="cfg-unit-fee" type="number" step="0.01" value="${Number(cfg.curDefaultPerUnitFee || 1850)}" />
              </div>
              <div class="form-field">
                <label>Default Miscellaneous Fee (PHP)</label>
                <input id="cfg-misc-fee" type="number" step="0.01" value="${Number(cfg.curDefaultMiscFee || 6850)}" />
              </div>
              <div class="form-field">
                <label>Pre-Registration Validity (days)</label>
                <input id="cfg-pre-reg-days" type="number" min="1" step="1" value="${Number(cfg.intPreRegistrationValidityDays || 7)}" />
              </div>
              <div class="form-field">
                <label>Online Applications Portal</label>
                <select id="cfg-apps-open">
                  <option value="1" ${Number(cfg.ysnApplicationsOpen) !== 0 ? 'selected' : ''}>Open (Accepting Applicants)</option>
                  <option value="0" ${Number(cfg.ysnApplicationsOpen) === 0 ? 'selected' : ''}>Closed</option>
                </select>
              </div>
            </div>
            <button class="btn btn-primary" onclick="window.JOIApp.adminSaveSystemConfig()">Save System Configuration</button>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Employee Account &amp; RBAC Management (tblEmployees)</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap" style="margin-bottom:18px;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Emp ID</th>
                    <th>Employee Code</th>
                    <th>Full Name</th>
                    <th>Email</th>
                    <th>RBAC Role / Dean Appointment</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.employees.map((e) => `
                    <tr>
                      <td><code>#${e.lngEmpID}</code></td>
                      <td>
                        <input id="adm-code-${e.lngEmpID}" type="text" value="${escapeHtml(e.strEmpCode || '')}" style="width:110px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;" />
                      </td>
                      <td><strong>${escapeHtml(e.strEmpName)}</strong><br/><small style="color:#64748b;">${escapeHtml(e.strEmpPosition || '')}</small></td>
                      <td><small>${escapeHtml(e.strEmpEmail || 'N/A')}</small></td>
                      <td>
                        <select id="adm-role-${e.lngEmpID}" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;">
                          ${['ADMIN', 'REGISTRAR', 'DEAN', 'FINANCE', 'FACULTY'].map((r) => `
                            <option value="${r}" ${e.strAccess === r ? 'selected' : ''}>${r === 'DEAN' ? 'DEAN — appoint as Dean' : r}</option>
                          `).join('')}
                        </select>
                        <label style="display:block;margin-top:5px;font-size:11px;">College</label>
                        <select id="adm-college-${e.lngEmpID}" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;">
                          <option value="">No college</option>
                          ${ov.colleges.map((college) => `<option value="${college.lngCollegeID}" ${Number(e.lngCollegeID) === Number(college.lngCollegeID) ? 'selected' : ''}>${escapeHtml(college.strCollegeName)}</option>`).join('')}
                        </select>
                      </td>
                      <td>
                        <select id="adm-active-${e.lngEmpID}" style="padding:4px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;">
                          <option value="1" ${e.ysnActive !== 0 ? 'selected' : ''}>Active</option>
                          <option value="0" ${e.ysnActive === 0 ? 'selected' : ''}>Deactivated</option>
                        </select>
                      </td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button class="btn btn-primary btn-sm" onclick="window.JOIApp.adminUpdateEmployee(${e.lngEmpID})">Save</button>
                          <button class="btn btn-outline btn-sm" onclick="window.JOIApp.adminResetPassword('staff', ${e.lngEmpID})">Set / Reset Password</button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            <div style="background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #cbd5e1;">
              <h4 style="font-size:13.5px;margin-bottom:10px;color:var(--joi-navy-dark);">Provision New Staff Account (ADM / REG / DEA / FIN / FAC)</h4>
              <div class="form-grid">
                <div class="form-field">
                  <label>Employee Code (Optional, auto-prefixed if blank)</label>
                  <input id="adm-emp-code" type="text" placeholder="e.g. REG-002" />
                </div>
                <div class="form-field">
                  <label>Full Name</label>
                  <input id="adm-emp-name" type="text" placeholder="e.g. Engr. Beatrice L. Villanueva" />
                </div>
                <div class="form-field">
                  <label>Email &mdash; Supabase Auth invitation</label>
                  <input id="adm-emp-email" type="email" placeholder="employee@joi.edu.ph" autocomplete="email" />
                </div>
                <div class="form-field">
                  <label>Job Position</label>
                  <select id="adm-emp-pos">
                    ${ov.positions.map((p) => `<option value="${p.lngEmpPositionID}">${escapeHtml(p.strEmpPosition)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label>RBAC Access Level</label>
                  <select id="adm-emp-role">
                    <option value="FACULTY">FACULTY</option>
                    <option value="REGISTRAR">REGISTRAR</option>
                    <option value="DEAN">DEAN</option>
                    <option value="FINANCE">FINANCE</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
                <div class="form-field">
                  <label>College (required for Dean / Faculty)</label>
                  <select id="adm-emp-college">
                    <option value="">Select a college</option>
                    ${ov.colleges.map((college) => `<option value="${college.lngCollegeID}">${escapeHtml(college.strCollegeName)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label>Department</label>
                  <input id="adm-emp-dept" type="text" value="Academic Affairs" />
                </div>
              </div>
              <button class="btn btn-primary" onclick="window.JOIApp.adminCreateEmployee()">Invite &amp; Create Staff Account</button>
              <p style="font-size:12px;color:#475569;margin:10px 0 0;">
                To appoint an existing account as Dean, choose <strong>DEAN — appoint as Dean</strong> in its RBAC dropdown and save.
                Staff sign in with Employee ID, registered email, and password. Use <strong>Set / Reset Password</strong> to set a password, then share it with the staff member through a secure channel. Saved passwords cannot be viewed later.
              </p>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Student Account Management (Password Reset &amp; Status)</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Student No.</th>
                    <th>Student Name</th>
                    <th>Email</th>
                    <th>Enrollment Status</th>
                    <th>Admin Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.students.map((s) => `
                    <tr>
                      <td><code>${escapeHtml(s.strStudentNo)}</code></td>
                      <td><strong>${escapeHtml(s.strLastName)}, ${escapeHtml(s.strFirstName)}</strong></td>
                      <td><small>${escapeHtml(s['hypE-mailAddress'] || 'N/A')}</small></td>
                      <td><span class="badge badge-navy">${escapeHtml(s.strEnrollmentStatus)}</span></td>
                      <td>
                        <button class="btn btn-outline btn-sm" onclick="window.JOIApp.adminResetPassword('student', ${s.lngStudentID})">Reset Password</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'office-inquiries') {
      const allInquiries = ov.inquiries || [];
      const flt = state.officeInquiriesFilter || { office: 'ALL', status: 'ALL', search: '' };
      const q = String(flt.search || '').trim().toLowerCase();
      const filteredInquiries = allInquiries.filter((inq) => {
        if (flt.office !== 'ALL' && inq.office !== flt.office) return false;
        if (flt.status !== 'ALL' && inq.status !== flt.status) return false;
        if (q) {
          const hay = `${inq.strStudentNo} ${inq.strFirstName} ${inq.strLastName} ${inq.office} ${inq.message}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const openCount = allInquiries.filter((i) => i.status === 'Open').length;
      const repliedCount = allInquiries.filter((i) => i.status === 'Replied').length;
      const doneCount = allInquiries.filter((i) => i.status === 'Done').length;
      const officeOptions = [...new Set(allInquiries.map((i) => i.office))];

      content = `
        <div class="kpi-grid" style="margin-bottom:16px;">
          <div class="kpi-card">
            <div class="kpi-label">Total Student Inquiries</div>
            <div class="kpi-value">${allInquiries.length}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Open / Awaiting Reply</div>
            <div class="kpi-value" style="color:var(--joi-warning);">${openCount}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Replied</div>
            <div class="kpi-value" style="color:var(--joi-navy);">${repliedCount}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Done / Resolved</div>
            <div class="kpi-value" style="color:var(--joi-success);">${doneCount}</div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <div>
              <h3>Centralized Student Inquiries Inbox</h3>
              <p style="margin:2px 0 0;font-size:12.5px;color:#64748b;">
                Showing inquiries routed to your office (${escapeHtml(u.role)}). Replies and Done status updates reflect immediately in the student's portal.
              </p>
            </div>
            <span class="badge badge-navy">${filteredInquiries.length} Shown</span>
          </div>
          <div class="panel-body">
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;align-items:center;">
              <input type="search" placeholder="Search student name, ID, or message..." value="${escapeHtml(flt.search || '')}"
                oninput="window.JOIApp.setOfficeInquiriesFilter('search', this.value)"
                style="flex:1;min-width:220px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;" />
              ${officeOptions.length > 1 ? `
                <select onchange="window.JOIApp.setOfficeInquiriesFilter('office', this.value)" style="padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;">
                  <option value="ALL" ${flt.office === 'ALL' ? 'selected' : ''}>All Offices</option>
                  ${officeOptions.map((off) => `<option value="${escapeHtml(off)}" ${flt.office === off ? 'selected' : ''}>${escapeHtml(off)}</option>`).join('')}
                </select>
              ` : ''}
              <select onchange="window.JOIApp.setOfficeInquiriesFilter('status', this.value)" style="padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;">
                <option value="ALL" ${flt.status === 'ALL' ? 'selected' : ''}>All Statuses</option>
                <option value="Open" ${flt.status === 'Open' ? 'selected' : ''}>Open (${openCount})</option>
                <option value="Replied" ${flt.status === 'Replied' ? 'selected' : ''}>Replied (${repliedCount})</option>
                <option value="Done" ${flt.status === 'Done' ? 'selected' : ''}>Done (${doneCount})</option>
              </select>
            </div>

            ${filteredInquiries.length === 0 ? `
              <div style="text-align:center;color:#64748b;padding:28px 16px;background:#f8fafc;border-radius:8px;border:1px dashed #cbd5e1;">
                No student inquiries match the current filter.
              </div>
            ` : filteredInquiries.map((inq) => {
              const isDone = inq.status === 'Done';
              const statusCls = isDone ? 'badge-success' : (inq.status === 'Replied' ? 'badge-info' : 'badge-warning');
              const borderColor = isDone ? '#157347' : (inq.status === 'Replied' ? '#102A4C' : '#C9A227');
              return `
              <div style="border:1px solid #cbd5e1;border-left:4px solid ${borderColor};border-radius:10px;padding:14px 16px;margin-bottom:14px;background:#ffffff;">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
                  <div>
                    <strong style="font-size:14.5px;color:var(--joi-navy-dark);">${escapeHtml(inq.strFirstName)} ${escapeHtml(inq.strLastName)}</strong>
                    <code style="margin-left:6px;">${escapeHtml(inq.strStudentNo)}</code>
                    ${inq.strEmail ? `<span style="color:#64748b;font-size:12px;margin-left:8px;">${escapeHtml(inq.strEmail)}</span>` : ''}
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="badge badge-info">${escapeHtml(inq.office)}</span>
                    <span class="badge ${statusCls}">${isDone ? 'Done / Resolved' : escapeHtml(inq.status)}</span>
                    <small style="color:#64748b;">#${inq.lngContactID} &bull; ${escapeHtml(formatSubmittedDate(inq.dteContactDate))}</small>
                    ${isDone
                      ? `<button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.staffSetInquiryStatus(${inq.lngContactID}, 'Open')">Reopen</button>`
                      : `<button type="button" class="btn btn-success btn-sm" onclick="window.JOIApp.staffSetInquiryStatus(${inq.lngContactID}, 'Done')">&#10003; Mark Done</button>`
                    }
                  </div>
                </div>

                <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px;font-size:13.5px;color:#0f172a;white-space:pre-wrap;">${escapeHtml(inq.message)}</div>

                ${isDone && inq.resolvedBy ? `
                  <div style="margin-top:8px;font-size:12px;font-weight:600;color:#157347;">
                    &#10003; Marked Done by ${escapeHtml(inq.resolvedBy)} &bull; ${escapeHtml(formatSubmittedDate(inq.resolvedAt))}
                  </div>
                ` : ''}

                ${(inq.replies || []).length > 0 ? `
                  <div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;">
                    ${inq.replies.map((r) => `
                      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:8px 10px;">
                        <div style="font-size:11.5px;font-weight:700;color:#157347;margin-bottom:2px;">
                          Reply by ${escapeHtml(r.strEmpName)} &bull; ${escapeHtml(formatSubmittedDate(r.dteContactDate))}
                        </div>
                        <div style="font-size:13px;color:#1e293b;white-space:pre-wrap;">${escapeHtml(r.message)}</div>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}

                <div style="margin-top:10px;display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;">
                  <textarea id="staff-inq-reply-${inq.lngContactID}" rows="2" placeholder="Write your official office response to this student..."
                    style="flex:1;min-width:240px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;font-family:inherit;font-size:13px;"></textarea>
                  <button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.staffReplyInquiry(${inq.lngContactID}, false)">Send Reply</button>
                  ${!isDone ? `<button type="button" class="btn btn-gold btn-sm" onclick="window.JOIApp.staffReplyInquiry(${inq.lngContactID}, true)">Reply &amp; Mark Done</button>` : ''}
                </div>
              </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    } else if (state.staffTab === 'admin-database' && u.role === 'ADMIN') {
      const tableMap = {
        tblEmployees: ov.employees,
        tblStudentInformation: ov.students,
        tblCourseList: ov.courses,
        tblSubjectSections: ov.sections,
        tblPayments: ov.payments,
        tblAdmissionDocuments: ov.documents,
        tblContacts: ov.contacts,
        tblDatabaseBackups: ov.backups
      };
      const rows = tableMap[state.adminSelectedTable] || [];
      const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

      content = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Database Management &amp; Live Supabase Table Inspector</h3>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="badge badge-success">Automated Daily Backup Active (NFR-008)</span>
              <button type="button" class="btn btn-gold btn-sm" onclick="window.JOIApp.runAdminBackupSnapshot()">Run Backup Snapshot Now</button>
            </div>
          </div>
          <div class="panel-body">
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
              ${Object.keys(tableMap).map((tName) => `
                <button class="btn ${state.adminSelectedTable === tName ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.selectAdminTable('${tName}')">
                  ${tName} (${tableMap[tName].length})
                </button>
              `).join('')}
            </div>

            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    ${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${rows.length === 0 ? `
                    <tr><td colspan="${Math.max(1, cols.length)}" style="text-align:center;color:#64748b;padding:20px;">No rows in ${escapeHtml(state.adminSelectedTable)}.</td></tr>
                  ` : rows.map((r) => `
                    <tr>
                      ${cols.map((c) => `<td>${escapeHtml(typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])}</td>`).join('')}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    const receiptPayment = state.financeReceiptPreviewPaymentId === null
      ? null
      : ov.payments.find((payment) => Number(payment.lngPaymentID) === state.financeReceiptPreviewPaymentId);
    const receiptFileName = String(receiptPayment?.strReceiptFileName || '');
    const receiptIsPdf = /\.pdf$/i.test(receiptFileName) || /\.pdf(?:\?|$)/i.test(String(receiptPayment?.strReceiptUrl || ''));
    const receiptPreview = state.staffTab === 'finance-payments' && receiptPayment?.strReceiptUrl
      ? `
        <div class="modal-backdrop receipt-preview-backdrop" role="presentation" onclick="window.JOIApp.closeFinanceReceipt()">
          <section class="modal-box receipt-preview-box" role="dialog" aria-modal="true" aria-labelledby="finance-receipt-title" onclick="event.stopPropagation()">
            <header class="receipt-preview-header">
              <div>
                <h2 id="finance-receipt-title">Payment Receipt / Screenshot</h2>
                <p>${escapeHtml(receiptPayment.strFirstName)} ${escapeHtml(receiptPayment.strLastName)} &bull; ${escapeHtml(receiptPayment.strStudentNo)} &bull; ${formatPHP(receiptPayment.curAmount)}</p>
              </div>
              <button type="button" class="btn btn-outline btn-sm" aria-label="Close receipt preview" onclick="window.JOIApp.closeFinanceReceipt()">Close</button>
            </header>
            <div class="receipt-preview-content">
              ${receiptIsPdf
                ? `<iframe class="document-preview-frame" title="Payment receipt PDF preview" src="${escapeHtml(receiptPayment.strReceiptUrl)}" referrerpolicy="no-referrer"></iframe>`
                : `<img class="receipt-preview-image" src="${escapeHtml(receiptPayment.strReceiptUrl)}" alt="Uploaded payment receipt for ${escapeHtml(receiptPayment.strStudentNo)}" />`}
            </div>
            <footer class="receipt-preview-footer" style="flex-wrap:wrap;gap:8px;">
              <span>${escapeHtml(receiptPayment.strPaymentMethod)} &bull; ${escapeHtml(formatSubmittedDate(receiptPayment.dteCreated))} &bull; <strong>${escapeHtml(paymentStatusLabel(receiptPayment.strStatus))}</strong></span>
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <button type="button" class="btn ${receiptPayment.strStatus === 'Paid / Verified' ? 'btn-success' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${Number(receiptPayment.lngPaymentID)}, 'Paid / Verified')">Mark Paid</button>
                <button type="button" class="btn ${String(receiptPayment.strStatus || '').includes('Pending') ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${Number(receiptPayment.lngPaymentID)}, 'Pending Verification')">Mark Pending</button>
                <button type="button" class="btn ${String(receiptPayment.strStatus || '').includes('Failed') || String(receiptPayment.strStatus || '').includes('Rejected') ? 'btn-danger' : 'btn-outline'} btn-sm" onclick="window.JOIApp.financeVerifyPayment(${Number(receiptPayment.lngPaymentID)}, 'Failed / Rejected')">Mark Failed</button>
                <a href="${escapeHtml(receiptPayment.strReceiptUrl)}" target="_blank" rel="noopener noreferrer">Open in new tab</a>
              </div>
            </footer>
          </section>
        </div>
      `
      : '';

    const registrarDocumentPreview = state.registrarDocumentPreview;
    const previewMimeType = String(registrarDocumentPreview?.strMimeType || '').toLowerCase();
    const previewFileName = String(registrarDocumentPreview?.strFileName || '');
    const isPreviewImage = previewMimeType.startsWith('image/')
      || /\.(png|jpe?g|webp|gif)$/i.test(previewFileName);
    const isPreviewPdf = previewMimeType === 'application/pdf' || /\.pdf$/i.test(previewFileName);
    let documentPreviewContent = '<p class="document-preview-message">Preparing a secure document preview…</p>';
    if (registrarDocumentPreview?.previewError) {
      documentPreviewContent = `<p class="document-preview-message" role="alert">${escapeHtml(registrarDocumentPreview.previewError)}</p>`;
    } else if (registrarDocumentPreview?.previewUrl && isPreviewImage) {
      documentPreviewContent = `<img class="document-preview-image" src="${escapeHtml(registrarDocumentPreview.previewUrl)}" alt="${escapeHtml(previewFileName || registrarDocumentPreview.strDocType)}" />`;
    } else if (registrarDocumentPreview?.previewUrl && isPreviewPdf) {
      documentPreviewContent = `<iframe class="document-preview-frame" title="${escapeHtml(registrarDocumentPreview.strDocType)} document preview" src="${escapeHtml(registrarDocumentPreview.previewUrl)}" referrerpolicy="no-referrer"></iframe>`;
    } else if (registrarDocumentPreview?.previewUrl) {
      documentPreviewContent = `<p class="document-preview-message">This file type cannot be previewed in the portal. <a href="${escapeHtml(registrarDocumentPreview.previewUrl)}" target="_blank" rel="noopener noreferrer">Open the uploaded file</a>.</p>`;
    }

    const documentPreview = registrarDocumentPreview
      ? `
        <div class="modal-backdrop document-preview-backdrop" role="presentation" onclick="window.JOIApp.closeRegistrarDocument()">
          <section class="modal-box document-preview-box" role="dialog" aria-modal="true" aria-labelledby="registrar-document-preview-title" onclick="event.stopPropagation()">
            <header class="document-preview-header">
              <div>
                <h2 id="registrar-document-preview-title">${escapeHtml(registrarDocumentPreview.strDocType)}</h2>
                <p>${escapeHtml(registrarDocumentPreview.strFileName)} &bull; ${escapeHtml(formatSubmittedDate(registrarDocumentPreview.dteUploaded) || 'Date unavailable')}</p>
              </div>
              <button type="button" class="btn btn-outline btn-sm" aria-label="Close document preview" onclick="window.JOIApp.closeRegistrarDocument()">Close</button>
            </header>
            <div class="document-preview-content">${documentPreviewContent}</div>
            <footer class="document-preview-footer">
              <span>${escapeHtml(registrarDocumentPreview.strFirstName || '')} ${escapeHtml(registrarDocumentPreview.strLastName || '')} &bull; ${escapeHtml(registrarDocumentPreview.strStudentNo || '')}</span>
              <span class="badge ${registrarDocumentPreview.strStatus === 'Approved' ? 'badge-success' : (registrarDocumentPreview.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning')}">${escapeHtml(registrarDocumentPreview.strStatus)}</span>
              ${registrarDocumentPreview.previewUrl ? `<a href="${escapeHtml(registrarDocumentPreview.previewUrl)}" target="_blank" rel="noopener noreferrer">Open in new tab</a>` : ''}
            </footer>
          </section>
        </div>
      `
      : '';

    return `
      <div class="portal-shell">
        <div class="portal-topbar">
          <div class="portal-brand">
            <img src="/assets/crest.png" alt="JOI Crest" />
            <div>
              <h1>Jewel of Intellect Academy &mdash; School Access Portal</h1>
              <p>Welcome <strong>${escapeHtml(u.name)}</strong> (${escapeHtml(u.empCode || '')})</p>
            </div>
          </div>
          <div class="portal-user-controls">
            <button type="button" class="btn btn-outline btn-sm" onclick="window.JOIApp.refreshCurrentPortal()" title="Refresh latest updates without signing out">&#x21bb; Refresh</button>
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.logout()">Sign Out</button>
          </div>
        </div>

        <div class="portal-container">
          ${(() => {
            const lifecycleTabIds = new Set(REGISTRAR_LIFECYCLE_TABS.map((t) => t.id));
            const hasLifecycleTabs = tabs.some((t) => lifecycleTabIds.has(t.id));
            const managementTabs = tabs.filter((t) => !lifecycleTabIds.has(t.id));
            const openInquiryCount = (ov.inquiries || []).filter((i) => i.status === 'Open').length;
            const renderTabLabel = (t) => {
              const badge = t.id === 'office-inquiries' && openInquiryCount > 0
                ? `<span class="tab-count-pill">${openInquiryCount}</span>`
                : '';
              return `<span>${escapeHtml(t.label)}</span>${badge}`;
            };
            if (hasLifecycleTabs && managementTabs.length) {
              const isStudentRecordsActive = lifecycleTabIds.has(state.staffTab);
              const studentRecordsTarget = state.lastRegistrarLifecycleTab || 'registrar-official';
              return `
                <div class="portal-tabs">
                  <button class="portal-tab-btn ${isStudentRecordsActive ? 'active' : ''}" onclick="window.JOIApp.setStaffTab('${studentRecordsTarget}')">
                    Student Records
                  </button>
                  ${managementTabs.map((t) => `
                    <button class="portal-tab-btn ${state.staffTab === t.id ? 'active' : ''}" onclick="window.JOIApp.setStaffTab('${t.id}')">
                      ${renderTabLabel(t)}
                    </button>
                  `).join('')}
                </div>
              `;
            }
            return `
              <div class="portal-tabs">
                ${tabs.map((t) => `
                  <button class="portal-tab-btn ${state.staffTab === t.id ? 'active' : ''}" onclick="window.JOIApp.setStaffTab('${t.id}')">
                    ${renderTabLabel(t)}
                  </button>
                `).join('')}
              </div>
            `;
          })()}

          ${content}
        </div>
        ${receiptPreview}
        ${documentPreview}
      </div>
    `;
  }

  function renderCurriculumPanel(curriculumMap, allowedCodes, title = 'Official Course Curriculum & Subject Catalog') {
    if (!curriculumMap || typeof curriculumMap !== 'object') return '';
    const codes = (allowedCodes && allowedCodes.length ? allowedCodes : Object.keys(curriculumMap))
      .filter((code) => Boolean(curriculumMap[code]));
    if (!codes.length) return '';
    const cb = state.curriculumBrowser || { courseCode: '', yearLevel: 1, semester: 1 };
    const selectedCode = codes.includes(cb.courseCode) ? cb.courseCode : codes[0];
    const prog = curriculumMap[selectedCode];
    const year = Math.max(1, Math.min(4, Number(cb.yearLevel) || 1));
    const sem = Number(cb.semester) === 2 ? 2 : 1;
    const termKey = `${year}-${sem}`;
    const term = prog?.terms?.[termKey];
    const subjects = term?.subjects || [];

    return `
      <div class="panel-card" style="margin-top:16px;">
        <div class="panel-header">
          <h3>${escapeHtml(title)}</h3>
          <span class="badge badge-navy">${escapeHtml(selectedCode)} &bull; Year ${year}, ${sem === 1 ? '1st' : '2nd'} Semester (${term?.units || 0} Units)</span>
        </div>
        <div class="panel-body">
          ${prog?.durationNote ? `
            <div class="alert-banner alert-info" style="margin-bottom:14px;">
              <div><strong>Architecture Program Duration Notice:</strong> ${escapeHtml(prog.durationNote)}</div>
            </div>
          ` : ''}
          <div class="form-grid" style="align-items:end;margin-bottom:14px;">
            ${codes.length > 1 ? `
              <div class="form-field">
                <label>Degree Program</label>
                <select onchange="window.JOIApp.setCurriculumFilter('courseCode', this.value)">
                  ${codes.map((code) => `<option value="${escapeHtml(code)}" ${code === selectedCode ? 'selected' : ''}>${escapeHtml(code)} — ${escapeHtml(curriculumMap[code].name)}</option>`).join('')}
                </select>
              </div>
            ` : `
              <div class="form-field">
                <label>Degree Program</label>
                <input type="text" readonly value="${escapeHtml(selectedCode)} — ${escapeHtml(prog.name)}" />
              </div>
            `}
            <div class="form-field">
              <label>Year Level</label>
              <select onchange="window.JOIApp.setCurriculumFilter('yearLevel', Number(this.value))">
                ${[1, 2, 3, 4].map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y === 1 ? '1st' : (y === 2 ? '2nd' : (y === 3 ? '3rd' : '4th'))} Year</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label>Semester</label>
              <select onchange="window.JOIApp.setCurriculumFilter('semester', Number(this.value))">
                <option value="1" ${sem === 1 ? 'selected' : ''}>1st Semester</option>
                <option value="2" ${sem === 2 ? 'selected' : ''}>2nd Semester</option>
              </select>
            </div>
          </div>
          <div class="data-table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Subject Code</th>
                  <th>Subject Name</th>
                  <th style="text-align:center;">Units</th>
                </tr>
              </thead>
              <tbody>
                ${subjects.map((subj, idx) => `
                  <tr>
                    <td><code>${escapeHtml(`${selectedCode}-${year}${sem}-${String(idx + 1).padStart(2, '0')}`)}</code></td>
                    <td><strong>${escapeHtml(subj.name)}</strong></td>
                    <td style="text-align:center;">${Number(subj.units)}</td>
                  </tr>
                `).join('')}
                <tr style="background:#f8fafc;font-weight:700;">
                  <td colspan="2" style="text-align:right;">Total Semester Units</td>
                  <td style="text-align:center;">${Number(term?.units || 0)} Units</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function renderSubmissionConfirmationModal() {
    const modal = state.submissionConfirmationModal;
    if (!modal) return '';
    const webmail = getWebmailProviderInfo(modal.email);
    return `
      <div class="modal-backdrop submission-modal-backdrop" role="presentation">
        <section class="modal-box submission-modal-box" role="dialog" aria-modal="true" aria-labelledby="submission-modal-title" onclick="event.stopPropagation()">
          <header class="submission-modal-header">
            <img src="/assets/crest.png" alt="JOI Crest" class="submission-modal-crest" />
            <div>
              <h2 id="submission-modal-title">Thank you for choosing JEWEL OF INTELLECT!</h2>
              <p>Online Admissions &bull; Application Submitted</p>
            </div>
          </header>
          <div class="submission-modal-body">
            <p class="submission-modal-message">
              Your application has been successfully submitted and is now under review. Please wait for further updates. Thank you!
            </p>
            <div class="submission-account-ref-box">
              <div class="submission-account-ref-title">Account &amp; Login Reference</div>
              <div class="submission-account-ref-row">
                <span class="submission-account-ref-label">Assigned Student ID:</span>
                <span class="submission-account-ref-val">
                  <code class="submission-modal-ref-code">${escapeHtml(modal.studentNo || '—')}</code>
                  <span class="submission-account-ref-hint">(Primary Login ID)</span>
                </span>
              </div>
              <div class="submission-account-ref-row">
                <span class="submission-account-ref-label">Generated Username:</span>
                <span class="submission-account-ref-val">
                  <code class="submission-modal-ref-code">${escapeHtml(modal.username || '—')}</code>
                  <span class="submission-account-ref-hint">(Also accepted for Login &bull; editable after email verification)</span>
                </span>
              </div>
              <div class="submission-account-ref-row">
                <span class="submission-account-ref-label">Generated Password:</span>
                <span class="submission-account-ref-val">
                  <code class="submission-modal-ref-code" style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;font-size:15px;">${escapeHtml(modal.temporaryPassword || '—')}</code>
                  ${modal.temporaryPassword ? `
                    <button type="button" class="btn btn-outline btn-sm" style="padding:2px 8px;font-size:11.5px;" onclick="window.JOIApp.copyGeneratedCredentials('password')">Copy Password</button>
                  ` : ''}
                </span>
              </div>
              <div style="background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;padding:10px 12px;font-size:12.5px;color:#92400e;line-height:1.5;">
                <strong>IMPORTANT — Please Save Your Generated Password Now:</strong>
                Write down or copy your <strong>Assigned Student ID</strong>, <strong>Generated Username</strong>, and <strong>Generated Password</strong> before closing this pop-up. You must save this password to log in (it will not be shown here again). Once your email is verified, you can change both your username and password in your account.
                ${modal.temporaryPassword ? `
                  <div style="margin-top:8px;">
                    <button type="button" class="btn btn-outline btn-sm" style="font-size:12px;" onclick="window.JOIApp.copyGeneratedCredentials('all')">Copy All Credentials</button>
                  </div>
                ` : ''}
              </div>
              <div class="submission-account-ref-row">
                <span class="submission-account-ref-label">Verification Email Sent To:</span>
                <span class="submission-account-ref-val">
                  ${modal.email ? `
                    <a href="${escapeHtml(webmail.url)}" target="_blank" rel="noopener noreferrer" class="submission-email-link" title="${escapeHtml(webmail.label)}">
                      ${escapeHtml(modal.email)} ↗
                    </a>
                  ` : '—'}
                  <span class="submission-account-ref-hint">(Please check your inbox to verify your account)</span>
                </span>
              </div>
              <div class="submission-webmail-action" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                ${modal.email ? `
                  <a href="${escapeHtml(webmail.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">
                    ${escapeHtml(webmail.label)} &rarr;
                  </a>
                ` : ''}
                ${modal.localVerifyUrl ? `
                  <a href="${escapeHtml(modal.localVerifyUrl)}" class="btn btn-primary btn-sm">
                    Verify My Account Now
                  </a>
                ` : ''}
              </div>
            </div>
            ${!modal.emailSent && modal.emailError ? `<p class="submission-modal-warning">Email delivery notice: ${escapeHtml(modal.emailError)}</p>` : ''}
            ${modal.localVerifyUrl && modal.emailDeliveryProvider !== 'smtp' && modal.emailDeliveryProvider !== 'resend' ? `<p class="submission-modal-note" style="font-size:12px;margin-top:6px;">Tip: To deliver verification emails directly to any inbox, configure <code>RESEND_API_KEY</code> and <code>EMAIL_FROM</code> (or SMTP credentials) in your environment variables.</p>` : ''}
            ${modal.uploadErrors && modal.uploadErrors.length ? `<p class="submission-modal-warning">Some documents could not be uploaded automatically (${escapeHtml(modal.uploadErrors.join(' '))}). Sign in to retry.</p>` : ''}
          </div>
          <footer class="submission-modal-footer">
            <button type="button" class="btn btn-primary" onclick="window.JOIApp.closeSubmissionConfirmationModal('students-auth')">Proceed to Student Login</button>
          </footer>
        </section>
      </div>
    `;
  }

  function renderDeanFacultySubjectsModal() {
    const empId = state.deanFacultySubjectsModalEmpId;
    if (!empId || !state.staffOverview) return '';
    const ov = state.staffOverview;
    const faculty = (ov.facultyList || []).find((f) => Number(f.lngEmpID) === Number(empId));
    if (!faculty) return '';

    const df = state.deanFacultyFilter || { programCode: 'ALL' };
    const allSections = (ov.sections || []).filter((sec) => Number(sec.lngFacultyEmpID) === Number(empId));
    const seen = new Map();
    for (const sec of allSections) {
      const key = `${String(sec.strSubjectCode || '').trim().toUpperCase()}||${String(sec.strSectionName || '').trim().toUpperCase()}`;
      if (!seen.has(key)) seen.set(key, sec);
    }
    let assigned = [...seen.values()];
    if (df.programCode && df.programCode !== 'ALL') {
      assigned = assigned.filter((sec) => String(sec.strCourseCode || '') === String(df.programCode));
    }
    assigned.sort((a, b) => {
      const codeCmp = String(a.strSubjectCode || '').localeCompare(String(b.strSubjectCode || ''), 'en', { sensitivity: 'base', numeric: true });
      if (codeCmp !== 0) return codeCmp;
      return String(a.strSectionName || '').localeCompare(String(b.strSectionName || ''), 'en', { sensitivity: 'base', numeric: true });
    });

    const totalClasses = assigned.length;
    const totalUnits = assigned.reduce((sum, sec) => sum + (Number(sec.intUnits) || 0), 0);
    const collegeName = ov.college?.strCollegeName || faculty.strDepartment || 'College';

    return `
      <div class="modal-backdrop df-modal-backdrop" role="presentation" onclick="window.JOIApp.closeDeanFacultySubjectsModal()">
        <section class="modal-box df-modal-box" role="dialog" aria-modal="true" aria-labelledby="df-modal-title" onclick="event.stopPropagation()">
          <header class="df-modal-header">
            <div class="df-modal-title-wrap">
              <h2 id="df-modal-title">Assigned Subjects &mdash; ${escapeHtml(faculty.strEmpName || '')} (${escapeHtml(faculty.strEmpCode || '—')})</h2>
              <p class="df-modal-subtitle">
                ${escapeHtml(collegeName)} &bull; ${totalClasses} ${totalClasses === 1 ? 'Class' : 'Classes'} &bull; ${totalUnits} ${totalUnits === 1 ? 'Unit' : 'Units'}
              </p>
            </div>
            <button type="button" class="df-modal-close" aria-label="Close Assigned Subjects modal" onclick="window.JOIApp.closeDeanFacultySubjectsModal()">&#10005;</button>
          </header>

          <div class="df-modal-body">
            <div class="data-table-wrap">
              <table class="mcl-table df-modal-table">
                <thead>
                  <tr>
                    <th class="mcl-col-num">#</th>
                    <th>Subject Code</th>
                    <th>Subject Description</th>
                    <th>Section</th>
                    <th class="df-modal-col-units">Units</th>
                    <th>Schedule</th>
                    <th>Assigned Room</th>
                  </tr>
                </thead>
                <tbody>
                  ${assigned.map((sec, idx) => `
                    <tr>
                      <td class="mcl-col-num">${idx + 1}</td>
                      <td class="df-modal-col-code"><strong>${escapeHtml(sec.strSubjectCode || '—')}</strong></td>
                      <td>${escapeHtml(sec.strSubjectTitle || '—')}</td>
                      <td class="df-modal-col-sec">
                        <span class="badge badge-navy">${escapeHtml(sec.strSectionName || '—')}</span>
                      </td>
                      <td class="df-modal-col-units">${escapeHtml(sec.intUnits ?? 0)}</td>
                      <td class="df-modal-col-sched">${escapeHtml(sec.strSchedule || 'TBA')}</td>
                      <td class="df-modal-col-room">${escapeHtml(sec.strRoom || 'TBA')}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="7" style="text-align:center;color:#64748b;font-style:italic;padding:20px;">No subjects currently assigned to this professor.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <footer class="df-modal-footer">
            <div class="df-modal-summary">
              <span><strong>Total Assigned Classes:</strong> ${totalClasses}</span>
              <span class="df-modal-summary-sep">&bull;</span>
              <span><strong>Total Credit Units:</strong> ${totalUnits}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.JOIApp.closeDeanFacultySubjectsModal()">Close</button>
          </footer>
        </section>
      </div>
    `;
  }

  // =========================================================================
  // 15-MINUTE IDLE SESSION TIMEOUT MONITOR (NFR-007)
  // =========================================================================
  const IDLE_WARNING_MS = 13 * 60 * 1000; // 13 minutes -> 2-minute countdown warning
  const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes -> automatic sign-out
  const idleMonitor = {
    active: false,
    warningVisible: false,
    lastActivityAt: Date.now(),
    warningTimer: null,
    logoutTimer: null,
    countdownInterval: null,
    throttleUntil: 0,
    listenersBound: false
  };

  function formatIdleCountdown(msRemaining) {
    const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function renderIdleTimeoutModal() {
    const container = document.getElementById('idle-timeout-modal-root');
    if (!container) return;
    if (!idleMonitor.warningVisible || !state.currentUser) {
      container.innerHTML = '';
      return;
    }
    const remainingMs = Math.max(0, (idleMonitor.lastActivityAt + IDLE_TIMEOUT_MS) - Date.now());
    container.innerHTML = `
      <div class="idle-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="idle-timeout-title">
        <div class="idle-modal-card">
          <h3 id="idle-timeout-title">Session Inactivity Warning</h3>
          <p>Your session will expire in 2 minutes due to inactivity. Please confirm if you would like to continue working.</p>
          <div class="idle-countdown-pill" id="idle-timeout-countdown">${formatIdleCountdown(remainingMs)}</div>
          <div class="idle-modal-actions">
            <button type="button" class="btn btn-gold" onclick="window.JOIApp.staySignedIn()">Stay Signed In</button>
            <button type="button" class="btn btn-outline" onclick="window.JOIApp.logout()">Sign Out Now</button>
          </div>
        </div>
      </div>
    `;
  }

  function clearIdleTimers() {
    if (idleMonitor.warningTimer) clearTimeout(idleMonitor.warningTimer);
    if (idleMonitor.logoutTimer) clearTimeout(idleMonitor.logoutTimer);
    if (idleMonitor.countdownInterval) clearInterval(idleMonitor.countdownInterval);
    idleMonitor.warningTimer = null;
    idleMonitor.logoutTimer = null;
    idleMonitor.countdownInterval = null;
  }

  function stopIdleMonitor() {
    idleMonitor.active = false;
    idleMonitor.warningVisible = false;
    clearIdleTimers();
    renderIdleTimeoutModal();
  }

  function scheduleIdleTimers() {
    clearIdleTimers();
    idleMonitor.lastActivityAt = Date.now();
    idleMonitor.warningVisible = false;
    renderIdleTimeoutModal();

    idleMonitor.warningTimer = setTimeout(() => {
      if (!state.currentUser) return;
      idleMonitor.warningVisible = true;
      renderIdleTimeoutModal();
      idleMonitor.countdownInterval = setInterval(() => {
        if (!state.currentUser || !idleMonitor.warningVisible) {
          clearInterval(idleMonitor.countdownInterval);
          idleMonitor.countdownInterval = null;
          return;
        }
        const remainingMs = Math.max(0, (idleMonitor.lastActivityAt + IDLE_TIMEOUT_MS) - Date.now());
        const el = document.getElementById('idle-timeout-countdown');
        if (el) el.textContent = formatIdleCountdown(remainingMs);
      }, 1000);
    }, IDLE_WARNING_MS);

    idleMonitor.logoutTimer = setTimeout(() => {
      if (!state.currentUser) return;
      stopIdleMonitor();
      try {
        sessionStorage.removeItem('joi_session_token');
        localStorage.removeItem('joi_session_token');
      } catch (_) {}
      window.JOIApp.logout('Your session expired after 15 minutes of inactivity. Please sign in again.');
    }, IDLE_TIMEOUT_MS);
  }

  function handleUserActivity() {
    if (!idleMonitor.active || !state.currentUser) return;
    // Once the warning modal is displayed, require explicit "Stay Signed In" click
    if (idleMonitor.warningVisible) return;
    const now = Date.now();
    if (now < idleMonitor.throttleUntil) return;
    idleMonitor.throttleUntil = now + 1000;
    scheduleIdleTimers();
  }

  function syncIdleMonitorWithAuth() {
    if (!idleMonitor.listenersBound && typeof window !== 'undefined') {
      ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach((evt) => {
        window.addEventListener(evt, handleUserActivity, { passive: true });
      });
      idleMonitor.listenersBound = true;
    }
    const isAuthenticated = Boolean(state.currentUser && state.currentUser.token);
    if (isAuthenticated && !idleMonitor.active) {
      idleMonitor.active = true;
      scheduleIdleTimers();
    } else if (!isAuthenticated && idleMonitor.active) {
      stopIdleMonitor();
    }
  }

  const SESSION_STORAGE_KEY = 'joi_active_session_v1';

  function persistSessionState() {
    try {
      if (!state.currentUser || !state.currentUser.token) return;
      const payload = {
        currentUser: state.currentUser,
        view: state.view,
        studentTab: state.studentTab,
        staffTab: state.staffTab,
        lastRegistrarLifecycleTab: state.lastRegistrarLifecycleTab,
        savedAt: Date.now()
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  function clearPersistedSession() {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (_) {}
  }

  async function refreshCurrentPortal({ silent = false } = {}) {
    if (!state.currentUser || !state.currentUser.token) return;
    if (state.portalRefreshing) return;
    state.portalRefreshing = true;
    try {
      if (state.currentUser.userType === 'applicant') {
        state.applicantStatus = await apiFetch('/api/applicant/status');
        state.view = 'application-status';
        render();
      } else if (state.currentUser.userType === 'student') {
        if (state.currentUser.mustChangePassword) {
          state.view = 'student-password-change';
          render();
        } else {
          state.view = 'student-portal';
          await refreshStudentPortal();
        }
      } else {
        state.view = 'staff-portal';
        await refreshStaffPortal();
      }
      persistSessionState();
      if (!silent) showToast('Portal data refreshed.', 'success');
    } catch (err) {
      if (!silent) showToast(err.message || 'Unable to refresh portal data.', 'error');
      throw err;
    } finally {
      state.portalRefreshing = false;
    }
  }

  async function restorePersistedSession() {
    let saved = null;
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return false;
      saved = JSON.parse(raw);
    } catch (_) {
      clearPersistedSession();
      return false;
    }
    if (!saved || !saved.currentUser || !saved.currentUser.token) {
      clearPersistedSession();
      return false;
    }
    // Enforce NFR-007 15-minute idle expiration across browser reloads
    if (saved.savedAt && (Date.now() - Number(saved.savedAt)) >= IDLE_TIMEOUT_MS) {
      clearPersistedSession();
      return false;
    }
    state.currentUser = saved.currentUser;
    if (saved.studentTab) state.studentTab = saved.studentTab;
    if (saved.staffTab) state.staffTab = saved.staffTab;
    if (saved.lastRegistrarLifecycleTab) state.lastRegistrarLifecycleTab = saved.lastRegistrarLifecycleTab;
    const validAuthViews = new Set(['application-status', 'student-password-change', 'student-portal', 'staff-portal']);
    if (validAuthViews.has(saved.view)) {
      state.view = saved.view;
    } else if (saved.currentUser.userType === 'applicant') {
      state.view = 'application-status';
    } else if (saved.currentUser.userType === 'student') {
      state.view = saved.currentUser.mustChangePassword ? 'student-password-change' : 'student-portal';
    } else {
      state.view = 'staff-portal';
    }
    render();
    try {
      await refreshCurrentPortal({ silent: true });
      return true;
    } catch (err) {
      clearPersistedSession();
      state.currentUser = null;
      state.studentBundle = null;
      state.applicantStatus = null;
      state.staffOverview = null;
      state.view = 'landing';
      render();
      return false;
    }
  }

  function render() {
    const root = document.getElementById('app-root');
    if (!root) return;
    clearPaymentReceiptPreview();
    Object.values(state.documentPreviewUrls).forEach((url) => URL.revokeObjectURL(url));
    state.documentPreviewUrls = {};

    let html = '';
    if (state.view === 'landing') {
      html = renderLandingView();
    } else if (state.view === 'applicants-auth') {
      html = renderApplicantsAuthView();
    } else if (state.view === 'students-auth') {
      html = renderStudentsAuthView();
    } else if (state.view === 'faculty-auth') {
      html = renderFacultyAuthView();
    } else if (state.view === 'password-recovery') {
      html = renderPasswordRecoveryView();
    } else if (state.view === 'applicant-intake') {
      html = renderApplicantIntakeWizard();
    } else if (state.view === 'application-status') {
      html = renderApplicantStatus();
    } else if (state.view === 'student-password-change') {
      html = renderStudentPasswordChange();
    } else if (state.view === 'student-portal') {
      html = renderStudentPortal();
    } else if (state.view === 'staff-portal') {
      html = renderStaffPortal();
    }
    root.innerHTML = html + renderForgotPasswordModal() + renderSubmissionConfirmationModal() + renderDeanFacultySubjectsModal();
    syncIdleMonitorWithAuth();
    persistSessionState();
  }

  // =========================================================================
  // EXPORTED GLOBAL CONTROLLER ACTIONS
  // =========================================================================
  window.JOIApp = {
    navigate,
    dismissAuthNotice() {
      state.authNotice = null;
      render();
    },
    openForgotPassword,
    closeForgotPassword,
    setForgotPasswordField(field, value) {
      state.forgotPasswordModal[field] = value;
      if (state.forgotPasswordModal.error) {
        state.forgotPasswordModal.error = '';
      }
    },
    submitForgotPassword,
    setRecoveryField(field, value) {
      state.passwordRecovery[field] = value;
      if (state.passwordRecovery.error) {
        state.passwordRecovery.error = '';
      }
    },
    toggleRecoveryPassword(field) {
      if (field !== 'showNewPassword' && field !== 'showConfirmPassword') return;
      state.passwordRecovery[field] = !state.passwordRecovery[field];
      render();
    },
    submitPasswordRecovery,
    setAuthField(field, value) {
      state.authInput[field] = value;
    },
    togglePassword() {
      state.authInput.showPassword = !state.authInput.showPassword;
      render();
    },
    toggleIntakePassword() {
      const el = document.getElementById('intake-password-input');
      if (!el) return;
      const show = el.dataset.show === 'true';
      el.type = show ? 'password' : 'text';
      el.dataset.show = String(!show);
      const btn = el.parentElement.querySelector('button');
      if (btn) btn.textContent = show ? '🙈' : '👁';
    },
    clearAuth() {
      state.authInput.identifier = '';
      state.authInput.password = '';
      state.authInput.staffEmail = '';
      render();
    },
    verifyStaffEmployeeId,
    resetStaffVerification() {
      state.authInput.staffVerified = null;
      state.authInput.staffEmail = '';
      state.authInput.password = '';
      render();
    },
    submitAuth(mode) {
      loginWithCredentials(mode, state.authInput.identifier, state.authInput.password);
    },
    staySignedIn() {
      if (!state.currentUser) return;
      idleMonitor.active = true;
      scheduleIdleTimers();
      showToast('Session extended. You remain signed in.', 'success');
    },
    async runAdminBackupSnapshot() {
      if (state.currentUser?.role !== 'ADMIN') {
        showToast('Only the System Administrator can run database backup operations.', 'error');
        return;
      }
      try {
        const res = await apiFetch('/api/admin/backup', { method: 'POST' });
        showToast(res.message || 'Database backup snapshot created.', 'success');
        await refreshStaffPortal();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setOfficeInquiriesFilter(key, value) {
      if (!state.officeInquiriesFilter) {
        state.officeInquiriesFilter = { office: 'ALL', status: 'ALL', search: '' };
      }
      state.officeInquiriesFilter[key] = value;
      render();
    },
    async staffReplyInquiry(contactId, markDone = false) {
      const textarea = document.getElementById(`staff-inq-reply-${contactId}`);
      const reply = String(textarea?.value || '').trim();
      if (!reply) {
        showToast('Please enter a reply message first.', 'error');
        return;
      }
      try {
        const res = await apiFetch('/api/staff/reply-inquiry', {
          method: 'POST',
          body: JSON.stringify({ contactId: Number(contactId), reply, markDone: Boolean(markDone) })
        });
        showToast(res.message || 'Reply sent to student.', 'success');
        await refreshStaffPortal();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async staffSetInquiryStatus(contactId, status) {
      try {
        const res = await apiFetch('/api/staff/update-inquiry-status', {
          method: 'POST',
          body: JSON.stringify({ contactId: Number(contactId), status })
        });
        showToast(res.message || `Inquiry marked as ${status}.`, 'success');
        await refreshStaffPortal();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    refreshCurrentPortal() {
      refreshCurrentPortal({ silent: false }).catch(() => {});
    },
    logout(customMessage) {
      stopIdleMonitor();
      clearPersistedSession();
      state.currentUser = null;
      state.studentBundle = null;
      state.studentPaymentStatusFilter = 'ALL';
      state.studentDocCategoryFilter = 'ALL';
      state.studentGradesTermFilter = 'ALL';
      state.lastStudentInquiryNotice = null;
      state.applicantStatus = null;
      state.staffOverview = null;
      state.financeReceiptPreviewPaymentId = null;
      state.registrarDocumentPreview = null;
      state.registrarPage = null;
      state.registrarProfile = null;
      state.lastVerificationEmailNotice = null;
      state.verificationEmailResending = false;
      state.masterClassList = {
        programCode: 'ALL',
        subjectCode: '',
        sectionId: '',
        loading: false,
        error: '',
        data: null
      };
      state.facultyGradesFilter = {
        subjectCode: '',
        sectionId: '',
        bulkBusy: false
      };
      state.deanWorkloadsFilter = {
        programCode: 'ALL',
        status: 'ALL',
        search: ''
      };
      state.deanFacultyFilter = {
        programCode: 'ALL',
        search: ''
      };
      state.deanGradesFilter = {
        subjectCode: 'ALL',
        sectionId: 'ALL',
        status: 'Submitted',
        search: '',
        bulkBusy: false
      };
      state.registrarCollegesFilter = {
        collegeId: 'ALL',
        search: ''
      };
      state.registrarSectionsFilter = {
        courseId: 'ALL',
        sectionName: 'ALL',
        search: ''
      };
      state.masterListSectionFilter = 'ALL';
      state.masterListSearch = '';
      navigate('landing');
      showToast(typeof customMessage === 'string' && customMessage ? customMessage : 'You have been signed out safely.');
    },
    async refreshApplicantStatus() {
      try {
        state.applicantStatus = await apiFetch('/api/applicant/status');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async resendVerificationEmail() {
      if (state.verificationEmailResending) return;
      state.verificationEmailResending = true;
      render();
      try {
        const res = await apiFetch('/api/applicant/resend-verification', {
          method: 'POST'
        });
        state.lastVerificationEmailNotice = null;
        if (res.alreadyVerified) {
          state.applicantStatus = await apiFetch('/api/applicant/status');
        }
        showToast(res.message || 'Verification email resent. Please check your inbox and spam folder.', 'success');
      } catch (err) {
        state.lastVerificationEmailNotice = err.message;
        showToast(err.message, 'error');
      } finally {
        state.verificationEmailResending = false;
        render();
      }
    },
    async completeStudentPasswordChange() {
      try {
        const password = document.getElementById('student-new-password')?.value || '';
        const confirmation = document.getElementById('student-confirm-password')?.value || '';
        if (password.length < 12) throw new Error('Choose a password with at least 12 characters.');
        if (password !== confirmation) throw new Error('The password confirmation does not match.');
        const response = await apiFetch('/api/student/change-password', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.currentUser.studentId, password })
        });
        state.currentUser.mustChangePassword = false;
        await refreshStudentPortal();
        state.studentTab = 'overview';
        state.view = 'student-portal';
        render();
        showToast(response.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    toggleFieldPassword(inputId, btnEl) {
      const input = document.getElementById(inputId);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      if (btnEl) {
        btnEl.setAttribute('aria-pressed', String(!showing));
        btnEl.innerHTML = renderPasswordEyeIcon(!showing);
      }
    },
    async changeStudentPassword() {
      try {
        const password = document.getElementById('student-new-password')?.value || '';
        const confirmation = document.getElementById('student-confirm-password')?.value || '';
        if (password.length < 12) throw new Error('Choose a password with at least 12 characters.');
        if (password !== confirmation) throw new Error('The password confirmation does not match.');
        const response = await apiFetch('/api/student/change-password', {
          method: 'POST',
          body: JSON.stringify({ studentId: state.currentUser.studentId, password })
        });
        showToast(response.message, 'success');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    printRegistrationForm,
    printSelectedRegistrationForm(formType, selectorId = 'registration-print-student') {
      const studentId = document.getElementById(selectorId)?.value;
      if (!studentId) {
        showToast('Select a student before printing a registration form.', 'error');
        return;
      }
      printRegistrationForm(studentId, formType);
    },

    // Wizard actions
    async setWizardStep(stepNum) {
      const targetStep = Math.max(1, Math.min(5, Number(stepNum) || 1));
      const currentStep = state.intakeDraft.step || 1;
      if (targetStep > currentStep) {
        for (let s = currentStep; s < targetStep; s += 1) {
          if (s <= 3) {
            const { valid, errors, missingLabels } = validateIntakeStep(s);
            if (!valid) {
              state.intakeDraft.step = s;
              state.intakeErrors = errors;
              render();
              focusFirstInvalidIntakeField(errors);
              showToast(`Please complete required fields on Step ${s}: ${missingLabels.join(', ')}.`, 'error');
              return;
            }
          } else if (s === 4) {
            const { valid, errors: docErrs } = await validateAllRequiredAdmissionDocuments();
            if (!valid) {
              state.intakeDraft.step = 4;
              render();
              const missingDocLabels = ADMISSION_DOCUMENTS
                .filter(({ category }) => docErrs[category])
                .map(({ label }) => label);
              showToast(`Missing or invalid required documents on Step 4: ${missingDocLabels.join(', ')}.`, 'error');
              return;
            }
          }
        }
      }
      state.intakeErrors = {};
      state.intakeDraft.step = targetStep;
      persistIntakeDraft(false);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    saveIntakeApplication() {
      persistIntakeDraft(true);
    },
    toggleApplicantTempPassword() {
      state.showApplicantTempPassword = !state.showApplicantTempPassword;
      render();
    },
    async updateVerifiedCredentials() {
      if (state.credentialUpdateBusy) return;
      const newUsername = String(document.getElementById('verified-new-username')?.value || '').trim();
      const newPassword = String(document.getElementById('verified-new-password')?.value || '');
      const confirmPassword = String(document.getElementById('verified-confirm-password')?.value || '');
      if (newPassword && newPassword.length < 8) {
        showToast('New password must be at least 8 characters long.', 'error');
        return;
      }
      if (newPassword && newPassword !== confirmPassword) {
        showToast('New password and confirmation do not match.', 'error');
        return;
      }
      state.credentialUpdateBusy = true;
      render();
      try {
        const res = await apiFetch('/api/account/update-credentials', {
          method: 'POST',
          body: JSON.stringify({ newUsername, newPassword })
        });
        if (state.applicantStatus) {
          state.applicantStatus = await apiFetch('/api/applicant/status');
          state.showApplicantTempPassword = false;
        }
        if (state.studentBundle?.student && res.username) {
          state.studentBundle.student.strUsername = res.username;
        }
        showToast(res.message || 'Credentials updated successfully!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        state.credentialUpdateBusy = false;
        render();
      }
    },
    updateDraft(section, key, val) {
      state.intakeDraft[section][key] = val;
      clearIntakeFieldError(`${section}.${key}`);
      persistIntakeDraft(false);
    },
    updateDraftRoot(key, val) {
      state.intakeDraft[key] = val;
      clearIntakeFieldError(key);
      persistIntakeDraft(false);
      if (key === 'confirmedReview' || key === 'courseId') render();
    },
    async selectApplicationDocument(category, input) {
      const file = input.files?.[0];
      const nameElement = document.getElementById(input.dataset.filenameTarget);
      const errorElement = input.dataset.errorTarget ? document.getElementById(input.dataset.errorTarget) : null;
      const fieldContainer = input.closest('.form-field');
      const summaryBanner = document.getElementById('application-docs-error-summary');
      if (!file) return;
      try {
        await validateAdmissionDocument(category, file);
        state.applicationDocuments[category] = file;
        delete state.applicationDocumentErrors[category];
        if (nameElement) {
          nameElement.textContent = input.dataset.errorTarget ? `Attached: ${file.name}` : file.name;
          nameElement.classList.add('is-attached');
        }
        if (errorElement) {
          errorElement.textContent = '';
          errorElement.hidden = true;
        }
        if (fieldContainer) fieldContainer.classList.remove('has-error');
        input.setAttribute('aria-invalid', 'false');
        if (summaryBanner && Object.keys(state.applicationDocumentErrors).length === 0) {
          summaryBanner.hidden = true;
        }
      } catch (err) {
        delete state.applicationDocuments[category];
        state.applicationDocumentErrors[category] = err.message;
        input.value = '';
        if (nameElement) {
          nameElement.textContent = 'No file selected';
          nameElement.classList.remove('is-attached');
        }
        if (errorElement) {
          errorElement.textContent = err.message;
          errorElement.hidden = false;
        }
        if (fieldContainer) fieldContainer.classList.add('has-error');
        input.setAttribute('aria-invalid', 'true');
        showToast(err.message, 'error');
      }
    },
    async uploadApplicantDocument(category) {
      try {
        const input = document.getElementById(`applicant-status-doc-file-${category}`);
        const file = input?.files?.[0] || state.applicationDocuments[category];
        const res = await submitAdmissionDocument(category, file);
        delete state.applicationDocuments[category];
        state.applicantStatus = await apiFetch('/api/applicant/status');
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async submitApplicantIntake() {
      try {
        const d = state.intakeDraft;
        for (const s of [1, 2, 3]) {
          const { valid, errors, missingLabels } = validateIntakeStep(s);
          if (!valid) {
            state.intakeDraft.step = s;
            state.intakeErrors = errors;
            render();
            focusFirstInvalidIntakeField(errors);
            showToast(`Missing required fields on Step ${s}: ${missingLabels.join(', ')}.`, 'error');
            return;
          }
        }
        const docValidation = await validateAllRequiredAdmissionDocuments();
        if (!docValidation.valid) {
          state.intakeDraft.step = 4;
          render();
          const missingLabels = ADMISSION_DOCUMENTS
            .filter(({ category }) => docValidation.errors[category])
            .map(({ label }) => label);
          showToast(`Cannot submit application. Valid PDF, PNG, or JPG files are required for: ${missingLabels.join(', ')}.`, 'error');
          return;
        }
        if (!d.confirmedReview) {
          showToast('Please confirm that your application information is accurate.', 'error');
          return;
        }
        const submittedEmail = d.personal?.email || '';
        const submittedUsername = d.username || '';
        const submittedFullName = `${d.personal?.firstName || ''} ${d.personal?.lastName || ''}`.trim();
        const { yearLevel: _omitYearLevel, ...cleanEducation } = d.education || {};
        const { username: _omitUsername, password: _omitPassword, ...cleanDraft } = d;
        const payload = { ...cleanDraft, education: cleanEducation };
        const res = await apiFetch('/api/applicant/submit', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        state.currentUser = {
          token: res.token,
          refreshToken: res.refreshToken,
          userType: 'applicant',
          role: 'APPLICANT',
          studentId: res.studentId,
          name: submittedFullName,
          studentNo: res.studentNo,
          applicationReference: res.applicationReference
        };
        state.applicantStatus = null;
        state.lastVerificationEmailNotice = res.emailSent ? null : (res.emailError || null);
        const uploadErrors = [];
        for (const { category, label } of ADMISSION_DOCUMENTS) {
          const file = state.applicationDocuments[category];
          if (!file) continue;
          try {
            await submitAdmissionDocument(category, file);
            delete state.applicationDocuments[category];
          } catch (err) {
            uploadErrors.push(`${label}: ${err.message}`);
          }
        }
        resetIntakeForm();
        state.submissionConfirmationModal = {
          applicationReference: res.applicationReference,
          studentNo: res.studentNo || '',
          username: res.username || submittedUsername,
          temporaryPassword: res.temporaryPassword || '',
          email: res.email || submittedEmail,
          emailSent: Boolean(res.emailSent),
          emailError: res.emailError || null,
          emailDeliveryProvider: res.emailDeliveryProvider || 'none',
          localVerifyUrl: res.localVerifyUrl || '',
          uploadErrors
        };
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    closeSubmissionConfirmationModal(targetView = 'students-auth') {
      const assignedStudentNo = state.submissionConfirmationModal?.studentNo || '';
      state.submissionConfirmationModal = null;
      resetIntakeForm();
      state.currentUser = null;
      state.applicantStatus = null;
      state.lastVerificationEmailNotice = null;
      if (targetView === 'students-auth' && assignedStudentNo) {
        state.authInput.identifier = assignedStudentNo;
        state.authInput.password = '';
      }
      navigate(targetView);
    },
    async copyGeneratedCredentials(mode = 'all') {
      const modal = state.submissionConfirmationModal;
      if (!modal) return;
      const text = mode === 'password'
        ? String(modal.temporaryPassword || '')
        : [
            `Jewel of Intellect Academy — Applicant Login Credentials`,
            `Assigned Student ID: ${modal.studentNo || ''}`,
            `Generated Username: ${modal.username || ''}`,
            `Generated Password: ${modal.temporaryPassword || ''}`,
            `Email: ${modal.email || ''}`
          ].join('\n');
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast(mode === 'password' ? 'Generated password copied to clipboard!' : 'All login credentials copied to clipboard!', 'success');
      } catch (_) {
        showToast('Please select and copy your credentials manually.', 'info');
      }
    },

    // Student Portal actions
    setStudentTab(tabId) {
      state.studentTab = tabId;
      render();
    },
    async enrollSubject(sectionId) {
      try {
        const res = await apiFetch('/api/student/enroll-subject', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            sectionId
          })
        });
        state.studentBundle = res.bundle;
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async dropSubject(loadId) {
      try {
        const res = await apiFetch('/api/student/drop-subject', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            loadId
          })
        });
        state.studentBundle = res.bundle;
        render();
        showToast(res.message, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async submitStudentQRPayment() {
      try {
        const amount = document.getElementById('qr-pay-amount').value;
        if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
          throw new Error('Enter a positive amount paid.');
        }
        const refEl = document.getElementById('qr-pay-ref');
        const referenceNo = String(refEl?.value || '')
          .trim()
          .replace(/[^A-Za-z0-9-]/g, '')
          .slice(0, 64);
        if (referenceNo.length < 3) {
          throw new Error('Enter a valid Reference / Transaction Number (at least 3 alphanumeric or hyphen characters).');
        }
        const paymentMethod = document.getElementById('qr-pay-method').value;
        const receiptFile = document.getElementById('qr-pay-receipt').files[0];
        if (!receiptFile) throw new Error('Choose a receipt file before submitting.');
        const receiptDataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
              reject(new Error('Could not read the selected receipt file.'));
              return;
            }
            resolve(reader.result);
          });
          reader.addEventListener('error', () => {
            reject(reader.error || new Error('Could not read the selected receipt file.'));
          });
          reader.readAsDataURL(receiptFile);
        });
        const res = await apiFetch('/api/student/submit-qr-payment', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            amount,
            referenceNo,
            paymentMethod,
            receiptFileName: receiptFile.name,
            receiptDataUrl
          })
        });
        clearPaymentReceiptPreview();
        state.studentBundle = res.bundle;
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    sanitizePaymentAmount(input) {
      if (input.value.includes('-')) {
        input.value = '';
        return;
      }
      const sanitized = input.value.replace(/[^\d.]/g, '');
      const decimalPoint = sanitized.indexOf('.');
      input.value = decimalPoint < 0
        ? sanitized
        : `${sanitized.slice(0, decimalPoint + 1)}${sanitized.slice(decimalPoint + 1).replace(/\./g, '')}`;
    },
    sanitizePaymentReference(input) {
      input.value = String(input.value || '')
        .replace(/[^A-Za-z0-9-]/g, '')
        .slice(0, 64);
    },
    updateApplicantPaymentQR(paymentMethod) {
      const isAllBanks = paymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)';
      const qrSrc = isAllBanks ? '/assets/onlinepayment-all-banks.png' : '/assets/onlinepayment.jpg';
      const image = document.getElementById('app-qr-payment-image');
      const label = document.getElementById('app-qr-payment-channel-label');
      if (!image || !label) return;
      image.src = qrSrc;
      image.alt = `${paymentMethod} payment QR code`;
      label.textContent = paymentMethod;
    },
    previewApplicantReceipt(input) {
      const file = input.files?.[0];
      if (!file) return;
      const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
      if (!allowedTypes.includes(file.type)) {
        input.value = '';
        clearApplicantReceiptPreview();
        showToast('Choose a PNG, JPG, WebP, or PDF receipt file.', 'error');
        return;
      }
      if (file.size > 3 * 1024 * 1024) {
        input.value = '';
        clearApplicantReceiptPreview();
        showToast('Receipt file must be smaller than 3 MB.', 'error');
        return;
      }
      if (state.applicantReceiptPreviewUrl) URL.revokeObjectURL(state.applicantReceiptPreviewUrl);
      state.applicantReceiptPreviewUrl = URL.createObjectURL(file);
      const preview = document.getElementById('app-qr-pay-receipt-preview');
      const image = document.getElementById('app-qr-pay-receipt-preview-image');
      const fileName = document.getElementById('app-qr-pay-receipt-file-name');
      if (!preview || !image || !fileName) return;
      if (file.type === 'application/pdf') {
        image.style.display = 'none';
      } else {
        image.style.display = '';
        image.src = state.applicantReceiptPreviewUrl;
      }
      fileName.textContent = file.name;
      preview.style.display = 'flex';
    },
    removeApplicantReceiptFile() {
      const input = document.getElementById('app-qr-pay-receipt');
      if (input) input.value = '';
      clearApplicantReceiptPreview();
      showToast('Selected receipt file removed.', 'info');
    },
    async submitApplicantQRPayment() {
      if (state.applicantPaymentBusy) return;
      try {
        const amountEl = document.getElementById('app-qr-pay-amount');
        const refEl = document.getElementById('app-qr-pay-ref');
        const methodEl = document.getElementById('app-qr-pay-method');
        const receiptEl = document.getElementById('app-qr-pay-receipt');

        const amount = Number(amountEl?.value);
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error('Enter a valid payment amount greater than 0.');
        }
        const referenceNo = String(refEl?.value || '')
          .trim()
          .replace(/[^A-Za-z0-9-]/g, '')
          .slice(0, 64);
        if (referenceNo.length < 3) {
          throw new Error('Enter a valid Reference / Transaction Number (at least 3 alphanumeric or hyphen characters).');
        }
        const paymentMethod = methodEl?.value || 'QR Ph Dynamic (GCash)';
        const receiptFile = receiptEl?.files?.[0];
        if (!receiptFile) {
          throw new Error('Upload a payment receipt (PNG, JPG, WebP, or PDF) before submitting.');
        }

        const submitBtn = document.getElementById('app-qr-pay-submit-btn');
        state.applicantPaymentBusy = true;
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Submitting...';
        }

        const receiptDataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
              reject(new Error('Could not read the selected receipt file.'));
              return;
            }
            resolve(reader.result);
          });
          reader.addEventListener('error', () => {
            reject(reader.error || new Error('Could not read the selected receipt file.'));
          });
          reader.readAsDataURL(receiptFile);
        });

        const res = await apiFetch('/api/applicant/submit-qr-payment', {
          method: 'POST',
          body: JSON.stringify({
            amount,
            referenceNo,
            paymentMethod,
            receiptFileName: receiptFile.name,
            receiptDataUrl
          })
        });
        clearApplicantReceiptPreview();
        if (state.applicantStatus) {
          state.applicantStatus.assessment = res.assessment || state.applicantStatus.assessment;
          state.applicantStatus.payments = res.payments || state.applicantStatus.payments;
          if (state.applicantStatus.student && res.assessment) {
            state.applicantStatus.student.curOutstandingBalance = Number(res.assessment.balance || 0);
          }
        }
        state.applicantPaymentBusy = false;
        render();
        showToast(res.message, 'success');
      } catch (err) {
        state.applicantPaymentBusy = false;
        const submitBtn = document.getElementById('app-qr-pay-submit-btn');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit Payment Receipt';
        }
        showToast(err.message, 'error');
      }
    },
    async cancelApplicantQRPayment(paymentId, referenceNo = '') {
      const label = referenceNo ? ` (${referenceNo})` : '';
      const confirmed = window.confirm(`Undo and remove this pending payment receipt${label}? This cannot be undone.`);
      if (!confirmed) return;
      try {
        const res = await apiFetch('/api/applicant/cancel-qr-payment', {
          method: 'POST',
          body: JSON.stringify({ paymentId: Number(paymentId) })
        });
        if (state.applicantStatus) {
          state.applicantStatus.assessment = res.assessment || state.applicantStatus.assessment;
          state.applicantStatus.payments = res.payments || state.applicantStatus.payments;
          if (state.applicantStatus.student && res.assessment) {
            state.applicantStatus.student.curOutstandingBalance = Number(res.assessment.balance || 0);
          }
        }
        render();
        showToast(res.message, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    previewStudentReceipt(input) {
      const file = input.files?.[0];
      if (!file) return;
      const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
      if (!allowedTypes.includes(file.type)) {
        input.value = '';
        clearPaymentReceiptPreview();
        showToast('Choose a PNG, JPG, WebP, or PDF receipt file.', 'error');
        return;
      }
      if (file.size > 3 * 1024 * 1024) {
        input.value = '';
        clearPaymentReceiptPreview();
        showToast('Receipt file must be smaller than 3 MB.', 'error');
        return;
      }
      if (state.paymentReceiptPreviewUrl) URL.revokeObjectURL(state.paymentReceiptPreviewUrl);
      state.paymentReceiptPreviewUrl = URL.createObjectURL(file);
      const preview = document.getElementById('qr-pay-receipt-preview');
      const image = document.getElementById('qr-pay-receipt-preview-image');
      const fileName = document.getElementById('qr-pay-receipt-file-name');
      if (!preview || !image || !fileName) return;
      if (file.type === 'application/pdf') {
        image.style.display = 'none';
      } else {
        image.style.display = '';
        image.src = state.paymentReceiptPreviewUrl;
      }
      fileName.textContent = file.name;
      preview.style.display = 'flex';
    },
    removeStudentReceiptFile() {
      const input = document.getElementById('qr-pay-receipt');
      if (input) input.value = '';
      clearPaymentReceiptPreview();
      showToast('Selected receipt file removed.', 'info');
    },
    async cancelStudentQRPayment(paymentId, referenceNo = '') {
      const label = referenceNo ? ` (${referenceNo})` : '';
      const confirmed = window.confirm(`Cancel and remove this pending payment submission${label}? This cannot be undone.`);
      if (!confirmed) return;
      try {
        const res = await apiFetch('/api/student/cancel-qr-payment', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            paymentId: Number(paymentId)
          })
        });
        state.studentBundle = res.bundle;
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setStudentPaymentFilter(val) {
      state.studentPaymentStatusFilter = val || 'ALL';
      render();
    },
    setStudentDocCategoryFilter(val) {
      state.studentDocCategoryFilter = val || 'ALL';
      render();
    },
    setStudentGradesTermFilter(val) {
      state.studentGradesTermFilter = val || 'ALL';
      render();
    },
    updatePaymentQR(paymentMethod) {
      const isAllBanks = paymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)';
      const qrSrc = isAllBanks ? '/assets/onlinepayment-all-banks.png' : '/assets/onlinepayment.jpg';
      const image = document.getElementById('qr-payment-image');
      const label = document.getElementById('qr-payment-channel-label');
      const enlarge = document.getElementById('qr-payment-enlarge');
      const download = document.getElementById('qr-payment-download');
      if (!image || !label) return;
      image.src = qrSrc;
      image.alt = `${paymentMethod} payment QR code`;
      label.textContent = paymentMethod;
      if (enlarge) enlarge.href = qrSrc;
      if (download) download.href = qrSrc;
    },
    async uploadStudentDocument(category) {
      try {
        const input = document.getElementById(`stu-doc-file-${category}`);
        const file = input?.files?.[0];
        const res = await submitAdmissionDocument(category, file);
        state.studentBundle = res.bundle;
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async previewStudentDocument(category, input) {
      const file = input.files?.[0];
      if (!file) return;
      try {
        await validateAdmissionDocument(category, file);
      } catch (err) {
        input.value = '';
        showToast(err.message, 'error');
        return;
      }
      const preview = document.getElementById(`stu-doc-preview-${category}`);
      if (!preview) return;
      if (state.documentPreviewUrls[category]) URL.revokeObjectURL(state.documentPreviewUrls[category]);
      const previewUrl = URL.createObjectURL(file);
      state.documentPreviewUrls[category] = previewUrl;
      preview.href = previewUrl;
      preview.textContent = `Preview ${file.name}`;
      preview.style.display = 'inline-block';
    },
    dismissStudentInquiryNotice() {
      state.lastStudentInquiryNotice = null;
      render();
    },
    async submitStudentInquiry() {
      try {
        const category = document.getElementById('stu-inq-cat').value;
        const message = document.getElementById('stu-inq-msg').value.trim();
        if (!message) {
          showToast('Please enter your message details before sending.', 'error');
          return;
        }
        const res = await apiFetch('/api/student/inquiry', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            category,
            message
          })
        });
        state.studentBundle = res.bundle;
        state.lastStudentInquiryNotice = {
          category,
          message: res.message || 'Your inquiry has been logged and routed to the concerned office.',
          sentAt: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
        };
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },

    // Staff Portal actions
    async setStaffTab(tabId) {
      const allowed = ROLE_TABS[state.currentUser?.role] || [];
      if (!allowed.some((t) => t.id === tabId)) return;
      if (tabId !== 'finance-payments') state.financeReceiptPreviewPaymentId = null;
      state.registrarDocumentPreview = null;
      state.staffTab = tabId;
      const lifecycleTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === tabId);
      if (lifecycleTab) state.lastRegistrarLifecycleTab = tabId;
      state.registrarProfile = null;
      try {
        if (lifecycleTab) await loadRegistrarPage(lifecycleTab.status);
        if (tabId === 'faculty-class-list' || tabId === 'dean-class-list') {
          ensureMasterClassListSelection();
          render();
          if (state.masterClassList.sectionId) {
            await loadMasterClassList(state.masterClassList.sectionId);
          }
          return;
        }
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async openMasterClassList(sectionId) {
      const targetTab = state.currentUser?.role === 'DEAN' ? 'dean-class-list' : 'faculty-class-list';
      state.staffTab = targetTab;
      ensureMasterClassListSelection(sectionId);
      render();
      if (state.masterClassList.sectionId) {
        await loadMasterClassList(state.masterClassList.sectionId);
      }
    },
    async setMasterClassListProgram(programCode) {
      state.masterClassList.programCode = programCode || 'ALL';
      state.masterClassList.subjectCode = '';
      state.masterClassList.sectionId = '';
      ensureMasterClassListSelection();
      if (state.masterClassList.sectionId) {
        await loadMasterClassList(state.masterClassList.sectionId);
      } else {
        state.masterClassList.data = null;
        render();
      }
    },
    async setMasterClassListSubject(subjectCode) {
      state.masterClassList.subjectCode = subjectCode || '';
      state.masterClassList.sectionId = '';
      ensureMasterClassListSelection();
      if (state.masterClassList.sectionId) {
        await loadMasterClassList(state.masterClassList.sectionId);
      } else {
        state.masterClassList.data = null;
        render();
      }
    },
    async setMasterClassListSection(sectionId) {
      state.masterClassList.sectionId = String(sectionId || '');
      if (state.masterClassList.sectionId) {
        await loadMasterClassList(state.masterClassList.sectionId);
      } else {
        state.masterClassList.data = null;
        render();
      }
    },
    printMasterClassList() {
      if (!state.masterClassList.data) {
        showToast('Select a section with a loaded class list first.', 'error');
        return;
      }
      document.body.classList.add('printing-master-class-list');
      const cleanup = () => {
        document.body.classList.remove('printing-master-class-list');
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      window.setTimeout(cleanup, 1500);
    },
    exportMasterClassListCsv() {
      const data = state.masterClassList.data;
      if (!data || !data.section) {
        showToast('No class list data loaded to export.', 'error');
        return;
      }
      const csvCell = (val) => {
        const str = String(val ?? '');
        return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const sec = data.section;
      const counts = data.counts || { total: 0, male: 0, female: 0, unspecified: 0 };
      const lines = [
        ['1. Class List'],
        [`Subject Code: ${sec.strSubjectCode} | Subject: ${sec.strSubjectTitle} | Section: ${sec.strSectionName}`],
        [`Total Students: ${counts.total}`, `Male: ${counts.male}`, `Female: ${counts.female}`],
        [],
        ['#', 'Student No.', 'Student Name'],
        ['MALE'],
        ...(data.groups?.male || []).map((s) => [s.rowNumber, s.strStudentNo, s.formattedName]),
        ['FEMALE'],
        ...(data.groups?.female || []).map((s) => [s.rowNumber, s.strStudentNo, s.formattedName])
      ];
      if ((data.groups?.unspecified || []).length > 0) {
        lines.push(['UNSPECIFIED']);
        for (const s of data.groups.unspecified) {
          lines.push([s.rowNumber, s.strStudentNo, s.formattedName]);
        }
      }
      const csvContent = '\uFEFF' + lines.map((row) => row.map(csvCell).join(',')).join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const safeCode = String(sec.strSubjectCode || 'SUBJECT').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const safeSec = String(sec.strSectionName || 'SECTION').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const link = document.createElement('a');
      link.href = url;
      link.download = `MasterClassList_${safeCode}_${safeSec}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported ${link.download}`, 'success');
    },
    async loadRegistrarPage(page = 1) {
      try {
        const tab = REGISTRAR_LIFECYCLE_TABS.find((item) => item.id === state.staffTab);
        if (!tab) return;
        await loadRegistrarPage(tab.status, page);
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async exportRegistrarStudents(scope = 'filtered') {
      try {
        const activeTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === state.staffTab);
        const filters = state.registrarFilters;
        const params = new URLSearchParams({ scope });
        if (scope !== 'all') {
          if (activeTab?.status) params.set('status', activeTab.status);
          if (filters.search) params.set('search', filters.search);
          if (filters.collegeId) params.set('collegeId', filters.collegeId);
          if (filters.courseId) params.set('courseId', filters.courseId);
          if (filters.yearLevel) params.set('yearLevel', filters.yearLevel);
          if (filters.term) params.set('term', filters.term);
          if (filters.sectionId) params.set('sectionId', filters.sectionId);
        }
        const headers = {};
        if (state.currentUser?.token) {
          headers.Authorization = `Bearer ${state.currentUser.token}`;
        }
        const res = await fetch(`/api/registrar/students/export?${params.toString()}`, { headers });
        if (!res.ok) {
          let errMsg = 'Failed to export student records.';
          try {
            const errData = await res.json();
            if (errData?.error) errMsg = errData.error;
          } catch (_) {}
          throw new Error(errMsg);
        }
        const disposition = res.headers.get('content-disposition') || '';
        const match = disposition.match(/filename="([^"]+)"/i);
        const fallbackDate = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const fileName = match ? match[1] : `JOI_Students_Export_${fallbackDate}.csv`;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(`Downloaded ${fileName}`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setRegistrarFilter(key, value) {
      if (!Object.hasOwn(state.registrarFilters, key)) return;
      state.registrarFilters[key] = value;
    },
    async registrarOpenProfile(studentId) {
      try {
        state.registrarProfile = await apiFetch(`/api/registrar/student-profile?studentId=${encodeURIComponent(studentId)}`);
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    closeRegistrarProfile() {
      state.registrarProfile = null;
      render();
    },
    async registrarApplicationDecision(applicationId, decision) {
      try {
        const remarks = document.getElementById(`application-remarks-${applicationId}`)?.value || '';
        const correctionsText = document.getElementById(`application-corrections-${applicationId}`)?.value || '';
        const temporaryPassword = document.getElementById(`application-password-${applicationId}`)?.value || '';
        const corrections = correctionsText.split('\n').map((item) => item.trim()).filter(Boolean);
        const response = await apiFetch('/api/registrar/application-decision', {
          method: 'POST',
          body: JSON.stringify({ applicationId, decision, remarks, corrections, temporaryPassword })
        });
        await refreshStaffPortal();
        showToast(response.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async registrarConfirmEnrollment(studentId) {
      try {
        const response = await apiFetch('/api/registrar/confirm-enrollment', {
          method: 'POST',
          body: JSON.stringify({ studentId })
        });
        await refreshStaffPortal();
        showToast(response.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async registrarSetLifecycle(studentId, status) {
      try {
        const response = await apiFetch('/api/registrar/set-lifecycle', {
          method: 'POST',
          body: JSON.stringify({ studentId, status })
        });
        await refreshStaffPortal();
        showToast(response.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setMasterListFilter(val) {
      state.masterListSectionFilter = val;
      render();
    },
    setMasterListSearch(val) {
      state.masterListSearch = val;
      render();
      const input = document.getElementById('rml-search-input');
      if (input) {
        input.focus();
        const len = input.value.length;
        try { input.setSelectionRange(len, len); } catch (_) {}
      }
    },
    resetMasterListFilters() {
      state.masterListSectionFilter = 'ALL';
      state.masterListSearch = '';
      render();
    },
    openFinanceReceipt(paymentId) {
      const payment = state.staffOverview?.payments.find(
        (item) => Number(item.lngPaymentID) === Number(paymentId)
      );
      if (!payment?.strReceiptUrl) {
        showToast('No uploaded receipt image is available for this payment.', 'error');
        return;
      }
      state.financeReceiptPreviewPaymentId = Number(paymentId);
      render();
    },
    closeFinanceReceipt() {
      state.financeReceiptPreviewPaymentId = null;
      render();
    },
    async openRegistrarDocument(docId) {
      const document = [
        ...(state.staffOverview?.documents || []),
        ...(state.registrarProfile?.bundle?.documents || [])
      ].find((item) => Number(item.lngDocID) === Number(docId));
      if (!document?.strStoragePath) {
        showToast('This document has no uploaded file to preview.', 'error');
        return;
      }

      const preview = {
        lngDocID: Number(document.lngDocID),
        strDocType: document.strDocType,
        strFileName: document.strFileName,
        strMimeType: document.strMimeType,
        dteUploaded: document.dteUploaded,
        strStatus: document.strStatus,
        strStudentNo: document.strStudentNo,
        strFirstName: document.strFirstName,
        strLastName: document.strLastName,
        previewUrl: null,
        previewError: null
      };
      state.registrarDocumentPreview = preview;
      render();

      try {
        const response = await apiFetch(`/api/registrar/document-preview?docId=${encodeURIComponent(docId)}`);
        if (state.registrarDocumentPreview?.lngDocID !== preview.lngDocID) return;
        if (!response.url) throw new Error('A secure document preview URL was not returned.');
        state.registrarDocumentPreview = {
          ...preview,
          strMimeType: response.mimeType || preview.strMimeType,
          previewUrl: response.url
        };
        render();
      } catch (err) {
        if (state.registrarDocumentPreview?.lngDocID !== preview.lngDocID) return;
        state.registrarDocumentPreview = { ...preview, previewError: err.message };
        render();
        showToast(err.message, 'error');
      }
    },
    closeRegistrarDocument() {
      state.registrarDocumentPreview = null;
      render();
    },
    selectAdminTable(tName) {
      if (state.currentUser?.role !== 'ADMIN') return;
      state.adminSelectedTable = tName;
      render();
    },
    async registrarReviewDoc(docId, status) {
      try {
        const studentId = state.registrarProfile?.bundle?.student?.lngStudentID;
        const remarks = document.getElementById(`doc-review-remarks-${docId}`)?.value || '';
        const res = await apiFetch('/api/registrar/review-document', {
          method: 'POST',
          body: JSON.stringify({ docId, status, remarks })
        });
        if (state.registrarDocumentPreview?.lngDocID === Number(docId)) {
          state.registrarDocumentPreview = null;
        }
        const [, refreshedProfile] = await Promise.all([
          refreshStaffPortal({ preserveProfile: true, skipRender: true }),
          studentId ? apiFetch(`/api/registrar/student-profile?studentId=${encodeURIComponent(studentId)}`) : Promise.resolve(null)
        ]);
        if (refreshedProfile) {
          state.registrarProfile = refreshedProfile;
        }
        render();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async toggleDeanRelease(studentId, releasePreReg) {
      try {
        const res = await apiFetch('/api/registrar/dean-approval', {
          method: 'POST',
          body: JSON.stringify({
            studentId,
            releasePreReg: Boolean(releasePreReg)
          })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async registrarUpdateStudentStatus(studentId) {
      try {
        const sel = document.getElementById(`reg-stu-status-${studentId}`);
        const enrollmentStatus = sel ? sel.value : '';
        const registrationStatus = document.getElementById(`reg-stu-type-${studentId}`)?.value || '';
        const gender = document.getElementById(`reg-stu-gender-${studentId}`)?.value || '';
        const res = await apiFetch('/api/registrar/student-status', {
          method: 'POST',
          body: JSON.stringify({ studentId, enrollmentStatus, registrationStatus, gender })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async registrarSaveRegistrationSettings() {
      try {
        const registrationValidityDays = Number(document.getElementById('reg-pre-reg-days')?.value);
        const res = await apiFetch('/api/registrar/registration-settings', {
          method: 'POST',
          body: JSON.stringify({ registrationValidityDays })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    registrarEditSection(sectionId) {
      const sec = (state.staffOverview?.sections || []).find((s) => Number(s.lngSectionID) === Number(sectionId));
      state.registrarEditSection = sec || null;
      render();
    },
    registrarClearSectionForm() {
      state.registrarEditSection = null;
      render();
    },
    setRegistrarSectionsFilter(key, value) {
      if (!Object.hasOwn(state.registrarSectionsFilter, key)) return;
      state.registrarSectionsFilter[key] = value;
      if (key === 'courseId') {
        state.registrarSectionsFilter.sectionName = 'ALL';
      }
      render();
    },
    setRegistrarSectionsSearch(value) {
      state.registrarSectionsFilter.search = value;
      render();
      const input = document.getElementById('rs-search-input');
      if (input) {
        input.focus();
        const len = input.value.length;
        try { input.setSelectionRange(len, len); } catch (_) {}
      }
    },
    resetRegistrarSectionsFilters() {
      state.registrarSectionsFilter = { courseId: 'ALL', sectionName: 'ALL', search: '' };
      render();
    },
    async registrarSaveSection() {
      try {
        const payload = {
          sectionId: state.registrarEditSection?.lngSectionID || undefined,
          courseId: Number(document.getElementById('sec-course-id').value),
          subjectCode: document.getElementById('sec-subj-code').value,
          subjectTitle: document.getElementById('sec-subj-title').value,
          sectionName: document.getElementById('sec-name').value,
          units: Number(document.getElementById('sec-units').value),
          lectureUnits: document.getElementById('sec-lec-units').value === ''
            ? null
            : Number(document.getElementById('sec-lec-units').value),
          labUnits: document.getElementById('sec-lab-units').value === ''
            ? null
            : Number(document.getElementById('sec-lab-units').value),
          schedule: document.getElementById('sec-schedule').value,
          room: document.getElementById('sec-room').value,
          prerequisiteCode: document.getElementById('sec-prereq').value,
          maxCapacity: Number(document.getElementById('sec-capacity').value)
        };
        const res = await apiFetch('/api/registrar/section', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        state.registrarEditSection = null;
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setCurriculumFilter(key, val) {
      state.curriculumBrowser = { ...(state.curriculumBrowser || {}), [key]: val };
      render();
    },
    async registrarAutoEnlistCurriculum() {
      try {
        const studentId = document.getElementById('assign-student-id')?.value;
        if (!studentId) {
          showToast('Select a student before auto-enlisting curriculum subjects.', 'error');
          return;
        }
        const res = await apiFetch('/api/registrar/enlist-curriculum', {
          method: 'POST',
          body: JSON.stringify({ studentId: Number(studentId) })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async registrarAssignStudentSection() {
      try {
        const studentId = document.getElementById('assign-student-id').value;
        const sectionId = document.getElementById('assign-section-id').value;
        const res = await apiFetch('/api/registrar/assign-student-section', {
          method: 'POST',
          body: JSON.stringify({ studentId, sectionId })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    registrarOpenTransfer(loadId) {
      const load = (state.staffOverview?.subjectLoads || []).find((l) => Number(l.lngLoadID) === Number(loadId));
      state.registrarTransferLoad = load || null;
      render();
    },
    registrarCancelTransfer() {
      state.registrarTransferLoad = null;
      render();
    },
    async registrarTransferStudent() {
      try {
        const load = state.registrarTransferLoad;
        if (!load) return;
        const toSectionId = document.getElementById('transfer-to-section-id').value;
        const res = await apiFetch('/api/registrar/transfer-student', {
          method: 'POST',
          body: JSON.stringify({
            studentId: load.lngStudentID,
            fromLoadId: load.lngLoadID,
            toSectionId
          })
        });
        state.registrarTransferLoad = null;
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setFinanceFilter(key, val) {
      state.financeFilters = { ...(state.financeFilters || { category: 'all', search: '', qrStatus: 'ALL' }), [key]: val };
      render();
      if (key === 'search') {
        const input = document.getElementById('fin-search-input');
        if (input) {
          input.focus();
          const len = input.value.length;
          try { input.setSelectionRange(len, len); } catch (_) {}
        }
      }
    },
    async financeSettleOnSite(studentId, defaultAmount) {
      try {
        const entered = window.prompt('Enter on-site Cashier settlement amount (PHP):', String(Number(defaultAmount || 0).toFixed(2)));
        if (entered === null) return;
        const amount = Number(entered);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast('Enter a valid positive settlement amount.', 'error');
          return;
        }
        const res = await apiFetch('/api/finance/settle-onsite', {
          method: 'POST',
          body: JSON.stringify({ studentId, amount })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async financeReviewPromissoryNote(noteId, status) {
      try {
        const remarks = status === 'Rejected' ? (window.prompt('Enter rejection remarks (optional):', '') || '') : '';
        const res = await apiFetch('/api/finance/review-promissory-note', {
          method: 'POST',
          body: JSON.stringify({ noteId, status, remarks })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async financeVerifyPayment(paymentId, status, studentId = null) {
      try {
        let remarks = '';
        if (status === 'Failed / Rejected') {
          const reason = window.prompt('Enter failure / rejection reason for the student (optional):', '');
          if (reason === null) return;
          remarks = reason.trim();
        }
        const res = await apiFetch('/api/finance/verify-payment', {
          method: 'POST',
          body: JSON.stringify({ paymentId: paymentId || null, studentId: studentId || null, status, remarks })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setFacultyGradesSubject(subjectCode) {
      state.facultyGradesFilter.subjectCode = subjectCode || '';
      state.facultyGradesFilter.sectionId = '';
      ensureFacultyGradesSelection(state.staffOverview?.sections || []);
      render();
    },
    setFacultyGradesSection(sectionId) {
      state.facultyGradesFilter.sectionId = String(sectionId || '');
      ensureFacultyGradesSelection(state.staffOverview?.sections || []);
      render();
    },
    async facultySaveGrade(loadId, action = 'draft') {
      try {
        const sel = document.getElementById(`grade-sel-${loadId}`);
        const grade = sel ? sel.value : '1.25';
        const res = await apiFetch('/api/faculty/encode-grade', {
          method: 'POST',
          body: JSON.stringify({ loadId, grade, action })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async facultySaveAllGrades(action = 'draft') {
      const entries = [...document.querySelectorAll('.fg-grade-select[data-load-id]')].map((sel) => ({
        loadId: Number(sel.getAttribute('data-load-id')),
        grade: sel.value || '1.00'
      }));
      if (!entries.length) {
        showToast('No student rows available in the selected section.', 'error');
        return;
      }
      state.facultyGradesFilter.bulkBusy = true;
      render();
      let successCount = 0;
      let lastError = '';
      try {
        for (const entry of entries) {
          try {
            await apiFetch('/api/faculty/encode-grade', {
              method: 'POST',
              body: JSON.stringify({ loadId: entry.loadId, grade: entry.grade, action })
            });
            successCount += 1;
          } catch (err) {
            lastError = err.message || 'Failed to save grade.';
          }
        }
        await refreshStaffPortal();
        if (successCount > 0 && !lastError) {
          showToast(
            action === 'submit'
              ? `Submitted ${successCount} grade(s) to the Dean for approval.`
              : `Saved ${successCount} draft grade(s) for this section.`,
            'success'
          );
        } else if (successCount > 0) {
          showToast(`Processed ${successCount} of ${entries.length} grade(s). Last error: ${lastError}`, 'error');
        } else {
          showToast(lastError || 'Unable to process bulk grades.', 'error');
        }
      } finally {
        state.facultyGradesFilter.bulkBusy = false;
        render();
      }
    },
    setDeanFacultyFilter(key, value) {
      if (!Object.hasOwn(state.deanFacultyFilter, key)) return;
      state.deanFacultyFilter[key] = value;
      render();
    },
    setDeanFacultySearch(value) {
      state.deanFacultyFilter.search = value;
      render();
      const input = document.getElementById('df-search-input');
      if (input) {
        input.focus();
        const len = input.value.length;
        try { input.setSelectionRange(len, len); } catch (_) {}
      }
    },
    resetDeanFacultyFilters() {
      state.deanFacultyFilter = { programCode: 'ALL', search: '' };
      render();
    },
    openDeanFacultySubjectsModal(empId) {
      state.deanFacultySubjectsModalEmpId = Number(empId) || null;
      render();
    },
    closeDeanFacultySubjectsModal() {
      state.deanFacultySubjectsModalEmpId = null;
      render();
    },
    setDeanWorkloadsFilter(key, value) {
      if (!Object.hasOwn(state.deanWorkloadsFilter, key)) return;
      state.deanWorkloadsFilter[key] = value;
      render();
    },
    setDeanWorkloadsSearch(value) {
      state.deanWorkloadsFilter.search = value;
      render();
      const input = document.getElementById('dw-search-input');
      if (input) {
        input.focus();
        const len = input.value.length;
        try { input.setSelectionRange(len, len); } catch (_) {}
      }
    },
    resetDeanWorkloadsFilters() {
      state.deanWorkloadsFilter = { programCode: 'ALL', status: 'ALL', search: '' };
      render();
    },
    async deanAssignFaculty(sectionId) {
      try {
        const select = document.getElementById(`dean-faculty-${sectionId}`);
        const facultyEmpId = select ? select.value : '';
        const res = await apiFetch('/api/dean/assign-faculty', {
          method: 'POST',
          body: JSON.stringify({ sectionId, facultyEmpId: facultyEmpId ? Number(facultyEmpId) : null })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async deanSaveGradeWindow() {
      try {
        const enabled = document.getElementById('dean-grade-window-enabled').value;
        const openingValue = document.getElementById('dean-grade-window-open').value;
        const closingValue = document.getElementById('dean-grade-window-close').value;
        const opensAt = openingValue ? new Date(openingValue).toISOString() : '';
        const closesAt = closingValue ? new Date(closingValue).toISOString() : '';
        const res = await apiFetch('/api/dean/grade-window', {
          method: 'POST',
          body: JSON.stringify({ enabled, opensAt, closesAt })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setRegistrarCollegesFilter(key, value) {
      if (!Object.hasOwn(state.registrarCollegesFilter, key)) return;
      state.registrarCollegesFilter[key] = value;
      render();
    },
    setRegistrarCollegesSearch(value) {
      state.registrarCollegesFilter.search = value;
      render();
      const input = document.getElementById('rft-search-input');
      if (input) {
        input.focus();
        const len = input.value.length;
        try { input.setSelectionRange(len, len); } catch (_) {}
      }
    },
    resetRegistrarCollegesFilters() {
      state.registrarCollegesFilter = { collegeId: 'ALL', search: '' };
      render();
    },
    async registrarMoveFacultyCollege(facultyEmpId) {
      try {
        const collegeId = document.getElementById(`faculty-college-${facultyEmpId}`).value;
        const res = await apiFetch('/api/registrar/move-faculty', {
          method: 'POST',
          body: JSON.stringify({ facultyEmpId, collegeId: Number(collegeId) })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    setDeanGradesFilter(key, value) {
      if (!Object.hasOwn(state.deanGradesFilter, key)) return;
      state.deanGradesFilter[key] = value;
      if (key === 'subjectCode') {
        state.deanGradesFilter.sectionId = 'ALL';
      }
      render();
    },
    setDeanGradesSearch(value) {
      state.deanGradesFilter.search = value;
      render();
      const input = document.getElementById('dg-search-input');
      if (input) {
        input.focus();
        const len = input.value.length;
        try { input.setSelectionRange(len, len); } catch (_) {}
      }
    },
    resetDeanGradesFilters() {
      state.deanGradesFilter = { subjectCode: 'ALL', sectionId: 'ALL', status: 'Submitted', search: '', bulkBusy: false };
      render();
    },
    async deanReviewGrade(loadId, action) {
      try {
        const res = await apiFetch('/api/dean/grade-review', {
          method: 'POST',
          body: JSON.stringify({ loadId, action, remarks: '' })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async deanBulkReviewGrades(action) {
      const rows = [...document.querySelectorAll('tr[data-review-load-id][data-review-status="Submitted"]')];
      const loadIds = rows.map((tr) => Number(tr.getAttribute('data-review-load-id'))).filter(Number.isFinite);
      if (!loadIds.length) {
        showToast('No submitted grades available in the current view.', 'error');
        return;
      }
      state.deanGradesFilter.bulkBusy = true;
      render();
      let successCount = 0;
      let lastError = '';
      try {
        for (const loadId of loadIds) {
          try {
            await apiFetch('/api/dean/grade-review', {
              method: 'POST',
              body: JSON.stringify({ loadId, action, remarks: '' })
            });
            successCount += 1;
          } catch (err) {
            lastError = err.message || 'Unable to process grade review.';
          }
        }
        await refreshStaffPortal();
        if (successCount > 0 && !lastError) {
          showToast(
            action === 'approve'
              ? `Approved ${successCount} submitted grade(s).`
              : `Returned ${successCount} submitted grade(s) to Faculty.`,
            'success'
          );
        } else if (successCount > 0) {
          showToast(`Processed ${successCount} of ${loadIds.length} grade(s). Last error: ${lastError}`, 'error');
        } else {
          showToast(lastError || 'Unable to process bulk grade review.', 'error');
        }
      } finally {
        state.deanGradesFilter.bulkBusy = false;
        render();
      }
    },
    async adminSaveSystemConfig() {
      if (state.currentUser?.role !== 'ADMIN') {
        showToast('Only the System Administrator can modify system configuration.', 'error');
        return;
      }
      try {
        const activeSemester = document.getElementById('cfg-semester').value;
        const defaultPerUnitFee = document.getElementById('cfg-unit-fee').value;
        const defaultMiscFee = document.getElementById('cfg-misc-fee').value;
        const applicationsOpen = document.getElementById('cfg-apps-open').value;
        const registrationValidityDays = Number(document.getElementById('cfg-pre-reg-days').value);
        const res = await apiFetch('/api/admin/system-config', {
          method: 'POST',
          body: JSON.stringify({
            activeSemester,
            defaultPerUnitFee,
            defaultMiscFee,
            applicationsOpen,
            registrationValidityDays
          })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async adminCreateEmployee() {
      if (state.currentUser?.role !== 'ADMIN') {
        showToast('Only the System Administrator can create staff accounts and assign roles.', 'error');
        return;
      }
      try {
        const empCode = document.getElementById('adm-emp-code').value;
        const empName = document.getElementById('adm-emp-name').value;
        const email = document.getElementById('adm-emp-email').value;
        const positionId = document.getElementById('adm-emp-pos').value;
        const accessRole = document.getElementById('adm-emp-role').value;
        const department = document.getElementById('adm-emp-dept').value;
        const collegeId = document.getElementById('adm-emp-college').value;
        if (!empName || !email) return showToast('Please enter the employee full name and email.', 'error');
        const res = await apiFetch('/api/admin/employee', {
          method: 'POST',
          body: JSON.stringify({ empCode, empName, email, positionId, accessRole, department, collegeId })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async adminUpdateEmployee(empId) {
      if (state.currentUser?.role !== 'ADMIN') {
        showToast('Only the System Administrator can manage user roles and account permissions.', 'error');
        return;
      }
      try {
        const empCode = document.getElementById(`adm-code-${empId}`).value;
        const accessRole = document.getElementById(`adm-role-${empId}`).value;
        const collegeId = document.getElementById(`adm-college-${empId}`).value;
        const ysnActive = document.getElementById(`adm-active-${empId}`).value;
        const res = await apiFetch('/api/admin/manage-account', {
          method: 'POST',
          body: JSON.stringify({
            accountType: 'staff',
            accountId: empId,
            action: 'update',
            empCode,
            accessRole,
            ysnActive,
            collegeId
          })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async adminResetPassword(accountType, accountId) {
      if (state.currentUser?.role !== 'ADMIN') {
        showToast('Only the System Administrator can reset user account passwords.', 'error');
        return;
      }
      const newPassword = window.prompt('Enter new password (minimum 8 characters):');
      if (!newPassword) return;
      try {
        const res = await apiFetch('/api/admin/manage-account', {
          method: 'POST',
          body: JSON.stringify({
            accountType,
            accountId,
            action: 'reset-password',
            newPassword
          })
        });
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  };

  function clearPaymentReceiptPreview() {
    if (state.paymentReceiptPreviewUrl) {
      URL.revokeObjectURL(state.paymentReceiptPreviewUrl);
      state.paymentReceiptPreviewUrl = null;
    }
    const preview = document.getElementById('qr-pay-receipt-preview');
    const image = document.getElementById('qr-pay-receipt-preview-image');
    const fileName = document.getElementById('qr-pay-receipt-file-name');
    if (preview) preview.style.display = 'none';
    if (image) image.removeAttribute('src');
    if (fileName) fileName.textContent = '';
  }

  function clearApplicantReceiptPreview() {
    if (state.applicantReceiptPreviewUrl) {
      URL.revokeObjectURL(state.applicantReceiptPreviewUrl);
      state.applicantReceiptPreviewUrl = null;
    }
    const preview = document.getElementById('app-qr-pay-receipt-preview');
    const image = document.getElementById('app-qr-pay-receipt-preview-image');
    const fileName = document.getElementById('app-qr-pay-receipt-file-name');
    if (preview) preview.style.display = 'none';
    if (image) image.removeAttribute('src');
    if (fileName) fileName.textContent = '';
  }

  // Initialize portal on DOM load
  document.addEventListener('DOMContentLoaded', () => {
    detectEmailVerificationCallback().then((emailHandled) => {
      if (emailHandled) return;
      return detectPasswordRecoveryCallback().then((recoveryHandled) => {
        if (recoveryHandled) return;
        return restorePersistedSession().then((restored) => {
          if (!restored) render();
        });
      });
    });
    loadPublicBootstrap();
    window.setInterval(() => {
      refreshStudentPaymentSummary();
      refreshApplicantPaymentSummary();
    }, 5000);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (state.forgotPasswordModal && state.forgotPasswordModal.open) {
      closeForgotPassword();
    } else if (state.deanFacultySubjectsModalEmpId !== null) {
      state.deanFacultySubjectsModalEmpId = null;
      render();
    } else if (state.registrarDocumentPreview !== null) {
      state.registrarDocumentPreview = null;
      render();
    } else if (state.financeReceiptPreviewPaymentId !== null) {
      state.financeReceiptPreviewPaymentId = null;
      render();
    }
  });
})();


/* =========================================================================
   JEWEL OF INTELLECT (J.O.I) ACADEMY — FRONTEND PORTAL APPLICATION
   Implements Landing, Applicants Module, Students Module, Faculty/Staff Module,
   4-Page Applicant Intake Wizard, and Multi-Role Real-Time Dashboards
   ========================================================================= */

(function () {
  const DRAFT_STORAGE_KEY = 'joi_applicant_intake_draft_v1';

  const defaultDraft = {
    step: 1,
    courseId: 1,
    username: '',
    password: '',
    confirmedReview: false,
    personal: {
      applicantType: 'New Applicant',
      title: 'Mr./Ms.',
      firstName: '',
      middleName: '',
      lastName: '',
      dob: '',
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
      yearLevel: 1,
      honors: '',
      previousCollege: ''
    },
    family: {
      fatherName: '',
      fatherOccupation: '',
      motherName: '',
      motherOccupation: '',
      emergencyContactName: '',
      emergencyContactRelation: 'Parent',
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
      { id: 'finance-payments', label: 'Finance: Payments & Promissory' },
      { id: 'faculty-grades', label: 'Faculty: Classes & Grades' }
    ],
    REGISTRAR: [
      ...REGISTRAR_LIFECYCLE_TABS,
      { id: 'registrar-sections', label: 'Courses, Blocks & Sections' },
      { id: 'registrar-placement', label: 'Student Placement & Master Lists' },
      { id: 'registrar-colleges', label: 'Colleges & Staff' }
    ],
    FINANCE: [
      { id: 'finance-payments', label: 'Balances, Payments & Promissory Notes' }
    ],
    DEAN: [
      { id: 'dean-faculty', label: 'Faculty' },
      { id: 'dean-workloads', label: 'Workloads' },
      { id: 'dean-grade-approvals', label: 'Grades Approval' },
      { id: 'dean-grade-window', label: 'Grade Submission Window' }
    ],
    FACULTY: [
      { id: 'faculty-classes', label: 'My College & Classes' },
      { id: 'faculty-grades', label: 'Grade Submission' }
    ]
  };

  const state = {
    view: 'landing', // 'landing' | 'applicants-auth' | 'students-auth' | 'faculty-auth' | 'applicant-intake' | 'student-portal' | 'staff-portal'
    authInput: {
      identifier: '',
      password: '',
      showPassword: false,
      staffEmpCode: '',
      staffEmail: '',
      staffVerified: null
    },
    currentUser: null,
    studentBundle: null,
    applicantStatus: null,
    staffOverview: null,
    registrarPage: null,
    registrarProfile: null,
    registrarFilters: { search: '', collegeId: '', courseId: '', yearLevel: '', term: '', sectionId: '', page: 1 },
    publicCourses: [],
    studentTab: 'overview', // 'overview' | 'courses' | 'payments' | 'documents' | 'profile' | 'contacts'
    staffTab: 'registrar-pending',
    masterListSectionFilter: 'ALL',
    adminSelectedTable: 'tblEmployees',
    registrarEditSection: null,
    registrarTransferLoad: null,
    paymentReceiptPreviewUrl: null,
    documentPreviewUrls: {},
    intakeDraft: loadDraft()
  };

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...defaultDraft,
          ...parsed,
          step: Math.max(1, Math.min(4, Number(parsed.step) || 1)),
          personal: { ...defaultDraft.personal, ...(parsed.personal || {}) },
          education: { ...defaultDraft.education, ...(parsed.education || {}) },
          family: { ...defaultDraft.family, ...(parsed.family || {}) }
        };
      }
    } catch (_) {}
    return JSON.parse(JSON.stringify(defaultDraft));
  }

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(state.intakeDraft));
    } catch (_) {}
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

  function registrationFormDocument(data) {
    const student = data.student || {};
    const semester = String(student.strSemester || '');
    const schoolYear = semester.match(/\bAY\s+(.+)$/i)?.[1] || semester || '—';
    const term = semester.replace(/\s+AY\s+.+$/i, '').trim() || '—';
    const studentName = [
      student.strFirstName,
      student.strMiddleName,
      student.strLastName
    ].filter(Boolean).join(' ');
    const subjects = Array.isArray(data.subjects) ? data.subjects : [];
    const sectionNames = [...new Set(subjects.map((subject) => subject.strSectionName).filter(Boolean))];
    const totals = subjects.reduce((acc, subject) => ({
      lecture: acc.lecture + Number(subject.intLectureUnits || 0),
      lab: acc.lab + Number(subject.intLabUnits || 0),
      credited: acc.credited + Number(subject.intUnits || 0),
      tuition: acc.tuition + Number(subject.intTuitionUnits || 0)
    }), { lecture: 0, lab: 0, credited: 0, tuition: 0 });
    const safe = (value) => escapeHtml(value || '—');
    const title = data.formType === 'official-registration'
      ? 'Official Registration Form'
      : 'Pre-Registration Form';

    return `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <title>${title}</title>
        <style>
          @page { size: landscape; margin: 7mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          body { margin: 0; color: #172033; font: 9pt Arial, sans-serif; }
          .announcement { text-align: center; margin-bottom: 8px; font-size: 8pt; }
          .announcement strong { display: block; text-decoration: underline; font-size: 9pt; }
          .title { display: flex; justify-content: space-between; align-items: end; border-bottom: 1px solid #6b7280; padding-bottom: 5px; margin-bottom: 7px; }
          h1 { margin: 0; color: #082046; font-size: 15pt; text-transform: uppercase; }
          .school-name { font-weight: 700; font-size: 9pt; }
          .student-info { display: grid; grid-template-columns: 1.7fr 1fr; gap: 2px 18px; margin-bottom: 8px; font-size: 8pt; }
          .field { display: grid; grid-template-columns: 82px 1fr; border-bottom: 1px solid #d1d5db; padding: 2px 3px; }
          .field strong { font-weight: 700; }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          .subjects { font-size: 7pt; }
          th { color: #fff; background: #ad1f2d; font-weight: 700; text-align: center; padding: 4px 3px; border: 1px solid #ad1f2d; }
          td { padding: 3px; border: 1px solid #d94d58; vertical-align: middle; overflow-wrap: anywhere; }
          .subjects td:nth-child(1), .subjects td:nth-child(6), .subjects td:nth-child(7), .subjects td:nth-child(8), .subjects td:nth-child(9) { text-align: center; }
          .subjects td:nth-child(11) { white-space: pre-line; }
          .total-row { font-weight: 700; background: #f3f4f6; }
          .empty-row { text-align: center; padding: 12px; color: #475569; }
          .finance-title { margin: 7px 0 3px; color: #082046; font-size: 9pt; text-transform: uppercase; }
          .financial-template { display: block; width: 100%; height: auto; }
          @media screen {
            body { max-width: 1200px; margin: 20px auto; padding: 16px; }
          }
        </style>
      </head>
      <body>
        <div class="announcement">
          <strong>Announcement:</strong>
          Accounts/Balance reflected in the system are subject for correction or adjustment at the STUDENTS ACCOUNT SECTION.
        </div>
        <div class="title">
          <div class="school-name">JEWEL OF INTELLECT ACADEMY</div>
          <h1>${title}</h1>
        </div>
        <div class="student-info">
          <div class="field"><strong>Student Name</strong><span>${safe(studentName)}</span></div>
          <div class="field"><strong>Student No.</strong><span>${safe(student.strStudentNo)}</span></div>
          <div class="field"><strong>Program</strong><span>${safe(data.course?.strCourseDescription || data.course?.strCourseCode)}</span></div>
          <div class="field"><strong>Year Level</strong><span>${safe(student.intYearLevel ? `Year ${student.intYearLevel}` : '')}</span></div>
          <div class="field"><strong>Status</strong><span>${safe(student.strEnrollmentStatus)}</span></div>
          <div class="field"><strong>Section</strong><span>${safe(sectionNames.join(', '))}</span></div>
          <div class="field"><strong>School Year</strong><span>${safe(schoolYear)}</span></div>
          <div class="field"><strong>Term</strong><span>${safe(term)}</span></div>
        </div>
        <table class="subjects">
          <colgroup>
            <col style="width:2%"><col style="width:8%"><col style="width:18%"><col style="width:7%">
            <col style="width:8%"><col style="width:4%"><col style="width:4%"><col style="width:7%">
            <col style="width:7%"><col style="width:13%"><col style="width:22%">
          </colgroup>
          <thead>
            <tr>
              <th>#</th><th>Subject Code</th><th>Description</th><th>Prerequisite</th><th>Section</th>
              <th>Lec</th><th>Lab</th><th>Credited Units</th><th>Tuition Units</th><th>Professor</th><th>Schedule</th>
            </tr>
          </thead>
          <tbody>
            ${subjects.length ? subjects.map((subject, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${safe(subject.strSubjectCode)}</td>
                <td>${safe(subject.strSubjectTitle)}</td>
                <td>${safe(subject.strPrerequisiteCode)}</td>
                <td>${safe(subject.strSectionName)}</td>
                <td>${Number(subject.intLectureUnits || 0)}</td>
                <td>${Number(subject.intLabUnits || 0)}</td>
                <td>${Number(subject.intUnits || 0)}</td>
                <td>${Number(subject.intTuitionUnits || 0)}</td>
                <td>${safe(subject.strProfessorName)}</td>
                <td>${safe(subject.strSchedule)}</td>
              </tr>
            `).join('') : '<tr><td class="empty-row" colspan="11">No subject loads are recorded for this term.</td></tr>'}
            <tr class="total-row">
              <td colspan="5">TOTAL</td><td>${totals.lecture}</td><td>${totals.lab}</td>
              <td>${totals.credited}</td><td>${totals.tuition}</td><td colspan="2"></td>
            </tr>
          </tbody>
        </table>
        <h2 class="finance-title">Tuition Breakdown &amp; Payment Trail</h2>
        <img class="financial-template" src="${safe(data.financialTemplateDataUrl)}" alt="Static tuition breakdown, installment schedule, discounts, and payment trail" />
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
      const image = printWindow.document.querySelector('.financial-template');
      const startPrint = () => printWindow.setTimeout(() => {
        printWindow.focus();
        printWindow.print();
      }, 150);
      const failToPrint = () => {
        printWindow.close();
        showToast('The static financial assessment template could not be loaded.', 'error');
      };
      if (image.complete) {
        if (image.naturalWidth > 0) startPrint();
        else failToPrint();
      } else {
        image.addEventListener('load', startPrint, { once: true });
        image.addEventListener('error', failToPrint, { once: true });
      }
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
    let data = await res.json();
    if (res.status === 401 && state.currentUser?.refreshToken && url !== '/api/auth/refresh') {
      const refreshResponse = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: state.currentUser.refreshToken })
      });
      const refreshed = await refreshResponse.json();
      if (refreshResponse.ok) {
        state.currentUser.token = refreshed.token;
        state.currentUser.refreshToken = refreshed.refreshToken;
        res = await makeRequest(state.currentUser.token);
        data = await res.json();
      }
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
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
      const payload = mode === 'staff'
        ? {
            mode: 'staff',
            empCode: state.authInput.staffEmpCode,
            email: state.authInput.staffEmail,
            password
          }
        : { mode, identifier, password };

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
    render();
  }

  async function refreshStaffPortal() {
    state.staffOverview = await apiFetch('/api/staff/overview');
    const activeLifecycleTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === state.staffTab);
    if (activeLifecycleTab) await loadRegistrarPage(activeLifecycleTab.status);
    render();
  }

  async function loadRegistrarPage(status, page = 1) {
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
    state.registrarPage = await apiFetch(`/api/registrar/students?${params.toString()}`);
    state.registrarProfile = null;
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
            <button class="landing-pill-btn" onclick="window.JOIApp.navigate('faculty-auth')">
              Faculty / School Access
            </button>
            <button class="landing-pill-btn" onclick="window.JOIApp.navigate('students-auth')">
              Student Access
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

  // =========================================================================
  // VIEW 2: APPLICANTS ACCESS MODULE (Matches Image 2 Mockup)
  // =========================================================================
  function renderApplicantsAuthView() {
    const pwType = state.authInput.showPassword ? 'text' : 'password';
    return `
      <section class="campus-stage auth-tint">
        <div class="stage-content">
          <h1 class="auth-module-heading">Applicants Access Module</h1>

          <div class="auth-card">
            <div class="auth-card-title">User Authentication</div>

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
            </div>

            <div class="auth-btn-row">
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.clearAuth()">Clear</button>
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.submitAuth('applicant')">Enter</button>
            </div>

            <p class="auth-applicant-notice">
              For new applicant and applicants who have not completed the requirements, click APPLY. The Apply button is only visible during the official application period.
            </p>

            <div>
              <button type="button" class="auth-action-btn" onclick="window.JOIApp.navigate('applicant-intake')">Apply</button>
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

            <div class="auth-field-group">
              <label class="auth-field-label" for="stu-id-input">Student ID No.:</label>
              <div class="auth-input-wrap">
                <input
                  id="stu-id-input"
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
          <h1 class="auth-module-heading">School Access Module</h1>

          <div class="auth-card">
            <div class="auth-card-title">Two-Step Verified Staff Authentication</div>

            <div class="auth-field-group">
              <label class="auth-field-label" for="staff-empcode-input">Step 1 &mdash; Employee ID / Code (e.g., ADM-001, REG-001, FIN-001, FAC-001):</label>
              <div style="display:flex;gap:8px;align-items:center;">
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
                  ? `<button type="button" class="auth-action-btn" onclick="window.JOIApp.resetStaffVerification()" style="white-space:nowrap;">Change</button>`
                  : `<button type="button" class="auth-action-btn" onclick="window.JOIApp.verifyStaffEmployeeId()" style="white-space:nowrap;">Verify ID</button>`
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
                <label class="auth-field-label" for="staff-email-input">Step 2 &mdash; Institutional Email:</label>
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
              </div>

              <div class="auth-btn-row">
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.clearAuth()">Clear</button>
                <button type="button" class="auth-action-btn" onclick="window.JOIApp.submitAuth('staff')">Sign In</button>
              </div>
            ` : `
              <p class="auth-applicant-notice" style="margin-top:10px;margin-bottom:4px;">
                Enter your assigned Employee ID first. Your department and role (<strong>ADMIN</strong>, <strong>REGISTRAR</strong>, <strong>DEAN</strong>, <strong>FINANCE</strong>, or <strong>FACULTY</strong>) will be auto-detected before credential entry.
              </p>
            `}

            <button type="button" class="auth-nav-link" onclick="window.JOIApp.navigate('landing')">
              &larr; Return to Academy Portal Gateway
            </button>
          </div>
        </div>
      </section>
    `;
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
  // VIEW 5: 4-PAGE DIGITAL APPLICANT INTAKE WIZARD + MANDATORY REVIEW (FR-001, FR-002, NFR-006, NFR-007)
  // =========================================================================
  function renderApplicantIntakeWizard() {
    const d = state.intakeDraft;
    const step = d.step || 1;
    const steps = [
      { num: 1, label: '1. Personal Details' },
      { num: 2, label: '2. Educational Background' },
      { num: 3, label: '3. Family Information' },
      { num: 4, label: '4. Review & Confirm' }
    ];

    let stepBody = '';
    if (step === 1) {
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 1 of 4 — Personal Profile &amp; Degree Selection:</strong>
            Enter your legal name and contact information as they appear on your PSA Birth Certificate.
          </div>
          <span class="badge badge-info"></span>
        </div>

        <div class="form-grid">
          <div class="form-field">
            <label>Applicant Classification </label>
            <select onchange="window.JOIApp.updateDraft('personal','applicantType',this.value)">
              <option value="New Applicant" ${d.personal.applicantType === 'New Applicant' ? 'selected' : ''}>New Applicant (Freshman)</option>
              <option value="Transferee" ${d.personal.applicantType === 'Transferee' ? 'selected' : ''}>Transferee Applicant</option>
            </select>
          </div>
          <div class="form-field">
            <label>Degree Program Applying For </label>
            <select onchange="window.JOIApp.updateDraftRoot('courseId', Number(this.value))">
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
                    return `<option value="${id}" ${Number(d.courseId) === Number(id) ? 'selected' : ''}>${escapeHtml(code)} — ${escapeHtml(desc)}</option>`;
                  }).join('');
                  return options ? `<optgroup label="${escapeHtml(groupName)}">${options}</optgroup>` : '';
                }).join('');
              })()}
            </select>
          </div>
          <div class="form-field">
            <label>Title </label>
            <select onchange="window.JOIApp.updateDraft('personal','title',this.value)">
              <option value="Mr." ${d.personal.title === 'Mr.' ? 'selected' : ''}>Mr.</option>
              <option value="Ms." ${d.personal.title === 'Ms.' ? 'selected' : ''}>Ms.</option>
              <option value="Mx." ${d.personal.title === 'Mx.' ? 'selected' : ''}>Mx.</option>
            </select>
          </div>
        </div>

        <div class="form-grid">
          <div class="form-field">
            <label>First Name </label>
            <input type="text" value="${escapeHtml(d.personal.firstName)}" placeholder="e.g. Maria Clara" oninput="this.value=this.value.replace(/[^a-zA-ZÀ-ÿ\s-]/g,'');window.JOIApp.updateDraft('personal','firstName',this.value)" />
          </div>
          <div class="form-field">
            <label>Middle Name</label>
            <input type="text" value="${escapeHtml(d.personal.middleName)}" placeholder="e.g. Santos" oninput="this.value=this.value.replace(/[^a-zA-ZÀ-ÿ\s-]/g,'');window.JOIApp.updateDraft('personal','middleName',this.value)" />
          </div>
          <div class="form-field">
            <label>Last Name </label>
            <input type="text" value="${escapeHtml(d.personal.lastName)}" placeholder="e.g. Reyes" oninput="this.value=this.value.replace(/[^a-zA-ZÀ-ÿ\s-]/g,'');window.JOIApp.updateDraft('personal','lastName',this.value)" />
          </div>
          <div class="form-field">
            <label>Date of Birth </label>
            <input type="date" value="${escapeHtml(d.personal.dob)}" oninput="window.JOIApp.updateDraft('personal','dob',this.value)" />
          </div>
        </div>

        <div class="form-grid">
          <div class="form-field">
            <label>Email Address </label>
            <input type="email" value="${escapeHtml(d.personal.email)}" placeholder="applicant@email.com" oninput="window.JOIApp.updateDraft('personal','email',this.value)" />
          </div>
          <div class="form-field">
            <label>Mobile Telephone </label>
            <input type="tel" inputmode="numeric" class="tel-only" data-section="personal" data-key="telephone" value="${escapeHtml(d.personal.telephone)}" placeholder="e.g. 09175550192" />
          </div>
          <div class="form-field">
            <label>Alternate Telephone </label>
            <input type="tel" inputmode="numeric" class="tel-only" data-section="personal" data-key="altTelephone" value="${escapeHtml(d.personal.altTelephone)}" placeholder="e.g. 0288124400" />
          </div>
        </div>

        <div class="form-grid">
          <div class="form-field">
            <label>Street Address 1 </label>
            <input type="text" value="${escapeHtml(d.personal.address1)}" oninput="window.JOIApp.updateDraft('personal','address1',this.value)" />
          </div>
          <div class="form-field">
            <label>Village / Barangay </label>
            <input type="text" value="${escapeHtml(d.personal.address2)}" oninput="window.JOIApp.updateDraft('personal','address2',this.value)" />
          </div>
          <div class="form-field">
            <label>City </label>
            <input type="text" value="${escapeHtml(d.personal.city)}" oninput="window.JOIApp.updateDraft('personal','city',this.value)" />
          </div>
          <div class="form-field">
            <label>Postal Code </label>
            <input type="text" value="${escapeHtml(d.personal.postCode)}" oninput="window.JOIApp.updateDraft('personal','postCode',this.value)" />
          </div>
        </div>

        <div class="form-grid" style="padding-top:10px;border-top:1px solid #e2e8f0;">
          <div class="form-field">
            <label>Create Applicant Portal Username </label>
            <input type="text" value="${escapeHtml(d.username)}" placeholder="e.g. maria.reyes" oninput="window.JOIApp.updateDraftRoot('username',this.value)" />
          </div>
          <div class="form-field">
            <label>Create Portal Password </label>
            <div style="position:relative;display:flex;align-items:center;">
              <input type="password" id="intake-password-input" value="${escapeHtml(d.password)}" placeholder="Minimum 8 characters" oninput="window.JOIApp.updateDraftRoot('password',this.value)" style="flex:1;padding-right:30px;" data-show="false" />
              <button type="button" onclick="window.JOIApp.toggleIntakePassword()" style="position:absolute;right:4px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:4px;width:24px;height:24px;cursor:pointer;font-size:12px;line-height:1;display:flex;align-items:center;justify-content:center;">🙈</button>
            </div>
          </div>
        </div>
      `;
    } else if (step === 2) {
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 2 of 4 — Educational Background:</strong>
            Provide your Senior High School (or previous college for transferees) academic credentials for Registrar evaluation.
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>Senior High School / Last School Attended </label>
            <input type="text" value="${escapeHtml(d.education.highSchool)}" placeholder="e.g. Makati Science High School" oninput="this.value=this.value.replace(/[^a-zA-ZÀ-ÿ -]/g,'');window.JOIApp.updateDraft('education','highSchool',this.value)" />
          </div>
          <div class="form-field">
            <label>Learner Reference Number (LRN)</label>
            <input type="text" class="lrn-only" data-section="education" data-key="lrn" value="${escapeHtml(d.education.lrn)}" placeholder="12-digit DepEd LRN" />
          </div>
          <div class="form-field">
            <label>SHS Academic Track / Strand</label>
            <select onchange="window.JOIApp.updateDraft('education','strand',this.value)">
              <option value="" ${d.education.strand ? '' : 'selected'}>Select an academic track</option>
              <option value="STEM" ${d.education.strand.includes('STEM') ? 'selected' : ''}>STEM (Science, Technology, Engineering &amp; Math)</option>
              <option value="ABM" ${d.education.strand.includes('ABM') ? 'selected' : ''}>ABM (Accountancy, Business &amp; Management)</option>
              <option value="HUMSS" ${d.education.strand.includes('HUMSS') ? 'selected' : ''}>HUMSS</option>
              <option value="ICT / TVL" ${d.education.strand.includes('ICT') ? 'selected' : ''}>TVL - Information &amp; Communications Technology</option>
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>Year Graduated</label>
            <input type="number" min="1950" max="${new Date().getFullYear()}" value="${escapeHtml(d.education.gradYear)}" oninput="window.JOIApp.updateDraft('education','gradYear',this.value)" />
          </div>
          <div class="form-field">
            <label>General Weighted Average (GWA %)</label>
            <input type="text" value="${escapeHtml(d.education.gwa)}" oninput="this.value=this.value.replace(/[^0-9.]/g,'');window.JOIApp.updateDraft('education','gwa',this.value)" />
          </div>
          <div class="form-field">
            <label>Academic Honors / Distinction</label>
            <input type="text" value="${escapeHtml(d.education.honors)}" oninput="window.JOIApp.updateDraft('education','honors',this.value)" />
          </div>
          <div class="form-field">
            <label>Entry Year Level</label>
            <select onchange="window.JOIApp.updateDraft('education','yearLevel',Number(this.value))">
              ${[1, 2, 3, 4, 5, 6].map((year) => `<option value="${year}" ${Number(d.education.yearLevel) === year ? 'selected' : ''}>Year ${year}</option>`).join('')}
            </select>
          </div>
        </div>
      `;
    } else if (step === 3) {
      stepBody = `
        <div class="alert-banner alert-info">
          <div>
            <strong>Step 3 of 4 — Family &amp; Emergency Guardian Information:</strong>
            Provide family details, household income, and a primary emergency contact.
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>Father's Full Name</label>
            <input type="text" class="name-only" data-section="family" data-key="fatherName" value="${escapeHtml(d.family.fatherName)}" placeholder="e.g. Roberto Reyes" />
          </div>
          <div class="form-field">
            <label>Father's Occupation</label>
            <input type="text" class="name-only" data-section="family" data-key="fatherOccupation" value="${escapeHtml(d.family.fatherOccupation)}" placeholder="e.g. Mechanical Engineer" />
          </div>
          <div class="form-field">
            <label>Mother's Full Name</label>
            <input type="text" class="name-only" data-section="family" data-key="motherName" value="${escapeHtml(d.family.motherName)}" placeholder="e.g. Teresa Santos-Reyes" />
          </div>
          <div class="form-field">
            <label>Mother's Occupation</label>
            <input type="text" class="name-only" data-section="family" data-key="motherOccupation" value="${escapeHtml(d.family.motherOccupation)}" placeholder="e.g. Certified Public Accountant" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>Primary Emergency Contact Name *</label>
            <input type="text" value="${escapeHtml(d.family.emergencyContactName)}" oninput="window.JOIApp.updateDraft('family','emergencyContactName',this.value)" />
          </div>
          <div class="form-field">
            <label>Relationship</label>
            <input type="text" value="${escapeHtml(d.family.emergencyContactRelation)}" oninput="window.JOIApp.updateDraft('family','emergencyContactRelation',this.value)" />
          </div>
          <div class="form-field">
            <label>Primary Emergency Contact Number *</label>
            <input type="tel" class="tel-only" data-section="family" data-key="emergencyContactPhone" value="${escapeHtml(d.family.emergencyContactPhone)}" placeholder="e.g. 09178880144" />
          </div>
          <div class="form-field">
            <label>Household Annual Income Bracket</label>
            <select onchange="window.JOIApp.updateDraft('family','annualIncome',this.value)">
              <option value="">Select an income bracket</option>
              ${['Below PHP 300,000', 'PHP 300,000 - PHP 600,000', 'PHP 600,000 - PHP 900,000', 'Above PHP 900,000'].map((bracket) => `<option value="${bracket}" ${d.family.annualIncome === bracket ? 'selected' : ''}>${bracket}</option>`).join('')}
            </select>
          </div>
        </div>
      `;
    } else if (step === 4) {
      const selectedCourse = state.publicCourses.find((c) => Number(c.lngCourseID) === Number(d.courseId)) || { strCourseCode: 'BSCOE', strCourseDescription: 'BS Computer Engineering' };
      stepBody = `
        <div class="alert-banner alert-inc">
          <div>
            <strong>Review &amp; Confirm:</strong>
            Verify your information before submission. Admission documents are not required at this stage and can be uploaded after approval in the Student Portal.
          </div>
        </div>

        <div class="form-grid" style="background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #cbd5e1;">
          <div>
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">Applicant Name &amp; Type</div>
            <div style="font-size:14px;font-weight:700;margin-top:2px;">${escapeHtml(d.personal.title)} ${escapeHtml(d.personal.firstName)} ${escapeHtml(d.personal.middleName)} ${escapeHtml(d.personal.lastName)} (${escapeHtml(d.personal.applicantType)})</div>
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">Selected Degree Program</div>
            <div style="font-size:14px;font-weight:700;margin-top:2px;">${escapeHtml(selectedCourse.strCourseCode)} — ${escapeHtml(selectedCourse.strCourseDescription)}</div>
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">Contact &amp; Address</div>
            <div style="font-size:13px;margin-top:2px;">${escapeHtml(d.personal.email || 'N/A')} &bull; ${escapeHtml(d.personal.telephone || 'N/A')}<br/>${escapeHtml(d.personal.address1)}, ${escapeHtml(d.personal.city)}</div>
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">Educational Background</div>
            <div style="font-size:13px;margin-top:2px;">${escapeHtml(d.education.highSchool || 'Not specified')} (${escapeHtml(d.education.strand)}) &bull; GWA: ${escapeHtml(d.education.gwa)}</div>
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">Portal Login Username</div>
            <div style="font-size:14px;font-weight:700;color:var(--joi-navy);margin-top:2px;">${escapeHtml(d.username || '(Please set on Step 1)')}</div>
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">Primary Emergency Contact</div>
            <div style="font-size:13px;margin-top:2px;">${escapeHtml(d.family.emergencyContactName)} (${escapeHtml(d.family.emergencyContactRelation)}) — ${escapeHtml(d.family.emergencyContactPhone)}</div>
          </div>
        </div>

        <label style="display:flex;align-items:center;gap:10px;margin-top:16px;font-size:13.5px;font-weight:600;cursor:pointer;">
          <input type="checkbox" ${d.confirmedReview ? 'checked' : ''} onchange="window.JOIApp.updateDraftRoot('confirmedReview', this.checked)" style="width:18px;height:18px;" />
          I certify that all personal, academic, and family information provided is true and accurate.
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
              <div>
                <button class="btn btn-outline btn-sm" onclick="window.JOIApp.navigate('applicants-auth')">Back to Login</button>
              </div>
            </div>

            <div class="wizard-steps-bar">
              ${steps.map((s) => `
                <div class="wizard-step-item ${step === s.num ? 'active' : (step > s.num ? 'completed' : '')}" onclick="window.JOIApp.setWizardStep(${s.num})">
                  ${s.label}
                </div>
              `).join('')}
            </div>

            <div class="wizard-body">
              ${stepBody}
            </div>

            <div class="wizard-footer">
              <div>
                ${step > 1 ? `<button class="btn btn-outline" onclick="window.JOIApp.setWizardStep(${step - 1})">&larr; Previous Page</button>` : `<span></span>`}
              </div>
              <div style="display:flex;gap:10px;">
                ${step < 4
                  ? `<button class="btn btn-primary" onclick="window.JOIApp.setWizardStep(${step + 1})">Save &amp; Continue to Page ${step + 1} &rarr;</button>`
                  : `<button class="btn btn-gold" onclick="window.JOIApp.submitApplicantIntake()">Confirm &amp; Submit Application</button>`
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
    if (!data) return `<div style="padding:40px;color:#fff;text-align:center;">Loading application status...</div>`;
    const application = data.application;
    const student = data.student;
    const education = student.jsonEducationalBg || {};
    const family = student.jsonFamilyInfo || {};
    const corrections = Array.isArray(application.jsonCorrectionRequirements)
      ? application.jsonCorrectionRequirements
      : [];
    const statusClass = application.strAdmissionStatus === 'Approved'
      ? 'badge-success'
      : (application.strAdmissionStatus === 'Rejected' ? 'badge-danger' : 'badge-warning');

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
          <div class="kpi-grid">
            <div class="kpi-card"><div class="kpi-label">Application Reference</div><div class="kpi-value" style="font-size:17px;">${escapeHtml(application.strApplicationReference)}</div><div class="kpi-sub">Keep this reference for inquiries</div></div>
            <div class="kpi-card"><div class="kpi-label">Application Decision</div><div class="kpi-value"><span class="badge ${statusClass}">${escapeHtml(application.strAdmissionStatus)}</span></div><div class="kpi-sub">${escapeHtml(application.dtmReviewed || application.dtmSubmitted)}</div></div>
            <div class="kpi-card"><div class="kpi-label">Student Lifecycle</div><div class="kpi-value" style="font-size:17px;">${escapeHtml(student.strLifecycleStatus)}</div><div class="kpi-sub">${escapeHtml(student.strStudentNo)}</div></div>
          </div>
          ${application.strAdmissionStatus === 'Approved' ? `
            <div class="alert-banner alert-info"><div><strong>Admission approved.</strong> Your official Student ID and temporary password were sent to your registered email. Use Student Access to sign in with that Student ID. Your applicant account remains limited to this status page until the official password transition is complete.</div></div>
          ` : ''}
          ${application.strAdmissionStatus === 'Rejected' ? `
            <div class="alert-banner alert-inc"><div><strong>Application decision:</strong> ${escapeHtml(application.strRegistrarRemarks || 'Please contact the Registrar for information.')}</div></div>
          ` : ''}
          ${corrections.length ? `
            <div class="panel-card"><div class="panel-header"><h3>Correction Requirements</h3></div><div class="panel-body"><ul>${corrections.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul><p>${escapeHtml(application.strRegistrarRemarks || '')}</p></div></div>
          ` : ''}
          ${application.strRegistrarRemarks && application.strAdmissionStatus !== 'Rejected' ? `
            <div class="panel-card"><div class="panel-header"><h3>Registrar Remarks</h3></div><div class="panel-body">${escapeHtml(application.strRegistrarRemarks)}</div></div>
          ` : ''}
          <div class="panel-card">
            <div class="panel-header"><h3>Submitted Application Information</h3></div>
            <div class="panel-body">
              <div class="form-grid">
                <div><strong>Applicant</strong><br/>${escapeHtml(student.strTitle)} ${escapeHtml(student.strFirstName)} ${escapeHtml(student.strMiddleName)} ${escapeHtml(student.strLastName)}</div>
                <div><strong>Date of Birth</strong><br/>${escapeHtml(student.dtmDOB)}</div>
                <div><strong>Email / Mobile</strong><br/>${escapeHtml(student['hypE-mailAddress'])} / ${escapeHtml(student.strTelephone)}</div>
                <div><strong>Alternate Telephone</strong><br/>${escapeHtml(student.strAltTelephone || 'Not provided')}</div>
                <div><strong>Address</strong><br/>${escapeHtml(student.strAddress1)}, ${escapeHtml(student.strAddress2)}, ${escapeHtml(student.strCity)} ${escapeHtml(student.strPostCode)}</div>
                <div><strong>Applicant Classification</strong><br/>${escapeHtml(student.strApplicantClassification)}</div>
                <div><strong>Intended Program</strong><br/>${escapeHtml(student.strCourseCode)} — ${escapeHtml(student.strCourseDescription)}</div>
                <div><strong>Last School / Track</strong><br/>${escapeHtml(education.highSchool)} / ${escapeHtml(education.strand)}</div>
                <div><strong>Year Graduated / GWA / LRN</strong><br/>${escapeHtml(education.gradYear)} / ${escapeHtml(education.gwa)} / ${escapeHtml(education.lrn || 'Not provided')}</div>
                <div><strong>Academic Honors</strong><br/>${escapeHtml(education.honors || 'None specified')}</div>
                <div><strong>Father</strong><br/>${escapeHtml(family.fatherName || 'Not provided')} — ${escapeHtml(family.fatherOccupation || 'Not provided')}</div>
                <div><strong>Mother</strong><br/>${escapeHtml(family.motherName || 'Not provided')} — ${escapeHtml(family.motherOccupation || 'Not provided')}</div>
                <div><strong>Emergency Contact</strong><br/>${escapeHtml(family.emergencyContactName)} (${escapeHtml(family.emergencyContactRelation)}) — ${escapeHtml(family.emergencyContactPhone)}</div>
                <div><strong>Household Annual Income</strong><br/>${escapeHtml(family.annualIncome || 'Not provided')}</div>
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

  // =========================================================================
  // VIEW 6: STUDENT & APPLICANT PORTAL WORKSPACE
  // =========================================================================
  function renderStudentPortal() {
    const b = state.studentBundle;
    if (!b) return `<div style="padding:40px;color:#fff;text-align:center;">Loading Student Portal...</div>`;
    const stu = b.student;
    const assess = b.assessment;
    const totalUnits = b.enrolledSubjects.reduce((acc, s) => acc + (s.intUnits || 0), 0);
    const activeStudent = ['Unofficially Enrolled', 'Officially Enrolled'].includes(stu.strLifecycleStatus);

    const statusBadgeClass = stu.strLifecycleStatus === 'Officially Enrolled'
      ? 'badge-success'
      : (activeStudent ? 'badge-info' : 'badge-warning');

    const tabs = [
      { id: 'overview', label: 'Dashboard & Schedule' },
      { id: 'payments', label: 'Online QR Payment & Promissory Note' },
      { id: 'documents', label: `Admission Documents ${b.documents.length}` },
      { id: 'profile', label: 'Student Profile' },
      { id: 'contacts', label: `Official Notices & Inquiries ${b.contacts.length}` }
    ];

    let tabContent = '';

    if (state.studentTab === 'overview') {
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

        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Enrollment Status</div>
            <div class="kpi-value" style="font-size:18px;">
              <span class="badge ${statusBadgeClass}" style="font-size:13px;padding:5px 12px;">${escapeHtml(stu.strEnrollmentStatus)}</span>
            </div>
            <div class="kpi-sub">${escapeHtml(stu.strSemester)} &bull; Year ${stu.intYearLevel}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Degree Program</div>
            <div class="kpi-value" style="font-size:18px;">${escapeHtml(stu.strCourseCode || 'BSCOE')}</div>
            <div class="kpi-sub">${escapeHtml(stu.strCourseDescription || 'BS Computer Engineering')}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Enrolled Credit Units</div>
            <div class="kpi-value">${totalUnits} <span style="font-size:14px;color:#64748b;">/ 24 Max Units</span></div>
            <div class="kpi-sub">${b.enrolledSubjects.length} subjects loaded</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Outstanding Balance</div>
            <div class="kpi-value" style="color:${assess.balance > 0 ? '#b45309' : '#157347'};">${formatPHP(assess.balance)}</div>
            <div class="kpi-sub">Total Assessment: ${formatPHP(assess.grossAssessment)}</div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Official Class Schedule, Room &amp; Professor Assignment ${escapeHtml(stu.strSemester)}</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${activeStudent
                ? `<button class="btn btn-outline btn-sm" onclick="window.JOIApp.printRegistrationForm(${stu.lngStudentID}, 'pre-registration')">Print Pre-Registration Form</button>`
                : ''}
              ${stu.strLifecycleStatus === 'Officially Enrolled' && Number(stu.ysnDeanPreRegReleased) === 1
                ? `<button class="btn btn-primary btn-sm" onclick="window.JOIApp.printRegistrationForm(${stu.lngStudentID}, 'official-registration')">Print Official Registration Form</button>`
                : ''}
            </div>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Subject Code</th>
                    <th>Subject Description</th>
                    <th>Section</th>
                    <th>Units</th>
                    <th>Schedule</th>
                    <th>Assigned Room</th>
                    <th>Professor</th>
                    <th>Status / Grade</th>
                  </tr>
                </thead>
                <tbody>
                  ${b.enrolledSubjects.length === 0 ? `
                    <tr><td colspan="8" style="text-align:center;color:#64748b;padding:24px;">No subjects are assigned by the Registrar.</td></tr>
                  ` : b.enrolledSubjects.map((s) => `
                    <tr>
                      <td><strong>${escapeHtml(s.strSubjectCode)}</strong></td>
                      <td>${escapeHtml(s.strSubjectTitle)}</td>
                      <td><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></td>
                      <td>${s.intUnits}</td>
                      <td>${escapeHtml(s.strSchedule)}</td>
                      <td>${escapeHtml(s.strRoom)}</td>
                      <td>${escapeHtml(s.strProfessorName || 'TBA')}</td>
                      <td>
                        <span class="badge ${s.strStatus.includes('Conditional') || s.strGrade.includes('INC') ? 'badge-warning' : 'badge-success'}">
                          ${escapeHtml(s.strStatus)} ${escapeHtml(s.strGrade)}
                        </span>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'courses') {
      const enrolledIds = new Set(b.enrolledSubjects.map((x) => x.lngSectionID));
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
                  ${b.enrolledSubjects.map((s) => `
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
      `;
    } else if (state.studentTab === 'payments') {
      const latestPayment = b.payments.find((payment) => payment.strReceiptStoragePath) || null;
      const latestPaymentStatus = latestPayment?.strStatus === 'Pending Verification'
        ? 'For Approval'
        : latestPayment?.strStatus;
      const selectedPaymentMethod = latestPayment?.strPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)'
        ? 'QR Ph Dynamic (All Banks / InstaPay)'
        : 'QR Ph Dynamic (GCash)';
      const selectedQrImage = selectedPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)'
        ? '/assets/onlinepayment-all-banks.png'
        : '/assets/onlinepayment.jpg';

      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Online QR Payment &amp; Itemized Financial Assessment Breakdown</h3>
            <span class="badge ${assess.balance === 0 ? 'badge-success' : 'badge-warning'}">
              ${assess.balance === 0 ? 'Fully Settled' : `Outstanding: ${formatPHP(assess.balance)}`}
            </span>
          </div>
          <div class="panel-body">
            ${latestPayment ? `
              <div style="background:#fff8e6;border:1px solid #facc15;border-radius:10px;padding:14px;margin-bottom:18px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;">
                  <strong>Latest Payment Submission</strong>
                  <span class="badge ${latestPayment.strStatus === 'Paid / Verified' ? 'badge-success' : (latestPayment.strStatus === 'Failed / Rejected' ? 'badge-danger' : 'badge-warning')}">
                    ${escapeHtml(latestPaymentStatus)}
                  </span>
                </div>
                ${latestPayment.strStatus === 'Pending Verification'
                  ? '<p style="margin:0 0 12px;color:#854d0e;">Your receipt is awaiting Finance review.</p>'
                  : ''}
                <div class="form-grid">
                  <div><strong>Amount Paid</strong><br />${formatPHP(latestPayment.curAmount)}</div>
                  <div><strong>Payment Method</strong><br />${escapeHtml(latestPayment.strPaymentMethod)}</div>
                  <div><strong>Date Submitted</strong><br />${escapeHtml(latestPayment.dteCreated ? new Date(latestPayment.dteCreated).toLocaleString() : 'Not available')}</div>
                  <div>
                    <strong>Uploaded Receipt</strong><br />
                    ${latestPayment.strReceiptUrl
                      ? `<a href="${escapeHtml(latestPayment.strReceiptUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(latestPayment.strReceiptFileName || 'View receipt')}</a><br /><img src="${escapeHtml(latestPayment.strReceiptUrl)}" alt="Submitted payment receipt" style="width:120px;max-height:120px;object-fit:contain;margin-top:6px;border:1px solid #cbd5e1;border-radius:6px;" />`
                      : escapeHtml(latestPayment.strReceiptFileName || 'No receipt attached')}
                  </div>
                </div>
              </div>
            ` : ''}
            <div class="qr-payment-grid">
              <div class="qr-card">
                <div style="font-weight:700;font-size:13px;color:var(--joi-navy-dark);margin-bottom:8px;">
                  JOI ACADEMY DYNAMIC QR PH
                </div>
                <img id="qr-payment-image" src="${selectedQrImage}" alt="${escapeHtml(selectedPaymentMethod)} payment QR code" style="width: 190px; height: 190px; object-fit: contain; border-radius: 12px; display: block; margin: 0 auto;" />
                <div style="margin-top:10px;">
                  <span id="qr-payment-channel-label" class="badge badge-navy">${escapeHtml(selectedPaymentMethod)}</span>
                </div>
              </div>

              <div>
                <h4 style="margin-bottom:10px;color:var(--joi-navy-dark);">Itemized Semester Fee Breakdown</h4>
                <table class="data-table" style="margin-bottom:18px;">
                  <tbody>
                    <tr>
                      <td>Tuition Fees ${totalUnits} Credit Units &times; PHP 1,850.00</td>
                      <td style="text-align:right;font-weight:600;">${formatPHP(assess.tuitionTotal)}</td>
                    </tr>
                    <tr>
                      <td>Computer &amp; Engineering Laboratory Fees</td>
                      <td style="text-align:right;font-weight:600;">${formatPHP(assess.labTotal)}</td>
                    </tr>
                    <tr>
                      <td>Miscellaneous, Library, Medical &amp; Registration Fees</td>
                      <td style="text-align:right;font-weight:600;">${formatPHP(assess.miscFee)}</td>
                    </tr>
                    <tr style="background:#f8fafc;">
                      <td><strong>Gross Semester Assessment</strong></td>
                      <td style="text-align:right;font-weight:700;color:var(--joi-navy-dark);">${formatPHP(assess.grossAssessment)}</td>
                    </tr>
                    <tr>
                      <td>Less: Verified QR Payments</td>
                      <td style="text-align:right;font-weight:600;color:var(--joi-success);">- ${formatPHP(assess.verifiedPayments)}</td>
                    </tr>
                    <tr style="background:#fff8e6;">
                      <td><strong>Net Outstanding Balance</strong></td>
                      <td style="text-align:right;font-weight:700;font-size:15px;color:#b45309;">${formatPHP(assess.balance)}</td>
                    </tr>
                  </tbody>
                </table>

                ${activeStudent ? `<div style="background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #cbd5e1;">
                  <h4 style="font-size:13.5px;margin-bottom:10px;color:var(--joi-navy-dark);">Submit QR Payment Transaction Receipt</h4>
                  <div class="form-grid">
                    <div class="form-field">
                      <label for="qr-pay-amount">Amount Paid (PHP)</label>
                      <input id="qr-pay-amount" type="text" inputmode="decimal" placeholder="Enter amount paid" oninput="window.JOIApp.sanitizePaymentAmount(this)" />
                    </div>
                    <div class="form-field">
                      <label>Payment Method</label>
                      <select id="qr-pay-method" onchange="window.JOIApp.updatePaymentQR(this.value)">
                        <option value="QR Ph Dynamic (GCash)" ${selectedPaymentMethod === 'QR Ph Dynamic (GCash)' ? 'selected' : ''}>QR Ph Dynamic (GCash)</option>
                        <option value="QR Ph Dynamic (All Banks / InstaPay)" ${selectedPaymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)' ? 'selected' : ''}>QR Ph Dynamic (All Banks / InstaPay)</option>
                      </select>
                    </div>
                    <div class="form-field">
                      <label for="qr-pay-receipt">Upload Receipt Image</label>
                      <input id="qr-pay-receipt" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onchange="window.JOIApp.previewStudentReceipt(this)" />
                      <small>PNG, JPG, or WebP; maximum 3 MB.</small>
                      <div id="qr-pay-receipt-preview" style="display:none;align-items:center;gap:10px;margin-top:8px;">
                        <img id="qr-pay-receipt-preview-image" alt="Receipt preview" style="width:72px;height:72px;object-fit:cover;border:1px solid #cbd5e1;border-radius:6px;" />
                        <span id="qr-pay-receipt-file-name" style="font-size:12px;overflow-wrap:anywhere;"></span>
                      </div>
                    </div>
                  </div>
                  <button class="btn btn-primary" onclick="window.JOIApp.submitStudentQRPayment()">
                    Submit QR Payment Receipt for Finance Verification
                  </button>
                </div>` : '<p>This historical student account is read-only; payment actions are unavailable.</p>'}
              </div>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Submitted QR Payment History &amp; Promissory Notes (FR-005)</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Reference No.</th>
                    <th>Payment Method</th>
                    <th>Amount</th>
                    <th>Receipt File</th>
                    <th>Status</th>
                    <th>Verified By / Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  ${b.payments.map((p) => `
                    <tr>
                      <td><code>${escapeHtml(p.strReferenceNo)}</code></td>
                      <td>${escapeHtml(p.strPaymentMethod)}</td>
                      <td><strong>${formatPHP(p.curAmount)}</strong></td>
                      <td>${p.strReceiptUrl
                        ? `<a href="${escapeHtml(p.strReceiptUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.strReceiptFileName)}</a>`
                        : escapeHtml(p.strReceiptFileName)}</td>
                      <td>
                        <span class="badge ${p.strStatus.includes('Paid') ? 'badge-success' : (p.strStatus.includes('Pending') ? 'badge-warning' : 'badge-danger')}">
                          ${escapeHtml(p.strStatus === 'Pending Verification' ? 'For Approval' : p.strStatus)}
                        </span>
                      </td>
                      <td>${escapeHtml(p.strVerifierName || 'Pending Finance Review')} &mdash; ${escapeHtml(p.strRemarks)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            ${b.promissoryNotes.length > 0 ? `
              <h4 style="margin:18px 0 10px;color:var(--joi-navy-dark);">Recorded Promissory Notes (FR-005)</h4>
              <div class="data-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Promissory Note Ref</th>
                      <th>Covered Amount</th>
                      <th>Agreement Terms</th>
                      <th>Deferred Due Date</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${b.promissoryNotes.map((pn) => `
                      <tr>
                        <td><code>${escapeHtml(pn.strNoteReferenceNo)}</code></td>
                        <td><strong>${formatPHP(pn.curCoveredAmount)}</strong></td>
                        <td>${escapeHtml(pn.strAgreementTerms)}</td>
                        <td>${escapeHtml(pn.dteDeferredDueDate)}</td>
                        <td><span class="badge badge-success">${escapeHtml(pn.strStatus)}</span></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    } else if (state.studentTab === 'documents') {
      const documentCategories = [
        ['form-138', 'Form 138'],
        ['good-moral', 'Certificate of Good Moral Character'],
        ['birth-certificate', 'Birth Certificate']
      ];
      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Admission Documents &amp; Registrar Verification</h3>
          </div>
          <div class="panel-body">
            <p>Upload an actual PDF for each requirement. Rejected files can be replaced; every submission and review remains in history.</p>
            <div class="form-grid">
              ${documentCategories.map(([category, label]) => {
                const submissions = b.documents.filter((document) => document.strDocumentCategory === category)
                  .sort((a, b) => Number(b.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0));
                const latest = submissions[0];
                const status = latest?.strStoragePath ? latest.strStatus : 'Not Submitted';
                const canUpload = activeStudent && (!latest || ['Rejected', 'Not Submitted'].includes(status));
                return `<section style="background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #cbd5e1;">
                  <h4>${escapeHtml(label)}</h4>
                  <p>Status: <span class="badge ${status === 'Approved' ? 'badge-success' : (status === 'Rejected' ? 'badge-danger' : 'badge-warning')}">${escapeHtml(status)}</span></p>
                  ${latest?.strRemarks ? `<p>Registrar remarks: ${escapeHtml(latest.strRemarks)}</p>` : ''}
                  ${latest?.strStoragePath ? `<p>Latest file: <a href="${escapeHtml(latest.strFileUrl || '')}" target="_blank" rel="noopener noreferrer">${escapeHtml(latest.strFileName)}</a> &bull; ${escapeHtml(latest.dteUploaded)} &bull; ${escapeHtml(latest.strFileSize)}</p>
                    <details><summary>Preview latest PDF</summary><iframe title="${escapeHtml(label)} preview" src="${escapeHtml(latest.strFileUrl || '')}" style="width:100%;height:360px;border:0;"></iframe></details>` : '<p>No file submitted. Legacy filename records are not treated as uploaded documents.</p>'}
                  <label for="stu-doc-file-${category}">Choose PDF file</label>
                  <input id="stu-doc-file-${category}" type="file" accept="application/pdf,.pdf" onchange="window.JOIApp.previewStudentDocument('${category}',this)" ${canUpload ? '' : 'disabled'} />
                  <a id="stu-doc-preview-${category}" style="display:none;" target="_blank" rel="noopener noreferrer">Preview selected PDF</a>
                  <button class="btn btn-primary btn-sm" onclick="window.JOIApp.uploadStudentDocument('${category}')" ${canUpload ? '' : 'disabled'}>${status === 'Rejected' ? 'Replace Rejected PDF' : 'Upload PDF'}</button>
                </section>`;
              }).join('')}
            </div>
            <h4 style="margin:20px 0 8px;">All Submissions &amp; Validation History</h4>
            <div class="data-table-wrap"><table class="data-table">
              <thead><tr><th>Category / Version</th><th>File</th><th>Uploaded</th><th>Status</th><th>Registrar Remarks</th></tr></thead>
              <tbody>${b.documents.map((document) => `
                <tr>
                  <td>${escapeHtml(document.strDocType)} / v${escapeHtml(document.intSubmissionVersion || '—')}</td>
                  <td>${document.strFileUrl
                    ? `<a href="${escapeHtml(document.strFileUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(document.strFileName)}</a>`
                    : 'Not Submitted — replace this legacy record'}</td>
                  <td>${escapeHtml(document.dteUploaded)}</td>
                  <td><span class="badge ${document.strStatus === 'Approved' ? 'badge-success' : (document.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning')}">${escapeHtml(document.strStatus)}</span></td>
                  <td>${escapeHtml(document.strRemarks || '—')}</td>
                </tr>`).join('') || '<tr><td colspan="5">No PDFs have been submitted.</td></tr>'}</tbody>
            </table></div>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'profile') {
      const isLocked = stu.strStudentType === 'Returning';
      tabContent = `
        <div class="alert-banner ${isLocked ? 'alert-inc' : 'alert-info'}">
          <div>
            <strong>Profile Integrity Enforcement:</strong>
            ${isLocked
              ? 'As a returning student, your core personal profile fields in <code>tblStudentInformation</code> are <strong>READ-ONLY</strong> to prevent unauthorized record alteration. Contact the Office of the University Registrar for official name or legal data amendments.'
              : 'Your applicant profile is currently under admissions processing.'}
          </div>
          <span class="badge ${isLocked ? 'badge-warning' : 'badge-info'}">${isLocked ? 'Profile Locked' : 'Applicant Record'}</span>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Master Student Record (tblStudentInformation)</h3>
          </div>
          <div class="panel-body">
            <div class="form-grid">
              <div class="form-field"><label>Student ID / Student Number</label><input readonly value="${stu.lngStudentID} / ${escapeHtml(stu.strStudentNo)}" /></div>
              <div class="form-field"><label>Full Name</label><input readonly value="${escapeHtml(stu.strTitle)} ${escapeHtml(stu.strFirstName)} ${escapeHtml(stu.strMiddleName)} ${escapeHtml(stu.strLastName)}" /></div>
              <div class="form-field"><label>Date of Birth</label><input readonly value="${escapeHtml(stu.dtmDOB)}" /></div>
              <div class="form-field"><label>Email</label><input readonly value="${escapeHtml(stu['hypE-mailAddress'])}" /></div>
              <div class="form-field"><label>Telephone</label><input readonly value="${escapeHtml(stu.strTelephone)}" /></div>
              <div class="form-field"><label>Alt Telephone</label><input readonly value="${escapeHtml(stu.strAltTelephone)}" /></div>
              <div class="form-field"><label>Address 1</label><input readonly value="${escapeHtml(stu.strAddress1)}" /></div>
              <div class="form-field"><label>Address 2</label><input readonly value="${escapeHtml(stu.strAddress2)}" /></div>
              <div class="form-field"><label>City &amp; County</label><input readonly value="${escapeHtml(stu.strCity)}, ${escapeHtml(stu.strCounty)}" /></div>
              <div class="form-field"><label>Post Code &amp; Country</label><input readonly value="${escapeHtml(stu.strPostCode)} &bull; ${escapeHtml(stu.strCountry)}" /></div>
              <div class="form-field"><label>Date Enrolled (dtmEnrolled)</label><input readonly value="${escapeHtml(stu.dtmEnrolled)}" /></div>
              <div class="form-field"><label>Last Updated By</label><input readonly value="${escapeHtml(stu.strUpdatedBy)} ${escapeHtml(stu.dtmLastChanged)}" /></div>
            </div>
          </div>
        </div>
        <div class="panel-card">
          <div class="panel-header"><h3>Account Security</h3></div>
          <div class="panel-body">
            <div class="form-grid">
              <div class="form-field"><label>New Password</label><input id="student-new-password" type="password" minlength="12" autocomplete="new-password" /></div>
              <div class="form-field"><label>Confirm New Password</label><input id="student-confirm-password" type="password" minlength="12" autocomplete="new-password" /></div>
            </div>
            <button class="btn btn-primary" onclick="window.JOIApp.changeStudentPassword()">Change Password</button>
          </div>
        </div>
      `;
    } else if (state.studentTab === 'contacts') {
      tabContent = `
        <div class="panel-card">
          <div class="panel-header">
            <h3>Submit Student Inquiry or Concern</h3>
          </div>
          <div class="panel-body">
            <div class="form-grid">
              <div class="form-field">
                <label>Concern Category</label>
                <select id="stu-inq-cat">
                  <option value="Registrar / Subject Loading">Registrar / Subject Loading</option>
                  <option value="Finance / QR Payment Verification">Finance / QR Payment Verification</option>
                  <option value="Dean / INC Conditional Clearance">Dean / INC Conditional Clearance</option>
                </select>
              </div>
              <div class="form-field" style="grid-column: span 2;">
                <label>Message Details</label>
                <input id="stu-inq-msg" type="text" placeholder="Enter your inquiry or follow-up message..." />
              </div>
            </div>
            <button class="btn btn-primary" onclick="window.JOIApp.submitStudentInquiry()">Send Inquiry to Office</button>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Official Communication &amp; Automated Notification Trail</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Contact ID</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Handled By</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  ${b.contacts.map((c) => `
                    <tr>
                      <td><code>#${c.lngContactID}</code></td>
                      <td>${escapeHtml(c.dteContactDate)}</td>
                      <td><span class="badge badge-navy">${escapeHtml(c.strContactType)}</span></td>
                      <td>${escapeHtml(c.strEmpName || 'Automated System')}</td>
                      <td>${escapeHtml(c.memContactDetails)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="portal-shell">
        <div class="portal-topbar">
          <div class="portal-brand">
            <img src="/assets/crest.png" alt="JOI Crest" />
            <div>
              <h1>Jewel of Intellect Academy &mdash; Online Student Portal</h1>
              <p>Logged in as <strong>${escapeHtml(stu.strFirstName)} ${escapeHtml(stu.strLastName)}</strong> ${escapeHtml(stu.strStudentNo)} &bull; ${escapeHtml(stu.strCourseCode || 'BSCOE')}</p>
            </div>
          </div>
          <div class="portal-user-controls">
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.logout()">Sign Out</button>
          </div>
        </div>

        <div class="portal-container">
          <div class="portal-tabs">
            ${tabs.map((t) => `
              <button class="portal-tab-btn ${state.studentTab === t.id ? 'active' : ''}" onclick="window.JOIApp.setStudentTab('${t.id}')">
                ${escapeHtml(t.label)}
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
      return `
        <div class="panel-card" style="border:2px solid var(--joi-gold);">
          <div class="panel-header">
            <h3>Consolidated Student Profile — ${escapeHtml(student.strLastName)}, ${escapeHtml(student.strFirstName)}</h3>
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.closeRegistrarProfile()">Close</button>
          </div>
          <div class="panel-body">
            <div class="form-grid">
              <div><strong>Lifecycle / Admission</strong><br/>${escapeHtml(student.strLifecycleStatus)} / ${escapeHtml(profile.application?.strAdmissionStatus || '—')}</div>
              <div><strong>Student ID / Application Ref</strong><br/>${escapeHtml(student.strStudentNo)} / ${escapeHtml(profile.application?.strApplicationReference || '—')}</div>
              <div><strong>Email / Phones</strong><br/>${escapeHtml(student['hypE-mailAddress'])} / ${escapeHtml(student.strTelephone)} / ${escapeHtml(student.strAltTelephone || '—')}</div>
              <div><strong>Date of Birth</strong><br/>${escapeHtml(student.dtmDOB)}</div>
              <div><strong>Address</strong><br/>${escapeHtml(student.strAddress1)}, ${escapeHtml(student.strAddress2)}, ${escapeHtml(student.strCity)} ${escapeHtml(student.strPostCode)}</div>
              <div><strong>Program / Year / Term</strong><br/>${escapeHtml(student.strCourseCode)} / ${escapeHtml(student.intYearLevel)} / ${escapeHtml(student.strSemester)}</div>
              <div><strong>Last School / Track / Graduation</strong><br/>${escapeHtml(education.highSchool)} / ${escapeHtml(education.strand)} / ${escapeHtml(education.gradYear)}</div>
              <div><strong>GWA / Honors / LRN</strong><br/>${escapeHtml(education.gwa)} / ${escapeHtml(education.honors || '—')} / ${escapeHtml(education.lrn || '—')}</div>
              <div><strong>Applicant Classification</strong><br/>${escapeHtml(student.strApplicantClassification)}</div>
              <div><strong>Father</strong><br/>${escapeHtml(family.fatherName || '—')} — ${escapeHtml(family.fatherOccupation || '—')}</div>
              <div><strong>Mother</strong><br/>${escapeHtml(family.motherName || '—')} — ${escapeHtml(family.motherOccupation || '—')}</div>
              <div><strong>Emergency Contact</strong><br/>${escapeHtml(family.emergencyContactName || '—')} (${escapeHtml(family.emergencyContactRelation || '—')}) — ${escapeHtml(family.emergencyContactPhone || '—')}</div>
              <div><strong>Household Income</strong><br/>${escapeHtml(family.annualIncome || '—')}</div>
              <div><strong>Registrar Remarks</strong><br/>${escapeHtml(profile.application?.strRegistrarRemarks || '—')}</div>
            </div>
            ${profile.requirements ? `
              <div class="alert-banner ${profile.requirements.canConfirm ? 'alert-info' : 'alert-inc'}" style="margin-top:14px;">
                <div><strong>Outstanding Enrollment Requirements</strong><br/>${profile.requirements.requirements.length ? profile.requirements.requirements.map(escapeHtml).join('<br/>') : 'All required documents, academic, subject, and financial checks are complete.'}</div>
              </div>
            ` : ''}
            ${profile.lifecycleHistory?.length ? `
              <h4 style="margin:16px 0 8px;">Lifecycle History</h4>
              <ul>${profile.lifecycleHistory.map((item) => `<li>${escapeHtml(item.strFromStatus || 'New')} → ${escapeHtml(item.strToStatus)} — ${escapeHtml(item.strReason)} (${escapeHtml(item.dtmChanged)})</li>`).join('')}</ul>
            ` : ''}
            <h4 style="margin:16px 0 8px;">Admission Documents &amp; Review History</h4>
            <div class="data-table-wrap"><table class="data-table">
              <thead><tr><th>Category / Version</th><th>File</th><th>Uploaded</th><th>Status</th><th>Registrar Remarks</th><th>Review</th></tr></thead>
              <tbody>
                ${profileDocuments.map((document) => {
                  const history = (profile.documentHistory || []).filter((entry) => Number(entry.lngDocID) === Number(document.lngDocID));
                  return `<tr>
                    <td>${escapeHtml(document.strDocType)}<br/><small>Version ${escapeHtml(document.intSubmissionVersion || '—')}</small></td>
                    <td>${document.strFileUrl
                      ? `<a href="${escapeHtml(document.strFileUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(document.strFileName)}</a><details><summary>Preview PDF</summary><iframe title="${escapeHtml(document.strDocType)} preview" src="${escapeHtml(document.strFileUrl)}" style="width:100%;height:420px;border:0;"></iframe></details>`
                      : '<span class="badge badge-warning">Not Submitted — resubmission required</span>'}</td>
                    <td>${escapeHtml(document.dteUploaded || '—')}</td>
                    <td><span class="badge ${document.strStatus === 'Approved' ? 'badge-success' : (document.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning')}">${escapeHtml(document.strStatus)}</span></td>
                    <td>${escapeHtml(document.strRemarks || '—')}<br/><small>${history.map((entry) => `${escapeHtml(entry.strAction)}: ${escapeHtml(entry.strStatus)} — ${escapeHtml(entry.strRemarks || '')}`).join('<br/>')}</small></td>
                    <td>${document.strStoragePath && ['Pending', 'Rejected'].includes(document.strStatus) ? `
                      <input id="doc-review-remarks-${document.lngDocID}" type="text" placeholder="Required rejection reason" />
                      <button class="btn btn-success btn-sm" onclick="window.JOIApp.registrarReviewDoc(${document.lngDocID}, 'Approved')">Approve</button>
                      <button class="btn btn-danger btn-sm" onclick="window.JOIApp.registrarReviewDoc(${document.lngDocID}, 'Rejected')">Reject</button>
                    ` : '—'}</td>
                  </tr>`;
                }).join('') || '<tr><td colspan="6">No document submissions yet.</td></tr>'}
              </tbody>
            </table></div>
            <h4 style="margin:16px 0 8px;">Enrollment, Financial &amp; Academic History</h4>
            <p>Outstanding balance: <strong>${formatPHP(student.curOutstandingBalance)}</strong> &bull; Subject loads: ${profile.bundle.enrolledSubjects.length} &bull; Current lifecycle: ${escapeHtml(student.strLifecycleStatus)}</p>
            ${profile.bundle.payments.map((payment) => `<p>${escapeHtml(payment.strReferenceNo)} — ${formatPHP(payment.curAmount)} — ${escapeHtml(payment.strStatus)} — ${escapeHtml(payment.strRemarks || '')}</p>`).join('')}
            ${profile.bundle.enrolledSubjects.map((load) => `<p>${escapeHtml(load.strTerm)} — ${escapeHtml(load.strSubjectCode)} ${escapeHtml(load.strSectionName)} — ${escapeHtml(load.strStatus)} / ${escapeHtml(load.strGrade)}</p>`).join('')}
          </div>
        </div>
      `;
    };

    return `
      ${renderProfile()}
      <div class="kpi-grid">
        ${REGISTRAR_LIFECYCLE_TABS.map((tab) => `
          <div class="kpi-card"><div class="kpi-label">${escapeHtml(tab.status)}</div><div class="kpi-value">${Number(ov.lifecycleCounts?.[tab.status] || 0)}</div><div class="kpi-sub">Database records</div></div>
        `).join('')}
      </div>
      <div class="panel-card">
        <div class="panel-header"><h3>${escapeHtml(activeTab.status)} — Student / Applicant Records</h3></div>
        <div class="panel-body">
          <div class="form-grid" style="align-items:end;">
            <div class="form-field"><label>Name / Student ID</label><input value="${escapeHtml(filters.search)}" oninput="window.JOIApp.setRegistrarFilter('search',this.value)" placeholder="Search name or ID" /></div>
            <div class="form-field"><label>College</label><select onchange="window.JOIApp.setRegistrarFilter('collegeId',this.value);window.JOIApp.setRegistrarFilter('courseId','')"><option value="">All Colleges</option>${ov.colleges.map((college) => `<option value="${college.lngCollegeID}" ${String(filters.collegeId) === String(college.lngCollegeID) ? 'selected' : ''}>${escapeHtml(college.strCollegeName)}</option>`).join('')}</select></div>
            <div class="form-field"><label>Program</label><select onchange="window.JOIApp.setRegistrarFilter('courseId',this.value)"><option value="">All Programs</option>${ov.courses.filter((course) => !filters.collegeId || String(course.lngCollegeID) === String(filters.collegeId)).map((course) => `<option value="${course.lngCourseID}" ${String(filters.courseId) === String(course.lngCourseID) ? 'selected' : ''}>${escapeHtml(course.strCourseCode)}</option>`).join('')}</select></div>
            <div class="form-field"><label>Year Level</label><select onchange="window.JOIApp.setRegistrarFilter('yearLevel',this.value)"><option value="">All Years</option>${[1,2,3,4,5,6].map((year) => `<option value="${year}" ${String(filters.yearLevel) === String(year) ? 'selected' : ''}>Year ${year}</option>`).join('')}</select></div>
            <div class="form-field"><label>Academic Term</label><select onchange="window.JOIApp.setRegistrarFilter('term',this.value)"><option value="">All Terms</option>${[...new Set(ov.students.map((record) => record.strSemester).filter(Boolean))].map((term) => `<option value="${escapeHtml(term)}" ${filters.term === term ? 'selected' : ''}>${escapeHtml(term)}</option>`).join('')}</select></div>
            <div class="form-field"><label>Section</label><select onchange="window.JOIApp.setRegistrarFilter('sectionId',this.value)"><option value="">All Sections</option>${ov.sections.map((section) => `<option value="${section.lngSectionID}" ${String(filters.sectionId) === String(section.lngSectionID) ? 'selected' : ''}>${escapeHtml(section.strSectionName)} — ${escapeHtml(section.strSubjectCode)}</option>`).join('')}</select></div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="window.JOIApp.loadRegistrarPage(1)">Apply Filters</button>
          ${page ? `<p style="margin:10px 0;color:#475569;">${page.totalCount} record${page.totalCount === 1 ? '' : 's'} &bull; Page ${page.page}</p>` : ''}
          <div class="data-table-wrap" style="margin-top:10px;"><table class="data-table">
            <thead><tr><th>Name / ID</th><th>Program / Year</th><th>Section / Term</th><th>Lifecycle / Details</th><th>Record Actions</th></tr></thead>
            <tbody>
              ${!page ? '<tr><td colspan="5">Loading records...</td></tr>' : page.records.map(({ student: record, course, application }) => {
                const loads = ov.subjectLoads.filter((load) => Number(load.lngStudentID) === Number(record.lngStudentID));
                const studentDocs = ov.documents.filter((doc) => Number(doc.lngStudentID) === Number(record.lngStudentID));
                const approvedNotes = ov.promissoryNotes.filter((note) => Number(note.lngStudentID) === Number(record.lngStudentID) && note.strStatus === 'Approved');
                const approvedCoverage = approvedNotes.reduce((sum, note) => sum + Number(note.curCoveredAmount || 0), 0);
                const financialState = Number(record.curOutstandingBalance || 0) <= approvedCoverage ? 'Cleared' : `Outstanding ${formatPHP(Number(record.curOutstandingBalance || 0) - approvedCoverage)}`;
                const documentLabels = ['form-138', 'good-moral', 'birth-certificate'].map((category) => {
                  const latest = studentDocs.filter((doc) => doc.strDocumentCategory === category).sort((a, b) => Number(b.intSubmissionVersion || 0) - Number(a.intSubmissionVersion || 0))[0];
                  return latest?.strStatus === 'Approved' && latest.strStoragePath ? 'Approved' : (latest?.strStatus === 'Rejected' ? 'Resubmit' : (latest?.strStoragePath ? 'Pending' : 'Not Submitted'));
                });
                return `<tr>
                  <td><strong>${escapeHtml(record.strLastName)}, ${escapeHtml(record.strFirstName)} ${escapeHtml(record.strMiddleName || '')}</strong><br/><code>${escapeHtml(record.strStudentNo)}</code></td>
                  <td>${escapeHtml(course?.strCourseCode || '—')} / Year ${escapeHtml(record.intYearLevel || '—')}</td>
                  <td>${loads.map((load) => `${escapeHtml(load.strSectionName || '')} ${escapeHtml(load.strSubjectCode || '')}`).join('<br/>') || 'No subjects'}<br/><small>${escapeHtml(record.strSemester || '')}</small></td>
                  <td><span class="badge badge-navy">${escapeHtml(record.strLifecycleStatus)}</span><br/><small>${activeTab.status === 'Pending Application' ? `${escapeHtml(application?.strApplicationReference || '')} • ${escapeHtml(application?.strAdmissionStatus || 'Pending')}` : ''}</small>
                    ${activeTab.status === 'Unofficially Enrolled' ? `<small>Docs: ${documentLabels.map(escapeHtml).join(' / ')}<br/>Subjects: ${loads.length ? 'Enlisted' : 'Outstanding'}<br/>Finance: ${escapeHtml(financialState)}<br/>Reason: ${escapeHtml(record.strLifecycleReason || (documentLabels.some((label) => label !== 'Approved') ? 'Document validation outstanding' : ''))}</small>` : ''}
                    ${['Dropped','Graduated','Transferred'].includes(activeTab.status) ? `<small>${escapeHtml(record.dtmLifecycleChanged || '')}<br/>${escapeHtml(record.strLifecycleReason || '')}</small>` : ''}
                  </td>
                  <td>
                    <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarOpenProfile(${record.lngStudentID})">View Consolidated Profile</button>
                    ${activeTab.status === 'Pending Application' && application?.lngApplicationID && application.strAdmissionStatus !== 'Rejected' ? `
                      <textarea id="application-remarks-${application.lngApplicationID}" placeholder="Registrar remarks"></textarea>
                      <textarea id="application-corrections-${application.lngApplicationID}" placeholder="Correction requirements, one per line (for return)"></textarea>
                      <input id="application-password-${application.lngApplicationID}" type="password" autocomplete="new-password" placeholder="Optional temporary password; blank generates one" />
                      <button class="btn btn-success btn-sm" onclick="window.JOIApp.registrarApplicationDecision(${application.lngApplicationID}, 'approve')">Approve &amp; Provision</button>
                      <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarApplicationDecision(${application.lngApplicationID}, 'return')">Return for Correction</button>
                      <button class="btn btn-danger btn-sm" onclick="window.JOIApp.registrarApplicationDecision(${application.lngApplicationID}, 'reject')">Reject</button>
                    ` : ''}
                    ${activeTab.status === 'Unofficially Enrolled' ? `<button class="btn btn-primary btn-sm" onclick="window.JOIApp.registrarConfirmEnrollment(${record.lngStudentID})">Confirm Official Enrollment</button>` : ''}
                    ${['Officially Enrolled','Unofficially Enrolled'].includes(activeTab.status) ? `
                      <select id="lifecycle-status-${record.lngStudentID}"><option value="Dropped">Dropped</option><option value="Graduated">Graduated</option><option value="Transferred">Transferred</option></select>
                      <input id="lifecycle-reason-${record.lngStudentID}" type="text" placeholder="Required reason" />
                      <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarSetLifecycle(${record.lngStudentID}, document.getElementById('lifecycle-status-${record.lngStudentID}').value)">Update Lifecycle</button>
                    ` : ''}
                  </td>
                </tr>`;
              }).join('') || (page ? '<tr><td colspan="5">No records match this lifecycle status and filter.</td></tr>' : '')}
            </tbody>
          </table></div>
          ${page ? `<div style="display:flex;justify-content:space-between;margin-top:12px;"><button class="btn btn-outline btn-sm" ${page.page <= 1 ? 'disabled' : ''} onclick="window.JOIApp.loadRegistrarPage(${page.page - 1})">Previous</button><button class="btn btn-outline btn-sm" ${page.page * page.pageSize >= page.totalCount ? 'disabled' : ''} onclick="window.JOIApp.loadRegistrarPage(${page.page + 1})">Next</button></div>` : ''}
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
                      <td>${d.strFileUrl
                        ? `<a href="${escapeHtml(d.strFileUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(d.strFileName)}</a>`
                        : '<span class="badge badge-warning">Not Submitted — no stored file</span>'}</td>
                      <td>
                        <span class="badge ${d.strStatus === 'Approved' ? 'badge-success' : (d.strStatus === 'Rejected' ? 'badge-danger' : 'badge-warning')}">
                          ${escapeHtml(d.strStatus)}
                        </span>
                      </td>
                      <td>${escapeHtml(d.strRemarks)}</td>
                      <td>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <input id="doc-review-remarks-${d.lngDocID}" type="text" placeholder="Rejection reason" />
                          <button class="btn btn-success btn-sm" ${d.strFileUrl ? '' : 'disabled'} onclick="window.JOIApp.registrarReviewDoc(${d.lngDocID}, 'Approved')">Approve</button>
                          <button class="btn btn-danger btn-sm" ${d.strFileUrl ? '' : 'disabled'} onclick="window.JOIApp.registrarReviewDoc(${d.lngDocID}, 'Rejected')">Reject</button>
                        </div>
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
            <h3>Student Academic Clearance, INC Grace Period &amp; Pre-Registration Release</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Student No.</th>
                    <th>Student Name</th>
                    <th>Type &amp; Program</th>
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
                      <td>${escapeHtml(s.strStudentType)} &bull; ${escapeHtml(s.strCourseCode || 'BSCOE')} (Yr ${s.intYearLevel || 1})</td>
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
            <div class="form-grid">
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
                <label>Schedule</label>
                <input id="sec-schedule" type="text" value="${escapeHtml(editSec ? editSec.strSchedule : 'MWF 09:00 AM - 10:30 AM')}" />
              </div>
              <div class="form-field">
                <label>Assigned Room</label>
                <input id="sec-room" type="text" value="${escapeHtml(editSec ? editSec.strRoom : 'Salcedo Hall 301')}" />
              </div>
              <div class="form-field">
                <label>Prerequisite Code</label>
                <input id="sec-prereq" type="text" value="${escapeHtml(editSec ? editSec.strPrerequisiteCode : 'NONE')}" />
              </div>
              <div class="form-field">
                <label>Max Capacity</label>
                <input id="sec-capacity" type="number" min="1" value="${editSec ? editSec.intMaxCapacity : 35}" />
              </div>
              <div class="form-field">
                <label>Per-Unit Fee (PHP)</label>
                <input id="sec-unit-fee" type="number" step="0.01" value="${editSec ? editSec.curPerUnitFee : 1850}" />
              </div>
              <div class="form-field">
                <label>Lab Fee (PHP)</label>
                <input id="sec-lab-fee" type="number" step="0.01" value="${editSec ? editSec.curLabFee : 0}" />
              </div>
            </div>
            <button class="btn btn-primary" onclick="window.JOIApp.registrarSaveSection()">
              ${editSec ? 'Save Section Changes' : '+ Create Section / Block'}
            </button>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Active Subject Sections &amp; Blocks (${ov.sections.length})</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Block / Section</th>
                    <th>Subject</th>
                    <th>Units</th>
                    <th>Schedule &amp; Room</th>
                    <th>Faculty</th>
                    <th>Prerequisite</th>
                    <th>Capacity</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.sections.map((s) => `
                    <tr>
                      <td><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></td>
                      <td><strong>${escapeHtml(s.strSubjectCode)}</strong> &mdash; ${escapeHtml(s.strSubjectTitle)}</td>
                      <td>${s.intUnits}</td>
                      <td>${escapeHtml(s.strSchedule)}<br/><small style="color:#64748b;">${escapeHtml(s.strRoom)}</small></td>
                      <td>${escapeHtml(s.strProfessorName || 'TBA')}</td>
                      <td><code>${escapeHtml(s.strPrerequisiteCode)}</code></td>
                      <td>
                        <span class="badge ${s.intEnrolledCount >= s.intMaxCapacity ? 'badge-danger' : 'badge-success'}">
                          ${s.intEnrolledCount} / ${s.intMaxCapacity}
                        </span>
                      </td>
                      <td>
                        <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarEditSection(${s.lngSectionID})">Edit</button>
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
            <h3>Degree Programs / Course Catalog (${ov.courses.length})</h3>
          </div>
          <div class="panel-body">
            <div style="background:#f8fafc;padding:14px;border-radius:10px;border:1px solid #cbd5e1;margin-bottom:16px;">
              <h4 style="font-size:13.5px;margin-bottom:10px;color:var(--joi-navy-dark);">Add New Degree Program / Course</h4>
              <div class="form-grid">
                <div class="form-field">
                  <label>Course Code</label>
                  <input id="reg-course-code" type="text" placeholder="e.g. BSDS" />
                </div>
                <div class="form-field">
                  <label>Course Description</label>
                  <input id="reg-course-desc" type="text" placeholder="e.g. BS in Data Science" />
                </div>
                <div class="form-field">
                  <label>Core College</label>
                  <select id="reg-course-college">
                    ${ov.colleges.map((college) => `<option value="${college.lngCollegeID}">${escapeHtml(college.strCollegeName)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label>Base Cost (PHP)</label>
                  <input id="reg-course-cost" type="number" step="0.01" value="42500" />
                </div>
                <div class="form-field">
                  <label>Duration (Years)</label>
                  <input id="reg-course-years" type="number" min="1" max="6" value="4" />
                </div>
              </div>
              <button class="btn btn-primary btn-sm" onclick="window.JOIApp.registrarSaveCourse()">+ Add Course</button>
            </div>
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
      const sectionNames = [...new Set(ov.sections.map((s) => s.strSectionName).filter(Boolean))];
      const filteredLoads = state.masterListSectionFilter === 'ALL'
        ? ov.subjectLoads
        : ov.subjectLoads.filter((l) => l.strSectionName === state.masterListSectionFilter);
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
            <button class="btn btn-primary" onclick="window.JOIApp.registrarAssignStudentSection()">Assign Student to Section</button>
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

        <div class="panel-card">
          <div class="panel-header">
            <h3>Official Class Master Lists &amp; Section Transfers</h3>
            <div style="display:flex;gap:8px;align-items:center;">
              <select onchange="window.JOIApp.setMasterListFilter(this.value)" style="padding:5px 10px;border-radius:6px;border:1px solid #cbd5e1;">
                <option value="ALL" ${state.masterListSectionFilter === 'ALL' ? 'selected' : ''}>All Sections (${ov.subjectLoads.length})</option>
                ${sectionNames.map((name) => `
                  <option value="${escapeHtml(name)}" ${state.masterListSectionFilter === name ? 'selected' : ''}>${escapeHtml(name)}</option>
                `).join('')}
              </select>
              <button class="btn btn-outline btn-sm" onclick="window.print()">Export / Print Master List</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Section</th>
                    <th>Subject</th>
                    <th>Student ID No.</th>
                    <th>Student Name</th>
                    <th>Official Status</th>
                    <th>Schedule &amp; Room</th>
                    <th>Professor</th>
                    <th>Transfer</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredLoads.map((l) => `
                    <tr>
                      <td><span class="badge badge-navy">${escapeHtml(l.strSectionName)}</span></td>
                      <td><strong>${escapeHtml(l.strSubjectCode)}</strong> &mdash; ${escapeHtml(l.strSubjectTitle)}</td>
                      <td><code>${escapeHtml(l.strStudentNo)}</code></td>
                      <td><strong>${escapeHtml(l.strLastName)}, ${escapeHtml(l.strFirstName)}</strong></td>
                      <td>
                        <span class="badge ${l.strEnrollmentStatus.includes('Officially') ? 'badge-success' : 'badge-warning'}">
                          ${escapeHtml(l.strEnrollmentStatus)}
                        </span>
                      </td>
                      <td>${escapeHtml(l.strSchedule)} &bull; ${escapeHtml(l.strRoom)}</td>
                      <td>${escapeHtml(l.strProfessorName || 'TBA')}</td>
                      <td>
                        <button class="btn btn-outline btn-sm" onclick="window.JOIApp.registrarOpenTransfer(${l.lngLoadID})">Transfer</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'finance-payments') {
      content = `
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Pending QR Receipts</div>
            <div class="kpi-value" style="color:#b45309;">${ov.payments.filter((p) => p.strStatus === 'Pending Verification').length}</div>
            <div class="kpi-sub">Awaiting Finance verification</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Verified QR Collections</div>
            <div class="kpi-value" style="color:#157347;">
              ${formatPHP(ov.payments.filter((p) => p.strStatus === 'Paid / Verified').reduce((a, b) => a + Number(b.curAmount), 0))}
            </div>
            <div class="kpi-sub">Verified Collections</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Active Promissory Notes</div>
            <div class="kpi-value">${ov.promissoryNotes.length}</div>
            <div class="kpi-sub">Deferred Installment Registry</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Officially Enrolled Students</div>
            <div class="kpi-value">${ov.students.filter((s) => s.strLifecycleStatus === 'Officially Enrolled').length}</div>
            <div class="kpi-sub">Confirmed by Registrar</div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>Student Balances &amp; Assessment Overview</h3>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Student No.</th>
                    <th>Student Name</th>
                    <th>Enrollment Status</th>
                    <th>Outstanding Balance</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.students.map((s) => `
                    <tr>
                      <td><code>${escapeHtml(s.strStudentNo)}</code></td>
                      <td><strong>${escapeHtml(s.strLastName)}, ${escapeHtml(s.strFirstName)}</strong></td>
                      <td><span class="badge badge-navy">${escapeHtml(s.strEnrollmentStatus)}</span></td>
                      <td><strong style="color:${Number(s.curOutstandingBalance) > 0 ? '#b45309' : '#157347'};">${formatPHP(s.curOutstandingBalance)}</strong></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel-card">
          <div class="panel-header">
            <h3>QR Payment Receipt Verification Queue</h3>
            <span class="badge badge-info">Payment verification does not change lifecycle status; the Registrar confirms enrollment</span>
          </div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Reference No.</th>
                    <th>Student</th>
                    <th>Channel</th>
                    <th>Amount</th>
                    <th>Receipt File</th>
                    <th>Payment Status</th>
                    <th>Student Enrollment Tag</th>
                    <th>Finance Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.payments.map((p) => `
                    <tr>
                      <td><code>${escapeHtml(p.strReferenceNo)}</code></td>
                      <td><strong>${escapeHtml(p.strFirstName)} ${escapeHtml(p.strLastName)}</strong><br/><small>${escapeHtml(p.strStudentNo)}</small></td>
                      <td>${escapeHtml(p.strPaymentMethod.replace(/\s*\([^)]*\)/g, ''))}</td>
                      <td><strong>${formatPHP(p.curAmount)}</strong></td>
                      <td>${p.strReceiptUrl
                        ? `<a href="${escapeHtml(p.strReceiptUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.strReceiptFileName)}</a>`
                        : `<code>${escapeHtml(p.strReceiptFileName)}</code>`}</td>
                      <td>
                        <span class="badge ${p.strStatus === 'Paid / Verified' ? 'badge-success' : (p.strStatus.includes('Pending') ? 'badge-warning' : 'badge-danger')}">
                          ${escapeHtml(p.strStatus)}
                        </span>
                      </td>
                      <td><span class="badge badge-navy">${escapeHtml(p.strEnrollmentStatus)}</span></td>
                      <td>
                        <div style="display:flex;gap:6px;">
                          <button class="btn btn-success btn-sm" onclick="window.JOIApp.financeVerifyPayment(${p.lngPaymentID}, 'Paid / Verified')">
                            Verify Payment
                          </button>
                          <button class="btn btn-danger btn-sm" onclick="window.JOIApp.financeVerifyPayment(${p.lngPaymentID}, 'Failed / Rejected')">
                            Reject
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

        <div class="panel-card">
          <div class="panel-header">
            <h3>Manual Promissory Note Logging &amp; Deferred Schedule Registry</h3>
          </div>
          <div class="panel-body">
            <div style="background:#f8fafc;padding:16px;border-radius:10px;border:1px solid #cbd5e1;margin-bottom:18px;">
              <h4 style="font-size:13.5px;margin-bottom:10px;color:var(--joi-navy-dark);">Record Approved Paper Promissory Note into Database</h4>
              <div class="form-grid">
                <div class="form-field">
                  <label>Select Student</label>
                  <select id="pn-student-id">
                    ${ov.students.map((s) => `
                      <option value="${s.lngStudentID}">${escapeHtml(s.strStudentNo)} &mdash; ${escapeHtml(s.strFirstName)} ${escapeHtml(s.strLastName)} &mdash; Balance: ${formatPHP(s.curOutstandingBalance)}</option>
                    `).join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label>Covered Deferred Amount &mdash; PHP</label>
                  <input id="pn-amount" type="number" step="0.01" value="19150.00" />
                </div>
                <div class="form-field">
                  <label>Deferred Payment Due Date</label>
                  <input id="pn-due-date" type="date" value="2026-12-15" />
                </div>
                <div class="form-field" style="grid-column: span 3;">
                  <label>Agreement Terms &amp; Co-Maker Details</label>
                  <input id="pn-terms" type="text" value="Approved paper Promissory Note signed by parent/guardian; payable prior to Final Examinations." />
                </div>
              </div>
              <button class="btn btn-primary" onclick="window.JOIApp.financeLogPromissoryNote()">
                Log Approved Promissory Note
              </button>
            </div>

            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Note Ref No.</th>
                    <th>Student</th>
                    <th>Covered Amount</th>
                    <th>Agreement Terms</th>
                    <th>Deferred Due Date</th>
                    <th>Logged By</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${ov.promissoryNotes.map((pn) => `
                    <tr>
                      <td><code>${escapeHtml(pn.strNoteReferenceNo)}</code></td>
                      <td><strong>${escapeHtml(pn.strFirstName)} ${escapeHtml(pn.strLastName)}</strong> ${escapeHtml(pn.strStudentNo)}</td>
                      <td><strong>${formatPHP(pn.curCoveredAmount)}</strong></td>
                      <td>${escapeHtml(pn.strAgreementTerms)}</td>
                      <td>${escapeHtml(pn.dteDeferredDueDate)}</td>
                      <td>${escapeHtml(pn.strLoggedByName || 'Finance Staff')}</td>
                      <td><span class="badge badge-success">${escapeHtml(pn.strStatus)}</span></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'faculty-classes') {
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>${escapeHtml(ov.college?.strCollegeName || 'My College')} — Assigned Classes &amp; Workload</h3></div>
          <div class="panel-body">
            <div class="data-table-wrap">
              <table class="data-table">
                <thead><tr><th>Program</th><th>Subject / Section</th><th>Schedule / Room</th><th>Students</th><th>Class List</th></tr></thead>
                <tbody>
                  ${ov.sections.map((s) => {
                    const classList = ov.subjectLoads.filter((load) => Number(load.lngSectionID) === Number(s.lngSectionID));
                    return `<tr>
                      <td>${escapeHtml(s.strCourseCode || '')}</td>
                      <td><strong>${escapeHtml(s.strSubjectCode)}</strong> — ${escapeHtml(s.strSubjectTitle)}<br/><span class="badge badge-navy">${escapeHtml(s.strSectionName)}</span></td>
                      <td>${escapeHtml(s.strSchedule)}<br/><small>${escapeHtml(s.strRoom)}</small></td>
                      <td>${classList.length} / ${s.intMaxCapacity}</td>
                      <td>${classList.map((student) => `${escapeHtml(student.strStudentNo)} — ${escapeHtml(student.strLastName)}, ${escapeHtml(student.strFirstName)}`).join('<br/>') || 'No students enrolled'}</td>
                    </tr>`;
                  }).join('') || '<tr><td colspan="5" style="text-align:center;">No sections assigned yet. Contact your Dean.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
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
        <div class="panel-card">
          <div class="panel-header"><h3>Grade Drafts &amp; Submissions</h3></div>
          <div class="panel-body"><div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>Subject / Section</th><th>Student</th><th>Current Grade</th><th>Workflow Status</th><th>Encode / Submit</th><th>Registration Forms</th></tr></thead>
              <tbody>
                ${ov.subjectLoads.map((l) => `
                  <tr>
                    <td><strong>${escapeHtml(l.strSubjectCode)}</strong> ${escapeHtml(l.strSectionName)}</td>
                    <td><code>${escapeHtml(l.strStudentNo)}</code><br/><strong>${escapeHtml(l.strLastName)}, ${escapeHtml(l.strFirstName)}</strong></td>
                    <td>${escapeHtml(l.strGrade)}</td>
                    <td><span class="badge badge-warning">${escapeHtml(l.strGradeState || 'Draft')}${l.strGradeRemarks ? ` — ${escapeHtml(l.strGradeRemarks)}` : ''}</span></td>
                    <td>
                      <select id="grade-sel-${l.lngLoadID}" style="padding:4px 8px;border-radius:4px;border:1px solid #cbd5e1;font-size:12px;">
                        <option value="1.00">1.00 Excellent</option><option value="1.25">1.25 Superior</option>
                        <option value="1.50">1.50 Very Good</option><option value="1.75">1.75 Good</option>
                        <option value="2.00">2.00 Satisfactory</option><option value="3.00">3.00 Passed</option><option value="INC">INC Incomplete</option>
                      </select>
                      <button class="btn btn-outline btn-sm" onclick="window.JOIApp.facultySaveGrade(${l.lngLoadID}, 'draft')">Save Draft</button>
                      <button class="btn btn-primary btn-sm" ${canSubmit ? '' : 'disabled'} onclick="window.JOIApp.facultySaveGrade(${l.lngLoadID}, 'submit')">Submit to Dean</button>
                    </td>
                    <td><button class="btn btn-outline btn-sm" onclick="window.JOIApp.printRegistrationForm(${l.lngStudentID}, 'pre-registration')">Pre-Reg</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="6" style="text-align:center;">No student grade records in your assigned classes.</td></tr>'}
              </tbody>
            </table>
          </div></div>
        </div>
      `;
    } else if (state.staffTab === 'dean-faculty') {
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>Faculty in ${escapeHtml(ov.college?.strCollegeName || 'your college')}</h3></div>
          <div class="panel-body"><div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>Employee ID</th><th>Professor</th><th>Email</th><th>Assigned Subjects</th></tr></thead>
              <tbody>
                ${ov.facultyList.map((f) => {
                  const assignments = ov.sections.filter((section) => Number(section.lngFacultyEmpID) === Number(f.lngEmpID));
                  return `<tr><td>${escapeHtml(f.strEmpCode)}</td><td>${escapeHtml(f.strEmpName)}</td><td>${escapeHtml(f.strEmpEmail)}</td><td>${assignments.map((section) => `${escapeHtml(section.strSubjectCode)} (${escapeHtml(section.strSectionName)})`).join('<br/>') || 'No subjects assigned'}</td></tr>`;
                }).join('') || '<tr><td colspan="4" style="text-align:center;">No Faculty accounts assigned to this college.</td></tr>'}
              </tbody>
            </table>
          </div></div>
        </div>
      `;
    } else if (state.staffTab === 'dean-workloads') {
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>${escapeHtml(ov.college?.strCollegeName || 'College')} Workloads &amp; Faculty Assignments</h3></div>
          <div class="panel-body"><div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>Program</th><th>Subject / Section</th><th>Schedule</th><th>Assigned Faculty</th><th>Assign</th></tr></thead>
              <tbody>
                ${ov.sections.map((s) => `
                  <tr><td>${escapeHtml(s.strCourseCode || '')}</td><td><strong>${escapeHtml(s.strSubjectCode)}</strong><br/>${escapeHtml(s.strSubjectTitle)} — ${escapeHtml(s.strSectionName)}</td><td>${escapeHtml(s.strSchedule)}<br/><small>${escapeHtml(s.strRoom)}</small></td>
                    <td>${escapeHtml(s.strProfessorName || 'Unassigned')}</td>
                    <td><select id="dean-faculty-${s.lngSectionID}" style="min-width:180px;">
                      <option value="">Unassigned</option>
                      ${ov.facultyList.map((f) => `<option value="${f.lngEmpID}" ${Number(s.lngFacultyEmpID) === Number(f.lngEmpID) ? 'selected' : ''}>${escapeHtml(f.strEmpName)}</option>`).join('')}
                    </select><button class="btn btn-primary btn-sm" onclick="window.JOIApp.deanAssignFaculty(${s.lngSectionID})">Assign</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="5" style="text-align:center;">No subject offerings in this college.</td></tr>'}
              </tbody>
            </table>
          </div></div>
        </div>
      `;
    } else if (state.staffTab === 'dean-grade-approvals') {
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>Submitted Grades — ${escapeHtml(ov.college?.strCollegeName || 'College')}</h3></div>
          <div class="panel-body"><div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>Student</th><th>Subject</th><th>Grade</th><th>Status</th><th>Remarks / Action</th></tr></thead>
              <tbody>
                ${ov.subjectLoads.filter((l) => l.strGradeState === 'Submitted').map((l) => `
                  <tr><td>${escapeHtml(l.strStudentNo)}<br/><strong>${escapeHtml(l.strLastName)}, ${escapeHtml(l.strFirstName)}</strong></td>
                    <td>${escapeHtml(l.strSubjectCode)} (${escapeHtml(l.strSectionName)})</td><td><strong>${escapeHtml(l.strGrade)}</strong></td>
                    <td><span class="badge badge-warning">${escapeHtml(l.strGradeState)}</span></td>
                    <td><input id="dean-grade-remarks-${l.lngLoadID}" value="${escapeHtml(l.strGradeRemarks || '')}" style="width:180px;" />
                      <button class="btn btn-primary btn-sm" onclick="window.JOIApp.deanReviewGrade(${l.lngLoadID}, 'approve')">Approve</button>
                      <button class="btn btn-outline btn-sm" onclick="window.JOIApp.deanReviewGrade(${l.lngLoadID}, 'return')">Return</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="5" style="text-align:center;">No submitted grades require review.</td></tr>'}
              </tbody>
            </table>
          </div></div>
        </div>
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
    } else if (state.staffTab === 'registrar-colleges' || state.staffTab === 'admin-colleges') {
      content = `
        <div class="panel-card">
          <div class="panel-header"><h3>Colleges, Deans &amp; Faculty Transfers</h3></div>
          <div class="panel-body">
            ${ov.colleges.map((college) => {
              const dean = ov.employees.find((employee) => employee.strAccess === 'DEAN' && employee.ysnActive !== 0 && Number(employee.lngCollegeID) === Number(college.lngCollegeID));
              const programs = ov.courses.filter((course) => Number(course.lngCollegeID) === Number(college.lngCollegeID));
              return `<section style="margin-bottom:18px;"><h4>${escapeHtml(college.strCollegeName)}</h4><p>Dean: ${escapeHtml(dean?.strEmpName || 'Not assigned')} ${dean?.strEmpEmail ? `(${escapeHtml(dean.strEmpEmail)})` : ''}</p><p>Programs: ${programs.map((program) => `${escapeHtml(program.strCourseCode)} — ${escapeHtml(program.strCourseDescription)}`).join('; ') || 'No programs linked'}</p></section>`;
            }).join('')}
            <div class="data-table-wrap"><table class="data-table">
              <thead><tr><th>Faculty</th><th>Employee ID</th><th>Current College</th><th>Move To</th><th>Action</th></tr></thead>
              <tbody>
                ${ov.employees.filter((employee) => employee.strAccess === 'FACULTY' && employee.ysnActive === 1).map((faculty) => `
                  <tr><td>${escapeHtml(faculty.strEmpName)}</td><td>${escapeHtml(faculty.strEmpCode)}</td><td>${escapeHtml(ov.colleges.find((college) => Number(college.lngCollegeID) === Number(faculty.lngCollegeID))?.strCollegeName || 'Unassigned')}</td>
                    <td><select id="faculty-college-${faculty.lngEmpID}">${ov.colleges.map((college) => `<option value="${college.lngCollegeID}" ${Number(college.lngCollegeID) === Number(faculty.lngCollegeID) ? 'selected' : ''}>${escapeHtml(college.strCollegeName)}</option>`).join('')}</select></td>
                    <td><button class="btn btn-primary btn-sm" onclick="window.JOIApp.registrarMoveFacultyCollege(${faculty.lngEmpID})">Move Faculty</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="5">No active Faculty accounts found.</td></tr>'}
              </tbody>
            </table></div>
          </div>
        </div>
      `;
    } else if (state.staffTab === 'admin-dashboard') {
      const cfg = ov.systemConfig || {
        strActiveSemester: '1st Semester AY 2026-2027',
        curDefaultPerUnitFee: 1850,
        curDefaultMiscFee: 6850,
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
    } else if (state.staffTab === 'admin-database') {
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
            <span class="badge badge-info">Backups managed in Supabase Dashboard</span>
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

    return `
      <div class="portal-shell">
        <div class="portal-topbar">
          <div class="portal-brand">
            <img src="/assets/crest.png" alt="JOI Crest" />
            <div>
              <h1>Jewel of Intellect Academy &mdash; School Access Portal</h1>
              <p>Signed in as <strong>${escapeHtml(u.name)}</strong> (${escapeHtml(u.empCode || '')}) &bull; ${escapeHtml(u.position || u.role)} &bull; Role: <code>${escapeHtml(u.role)}</code></p>
            </div>
          </div>
          <div class="portal-user-controls">
            <button class="btn btn-outline btn-sm" onclick="window.JOIApp.logout()">Sign Out</button>
          </div>
        </div>

        <div class="portal-container">
          <div class="portal-tabs">
            ${tabs.map((t) => `
              <button class="portal-tab-btn ${state.staffTab === t.id ? 'active' : ''}" onclick="window.JOIApp.setStaffTab('${t.id}')">
                ${escapeHtml(t.label)}
              </button>
            `).join('')}
          </div>

          ${content}
        </div>
      </div>
    `;
  }

  function render() {
    const root = document.getElementById('app-root');
    if (!root) return;
    clearPaymentReceiptPreview();
    Object.values(state.documentPreviewUrls).forEach((url) => URL.revokeObjectURL(url));
    state.documentPreviewUrls = {};

    if (state.view === 'landing') {
      root.innerHTML = renderLandingView();
    } else if (state.view === 'applicants-auth') {
      root.innerHTML = renderApplicantsAuthView();
    } else if (state.view === 'students-auth') {
      root.innerHTML = renderStudentsAuthView();
    } else if (state.view === 'faculty-auth') {
      root.innerHTML = renderFacultyAuthView();
    } else if (state.view === 'applicant-intake') {
      root.innerHTML = renderApplicantIntakeWizard();
    } else if (state.view === 'application-status') {
      root.innerHTML = renderApplicantStatus();
    } else if (state.view === 'student-password-change') {
      root.innerHTML = renderStudentPasswordChange();
    } else if (state.view === 'student-portal') {
      root.innerHTML = renderStudentPortal();
    } else if (state.view === 'staff-portal') {
      root.innerHTML = renderStaffPortal();
    }
  }

  // =========================================================================
  // EXPORTED GLOBAL CONTROLLER ACTIONS
  // =========================================================================
  window.JOIApp = {
    navigate,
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
    logout() {
      state.currentUser = null;
      state.studentBundle = null;
      state.applicantStatus = null;
      state.registrarPage = null;
      state.registrarProfile = null;
      navigate('landing');
      showToast('You have been signed out safely.');
    },
    async refreshApplicantStatus() {
      try {
        state.applicantStatus = await apiFetch('/api/applicant/status');
        render();
      } catch (err) {
        showToast(err.message, 'error');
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
    printSelectedRegistrationForm(formType) {
      const studentId = document.getElementById('registration-print-student')?.value;
      if (!studentId) {
        showToast('Select a student before printing a registration form.', 'error');
        return;
      }
      printRegistrationForm(studentId, formType);
    },

    // Wizard actions
    setWizardStep(stepNum) {
      state.intakeDraft.step = stepNum;
      saveDraft();
      render();
    },
    updateDraft(section, key, val) {
      state.intakeDraft[section][key] = val;
      saveDraft();
    },
    updateDraftRoot(key, val) {
      state.intakeDraft[key] = val;
      saveDraft();
      if (key === 'confirmedReview' || key === 'courseId') render();
    },
    async submitApplicantIntake() {
      try {
        const d = state.intakeDraft;
        if (!d.confirmedReview) {
          showToast('Please confirm that your application information is accurate.', 'error');
          return;
        }
        const res = await apiFetch('/api/applicant/apply', {
          method: 'POST',
          body: JSON.stringify(d)
        });
        localStorage.removeItem(DRAFT_STORAGE_KEY);
        state.intakeDraft = JSON.parse(JSON.stringify(defaultDraft));
        state.currentUser = {
          token: res.token,
          refreshToken: res.refreshToken,
          userType: 'applicant',
          role: 'APPLICANT',
          studentId: res.studentId,
          name: `${d.personal.firstName} ${d.personal.lastName}`,
          studentNo: res.studentNo,
          applicationReference: res.applicationReference
        };
        state.applicantStatus = await apiFetch('/api/applicant/status');
        state.view = 'application-status';
        render();
        showToast(`Application ${res.applicationReference} submitted.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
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
        const paymentMethod = document.getElementById('qr-pay-method').value;
        const receiptFile = document.getElementById('qr-pay-receipt').files[0];
        if (!receiptFile) throw new Error('Choose a receipt image before submitting.');
        const receiptDataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => {
            if (typeof reader.result !== 'string') {
              reject(new Error('Could not read the selected receipt image.'));
              return;
            }
            resolve(reader.result);
          });
          reader.addEventListener('error', () => {
            reject(reader.error || new Error('Could not read the selected receipt image.'));
          });
          reader.readAsDataURL(receiptFile);
        });
        const res = await apiFetch('/api/student/submit-qr-payment', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            amount,
            paymentMethod,
            receiptFileName: receiptFile.name,
            receiptDataUrl
          })
        });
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
    previewStudentReceipt(input) {
      const file = input.files?.[0];
      if (!file) return;
      const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        input.value = '';
        clearPaymentReceiptPreview();
        showToast('Choose a PNG, JPG, or WebP receipt image.', 'error');
        return;
      }
      if (file.size > 3 * 1024 * 1024) {
        input.value = '';
        clearPaymentReceiptPreview();
        showToast('Receipt image must be smaller than 3 MB.', 'error');
        return;
      }
      if (state.paymentReceiptPreviewUrl) URL.revokeObjectURL(state.paymentReceiptPreviewUrl);
      state.paymentReceiptPreviewUrl = URL.createObjectURL(file);
      const preview = document.getElementById('qr-pay-receipt-preview');
      const image = document.getElementById('qr-pay-receipt-preview-image');
      const fileName = document.getElementById('qr-pay-receipt-file-name');
      if (!preview || !image || !fileName) return;
      image.src = state.paymentReceiptPreviewUrl;
      fileName.textContent = file.name;
      preview.style.display = 'flex';
    },
    updatePaymentQR(paymentMethod) {
      const isAllBanks = paymentMethod === 'QR Ph Dynamic (All Banks / InstaPay)';
      const image = document.getElementById('qr-payment-image');
      const label = document.getElementById('qr-payment-channel-label');
      if (!image || !label) return;
      image.src = isAllBanks ? '/assets/onlinepayment-all-banks.png' : '/assets/onlinepayment.jpg';
      image.alt = `${paymentMethod} payment QR code`;
      label.textContent = paymentMethod;
    },
    async uploadStudentDocument(category) {
      try {
        const input = document.getElementById(`stu-doc-file-${category}`);
        const file = input?.files?.[0];
        if (!file) throw new Error('Choose a PDF file to upload.');
        if (file.size > 10 * 1024 * 1024) throw new Error('Admission PDFs must be 10 MB or smaller.');
        if (file.type && file.type !== 'application/pdf') throw new Error('Choose a PDF document.');
        const signature = await file.slice(0, 5).text();
        if (signature !== '%PDF-') throw new Error('The selected file does not contain a valid PDF signature.');
        const res = await apiFetch(`/api/student/documents/${encodeURIComponent(category)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/pdf',
            'X-File-Name': encodeURIComponent(file.name)
          },
          body: file
        });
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
      if ((file.type && file.type !== 'application/pdf') || !file.name.toLowerCase().endsWith('.pdf')) {
        input.value = '';
        showToast('Choose a PDF file with a .pdf extension.', 'error');
        return;
      }
      if (!file.size || file.size > 10 * 1024 * 1024) {
        input.value = '';
        showToast('Admission PDFs must be between 1 byte and 10 MB.', 'error');
        return;
      }
      if (await file.slice(0, 5).text() !== '%PDF-') {
        input.value = '';
        showToast('The selected file does not contain a valid PDF signature.', 'error');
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
    async submitStudentInquiry() {
      try {
        const category = document.getElementById('stu-inq-cat').value;
        const message = document.getElementById('stu-inq-msg').value;
        const res = await apiFetch('/api/student/inquiry', {
          method: 'POST',
          body: JSON.stringify({
            studentId: state.currentUser.studentId,
            category,
            message
          })
        });
        state.studentBundle = res.bundle;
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
      state.staffTab = tabId;
      const lifecycleTab = REGISTRAR_LIFECYCLE_TABS.find((tab) => tab.id === tabId);
      state.registrarProfile = null;
      try {
        if (lifecycleTab) await loadRegistrarPage(lifecycleTab.status);
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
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
        const reason = document.getElementById(`lifecycle-reason-${studentId}`)?.value || '';
        const response = await apiFetch('/api/registrar/set-lifecycle', {
          method: 'POST',
          body: JSON.stringify({ studentId, status, reason })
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
    selectAdminTable(tName) {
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
        await refreshStaffPortal();
        if (studentId) {
          state.registrarProfile = await apiFetch(`/api/registrar/student-profile?studentId=${encodeURIComponent(studentId)}`);
          render();
        }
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
        const res = await apiFetch('/api/registrar/student-status', {
          method: 'POST',
          body: JSON.stringify({ studentId, enrollmentStatus })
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
    async registrarSaveSection() {
      try {
        const payload = {
          sectionId: state.registrarEditSection?.lngSectionID || undefined,
          courseId: Number(document.getElementById('sec-course-id').value),
          subjectCode: document.getElementById('sec-subj-code').value,
          subjectTitle: document.getElementById('sec-subj-title').value,
          sectionName: document.getElementById('sec-name').value,
          units: Number(document.getElementById('sec-units').value),
          schedule: document.getElementById('sec-schedule').value,
          room: document.getElementById('sec-room').value,
          prerequisiteCode: document.getElementById('sec-prereq').value,
          maxCapacity: Number(document.getElementById('sec-capacity').value),
          perUnitFee: Number(document.getElementById('sec-unit-fee').value),
          labFee: Number(document.getElementById('sec-lab-fee').value)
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
    async registrarSaveCourse() {
      try {
        const courseCode = document.getElementById('reg-course-code').value;
        const courseDescription = document.getElementById('reg-course-desc').value;
        const courseCost = document.getElementById('reg-course-cost').value;
        const durationYears = document.getElementById('reg-course-years').value;
        const collegeId = document.getElementById('reg-course-college').value;
        const res = await apiFetch('/api/registrar/course', {
          method: 'POST',
          body: JSON.stringify({ courseCode, courseDescription, courseCost, durationYears, collegeId })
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
    async financeVerifyPayment(paymentId, status) {
      try {
        const res = await apiFetch('/api/finance/verify-payment', {
          method: 'POST',
          body: JSON.stringify({ paymentId, status })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async financeLogPromissoryNote() {
      try {
        const studentId = document.getElementById('pn-student-id').value;
        const coveredAmount = document.getElementById('pn-amount').value;
        const deferredDueDate = document.getElementById('pn-due-date').value;
        const agreementTerms = document.getElementById('pn-terms').value;
        const res = await apiFetch('/api/finance/promissory-note', {
          method: 'POST',
          body: JSON.stringify({
            studentId,
            coveredAmount,
            deferredDueDate,
            agreementTerms
          })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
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
    async deanReviewGrade(loadId, action) {
      try {
        const remarks = document.getElementById(`dean-grade-remarks-${loadId}`)?.value || '';
        const res = await apiFetch('/api/dean/grade-review', {
          method: 'POST',
          body: JSON.stringify({ loadId, action, remarks })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async adminSaveSystemConfig() {
      try {
        const activeSemester = document.getElementById('cfg-semester').value;
        const defaultPerUnitFee = document.getElementById('cfg-unit-fee').value;
        const defaultMiscFee = document.getElementById('cfg-misc-fee').value;
        const applicationsOpen = document.getElementById('cfg-apps-open').value;
        const res = await apiFetch('/api/admin/system-config', {
          method: 'POST',
          body: JSON.stringify({ activeSemester, defaultPerUnitFee, defaultMiscFee, applicationsOpen })
        });
        await refreshStaffPortal();
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    },
    async adminCreateEmployee() {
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

  // Initialize portal on DOM load
  document.addEventListener('DOMContentLoaded', () => {
    render();
    loadPublicBootstrap();
  });
})();


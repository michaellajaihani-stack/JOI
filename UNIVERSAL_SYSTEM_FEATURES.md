# J.O.I Academy Portal — Universal System Features

## 1. System Overview

**Jewel of Intellect (J.O.I) Academy Portal** is a centralized, web-based university enrollment and academic management system. It unifies the entire student lifecycle—from initial online application and document verification through tuition settlement, subject enlistment, grade encoding, and multi-tier academic approval—across dedicated portals for **Applicants**, **Students**, **Registrar**, **Finance**, **Faculty**, **Deans**, and **System Administrators**.

### Core Architecture & Tech Stack

| Layer | Implementation |
|---|---|
| **Backend** | Monolithic Node.js HTTP server (`node:http`, no external web framework) in `J.O.I/server.js` |
| **Frontend** | Framework-free SPA (`J.O.I/public/index.html`, `app.js`, `styles.css`) using client-side state routing (`window.JOIApp`) |
| **Database** | Supabase-hosted PostgreSQL (24 tables in `public` schema, Row-Level Security enabled with no public/anon policies) |
| **Authentication** | Supabase Auth (`@supabase/supabase-js`) with Bearer JWT validation and automatic token refresh |
| **File Storage** | Private Supabase Storage buckets (`joi-student-documents`, `joi-payment-receipts`) accessed exclusively via short-lived signed URLs |
| **Email Delivery** | Transactional email via Resend API and/or SMTP (`nodemailer`) |
| **API Surface** | 62 RESTful JSON endpoints under `/api/*` |

---

## 2. Academic Structure & Standards

### Colleges & Degree Programs (4 Colleges, 15 Programs)

| College Code | College Name | Offered Degree Programs |
|---|---|---|
| **TECH** | Tech & Engineering | `BSCOE` (Computer Engineering), `BSCS` (Computer Science), `BSIT` (Information Technology), `BSIE` (Industrial Engineering), `BSARCH` (Architecture — 5 yrs) |
| **BUS** | Business & Management | `BSBA-FM` (Financial Management), `BSA` (Accountancy), `BSBA-MM` (Marketing Management), `BSHM` (Hospitality Management) |
| **AHS** | Allied Health & Sciences | `BSN` (Nursing), `BSMT` (Medical Technology), `BSPHARM` (Pharmacy), `BSPSYCH` (Psychology) |
| **APE** | Arts, Public Safety & Education | `BSCRIM` (Criminology), `AB-COMM` (AB in Communication) |

### Grading System
- **Supported Grade Values**: `1.00`, `1.25`, `1.50`, `1.75`, `2.00`, `3.00`, `5.00`, `INC`, and `In Progress`.
- **Academic Standing**: Tracks GWA/transcript history chronologically by year level and term, plus Incomplete (`INC`) clearance status.

### Tuition & Assessment Model
- **Tuition & Lab Fees**: Computed dynamically from enrolled `tblSubjectSections` units and laboratory fees.
- **Standard Miscellaneous Fees** (₱3,550 total): Athletics (₱300), Audio Visual (₱400), Cultural (₱150), E-Learning (₱250), Energy Charge (₱350), Guidance & Counseling (₱200), Insurance (₱150), Medical/Dental (₱400), Publication (₱150), Registration (₱400), Student Council (₱100), Enrichment Program (₱200), and Library (₱500).
- **Balance Recalculation**: Outstanding balances automatically deduct verified payments and reflect approved promissory notes.

---

## 3. Universal Authentication, Security & Audit Features

- **Role-Segregated Sign-In Portals**:
  - **Applicants Portal**: Sign in using registered email and password.
  - **Students Portal**: Sign in using official **Student ID** (mapped internally to a Supabase Auth alias via `AUTH_LOGIN_DOMAIN`) and password.
  - **Staff / Faculty Portal**: Sign in using Employee Code or official staff email (`strEmpEmail`) and password.
- **Email Verification**: Signed verification tokens (`/api/verify-email`, `/api/auth/confirm-email-callback`) with resend support (`/api/applicant/resend-verification`).
- **Forced Temporary Password Rotation**: Newly provisioned Student-ID accounts receive an encrypted temporary password and are redirected to the mandatory password-change screen (`/api/student/change-password`) before accessing the Student Portal.
- **Self-Service Password Recovery**: Forgot-password modal, recovery token verification, and password reset views (`/api/auth/forgot-password`, `/api/auth/verify-recovery`, `/api/auth/reset-password`).
- **Password Visibility Controls**: Show/Hide password eye toggles on authentication and Student Account Security forms.
- **Server-Side RBAC Enforcement**: All privileged routes enforce `requireStudent()` or `requireRole()` on the server, paired with role-filtered payloads (`overviewForStaffRole()`).
- **Comprehensive Audit Trails**: Dedicated history and logging tables (`tblAuditLog`, `tblStudentLifecycleHistory`, `tblDocumentHistory`, `tblEnrollmentHistory`, `tblGradeHistory`, `tblContacts`) record decisions, status changes, and user actions.

---

## 4. Applicant Portal & Admissions Intake

### 4-Page Applicant Intake Wizard
- Multi-step application form collecting personal details, contact information, educational background, family information, and degree program selection.
- **Draft Persistence**: Automatically saves form progress to `localStorage` (`joi_applicant_intake_draft_v1`).
- **Submission Confirmation**: Validates required fields, creates a Supabase Auth user, initializes `tblStudentInformation`, `tblAdmissions`, `tblLINKStudent_Course`, and required document slots, and handles rollback if provisioning fails.

### Restricted Application Status Dashboard
- **Real-Time Status Tracking**: Displays current application status and enrollment checklist progress.
- **Portal Credentials Summary Banner**: Upon admission approval, securely displays the provisioned Student ID and an encrypted temporary password with a reveal/hide toggle.
- **Admission Document Uploads**: Supports binary uploads (`PDF`, `PNG`, `JPEG`, up to `MAX_STUDENT_DOCUMENT_BYTES`, default 20 MiB) for:
  - Form 138 (`form-138`)
  - Certificate of Good Moral Character (`good-moral`)
  - Birth Certificate (`birth-certificate`)
- **Initial Online QR Payment**: View payment summary, submit QR Ph payment proofs (`QR Ph Dynamic (GCash)` or `QR Ph Dynamic (All Banks / InstaPay)`), and cancel pending QR submissions.

---

## 5. Student Portal Features

Accessible to authenticated students after completing mandatory first-login password setup. Organized into **7 core tabs**:

| Tab | Key Capabilities |
|---|---|
| **Dashboard & Schedule (`overview`)** | Enrollment status overview, current-term class schedule, assigned sections/rooms/instructors, financial standing summary, and printable registration form triggers. |
| **Course Load / Enlistment (`courses`)** | Browse available course sections, enroll in subjects (`/api/student/enroll-subject`), and drop subjects (`/api/student/drop-subject`) via atomic PostgreSQL RPCs that enforce prerequisites, capacity, and balance updates. |
| **My Grades (`grades`)** | Chronological grade table grouped under Year Level headers with a Year Level `<optgroup>` term filter dropdown. Displays current-term and historical academic records. |
| **Online QR Payment (`payments`)** | View itemized tuition/fee assessment, submit QR Ph Dynamic payments with receipt upload (up to 3 MiB, stored in `joi-payment-receipts`), cancel pending QR payments, and track verified payments and promissory notes. |
| **Admission Documents (`documents`)** | Upload, replace, and track approval/rejection status and reviewer remarks for required admission documents; preview uploaded files via signed URLs. |
| **Student Profile (`profile`)** | View personal, academic, and program details; update credentials and manage account security with password visibility toggles (`/api/account/update-credentials`). |
| **Student Inquiries (`contacts`)** | Submit support inquiries (`/api/student/inquiry`) and view logged communication history across admissions, advising, finance, and support categories. |

### Printable Registration Forms
- **Pre-Registration Form**: Printable by the student (self), Registrar (any student), or Faculty (assigned students).
- **Official Registration Form**: Unlocked for students once Dean/Registrar pre-registration release (`ysnDeanPreRegReleased`) is granted.
- **Contents**: Current-term subject loads, prerequisites, section codes, lecture/lab/tuition unit splits, assigned professors, schedules, and authenticated financial/installment breakdown template (`registration-financial-template.png`).

---

## 6. Staff Portals & Role-Based Workflows

### 6.1 University Registrar (`REGISTRAR`)
- **Lifecycle Management Tabs**: Server-backed pagination, search/filtering, database counts, and CSV export (`/api/registrar/students`, `/api/registrar/students/export`) across all 6 lifecycle statuses:
  - `Pending Application`
  - `Unofficially Enrolled`
  - `Officially Enrolled`
  - `Dropped`
  - `Graduated`
  - `Transferred`
- **Admissions & Provisioning**: Approve/reject applications (`/api/registrar/application-decision`), provision official Student-ID logins, and trigger credential delivery emails.
- **Document Review & Clearance**: Inspect uploaded documents via short-lived signed URLs (`/api/registrar/document-preview`), approve or reject with remarks (`/api/registrar/review-document`), and send rejected-document notifications.
- **Official Enrollment Confirmation**: Separate gated action (`/api/registrar/confirm-enrollment`) blocked until required documents are approved, subjects are enlisted, academic clearance is satisfied, and financial requirements are cleared.
- **Courses, Blocks & Sections (`registrar-sections`)**: Manage degree programs, subject sections, schedules, capacities, curriculum enlistment (`/api/registrar/enlist-curriculum`), and printable registration form settings (`/api/registrar/registration-settings`).
- **Student Placement, Transfers & Master Lists (`registrar-placement`)**: Assign students to sections/blocks (`/api/registrar/assign-student-section`), transfer students between programs/statuses (`/api/registrar/transfer-student`, `/api/registrar/set-lifecycle`), and view master class lists.
- **Consolidated Student Profile**: Structured view (`/api/registrar/student-profile`) consolidating student identity, chronological academic transcript, documents, payments, and lifecycle history.
- **Colleges & Staff (`registrar-colleges`)**: Move active Faculty between colleges (`/api/registrar/move-faculty`), automatically releasing cross-college section assignments.
- **Final Grade Validation**: Validate and finalize Dean-approved grades (`/api/registrar/grade-validation`).

### 6.2 Finance & Accounting (`FINANCE`)
- **Balances & Payments Dashboard (`finance-payments`)**: Monitor student assessments, outstanding balances, and payment statuses.
- **Online QR Payment Verification**: Inspect uploaded payment receipts via signed URLs and approve/reject transactions (`/api/finance/verify-payment`).
- **Onsite Payment Settlement**: Record walk-in/cashier payments directly (`/api/finance/settle-onsite`).
- **Promissory Note Management**: Review, approve, or reject student promissory notes with covered amounts, terms, and due dates (`/api/finance/review-promissory-note`).
- **Automated Payment Webhooks**: Supports external payment provider webhook verification (`/api/payments/webhook` with `PAYMENT_PROVIDER_WEBHOOK_SECRET`).

### 6.3 Department Dean (`DEAN`)
- **Faculty Directory (`dean-faculty`)**: View active faculty within the Dean's own college and inspect assigned subjects via the Faculty Subjects modal.
- **Faculty Workloads (`dean-workloads`)**: Assign college faculty to subject sections (`/api/dean/assign-faculty`).
- **Master Class List (`dean-class-list`)**: Inspect section rosters and enrollment counts within the college (`/api/class-list`).
- **Grades Approval (`dean-grade-approvals`)**: Review faculty-submitted grades and approve or return them for revision (`/api/dean/grade-review`).
- **Grade Submission Window (`dean-grade-window`)**: Configure per-college opening timestamps and exclusive deadlines for faculty grade submissions (`/api/dean/grade-window`).

### 6.4 College Faculty (`FACULTY`)
- **My College & Classes (`faculty-classes`)**: View college affiliation, assigned subject sections, schedules, and rooms.
- **Master Class List (`faculty-class-list`)**: View enrolled student rosters for assigned sections and print registration forms for those students.
- **Grade Submission (`faculty-grades`)**: Encode student grades and `INC` marks (`/api/faculty/encode-grade`). Drafts can be saved anytime; formal submission is enforced against the college's active Dean-managed grade window.

### 6.5 System Administrator (`ADMIN`)
- **System Config & Accounts (`admin-dashboard`)**: Manage global system settings (`/api/admin/system-config`), create/edit staff accounts (`/api/admin/employee`), assign RBAC roles, set/reset passwords (`/api/admin/manage-account`), and run Student-ID migrations (`/api/admin/migrate-student-ids`).
- **Colleges & Staff (`admin-colleges`)**: Full cross-college staffing and faculty transfer oversight.
- **Database Management (`admin-database`)**: Interactive ER diagram and database schema explorer plus backup metadata view (`/api/admin/backup`).
- **Cross-Portal Access**: Receives full unfiltered staff overview and access to Registrar, Finance, and Faculty operational tabs.

---

## 7. Core End-to-End Workflows

### Admissions-to-Enrollment Lifecycle

```mermaid
flowchart LR
    A["Applicant Submits 4-Page Intake"] --> B["Email Verification & Status Dashboard"]
    B --> C["Registrar Reviews Application"]
    C --> D["Approved & Student ID Provisioned"]
    D --> E["Upload PDFs & Settle QR / Onsite Payment"]
    E --> F["Registrar Approves Docs & Finance Verifies Payment"]
    F --> G["Subjects Enlisted & Academic Clearance"]
    G --> H["Registrar Confirms Official Enrollment"]
    H --> I["Student Sets Permanent Password & Enters Portal"]
```

### Multi-Tier Grade Approval Pipeline

```mermaid
flowchart LR
    A["Dean Opens College Grade Window"] --> B["Faculty Encodes Grades (Draft or Submit)"]
    B --> C["Dean Reviews & Approves / Returns Grades"]
    C --> D["Registrar Performs Final Grade Validation"]
    D --> E["Published to Student My Grades & Transcript"]
```

---

## 8. Database & Storage Architecture

### PostgreSQL Schema (24 Tables)
- **Identity & Access**: `tblStudentInformation`, `tblEmployees`, `tblEmpJobPosition`, `tblSystemConfig`
- **Academic Catalog & Offerings**: `tblColleges`, `tblCourseList`, `tblSubjectCatalog`, `tblSubjectSections`, `tblLINKStudent_Course`, `tblStudentSubjectLoad`
- **Admissions & Documents**: `tblAdmissions`, `tblAdmissionDocuments`, `tblDocumentHistory`
- **Grading & Windows**: `tblCollegeGradeWindow`, `tblGradeHistory`
- **Finance**: `tblStudentAssessment`, `tblPayments`, `tblPromissoryNotes`
- **Communication & Lifecycle Audits**: `tblContactType`, `tblContacts`, `tblStudentLifecycleHistory`, `tblEnrollmentHistory`, `tblAuditLog`, `tblDatabaseBackups`

### Key Atomic PostgreSQL RPCs
- **Enrollment**: `joi_enroll_subject`, `joi_drop_subject`, `joi_confirm_student_enrollment`, `joi_complete_student_transition`
- **Admissions & Lifecycle**: `joi_review_application`, `joi_finalize_admission`, `joi_rollback_admission_provisioning`, `joi_set_student_lifecycle`, `joi_registrar_lifecycle_counts`, `joi_registrar_student_page`
- **Documents & Staffing**: `joi_create_admission_document`, `joi_review_admission_document`, `joi_move_faculty_college`
- **Identifiers & Maintenance**: `joi_generate_student_no`, `joi_generate_emp_code`, `joi_sync_identity_sequences`

### Private Storage Buckets
1. **`joi-student-documents`**: Stores applicant/student admission files (`PDF`, `PNG`, `JPEG`). Backend validates ownership, MIME type, file signature, and size before issuing short-lived signed URLs.
2. **`joi-payment-receipts`**: Stores QR payment proof images (up to 3 MiB) accessible only to the owning student and authorized Finance/Admin reviewers.

---

## 9. Operational Scripts & Utilities

Run from `J.O.I/` via `npm run <script>`:

| Script | Command | Purpose |
|---|---|---|
| `start` | `node server.js` | Starts the HTTP server (default port `3000`) and runs idempotent startup seeders (e.g., teaching faculty across all 4 colleges). |
| `migrate:sqlite` | `node migrate-sqlite-to-supabase.js` | One-time legacy SQLite to Supabase importer (`--dry-run`, `--apply`, `--resume`). |
| `seed:staff` | `node seed-staff-samples.js` | Provisions sample Dean and Faculty accounts (`--rotate-college-sample-passwords` supported). |
| `seed:students` | `node seed-synthetic-students.js` | Seeds synthetic student records for testing and demos. |
| `seed:history` | `node seed-historical-academic-records.js` | Seeds historical multi-term grades and enrollment records. |
| `sync:curriculum` | `node sync-curriculum-catalog.js` | Synchronizes `registration-curriculum.json` with the database subject catalog. |

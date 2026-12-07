# J.O.I Academy Portal

## Run with Supabase

The website's `npm start` command runs the Supabase-backed `J.O.I/server.js`.
The SQLite database is only used by the one-time migration script below.

1. In the Supabase SQL Editor, run [`J.O.I/supabase_schema.sql`](./J.O.I/supabase_schema.sql).
   For an existing database, run [`J.O.I/migration-role-overhaul.sql`](./J.O.I/migration-role-overhaul.sql),
   [`J.O.I/migration-college-workflows.sql`](./J.O.I/migration-college-workflows.sql), and
   [`J.O.I/migration-admissions-lifecycle.sql`](./J.O.I/migration-admissions-lifecycle.sql), then
   [`J.O.I/migration-registration-forms.sql`](./J.O.I/migration-registration-forms.sql), in that order.
   The admissions lifecycle migration is also required after the canonical schema on a new project; it adds lifecycle RPCs,
   migrates legacy filename-only document rows to "Not Submitted", and configures the private PDF bucket.
   Run the registration forms migration after the canonical schema as well to add the student, schedule,
   and Registrar settings fields used by the printable forms.
2. Copy `J.O.I/.env.example` to `J.O.I/.env` and set `SUPABASE_SERVICE_ROLE_KEY`
   to the project's server-only secret. Never use that secret in browser code
   or commit `.env`. Configure `RESEND_API_KEY` and a verified `EMAIL_FROM` for
   admission credential delivery and rejected-document notifications.
   `AUTH_LOGIN_DOMAIN` controls the internal Supabase Auth email aliases used for
   Student-ID sign-in. `MAX_STUDENT_DOCUMENT_BYTES` defaults to 10 MiB.
3. Preview the local-data import with `npm run migrate:sqlite -- --dry-run`.
4. After confirming the listed row counts, import with
   `npm run migrate:sqlite -- --apply`. Run this before creating Supabase
   employee accounts; if an import is interrupted, rerun with `--apply --resume`.
5. From `J.O.I`, run `npm start` and open `http://localhost:3000`.

In Supabase Authentication settings, add the app URL (`http://localhost:3000`)
to the allowed redirect URLs and configure email delivery before relying on
staff invitations. Applicant accounts are confirmed server-side at submission
so applicants can immediately use the restricted application-status dashboard.
The Registrar provisions an official Student-ID login after approval; students
must change its temporary password before opening the Student Portal.

Admission PDFs are uploaded as actual binary files to the private
`joi-student-documents` bucket. The backend validates ownership, PDF signature,
MIME type, and configured size, and issues short-lived signed URLs only to the
student or authorized Registrar/Admin profile view. Do not make this bucket
public or grant direct browser access.

Admission approval does not require documents and does not mean official
enrollment. Registrar lifecycle tabs use database counts, filters, and
pagination. Official enrollment is a separate Registrar action and is blocked
until the required PDFs are approved, subjects are assigned, academic clearance
is satisfied, and financial requirements are cleared.

The sample Dean account uses Employee ID `DEA-2026-001` and email
`dean@joiacademy.edu.ph`. No default password is committed. To set or rotate
its password, set `SEED_DEAN_PASSWORD` to a unique password of at least 12
characters in the local, untracked `.env`, then run `npm run seed:staff` from
`J.O.I`. The seeder prints the credentials once to the local terminal. Keep
that output private and share it with the Dean through a secure channel. If
the Dean profile is already active, the System Administrator can instead
appoint an existing employee with the DEAN RBAC option and set a password
using that account's Set / Reset Password action.

The public schema has RLS enabled and no anonymous policies. All database
operations are performed by the server with its service-role key. Student and
employee sign-in uses Supabase Auth; the matching profile row must have a
Supabase Auth account linked by `authUserId`. Staff profiles also need a unique
`strEmpEmail`.

### College staff and grade windows

The college-workflows migration creates the four core colleges, associates the
listed programs with their college, adds sample subject offerings, and enables
per-college Dean-managed grade-submission windows. Existing installations can
provision the four Deans and eight Faculty sample profiles with
`npm run seed:staff -- --rotate-college-sample-passwords` from `J.O.I`. The
seeder prints each sample employee code, email, and generated password once in
the terminal; keep that output private and share credentials securely. This
option rotates passwords for the sample Dean and Faculty accounts.

The Registrar/Admin Colleges & Staff tab can move active Faculty between
colleges. Moving a Faculty account releases any assignments to sections in a
different college so that the destination Dean can assign them again. Deans
assign only active Faculty in their own college and set the opening time and
exclusive deadline for grade submissions; Faculty can continue saving drafts
outside that window.

### First staff account

Create the first staff user in Supabase Authentication, then link it to an
employee profile in the SQL Editor. Replace the sample values with your own:

```sql
INSERT INTO public."tblEmployees"
  ("authUserId", "strEmpCode", "strEmpName", "strEmpEmail",
   "lngEmpPositionID", "strAccess", "strDepartment")
SELECT
  u.id, 'EMP-ADMIN-01', 'Portal Administrator', u.email,
  p."lngEmpPositionID", 'ADMIN', 'IT & Systems Administration'
FROM auth.users AS u
CROSS JOIN public."tblEmpJobPosition" AS p
WHERE lower(u.email) = lower('admin@example.com')
  AND p."strEmpPosition" = 'System Administrator';
```

The migration imports application records but deliberately omits old password
hashes and SQLite backup-file metadata. It does not create Supabase Auth users.
After import, provision Auth users and reset their passwords; student accounts
can link by their email on first sign-in. Employee emails are not present in the
legacy database and must be added before staff can sign in. The local-file
backup endpoint is replaced by Supabase-managed backups in the project
dashboard.
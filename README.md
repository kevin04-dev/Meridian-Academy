# Meridian Academy — School Management System

A full-stack school management platform for a secondary school: 11 role-based dashboards, academic administration, examinations and results, timetables with conflict detection, a physical library with per-copy tracking, an online digital library with in-browser reading, staff operations, and a public recruitment portal.

**Status:** complete. Backend and frontend are both implemented and verified against a live PostgreSQL database.

---

## Technology

| Layer | Stack |
|---|---|
| Backend | Node.js, Express 5, TypeScript, Prisma ORM, PostgreSQL |
| Auth | JWT access tokens (15 min) + rotating refresh tokens, bcrypt |
| Validation | Zod |
| Security | Helmet, CORS allow-list, rate limiting, audit logging, private file storage |
| Frontend | React, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS, Recharts, Lucide |

---

## Requirements

- Node.js 20+
- PostgreSQL 15+
- npm

---

## Backend setup

### 1. Install dependencies

```bash
cd backend
npm install
```

### 2. Configure the environment

```bash
copy .env.example .env      # Windows
cp .env.example .env        # macOS / Linux
```

Edit `.env`:

```env
PORT=5000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:5173
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/meridian_school?schema=public"
JWT_SECRET=REPLACE_WITH_A_LONG_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
JWT_EXPIRES_IN=15m
REFRESH_TOKEN_DAYS=7
SEED_ADMIN_PASSWORD=REPLACE_WITH_A_UNIQUE_PASSWORD_AT_LEAST_12_CHARACTERS
SEED_ADMIN_EMAIL=admin@meridian.academy
UPLOAD_DIR=./uploads
MAX_UPLOAD_MB=25
```

### 3. Create the database

```bash
createdb meridian_school
```

Or, using `psql`:

```sql
CREATE DATABASE meridian_school;
```

### 4. Run migrations and seed

```bash
npx prisma generate
npx prisma migrate dev --name init
npm run db:seed
```

### 5. Start the API

```bash
npm run dev
```

- API: `http://localhost:5000` (opening this URL in a browser shows a short status page)
- Health check: `http://localhost:5000/api/health`
- API reference: `http://localhost:5000/api/docs`

The API only serves JSON — the user interface is the frontend on port 5173.
`npm run dev` restarts on file changes, frees port 5000 if a previous run is
still holding it, and generates the Prisma client if it is missing. If the port
ever stays stuck, `npm run port:free` stops the process holding it.

### Build for production

```bash
npm run build
npm start
```

---

## Frontend setup

In a second terminal:

```bash
cd frontend
npm install
copy .env.example .env      # Windows
cp .env.example .env        # macOS / Linux
npm run dev
```

Open `http://localhost:5173`. The frontend expects the API at `http://localhost:5000/api` (configurable via `VITE_API_URL`).

See [`frontend/README.md`](frontend/README.md) for the frontend architecture, design system and verification notes.

---

## Demo accounts

The seed creates one account per role. All demo accounts use the password `Meridian2026!` except the administrator, which uses `SEED_ADMIN_PASSWORD`.

| Role | Email |
|---|---|
| Administrator | `admin@meridian.academy` |
| Principal | `principal@meridian.academy` |
| Deputy Principal | `deputy@meridian.academy` |
| Academic HOD | `academic@meridian.academy` |
| Department HOD (Mathematics) | `math.hod@meridian.academy` |
| Department HOD (Sciences) | `sci.hod@meridian.academy` |
| Senior Teacher | `senior@meridian.academy` |
| Class Teacher (Form 3A) | `classteacher@meridian.academy` |
| Teacher | `teacher@meridian.academy` |
| Games Teacher | `games@meridian.academy` |
| Librarian | `librarian@meridian.academy` |
| Non-Teaching Staff | `staff@meridian.academy` |
| Student | `amina.njeri@student.meridian.academy` |

Students can also sign in with their admission number (e.g. `MA-2026-0001`).

---

## What is implemented

### Identity and access
- Secure login by email, username or admission number.
- Short-lived access tokens with rotating, hashed refresh tokens.
- Account lockout after 5 failed attempts.
- Password reset and forced password change on first sign-in.
- Multiple roles per user with scoped assignments.
- Server-side role checks on every route — never frontend-only.
- Department HODs are scoped to their own department; Class Teachers to their own classes.
- Administrator role preview issues a scoped token and is written to the audit log.

### Academic administration
- Academic years, terms, departments, subjects, classes, classrooms, teacher assignments.
- Configurable grading scales with bands.
- Student records with guardians, enrollment history, promotion and withdrawal.
- Staff records for teaching and non-teaching employees, with department membership and HOD flags.

### Assignments and homework
- Teachers set work for a class and subject they actually teach; others are refused on the server.
- Deadline enforcement with an optional late-submission policy.
- Students submit once, receive a mark and feedback, and see only their own class.
- Submission roster with class size, missing and marked counts and an average.
- Marks are validated against the assignment total; reducing the total below an existing mark is blocked.

### Report remarks
- Class-teacher remark, conduct and attendance note, written by the class teacher of the student's class.
- Principal's remark signed only by the principal or an administrator.
- Printed on the report card page and in the report-card PDF.
- Every save audited; changes after publication recorded as amendments.

### Attendance
- Daily class registers with present / absent / late / excused.
- Duplicate prevention via a unique constraint on student + date + session.
- School-wide daily snapshot, trends, and repeated-absenteeism alerts.
- Staff attendance.

### Examinations and results
- Examination lifecycle: draft → scheduled → marking → submitted → under review → approved → published.
- Per-subject, per-class mark entry with score validation against the maximum.
- Automatic grading from the configured scale.
- Three-stage approval workflow (Department HOD → Academic HOD → Principal).
- Publication notifies students; published results are read-only for non-administrators.
- Every mark change is recorded as an amendment.
- Missing-marks reporting and per-examination analysis.

### Timetables
- Lesson and examination timetables with periods, teachers, classes and rooms.
- Conflict detection: teacher, class and room double-booking, out-of-hours lessons, break-time overlaps.
- Critical conflicts block approval unless an override reason is recorded and audited.
- Version history, review comments, and publication.

### Academic oversight
- Examination inspections with findings, severity, corrective actions and resolution tracking.
- Syllabus topics and per-class coverage tracking.
- Schemes of work, lesson plans, department reports and meetings.
- Department overview with performance and coverage metrics.

### Library — physical
- Unified catalog with categories, subjects, ISBN, keywords and resource type.
- Every physical copy is an individually tracked record with its own code, shelf location and condition.
- Borrowing requests, librarian approval, issuance, returns, renewals, reservations and queue promotion.
- Transactional issuance prevents the same copy being issued twice.
- Overdue detection, optional fines, lost and damaged copy handling.
- Full inventory transaction history; returned loans are never deleted.
- Nine report types.

### Library — digital
- Upload PDF, EPUB, images and documents, or register external links.
- Access policies: public, school-only, class-restricted, subject-restricted, licensed, time-limited.
- Role and class restrictions enforced on the server.
- Files stored outside any public directory and streamed only through authorized endpoints, with HTTP Range support for in-browser reading.
- Downloads only when the licence permits it.
- Reading progress tracking.

### Operations
- School fees: structures, billing, payments with unique references, receipts, adjustments, reversals, statements.
- Discipline cases with severity, assignment, actions and resolution.
- Sports: teams, memberships, fixtures, results, training sessions, attendance, equipment allocation and returns.
- Announcements with audience targeting, in-app notifications, and a school calendar.
- Staff tasks with a full status workflow, comments, and staff requests.
- Public careers portal with vacancy browsing and application submission (no account created).
- Internal recruitment: shortlisting, interviews, reviews, status history, private document access.
- Reports with CSV export across 12 report types.
- Student ID cards and report cards as server-generated PDFs.
- Audit log, system health, and configurable school settings.

---

## Project structure

```text
meridian-academy/
  backend/
    prisma/
      schema.prisma          # Full PostgreSQL schema
      migrations/            # Applied migrations
      seed.ts                # Demo data
    src/
      config/                # env, prisma client
      lib/                   # http helpers, errors, audit, notify, storage
      middleware/            # auth, error handling
      routes/                # 20 feature modules
      server.ts              # App wiring
    API.md                   # Endpoint reference
    .env.example
  frontend/                  # Next phase
```

---

## Verification performed

Both applications were type-checked with `tsc --noEmit` (zero errors) and `npm run build` (both pass).

**Backend**, against a live PostgreSQL database:
- 24 API checks: health, login, bad-password rejection, unauthenticated rejection, admin dashboard, students, classes, departments, library catalog and dashboard, attendance, examinations, public vacancies, public application submission, student login, student blocked from listing all students, student results, student library portal, librarian blocked from payments, Department HOD blocked from another department, admin role preview, CSV export, audit logs, system health.
- 10 library workflow checks: issue, duplicate-copy prevention (409), return, copy status reset, loan history preserved, borrow request, librarian approval, digital listing, student blocked from uploading.
- 120 read routes verified across every module.

**Frontend**, in a headless browser against the live API:
- **134/134 pages** across all 12 roles load with real data — no blank pages, no unexpected redirects, no access-restricted screens.
- Zero failed API requests, console errors or failed network requests.
- Write flows exercised through the UI: student enrolment, search filtering, book detail, circulation desk, digital library, report generation, settings, role switcher.
- Digital library verified end to end: upload → verify → stream → HTTP range requests → download → reading progress → access control.

---

## Known limitations

- Email delivery is not configured. Password reset returns a development token instead of sending mail; wire an SMTP provider before production.
- The digital reader renders PDFs in a sandboxed iframe. EPUB files are served but not paginated by a dedicated EPUB engine.
- Malware scanning of uploads is not included — add a scanner (e.g. ClamAV) before accepting untrusted files in production.
- No automated unit/integration test suite yet; verification is via the API and browser sweeps described above. Repeatable API checks live in `backend/scripts/verify-*.ts`.
- Attendance for "today" will read "Not marked" until a register is recorded — the seed covers weekdays only.
- Assignment attachments are recorded as links; there is no upload picker in the assignment or submission dialogs yet.
- The student ID card is an A4-format PDF for card stock, not a CR80 layout for a dedicated card printer.
- Admission officer, bursar and transport manager are permission scopes, not separate roles in the `Role` enum.

---

## Security notes

- Never commit `.env`. Use `.env.example` as the template.
- Use a unique, long `JWT_SECRET` in production.
- Serve over HTTPS and set `NODE_ENV=production`.
- Restrict `FRONTEND_ORIGIN` to your real frontend domain.
- Back up the database and the private upload directory.
- Review data-protection and child-safeguarding obligations before loading real student data.

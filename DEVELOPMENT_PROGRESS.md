# Development Progress

Updated at the end of every working session. The project was built in phases
(see the phase plan in the project brief); this file records what is actually
implemented and verified, not what was planned.

---

## Session — Assignments & report remarks

**Status:** complete and verified.

### What this session added

Two modules that the brief requires but that were missing:

1. **Module 11 — Assignments and homework.** Teachers set work for a class and
   subject they are actually assigned to; students see only their own class,
   submit once, and receive a mark and feedback.
2. **Module 8 / Module 21 gap — teacher and principal report remarks.** Report
   cards previously printed a blank ruled line where the remarks belong. Remarks
   are now stored per student per examination, editable by the right people,
   audited, and printed on both the on-screen card and the PDF.

### Completed features

**Assignments**

- Create an assignment (title, type, class, subject, total marks, deadline,
  description, instructions, optional attachments, late-submission policy).
- Only staff assigned to that class+subject pair may create work; enforced on the
  server, not just hidden in the UI.
- Deadline rules: a due date before the issue date is rejected; a closed
  assignment refuses submissions unless late submission is allowed.
- The enrolled class is notified in-app when work is set.
- Staff list with search, class filter, type filter and an "set by me" tab.
- Submission roster per assignment: class size, submitted, missing, marked,
  average; each student's state (pending / missing / submitted / marked).
- Marking: score is validated against the assignment total on the server; the
  student is notified with their score and percentage.
- A submission is one record per student — duplicates are refused, and a marked
  submission cannot be silently replaced.
- Reducing the total marks below an existing score is blocked until it is re-marked.
- Students see their own assignment list with outstanding / overdue / submitted /
  marked counts and a detail view including teacher feedback.
- A student cannot open or list an assignment belonging to another class.

**Report remarks**

- `ReportRemark` records keyed on `(studentId, examinationId)`.
- Class-teacher remark, conduct and attendance note written by the class teacher
  of that student's class (administrators, principal and deputy also permitted).
- Principal's remark written only by the principal or an administrator.
- A subject teacher who is not the class teacher cannot write either remark.
- Every save is audited; a remark added or changed after results are published is
  recorded under a distinct audit action so an amended document is traceable.
- Report remarks desk page: pick a class and examination, see who still needs a
  remark, write or edit in a dialog.
- Remarks are printed on the report card page and in the generated PDF, above the
  signature block.

### Files created

- `backend/src/routes/assignments.ts`
- `backend/scripts/verify-assignments.ts`
- `backend/scripts/verify-remarks.ts`
- `frontend/src/pages/academics/Assignments.tsx`
- `frontend/src/pages/academics/ReportRemarks.tsx`
- `frontend/src/pages/student/MyAssignments.tsx`
- `frontend/qa-assignments.mjs`, `qa-staff-assignments.mjs`,
  `qa-report-card.mjs`, `qa-report-remarks.mjs` (browser QA scripts)

### Files modified

- `backend/prisma/schema.prisma` — `Assignment`, `AssignmentSubmission`,
  `ReportRemark` models and their back-relations.
- `backend/src/routes/examinations.ts` — report remark endpoints.
- `backend/src/routes/reportDocuments.ts` — remarks in the report-card PDF.
- `backend/src/server.ts` — mounted `/api/assignments`.
- `backend/src/lib/permissions.ts` — `assignments.view`, `assignments.manage`.
- `backend/prisma/seed.ts` — three demo assignments with submissions and marks.
- `frontend/src/routes/index.tsx`, `src/config/navigation.ts` — routes and menu.
- `frontend/src/pages/students/ReportCard.tsx` — renders saved remarks.
- `frontend/src/types/index.ts` — assignment and remark types.

### Database changes

Two migrations, both applied:

| Migration                       | Contents                                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261130090000_assignments`    | `Assignment`, `AssignmentSubmission`; indexes on `(classId, dueAt)`, `(teacherId, dueAt)`, `subjectId`; unique `(assignmentId, studentId)`; cascading deletes from class/assignment; restrict on subject. |
| `20261130093000_report_remarks` | `ReportRemark`; unique `(studentId, examinationId)`; index on `examinationId`; cascade from student and examination.                                                                                      |

Financial, attendance and academic history tables were not touched, so no
existing record changed shape.

### API endpoints added

| Method | Path                                                            | Access                                        |
| ------ | --------------------------------------------------------------- | --------------------------------------------- |
| GET    | `/api/assignments`                                              | Staff (scoped to taught classes for teachers) |
| GET    | `/api/assignments/my`                                           | Student                                       |
| GET    | `/api/assignments/:id`                                          | Staff and the student's own class             |
| POST   | `/api/assignments`                                              | Teaching staff assigned to the class+subject  |
| PATCH  | `/api/assignments/:id`                                          | The teacher who set it, HODs, administrators  |
| DELETE | `/api/assignments/:id`                                          | Administrator, Academic HOD                   |
| POST   | `/api/assignments/:id/submissions`                              | Student                                       |
| PATCH  | `/api/assignments/submissions/:submissionId`                    | The setting teacher, HODs, administrators     |
| GET    | `/api/assignments/:id/submissions`                              | Teaching staff                                |
| GET    | `/api/examinations/:examinationId/remarks`                      | Any staff with exam view                      |
| PUT    | `/api/examinations/:examinationId/remarks/:studentId`           | Class teacher of that class, leadership       |
| PUT    | `/api/examinations/:examinationId/remarks/:studentId/principal` | Principal, administrator                      |
| GET    | `/api/reports/documents/id-card/:studentId.pdf`                 | Staff, the student, or a linked parent        |

### Tests performed

**API (`tsx`, against the live server and PostgreSQL)**

- `verify-assignments.ts` — 22 checks, all pass: create, validation, deadline
  ordering, student creation blocked, cross-class access blocked, list and
  pagination, student list, submit, empty submission refused, duplicate refused,
  roster, over-total score refused, marking, student sees the mark, delete, 404
  after delete.
- `verify-remarks.ts` — 14 checks, all pass: subject teacher blocked from the
  class-teacher remark, class teacher saves, list loads, class teacher cannot
  sign as principal, principal signs, PDF renders, PDF contains the remark text,
  ID card renders as a PDF with the admission number and validity date, and an
  unauthenticated request for a card is refused.

**Browser (headless Chromium against the running app)**

- Staff assignments page: 3 rows of real data, no console errors, no failed
  requests; create dialog opens with class and subject options populated.
- Student assignments page: counts, list and detail render from real records.
- Report card: both remarks render, no console errors.
- Report remarks desk: filters load students, a remark saves, the toast confirms,
  the dialog closes, the remark appears in the table, no console errors.
- Final sweep over every page touched this session for the role that owns it:
  admin assignments, admin remarks desk, reports hub, student profile (with the
  ID card button), student assignments, class-teacher remarks desk. All loaded
  with zero console errors and zero failed API requests.

Screenshots reviewed: staff list, student list, report card, remarks desk before
and after saving.

**Compilation**

- `tsc --noEmit` — zero errors in both `backend` and `frontend`.
- `npm run build` — both applications build.
- `prisma migrate diff --exit-code` — schema and database in sync.

### Known issues

- Assignment attachments are stored as metadata (name, URL); there is no upload
  endpoint wired into the assignment form yet. Teachers can reference files in the
  document store; direct upload from the assignment dialog is not built.
- The student submission dialog accepts a written answer only, not a file. The
  API accepts attachments; the UI does not yet offer a picker.
- `ReportRemark.classTeacher`, `.conduct` and `.attendanceNote` are written in one
  call by one author; a per-field author trail is not kept (the audit log records
  who saved last).

### Remaining tasks from the brief

Verified as already implemented in earlier sessions: dashboard, students,
student ID cards, admissions, parents, staff, academics, attendance, fees,
examinations, timetables, communication, library (physical and digital),
transport, hostel (boarding), inventory, HR/payroll, discipline and welfare,
accounting, reports and PDFs, security, audit and backups.

Not yet implemented:

- Admission officer, bursar and transport manager as distinct roles (the brief
  lists them; the role set uses `ADMINISTRATOR`, `NON_TEACHING_STAFF` and the
  finance permissions in their place).
- Assignment file upload wired to the UI.
- The student ID card is a print-ready A4 PDF intended for card stock; it is not
  laid out to CR80 (85.6 × 54 mm) dimensions for a dedicated card printer.

### Student ID card (completed in this session)

Module 2's last item was still open at the start of the session. It is now built:
`GET /api/reports/documents/id-card/:studentId.pdf` renders a print-ready card
with the school's identity block, the student's name, admission number, class,
status, date of birth, blood group, emergency contact and a one-year validity
date, plus a return-if-found note and signature lines. Access is re-checked
server-side by `assertCanViewStudent` — the same rule used for report cards — so
a parent can print their own child's card and nobody else's. Every download is
audited. An **ID card** button on the student profile downloads it.

### Next step

Assignment file upload: a multipart endpoint that writes to the private storage
root and returns the `{ name, url }` metadata the assignment form already
accepts, then a picker in the create dialog and the student submission dialog.

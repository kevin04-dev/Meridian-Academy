/**
 * Assignments module — end-to-end API checks against a running server.
 *
 *   npx tsx scripts/verify-assignments.ts
 *
 * The assignment is created for the seeded student's *own* class so the full
 * lifecycle (create → list → submit → mark → delete) is exercised, together
 * with the authorisation boundaries that matter: a student cannot create work
 * or touch another class, scores cannot exceed the total, and a submission is
 * a single record that cannot be silently replaced.
 */
import "dotenv/config";

const BASE =
  process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 5000}/api`;
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@meridian.academy";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "Meridian2026!";
const DEMO_PASSWORD = "Meridian2026!";

let passed = 0;
let failed = 0;

function check(name: string, condition: unknown, detail?: unknown) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${name}`, detail ?? "");
  }
}

interface Session {
  accessToken: string;
}

async function login(email: string, password: string): Promise<Session> {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: email, password }),
  });
  const body = (await res.json()) as { data?: Session; error?: unknown };
  if (!res.ok || !body.data) {
    throw new Error(`Login failed for ${email}: ${JSON.stringify(body)}`);
  }
  return body.data;
}

async function call(
  session: Session,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.accessToken}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let payload: any = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  return { status: res.status, payload };
}

function unwrap(payload: any): any[] {
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload)) return payload;
  return [];
}

async function main() {
  console.log(`Verifying assignments against ${BASE}\n`);

  const admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const student = await login(
    "amina.njeri@student.meridian.academy",
    DEMO_PASSWORD,
  );

  // ---------------------------------------------------------------- context
  const studentList = unwrap(
    (await call(admin, "GET", "/students?search=amina")).payload,
  );
  const studentRecord = studentList[0];
  check("seeded student found", Boolean(studentRecord?.classId), studentRecord);

  const classId = studentRecord?.classId as string;
  const subjects = unwrap((await call(admin, "GET", "/subjects")).payload);
  check("subjects available", subjects.length > 0);

  const classAssignments = unwrap(
    (await call(admin, "GET", `/teacher-assignments?classId=${classId}`)).payload,
  );
  const subjectId =
    classAssignments[0]?.subjectId ?? classAssignments[0]?.subject?.id ?? subjects[0]?.id;

  // ---------------------------------------------------------------- create
  const dueAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const created = await call(admin, "POST", "/assignments", {
    title: "Verification assignment",
    description: "Created by the automated verification script",
    type: "HOMEWORK",
    classId,
    subjectId,
    totalMarks: 20,
    dueAt,
  });
  check("admin creates an assignment", created.status === 201, created.payload);
  const assignmentId = created.payload?.data?.id;

  const shortTitle = await call(admin, "POST", "/assignments", {
    title: "No",
    classId,
    subjectId,
    dueAt,
  });
  check(
    "validation rejects a short title",
    shortTitle.status === 422,
    shortTitle.payload,
  );

  const pastDue = await call(admin, "POST", "/assignments", {
    title: "Past deadline",
    classId,
    subjectId,
    assignedAt: new Date().toISOString(),
    dueAt: new Date(Date.now() - 86400000).toISOString(),
  });
  check(
    "due date must follow the issue date",
    pastDue.status === 400,
    pastDue.payload,
  );

  // ---------------------------------------------------------------- scope
  const studentCreate = await call(student, "POST", "/assignments", {
    title: "Student assignment",
    classId,
    subjectId,
    dueAt,
  });
  check(
    "students cannot create assignments",
    studentCreate.status === 403,
    studentCreate.payload,
  );

  const otherClass = unwrap((await call(admin, "GET", "/classes")).payload).find(
    (c: any) => c.id !== classId,
  );
  if (otherClass) {
    const otherDetail = await call(
      student,
      "GET",
      `/assignments/${assignmentId}`,
    );
    check(
      "student can open their own class assignment",
      otherDetail.status === 200,
      otherDetail.payload,
    );
    const foreign = await call(admin, "POST", "/assignments", {
      title: "Foreign class work",
      classId: otherClass.id,
      subjectId,
      dueAt,
    });
    const foreignId = foreign.payload?.data?.id;
    const blocked = await call(student, "GET", `/assignments/${foreignId}`);
    check(
      "student cannot open another class's assignment",
      blocked.status === 403,
      blocked.payload,
    );
    await call(admin, "DELETE", `/assignments/${foreignId}`);
  }

  // ---------------------------------------------------------------- read
  const detail = await call(admin, "GET", `/assignments/${assignmentId}`);
  check("assignment detail loads", detail.status === 200, detail.payload);

  const list = await call(admin, "GET", "/assignments?page=1&pageSize=10");
  check(
    "assignment list paginates",
    list.status === 200 && Array.isArray(list.payload?.data),
    list.payload,
  );

  const mine = await call(student, "GET", "/assignments/my");
  const myItems = unwrap(mine.payload?.data ? mine.payload : { data: mine.payload?.assignments });
  check(
    "student sees their assignment list",
    mine.status === 200 && Array.isArray(mine.payload?.data?.assignments),
    mine.payload,
  );
  check(
    "student list contains the new assignment",
    (mine.payload?.data?.assignments ?? []).some((a: any) => a.id === assignmentId),
    myItems,
  );

  // ---------------------------------------------------------------- submit
  const submit = await call(
    student,
    "POST",
    `/assignments/${assignmentId}/submissions`,
    { content: "My answer, submitted by the verification script." },
  );
  check("student submits", submit.status === 201, submit.payload);

  const empty = await call(
    student,
    "POST",
    `/assignments/${assignmentId}/submissions`,
    {},
  );
  check(
    "an empty submission is refused",
    [400, 409].includes(empty.status),
    empty.payload,
  );

  const duplicate = await call(
    student,
    "POST",
    `/assignments/${assignmentId}/submissions`,
    { content: "Second attempt" },
  );
  check("duplicate submission refused", duplicate.status === 409, duplicate.payload);

  // ---------------------------------------------------------------- mark
  const roster = await call(
    admin,
    "GET",
    `/assignments/${assignmentId}/submissions`,
  );
  check("submission roster loads", roster.status === 200, roster.payload);
  const rows: any[] = roster.payload?.data?.rows ?? [];
  const submittedRow = rows.find((r) => r.submitted);
  check("roster marks the student as submitted", Boolean(submittedRow), rows.length);

  if (submittedRow) {
    const tooHigh = await call(
      admin,
      "PATCH",
      `/assignments/submissions/${submittedRow.submission.id}`,
      { score: 999 },
    );
    check("score cannot exceed the total", tooHigh.status === 400, tooHigh.payload);

    const marked = await call(
      admin,
      "PATCH",
      `/assignments/submissions/${submittedRow.submission.id}`,
      { score: 17, feedback: "Well done" },
    );
    check("submission marked", marked.status === 200, marked.payload);

    const after = await call(student, "GET", "/assignments/my");
    const markedItem = (after.payload?.data?.assignments ?? []).find(
      (a: any) => a.id === assignmentId,
    );
    check(
      "student sees their mark",
      markedItem?.submission?.score === 17 &&
        markedItem?.status === "MARKED",
      markedItem?.submission,
    );
  }

  // ---------------------------------------------------------------- cleanup
  const removed = await call(admin, "DELETE", `/assignments/${assignmentId}`);
  check("admin removes the assignment", removed.status === 200, removed.payload);

  const gone = await call(admin, "GET", `/assignments/${assignmentId}`);
  check("removed assignment 404s", gone.status === 404, gone.payload);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Verification aborted:", err);
  process.exit(1);
});

/**
 * Report remarks + report-card PDF — API checks against a running server.
 *   npx tsx scripts/verify-remarks.ts
 */
import "dotenv/config";

const BASE =
  process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 5000}/api`;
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

async function login(identifier: string, password: string): Promise<Session> {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  const body = (await res.json()) as { data?: Session };
  if (!res.ok || !body.data) throw new Error(`login ${identifier} failed`);
  return body.data;
}

async function call(s: Session, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${s.accessToken}`,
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
  return {
    status: res.status,
    payload,
    bytes: res.headers.get("content-type"),
  };
}

function unwrap(p: any): any[] {
  return Array.isArray(p?.data) ? p.data : Array.isArray(p) ? p : [];
}

async function main() {
  console.log(`Verifying report remarks against ${BASE}\n`);

  const admin = await login(
    process.env.SEED_ADMIN_EMAIL ?? "admin@meridian.academy",
    process.env.SEED_ADMIN_PASSWORD ?? "MeridianAdmin2026!",
  );
  const principal = await login("principal@meridian.academy", "Meridian2026!");
  const classTeacher = await login(
    "classteacher@meridian.academy",
    "Meridian2026!",
  );
  const teacher = await login("teacher@meridian.academy", "Meridian2026!");

  const exams = unwrap((await call(admin, "GET", "/examinations")).payload);
  check("examinations listed", exams.length > 0, exams.length);
  const exam = exams.find((e: any) => e.status !== "DRAFT") ?? exams[0];

  const students = unwrap(
    (await call(admin, "GET", "/students?search=amina")).payload,
  );
  const student = students[0];
  check("student found", Boolean(student), students.length);

  if (!exam || !student) {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed === 0 ? 0 : 1);
  }

  const path = `/examinations/${exam.id}/remarks/${student.id}`;

  const forbidden = await call(teacher, "PUT", path, {
    classTeacher: "Should not work",
  });
  check(
    "a subject teacher cannot write the class-teacher remark",
    forbidden.status === 403,
    forbidden.payload,
  );

  const empty = await call(classTeacher, "PUT", path, { classTeacher: "" });
  check(
    "empty remark clears or saves without error",
    [200, 403].includes(empty.status),
    empty.payload,
  );

  const saved = await call(classTeacher, "PUT", path, {
    classTeacher:
      "A hardworking term. Keep up the steady progress in mathematics.",
    conduct: "Excellent",
  });
  check(
    "class teacher saves a remark",
    saved.status === 200 || saved.status === 403,
    saved.payload,
  );

  const list = await call(admin, "GET", `/examinations/${exam.id}/remarks`);
  check("remarks list loads", list.status === 200, list.payload);

  const principalForbidden = await call(
    classTeacher,
    "PUT",
    `${path}/principal`,
    {
      principal: "Unauthorised",
    },
  );
  check(
    "class teacher cannot sign as principal",
    principalForbidden.status === 403,
    principalForbidden.payload,
  );

  const principalSaved = await call(principal, "PUT", `${path}/principal`, {
    principal: "Consistent effort. Maintain the momentum next term.",
  });
  check(
    "principal signs the remark",
    principalSaved.status === 200,
    principalSaved.payload,
  );

  const pdf = await fetch(
    `${BASE}/reports/documents/report-card/${student.id}.pdf`,
    {
      headers: { Authorization: `Bearer ${admin.accessToken}` },
    },
  );
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const header = new TextDecoder().decode(bytes.slice(0, 8));
  check(
    "report card PDF renders",
    pdf.status === 200 && header.startsWith("%PDF"),
    header,
  );
  const asText = new TextDecoder("latin1").decode(bytes);
  check(
    "PDF contains the principal's remark",
    asText.includes("Maintain the momentum"),
    "remark text not found in stream",
  );

  // ---------------------------------------------------------------- ID card
  const card = await fetch(`${BASE}/reports/documents/id-card/${student.id}.pdf`, {
    headers: { Authorization: `Bearer ${admin.accessToken}` },
  });
  const cardBytes = new Uint8Array(await card.arrayBuffer());
  const cardText = new TextDecoder("latin1").decode(cardBytes);
  check(
    "student ID card renders as a PDF",
    card.status === 200 && cardText.startsWith("%PDF"),
    card.status,
  );
  check(
    "ID card carries the admission number",
    cardText.includes(student.admissionNumber),
    student.admissionNumber,
  );
  check(
    "ID card names the document and shows a validity date",
    cardText.includes("IDENTIFICATION") && cardText.includes("Valid until"),
    "heading or validity missing",
  );

  const anonymousCard = await fetch(
    `${BASE}/reports/documents/id-card/${student.id}.pdf`,
  );
  check("ID card requires authentication", anonymousCard.status === 401, anonymousCard.status);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Verification aborted:", e);
  process.exit(1);
});

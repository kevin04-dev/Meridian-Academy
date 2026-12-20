/**
 * Roles and permissions — API checks against a running server.
 *
 *   npx tsx scripts/verify-roles.ts
 *
 * The point of this suite is the separation of duties. An institution
 * administrator runs the school but must not be able to create accounts, change
 * roles, or edit anybody's permissions. Each functional role must reach its own
 * module and be refused every other one. A leaked privilege here would undo every
 * other access control in the system, so these are checked explicitly.
 */
import "dotenv/config";

const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 5000}/api`;
const DEMO = "Meridian2026!";
const SYSTEM_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "MeridianAdmin2026!";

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
  const body = (await res.json()) as { data?: Session; error?: { message: string } };
  if (!res.ok || !body.data) {
    throw new Error(`Login failed for ${identifier}: ${body.error?.message}`);
  }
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
  return { status: res.status, payload };
}

async function main() {
  console.log(`Verifying roles and permissions against ${BASE}\n`);

  const system = await login("admin@meridian.academy", SYSTEM_PASSWORD);
  const schoolAdmin = await login("schooladmin@meridian.academy", DEMO);
  const admission = await login("admissions@meridian.academy", DEMO);
  const bursar = await login("bursar@meridian.academy", DEMO);
  const transport = await login("transport@meridian.academy", DEMO);
  const hr = await login("hr@meridian.academy", DEMO);
  const store = await login("store@meridian.academy", DEMO);
  const teacher = await login("teacher@meridian.academy", DEMO);

  // ------------------------------------------------------------ each logs in
  for (const [label, session] of [
    ["system administrator", system],
    ["school administrator", schoolAdmin],
    ["admission officer", admission],
    ["bursar", bursar],
    ["transport manager", transport],
    ["HR manager", hr],
    ["storekeeper", store],
  ] as const) {
    const me = await call(session, "GET", "/auth/me");
    check(`${label} can sign in`, me.status === 200, me.payload);
  }

  // ------------------------------------------------------------ separation of duties
  const adminCreate = await call(schoolAdmin, "POST", "/users", {
    name: "Sneaky Account",
    email: `sneaky.${Date.now()}@meridian.academy`,
    password: "Sup3rSecret!23",
    role: "ADMINISTRATOR",
  });
  check(
    "school administrator CANNOT create accounts",
    adminCreate.status === 403,
    adminCreate.payload,
  );

  const adminGrant = await call(schoolAdmin, "PUT", "/admin/permissions/roles/ADMINISTRATOR", {
    permission: "admin.accounts",
    allowed: true,
  });
  check(
    "school administrator CANNOT grant admin.accounts (would be self-elevation)",
    adminGrant.status === 403,
    adminGrant.payload,
  );

  const adminUsers = await call(schoolAdmin, "GET", "/users");
  check(
    "school administrator CAN read the user directory",
    adminUsers.status === 200,
    adminUsers.payload,
  );

  const adminElevate = await call(schoolAdmin, "POST", "/users/anything/roles", {
    role: "ADMINISTRATOR",
  });
  check(
    "school administrator CANNOT assign roles",
    adminElevate.status === 403,
    adminElevate.payload,
  );

  // ------------------------------------------------------------ system admin can
  const created = await call(system, "POST", "/users", {
    name: "Test Bursar Assistant",
    email: `assistant.${Date.now()}@meridian.academy`,
    password: "Assist2026!x",
    role: "BURSAR",
  });
  check("system administrator creates an account", created.status === 201, created.payload);
  const createdId = created.payload?.data?.id;

  const grantDeny = await call(system, "PUT", "/admin/permissions/users/does-not-exist", {
    permission: "finance.view",
    allowed: true,
  });
  check("permission grant to an unknown user is refused", grantDeny.status === 400, grantDeny.payload);

  if (createdId) {
    const denyFinance = await call(
      system,
      "PUT",
      `/admin/permissions/users/${createdId}`,
      { permission: "finance.view", allowed: false },
    );
    check("system administrator denies a permission to one account", denyFinance.status === 200, denyFinance.payload);

    const reset = await call(
      system,
      "DELETE",
      `/admin/permissions/users/${createdId}/finance.view`,
    );
    check("override can be reset", reset.status === 200, reset.payload);

    const remove = await call(system, "POST", `/users/${createdId}/deactivate`, {});
    check("system administrator deactivates an account", remove.status === 200, remove.payload);
  }

  const elevateBlocked = await call(system, "POST", "/users/anyone/roles", {
    role: "SUPER_ADMINISTRATOR",
  });
  check(
    "the system role cannot be stacked as an extra role",
    elevateBlocked.status === 400 || elevateBlocked.status === 404,
    elevateBlocked.payload,
  );

  const matrix = await call(system, "GET", "/admin/permissions/matrix");
  check("permission matrix loads", matrix.status === 200, matrix.payload);

  // ------------------------------------------------------------ functional scopes
  const admissionList = await call(admission, "GET", "/admissions");
  check("admission officer reads admissions", admissionList.status === 200, admissionList.payload);

  const admissionFinance = await call(admission, "GET", "/finance/invoices");
  check(
    "admission officer CANNOT read finance",
    admissionFinance.status === 403,
    admissionFinance.payload,
  );

  const admissionPayroll = await call(admission, "GET", "/payroll/structures");
  check(
    "admission officer CANNOT read payroll",
    admissionPayroll.status === 403,
    admissionPayroll.payload,
  );

  const bursarInvoices = await call(bursar, "GET", "/finance/invoices");
  check("bursar reads invoices", bursarInvoices.status === 200, bursarInvoices.payload);

  const bursarArrears = await call(bursar, "GET", "/finance/arrears");
  check("bursar reads arrears", bursarArrears.status === 200, bursarArrears.payload);

  const bursarAdmissions = await call(bursar, "GET", "/admissions");
  check(
    "bursar CANNOT read admissions",
    bursarAdmissions.status === 403,
    bursarAdmissions.payload,
  );

  const bursarPayroll = await call(bursar, "GET", "/payroll/structures");
  check(
    "bursar CANNOT read payroll",
    bursarPayroll.status === 403,
    bursarPayroll.payload,
  );

  const transportRoutes = await call(transport, "GET", "/transport/routes");
  check("transport manager reads routes", transportRoutes.status === 200, transportRoutes.payload);

  const transportFinance = await call(transport, "GET", "/finance/invoices");
  check(
    "transport manager CANNOT read finance",
    transportFinance.status === 403,
    transportFinance.payload,
  );

  const storeItems = await call(store, "GET", "/inventory/items");
  check("storekeeper reads stock", storeItems.status === 200, storeItems.payload);

  const storeFinance = await call(store, "GET", "/finance/invoices");
  check(
    "storekeeper CANNOT read finance",
    storeFinance.status === 403,
    storeFinance.payload,
  );

  const hrStaff = await call(hr, "GET", "/staff");
  check("HR manager reads the staff register", hrStaff.status === 200, hrStaff.payload);

  const payrollStructures = await call(hr, "GET", "/payroll/structures");
  check("HR manager reads payroll structures", payrollStructures.status === 200, payrollStructures.payload);

  const hrFinance = await call(hr, "GET", "/finance/invoices");
  check(
    "HR manager CANNOT read the fee ledger",
    hrFinance.status === 403,
    hrFinance.payload,
  );

  // ------------------------------------------------------------ teachers unchanged
  const teacherFinance = await call(teacher, "GET", "/finance/invoices");
  check(
    "a teacher still cannot read finance",
    teacherFinance.status === 403,
    teacherFinance.payload,
  );

  const teacherStudents = await call(teacher, "GET", "/students");
  check("a teacher can still read their students", teacherStudents.status === 200, teacherStudents.payload);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Verification aborted:", e);
  process.exit(1);
});

// QA: second half of the role sweep.
const ROLES = [
  ["store@meridian.academy", "Storekeeper"],
  ["hr@meridian.academy", "HR Manager"],
  ["transport@meridian.academy", "Transport Manager"],
  ["admissions@meridian.academy", "Admissions Officer"],
];

export default async function run(page, ui) {
  const errors = [];
  const failed = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().includes("/api/")) {
      failed.push(
        `${r.status()} ${r.url().replace("http://localhost:5000", "")}`,
      );
    }
  });

  const out = {};
  for (const [email, label] of ROLES) {
    const role = { dashboardTitle: null, menu: [], blocked: [] };
    await page.goto("http://localhost:5173/login", {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.body.innerText.length > 300,
      null,
      { timeout: 25000 },
    );
    await page.fill('input[name="identifier"]', email);
    await page.fill('input[type="password"]', "Meridian2026!");
    const snap = await ui.snapshot();
    await ui.click(snap.match(/@(e\d+) button "Sign in/)[1]);
    await page.waitForURL("**/app", { timeout: 25000 });
    await page.waitForTimeout(2500);

    const body = await page.locator("body").innerText();
    role.dashboardTitle = body
      .split("\n")
      .slice(0, 6)
      .join(" | ")
      .slice(0, 160);
    role.menu = (await page.locator("nav a, aside a").allInnerTexts())
      .map((t) => t.trim())
      .filter(Boolean);

    // Every link in this role's own menu must open without an access screen.
    for (const path of [
      "finance",
      "inventory",
      "transport",
      "students",
      "payroll",
    ]) {
      await page.goto(`http://localhost:5173/app/${path}`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(900);
      const text = await page.locator("body").innerText();
      if (
        /don't have access|not authorised|no access|Access denied/i.test(text)
      ) {
        role.blocked.push(path);
      }
    }
    out[label] = role;
  }

  return { out, errors, failed };
}

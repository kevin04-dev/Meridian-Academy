// QA: two roles per run to stay under the terminal timeout.
const ROLES = JSON.parse(process.env.QA_ROLES || "[]");

export default async function run(page, ui) {
  const errors = [];
  const failed = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().includes("/api/")) {
      failed.push(`${r.status()} ${r.url().replace("http://localhost:5000", "")}`);
    }
  });

  const out = {};
  for (const [email, label] of ROLES) {
    const role = { menu: [], blocked: [], title: null };
    await page.goto("http://localhost:5173/login", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.body.innerText.length > 300, null, { timeout: 20000 });
    await page.fill('input[name="identifier"]', email);
    await page.fill('input[type="password"]', "Meridian2026!");
    const snap = await ui.snapshot();
    await ui.click(snap.match(/@(e\d+) button "Sign in/)[1]);
    await page.waitForURL("**/app", { timeout: 20000 });
    await page.waitForTimeout(2000);

    const body = await page.locator("body").innerText();
    role.title = body.split("\n").slice(0, 5).join(" | ").slice(0, 140);
    role.menu = (await page.locator("aside a").allInnerTexts())
      .map((t) => t.trim())
      .filter(Boolean);

    // The dashboard must not expose fee figures to a role that has no finance access.
    role.leaksFees = /Outstanding|Fees collected|Fee collections/i.test(body);

    for (const path of ["finance", "inventory", "transport", "students"]) {
      await page.goto(`http://localhost:5173/app/${path}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(700);
      const text = await page.locator("body").innerText();
      if (/don't have access|not authorised|no access|Access denied/i.test(text)) {
        role.blocked.push(path);
      }
    }
    out[label] = role;
  }

  return { out, errors, failed };
}

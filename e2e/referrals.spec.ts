import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Referrals end to end: add a person for a new role, paste the JD, draft with AI (the draft API is
// stubbed, so no model is called), mark the note as sent, then see the hold on Applications and the
// follow-up on Today. Local Supabase only (see playwright.config.ts and e2e/env.ts).

const { email, password } = JSON.parse(readFileSync(join(process.cwd(), "e2e", ".auth-user.json"), "utf8")) as {
  email: string;
  password: string;
};

async function login(page: Page) {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15_000 });
}

const STUB_DRAFTS = {
  drafts: {
    connection_note: "Hi Robin, I'm a CS student applying to the Data Platform Intern role at Example Corp. Would love to connect!",
    ask: "Hi Robin, I'm applying to the Data Platform Intern role (EX-123) at Example Corp. Would you be open to referring me?",
    follow_up: "Hi Robin, just following up on my note. No worries if you're busy.",
    thank_you: "Thank you so much for the referral, Robin. I really appreciate it.",
  },
  basedOn: [{ id: "f1", text: "Education: BS in Computer Science" }],
  warnings: [],
};

const localDate = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
};

test("signed-out access to /referrals redirects to /login", async ({ page }) => {
  await page.goto("/referrals");
  await expect(page).toHaveURL(/\/login/);
});

test("referrals: add person, draft with AI, mark sent, see the hold and the follow-up", async ({ page }) => {
  const suffix = Date.now().toString(36);
  const company = `Example Corp ${suffix}`;
  await login(page);

  // A resume to draft from (blank is enough: the draft API is stubbed).
  await page.goto("/resumes");
  await page.getByRole("button", { name: "New resume" }).click();
  await page.locator("#resume-template").selectOption("blank");
  await page.locator("#resume-name").fill(`Referral resume ${suffix}`);
  await page.getByRole("button", { name: "Create resume" }).click();
  await page.waitForURL(/\/resumes\/[0-9a-f-]+$/);

  // Add a person for a new role.
  await page.goto("/referrals");
  await page.getByRole("button", { name: "Add person" }).first().click();
  const add = page.getByRole("dialog");
  await add.locator("#ref-name").fill("Robin Example");
  await add.locator("#ref-company").fill(company);
  await add.locator("#ref-url").fill("https://www.linkedin.com/in/robin-example-e2e?trk=abc");
  // No existing Wishlist role, so the picker starts on "New role" with the company filled in.
  await expect(add.locator("#ref-new-company")).toHaveValue(company);
  await add.locator("#ref-new-title").fill("Data Platform Intern");
  await add.locator("#ref-new-jobref").fill("EX-123");
  await add.getByRole("button", { name: "Add person" }).click();
  await expect(add).toBeHidden();

  const row = page.getByRole("listitem").filter({ hasText: "Robin Example" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Write" }).click();

  // Compose: no JD yet, so paste it, then draft (stubbed).
  const composer = page.getByRole("dialog");
  await composer.locator("#ref-jd").fill("Example Corp is hiring a Data Platform Intern (EX-123) to build pipelines in Python.");
  await composer.getByRole("button", { name: "Save to this role" }).click();
  await page.route("**/api/referrals/draft", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STUB_DRAFTS) }),
  );
  await composer.getByRole("button", { name: "Draft with AI" }).click();
  const message = composer.getByLabel("Message", { exact: true });
  await expect(message).toHaveValue(STUB_DRAFTS.drafts.connection_note);
  await expect(composer.getByText("Based on")).toBeVisible();
  await expect(composer.getByRole("link", { name: "Open profile" })).toHaveAttribute("href", "https://www.linkedin.com/in/robin-example-e2e");

  await composer.getByRole("button", { name: "Mark as sent" }).click();
  await expect(composer).toBeHidden();
  await expect(row.getByRole("button", { name: "Accepted" })).toBeVisible();

  // Applications: the role is held for a referral.
  await page.goto("/dashboard");
  await expect(page.getByText("Waiting for referral · 1 asked").first()).toBeVisible();

  // Today: the connection counts toward the goal, and the follow-up shows up a week later.
  await page.goto("/today");
  await expect(page.getByRole("region").filter({ has: page.getByRole("heading", { name: "Daily goals" }) })).toContainText(/Connections\s*[1-9]/);
  await page.goto(`/today?date=${localDate(8)}`);
  const followUps = page.getByRole("region").filter({ has: page.getByRole("heading", { name: "Referral follow-ups" }) });
  await expect(followUps).toContainText("Robin Example");
  await expect(followUps.getByRole("link", { name: "Check: Robin Example" })).toHaveAttribute("href", /\/referrals\?compose=/);
});

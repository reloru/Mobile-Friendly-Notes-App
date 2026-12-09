// End-to-end smoke test in a real browser, against a running app.
// Usage: BASE_URL=http://127.0.0.1:8787 APP_PASSWORD=... node scripts/e2e.cjs [screenshot-dir]
// Uses the preinstalled Playwright and Chromium (not a project dependency).
const { chromium, devices } = require("playwright");
const path = require("path");

const BASE = process.env.BASE_URL || "http://127.0.0.1:8787";
const PASSWORD = process.env.APP_PASSWORD;
const SHOTS = process.argv[2];
const RUN = Date.now().toString(36);

if (!PASSWORD) {
  console.error("Set APP_PASSWORD");
  process.exit(2);
}

function check(condition, message) {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok - ${message}`);
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

async function signIn(page) {
  await page.goto(BASE);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Notes" }).waitFor();
}

async function newNote(page, typeLabel) {
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByRole("button", { name: typeLabel, exact: true }).click();
  await page.getByLabel("Title").waitFor();
}

async function runDevice(browser, name, contextOptions) {
  console.log(`# ${name}`);
  const context = await browser.newContext({ ...contextOptions, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    // The deliberate wrong-password attempt logs a 401; anything else is a real error.
    if (msg.type() === "error" && !msg.text().includes("status of 401")) errors.push(msg.text());
  });

  await page.goto(BASE);
  await page.getByLabel("Password").waitFor();
  await shot(page, `${name}-login`);
  await page.getByLabel("Password").fill("wrong-password-xyz");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Wrong password.").waitFor();
  check(true, "wrong password is rejected");

  await signIn(page);
  check(true, "signs in");
  await shot(page, `${name}-list-start`);

  const imageTitle = `Neon cat ${RUN} ${name}`;
  await newNote(page, "Image prompt");
  await page.getByLabel("Title").fill(imageTitle);
  await page.locator("#body").fill("a black cat on a rain-slicked roof, neon city behind, cinematic");
  await page.locator("#field-negative").fill("blurry, extra limbs");
  await page.getByRole("button", { name: "16:9" }).click();
  await page.locator("#tag-input").fill(`cats${RUN} `);
  await page.locator("#tag-input").press("Enter");
  await shot(page, `${name}-editor-image`);
  await page.getByRole("button", { name: "Copy all" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check(copied.includes("Negative prompt: blurry") && copied.includes("Aspect ratio: 16:9"), "copy all formats the prompt");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByText(imageTitle).waitFor();
  check(true, "image note shows in the list");

  const songTitle = `Rain song ${RUN} ${name}`;
  await newNote(page, "Song (Suno)");
  await page.getByLabel("Title").fill(songTitle);
  await page.locator("#body").fill("[Verse]\nNeon rain on an empty street\n\n[Chorus]\nWe run, we run");
  await page.locator("#field-style").fill("synthwave, female vocals, 100 bpm");
  check(await page.getByText("33 chars").isVisible(), "style counter counts characters");
  await shot(page, `${name}-editor-song`);
  await page.getByRole("button", { name: "Copy style of music" }).click();
  check((await page.evaluate(() => navigator.clipboard.readText())) === "synthwave, female vocals, 100 bpm", "copies a single field");
  await page.getByRole("button", { name: "Back" }).click();

  const card = page.locator("li.card", { hasText: songTitle });
  await card.getByRole("button", { name: "Copy lyrics" }).click();
  check((await page.evaluate(() => navigator.clipboard.readText())).startsWith("[Verse]"), "card copy button copies the lyrics");

  await page.getByPlaceholder("Search notes, or #tag").fill(`#cats${RUN}`);
  check((await page.locator("li.card").count()) >= 1 && (await page.getByText(songTitle).count()) === 0, "tag search filters the list");
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.getByRole("button", { name: "Song", exact: true }).click();
  check((await page.getByText(imageTitle).count()) === 0 && (await page.getByText(songTitle).count()) === 1, "type filter works");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await shot(page, `${name}-list-filled`);

  await page.getByText("Synced").waitFor({ timeout: 15000 });
  check(true, "sync badge reaches Synced");
  await page.reload();
  await page.getByText(songTitle).waitFor();
  check(true, "notes survive a reload");

  // Delete with undo.
  await page.getByText(imageTitle).click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByText(imageTitle).waitFor();
  check(true, "delete can be undone");

  check(errors.length === 0, `no console errors (${errors.join(" | ")})`);
  await context.close();
  return { imageTitle, songTitle };
}

(async () => {
  const browser = await chromium.launch();
  try {
    const phone = await runDevice(browser, "iphone", devices["iPhone 15 Pro"] ?? devices["iPhone 13"]);
    const desktop = await runDevice(browser, "desktop", { viewport: { width: 1280, height: 860 } });

    console.log("# second device sync");
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    await signIn(page);
    for (const title of [phone.imageTitle, phone.songTitle, desktop.songTitle]) {
      await page.getByText(title).waitFor({ timeout: 15000 });
    }
    check(true, "a fresh device receives notes from both others");
    await context.close();
  } finally {
    await browser.close();
  }
  console.log("all checks passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

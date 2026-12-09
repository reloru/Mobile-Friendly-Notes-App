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
  await page.getByRole("button", { name: "New note" }).waitFor();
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
  await page.locator("#body").click();
  await page.locator("#body").press("Control+End");
  await page.getByRole("button", { name: "[Bridge]" }).click();
  check((await page.locator("#body").inputValue()).endsWith("We run, we run\n\n[Bridge]\n"), "section button inserts [Bridge] on its own line");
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

  // Snippets: save one, then insert it into the image prompt.
  await newNote(page, "Snippet");
  const snippetText = `cinematic lighting, 35mm film grain ${RUN}${name}`;
  await page.locator("#body").fill(snippetText);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByText(imageTitle).click();
  await page.locator("#body").click();
  await page.locator("#body").press("Control+End");
  await page.getByRole("button", { name: "Insert snippet" }).first().click();
  await page.getByRole("dialog").getByText(snippetText).click();
  check(
    (await page.locator("#body").inputValue()) ===
      `a black cat on a rain-slicked roof, neon city behind, cinematic, ${snippetText}`,
    "snippet is inserted into the prompt with a comma",
  );

  if (process.env.RUN_AI) {
    await page.getByRole("button", { name: "AI assist" }).click();
    await page.getByRole("button", { name: /Improve prompt/ }).click();
    await page.getByRole("button", { name: "Save as variant" }).waitFor({ timeout: 60000 });
    const improved = await page.locator(".ai-text").innerText();
    check(improved.length > 40, `AI improves the prompt (${improved.slice(0, 60)}…)`);
    await shot(page, `${name}-ai-improve`);
    await page.getByRole("button", { name: "Save as variant" }).click();
    await page.getByText("Variant of").waitFor();
    check((await page.locator("#body").inputValue()) === improved, "AI result saved as a linked variant");
    await page.getByRole("button", { name: "AI assist" }).click();
    await page.getByRole("button", { name: /Suggest title/ }).click();
    await page.getByRole("button", { name: "Use both" }).waitFor({ timeout: 60000 });
    await page.getByRole("button", { name: "Use both" }).click();
    check((await page.getByLabel("Title").inputValue()).length > 0, "AI title and tags applied");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByText(imageTitle).waitFor();
    await page.getByText(imageTitle).click();
  }
  await page.getByRole("button", { name: "Back" }).click();

  // Transcript reader.
  const chatTitle = `Chat ${RUN} ${name}`;
  await newNote(page, "Chat transcript");
  await page.getByLabel("Title").fill(chatTitle);
  await page
    .locator("#body")
    .fill("You said:\nGive me three synthwave song titles\n\nChatGPT said:\n1. Neon Run\n2. Midnight Arcade\n3. Chrome Hearts\n\nYou said:\nShorter\n\nChatGPT said:\nNeon. Arcade. Chrome.");
  await page.getByRole("button", { name: "Read", exact: true }).click();
  await page.getByText("4 messages").waitFor();
  check((await page.locator(".turn-user").count()) === 2 && (await page.locator(".turn-assistant").count()) === 2, "transcript splits into speaker turns");
  await page.getByPlaceholder("Find in transcript").fill("arcade");
  await page.getByText("2 messages contain").waitFor();
  check(true, "find in transcript filters messages");
  await page.getByPlaceholder("Find in transcript").fill("");
  await shot(page, `${name}-transcript`);
  if (process.env.RUN_AI) {
    await page.getByRole("button", { name: "AI assist" }).click();
    await page.getByRole("button", { name: /Summarize/ }).click();
    await page.getByRole("button", { name: "Save as summary" }).waitFor({ timeout: 90000 });
    await page.getByRole("button", { name: "Save as summary" }).click();
    check((await page.locator("#field-summary").inputValue()).length > 20, "AI summary saved to the summary field");
  }
  await page.getByRole("button", { name: "Back" }).click();

  // Export and import.
  await page.getByRole("button", { name: "Settings" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download export" }).click(),
  ]);
  const exported = JSON.parse(require("fs").readFileSync(await download.path(), "utf8"));
  check(exported.notes.some((n) => n.title === songTitle), "export contains the notes");
  const importedTitle = `Imported ${RUN} ${name}`;
  await page.locator('input[type="file"]').setInputFiles({
    name: "import.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ notes: [{ id: `imp${RUN}${name}`, type: "text", title: importedTitle, body: "restored", createdAt: 1, updatedAt: 1 }] }),
    ),
  });
  await page.getByText("Import: 1 added").waitFor();
  check(true, "import adds notes from a file");
  await shot(page, `${name}-settings`);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByText(importedTitle).waitFor();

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
  return { imageTitle, songTitle, chatTitle, importedTitle };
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
    for (const title of [phone.imageTitle, phone.songTitle, phone.chatTitle, phone.importedTitle, desktop.songTitle]) {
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

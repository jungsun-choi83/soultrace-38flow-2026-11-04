// After next build, run node --env-file=.env.local e2e/artwork-archive.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const base = "http://127.0.0.1:3177";
const uuid = n => String(n).repeat(8) + "-1111-4111-8111-111111111111";
const server = spawn(process.execPath, ["--require", "./e2e/archive-fixture.cjs",
  "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3177"], {
  stdio: "inherit", env: { ...process.env, ARCHIVE_FIXTURE: "local-playwright",
    SUPABASE_SERVICE_ROLE_KEY: "fixture", SOUL_TRACE_FREE_TRIAL_PERSISTENCE_ENABLED: "true",
    SOUL_TRACE_FREE_TRIAL_SCHEMA_READY: "true" },
});
let browser, page;
try {
  browser = await chromium.launch();
  page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => console.error(error.message));
  page.on("response", response => { if (response.status() >= 400) console.warn(response.status(), new URL(response.url()).pathname); });
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
  const session = { access_token: "fixture", refresh_token: "fixture", expires_at: 2000000000, user: { id: uuid(9) } };
  await page.context().addCookies([{ url: base, name: "sb-" + host + "-auth-token", value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url") }]);
  const posts = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: session.user });
    if (url.origin !== base) return route.abort();
    if (url.pathname.startsWith("/api/") && route.request().method() === "POST") {
      posts.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    window.shared = [];
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => window.shared.push([files[0].type, files[0].size]);
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const link = name => page.getByRole("link", { name, exact: true });
  const checkTabs = async memorial => {
    const tabs = page.locator("nav.st-tabbar");
    assert.equal(await page.locator("nav.st-tabbar-memorial").count(), memorial ? 1 : 0);
    assert.equal(await tabs.locator("[aria-current=page]").count(), 1);
    const box = await tabs.boundingBox();
    assert.ok(box && Math.abs(box.y + box.height - 844) < 2, "bottom navigation stays visible");
  };
  const cards = page.locator("article");
  const count = async n => {
    await page.waitForFunction(n => document.querySelectorAll("article").length === n, n);
  };
  const download = async (locator, extension) => {
    const [file] = await Promise.all([page.waitForEvent("download"), locator.click()]);
    assert.ok(file.suggestedFilename().endsWith(extension));
    const bytes = readFileSync(await file.path());
    assert.ok(bytes.length > 10);
    return bytes;
  };
  const share = async (locator, type) => {
    const length = await page.evaluate(() => window.shared.length);
    await locator.click();
    await page.waitForFunction(length => window.shared.length > length, length);
    const [mime, size] = await page.evaluate(() => window.shared.at(-1));
    assert.equal(mime, type);
    assert.ok(size > 10);
  };
  await wait(1600);
  assert.equal(server.exitCode, null);
  const archive = base + "/my-polaroids?petId=";
  await page.goto(archive + uuid(1));
  await count(4);
  await checkTabs(false);
  if (process.env.ARCHIVE_SCREENSHOT) await page.screenshot({ path: "screen32-check.png" });
  assert.equal(await cards.locator("img").count(), 3);
  await page.waitForFunction(() => [...document.querySelectorAll("article img")].every(img => img.naturalWidth));
  await link("Letters").click();
  await count(1);
  await page.getByText("Read", { exact: true }).click();
  await page.locator("details[open] p").waitFor();
  assert.match((await download(button("Download"), ".txt")).toString(), /full letter/);
  await share(button("Share"), "text/plain");
  await button("Favorite").click();
  await link("Polaroids").click();
  await count(3);
  await button("Favorite").first().click();
  await link("Favorites").click();
  await count(2);
  await page.reload();
  await count(2);
  await link("All").click();
  await count(4);
  console.log("Filters, favorite persistence, letter reading, download and sharing passed");
  const card = n => cards.filter({ has: page.locator('a[href*="' + uuid(n) + '"]') });
  await download(card(4).getByRole("button", { name: "Download" }), ".png");
  await share(card(7).getByRole("button", { name: "Share" }), "image/png");
  await card(4).locator("a").first().click();
  const print = page.locator("canvas[data-ready=true]");
  await print.waitFor();
  await checkTabs(false);
  const url = page.url();
  await page.reload();
  await print.waitFor();
  await download(button("Download"), ".png");
  await share(button("Share"), "image/png");
  await page.goBack();
  await count(4);
  await page.goForward();
  await print.waitFor();
  await page.goto(url);
  await print.waitFor();
  console.log("New saved print, refresh, history, direct URL, PNG and file sharing passed");
  await page.goto(base + "/my/pets/" + uuid(1) + "/memories/polaroid%3A" + uuid(7));
  await print.waitFor();
  assert.match(await page.locator("figcaption").innerText(), /Maple, Spring picnic.*2026\.12\.07/);
  await download(button("Download"), ".png");
  await page.reload();
  await share(button("Share"), "image/png");
  await page.goto(archive + uuid(1));
  await card(5).locator("a").first().click();
  await print.waitFor();
  assert.match(await page.locator("figcaption").innerText(), /Maple, Halloween.*2026\.12\.05/);
  assert.equal(await page.getByText("Original caption", { exact: true }).count(), 0);
  await share(button("Share"), "image/png");
  await download(button("Download"), ".png");
  console.log("Legacy link and clean trial and historical PNG exports passed");
  // Monthly folders still use the Journey grid, with one entry for each saved print.
  await page.goto(base + "/memories?pet=" + uuid(1) + "&view=months&category=polaroid&month=2026-12");
  const monthly = page.locator('[data-testid="memory-category"] a[href*="artwork="]');
  await monthly.first().waitFor();
  assert.equal(await monthly.count(), 3);
  await monthly.filter({ has: page.locator('img[src*="/api/try/results/"]') }).first().click();
  await button("Download").waitFor();
  await page.goBack();
  await monthly.first().waitFor();
  await page.route("**/api/account-result/seasonal-polaroid?*", route => route.fulfill({ status: 404 }), { times: 1 });
  await page.goto(url);
  await page.getByRole("alert").first().waitFor();
  await page.getByRole("button", { name: /retry|try again/i }).click();
  await print.waitFor();
  console.log("Journey monthly grid, trial detail and image retry passed");
  await page.goto(archive + uuid(2));
  await count(1);
  await checkTabs(true);
  assert.equal(await card(6).count(), 1);
  await link("Favorites").click();
  await count(0);
  await page.goto(url.replace(uuid(1), uuid(2)));
  await page.getByRole("alert").first().waitFor();
  assert.equal(await print.count(), 0);
  await page.goto(archive + uuid(3));
  assert.equal(new URL(page.url()).pathname, "/my/pets");
  assert.deepEqual(posts, []);
  console.log("Memorial pet isolation, missing result, family denial and zero generation/save POSTs passed");
} catch (error) {
  if (page) console.error(page.url(), (await page.locator("body").innerText()).slice(0, 350));
  throw error;
} finally {
  await browser?.close();
  server.kill();
}

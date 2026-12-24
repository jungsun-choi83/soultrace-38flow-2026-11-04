import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";

const base = "http://127.0.0.1:" + (process.argv[2] || 3000);
const auth = process.argv.includes("--fixture-auth");
const petId = "11111111-1111-4111-8111-111111111111";
const pet = { petId, petName: "Maple", species: "dog", lifeStatus: process.argv.includes("--living") ? "living" : "memorial" };
const photo = "public/images/polaroid/themes/sunny-window-felt.jpg";
const bytes = fs.readFileSync(photo);
const browser = await chromium.launch();
const page = await browser.newPage({ locale: "en-US" });
page.setDefaultTimeout(20000);
page.on("pageerror", error => console.error(error.message));
let trial = 0, paid = 0, savePosts = 0;
try {
  if (auth) {
    // Only run against a local fixture server with /auth/v1/user stubbed.
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
    const session = { access_token: "fixture", refresh_token: "fixture", expires_at: 2000000000, user: { id: "fixture-owner" } };
    await page.context().addCookies([{ url: base, name: "sb-" + host + "-auth-token", value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url") }]);
  }
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = data => route.fulfill({ json: data });
    if (path === "/auth/v1/user") return json({ id: "fixture-owner", email: "fixture@example.org" });
    if (url.origin !== base) return route.abort();
    if (!path.startsWith("/api/")) return route.continue();
    if (path === "/api/try/polaroid") return json({ image: bytes.toString("base64"), resultId: "trial-" + ++trial, petId });
    if (path === "/api/my/pets") return json({ pets: [pet] });
    if (path === "/api/my/pets/" + petId) return json(pet);
    if (path === "/api/account-result/seasonal-polaroid" && route.request().method() === "POST") savePosts++;
    if (path === "/api/seasonal-polaroid") {
      assert.doesNotMatch(route.request().postDataBuffer().toString("latin1"), /name="(occasionQuestion[12]|personalDetail|callName|customCallName)"/);
      return json({ jobId: String(++paid).repeat(64), capability: "private-test", status: "queued", petId });
    }
    if (path === "/api/ai-generation/status") {
      const jobId = url.searchParams.get("jobId");
      assert.equal(route.request().headers()["x-soul-trace-seasonal-capability"], "private-test");
      return json({ jobId, status: "succeeded", result: { resultId: jobId, themeId: "gouache-story", saved: jobId[0] === "1", pet: { name: "Maple" },
        generation: { presentation: "composition-v1", occasionId: jobId[0] === "1" ? "sunny-window" : "autumn-walk", generatedAt: "2026-12-16T12:00:00Z" }, image: { accessToken: "token" } } });
    }
    if (path === "/api/seasonal-polaroid/image") return route.fulfill({ body: bytes, contentType: "image/jpeg" });
    return json({ entries: [], remaining: 2 });
  });
  const upload = async () => page.locator('input[type=file]').first().setInputFiles(photo);
  const artwork = page.locator('img[src^="data:image/jpeg"][alt^="Maple"]').first();
  if (auth) {
    await page.goto(base + "/try");
  } else {
    await page.goto(base);
    await page.locator('a[href="/try"]:visible').first().click();
    await page.waitForURL(base + "/try");
  }
  await page.getByRole("textbox").fill("Maple");
  await upload();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator("button[type=submit]").click();
  await artwork.waitFor();
  const trialUrl = page.url();
  assert.match(trialUrl, /result=/);
  await page.reload();
  await artwork.waitFor();
  assert.equal(await artwork.getAttribute("src"), "data:image/jpeg;base64," + bytes.toString("base64"));
  await page.goBack();
  await artwork.waitFor({ state: "hidden" });
  await page.goForward();
  await artwork.waitFor();
  await page.goto(base + "/try?result=missing");
  await page.getByText(/This Polaroid is unavailable/).waitFor();
  await page.goto(trialUrl);
  await artwork.waitFor();
  assert.equal(trial, 1);
  console.log("Trial refresh, history, missing and direct URL passed");
  if (!auth) {
    await page.goto(base + "/my/devices?pet=" + petId);
    await page.waitForURL(/\/auth\?/);
    await page.reload();
    assert.equal(new URL(page.url()).pathname, "/auth");
    console.log("Device auth redirect passed");
  }
  if (auth) {
    await page.goto(base + "/polaroid?petId=" + petId + "&branch=" + pet.lifeStatus);
    await page.waitForURL(/resumeDraft/);
    await page.reload();
    await page.getByText("Maple", { exact: false }).first().waitFor();
    await upload();
    await page.locator("main button").last().click();
    await page.locator("button").filter({ hasText: "✦" }).last().click();
    const print = page.locator("canvas[data-composition-print][data-ready]");
    const memory = async n => {
      await page.locator("figcaption").filter({ hasText: n === 1 ? /Maple, Sunny/i : /Maple, Autumn/i }).waitFor({ state: "attached" });
      await print.waitFor();
      assert.equal(await page.getByText("Saved to My Memories").count(), n === 1 ? 1 : 0);
      assert.equal(await page.locator("nav.st-tabbar a[aria-current=page]").count(), 1);
      assert.equal(await page.locator("nav.st-tabbar-memorial").count(), pet.lifeStatus === "memorial" ? 1 : 0);
    };
    await memory(1);
    const first = page.url();
    assert.ok(!first.includes("private-test"));
    const png = await print.evaluate(canvas => canvas.toDataURL());
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    assert.equal(fs.readFileSync(await (await download).path()).toString("base64"), png.split(",")[1]);
    await page.evaluate(() => {
      navigator.canShare = () => true;
      navigator.share = async ({ files }) => {
        const reader = new FileReader();
        reader.onload = () => { window.sharedPrint = reader.result; };
        reader.readAsDataURL(files[0]);
      };
    });
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await page.waitForFunction(() => window.sharedPrint);
    assert.equal(await page.evaluate(() => window.sharedPrint), png);
    await page.getByRole("link", { name: "View Archive" }).waitFor();
    await page.getByRole("button", { name: "Create Another" }).click();
    await page.locator("button").filter({ hasText: "✦" }).last().click();
    await memory(2);
    const second = page.url();
    assert.notEqual(first, second);
    await page.goBack();
    await page.locator("button").filter({ hasText: "✦" }).last().waitFor();
    await page.goBack();
    await memory(1);
    await page.goForward();
    await page.locator("button").filter({ hasText: "✦" }).last().waitFor();
    await page.goForward();
    await memory(2);
    await page.reload();
    await memory(2);
    await page.goto(first);
    await memory(1);
    await page.goto(first.replace(petId, "22222222-2222-4222-8222-222222222222"));
    await page.getByText(/This Polaroid is unavailable/).waitFor();
    await page.goto(first.replace(/result=[a-f0-9]+/, "result=missing"));
    await page.getByText(/This Polaroid is unavailable/).waitFor();
    assert.equal(paid, 2);
    assert.equal(savePosts, 0);
    console.log("Authenticated picker, two generations, refresh, history, missing and direct URL passed");
  }
} catch (error) {
  console.error(page.url(), (await page.locator("body").innerText()).slice(0, 480));
  throw error;
} finally {
  await browser.close();
}

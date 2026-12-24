import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import en from "../locales/en.json" with { type: "json" };
import ko from "../locales/ko.json" with { type: "json" };

const page = readFileSync("app/page.tsx", "utf8");
const alias = readFileSync("app/welcome/page.tsx", "utf8");
const choosePage = readFileSync("app/choose/page.tsx", "utf8");
const experience = readFileSync("components/welcome-experience.tsx", "utf8");
const flow = readFileSync("components/soul-trace-flow.tsx", "utf8");

test("welcome experience is the cream paper guest start screen", () => {
  for (const token of ["EternalBeamLogo", "choiceHref", "/create", "/dashboard"]) {
    assert.match(experience, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(experience, /welcomeGuestLetter|welcomeLetter|welcomeHint|welcomeSubtitle/);
  assert.doesNotMatch(experience, /Kickstarter|KICKSTARTER|HomepageHeader|KickstarterPromo/);
});

test("homepage uses the existing locale system with complete English and Korean copy", () => {
  assert.deepEqual(Object.keys(en.homepage), Object.keys(ko.homepage));
  assert.match(experience, /useLocale/);
  assert.doesNotMatch(experience, /LanguageProvider|LanguageSwitch|useLanguage/);
});

test("homepage and letter result do not show Kickstarter", () => {
  assert.doesNotMatch(experience, /Kickstarter|KICKSTARTER/);
  assert.doesNotMatch(page, /Kickstarter|KICKSTARTER/);
  assert.doesNotMatch(flow, /Kickstarter|KICKSTARTER|kickstarter-promo/);
});

test("landing opens directly on the free polaroid start, and the archive choice stays available", () => {
  const choice = readFileSync("components/entry-choice.tsx", "utf8");
  const start = readFileSync("components/free-trial-start.tsx", "utf8");
  assert.doesNotMatch(page, /HomeEntry/);
  assert.match(page, /<FreeTrialStart \/>/);
  assert.match(start, /반려동물의 마음을/);
  assert.match(start, /평생의 기억으로 남기세요/);
  assert.match(start, /Your Pet's Eternal Presence/);
  assert.match(start, /이미 계정이 있어요 · 로그인/);
  assert.match(start, /소개 건너뛰기/);
  assert.doesNotMatch(start, /영구|평생 보관|permanently preserved/i);
  assert.match(start, /href="\/try"/);
  assert.match(choice, /entryHomePath\("living"/);
  assert.match(choice, /entryHomePath\("memorial"/);
  assert.match(choice, /testId="living-choice"/);
  assert.match(choice, /testId="memorial-choice"/);
  assert.match(choice, /data-testid=\{testId\}/);
  assert.match(choice, /grid-cols-2/);
  assert.match(choice, /object-cover object-\[center_32%\]/);
  assert.match(choice, /오늘을 기록하고, 새 추억을 만들어요/);
  assert.match(choice, /소중했던 순간을 오래 간직해요/);
  assert.doesNotMatch(choice, /StoryTabbar|grid-cols-1|flex-col gap-4/);
  assert.match(readFileSync("lib/entry-branch.ts", "utf8"), /\/dashboard\/living/);
  assert.match(readFileSync("lib/entry-branch.ts", "utf8"), /\/dashboard\/memorial/);
  assert.doesNotMatch(page, /redirect\("\/splash"\)|href="\/splash"/);
});

test("root partner routing and the welcome alias remain intact", () => {
  assert.match(page, /FreeTrialStart/);
  assert.doesNotMatch(page, /HomeEntry/);
  assert.match(page, /resolvePartnerCode/);
  assert.match(page, /PartnerEntryRedirect/);
  assert.match(page, /PartnerEntryFallback/);
  assert.match(choosePage, /export default async function ModeChoicePage/);
  assert.match(choosePage, /resolvePartnerCode/);
  assert.match(choosePage, /partnerEntryDestination/);
  assert.match(choosePage, /parseServiceChannel/);
  assert.match(alias, /redirect\(hrefWithSearchParams\("\/", await searchParams\)\)/);
});

test("homepage still lives at / and is not replaced by splash", () => {
  assert.doesNotMatch(page, /HomeEntry/);
  assert.match(page, /<FreeTrialStart \/>/);
  assert.doesNotMatch(page, /redirect\("\/splash"\)|href="\/splash"/);
});

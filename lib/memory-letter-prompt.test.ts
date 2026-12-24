import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseMemoryLetter } from "./memory-letter.ts";
import {
  buildMemoryLetterPrompt,
  finishMemoryLetter,
  planMemoryLetter,
  withoutSignature,
  type MemoryLetterPromptInput,
} from "./memory-letter-prompt.ts";

const route = readFileSync("app/api/generate-letter/route.ts", "utf8");
const client = readFileSync("components/use-memory-letter.ts", "utf8");
const server = readFileSync("lib/memory-letter-server.ts", "utf8");

const profile = {
  species: "dog",
  personality: "Patient",
  favorites: "carrot ends",
  walking: "The canal steps",
  behaviors: "Leaned on the cook",
  stories: "Howled at the trumpet",
};
const glove = { title: "The lost glove", story: "Moss carried it home.", place: "Beacon Hill", photoCount: 0 };
const base: MemoryLetterPromptInput = {
  locale: "en", mode: "memorial", tone: "warm", petName: "Moss", profile, memories: [], turn: 0, today: "2026-12-24",
};
const locales = ["en", "ko"] as const;
const modes = ["living", "memorial"] as const;
const tones = ["calm", "warm", "bright"] as const;

test("every language, status and tone has its own prompt with a fixed speaker and reader", () => {
  const seen = new Set<string>();
  for (const locale of locales) for (const mode of modes) for (const tone of tones) {
    const { system } = buildMemoryLetterPrompt({ ...base, locale, mode, tone });
    assert.match(system, locale === "en" ? /Writer: Moss\. "I" always means Moss/ : /쓰는 이: Moss/);
    assert.match(system, locale === "en" ? /Reader: the person who share[sd] a home with Moss/ : /읽는 이: Moss/);
    assert.match(system, mode === "living"
      ? (locale === "en" ? /is alive and at home/ : /곁에 살아 있어/)
      : (locale === "en" ? /has died/ : /세상을 떠났어/));
    seen.add(system);
  }
  assert.equal(seen.size, 12);
});

test("complete, partial and empty profiles get a matching length and never a checklist", () => {
  const complete = buildMemoryLetterPrompt({ ...base, memories: [glove] });
  const partial = buildMemoryLetterPrompt({ ...base, profile: { personality: "Patient", favorites: "carrot ends", walking: "The canal steps" } });
  const empty = buildMemoryLetterPrompt({ ...base, profile: {} });
  assert.deepEqual([complete.plan.tier, partial.plan.tier, empty.plan.tier], ["full", "some", "empty"]);
  assert.match(complete.user, /Focus - A memory the reader chose: The lost glove/);
  // One focus and at most one background detail reach the model.
  assert.equal(complete.user.match(/^(Focus|Background)/gm)?.length, 2);
  assert.match(partial.user, /Focus - Favourite places and walks: The canal steps/);
  assert.match(empty.user, /Focus: simply what it feels like to belong/);
  assert.doesNotMatch(empty.user, /undefined|null|Background|Personality/);
  assert.match(empty.system, /Never say that something is unknown, forgotten or missing/);
});

test("a rewrite moves the focus but keeps to the memories the owner selected", () => {
  const focus = (input: Partial<MemoryLetterPromptInput>) => planMemoryLetter({ ...base, ...input }).focus?.text;
  assert.notEqual(focus({ turn: 0 }), focus({ turn: 1 }));
  const second = { title: "Snow", photoCount: 0 };
  assert.match(focus({ memories: [glove, second], turn: 0 })!, /glove/);
  assert.equal(focus({ memories: [glove, second], turn: 1 }), "Snow");
  assert.match(focus({ memories: [glove], turn: 3 })!, /glove/);
});

test("only photos of the memories in this letter are sent", () => {
  const memories = [{ title: "One", photoCount: 2 }, { title: "Two", photoCount: 1 }, { title: "Three", photoCount: 2 }];
  assert.deepEqual(planMemoryLetter({ ...base, memories }).photoIndexes, [0, 1, 2]);
  assert.deepEqual(planMemoryLetter({ ...base, memories: [{ photoCount: 1 }] }).photoIndexes, [0]);
  assert.match(buildMemoryLetterPrompt({ ...base, memories: [{ photoCount: 1 }] }).system, /plainly visible/);
  assert.doesNotMatch(buildMemoryLetterPrompt(base).system, /attached photos/);
});

test("a living letter may mark an occasion, a memorial letter answers only the feeling", () => {
  const message = "It has been one year today.";
  const system = (mode: "living" | "memorial") => buildMemoryLetterPrompt({ ...base, mode, message }).system;
  assert.match(system("living"), /mention that once/);
  assert.match(system("memorial"), /leave the date out and answer only the feeling/);
});

test("only a memorial seasonal letter is told the season", () => {
  assert.match(buildMemoryLetterPrompt({ ...base, tone: "calm" }).user, /Time of year: winter/);
  assert.match(buildMemoryLetterPrompt({ ...base, tone: "calm", today: "2026-03-02" }).user, /Time of year: spring/);
  assert.doesNotMatch(buildMemoryLetterPrompt(base).user, /Time of year/);
  assert.doesNotMatch(buildMemoryLetterPrompt({ ...base, mode: "living", tone: "calm" }).user, /Time of year/);
});

test("Korean particles follow the last sound of the name", () => {
  const system = (petName: string) => buildMemoryLetterPrompt({ ...base, locale: "ko", petName }).system;
  assert.match(system("구름"), /구름은 세상을 떠났어/);
  assert.match(system("미소"), /미소는 세상을 떠났어/);
});

test("the pet's name is not repeated above the printed signature", () => {
  assert.equal(withoutSignature("I loved you.\n\nLove, Moss", "Moss"), "I loved you.");
  assert.equal(withoutSignature("I loved you.\n\n— Moss", "Moss"), "I loved you.");
  assert.equal(withoutSignature("많이 사랑했어.\n\n구름이가", "구름"), "많이 사랑했어.");
  assert.equal(withoutSignature("You called me Moss.", "Moss"), "You called me Moss.");
  const plan = planMemoryLetter(base);
  const finish = (endings: unknown) => finishMemoryLetter("I loved you.", endings, { locale: "en", petName: "Moss", turn: 0, plan }).endingPhrase;
  assert.equal(finish(["Love always from Moss", "We walked well together."]), "We walked well together.");
  assert.equal(finish(["Love always from Moss"]), "");
  assert.equal(finish(undefined), "");
});

test("a fresh closing line wins over a stock line, a repeated line or a repeated detail", () => {
  const plan = planMemoryLetter({ ...base, memories: [glove] });
  const finish = (endings: string[], turn = 0) =>
    finishMemoryLetter("I was proud of us.", endings, { locale: "en", petName: "Moss", turn, plan }).endingPhrase;
  assert.equal(finish(["You were my safest place.", "I was proud of us.", "That glove was mine.", "Clumsy, but entirely yours."]), "Clumsy, but entirely yours.");
  assert.equal(finish(["You were my safest place."]), "You were my safest place.");
  assert.notEqual(finish(["Clumsy, but entirely yours.", "What a pair we made."]), finish(["Clumsy, but entirely yours.", "What a pair we made."], 1));
});

test("the attempt and turn survive parsing, and older requests stay unchanged", () => {
  const request = {
    version: 2, petId: "11111111-1111-4111-8111-111111111111", locale: "ko", mode: "living", tone: "warm", privacyConsent: true,
  };
  const attemptId = "22222222-2222-4222-8222-222222222222";
  const parsed = parseMemoryLetter({ ...request, attemptId, turn: 2 });
  assert.equal(parsed?.attemptId, attemptId);
  assert.equal(parsed?.turn, 2);
  assert.deepEqual(parseMemoryLetter(JSON.parse(JSON.stringify(parsed))), parsed);
  assert.doesNotMatch(JSON.stringify(parseMemoryLetter(request)), /attemptId|turn/);
  assert.equal(parseMemoryLetter({ ...request, attemptId: "x" }), null);
  for (const turn of [-1, 1.5, 1000, "1"]) assert.equal(parseMemoryLetter({ ...request, turn }), null);
});

test("a new attempt starts only after a letter has arrived", () => {
  const finished = client.slice(client.indexOf("const showResult"), client.indexOf("useEffect(() => {"));
  assert.match(finished, /attempt\.current = \{ turn: \(attempt\.current\.turn \+ 1\) % 1000 \}/);
  assert.match(client, /attempt\.current\.id \?\?=/);
  assert.match(client, /attemptId: attempt\.current\.id, turn: attempt\.current\.turn/);
  assert.match(client, /response\.status === 429[\s\S]*?setStatus\("limited"\)/);
});

test("a request without an attempt is told apart by the latest saved letter, before it is hashed", () => {
  const fallback = route.indexOf("memory.attemptId ??= latestLetters?.[0]?.letter_id");
  assert.ok(fallback > 0);
  assert.match(route, /if \(memory && !workerAuthorized\) memory\.attemptId \?\?=/);
  assert.ok(fallback < route.indexOf("const queueInput = memory ? {"));
  assert.ok(fallback < route.indexOf("await acquireAiGeneration({"));
});

test("memory letters use their own prompt and leave the questionnaire prompt alone", () => {
  assert.match(route, /content: memoryPrompt \? memoryPrompt\.system : \[/);
  assert.match(route, /letterRoleAndStyle\(locale, petProfile!, letterName, mode\)/);
  assert.match(route, /const tonePromptBlock = memory \? "" : buildTonePromptBlock\(/);
  assert.doesNotMatch(server, /letter-voice|conversationalLetterVoiceRules/);
});

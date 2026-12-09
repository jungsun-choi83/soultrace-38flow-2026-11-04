import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { collarContactStorageKey, COLLAR_CONTACT_MAX_LENGTH, validateCollarContactPhone } from "./collar-contact.ts";

test("contact storage is scoped to both the owner and pet", () => {
  assert.equal(collarContactStorageKey(null, "pet-a"), null);
  assert.equal(collarContactStorageKey("owner-a", null), null);
  assert.notEqual(collarContactStorageKey("owner-a", "pet-a"), collarContactStorageKey("owner-a", "pet-b"));
  assert.notEqual(collarContactStorageKey("owner-a", "pet-a"), collarContactStorageKey("owner-b", "pet-a"));
});

test("contact phone validation accepts optional international numbers and rejects malformed values", () => {
  assert.equal(validateCollarContactPhone(""), null);
  assert.equal(validateCollarContactPhone("   "), null);
  assert.equal(validateCollarContactPhone("010-1234-5678"), null);
  assert.equal(validateCollarContactPhone("+1 (555) 123-4567"), null);
  assert.equal(validateCollarContactPhone("call me"), "invalid");
  assert.equal(validateCollarContactPhone("1234"), "invalid");
  assert.equal(validateCollarContactPhone("1".repeat(COLLAR_CONTACT_MAX_LENGTH + 1)), "too_long");
});

test("Lost-pet contact opens a pet-scoped screen and remains owner-only", () => {
  const studio = readFileSync("components/collar-studio.tsx", "utf8");
  const routePet = readFileSync("lib/collar-route-pet.ts", "utf8");
  const contactRoute = readFileSync("app/my/collar/contact/page.tsx", "utf8");
  assert.match(studio, /const contactHref = withPet\(PATHS\.contact, petId\)/);
  assert.match(studio, /<HubTile href=\{contactHref\} title=\{t\.contactTile\}/);
  assert.match(studio, /step === "contact" \? \([\s\S]*?<CollarContactPanel/);
  assert.match(contactRoute, /collarStudioPet\(await searchParams\)/);
  assert.match(contactRoute, /CollarStudioRoute step="contact" pet=\{pet\}/);
  assert.match(studio, /collarContactStorageKey\(ownerUserId, petId\)/);
  assert.match(studio, /contactPreview\s+contactPhone=\{phone\.trim\(\)\}/);
  assert.match(studio, /window\.localStorage\.removeItem\(storageKey\)/);
  const phoneInput = studio.slice(studio.indexOf('<input\n              id="collar-contact-phone"'), studio.indexOf("{error ? <p role=\"alert\"", studio.indexOf('<input\n              id="collar-contact-phone"')));
  assert.doesNotMatch(phoneInput, /placeholder=/, "the phone field has no placeholder text");
  assert.match(studio, /absolute inset-x-7 top-\[45%\] -translate-y-1\/2/, "the name and number sit slightly above center in the preview");
  assert.doesNotMatch(studio, /Anyone who finds your pet|반려동물을 발견한 사람이 이 번호/);
  assert.doesNotMatch(studio, /This contact is saved in this browser|연락처는 이 브라우저에 계정/);
  assert.doesNotMatch(studio, /phonePlaceholder|For example, \+1|예: 010-1234/);
  assert.doesNotMatch(studio, /collar-contact-privacy|collar-contact-hint|copy\.optionalHint|copy\.localOnly|copy\.privacy|copy\.previewHint/);
  assert.match(routePet, /if \(!supabase \|\| !user\)/);
  assert.match(routePet, /ownerUserId: null/);
  assert.match(routePet, /ownerUserId: user\.id/);
  assert.doesNotMatch(studio, /<HubTile href="#collar-contact"/);
  assert.doesNotMatch(studio, /id="collar-contact" className="st-card[^>]*>\{t\.unavailable\}/);
});

import assert from "node:assert/strict";
import test from "node:test";

import { fakeRequest, loadApp, renderHtml } from "./test-support/app-harness.mjs";

const pets = [
  { petId: "a", petName: "Bori", lifeStatus: "living", avatarUrl: "/bori.jpg", access: "owner" },
  { petId: "b", petName: "Mandu", lifeStatus: "memorial", avatarUrl: null, access: "family" },
];

for (const lang of ["ko", "en"] as const) {
  test(`the switcher lists every pet, marks the active one and links to management (${lang})`, () => {
    fakeRequest({ lang });
    const { PetSwitcherSheet } = loadApp("components/pet-switcher-sheet.tsx");
    const html: string = renderHtml(PetSwitcherSheet, {
      pets, selectedPetId: "a", statusLabels: { living: "LIVING", memorial: "MEMORIAL", unspecified: "UNSET" },
      manageLabel: "MANAGE", manageHref: "/my/pets?pet=a&manage=1", hrefFor: (pet: { petId: string }) => `/create?pet=${pet.petId}`, onClose() {},
    });
    const rows = html.match(/<li[\s\S]*?<\/li>/g) ?? [];
    assert.equal(rows.length, 2);
    assert.match(rows[0], /src="\/bori\.jpg"/);
    assert.match(rows[0], /Bori[\s\S]*LIVING/);
    assert.match(rows[0], /aria-current="true"/);
    assert.match(rows[1], /href="\/create\?pet=b"/);
    assert.match(rows[1], lang === "ko" ? /Mandu[\s\S]*MEMORIAL[\s\S]*가족 공유/ : /Mandu[\s\S]*MEMORIAL[\s\S]*Shared/);
    assert.doesNotMatch(rows[1], /aria-current/);
    assert.match(html, /href="\/my\/pets\?pet=a&amp;manage=1"[^>]*>MANAGE/);
    assert.doesNotMatch(html, /\/edit|수정|>Edit/, "editing lives in Manage pets");
    assert.match(html, lang === "ko" ? /아이 전환/ : /Switch pet/);
  });
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ensureClaimedPhotoLinks } from "./claimed-photo-links.ts";

test("photo transfer retries after an incomplete write without duplicating reserved archive records", async () => {
  const entryIds = new Set<string>();
  const assets = new Map<string, { assetId: string; path: string }>();
  const reservedEntryId = "entry-reserved-for-guest-photo";
  const reservedPath = `owner/pet/pet-first/${reservedEntryId}/${reservedEntryId}.jpg`;
  let failFirstAssetWrite = true;
  const calls: string[] = [];

  async function transfer() {
    return ensureClaimedPhotoLinks({
      upsertEntry: async () => {
        calls.push("entry");
        entryIds.add(reservedEntryId);
        return { ok: true };
      },
      verifyEntry: async () => ({ ok: entryIds.has(reservedEntryId) }),
      upsertAsset: async () => {
        calls.push("asset");
        if (failFirstAssetWrite) {
          failFirstAssetWrite = false;
          return { ok: false, code: "temporary_write_error" };
        }
        assets.set(`${reservedEntryId}:0`, { assetId: reservedEntryId, path: reservedPath });
        return { ok: true };
      },
    });
  }

  assert.deepEqual(await transfer(), { ok: false, stage: "asset_upsert", code: "temporary_write_error" });
  assert.deepEqual(await transfer(), { ok: true });
  assert.deepEqual(await transfer(), { ok: true });
  assert.equal(entryIds.size, 1);
  assert.equal(assets.size, 1);
  assert.equal(assets.get(`${reservedEntryId}:0`)?.assetId, reservedEntryId);
  assert.equal(assets.get(`${reservedEntryId}:0`)?.path, reservedPath);
  assert.deepEqual(calls, ["entry", "asset", "entry", "asset", "entry", "asset"]);
});

test("photo transfer uses the authenticated client, stable keys, and schema-backed upsert conflicts", () => {
  const source = readFileSync("lib/free-trial-persistence-server.ts", "utf8");
  const newPetPage = readFileSync("app/my/pets/new/page.tsx", "utf8");
  const savePage = readFileSync("app/try/save/page.tsx", "utf8");
  const petsApi = readFileSync("app/api/my/pets/route.ts", "utf8");
  const schema = readFileSync("supabase/migration_pet_first_archive.sql", "utf8");

  const transfer = source.slice(source.indexOf("export async function attachClaimedTrialPhotoToPet"), source.indexOf("export async function claimDurableFreeTrial"));
  assert.match(transfer, /archiveClient\.auth\.getUser\(\)/);
  assert.match(transfer, /archiveClient\.from\("soul_trace_pets"\)/);
  assert.match(transfer, /archiveClient\.from\("pet_timeline_entries"\)/);
  assert.match(transfer, /archiveClient\.from\("pet_timeline_assets"\)/);
  assert.match(transfer, /asset_id: pet\.profilePhotoEntryId/);
  assert.match(transfer, /onConflict: "entry_id", ignoreDuplicates: true/);
  assert.match(transfer, /onConflict: "entry_id,asset_order"/);
  assert.match(transfer, /archiveBucket\.upload\(path, original,[\s\S]*?upsert: false/);
  assert.match(schema, /entry_id uuid primary key/);
  assert.match(schema, /unique \(entry_id, asset_order\)/);

  assert.match(newPetPage, /attachClaimedTrialPhotoToPet\(user\.id, trialPet\.petId, trialPet\.registeredPetId, supabase\)[\s\S]*?redirect\(petHomeHref/);
  assert.match(savePage, /attachClaimedTrialPhotoToPet\(user\.id, pet\.petId, pet\.registeredPetId, auth\)[\s\S]*?redirect\(petHomeHref/);
  assert.match(petsApi, /attachClaimedTrialPhotoToPet\(access\.user\.id, sourceTrialPetId, promoted\.petId, access\.supabase\)/);
});

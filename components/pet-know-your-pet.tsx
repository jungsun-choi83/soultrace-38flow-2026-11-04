"use client";

import Link from "next/link";
import { useState } from "react";
import { useLocale } from "@/components/locale-provider";
import { BackFromUrlLink, useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { petFirstCopy, splitPetNotes } from "@/lib/pet-first-archive";
import type { MemoriesPetChoice, PetProfile } from "@/lib/pet-first-archive-data";
import { storyTabProps } from "@/lib/story-tabs";

type EditableKey = "personality" | "favorites" | "walkingHabits" | "specialBehaviors" | "familyStories";

export function PetKnowYourPet({ profile, pets, canEdit }: { profile: PetProfile; pets: MemoriesPetChoice[]; canEdit: boolean }) {
  const { lang } = useLocale();
  const en = lang === "en";
  const copy = petFirstCopy(lang);
  const pet = pets.find((item) => item.petId === profile.petId);
  const notes = splitPetNotes(profile.traits);
  const [personality, setPersonality] = useState(notes.personality ?? "");
  const [favorites, setFavorites] = useState(notes.favorites ?? "");
  const [walkingHabits, setWalkingHabits] = useState(profile.walkingHabits ?? "");
  const [specialBehaviors, setSpecialBehaviors] = useState(profile.specialBehaviors ?? "");
  const [familyStories, setFamilyStories] = useState(profile.familyStories ?? "");
  const [editing, setEditing] = useState<EditableKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const withBack = useWithBack();
  const shared = profile.access === "family";
  const tabs = storyTabProps(copy, profile.petId, !shared, profile.lifeStatus);
  const basicInfoHref = withBack(`/my/pets/${encodeURIComponent(profile.petId)}/edit?pet=${encodeURIComponent(profile.petId)}`);

  async function savePreferences() {
    if (!canEdit || saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      // PATCH only preference columns. Basic profile values are never sent from this screen.
      const response = await fetch(`/api/my/pets/${encodeURIComponent(profile.petId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          traits: personality,
          favorites,
          walkingHabits,
          specialBehaviors,
          familyStories,
        }),
      });
      if (!response.ok) throw new Error("preference_save_failed");
      setEditing(null);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  const rows: { key: EditableKey; label: string; value: string | null; empty: string; maxLength: number }[] = [
    { key: "personality", label: en ? "Personality" : "성격", value: personality.trim() || null, empty: en ? "Add a few words that capture their personality." : "아이의 성격을 표현하는 말을 적어 주세요.", maxLength: 400 },
    { key: "favorites", label: en ? "Favorite snacks and toys" : "좋아하는 간식 · 장난감", value: favorites.trim() || null, empty: en ? "What treats, snacks or toys do they love?" : "좋아하는 간식이나 장난감을 적어 주세요.", maxLength: 200 },
    { key: "walkingHabits", label: en ? "Favorite places and walking times" : "좋아하는 장소 · 산책 시간", value: walkingHabits.trim() || null, empty: en ? "Add favorite places, usual routes or walking times." : "좋아하는 장소, 산책길이나 시간을 적어 주세요.", maxLength: 240 },
    { key: "specialBehaviors", label: en ? "Special behaviors and habits" : "특별한 행동 · 습관", value: specialBehaviors.trim() || null, empty: en ? "Share the little habits that make them unique." : "아이만의 특별한 행동이나 습관을 적어 주세요.", maxLength: 400 },
    { key: "familyStories", label: en ? "Family stories and precious moments" : "가족만 아는 이야기 · 소중한 순간", value: familyStories.trim() || null, empty: en ? "Keep a family story or a moment you treasure." : "가족만 아는 이야기나 소중한 순간을 남겨 주세요.", maxLength: 1200 },
  ];

  return (
    <div className={`st-paper st-body flex min-h-[100svh] flex-col !bg-[#F8F5EE] text-[#2F352D] ${en ? "" : "break-keep"}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
          <BackFromUrlLink fallback={`/my/pets?pet=${encodeURIComponent(profile.petId)}`} ariaLabel={en ? "Back" : "뒤로"} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xl text-[#2F352D]">←</BackFromUrlLink>
          <h1 className="st-headline min-w-0 flex-1 truncate text-center text-base font-semibold">{en ? "Get to Know Your Pet" : "우리 아이 알아가기"}</h1>
          <Link href={basicInfoHref} className="shrink-0 text-xs font-semibold text-[#526447] underline decoration-[#9BAA8D] underline-offset-2">{en ? "Basic Information" : "기본 정보"}</Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-5 pb-28 pt-4">
        <section className="flex items-center gap-3 rounded-xl border border-[#E5DFD3] bg-white p-4">
          {pet?.avatarUrl ? <img src={pet.avatarUrl} alt={profile.petName} className="size-12 shrink-0 rounded-full border border-[#E5DFD3] bg-[#F3EFE6] object-cover" /> : <span aria-hidden="true" className="size-12 shrink-0 rounded-full border border-[#E5DFD3] bg-[#F3EFE6]" />}
          <div className="min-w-0"><h2 className="st-headline text-base font-semibold">{profile.petName}</h2><p className="mt-0.5 text-sm leading-5 text-[#5E6058]">{en ? `Tell us more about ${profile.petName} as you get to know them.` : `${profile.petName}에 대해 더 알아가며 기록해 주세요.`}</p></div>
        </section>

        <section className="divide-y divide-[#E5DFD3] rounded-xl border border-[#E5DFD3] bg-white px-4" aria-label={en ? "Personality and preferences" : "성격과 취향"}>
          {rows.map((row) => (
            <div key={row.label} className="py-3 first:pt-3 last:pb-3">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-xs font-semibold leading-5 text-[#5E6058]">{row.label}</h3>
                {canEdit ? <button type="button" onClick={() => setEditing(editing === row.key ? null : row.key)} className="shrink-0 text-xs font-semibold text-[#526447]">{editing === row.key ? (en ? "Done" : "완료") : row.value ? (en ? "Edit" : "수정") : (en ? "Add" : "추가")}</button> : null}
              </div>
              {editing === row.key && row.key ? (
                <textarea autoFocus rows={2} maxLength={row.maxLength} value={row.key === "personality" ? personality : row.key === "favorites" ? favorites : row.key === "walkingHabits" ? walkingHabits : row.key === "specialBehaviors" ? specialBehaviors : familyStories} onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (row.key === "personality") setPersonality(next);
                  else if (row.key === "favorites") setFavorites(next);
                  else if (row.key === "walkingHabits") setWalkingHabits(next);
                  else if (row.key === "specialBehaviors") setSpecialBehaviors(next);
                  else setFamilyStories(next);
                }} aria-label={row.label} className="mt-2 w-full resize-y rounded-lg border border-[#E5DFD3] bg-[#F7F4ED] px-3 py-2 text-sm leading-5 text-[#2F352D] outline-none placeholder:text-[#77786F] focus:border-[#526447] focus:ring-2 focus:ring-[#526447]/15" />
              ) : <p className={`mt-1 text-sm leading-5 ${row.value ? "text-[#2F352D]" : "text-[#77786F]"}`}>{row.value ?? row.empty}</p>}
            </div>
          ))}
        </section>

        {shared ? <p className="text-center text-xs text-[#77786F]">{en ? "Shared pet details can be viewed here. Only the owner can edit them." : "공유된 반려동물 정보를 볼 수 있어요. 수정은 소유자만 할 수 있어요."}</p> : null}
        {saveError ? <p role="alert" className="rounded-lg border border-[#D9B8B1] bg-white px-3 py-2 text-sm text-[#8B3D34]">{en ? "Your preferences could not be saved. Please try again." : "취향 정보를 저장하지 못했어요. 다시 시도해 주세요."}</p> : null}
        {canEdit ? <button type="button" onClick={() => void savePreferences()} disabled={saving} className="mt-1 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-4 text-sm font-semibold text-white disabled:opacity-60">{saving ? (en ? "Saving…" : "저장 중…") : (en ? "Save" : "저장하기")}</button> : null}
      </main>

      <StoryTabbar current="pet" {...tabs} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" />
    </div>
  );
}

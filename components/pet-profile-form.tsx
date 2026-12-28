"use client";

import Link from "next/link";
import Image from "next/image";
import { useLocale } from "@/components/locale-provider";
import { statusLabel } from "@/components/pet-first-home";
import { StoryState } from "@/components/storybook/story-state";
import { useBackHref, useWithBack } from "@/components/storybook/story-back";
import { PET_PHOTO_MAX_BYTES, PET_PHOTO_TYPES, splitPetNotes, type LifeStatus } from "@/lib/pet-first-archive";
import { petHomeHref } from "@/lib/entry-branch";
import { petCreationContinuePath } from "@/lib/auth-redirect";
import { petFirstCopy } from "@/lib/storybook-copy";
import { registrationErrorMessage, type RegistrationFailure } from "@/lib/pet-registration-error";
import { clearFreeTrialHandoff } from "@/lib/free-trial-handoff-client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";

type PetProfileFormProps = {
  mode: "create" | "edit";
  petId?: string;
  continueTo?: string | null;
  backHref?: string;
  sourceTrialPetId?: string | null;
  photoPreviewUrl?: string | null;
  polaroidPreviewUrl?: string | null;
  initialError?: "profile" | "photo" | null;
  initial?: {
    petName: string;
    lifeStatus: LifeStatus;
    species: string | null;
    birthday: string | null;
    adoptedOn: string | null;
    traits: string | null;
  };
};

export function PetProfileForm(props: PetProfileFormProps) {
  return props.mode === "create"
    ? <PetCreationFlow {...props} mode="create" />
    : <PetProfileEditForm {...props} mode="edit" />;
}

function PetCreationFlow({
  backHref = "/dashboard",
  continueTo = null,
  sourceTrialPetId = null,
  photoPreviewUrl = null,
  polaroidPreviewUrl = null,
  initial,
}: PetProfileFormProps & { mode: "create" }) {
  const router = useRouter();
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const localized = lang === "en" ? {
    stepOne: "Step 1 of 3",
    stepTwo: "Step 2 of 3",
    back: "Back",
    title: "Let's get to know your pet",
    preserved: "Your finished Polaroid will be linked to this account.",
    changePhoto: "Change profile photo",
    breed: "Breed",
    breedPlaceholder: "e.g. Shiba Inu, tabby cat",
    next: "Next · Choose a status",
    detailsTitle: "Tell us a little more about them",
    detailsBody: "Add what you know. It's okay to skip the rest.",
    finish: "Create their space",
    photoError: "Choose a JPEG, PNG, or WEBP image under 10 MB.",
    nameError: "Enter a name to continue.",
    photoAlt: "Generated guest Polaroid",
  } : {
    stepOne: "3단계 중 1단계",
    stepTwo: "3단계 중 2단계",
    back: "뒤로",
    title: "아이의 기본 정보를 확인해 주세요",
    preserved: "완성된 폴라로이드가 이 계정에 연결됩니다.",
    changePhoto: "프로필 사진 변경",
    breed: "견종",
    breedPlaceholder: "예: 시바견, 코리안숏헤어",
    next: "다음 · 상태 선택하기",
    detailsTitle: "아이의 이야기를 조금 더 들려주세요",
    detailsBody: "알고 있는 내용만 적어도 괜찮아요.",
    finish: "아이 공간 만들기",
    photoError: "JPEG, PNG, WEBP 사진을 10MB 이하로 선택해 주세요.",
    nameError: "계속하려면 이름을 입력해 주세요.",
    photoAlt: "게스트 폴라로이드",
  };
  const statusCopy = lang === "en" ? {
    stepThree: "Step 3 of 3",
    title: "Are you together now?",
    description: "Your choice shapes the home and menus we prepare for your pet.",
    livingTitle: "Living together",
    livingDescription: "Begin a space for today's moments and the new memories you'll make together.",
    livingMenus: "Home · Stories · Create · My page",
    memorialTitle: "A cherished companion in memory",
    memorialDescription: "Begin a space to keep the moments you shared and revisit them with care.",
    memorialMenus: "Home · Stories · Memories · My page",
    note: "You can change this status later in your pet's settings.",
    next: "Next",
  } : {
    stepThree: "3단계 중 3단계",
    title: "지금 곁에서 함께 지내고 있나요?",
    description: "선택한 상태에 맞춰 반려동물의 홈과 메뉴를 준비해요.",
    livingTitle: "곁에서 함께 지내고 있어요",
    livingDescription: "오늘의 순간을 기록하고 새로운 추억을 만들어갈 공간으로 시작해요.",
    livingMenus: "홈 · 이야기 · 만들기 · 내 페이지",
    memorialTitle: "기억 속에 머무는 소중한 친구",
    memorialDescription: "함께한 순간을 간직하고 다시 꺼내볼 수 있는 기억의 공간으로 시작해요.",
    memorialMenus: "홈 · 이야기 · 추억 · 내 페이지",
    note: "상태는 보호자가 직접 변경하기 전까지 자동으로 바뀌지 않아요.",
    next: "다음",
  };
  const uploadCopy = lang === "en" ? {
    action: "Choose or change profile photo",
    helper: "JPG, PNG, or WEBP · Up to 10 MB",
  } : {
    action: "프로필 사진 선택 또는 변경",
    helper: "JPG, PNG 또는 WEBP · 최대 10MB",
  };
  const finalCopy = lang === "en" ? {
    title: "A few little details",
    description: "These are optional. Share only what feels right.",
    traits: "Personality keywords",
    traitsPlaceholder: "Curious, cuddly, quietly brave…",
    favorites: "Favorite snacks and activities",
    favoritesPlaceholder: "Crunchy treats, slow walks, chasing a ball…",
    walking: "Usual walking time and location",
    walkingPlaceholder: "Early evening, the riverside path…",
    skip: "Skip",
    start: "Start their home",
  } : {
    title: "아이에 대해 조금 더 알려주세요",
    description: "모두 선택 사항이에요. 편한 만큼만 알려주세요.",
    traits: "성격 키워드",
    traitsPlaceholder: "호기심 많음, 다정함, 조용히 용감함…",
    favorites: "좋아하는 간식과 활동",
    favoritesPlaceholder: "바삭한 간식, 느긋한 산책, 공놀이…",
    walking: "평소 산책 시간과 장소",
    walkingPlaceholder: "초저녁, 강변 산책길…",
    skip: "건너뛰기",
    start: "아이의 공간 시작하기",
  };
  const onboardingFieldClass = "st-field !rounded-xl !border-[#E5DFD3] !bg-white !text-[#2F352D] !placeholder:text-[#A6A399] focus:!border-[#526447] focus:!ring-2 focus:!ring-[#526447]/15";
  const initialNotes = splitPetNotes(initial?.traits ?? null);
  const [stage, setStage] = useState<"profile" | "status" | "details">("profile");
  const [petName, setPetName] = useState(initial?.petName ?? "");
  const [breed, setBreed] = useState(initial?.species ?? "");
  const [adoptedOn, setAdoptedOn] = useState(initial?.adoptedOn ?? "");
  const [lifeStatus, setLifeStatus] = useState<LifeStatus>(initial?.lifeStatus === "memorial" ? "memorial" : "living");
  const [traits, setTraits] = useState(initialNotes.personality ?? "");
  const [favorites, setFavorites] = useState(initialNotes.favorites ?? "");
  const [walkingHabits, setWalkingHabits] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [selectedPhotoUrl, setSelectedPhotoUrl] = useState<string | null>(null);
  const [nameError, setNameError] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const [saveError, setSaveError] = useState<{ failure: RegistrationFailure } | null>(null);
  const [saving, setSaving] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => { if (selectedPhotoUrl) URL.revokeObjectURL(selectedPhotoUrl); };
  }, [selectedPhotoUrl]);

  function onPhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    setPhotoError(false);
    if (file && (!PET_PHOTO_TYPES.has(file.type) || file.size <= 0 || file.size > PET_PHOTO_MAX_BYTES)) {
      setPhotoError(true);
      event.currentTarget.value = "";
      return;
    }
    setSelectedPhoto(file);
    setSelectedPhotoUrl(file ? URL.createObjectURL(file) : null);
  }

  function continueToDetails() {
    setNameError(!petName.trim());
    if (!petName.trim()) return;
    if (selectedPhoto && (!PET_PHOTO_TYPES.has(selectedPhoto.type) || selectedPhoto.size <= 0 || selectedPhoto.size > PET_PHOTO_MAX_BYTES)) {
      setPhotoError(true);
      return;
    }
    setStage("status");
  }

  async function finishRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!petName.trim()) {
      setStage("profile");
      setNameError(true);
      return;
    }
    setSaving(true);
    setSaveError(null);
    const payload = {
      petName,
      species: breed,
      adoptedOn,
      lifeStatus,
      traits,
      favorites,
      walkingHabits,
      ...(sourceTrialPetId ? { sourceTrialPetId } : {}),
    };
    try {
      const response = await fetch("/api/my/pets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string; field?: string } | null;
        setSaveError({ failure: { status: response.status, error: body?.error, field: body?.field } });
        setSaving(false);
        return;
      }
      const saved = await response.json() as { petId: string; lifeStatus?: LifeStatus };
      const savedStatus = saved.lifeStatus === "living" || saved.lifeStatus === "memorial" || saved.lifeStatus === "unspecified"
        ? saved.lifeStatus
        : lifeStatus;
      if (sourceTrialPetId) {
        try { await clearFreeTrialHandoff(); } catch { /* The claimed result and original photo are already server-linked. */ }
      }
      if (selectedPhoto) {
        const uploadData = new FormData();
        uploadData.set("photos", selectedPhoto);
        uploadData.set("caption", copy.profilePhoto);
        let uploaded = false;
        try {
          uploaded = (await fetch(`/api/my/pets/${encodeURIComponent(saved.petId)}/photos`, { method: "POST", body: uploadData })).ok;
        } catch {
          uploaded = false;
        }
        if (!uploaded) {
          setSaving(false);
          const params = new URLSearchParams({ photoError: "1" });
          if (continueTo) params.set("continueTo", continueTo);
          router.replace(`/my/pets/${encodeURIComponent(saved.petId)}/edit?${params.toString()}`);
          return;
        }
      }
      // A letter, Polaroid or partner link the user came from continues with the
      // new pet; otherwise the pet's own Home opens.
      router.replace(petCreationContinuePath(continueTo, saved.petId, savedStatus) ?? petHomeHref(saved.petId, savedStatus));
      router.refresh();
    } catch {
      setSaveError({ failure: null });
      setSaving(false);
    }
  }

  const fieldLabels = { petName: copy.name, species: localized.breed, adoptedOn: copy.adopted, traits: finalCopy.traits, favorites: finalCopy.favorites, walkingHabits: finalCopy.walking };
  const avatarSrc = selectedPhotoUrl ?? photoPreviewUrl;

  if (stage === "profile") {
    return (
      <section className="flex min-h-[calc(100svh-2rem)] flex-col justify-between gap-6 py-1">
        <div className="space-y-5">
          <OnboardingStepHeader backHref={backHref} backLabel={localized.back} stepLabel={localized.stepOne} step={1} />
          {sourceTrialPetId && polaroidPreviewUrl ? (
            <div className="flex items-center gap-3 rounded-2xl border border-[#E5DFD3] bg-[#F3EFE6] p-2.5">
              <div className="relative h-12 w-10 shrink-0 overflow-hidden rounded-sm border border-[#E5DFD3] bg-white">
                <Image src={polaroidPreviewUrl} alt={localized.photoAlt} fill sizes="40px" unoptimized className="object-cover" />
              </div>
              <p className="text-xs leading-5 text-[#5E6058]">{localized.preserved}</p>
            </div>
          ) : null}
          <div>
            <h1 style={{ fontFamily: "var(--font-noto-serif-kr), var(--font-cormorant), serif" }} className="text-[1.8rem] font-medium leading-tight tracking-[-0.02em] text-[#2F352D]">{localized.title}</h1>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-dashed border-[#C6D0B8] bg-white p-3.5">
            <button
              type="button"
              aria-label={localized.changePhoto}
              onClick={() => photoInput.current?.click()}
              className="group relative size-[4.5rem] shrink-0 overflow-hidden rounded-full border-2 border-white bg-white text-[#526447] shadow-[0_0_0_1px_#E5DFD3] transition hover:shadow-[0_0_0_2px_#526447] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#526447] focus-visible:ring-offset-2"
            >
              {avatarSrc ? <Image src={avatarSrc} alt="" fill sizes="64px" unoptimized className="object-cover" /> : <span aria-hidden="true" className="text-2xl">＋</span>}
            </button>
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={onPhotoChange} className="sr-only" tabIndex={-1} />
            <div>
              <p className="font-semibold text-[#2F352D]">{petName.trim() || copy.name}</p>
              <p className="mt-1 text-xs text-[#77786F]">{uploadCopy.helper}</p>
              <button type="button" onClick={() => photoInput.current?.click()} className="mt-1 text-left text-xs font-medium text-[#526447] underline underline-offset-2">
                {uploadCopy.action}
              </button>
            </div>
          </div>
          <div className="space-y-4">
            <Field id="create-pet-name" label={copy.name} hint={copy.required} strong>
              <input id="create-pet-name" name="petName" required maxLength={40} value={petName} onChange={(event) => { setPetName(event.currentTarget.value); setNameError(false); }} autoComplete="nickname" placeholder={copy.namePlaceholder} className={onboardingFieldClass} />
            </Field>
            {nameError ? <p className="-mt-2 text-xs text-[#BA1A1A]">{localized.nameError}</p> : null}
            <Field id="create-pet-breed" label={localized.breed} hint={copy.optional}>
              <input id="create-pet-breed" name="species" maxLength={40} value={breed} onChange={(event) => setBreed(event.currentTarget.value)} placeholder={localized.breedPlaceholder} className={onboardingFieldClass} />
            </Field>
            <Field id="create-pet-adopted" label={copy.adopted} hint={copy.optional}>
              <input id="create-pet-adopted" name="adoptedOn" type="date" value={adoptedOn} onChange={(event) => setAdoptedOn(event.currentTarget.value)} className={onboardingFieldClass} />
            </Field>
            {photoError ? <p role="alert" className="text-xs text-[#BA1A1A]">{localized.photoError}</p> : null}
          </div>
        </div>
        <button type="button" onClick={continueToDetails} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#7D906E]">
          {localized.next}
        </button>
      </section>
    );
  }

  if (stage === "status") {
    return (
      <section className="flex min-h-[calc(100svh-2rem)] flex-col justify-between gap-6 py-1">
        <div className="space-y-5">
          <OnboardingStepHeader backLabel={localized.back} stepLabel={localized.stepTwo} step={2} onBack={() => setStage("profile")} />
          <header>
            <h1 style={{ fontFamily: "var(--font-noto-serif-kr), var(--font-cormorant), serif" }} className="text-[1.8rem] font-medium leading-tight tracking-[-0.02em] text-[#2F352D]">{statusCopy.title}</h1>
            <p className="mt-2 max-w-[34rem] text-[0.9375rem] leading-6 text-[#5E6058]">{statusCopy.description}</p>
          </header>
          <div className="space-y-2">
            <StatusChoice selected={lifeStatus === "living"} status="living" title={statusCopy.livingTitle} description={statusCopy.livingDescription} menus={statusCopy.livingMenus} onSelect={() => setLifeStatus("living")} />
            <StatusChoice selected={lifeStatus === "memorial"} status="memorial" title={statusCopy.memorialTitle} description={statusCopy.memorialDescription} menus={statusCopy.memorialMenus} onSelect={() => setLifeStatus("memorial")} />
          </div>
          <p className="text-center text-xs leading-5 text-[#5E6058]">{statusCopy.note}</p>
        </div>
        <button type="button" onClick={() => setStage("details")} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#7D906E]">
          {statusCopy.next}
        </button>
      </section>
    );
  }

  return (
    <form onSubmit={finishRegistration} className="flex min-h-[calc(100svh-2rem)] flex-col justify-between gap-6 py-1" aria-busy={saving}>
      <div className="space-y-5">
        <OnboardingStepHeader
          backLabel={localized.back}
          stepLabel={statusCopy.stepThree}
          step={3}
          onBack={() => setStage("status")}
          rightAction={<button type="submit" disabled={saving} className="rounded-full px-3 py-2 text-xs font-semibold text-[#526447] transition hover:bg-[#E8EDDF] disabled:opacity-50">{finalCopy.skip}</button>}
        />
        <header>
          <h1 style={{ fontFamily: "var(--font-noto-serif-kr), var(--font-cormorant), serif" }} className="text-[1.8rem] font-medium leading-tight tracking-[-0.02em] text-[#2F352D]">{finalCopy.title}</h1>
          <p className="mt-2 text-[0.9375rem] leading-6 text-[#5E6058]">{finalCopy.description}</p>
        </header>
        <div className="space-y-4 rounded-2xl border border-[#E5DFD3] bg-white p-4 sm:p-5">
          <Field id="create-pet-traits" label={finalCopy.traits} hint={copy.optional}>
            <textarea id="create-pet-traits" name="traits" maxLength={400} rows={2} value={traits} onChange={(event) => setTraits(event.currentTarget.value)} placeholder={finalCopy.traitsPlaceholder} className={onboardingFieldClass} />
          </Field>
          <Field id="create-pet-favorites" label={finalCopy.favorites} hint={copy.optional}>
            <textarea id="create-pet-favorites" name="favorites" maxLength={200} rows={2} value={favorites} onChange={(event) => setFavorites(event.currentTarget.value)} placeholder={finalCopy.favoritesPlaceholder} className={onboardingFieldClass} />
          </Field>
          <Field id="create-pet-walking-habits" label={finalCopy.walking} hint={copy.optional}>
            <input id="create-pet-walking-habits" name="walkingHabits" type="text" maxLength={240} value={walkingHabits} onChange={(event) => setWalkingHabits(event.currentTarget.value)} placeholder={finalCopy.walkingPlaceholder} className={onboardingFieldClass} />
          </Field>
        </div>
        {saveError ? <StoryState kind="error" title={registrationErrorMessage(lang === "en" ? "en" : "ko", saveError.failure, fieldLabels, copy.savePetError)} /> : null}
      </div>
      <button type="submit" disabled={saving} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-60">
        {saving ? copy.saving : finalCopy.start}
      </button>
    </form>
  );
}

function OnboardingStepHeader({
  backHref,
  backLabel,
  onBack,
  rightAction,
  stepLabel,
  step,
}: {
  backHref?: string;
  backLabel: string;
  onBack?: () => void;
  rightAction?: ReactNode;
  stepLabel: string;
  step: 1 | 2 | 3;
}) {
  const back = onBack ? (
    <button type="button" onClick={onBack} aria-label={backLabel} className="-ml-1 inline-flex size-10 items-center justify-center rounded-full text-[#2F352D]">←</button>
  ) : (
    <Link href={backHref ?? "/dashboard"} aria-label={backLabel} className="-ml-1 inline-flex size-10 items-center justify-center rounded-full text-[#2F352D]">←</Link>
  );
  return (
    <header className="flex items-center justify-between py-1">
      {back}
      <div className="flex items-center gap-1.5" aria-label={stepLabel}>
        {[1, 2, 3].map((item) => <span key={item} className={`h-1.5 rounded-full ${item === step ? "w-4 bg-[#2F352D]" : "size-1.5 bg-[#C6D0B8]"}`} />)}
      </div>
      <div className="flex min-w-10 justify-end">{rightAction}</div>
    </header>
  );
}

function StatusChoice({
  selected,
  status,
  title,
  description,
  menus,
  onSelect,
}: {
  selected: boolean;
  status: LifeStatus;
  title: string;
  description: string;
  menus: string;
  onSelect: () => void;
}) {
  const memorial = status === "memorial";
  const activeBorder = memorial ? "border-[#756580]" : "border-[#526447]";
  const activeSurface = memorial ? "bg-[#EEE9F1]" : "bg-white";
  const inactiveSurface = memorial ? "bg-[#F7F4F8]" : "bg-white";
  const accent = memorial ? "text-[#756580]" : "text-[#526447]";
  const hoverSurface = memorial ? "hover:bg-[#F1ECF4]" : "hover:bg-[#F3EFE6]";
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex w-full items-start justify-between gap-3 rounded-[18px] p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#526447] focus-visible:ring-offset-2 ${selected ? `border-2 ${activeBorder} ${activeSurface}` : `border ${memorial ? "border-[#D3C9DC]" : "border-[#E5DFD3]"} ${inactiveSurface}`} ${hoverSurface}`}
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-2 text-[0.9375rem] font-semibold leading-5 text-[#2F352D]">
          <span aria-hidden="true" className={`text-base ${accent}`}>{memorial ? "✿" : "☀"}</span>
          {title}
        </span>
        <span className={`text-[0.8125rem] leading-5 ${memorial ? "text-[#372B46]" : "text-[#5E6058]"}`}>{description}</span>
        <span className={`mt-0.5 text-[10px] font-medium leading-4 ${memorial ? "text-[#372B46]" : "text-[#526447]"}`}>{menus}</span>
      </span>
      <span aria-hidden="true" className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors ${selected ? `border-transparent text-white ${memorial ? "bg-[#756580]" : "bg-[#526447]"}` : `border-[#C6D0B8] bg-white ${accent}`}`}>{selected ? "✓" : ""}</span>
    </button>
  );
}

function PetProfileEditForm({
  petId,
  continueTo = null,
  photoPreviewUrl = null,
  initial,
  initialError = null,
}: PetProfileFormProps & { mode: "edit" }) {
  const router = useRouter();
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const withBack = useWithBack();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<"profile" | "photo" | null>(initialError);
  const [showTransitionConfirm, setShowTransitionConfirm] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  // Editing returns to the screen that opened the form, else the pet's profile.
  const editReturnHref = useBackHref(petId ? `/my/pets/${encodeURIComponent(petId)}?pet=${encodeURIComponent(petId)}` : "/my/pets");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("focus") === "status" || window.location.hash === "#status") {
      document.getElementById("status")?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const submittedLifeStatus = data.get("lifeStatus");
    const payload = {
      petName: data.get("petName"),
      species: data.get("species"),
      birthday: data.get("birthday"),
      adoptedOn: data.get("adoptedOn"),
      ...(typeof submittedLifeStatus === "string" ? { lifeStatus: submittedLifeStatus } : {}),
    };
    try {
      const response = await fetch(`/api/my/pets/${petId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        setError("profile");
        setSaving(false);
        return;
      }
      const saved = await response.json() as { petId: string; lifeStatus?: string | null };
      const photo = data.get("photo");
      if (photo instanceof File && photo.size > 0) {
        const upload = new FormData();
        upload.set("photos", photo);
        upload.set("caption", copy.profilePhoto);
        let uploaded = false;
        try {
          uploaded = (await fetch(`/api/my/pets/${saved.petId}/photos`, { method: "POST", body: upload })).ok;
        } catch {
          uploaded = false;
        }
        if (!uploaded) {
          setSaving(false);
          setError("photo");
          return;
        }
      }
      setSaving(false);
      const savedStatus = saved.lifeStatus ?? (typeof payload.lifeStatus === "string" ? payload.lifeStatus : null);
      const continuation = petCreationContinuePath(continueTo, saved.petId, savedStatus);
      // A new pet (also when its photo is retried on the edit form) becomes the
      // active pet and opens its own Home; an edit returns where it was opened from.
      const next = continuation ?? (initialError === "photo" ? petHomeHref(saved.petId, savedStatus) : editReturnHref);
      // Replace the submitted form so browser back cannot submit it again.
      router.replace(next);
      router.refresh();
    } catch {
      setSaving(false);
      setError("profile");
    }
  }

  async function confirmMemorialTransition() {
    if (!petId || changingStatus) return;
    setChangingStatus(true);
    setStatusError(false);
    try {
      // Keep this action scoped to status; profile fields remain untouched.
      const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lifeStatus: "memorial" }),
      });
      if (!response.ok) throw new Error("status_update_failed");
      router.replace(petHomeHref(petId, "memorial"));
      router.refresh();
    } catch {
      setStatusError(true);
      setChangingStatus(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 pb-5" aria-busy={saving}>
      <section className="grid gap-3 rounded-xl border border-[#E5DFD3] bg-white p-4">
        <div className="flex items-center gap-3"><div className="relative size-16 shrink-0">{photoPreviewUrl ? <img src={photoPreviewUrl} alt={initial?.petName ?? copy.profilePhoto} className="size-16 rounded-full border border-[#E5DFD3] bg-[#F3EFE6] object-cover"/> : <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full border border-[#E5DFD3] bg-[#F3EFE6] text-xl text-[#526447]">♡</span>}<button type="button" onClick={() => photoInputRef.current?.click()} aria-label={lang === "en" ? "Change profile photo" : "프로필 사진 변경"} className="absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full border-2 border-white bg-[#526447] text-white"><svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v10H4z"/><circle cx="12" cy="13" r="3"/></svg></button><input ref={photoInputRef} id="pet-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" /></div><div><p className="font-semibold">{initial?.petName}</p>{initial?.lifeStatus !== "memorial" ? <p className="mt-0.5 text-xs text-[#526447]">{lang === "en" ? "Current status" : "현재 상태"}: {statusLabel(copy, initial?.lifeStatus ?? "unspecified")}</p> : null}</div></div>
        <Field id="pet-name" label={copy.name} hint={copy.required} strong><input id="pet-name" name="petName" required maxLength={40} defaultValue={initial?.petName ?? ""} autoComplete="nickname" placeholder={copy.namePlaceholder} className="st-field !border-[#E5DFD3] !bg-[#F7F4ED]" /></Field>
        <Field id="pet-species" label={copy.species} hint={copy.optional}><input id="pet-species" name="species" maxLength={40} defaultValue={initial?.species ?? ""} placeholder={copy.speciesPlaceholder} className="st-field !border-[#E5DFD3] !bg-[#F7F4ED]" /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field id="pet-birthday" label={copy.birthday} hint={copy.optional}><input id="pet-birthday" name="birthday" type="date" defaultValue={initial?.birthday ?? ""} className="st-field !border-[#E5DFD3] !bg-[#F7F4ED]" /></Field><Field id="pet-adopted" label={copy.adopted} hint={copy.optional}><input id="pet-adopted" name="adoptedOn" type="date" defaultValue={initial?.adoptedOn ?? ""} className="st-field !border-[#E5DFD3] !bg-[#F7F4ED]" /></Field></div>
      </section>
      <Link href={withBack(`/my/pets/${encodeURIComponent(petId ?? "")}?pet=${encodeURIComponent(petId ?? "")}`)} className="flex items-center justify-between rounded-xl border border-[#E5DFD3] bg-white px-4 py-3"><span><span className="block text-sm font-medium">{lang === "en" ? "Personality & Preferences" : "성격 및 취향 정보 설정"}</span><span className="text-xs text-[#77786F]">{lang === "en" ? "Favorites, habits and more" : "간식, 습관, 가족만 아는 이야기"}</span></span><span aria-hidden="true">›</span></Link>
      {initial?.lifeStatus === "living" ? (
        <section id="status" className="rounded-lg border border-[#D3C9DC] bg-[#EEE9F1] p-4 text-[#372B46]">
          <input type="hidden" name="lifeStatus" value="living" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold leading-6">{lang === "en" ? "Switch to Memory Space" : "기억 공간으로 전환하기"}</h2>
              <p className="mt-1 text-sm leading-5">{lang === "en" ? "If your pet has passed away, you can move their space to Memory Space." : "아이가 무지개다리를 건넜다면 기억 공간으로 전환할 수 있어요."}</p>
            </div>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 size-6 shrink-0 fill-none stroke-[#756580]" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19.5c-4.4 0-7.6-2.1-8.6-5.4 2.4-.2 4.8.5 6.2 2.2-1.2-3.8-.3-7.4 2.4-10 2.7 2.6 3.6 6.2 2.4 10 1.4-1.7 3.8-2.4 6.2-2.2-1 3.3-4.2 5.4-8.6 5.4Z"/><path d="M5 20h14M8 17.8c1.2 1.1 2.5 1.7 4 1.7s2.8-.6 4-1.7"/></svg>
          </div>
          <button type="button" onClick={() => { setShowTransitionConfirm((shown) => !shown); setStatusError(false); }} aria-expanded={showTransitionConfirm} className="mt-3 rounded-full border border-[#D3C9DC] bg-white px-3 py-2 text-xs font-semibold text-[#756580] hover:bg-[#F8F5F9]">
            {lang === "en" ? "View Transition Guide" : "전환 안내 보기"}
          </button>
          {showTransitionConfirm ? (
            <div className="mt-3 border-t border-[#D3C9DC] pt-3">
              <p className="text-sm leading-5">{lang === "en" ? "Your existing photos, videos, memories, letters, Polaroids and profile information will all be preserved." : "기존 사진, 동영상, 추억, 편지, 폴라로이드와 프로필 정보가 모두 그대로 보존돼요."}</p>
              {statusError ? <p role="alert" className="mt-2 text-sm font-medium text-[#7A3F48]">{lang === "en" ? "We couldn’t switch spaces yet. Please try again." : "공간을 전환하지 못했어요. 다시 시도해 주세요."}</p> : null}
              <div className="mt-3 flex items-center gap-2">
                <button type="button" onClick={() => void confirmMemorialTransition()} disabled={changingStatus} className="min-h-10 flex-1 rounded-full bg-[#756580] px-3 text-xs font-semibold text-white disabled:opacity-60">
                  {changingStatus ? (lang === "en" ? "Switching…" : "전환 중…") : (lang === "en" ? "Confirm switch to Memory Space" : "기억 공간으로 전환 확인")}
                </button>
                <button type="button" onClick={() => { setShowTransitionConfirm(false); setStatusError(false); }} disabled={changingStatus} className="min-h-10 rounded-full border border-[#D3C9DC] bg-white px-4 text-xs font-semibold text-[#372B46] disabled:opacity-60">{lang === "en" ? "Cancel" : "취소"}</button>
              </div>
            </div>
          ) : null}
        </section>
      ) : initial?.lifeStatus === "memorial" ? null : (
        <section id="status" className="rounded-lg border border-[#D3C9DC] bg-[#EEE9F1] p-4 text-[#372B46]">
          <h2 className="font-semibold">{lang === "en" ? "Pet Status" : "아이 상태"}</h2>
          <p className="mt-1 text-sm leading-5">{lang === "en" ? "Review or correct this pet’s status." : "아이의 상태를 확인하거나 수정해 주세요."}</p>
          <details className="mt-3">
            <summary className="w-fit cursor-pointer rounded-full border border-[#D3C9DC] bg-white px-3 py-2 text-xs font-semibold text-[#756580]">{lang === "en" ? "Review status options" : "상태 선택 다시 보기"}</summary>
            <fieldset className="mt-3 grid gap-2"><legend className="sr-only">{copy.status}</legend>{(["living", "memorial"] as const).map((value) => <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-[#D3C9DC] bg-white px-3 text-sm"><input type="radio" name="lifeStatus" value={value} defaultChecked={(initial?.lifeStatus === "memorial" ? "memorial" : "living") === value} className="accent-[#756580]"/>{statusLabel(copy, value)}</label>)}</fieldset>
          </details>
        </section>
      )}
      {error ? <StoryState kind="error" title={error === "photo" ? copy.savePetPhotoError : copy.updatePetError} /> : null}
      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur"><button type="submit" disabled={saving} className="mx-auto block min-h-12 w-full max-w-xl rounded-full bg-[#526447] px-4 text-sm font-semibold text-white disabled:opacity-60">{saving ? copy.saving : lang === "en" ? "Save" : "저장"}</button></footer>
    </form>
  );
}

function Field({ id, label, hint, strong = false, children }: { id: string; label: string; hint: string; strong?: boolean; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label} <span className={strong ? "text-[color:var(--st-brown)]" : "font-normal text-[color:var(--st-text-soft)]"}>({hint})</span>
      </label>
      {children}
    </div>
  );
}

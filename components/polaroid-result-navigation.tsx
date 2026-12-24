"use client";

// Only a browser-local lookup key belongs in history, never a job capability.
export function newResultKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function changeResultUrl(key: string | null, petId?: string | null) {
  const url = new URL(window.location.href);
  if (url.pathname === "/try") url.searchParams.delete("resume");
  if (petId) url.searchParams.set("petId", petId);
  if (key === null) url.searchParams.delete("result");
  else url.searchParams.set("result", key);
  window.history.pushState(null, "", url);
}

export function ResultRecovery({ lang, failed, trial = false }: { lang: string; failed: boolean; trial?: boolean }) {
  const ko = lang === "ko";
  return (
    <main className="grid min-h-dvh place-content-center gap-5 bg-[#FAF8F3] px-6 text-center text-[#2F352D]">
      <p role="status">{failed
        ? ko ? "이 폴라로이드를 불러올 수 없어요. 처음 만든 창에서 다시 확인해 주세요." : "This Polaroid is unavailable. Try reopening it in the original tab."
        : ko ? "폴라로이드를 불러오고 있어요…" : "Opening your Polaroid…"}</p>
      {failed && <>
        <button type="button" className="rounded-xl bg-[#526447] p-3 text-white" onClick={() => window.location.reload()}>{ko ? "다시 불러오기" : "Reload"}</button>
        <a href={trial ? "/try" : "/my-polaroids"}>{trial ? ko ? "처음으로" : "Start over" : ko ? "내 폴라로이드" : "My Polaroids"}</a>
      </>}
    </main>
  );
}

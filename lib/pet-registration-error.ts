/** Why registering a pet failed: the server's answer, or null when none arrived. */
export type RegistrationFailure = { status: number; error?: string; field?: string } | null;

/** What to tell the user, naming the field at fault when the server did. */
export function registrationErrorMessage(
  lang: "ko" | "en",
  failure: RegistrationFailure,
  labels: Record<string, string>,
  generic: string,
): string {
  const ko = lang === "ko";
  if (!failure) {
    return ko
      ? "저장됐는지 확인하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요."
      : "We couldn't confirm that this was saved. Check your connection and try again.";
  }
  if (failure.status === 401) {
    return ko ? "로그인이 만료됐어요. 다시 로그인한 뒤 등록해 주세요." : "You've been signed out. Sign in again to register your pet.";
  }
  if (failure.error === "photo_save_failed") {
    return ko
      ? "아이는 등록됐지만 체험에서 쓴 사진을 옮기지 못했어요. 다시 시도해 주세요."
      : "Your pet was registered, but the photo from your trial didn't transfer. Please try again.";
  }
  if (failure.status === 400) {
    const label = failure.field && Object.hasOwn(labels, failure.field) ? labels[failure.field] : null;
    if (label) return ko ? `‘${label}’ 내용을 저장할 수 없어요. 내용을 확인해 주세요.` : `“${label}” can't be saved as entered. Please check it.`;
    return ko ? "입력한 내용 중 저장할 수 없는 부분이 있어요. 내용을 확인해 주세요." : "Some of the details can't be saved as entered. Please check them.";
  }
  return generic;
}

"use client";

import { LocaleProvider } from "@/components/locale-provider";
import { NoticeToast } from "@/components/notice-toast";

export function Providers({ children }: { children: React.ReactNode }) {
  return <LocaleProvider>{children}<NoticeToast /></LocaleProvider>;
}

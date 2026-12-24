import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { RememberPet } from "@/components/remember-pet";
import { Providers } from "./providers";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site-url";
import marcellus from "@/fonts/google/Marcellus/Marcellus.module.css";
import playfair from "@/fonts/google/Playfair_Display/Playfair_Display.module.css";
import cormorant from "@/fonts/google/Cormorant_Garamond/Cormorant_Garamond.module.css";
import inter from "@/fonts/google/Inter/Inter.module.css";
import courierPrime from "@/fonts/google/Courier_Prime/Courier_Prime.module.css";
import notoSerifKr from "@/fonts/google/Noto_Serif_KR/Noto_Serif_KR.module.css";
import nanumMyeongjo from "@/fonts/google/Nanum_Myeongjo/Nanum_Myeongjo.module.css";
import notoSansKr from "@/fonts/google/Noto_Sans_KR/Noto_Sans_KR.module.css";
import nanumPen from "@/fonts/google/Nanum_Pen_Script/Nanum_Pen_Script.module.css";
import { preloadSiteFonts } from "@/fonts/preload";
import "./globals.css";

/** 프로덕션에서 오래된 정적 HTML이 남지 않도록 (Vercel 엣지·프리렌더 갱신) */
export const dynamic = "force-dynamic";
export const revalidate = 0;

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "Soul Trace",
      alternateName: "소울트레이스",
      url: SITE_URL,
      inLanguage: ["ko", "en"],
      description: SITE_DESCRIPTION,
    },
    {
      "@type": "WebApplication",
      name: "Soul Trace",
      applicationCategory: "LifestyleApplication",
      operatingSystem: "Web",
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      isPartOf: { "@type": "Brand", name: "Eternal Beam" },
    },
  ],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s | 소울트레이스",
  },
  description: SITE_DESCRIPTION,
  applicationName: "Soul Trace",
  keywords: [
    "Soul Trace",
    "소울트레이스",
    "반려동물 편지",
    "추억 편지",
    "이터널빔",
    "Eternal Beam",
  ],
  robots: { index: true, follow: true },
  alternates: {
    canonical: "/",
    languages: {
      ko: "/",
      en: "/",
      "x-default": "/",
    },
  },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    alternateLocale: ["en_US"],
    url: SITE_URL,
    siteName: "Soul Trace",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: "/og-cover.png",
        width: 1200,
        height: 630,
        alt: "Soul Trace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/og-cover.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  preloadSiteFonts();
  return (
    <html
      lang="ko"
      translate="no"
      suppressHydrationWarning
      className={`${marcellus.variable} ${playfair.variable} ${cormorant.variable} ${inter.variable} ${courierPrime.variable} ${notoSerifKr.variable} ${nanumMyeongjo.variable} ${notoSansKr.variable} ${nanumPen.variable} notranslate h-full antialiased [text-size-adjust:100%]`}
    >
      <body className="font-ko min-h-full flex flex-col bg-[#e7f0f4] text-[#1e4d3a]">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <Providers>{children}</Providers>
        <Suspense fallback={null}>
          <RememberPet />
        </Suspense>
      </body>
    </html>
  );
}

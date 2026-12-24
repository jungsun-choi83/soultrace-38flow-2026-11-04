"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { polaroidOccasionItem } from "@/lib/polaroid-theme-catalog";

type Props = {
  onReady?: (success: boolean) => void;
  polaroidRef: RefObject<HTMLDivElement | null>;
  imageUrl: string;
  petName: string;
  occasionId: string | null;
  themeTitle?: string;
  createdAt: string;
  lang: "ko" | "en";
};

// The visible print is also the PNG source. Keep the full-resolution plate
// intact, including the edges of a manually positioned composition.
export function CompositionPrint({ polaroidRef, imageUrl, petName, occasionId, themeTitle, createdAt, lang, onReady }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const theme = occasionId ? polaroidOccasionItem(occasionId) : null;
  const label = themeTitle ?? (theme ? (lang === "ko" ? theme.titleKo : theme.titleEn) : occasionId);
  const title = [petName, label].filter(Boolean).join(", ");
  const date = new Date(createdAt);
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join(".");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const image = new Image();
    image.src = imageUrl;
    delete canvas.dataset.ready;
    void Promise.all([image.decode(), document.fonts.ready]).then(() => {
      if (cancelled) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas_unavailable");
      const width = 1536;
      const height = Math.round(width * image.naturalHeight / image.naturalWidth);
      canvas.width = width + 144;
      canvas.height = height + 404;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 72, 72, width, height);
      ctx.fillStyle = "#2F352D";
      ctx.textAlign = "center";
      const family = getComputedStyle(canvas).fontFamily;
      let size = 82;
      do {
        ctx.font = "600 " + size-- + "px " + family;
      } while (ctx.measureText(title).width > width && size > 40);
      ctx.fillText(title, canvas.width / 2, height + 211, width);
      ctx.fillStyle = "#686B62";
      ctx.font = "50px monospace";
      ctx.letterSpacing = "5px";
      ctx.fillText("SOUL TRACE · " + stamp, canvas.width / 2, height + 306);
      canvas.dataset.ready = "true";
      setFailed(false);
      onReady?.(true);
    }).catch(() => {
      if (cancelled) return;
      setFailed(true);
      onReady?.(false);
    });
    return () => { cancelled = true; };
  }, [imageUrl, title, stamp, onReady]);

  return (
    <div ref={polaroidRef} className="mx-auto w-full max-w-[368px] rotate-1 rounded-sm border border-[#E5DFD3] bg-white shadow-md">
      <figure>
        <canvas ref={canvasRef} data-composition-print="" aria-hidden="true" className="font-ko block h-auto w-full" />
        <figcaption className="sr-only">{title} · SOUL TRACE · {stamp}</figcaption>
        {failed && <p role="alert" className="p-4 text-center text-sm text-[#713C32]">{lang === "ko" ? "이미지를 열 수 없어요." : "Unable to load the illustration."}</p>}
      </figure>
    </div>
  );
}

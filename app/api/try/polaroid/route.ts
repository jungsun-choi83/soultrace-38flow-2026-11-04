import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";

import { trialPlateSrc } from "@/components/trial-theme-scene";
import { isFreeStyle, trialLedger, type FreeStyle, type TrialActor } from "@/lib/pet-free-trial";
import { isUuid } from "@/lib/pet-first-archive";
import { generateTrialPolaroidImage, isTrialTheme, type TrialThemeId } from "@/lib/trial-polaroid-ai";
import { freeTrialPersistenceEnabled, handleDurableFreeTrial } from "@/lib/free-trial-persistence-server";
import { cropToAspect, parsePolaroidComposition, POLAROID_OUTPUT_SIZES } from "@/lib/polaroid-composition";
import { NextResponse } from "next/server";
import OpenAI from "openai";

export const maxDuration = 120;

const COOKIE = "st_guest_trial";
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const artworkStore = globalThis as typeof globalThis & { __soultraceTrialArt?: Map<string, string> };

function savedArtwork() {
  artworkStore.__soultraceTrialArt ??= new Map();
  return artworkStore.__soultraceTrialArt;
}

function actorFrom(guestSessionId: string): TrialActor {
  return { userId: null, guestSessionId };
}

async function plateReference(style: FreeStyle, theme: TrialThemeId, aspectRatio: "3:4" | "1:1" | "4:5") {
  const src = trialPlateSrc(style, theme);
  if (!src) return null;
  const file = path.join(process.cwd(), "public", ...src.split("/").filter(Boolean));
  const bytes = await readFile(file);
  const metadata = await sharp(bytes).metadata();
  if (!metadata.width || !metadata.height) return null;
  const crop = cropToAspect(metadata.width, metadata.height, aspectRatio);
  const output = POLAROID_OUTPUT_SIZES[aspectRatio];
  const cropped = await sharp(bytes).extract(crop).resize(output.width, output.height).jpeg({ quality: 90 }).toBuffer();
  const copy = new ArrayBuffer(cropped.byteLength);
  new Uint8Array(copy).set(cropped);
  return { bytes: copy, name: path.basename(file), type: "image/jpeg" };
}

export async function POST(request: Request) {
  const form = await request.formData();
  const style = form.get("style");
  const theme = String(form.get("occasionId") ?? "");
  const name = String(form.get("petName") ?? "");
  const lifeStatus = String(form.get("lifeStatus") ?? "living");
  const key = String(form.get("idempotencyKey") ?? "");
  const requestedPet = String(form.get("petId") ?? "");
  const photo = form.get("photo");
  const composition = parsePolaroidComposition(form);
  if (!isFreeStyle(style) || !isTrialTheme(theme) || !composition || (lifeStatus !== "living" && lifeStatus !== "memorial") || !(photo instanceof File) || !PHOTO_TYPES.has(photo.type) || photo.size < 1 || photo.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }

  if (freeTrialPersistenceEnabled()) {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const plate = await plateReference(style, theme, composition.aspectRatio);
    if (!apiKey || !plate) return NextResponse.json({ error: "generation_unavailable" }, { status: 503 });
    return handleDurableFreeTrial({ request, name, style, theme, lifeStatus, idempotencyKey: key, photo, plate, composition });
  }

  const cookieValue = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const guestSessionId = cookieValue && isUuid(cookieValue) ? cookieValue : crypto.randomUUID();
  const shouldSetGuestCookie = guestSessionId !== cookieValue;
  const jsonResponse = (body: unknown, status = 200) => {
    const response = NextResponse.json(body, { status });
    if (shouldSetGuestCookie) {
      response.cookies.set(COOKIE, guestSessionId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 });
    }
    return response;
  };
  const actor = actorFrom(guestSessionId);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const book = trialLedger();
  const photoBytes = await photo.arrayBuffer();
  const requestFingerprint = createHash("sha256").update(JSON.stringify({
    style, theme, name: name.trim().replace(/\s+/g, " "), photo: createHash("sha256").update(new Uint8Array(photoBytes)).digest("hex"), composition,
  })).digest("hex");
  const registered = book.registerPet({
    actor,
    name,
    now: Date.now(),
    ipKey: ip,
    petId: isUuid(requestedPet) ? requestedPet : undefined,
  });
  if (!registered.ok) {
    const status = registered.error === "rate_limited" || registered.error === "guest_start_limited" ? 429 : registered.error === "forbidden" ? 404 : 409;
    return jsonResponse({ error: registered.error }, status);
  }
  const reserved = book.reserve({ petId: registered.petId, actor, style, idempotencyKey: key, requestFingerprint });
  if (!reserved.ok) {
    const status = reserved.error === "forbidden" ? 404 : 409;
    return jsonResponse({ error: reserved.error }, status);
  }

  const jobId = reserved.reservation.jobId;
  let image = savedArtwork().get(jobId) ?? null;
  if (!reserved.reservation.replayed) {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const plate = await plateReference(style, theme, composition.aspectRatio);
    if (!plate) {
      book.fail(jobId);
      return jsonResponse({ error: "failed" }, 500);
    }
    if (!apiKey) {
      book.fail(jobId);
      return jsonResponse({ error: "failed" }, 500);
    }
    if (!book.recordGenerationAttempt(ip, Date.now())) {
      book.fail(jobId);
      return jsonResponse({ error: "rate_limited" }, 429);
    }
    try {
      const generated = await generateTrialPolaroidImage({
        openai: new OpenAI({ apiKey }),
        pet: { bytes: photoBytes, name: photo.name || "pet.jpg", type: photo.type },
        plate,
        style,
        theme,
        composition,
      });
      image = generated.imageBase64;
    } catch (error) {
      console.error("[try-polaroid]", error instanceof Error ? error.name : "error");
      image = null;
    }
    if (!image) {
      book.fail(jobId);
      return jsonResponse({ error: "failed" }, 500);
    }
    const charged = book.succeed(jobId);
    if (charged) {
      book.fail(jobId);
      return jsonResponse({ error: "failed" }, 500);
    }
    savedArtwork().set(jobId, image);
  }
  if (!image) return jsonResponse({ error: "failed" }, 500);

  return jsonResponse({
    petId: reserved.reservation.petId,
    jobId,
    style: reserved.reservation.style,
    remaining: book.remaining(reserved.reservation.petId),
    image,
  });
}

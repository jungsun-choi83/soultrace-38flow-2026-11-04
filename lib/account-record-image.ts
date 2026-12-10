type Row = Record<string, unknown>;
type Bundle = { records?: Record<string, unknown>; exportedAt?: string };
type Locale = "ko" | "en";

const COPY = {
  ko: {
    title: "우리의 소중한 기록",
    subtitle: "함께한 시간과 추억을 담았어요",
    living: "함께하고 있어요",
    memorial: "마음에 함께 있어요",
    unspecified: "소중한 가족",
    profile: "아이 정보",
    species: "종류",
    birthday: "생일",
    adopted: "가족이 된 날",
    traits: "성격",
    memories: "추억",
    letters: "편지",
    polaroids: "폴라로이드",
    photos: "사진",
    videos: "영상",
    walks: "산책",
    highlights: "기억하고 싶은 순간",
    empty: "아직 기록을 시작하지 않았어요",
    noPets: "아직 등록된 아이가 없어요",
    created: "만든 날짜",
    story: "SoulTrace에 기록된 소중한 순간들",
  },
  en: {
    title: "Our precious memories",
    subtitle: "A little collection of your time together",
    living: "Here with you",
    memorial: "Forever in your heart",
    unspecified: "Beloved family",
    profile: "A little about them",
    species: "Species",
    birthday: "Birthday",
    adopted: "Joined your family",
    traits: "Personality",
    memories: "Memories",
    letters: "Letters",
    polaroids: "Polaroids",
    photos: "Photos",
    videos: "Videos",
    walks: "Walks",
    highlights: "Moments to remember",
    empty: "Your story is ready for its first memory",
    noPets: "No pets have been added yet",
    created: "Created",
    story: "Precious moments saved with SoulTrace",
  },
} as const;

function rows(records: Record<string, unknown>, key: string): Row[] {
  const value = records[key];
  return Array.isArray(value) ? value.filter((row): row is Row => Boolean(row) && typeof row === "object") : [];
}

function value(row: Row, key: string): string | null {
  const found = row[key];
  return typeof found === "string" && found.trim() ? found.trim() : null;
}

function shortDate(raw: string | null, locale: Locale): string | null {
  if (!raw) return null;
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return raw;
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", { dateStyle: "medium" }).format(date);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else if (!line && ctx.measureText(word).width > maxWidth) {
        let fragment = "";
        for (const character of word) {
          if (fragment && ctx.measureText(fragment + character).width > maxWidth) {
            lines.push(fragment);
            fragment = character;
          } else fragment += character;
        }
        line = fragment;
      } else line = candidate;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

async function firstPetPhoto(records: Record<string, unknown>, petId: string): Promise<ImageBitmap | null> {
  const entries = rows(records, "timelineEntries");
  const assets = rows(records, "timelineAssets");
  const photoEntryIds = new Set(entries
    .filter((entry) => entry.pet_id === petId && entry.kind === "photo")
    .map((entry) => entry.entry_id));
  const timelineAsset = assets.find((asset) => asset.pet_id === petId
    && typeof asset.entry_id === "string" && photoEntryIds.has(asset.entry_id)
    && typeof asset.asset_id === "string" && typeof asset.content_type === "string" && asset.content_type.startsWith("image/"));

  let url: string | null = null;
  if (timelineAsset) {
    url = `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(String(timelineAsset.entry_id))}/assets/${encodeURIComponent(String(timelineAsset.asset_id))}`;
  } else {
    const moment = rows(records, "photoMoments").find((item) => item.pet_id === petId);
    const photo = moment
      ? rows(records, "photos").find((item) => item.moment_id === moment.moment_id && typeof item.photo_id === "string")
      : null;
    if (moment && photo) {
      url = `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(String(moment.moment_id))}/assets/${encodeURIComponent(String(photo.photo_id))}`;
    }
  }
  if (!url) return null;
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return null;
    return await createImageBitmap(await response.blob());
  } catch {
    return null;
  }
}

export async function createAccountRecordsImage(bundle: Bundle, locale: Locale): Promise<Blob> {
  const copy = COPY[locale];
  const records = bundle.records && typeof bundle.records === "object" ? bundle.records : {};
  const pets = rows(records, "pets");
  const canvas = document.createElement("canvas");
  const width = 1200;
  canvas.width = width;
  canvas.height = 1;
  const measure = canvas.getContext("2d");
  if (!measure) throw new Error("canvas_unavailable");

  const margin = 72;
  const cardWidth = width - margin * 2;
  const innerWidth = cardWidth - 72;
  const petLayouts = pets.map((pet) => {
    const petId = value(pet, "pet_id") ?? "";
    const memories = [
      ...rows(records, "timelineEntries").filter((entry) => entry.pet_id === petId),
      ...rows(records, "memories").filter((entry) => entry.pet_id === petId),
    ].sort((a, b) => (Date.parse(value(b, "happened_on") ?? value(b, "created_at") ?? "") || 0)
      - (Date.parse(value(a, "happened_on") ?? value(a, "created_at") ?? "") || 0));
    const details = [
      [copy.species, value(pet, "species")],
      [copy.birthday, shortDate(value(pet, "birthday"), locale)],
      [copy.adopted, shortDate(value(pet, "adopted_on"), locale)],
      [copy.traits, value(pet, "traits")],
    ].filter((item): item is [string, string] => Boolean(item[1]));
    const memoryPreviews = memories.slice(0, 3).map((entry) => {
      const title = value(entry, "title");
      const story = value(entry, "story");
      const date = shortDate(value(entry, "happened_on") ?? value(entry, "created_at"), locale);
      return { heading: [date, title].filter(Boolean).join(" · ") || (locale === "ko" ? "기억" : "Memory"), story: story ?? "" };
    });
    const letterCount = rows(records, "letters").filter((row) => row.pet_id === petId).length
      + rows(records, "legacyLetters").filter((row) => row.pet_id === petId || row.pet_name === pet.pet_name).length;
    const polaroidCount = rows(records, "polaroids").filter((row) => row.pet_id === petId || (!row.pet_id && row.pet_name === pet.pet_name)).length;
    const photoCount = rows(records, "timelineAssets").filter((asset) => asset.pet_id === petId && typeof asset.content_type === "string" && asset.content_type.startsWith("image/")).length
      + rows(records, "photos").filter((photo) => rows(records, "photoMoments").some((moment) => moment.pet_id === petId && moment.moment_id === photo.moment_id)).length;
    const videoCount = rows(records, "timelineAssets").filter((asset) => asset.pet_id === petId && typeof asset.content_type === "string" && asset.content_type.startsWith("video/")).length
      + rows(records, "videos").filter((video) => video.pet_id === petId).length;
    const walks = rows(records, "walks").filter((walk) => walk.pet_id === petId).length;
    const memoryCount = memories.length + rows(records, "photoMoments").filter((moment) => moment.pet_id === petId).length
      + rows(records, "videos").filter((video) => video.pet_id === petId).length;
    const statLabels = [
      `${memoryCount} ${copy.memories}`,
      `${letterCount} ${copy.letters}`,
      `${polaroidCount} ${copy.polaroids}`,
      `${photoCount} ${copy.photos}`,
      `${videoCount} ${copy.videos}`,
      `${walks} ${copy.walks}`,
    ];
    const memoryLines = memoryPreviews.map((item) => {
      measure.font = "16px Arial, 'Malgun Gothic', sans-serif";
      return { heading: item.heading, lines: wrap(measure, item.story || copy.empty, innerWidth - 24) };
    });
    return { pet, petId, details, memoryLines, statLabels, height: 300 + details.length * 32 + memoryLines.reduce((total, item) => total + 62 + Math.min(item.lines.length, 4) * 24, 0) };
  });

  const headerHeight = 245;
  const cardsHeight = petLayouts.reduce((total, item) => total + item.height + 28, 0) || 250;
  const height = headerHeight + cardsHeight + 110;
  if (height > 32000) throw new Error("image_too_long");
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.fillStyle = "#e6f1f2";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255,255,255,.5)";
  for (let index = 0; index < 22; index++) {
    ctx.beginPath();
    ctx.arc((index * 157 + 63) % width, (index * 271 + 35) % height, index % 3 === 0 ? 4 : 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#25574a";
  ctx.textAlign = "center";
  ctx.font = "bold 23px Georgia, serif";
  ctx.fillText("SoulTrace", width / 2, 69);
  ctx.font = "bold 43px Georgia, 'Malgun Gothic', serif";
  ctx.fillText(copy.title, width / 2, 132);
  ctx.fillStyle = "#647c75";
  ctx.font = "20px Arial, 'Malgun Gothic', sans-serif";
  ctx.fillText(copy.subtitle, width / 2, 170);
  const dateLabel = `${copy.created} · ${shortDate(bundle.exportedAt ?? new Date().toISOString(), locale)}`;
  ctx.font = "14px Arial, 'Malgun Gothic', sans-serif";
  ctx.fillText(dateLabel, width / 2, 204);

  if (!petLayouts.length) {
    ctx.fillStyle = "#f6ece1";
    roundedRect(ctx, margin, 260, cardWidth, 190, 28);
    ctx.fill();
    ctx.fillStyle = "#516a5e";
    ctx.font = "24px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(copy.noPets, width / 2, 365);
  }

  let y = headerHeight;
  for (const layout of petLayouts) {
    const pet = layout.pet;
    ctx.fillStyle = "rgba(39,73,65,.08)";
    roundedRect(ctx, margin, y + 8, cardWidth, layout.height, 28);
    ctx.fill();
    ctx.fillStyle = "#fbf2e8";
    roundedRect(ctx, margin, y, cardWidth, layout.height, 28);
    ctx.fill();

    const photo = layout.petId ? await firstPetPhoto(records, layout.petId) : null;
    const photoX = margin + 36;
    const photoY = y + 35;
    ctx.save();
    ctx.beginPath();
    ctx.arc(photoX + 70, photoY + 70, 70, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#d7e5df";
    ctx.fillRect(photoX, photoY, 140, 140);
    if (photo) {
      const scale = Math.max(140 / photo.width, 140 / photo.height);
      const imageWidth = photo.width * scale;
      const imageHeight = photo.height * scale;
      ctx.drawImage(photo, photoX + (140 - imageWidth) / 2, photoY + (140 - imageHeight) / 2, imageWidth, imageHeight);
      photo.close();
    } else {
      ctx.fillStyle = "#6f8469";
      ctx.font = "56px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText((value(pet, "pet_name") ?? "♡").slice(0, 1), photoX + 70, photoY + 89);
    }
    ctx.restore();
    ctx.strokeStyle = "#d5c5a5";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(photoX + 70, photoY + 70, 72, 0, Math.PI * 2);
    ctx.stroke();

    const contentX = margin + 214;
    const contentWidth = cardWidth - 250;
    const name = value(pet, "pet_name") ?? (locale === "ko" ? "우리 아이" : "Your pet");
    ctx.textAlign = "left";
    ctx.fillStyle = "#285748";
    ctx.font = "bold 35px Georgia, 'Malgun Gothic', serif";
    ctx.fillText(name, contentX, y + 69, contentWidth);
    const life = value(pet, "life_status");
    const status = life === "living" ? copy.living : life === "memorial" ? copy.memorial : copy.unspecified;
    ctx.fillStyle = "#75845d";
    ctx.font = "16px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(status, contentX, y + 101, contentWidth);
    ctx.fillStyle = "#526d64";
    ctx.font = "16px Arial, 'Malgun Gothic', sans-serif";
    let detailY = y + 139;
    for (const [label, detail] of layout.details) {
      const lines = wrap(ctx, `${label} · ${detail}`, contentWidth);
      for (const line of lines.slice(0, 2)) {
        ctx.fillText(line, contentX, detailY);
        detailY += 25;
      }
    }

    const statY = Math.max(y + 205, detailY + 8);
    ctx.fillStyle = "#dce9e4";
    roundedRect(ctx, margin + 34, statY, cardWidth - 68, 48, 16);
    ctx.fill();
    ctx.fillStyle = "#536b5e";
    ctx.font = "bold 15px Arial, 'Malgun Gothic', sans-serif";
    const statWidth = (cardWidth - 92) / 3;
    layout.statLabels.forEach((label, index) => {
      const column = index % 3;
      const row = Math.floor(index / 3);
      ctx.textAlign = "center";
      ctx.fillText(label, margin + 46 + column * statWidth + statWidth / 2, statY + 20 + row * 20, statWidth - 10);
    });

    let memoryY = statY + 78;
    if (layout.memoryLines.length) {
      ctx.textAlign = "left";
      ctx.fillStyle = "#285748";
      ctx.font = "bold 18px Arial, 'Malgun Gothic', sans-serif";
      ctx.fillText(copy.highlights, margin + 38, memoryY);
      memoryY += 28;
      for (const item of layout.memoryLines) {
        ctx.fillStyle = "#7b8966";
        ctx.font = "bold 14px Arial, 'Malgun Gothic', sans-serif";
        ctx.fillText(item.heading, margin + 38, memoryY);
        memoryY += 21;
        ctx.fillStyle = "#647c75";
        ctx.font = "15px Arial, 'Malgun Gothic', sans-serif";
        for (const line of item.lines.slice(0, 4)) {
          ctx.fillText(line, margin + 38, memoryY);
          memoryY += 22;
        }
        memoryY += 17;
      }
    }
    y += layout.height + 28;
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#758880";
  ctx.font = "15px Arial, 'Malgun Gothic', sans-serif";
  ctx.fillText(copy.story, width / 2, height - 38);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("image_encode_failed")), "image/png");
  });
}

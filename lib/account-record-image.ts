type Row = Record<string, unknown>;
type Bundle = { records?: Record<string, unknown>; exportedAt?: string };
type Locale = "ko" | "en";
type PhotoRef = { entryId: string; assetId: string; date: string | null; caption: string | null; byteSize: number | null };
type PhotoImage = PhotoRef & { image: ImageBitmap };
type PolaroidRef = { resultId: string; date: string | null };
type PolaroidImage = PolaroidRef & { image: ImageBitmap };
type WrittenMemory = { title: string | null; story: string; date: string | null };
type LetterExcerpt = { title: string | null; body: string; date: string | null };
type VideoPreview = { image: ImageBitmap | null; title: string | null; date: string | null; durationSeconds: number | null };
type PetStory = {
  pet: Row;
  id: string;
  name: string;
  status: "living" | "memorial" | "unspecified";
  species: string | null;
  birthday: string | null;
  joined: string | null;
  remembrance: string | null;
  photos: PhotoRef[];
  polaroids: PolaroidRef[];
  writtenMemories: WrittenMemory[];
  letter: LetterExcerpt | null;
  videoCount: number;
  videoDurations: Record<string, number>;
  video: VideoPreview | null;
  memoryCount: number;
  letterCount: number;
  polaroidCount: number;
  photoCount: number;
  walkCount: number;
  walkDurationSeconds: number | null;
  recentWalkDate: string | null;
};
type RenderPet = Omit<PetStory, "photos" | "polaroids"> & { photos: PhotoImage[]; polaroids: PolaroidImage[] };

const WIDTH = 1440;
const MARGIN = 72;
const CARD_WIDTH = WIDTH - MARGIN * 2;
const INNER_X = MARGIN + 42;
const INNER_WIDTH = CARD_WIDTH - 84;
const MAX_CANVAS_AREA = 18_000_000;
const MAX_CANVAS_DIMENSION = 32_000;
const MIN_OUTPUT_SCALE = 0.58;

const COPY = {
  ko: {
    title: "우리의 소중한 추억",
    subtitle: "함께한 시간을 담은 작은 기록",
    created: "만든 날",
    living: "곁에 함께해요",
    memorial: "마음속에 영원히",
    unspecified: "소중한 우리 아이",
    species: "종류",
    birthday: "생일",
    joined: "가족이 된 날",
    remembrance: "기억하는 날",
    overview: "우리 이야기 한눈에 보기",
    memories: "추억",
    letters: "편지",
    polaroids: "폴라로이드",
    photos: "사진",
    videos: "영상",
    walks: "산책",
    pages: "우리 이야기의 한 페이지",
    savedPhotos: "간직한 사진",
    morePhotos: (count: number) => "소중한 사진 " + count + "장 더 있어요",
    savedPolaroids: "우리의 폴라로이드",
    morePolaroids: (count: number) => "간직한 폴라로이드 " + count + "장 더 있어요",
    written: "글로 남긴 추억",
    letter: "마음에서 온 편지",
    video: "움직이는 순간",
    play: "영상",
    walk: "함께한 산책",
    walkDuration: "총 산책 시간",
    recentWalk: "최근 산책",
    emptyLivingTitle: "우리의 이야기는 이제 시작이에요.",
    emptyLivingBody: "함께 담아갈 작은 순간들이 많이 기다리고 있어요.",
    emptyMemorialTitle: "사랑으로 간직하는 삶의 기억.",
    emptyMemorialBody: "함께한 시간은 조용한 순간까지도 소중해요.",
    emptyUnspecifiedTitle: "간직한 순간이 이야기가 되었어요.",
    emptyUnspecifiedBody: "기록해 둔 소중한 순간들을 오래 간직해요.",
    footerTitle: "작은 순간도 모두 소중해요.",
    footer: "SoulTrace에 간직한 소중한 순간들.",
    highlightNote: "기록에서 고른 소중한 순간",
    noPets: "아직 등록된 아이가 없어요",
    memory: "추억",
    more: (count: number) => "+" + count + " more",
  },
  en: {
    title: "Our precious memories",
    subtitle: "A little collection of your time together",
    created: "Created",
    living: "Here with you",
    memorial: "Forever in your heart",
    unspecified: "Beloved family",
    species: "Species",
    birthday: "Birthday",
    joined: "Joined your family",
    remembrance: "Remembered on",
    overview: "Our story at a glance",
    memories: "Memories",
    letters: "Letters",
    polaroids: "Polaroids",
    photos: "Photos",
    videos: "Videos",
    walks: "Walks",
    pages: "Pages from our story",
    savedPhotos: "Saved photographs",
    morePhotos: (count: number) => `${count} more treasured photos`,
    savedPolaroids: "Our Polaroids",
    morePolaroids: (count: number) => `${count} more treasured Polaroids`,
    written: "Written memories",
    letter: "Letters from the heart",
    video: "A little moving moment",
    play: "VIDEO",
    walk: "A walk together",
    walkDuration: "Total walking time",
    recentWalk: "Most recent walk",
    emptyLivingTitle: "Our story is just beginning.",
    emptyLivingBody: "Many little moments are still waiting to be captured together.",
    emptyMemorialTitle: "A life held close in love.",
    emptyMemorialBody: "The time you shared is precious, even in the quiet moments.",
    emptyUnspecifiedTitle: "The moments you saved are part of your story.",
    emptyUnspecifiedBody: "May the moments you saved stay close for years to come.",
    footerTitle: "Every little moment matters.",
    footer: "Precious moments saved with SoulTrace.",
    highlightNote: "A few keepsakes from your archive",
    noPets: "No pets have been added yet",
    memory: "Memory",
    more: (count: number) => `+${count} more`,
  },
} as const;

type Copy = (typeof COPY)[Locale];

function rows(records: Record<string, unknown>, key: string): Row[] {
  const value = records[key];
  return Array.isArray(value) ? value.filter((row): row is Row => Boolean(row) && typeof row === "object") : [];
}

function text(row: Row, key: string): string | null {
  const found = row[key];
  return typeof found === "string" && found.trim() ? found.trim() : null;
}

function numeric(row: Row, key: string): number | null {
  const found = row[key];
  return typeof found === "number" && Number.isFinite(found) ? found : null;
}

function matchesPet(row: Row, allPets: Row[], petId: string, petName: string) {
  if (row.pet_id === petId) return true;
  if (row.pet_id) return false;
  if (text(row, "pet_name") !== petName) return false;
  return allPets.filter((candidate) => text(candidate, "pet_name") === petName).length === 1;
}

function sortNewest<T extends Row>(items: T[], dateKeys = ["happened_on", "memory_date", "created_at"]) {
  return [...items].sort((a, b) => {
    const date = (row: Row) => {
      for (const key of dateKeys) {
        const found = text(row, key);
        if (found) return Date.parse(found) || 0;
      }
      return 0;
    };
    return date(b) - date(a);
  });
}

function formatDate(raw: string | null, locale: Locale): string | null {
  if (!raw) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00`) : new Date(raw);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "en-US", { dateStyle: "medium" }).format(date);
}

function meaningful(value: string | null) {
  if (!value) return false;
  const normalized = value.trim().toLocaleLowerCase();
  return normalized !== "your story is ready for its first memory";
}

function photoRefsForPet(records: Record<string, unknown>, petId: string) {
  const entries = rows(records, "timelineEntries").filter((entry) => entry.pet_id === petId);
  const entryById = new Map(entries.map((entry) => [text(entry, "entry_id") ?? "", entry]));
  const timelinePhotos = rows(records, "timelineAssets").flatMap((asset) => {
    const entryId = text(asset, "entry_id");
    const entry = entryId ? entryById.get(entryId) : null;
    if (asset.pet_id !== petId || entry?.kind !== "photo" || !text(asset, "content_type")?.startsWith("image/")) return [];
    return [{
      entryId: entryId!,
      assetId: text(asset, "asset_id")!,
      date: text(entry, "happened_on") ?? text(entry, "created_at"),
      caption: text(entry, "story") ?? text(entry, "title"),
      byteSize: numeric(asset, "byte_size"),
      _sort: text(entry, "happened_on") ?? text(entry, "created_at") ?? "",
    }];
  }).filter((photo) => photo.entryId && photo.assetId);

  const moments = rows(records, "photoMoments").filter((moment) => moment.pet_id === petId);
  const momentById = new Map(moments.map((moment) => [text(moment, "moment_id") ?? "", moment]));
  const archivePhotos = rows(records, "photos").flatMap((photo) => {
    const momentId = text(photo, "moment_id");
    const moment = momentId ? momentById.get(momentId) : null;
    if (!momentId || !moment || !text(photo, "photo_id")) return [];
    return [{
      entryId: momentId,
      assetId: text(photo, "photo_id")!,
      date: text(moment, "memory_date") ?? text(moment, "created_at"),
      caption: text(moment, "caption"),
      byteSize: numeric(photo, "byte_size"),
      _sort: text(moment, "memory_date") ?? text(moment, "created_at") ?? "",
    }];
  });
  return [...timelinePhotos, ...archivePhotos]
    .sort((a, b) => (Date.parse(b._sort) || 0) - (Date.parse(a._sort) || 0))
    .filter((photo, index, list) => list.findIndex((candidate) => candidate.assetId === photo.assetId) === index)
    .slice(0, 3)
    .map((photo) => ({ entryId: photo.entryId, assetId: photo.assetId, date: photo.date, caption: photo.caption, byteSize: photo.byteSize }));
}

export function buildAccountRecordStories(bundle: Bundle): PetStory[] {
  const records = bundle.records && typeof bundle.records === "object" ? bundle.records : {};
  const pets = rows(records, "pets");
  return pets.map((pet) => {
    const id = text(pet, "pet_id") ?? "";
    const name = text(pet, "pet_name") ?? "";
    const timeline = rows(records, "timelineEntries").filter((entry) => entry.pet_id === id);
    const storedMemories = rows(records, "memories").filter((entry) => entry.pet_id === id);
  const writtenMemories: WrittenMemory[] = sortNewest([...timeline.filter((entry) => entry.kind === "text"), ...storedMemories])
      .flatMap((entry) => {
        const title = text(entry, "title");
        const story = text(entry, "story");
        if (!meaningful(title) && !meaningful(story)) return [];
        return [{ title: meaningful(title) ? title : null, story: meaningful(story) ? story! : "", date: text(entry, "happened_on") ?? text(entry, "memory_date") ?? text(entry, "created_at") }];
      })
      .slice(0, 3);

    const letterRows = [
      ...rows(records, "letters").filter((row) => row.pet_id === id),
      ...rows(records, "legacyLetters").filter((row) => matchesPet(row, pets, id, name)),
    ];
    const letter = sortNewest(letterRows)
      .map((row) => ({ title: text(row, "letter_title"), body: text(row, "generated_letter") ?? "", date: text(row, "created_at") }))
      .find((item) => meaningful(item.body) && item.body.length > 0) ?? null;

    const polaroidRows = rows(records, "polaroids").filter((row) => matchesPet(row, pets, id, name));
    const polaroidRefs = sortNewest(polaroidRows).flatMap((row) => {
      const resultId = text(row, "result_id");
      return resultId ? [{ resultId, date: text(row, "created_at") }] : [];
    });
    const videoCount = rows(records, "timelineAssets").filter((asset) => asset.pet_id === id && text(asset, "content_type")?.startsWith("video/")).length
      + rows(records, "videos").filter((video) => video.pet_id === id).length;
    const videoDurations = Object.fromEntries(rows(records, "videos")
      .filter((video) => video.pet_id === id)
      .flatMap((video) => {
        const videoId = text(video, "video_id"); const duration = numeric(video, "duration_seconds");
        return videoId && duration !== null && duration > 0 ? [[videoId, duration]] : [];
      }));
    const photoCount = rows(records, "timelineAssets").filter((asset) => asset.pet_id === id && text(asset, "content_type")?.startsWith("image/")).length
      + rows(records, "photos").filter((photo) => rows(records, "photoMoments").some((moment) => moment.pet_id === id && moment.moment_id === photo.moment_id)).length;
    const memories = [...timeline, ...storedMemories];
    const letterCount = letterRows.length;
    const walkRows = rows(records, "walks").filter((walk) => walk.pet_id === id);
    const activityByWalk = new Map(rows(records, "walkActivity").filter((activity) => activity.pet_id === id).map((activity) => [text(activity, "walk_id") ?? "", activity]));
    const durations = walkRows.map((walk) => {
      const activity = activityByWalk.get(text(walk, "walk_id") ?? "");
      const measured = activity ? numeric(activity, "walking_seconds") : null;
      if (measured !== null && measured > 0) return measured;
      const duration = numeric(walk, "duration_seconds");
      if (duration !== null && duration > 0) return duration;
      const from = text(walk, "started_at");
      const to = text(walk, "ended_at");
      const seconds = from && to ? (Date.parse(to) - Date.parse(from)) / 1000 : NaN;
      return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
    }).filter((duration): duration is number => duration !== null);
    const recentWalk = sortNewest(walkRows, ["started_at", "created_at"])[0];
    const lifeStatus = text(pet, "life_status");

    return {
      pet,
      id,
      name,
      status: lifeStatus === "living" || lifeStatus === "memorial" ? lifeStatus : "unspecified",
      species: text(pet, "species"),
      birthday: text(pet, "birthday"),
      joined: text(pet, "adopted_on"),
      remembrance: text(pet, "memorial_date"),
      photos: photoRefsForPet(records, id),
      polaroids: polaroidRefs.slice(0, 3),
      writtenMemories,
      letter,
      videoCount,
      videoDurations,
      video: null,
      memoryCount: memories.length + rows(records, "photoMoments").filter((moment) => moment.pet_id === id).length
        + rows(records, "videos").filter((video) => video.pet_id === id).length,
      letterCount,
      polaroidCount: polaroidRows.length,
      photoCount,
      walkCount: walkRows.length,
      walkDurationSeconds: durations.length ? durations.reduce((sum, duration) => sum + duration, 0) : null,
      recentWalkDate: recentWalk ? text(recentWalk, "started_at") ?? text(recentWalk, "created_at") : null,
    };
  });
}

export function accountRecordsCanvasSize(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new Error("invalid_canvas_size");
  const scale = Math.min(1, MAX_CANVAS_DIMENSION / width, MAX_CANVAS_DIMENSION / height, Math.sqrt(MAX_CANVAS_AREA / (width * height)));
  if (scale < MIN_OUTPUT_SCALE) throw new Error("image_too_long");
  return { width: Math.floor(width * scale), height: Math.floor(height * scale), scale };
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function wrap(ctx: CanvasRenderingContext2D, raw: string, maxWidth: number): string[] {
  const result: string[] = [];
  for (const paragraph of raw.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { result.push(""); continue; }
    let line = "";
    for (const word of words) {
      if (!line && ctx.measureText(word).width > maxWidth) {
        let segment = "";
        for (const character of word) {
          if (segment && ctx.measureText(segment + character).width > maxWidth) { result.push(segment); segment = character; }
          else segment += character;
        }
        line = segment;
      } else if (line && ctx.measureText(`${line} ${word}`).width > maxWidth) { result.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    if (line) result.push(line);
  }
  return result;
}

function drawTextBlock(ctx: CanvasRenderingContext2D, content: string, x: number, y: number, width: number, lineHeight: number, maxLines: number, color: string, font: string) {
  ctx.fillStyle = color;
  ctx.font = font;
  const lines = wrap(ctx, content, width);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines && shown.length) shown[shown.length - 1] = shown[shown.length - 1].replace(/[.]+$/u, "") + "...";
  shown.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return shown.length * lineHeight;
}

function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1, color = "#8aa08a") {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 28); ctx.quadraticCurveTo(1, 8, 27, 0);
  ctx.stroke();
  ctx.fillStyle = "#dce6d8";
  for (const [lx, ly, angle] of [[7, 20, -0.8], [14, 12, -0.5], [20, 6, -0.25]] as const) {
    ctx.save(); ctx.translate(lx, ly); ctx.rotate(angle);
    ctx.beginPath(); ctx.ellipse(0, 0, 4, 9, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.restore();
}

function drawPaw(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save(); ctx.fillStyle = color;
  ctx.beginPath(); ctx.ellipse(x, y + size * 0.22, size * 0.26, size * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  for (const [dx, dy] of [[-0.25, -0.1], [-0.08, -0.29], [0.12, -0.27], [0.3, -0.08]]) {
    ctx.beginPath(); ctx.arc(x + dx * size, y + dy * size, size * 0.105, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 32, size / 32); ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(16, 29); ctx.bezierCurveTo(13, 26, 2, 19, 2, 10); ctx.bezierCurveTo(2, 2, 12, 0, 16, 7); ctx.bezierCurveTo(20, 0, 30, 2, 30, 10); ctx.bezierCurveTo(30, 19, 19, 26, 16, 29); ctx.fill(); ctx.restore();
}

function drawSectionTitle(ctx: CanvasRenderingContext2D, title: string, y: number, note?: string) {
  ctx.textAlign = "left";
  ctx.fillStyle = "#315c4d";
  ctx.font = "bold 22px Georgia, 'Malgun Gothic', serif";
  ctx.fillText(title, INNER_X, y);
  const titleWidth = ctx.measureText(title).width;
  if (note) {
    ctx.fillStyle = "#89927e";
    ctx.font = "italic 16px cursive, 'Malgun Gothic', sans-serif";
    ctx.fillText(note, Math.min(INNER_X + titleWidth + 14, WIDTH - MARGIN - 310), y);
  }
}

function icon(ctx: CanvasRenderingContext2D, kind: number, x: number, y: number) {
  ctx.save(); ctx.translate(x, y); ctx.strokeStyle = "#68836d"; ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath();
  if (kind === 0) { ctx.moveTo(0, 9); ctx.bezierCurveTo(-8, 2, -6, -5, 0, 0); ctx.bezierCurveTo(6, -5, 8, 2, 0, 9); }
  if (kind === 1) { ctx.rect(-8, -6, 16, 12); ctx.moveTo(-7, -4); ctx.lineTo(0, 1); ctx.lineTo(7, -4); }
  if (kind === 2) { ctx.rect(-7, -8, 14, 17); ctx.moveTo(-4, 5); ctx.lineTo(4, 5); }
  if (kind === 3) { ctx.rect(-8, -6, 16, 12); ctx.arc(4, -3, 1, 0, Math.PI * 2); ctx.moveTo(-5, 4); ctx.lineTo(-1, 0); ctx.lineTo(2, 3); ctx.lineTo(5, 0); }
  if (kind === 4) { ctx.roundRect(-8, -6, 16, 12, 2); ctx.moveTo(-2, -3); ctx.lineTo(3, 0); ctx.lineTo(-2, 3); ctx.closePath(); }
  if (kind === 5) { ctx.arc(0, 1, 6, Math.PI, 0); ctx.lineTo(7, 4); ctx.arc(4, 4, 3, 0, Math.PI); ctx.lineTo(-7, 4); ctx.arc(-4, 4, 3, 0, Math.PI); }
  ctx.stroke(); ctx.restore();
}

function drawStatRow(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  const stats = [
    [copy.memories, "Memory", pet.memoryCount], [copy.letters, "Letter", pet.letterCount], [copy.polaroids, "Polaroid", pet.polaroidCount],
    [copy.photos, "Photo", pet.photoCount], [copy.videos, "Video", pet.videoCount], [copy.walks, "Walk", pet.walkCount],
  ] as const;
  const gap = 10;
  const cellW = (INNER_WIDTH - 2 * gap) / 3;
  ctx.fillStyle = "#edf2e9"; roundedRect(ctx, INNER_X, y, INNER_WIDTH, 116, 20); ctx.fill();
  stats.forEach(([label, singular, count], index) => {
    const column = index % 3; const row = Math.floor(index / 3);
    const x = INNER_X + column * (cellW + gap); const cellY = y + 10 + row * 48;
    icon(ctx, index, x + 22, cellY + 18);
    const one = locale === "en" && count === 1;
    ctx.textAlign = "left"; ctx.fillStyle = "#526d64";
    ctx.font = "bold 16px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(`${count}`, x + 42, cellY + 16);
    ctx.font = "15px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(one ? singular : label, x + 42 + Math.min(24, String(count).length * 9), cellY + 16, cellW - 55);
  });
}

function drawImageFit(ctx: CanvasRenderingContext2D, image: ImageBitmap, x: number, y: number, width: number, height: number, fit: "contain" | "cover" = "contain") {
  const scale = fit === "cover" ? Math.max(width / image.width, height / image.height) : Math.min(width / image.width, height / image.height);
  const w = image.width * scale; const h = image.height * scale;
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

function drawPhotoGrid(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  if (!pet.photos.length) return 0;
  drawSectionTitle(ctx, copy.savedPhotos, y + 20);
  const titleY = y + 42;
  const gap = 18; const cardW = (INNER_WIDTH - gap * 2) / 3;
  const gridStart = INNER_X + (INNER_WIDTH - (pet.photos.length * cardW + (pet.photos.length - 1) * gap)) / 2;
  const imageH = 204;
  pet.photos.forEach((photo, index) => {
    const x = gridStart + index * (cardW + gap); const cardY = titleY + 24;
    ctx.save(); ctx.shadowColor = "rgba(33,65,51,.10)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
    ctx.fillStyle = "#fffefa"; roundedRect(ctx, x, cardY, cardW, 278, 10); ctx.fill(); ctx.restore();
    ctx.fillStyle = "#f2efe6"; ctx.fillRect(x + 10, cardY + 10, cardW - 20, imageH);
    drawImageFit(ctx, photo.image, x + 10, cardY + 10, cardW - 20, imageH, "contain");
    ctx.fillStyle = "#4b5f51"; ctx.font = "14px Arial, 'Malgun Gothic', sans-serif"; ctx.textAlign = "left";
    const caption = photo.caption;
    if (caption) drawTextBlock(ctx, caption, x + 14, cardY + 235, cardW - 28, 18, 2, "#536b5e", "14px Arial, 'Malgun Gothic', sans-serif");
    const date = formatDate(photo.date, locale);
    if (date) { ctx.fillStyle = "#8a9588"; ctx.font = "12px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(date, x + 14, cardY + 274, cardW - 28); }
  });
  const extra = Math.max(0, pet.photoCount - pet.photos.length);
  if (extra > 0) { ctx.fillStyle = "#748875"; ctx.font = "italic 16px cursive, 'Malgun Gothic', sans-serif"; ctx.textAlign = "right"; ctx.fillText(copy.morePhotos(extra), INNER_X + INNER_WIDTH, titleY + 324); }
  return pet.photoCount > pet.photos.length ? 382 : 362;
}

function drawPolaroids(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  if (!pet.polaroids.length) return 0;
  drawSectionTitle(ctx, copy.savedPolaroids, y + 20);
  const top = y + 42; const gap = 24; const cardW = 250;
  const gridStart = INNER_X + (INNER_WIDTH - (pet.polaroids.length * cardW + (pet.polaroids.length - 1) * gap)) / 2;
  const heights = pet.polaroids.map((p) => Math.min(320, (cardW - 24) * p.image.height / p.image.width));
  const maxImageHeight = Math.max(...heights, 180);
  pet.polaroids.forEach((polaroid, index) => {
    const x = gridStart + index * (cardW + gap); const boxH = maxImageHeight + 54;
    ctx.save(); ctx.shadowColor = "rgba(33,65,51,.12)"; ctx.shadowBlur = 13; ctx.shadowOffsetY = 6;
    ctx.fillStyle = "#fffefa"; ctx.fillRect(x, top, cardW, boxH); ctx.restore();
    drawImageFit(ctx, polaroid.image, x + 12, top + 12, cardW - 24, maxImageHeight, "contain");
    const date = formatDate(polaroid.date, locale);
    if (date) { ctx.textAlign = "center"; ctx.fillStyle = "#68786b"; ctx.font = "12px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(date, x + cardW / 2, top + maxImageHeight + 39, cardW - 18); }
    if (index === 0) drawTape(ctx, x + 18, top - 5, -0.08);
  });
  const extra = Math.max(0, pet.polaroidCount - pet.polaroids.length);
  if (extra > 0) { ctx.textAlign = "right"; ctx.fillStyle = "#748875"; ctx.font = "italic 16px cursive, 'Malgun Gothic', sans-serif"; ctx.fillText(copy.morePolaroids(extra), INNER_X + INNER_WIDTH, top + maxImageHeight + 77); }
  return maxImageHeight + (extra ? 116 : 98);
}

function drawTape(ctx: CanvasRenderingContext2D, x: number, y: number, rotation: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rotation); ctx.fillStyle = "rgba(215,204,157,.62)"; ctx.fillRect(0, 0, 78, 16); ctx.restore();
}

function drawWrittenMemories(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  if (!pet.writtenMemories.length) return 0;
  drawSectionTitle(ctx, copy.written, y + 20);
  const top = y + 42; const gap = 14; const cardW = (INNER_WIDTH - gap * 2) / 3;
  const gridStart = INNER_X + (INNER_WIDTH - (pet.writtenMemories.length * cardW + (pet.writtenMemories.length - 1) * gap)) / 2;
  const lineCounts = pet.writtenMemories.map((memory) => {
    ctx.font = "15px Arial, 'Malgun Gothic', sans-serif";
    return memory.story ? Math.min(3, wrap(ctx, memory.story, cardW - 36).length) : 0;
  });
  const height = Math.max(86, ...lineCounts.map((count) => 66 + count * 20));
  pet.writtenMemories.forEach((memory, index) => {
    const x = gridStart + index * (cardW + gap);
    ctx.fillStyle = "#f2f4eb"; roundedRect(ctx, x, top, cardW, height, 15); ctx.fill();
    ctx.fillStyle = "#789077"; ctx.font = "italic 13px cursive, 'Malgun Gothic', sans-serif"; ctx.textAlign = "left";
    ctx.fillText(memory.title ?? copy.memory, x + 18, top + 24, cardW - 36);
    const date = formatDate(memory.date, locale);
    if (date) { ctx.fillStyle = "#89927e"; ctx.font = "11px Arial, 'Malgun Gothic', sans-serif"; ctx.textAlign = "right"; ctx.fillText(date, x + cardW - 18, top + 24, cardW - 40); }
    if (memory.story) drawTextBlock(ctx, memory.story, x + 18, top + 50, cardW - 36, 20, 3, "#52655a", "15px Arial, 'Malgun Gothic', sans-serif");
  });
  return height + 62;
}

export function accountRecordLetterExcerpt(body: string, max = 280) {
  const clean = body.replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max).replace(/\s+\S*$/, "") + "..." : clean;
}

function drawLetter(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  if (!pet.letter) return 0;
  drawSectionTitle(ctx, copy.letter, y + 20);
  const top = y + 42; const excerpt = accountRecordLetterExcerpt(pet.letter.body);
  ctx.font = "italic 18px Georgia, 'Malgun Gothic', serif";
  const lines = wrap(ctx, excerpt, INNER_WIDTH - 68);
  const shown = Math.min(5, lines.length); const height = 72 + shown * 27;
  ctx.fillStyle = "#f7f0df"; roundedRect(ctx, INNER_X, top, INNER_WIDTH, height, 16); ctx.fill();
  drawTape(ctx, INNER_X + 32, top - 7, 0.04);
  ctx.fillStyle = "#7a8069"; ctx.font = "italic 14px cursive, 'Malgun Gothic', sans-serif"; ctx.textAlign = "left";
  if (pet.letter.title) ctx.fillText(pet.letter.title, INNER_X + 30, top + 33, INNER_WIDTH - 60);
  const date = formatDate(pet.letter.date, locale);
  if (date) { ctx.textAlign = "right"; ctx.fillStyle = "#91927d"; ctx.font = "12px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(date, INNER_X + INNER_WIDTH - 28, top + 33); }
  ctx.textAlign = "left";
  drawTextBlock(ctx, excerpt, INNER_X + 30, top + 64, INNER_WIDTH - 60, 27, 5, "#4e6155", "italic 18px Georgia, 'Malgun Gothic', serif");
  return height + 62;
}

function formatDuration(seconds: number, locale: Locale) {
  if (seconds < 60) return locale === "ko" ? `${Math.floor(seconds)}초` : `${Math.floor(seconds)} sec`;
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60); const minutes = totalMinutes % 60;
  if (locale === "ko") return hours ? String(hours) + "시간 " + String(minutes) + "분" : String(totalMinutes) + "분";
  return hours ? `${hours} hr ${minutes} min` : `${totalMinutes} min`;
}

function drawVideo(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  if (!pet.videoCount) return 0;
  const top = y;
  drawSectionTitle(ctx, copy.video, top + 20);
  const cardY = top + 44; const cardW = Math.min(390, INNER_WIDTH * 0.48); const cardH = 188;
  ctx.fillStyle = "#e9eee7"; roundedRect(ctx, INNER_X, cardY, cardW, cardH, 16); ctx.fill();
  if (pet.video?.image) drawImageFit(ctx, pet.video.image, INNER_X + 8, cardY + 8, cardW - 16, cardH - 16, "cover");
  else {
    ctx.fillStyle = "#d7e2d9"; roundedRect(ctx, INNER_X + 8, cardY + 8, cardW - 16, cardH - 16, 12); ctx.fill();
    drawPaw(ctx, INNER_X + cardW / 2, cardY + 82, 36, "rgba(76,107,87,.36)");
  }
  ctx.fillStyle = "rgba(27,50,40,.78)"; roundedRect(ctx, INNER_X + 19, cardY + cardH - 45, 78, 28, 14); ctx.fill();
  ctx.fillStyle = "#fffefa"; ctx.font = "bold 11px Arial, sans-serif"; ctx.textAlign = "center"; ctx.fillText(copy.play, INNER_X + 58, cardY + cardH - 27);
  if (pet.video?.durationSeconds) { ctx.textAlign = "right"; ctx.fillText(formatDuration(pet.video.durationSeconds, locale), INNER_X + cardW - 20, cardY + cardH - 27); }
  const caption = pet.video?.title; const date = formatDate(pet.video?.date ?? null, locale);
  if (caption || date) {
    ctx.textAlign = "left"; ctx.fillStyle = "#536b5e"; ctx.font = "14px Arial, 'Malgun Gothic', sans-serif";
    if (caption) ctx.fillText(caption, INNER_X, cardY + cardH + 22, cardW);
    if (date) { ctx.fillStyle = "#89927e"; ctx.font = "12px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(date, INNER_X, cardY + cardH + (caption ? 42 : 22), cardW); }
  }
  return cardH + 112;
}

function drawWalk(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  if (!pet.walkCount) return 0;
  drawSectionTitle(ctx, copy.walk, y + 20);
  const top = y + 44; const height = 112;
  ctx.fillStyle = "#eaf1e9"; roundedRect(ctx, INNER_X, top, INNER_WIDTH, height, 18); ctx.fill();
  drawPaw(ctx, INNER_X + 40, top + 42, 35, "#79927d");
  ctx.textAlign = "left"; ctx.fillStyle = "#315c4d"; ctx.font = "bold 22px Georgia, 'Malgun Gothic', serif";
  ctx.fillText(`${pet.walkCount} ${pet.walkCount === 1 && locale === "en" ? "walk" : copy.walks.toLocaleLowerCase()}`, INNER_X + 78, top + 39);
  let lineY = top + 68;
  if (pet.walkDurationSeconds !== null) {
    ctx.fillStyle = "#64776b"; ctx.font = "14px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(`${copy.walkDuration}: ${formatDuration(pet.walkDurationSeconds, locale)}`, INNER_X + 78, lineY); lineY += 22;
  }
  const date = formatDate(pet.recentWalkDate, locale);
  if (date) { ctx.fillStyle = "#7f8e80"; ctx.font = "13px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(`${copy.recentWalk}: ${date}`, INNER_X + 78, lineY); }
  return height + 62;
}

function hasStoryContent(pet: PetStory) {
  return pet.photos.length > 0 || pet.polaroids.length > 0 || pet.writtenMemories.length > 0 || Boolean(pet.letter) || pet.videoCount > 0 || pet.walkCount > 0;
}

function petSectionHeight(pet: RenderPet) {
  let height = 482;
  if (!hasStoryContent(pet)) return 558;
  if (pet.photos.length) height += pet.photoCount > pet.photos.length ? 382 : 362;
  if (pet.polaroids.length) {
    const imageHeight = Math.min(320, Math.max(...pet.polaroids.map((p) => (250 - 24) * p.image.height / p.image.width), 180));
    height += imageHeight + (pet.polaroidCount > pet.polaroids.length ? 140 : 112);
  }
  if (pet.writtenMemories.length) {
    const cardW = (INNER_WIDTH - 28) / 3;
    const lines = pet.writtenMemories.map((memory) => {
      const measure = document.createElement("canvas").getContext("2d");
      if (!measure || !memory.story) return 0;
      measure.font = "15px Arial, 'Malgun Gothic', sans-serif";
      return Math.min(3, wrap(measure, memory.story, cardW - 36).length);
    });
    height += Math.max(86, ...lines.map((count) => 66 + count * 20)) + 60;
  }
  if (pet.letter) {
    const measure = document.createElement("canvas").getContext("2d");
    if (measure) { measure.font = "italic 18px Georgia, 'Malgun Gothic', serif"; height += 72 + Math.min(5, wrap(measure, accountRecordLetterExcerpt(pet.letter.body), INNER_WIDTH - 68).length) * 27 + 60; }
  }
  if (pet.videoCount) height += 300;
  if (pet.walkCount) height += 174;
  return height;
}

async function cropCenter(image: ImageBitmap, width: number, height: number) {
  const scale = Math.min(1, width / image.width, height / image.height);
  const w = Math.max(1, Math.round(image.width * scale)); const h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  const context = canvas.getContext("2d");
  if (!context) return image;
  drawImageFit(context, image, 0, 0, w, h, "contain");
  const reduced = await createImageBitmap(canvas);
  image.close();
  return reduced;
}

async function fetchImage(url: string | null, maxBytes = 12 * 1024 * 1024): Promise<ImageBitmap | null> {
  if (!url) return null;
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.size || blob.size > maxBytes) return null;
    const bitmap = await createImageBitmap(blob);
    return await cropCenter(bitmap, 1100, 850);
  } catch { return null; }
}

function petPhotoUrl(petId: string, photo: PhotoRef) {
  return `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(photo.entryId)}/assets/${encodeURIComponent(photo.assetId)}?preview=1`;
}

async function addMedia(pet: PetStory): Promise<RenderPet> {
  const photoImages = await Promise.all(pet.photos.map(async (photo) => ({ photo, image: await fetchImage(petPhotoUrl(pet.id, photo)) })));
  const photos = photoImages.flatMap(({ photo, image }) => image ? [{ ...photo, image }] : []).slice(0, 3);
  const polaroidImages = await Promise.all(pet.polaroids.map(async (polaroid) => ({ polaroid, image: await fetchImage(`/api/account-result/seasonal-polaroid?resultId=${encodeURIComponent(polaroid.resultId)}`, 10 * 1024 * 1024) })));
  const polaroids = polaroidImages.flatMap(({ polaroid, image }) => image ? [{ ...polaroid, image }] : []).slice(0, 3);
  let video: VideoPreview | null = null;
  if (pet.videoCount > 0) {
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(pet.id)}/memories?scope=video`, { cache: "no-store", credentials: "same-origin" });
      if (response.ok) {
        const data = await response.json() as { timeline?: Row[] };
        const entry = (data.timeline ?? []).find((item) => item.kind === "video");
        const asset = Array.isArray(entry?.assets) ? (entry.assets as Row[]).find((item) => text(item, "posterUrl")) : null;
        const poster = asset ? await fetchImage(text(asset, "posterUrl"), 4 * 1024 * 1024) : null;
        video = {
          image: poster,
          title: text(entry ?? {}, "title"),
          date: text(entry ?? {}, "happenedOn") ?? text(entry ?? {}, "createdAt"),
          durationSeconds: pet.videoDurations[text(entry ?? {}, "entryId") ?? ""] ?? null,
        };
      }
    } catch { /* A missing poster should not prevent the keepsake export. */ }
  }
  return { ...pet, photos, polaroids, video };
}

function drawPetProfile(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  const profileX = INNER_X; const profileY = y + 28; const frameW = 170; const frameH = 186;
  ctx.save(); ctx.shadowColor = "rgba(33,65,51,.14)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
  ctx.fillStyle = "#fffefa"; ctx.fillRect(profileX, profileY, frameW, frameH); ctx.restore();
  ctx.fillStyle = "#e7ebe1"; ctx.fillRect(profileX + 12, profileY + 12, frameW - 24, 132);
  const profilePhoto = pet.photos[0]?.image;
  if (profilePhoto) drawImageFit(ctx, profilePhoto, profileX + 12, profileY + 12, frameW - 24, 132, "cover");
  else {
    ctx.fillStyle = "#dce6d8"; ctx.fillRect(profileX + 12, profileY + 12, frameW - 24, 132);
    ctx.textAlign = "center"; ctx.fillStyle = "#5e7966"; ctx.font = "52px Georgia, 'Malgun Gothic', serif";
    ctx.fillText(Array.from(pet.name || "-")[0] || "-", profileX + frameW / 2, profileY + 98);
  }
  drawTape(ctx, profileX + 24, profileY - 5, -0.04);
  ctx.textAlign = "center"; ctx.fillStyle = "#385c4d"; ctx.font = "italic 17px cursive, 'Malgun Gothic', sans-serif";
  ctx.fillText(pet.name || "-", profileX + frameW / 2, profileY + 170, frameW - 18);

  const x = profileX + frameW + 30; const width = INNER_WIDTH - frameW - 30;
  ctx.textAlign = "left"; ctx.fillStyle = "#315c4d"; ctx.font = "bold 38px Georgia, 'Malgun Gothic', serif";
  const nameLines = wrap(ctx, pet.name || "-", width);
  const shownNameLines = nameLines.slice(0, 2);
  if (nameLines.length > 2) shownNameLines[1] = shownNameLines[1].replace(/[.]+$/u, "") + "...";
  shownNameLines.forEach((line, index) => ctx.fillText(line, x, y + 75 + index * 42));
  const statusText = pet.status === "living" ? copy.living : pet.status === "memorial" ? copy.memorial : copy.unspecified;
  const statusY = y + 104 + (shownNameLines.length - 1) * 38;
  ctx.fillStyle = pet.status === "memorial" ? "#78836f" : "#77917e"; ctx.font = "15px Arial, 'Malgun Gothic', sans-serif";
  ctx.fillText(statusText, x, statusY);
  const details = [
    [copy.species, pet.species], [copy.birthday, formatDate(pet.birthday, locale)],
    [copy.joined, formatDate(pet.joined, locale)], [copy.remembrance, pet.status === "memorial" ? formatDate(pet.remembrance, locale) : null],
  ].filter((pair): pair is [string, string] => Boolean(pair[1]));
  const detailWidth = width / 2 - 12;
  details.forEach(([label, value], index) => {
    const columnX = x + (index % 2) * (detailWidth + 24);
    const detailY = statusY + 31 + Math.floor(index / 2) * 27;
    ctx.fillStyle = "#748477"; ctx.font = "bold 13px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(label, columnX, detailY, detailWidth * 0.43);
    const labelW = Math.min(detailWidth * 0.43, ctx.measureText(label).width) + 8;
    ctx.fillStyle = "#52665a"; ctx.font = "14px Arial, 'Malgun Gothic', sans-serif";
    ctx.fillText(value, columnX + labelW, detailY, detailWidth - labelW);
  });
  ctx.fillStyle = "#748477"; ctx.font = "bold 13px Arial, 'Malgun Gothic', sans-serif";
  ctx.fillText(copy.overview, INNER_X, y + 254);
  drawStatRow(ctx, pet, copy, locale, y + 268);
}

function drawEmptyMessage(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, y: number) {
  const title = pet.status === "living" ? copy.emptyLivingTitle : pet.status === "memorial" ? copy.emptyMemorialTitle : copy.emptyUnspecifiedTitle;
  const body = pet.status === "living" ? copy.emptyLivingBody : pet.status === "memorial" ? copy.emptyMemorialBody : copy.emptyUnspecifiedBody;
  const top = y + 28;
  ctx.fillStyle = "#f1f3eb"; roundedRect(ctx, INNER_X, top, INNER_WIDTH, 90, 16); ctx.fill();
  drawHeart(ctx, INNER_X + 34, top + 33, 20, "#a6b59d");
  ctx.textAlign = "left"; ctx.fillStyle = "#456650"; ctx.font = "italic 19px Georgia, 'Malgun Gothic', serif";
  ctx.fillText(title, INNER_X + 58, top + 35, INNER_WIDTH - 82);
  ctx.fillStyle = "#788578"; ctx.font = "14px Arial, 'Malgun Gothic', sans-serif";
  drawTextBlock(ctx, body, INNER_X + 58, top + 62, INNER_WIDTH - 82, 19, 2, "#788578", "14px Arial, 'Malgun Gothic', sans-serif");
}

function drawPetSection(ctx: CanvasRenderingContext2D, pet: RenderPet, copy: Copy, locale: Locale, y: number) {
  const sectionHeight = petSectionHeight(pet);
  ctx.save(); ctx.shadowColor = "rgba(39,73,65,.10)"; ctx.shadowBlur = 17; ctx.shadowOffsetY = 7;
  ctx.fillStyle = "#fffdf8"; roundedRect(ctx, MARGIN, y, CARD_WIDTH, sectionHeight, 30); ctx.fill(); ctx.restore();
  ctx.save(); roundedRect(ctx, MARGIN, y, CARD_WIDTH, sectionHeight, 30); ctx.clip();
  ctx.fillStyle = pet.status === "memorial" ? "#edf0e9" : "#eaf1ed"; ctx.fillRect(MARGIN, y, CARD_WIDTH, 12);
  drawPetProfile(ctx, pet, copy, locale, y);
  let contentY = y + 414;
  if (!hasStoryContent(pet)) {
    drawEmptyMessage(ctx, pet, copy, contentY);
    ctx.restore(); return sectionHeight;
  }
  drawSectionTitle(ctx, copy.pages, contentY + 20, copy.highlightNote); contentY += 44;
  contentY += drawPhotoGrid(ctx, pet, copy, locale, contentY);
  contentY += drawPolaroids(ctx, pet, copy, locale, contentY);
  contentY += drawWrittenMemories(ctx, pet, copy, locale, contentY);
  contentY += drawLetter(ctx, pet, copy, locale, contentY);
  contentY += drawVideo(ctx, pet, copy, locale, contentY);
  drawWalk(ctx, pet, copy, locale, contentY);
  ctx.restore();
  return sectionHeight;
}

export async function createAccountRecordsImages(bundle: Bundle, locale: Locale): Promise<Array<{ blob: Blob; petName: string | null }>> {
  const copy = COPY[locale];
  await document.fonts?.ready;
  const stories = buildAccountRecordStories(bundle);
  const exports: Array<{ blob: Blob; petName: string | null }> = [];
  const petStories: Array<PetStory | null> = stories.length ? stories : [null];
  for (const story of petStories) {
    const pet = story ? await addMedia(story) : null;
    const height = 320 + (pet ? petSectionHeight(pet) + 28 : 162) + 170;
    const output = accountRecordsCanvasSize(WIDTH, height);
    const canvas = document.createElement("canvas");
    canvas.width = output.width; canvas.height = output.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas_unavailable");
    ctx.scale(output.scale, output.scale);
    ctx.fillStyle = "#f3eee2"; ctx.fillRect(0, 0, WIDTH, height);
    // Quiet paper grain keeps the surface warm without competing with the archive images.
    for (let index = 0; index < Math.min(1800, Math.floor(WIDTH * height / 10000)); index++) {
      const x = (index * 131 + 17) % WIDTH; const y = (index * 197 + 31) % height;
      ctx.fillStyle = index % 3 ? "rgba(91,112,85,.035)" : "rgba(153,123,80,.035)";
      ctx.fillRect(x, y, 1.3, 1.3);
    }
    drawLeaf(ctx, 54, 68, 1.8); drawLeaf(ctx, WIDTH - 99, 76, -1.7);
    drawPaw(ctx, 156, 196, 25, "rgba(93,121,100,.17)"); drawPaw(ctx, WIDTH - 155, 185, 23, "rgba(93,121,100,.17)");
    ctx.textAlign = "center"; ctx.fillStyle = "#315c4d"; ctx.font = "bold 24px Georgia, serif"; ctx.fillText("SoulTrace", WIDTH / 2, 72);
    ctx.fillStyle = "#365d4b"; ctx.font = "bold 49px Georgia, 'Malgun Gothic', serif"; ctx.fillText(copy.title, WIDTH / 2, 142);
    ctx.fillStyle = "#718172"; ctx.font = "italic 21px Georgia, 'Malgun Gothic', serif"; ctx.fillText(copy.subtitle, WIDTH / 2, 181);
    ctx.fillStyle = "#89917e"; ctx.font = "13px Arial, 'Malgun Gothic', sans-serif";
    const exportedAt = bundle.exportedAt ?? new Date().toISOString();
    ctx.fillText(`${copy.created} | ${formatDate(exportedAt, locale) ?? ""}`, WIDTH / 2, 213);
    ctx.strokeStyle = "#cfbea0"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(WIDTH / 2 - 42, 239); ctx.lineTo(WIDTH / 2 + 42, 239); ctx.stroke();
    drawHeart(ctx, WIDTH / 2, 238, 13, "#81977f");

    if (pet) drawPetSection(ctx, pet, copy, locale, 270);
    else {
      ctx.fillStyle = "#fffdf8"; roundedRect(ctx, MARGIN, 284, CARD_WIDTH, 125, 24); ctx.fill();
      ctx.textAlign = "center"; ctx.fillStyle = "#627664"; ctx.font = "18px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(copy.noPets, WIDTH / 2, 350);
    }
    const footerY = height - 96;
    drawLeaf(ctx, 480, footerY - 12, .8); drawLeaf(ctx, WIDTH - 480, footerY - 12, -.8);
    ctx.textAlign = "center"; ctx.fillStyle = "#456650"; ctx.font = "italic 23px Georgia, 'Malgun Gothic', serif"; ctx.fillText(copy.footerTitle, WIDTH / 2, footerY + 12);
    ctx.fillStyle = "#89917e"; ctx.font = "14px Arial, 'Malgun Gothic', sans-serif"; ctx.fillText(copy.footer, WIDTH / 2, footerY + 43);

    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => value ? resolve(value) : reject(new Error("image_encode_failed")), "image/png");
      });
      exports.push({ blob, petName: story?.name ?? null });
    } finally {
      pet?.photos.forEach((photo) => photo.image.close());
      pet?.polaroids.forEach((polaroid) => polaroid.image.close());
      pet?.video?.image?.close();
    }
  }
  return exports;
}

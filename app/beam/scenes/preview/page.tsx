import type { ServerSearchParams } from "@/lib/search-params";
import { redirect } from "next/navigation";

export default async function BeamPreviewAlias({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["pet", "entry", "asset", "place", "backgroundAsset", "backgroundSource", "title", "savedScene", "back"] as const) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value) query.set(key, value);
  }
  const rawStage = Array.isArray(params.stage) ? params.stage[0] : params.stage;
  query.set("stage", rawStage === "layers" ? "layers" : "preview");
  const suffix = query.toString();
  redirect(suffix ? `/beam-scene?${suffix}` : "/beam-scene");
}

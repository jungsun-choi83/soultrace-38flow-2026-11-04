/**
 * Grabs one still frame from a video the visitor is about to upload, in their own browser,
 * so the archive can show a small image instead of loading the video for its tile.
 * Returns null whenever the browser cannot do it; the upload goes ahead either way.
 */
const POSTER_SHORT_EDGE = 640;
const POSTER_TIMEOUT_MS = 4000;

export function captureVideoPoster(file: File): Promise<Blob | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(blob);
    };
    const timer = window.setTimeout(() => finish(null), POSTER_TIMEOUT_MS);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = () => finish(null);
    video.onloadeddata = () => {
      const target = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(0.1, video.duration / 2) : 0;
      if (target > 0 && Math.abs(video.currentTime - target) > 0.01) video.currentTime = target;
      else draw();
    };
    video.onseeked = () => draw();
    function draw() {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return finish(null);
      const scale = Math.min(1, POSTER_SHORT_EDGE / Math.min(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext("2d");
      if (!context) return finish(null);
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => finish(blob), "image/jpeg", 0.8);
      } catch {
        finish(null);
      }
    }
    video.src = url;
  });
}

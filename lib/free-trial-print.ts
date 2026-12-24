export async function makeFramedPolaroid({ imageUrl, petName, sceneName, year, locale }: {
  imageUrl: string;
  petName: string;
  sceneName: string;
  year: number;
  locale: "ko" | "en";
}): Promise<Blob> {
  const image = new Image();
  image.src = imageUrl;
  await image.decode();
  const imageWidth = image.naturalWidth;
  const imageHeight = image.naturalHeight;
  const pad = Math.round(Math.min(imageWidth, imageHeight) * 0.055);
  const captionHeight = Math.round(imageHeight * 0.15);
  const cardWidth = imageWidth + pad * 2;
  const cardHeight = imageHeight + pad * 2 + captionHeight;
  const outerMargin = Math.round(Math.max(imageWidth, imageHeight) * 0.06);
  const canvas = document.createElement("canvas");
  canvas.width = cardWidth + outerMargin * 2;
  canvas.height = cardHeight + outerMargin * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas_unavailable");
  context.fillStyle = "#F8F5EE";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(-Math.PI / 180);
  context.fillStyle = "#fffefa";
  context.strokeStyle = "#e5dfd3";
  context.lineWidth = Math.max(2, Math.round(imageWidth * 0.002));
  context.fillRect(-cardWidth / 2, -cardHeight / 2, cardWidth, cardHeight);
  context.strokeRect(-cardWidth / 2, -cardHeight / 2, cardWidth, cardHeight);
  context.drawImage(image, -cardWidth / 2 + pad, -cardHeight / 2 + pad, imageWidth, imageHeight);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#2F352D";
  context.font = `600 ${Math.round(imageWidth * 0.045)}px "Noto Sans KR", sans-serif`;
  context.fillText(`${petName}, ${sceneName}`, 0, -cardHeight / 2 + pad + imageHeight + captionHeight * 0.37, cardWidth - pad * 2);
  context.fillStyle = "#77786F";
  context.font = `500 ${Math.round(imageWidth * 0.022)}px "Source Code Pro", monospace`;
  context.fillText(locale === "ko" ? `소울 트레이스 · ${year}` : `SOUL TRACE · ${year}`, 0, -cardHeight / 2 + pad + imageHeight + captionHeight * 0.76, cardWidth - pad * 2);
  context.restore();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("polaroid_export_failed")), "image/jpeg", 0.92);
  });
}

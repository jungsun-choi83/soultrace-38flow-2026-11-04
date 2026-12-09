import { PET_PHOTO_MAX_BYTES } from "./pet-photo.ts";

export const COLLAR_PHOTO_MAX_BYTES = PET_PHOTO_MAX_BYTES;
export const COLLAR_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
export const COLLAR_PHOTO_OUTPUT_MAX_BYTES = 1024 * 1024;
const COLLAR_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type CollarPhotoValidationError = "empty" | "size" | "type";

export function validateCollarPhotoFile(file: Pick<File, "name" | "size" | "type">): CollarPhotoValidationError | null {
  if (!file.size) return "empty";
  if (file.size > COLLAR_PHOTO_MAX_BYTES) return "size";
  const type = file.type.toLowerCase();
  if (type) return COLLAR_PHOTO_TYPES.has(type) ? null : "type";
  return /\.(jpe?g|png|webp)$/i.test(file.name) ? null : "type";
}

/** Makes a compact, pet-local preview image. It never uploads or archives the selected file. */
export async function processCollarPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("collar_photo_processing_failed");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (!blob || blob.size > COLLAR_PHOTO_OUTPUT_MAX_BYTES) throw new Error("collar_photo_processing_failed");
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("collar_photo_processing_failed"));
      reader.onload = () => typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("collar_photo_processing_failed"));
      reader.readAsDataURL(blob);
    });
  } finally {
    bitmap.close();
  }
}

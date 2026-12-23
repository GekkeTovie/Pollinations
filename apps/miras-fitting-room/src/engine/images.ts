export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface FileLike {
  name?: string;
  type: string;
  size: number;
}

export interface FileCheck {
  ok: boolean;
  error?: string;
}

/** Check a picked or dropped photo before it is read. */
export function validateImageFile(file: FileLike): FileCheck {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: 'Please pick a JPG, PNG or WebP photo.' };
  }
  if (file.size === 0) {
    return { ok: false, error: 'That file is empty. Pick another photo.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'That photo is larger than 8 MB. Pick a smaller one or take a screenshot of it.' };
  }
  return { ok: true };
}

/** Scale width and height down so the longest side is at most maxSide. Never enlarges. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('That photo could not be read. Try another one.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That picture did not open. Try another photo.'));
    img.src = src;
  });
}

async function redrawAsJpeg(dataUrl: string, maxSide: number, quality: number): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const size = fitWithin(img.naturalWidth || img.width, img.naturalHeight || img.height, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot resize photos for the fitting room.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(img, 0, 0, size.width, size.height);
  return canvas.toDataURL('image/jpeg', quality);
}

/** Shrink a picked photo to a sensible size for the model. Returns a JPEG data URL. */
export async function preparePhoto(dataUrl: string, maxSide = 1024): Promise<string> {
  return redrawAsJpeg(dataUrl, maxSide, 0.9);
}

/** Small JPEG thumbnail for the history rail. */
export async function makeThumbnail(dataUrl: string, maxSide = 220): Promise<string> {
  return redrawAsJpeg(dataUrl, maxSide, 0.72);
}

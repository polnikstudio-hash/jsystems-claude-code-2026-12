import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Metadata } from 'sharp';
import { MAX_PHOTO_BYTES } from '@/domain/schemas/api';
import { S } from '@/ui/strings.pl';

export type PhotoFormat = 'jpeg' | 'png' | 'webp';
type PhotoExt = 'jpg' | 'png' | 'webp';

export class PhotoValidationError extends Error {
  constructor(
    public code: 'PHOTO_TOO_LARGE' | 'PHOTO_TYPE' | 'PHOTO_MISSING',
    public status: 413 | 415 | 400,
    public messagePl: string,
  ) {
    super(messagePl);
    this.name = 'PhotoValidationError';
  }
}

const FORMATS: Record<PhotoFormat, { mime: string; ext: PhotoExt }> = {
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' },
  webp: { mime: 'image/webp', ext: 'webp' },
};

const MODEL_MAX_SIDE = 1568;
const MODEL_JPEG_QUALITY = 80;

export async function validatePhoto(bytes: Buffer): Promise<{
  format: PhotoFormat;
  mime: string;
  ext: PhotoExt;
  width: number;
  height: number;
}> {
  if (bytes.length === 0) {
    throw new PhotoValidationError('PHOTO_MISSING', 400, S.errors.photoType);
  }
  if (bytes.length > MAX_PHOTO_BYTES) {
    throw new PhotoValidationError('PHOTO_TOO_LARGE', 413, S.errors.photoSize);
  }
  let meta: Metadata;
  try {
    meta = await sharp(bytes).metadata();
  } catch {
    throw new PhotoValidationError('PHOTO_TYPE', 415, S.errors.photoType);
  }
  const format = meta.format as string | undefined;
  if (!format || !(format in FORMATS) || !meta.width || !meta.height) {
    throw new PhotoValidationError('PHOTO_TYPE', 415, S.errors.photoType);
  }
  const f = format as PhotoFormat;
  return { format: f, ...FORMATS[f], width: meta.width, height: meta.height };
}

export async function storeOriginal(
  uploadsDir: string,
  caseId: number,
  bytes: Buffer,
  ext: PhotoExt,
): Promise<string> {
  const relative = `${caseId}/original.${ext}`;
  const full = resolveStoredPath(uploadsDir, relative);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return relative;
}

export function resolveStoredPath(uploadsDir: string, relativePath: string): string {
  const root = path.resolve(uploadsDir);
  const full = path.resolve(root, relativePath);
  const rel = path.relative(root, full);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Stored path escapes the uploads directory');
  }
  return full;
}

export async function makeModelCopy(bytes: Buffer): Promise<{
  data: Buffer;
  width: number;
  height: number;
  bytes: number;
  mediaType: 'image/jpeg';
}> {
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize(MODEL_MAX_SIDE, MODEL_MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: MODEL_JPEG_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, bytes: data.length, mediaType: 'image/jpeg' };
}

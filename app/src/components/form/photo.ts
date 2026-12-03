import { MAX_PHOTO_BYTES } from '@/domain/schemas/api';
import { S } from '@/ui/strings.pl';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

/** Client pre-check; the server re-validates. Returns a Polish message or null. */
export function checkPhoto(file: Pick<File, 'type' | 'size'>): string | null {
  if (!ALLOWED.includes(file.type)) return S.errors.photoType;
  if (file.size > MAX_PHOTO_BYTES) return S.errors.photoSize;
  return null;
}

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

import { describe, expect, it } from 'vitest';
import { checkPhoto } from '@/components/form/photo';
import { S } from '@/ui/strings.pl';

const file = (type: string, size: number) => ({ type, size }) as File;

describe('checkPhoto', () => {
  it('accepts JPEG, PNG, WebP up to 10 MB', () => {
    expect(checkPhoto(file('image/jpeg', 1000))).toBeNull();
    expect(checkPhoto(file('image/png', 10 * 1024 * 1024))).toBeNull();
    expect(checkPhoto(file('image/webp', 5))).toBeNull();
  });
  it('rejects other types', () => {
    expect(checkPhoto(file('image/gif', 10))).toBe(S.errors.photoType);
  });
  it('rejects oversize files', () => {
    expect(checkPhoto(file('image/jpeg', 10 * 1024 * 1024 + 1))).toBe(S.errors.photoSize);
  });
});

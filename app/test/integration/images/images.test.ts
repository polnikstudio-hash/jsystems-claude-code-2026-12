import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  makeModelCopy,
  PhotoValidationError,
  resolveStoredPath,
  storeOriginal,
  validatePhoto,
} from '@/server/images';

const IMG_DIR = path.resolve(import.meta.dirname, '../../../../assets/example-images');
const load = (name: string) => readFile(path.join(IMG_DIR, name));
const LIMIT = 10_485_760;

function padTo(buf: Buffer, size: number): Buffer {
  return Buffer.concat([buf, Buffer.alloc(size - buf.length)]);
}

async function expectError(p: Promise<unknown>, code: string, status: number, msg: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PhotoValidationError);
  const e = err as PhotoValidationError;
  expect(e.code).toBe(code);
  expect(e.status).toBe(status);
  expect(e.messagePl).toBe(msg);
}

describe('validatePhoto', () => {
  it('detects JPEG content behind a .png name', async () => {
    const r = await validatePhoto(await load('laptop-1.png'));
    expect(r).toMatchObject({
      format: 'jpeg',
      mime: 'image/jpeg',
      ext: 'jpg',
      width: 3024,
      height: 3135,
    });
  });

  it('detects webp', async () => {
    const r = await validatePhoto(await load('laptop-2.webp'));
    expect(r).toMatchObject({ format: 'webp', mime: 'image/webp', ext: 'webp' });
  });

  it.each(['phone-1.jpg', 'phone-2.jpeg', 'phone-3.jpeg'])('detects %s as jpeg', async (name) => {
    const r = await validatePhoto(await load(name));
    expect(r.format).toBe('jpeg');
    expect(r.ext).toBe('jpg');
  });

  it('accepts exactly 10 485 760 bytes', async () => {
    const buf = padTo(await load('phone-1.jpg'), LIMIT);
    expect(buf.length).toBe(LIMIT);
    expect((await validatePhoto(buf)).format).toBe('jpeg');
  });

  it('rejects 10 485 761 bytes with 413', async () => {
    const buf = padTo(await load('phone-1.jpg'), LIMIT + 1);
    await expectError(validatePhoto(buf), 'PHOTO_TOO_LARGE', 413, 'Plik przekracza limit 10 MB');
  });

  it('checks size before decoding (oversized non-image is 413, not 415)', async () => {
    await expectError(
      validatePhoto(Buffer.alloc(LIMIT + 1)),
      'PHOTO_TOO_LARGE',
      413,
      'Plik przekracza limit 10 MB',
    );
  });

  it('rejects a GIF signature with 415', async () => {
    const gif = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary');
    await expectError(validatePhoto(gif), 'PHOTO_TYPE', 415, 'Dozwolone formaty: JPEG, PNG, WebP');
  });

  it('rejects text content with 415', async () => {
    await expectError(
      validatePhoto(Buffer.from('to nie jest zdjecie')),
      'PHOTO_TYPE',
      415,
      'Dozwolone formaty: JPEG, PNG, WebP',
    );
  });

  it('rejects a truncated JPEG (first 100 bytes) with 415', async () => {
    const head = (await load('phone-1.jpg')).subarray(0, 100);
    await expectError(
      validatePhoto(head),
      'PHOTO_TYPE',
      415,
      'Dozwolone formaty: JPEG, PNG, WebP',
    );
  });
});

describe('makeModelCopy', () => {
  it('downsizes the large photo to 1568 on the longer side as JPEG without EXIF', async () => {
    const copy = await makeModelCopy(await load('laptop-1.png'));
    expect(copy.mediaType).toBe('image/jpeg');
    expect(Math.max(copy.width, copy.height)).toBe(1568);
    expect(copy.bytes).toBe(copy.data.length);
    const meta = await sharp(copy.data).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(copy.width);
    expect(meta.height).toBe(copy.height);
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
  });

  it('does not enlarge a small photo', async () => {
    const copy = await makeModelCopy(await load('phone-2.jpeg'));
    expect(copy.width).toBe(387);
    expect(copy.height).toBe(516);
  });

  it('swaps dimensions for any example photo with an EXIF orientation tag other than 1', async () => {
    const names = ['laptop-1.png', 'laptop-2.webp', 'phone-1.jpg', 'phone-2.jpeg', 'phone-3.jpeg'];
    for (const name of names) {
      const buf = await load(name);
      const meta = await sharp(buf).metadata();
      if (meta.orientation && meta.orientation !== 1) {
        const copy = await makeModelCopy(buf);
        const swapped = meta.orientation >= 5;
        const w = swapped ? meta.height : meta.width;
        const h = swapped ? meta.width : meta.height;
        const scale = Math.min(1, 1568 / Math.max(w, h));
        expect(Math.abs(copy.width - Math.round(w * scale))).toBeLessThanOrEqual(1);
        expect(Math.abs(copy.height - Math.round(h * scale))).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('storage', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'images-test-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores identical bytes and returns a forward-slash relative path', async () => {
    const bytes = await load('phone-3.jpeg');
    const rel = await storeOriginal(dir, 42, bytes, 'jpg');
    expect(rel).toBe('42/original.jpg');
    const back = await readFile(resolveStoredPath(dir, rel));
    expect(back.equals(bytes)).toBe(true);
  });

  it('rejects paths escaping the uploads dir', () => {
    expect(() => resolveStoredPath(dir, '../x')).toThrow();
    expect(() => resolveStoredPath(dir, '42/../../x')).toThrow();
    expect(() => resolveStoredPath(dir, path.resolve(dir, '..', 'x'))).toThrow();
  });
});

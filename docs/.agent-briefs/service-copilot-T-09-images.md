# Brief T-09 — Image validation, storage and compression

**Worktree:** `D:\jsystems-claude-code-2026-12\.claude\worktrees\service-copilot-mvp` (branch `feat/service-copilot-mvp`). Run commands from `app/` with npm.

## Goal
`server/images`: validate an uploaded photo by content, store the original, produce the in-memory model copy.

## Read first
- `docs/ADR/002-backend-api-and-persistence.md` §3.4 and §8 (upload rows), `docs/ADR/000-main-architecture.md` D-06, PRD AC-04, AC-05, AC-13.
- `assets/example-images/README.md` — the test photos and their rules: use these real photos, do not generate images, do not rename/modify them.
- `app/src/domain/schemas/api.ts` (`MAX_PHOTO_BYTES`, `PHOTO_FORMATS`), `app/src/ui/strings.pl.ts` (`S.errors.photoType`, `S.errors.photoSize`).
- sharp docs: `app/node_modules/sharp/README.md` and https://sharp.pixelplumbing.com/api-input, /api-resize, /api-output (sharp 0.35.6 installed).

## Editable files
`app/src/server/images/**`, `app/test/integration/images/**`. No new dependencies; no `git add/commit/stash/switch`.

## Concurrent work (do not touch)
T-06 (`src/server/db/**`, `scripts/**`, `test/helpers/**`), T-07 (`src/domain/{dates,known-issues,rules}/**`, `src/server/{kb,policies,config}/**`, `src/server/startup.ts`), T-08 (`src/domain/{routing,injection,proposal}/**`).

## Required API (`src/server/images/index.ts`)
```ts
export type PhotoFormat = 'jpeg' | 'png' | 'webp';
export class PhotoValidationError extends Error { constructor(public code: 'PHOTO_TOO_LARGE' | 'PHOTO_TYPE' | 'PHOTO_MISSING', public status: 413 | 415 | 400, public messagePl: string) }
export async function validatePhoto(bytes: Buffer): Promise<{ format: PhotoFormat; mime: string; ext: 'jpg' | 'png' | 'webp'; width: number; height: number }>
  // size > 10 485 760 → PHOTO_TOO_LARGE/413 "Plik przekracza limit 10 MB" (check size first, before decoding)
  // format by sharp metadata().format ∈ {jpeg,png,webp}; anything else or undecodable → PHOTO_TYPE/415 "Dozwolone formaty: JPEG, PNG, WebP"
export async function storeOriginal(uploadsDir: string, caseId: number, bytes: Buffer, ext): Promise<string> // writes {uploadsDir}/{caseId}/original.{ext}, returns path relative to uploadsDir with forward slashes
export function resolveStoredPath(uploadsDir: string, relativePath: string): string // rejects paths escaping uploadsDir
export async function makeModelCopy(bytes: Buffer): Promise<{ data: Buffer; width: number; height: number; bytes: number; mediaType: 'image/jpeg' }>
  // sharp(bytes).rotate() (EXIF auto-orient) .resize(1568, 1568, { fit: 'inside', withoutEnlargement: true }) .jpeg({ quality: 80 }); no withMetadata → EXIF stripped; never written to disk
```

## Tests first (red → green), `test/integration/images/`
Use only the photos in `assets/example-images/` (resolve from `import.meta.dirname`). Allowed byte-level derivations for limits: appending zero bytes to a real JPEG to reach exactly 10 485 760 and 10 485 761 bytes (size check runs before decoding); a non-image buffer such as a short text file content or the first bytes of a GIF signature (`GIF89a…`) for the 415 case.
- `laptop-1.png` (JPEG content with a .png name) → format `jpeg`, ext `jpg`.
- `laptop-2.webp` → `webp`; each `phone-*.jpeg|jpg` → `jpeg`.
- 10 485 760 bytes accepted by the size check; 10 485 761 → 413 with the Polish message.
- GIF signature / text buffer / truncated JPEG (first 100 bytes) → 415.
- `makeModelCopy(laptop-1.png)` (3024×3135) → longer side 1568, JPEG, metadata has no `exif`/`orientation`; a small photo (`phone-2.jpeg` 387×516) is not enlarged.
- EXIF orientation: if any example photo carries an orientation tag ≠ 1, assert the copy's dimensions are swapped accordingly; otherwise state in the report that no example photo has an orientation tag (do not fabricate one).
- `storeOriginal` writes identical bytes; `resolveStoredPath` rejects `../x`.
Run `npm test`, `npm run typecheck`, `npm run lint` — green.

## Report (final message)
Files, API, test counts, which photo properties you found (formats, sizes, orientation tags), deviations. Under 40 lines.

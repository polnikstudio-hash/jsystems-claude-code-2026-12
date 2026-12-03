'use client';

import { useState } from 'react';
import { S } from '@/ui/strings.pl';
import { formatSize } from './photo';

interface Props {
  file: File | null;
  error?: string;
  onSelect: (file: File | null) => void;
  onBlur?: () => void;
}

export function PhotoInput({ file, error, onSelect, onBlur }: Props) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const url = file ? previewUrl : null;

  function pick(f: File | null) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(f && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : null);
    onSelect(f);
  }

  return (
    <div>
      <label htmlFor="photo" className="mb-1 block font-semibold text-brand-primary">
        {S.form.photo}
      </label>
      <div
        className={`border border-dashed p-4 ${dragging ? 'border-brand-accent bg-bg-light' : 'border-[#c8ced6]'}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) pick(f);
        }}
      >
        <p className="mb-2 text-brand-steel">{S.form.photoDrop}</p>
        <input
          id="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) pick(f);
            e.target.value = '';
          }}
        />
        {file && (
          <div className="mt-3 flex items-center gap-3">
            {url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={S.form.photoThumbAlt} className="h-16 w-16 object-cover" />
            )}
            <span>
              {file.name} ({formatSize(file.size)})
            </span>
            <button type="button" className="btn btn-secondary" onClick={() => pick(null)}>
              {S.form.photoRemove}
            </button>
          </div>
        )}
      </div>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

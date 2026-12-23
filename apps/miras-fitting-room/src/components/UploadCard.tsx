import { useId, useRef, useState } from 'react';
import { validateImageFile } from '../engine/images';

export interface PickedImage {
  /** Full-size JPEG data URL for the model (<= 1024 px). */
  dataUrl: string;
  /** Small JPEG data URL for previews and history. */
  thumb: string;
  name: string;
}

interface Props {
  step: string;
  title: string;
  hint: string;
  picked: PickedImage | null;
  onPick: (file: File) => Promise<string | null>;
  onClear: () => void;
  disabled?: boolean;
  testId: string;
}

export default function UploadCard({ step, title, hint, picked, onPick, onClear, disabled = false, testId }: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function handleFile(file: File | undefined | null): Promise<void> {
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.ok) {
      setError(check.error ?? 'That photo cannot be used.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const message = await onPick(file);
      if (message) setError(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That photo could not be read.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className={`upload-card${picked ? ' has-photo' : ''}${dragging ? ' is-dragging' : ''}`} data-testid={testId}>
      <div className="step-head">
        <span className="step-num">{step}</span>
        <div>
          <h3>{title}</h3>
          <p className="hint">{hint}</p>
        </div>
      </div>

      {picked ? (
        <div className="upload-preview">
          <img src={picked.thumb} alt={`${title}: ${picked.name}`} />
          <div className="upload-preview-actions">
            <span className="file-name">{picked.name}</span>
            <div className="mini-actions">
              <button type="button" className="text-btn" onClick={() => inputRef.current?.click()} disabled={disabled || busy}>
                Change
              </button>
              <button type="button" className="text-btn" onClick={onClear} disabled={disabled || busy}>
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className="drop-zone"
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (disabled) return;
            void handleFile(event.dataTransfer.files?.[0]);
          }}
        >
          <span className="drop-mark" aria-hidden="true">
            +
          </span>
          <span className="drop-text">{busy ? 'Reading the photo…' : 'Drop a photo here or click to pick one'}</span>
          <span className="drop-sub">JPG, PNG or WebP, up to 8 MB. It stays in this browser.</span>
        </label>
      )}

      <input
        ref={inputRef}
        id={inputId}
        data-testid={`${testId}-input`}
        className="visually-hidden"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || busy}
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

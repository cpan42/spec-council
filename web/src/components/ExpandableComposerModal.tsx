import { useEffect, useRef } from 'react';
import { ImagePlus, Minimize2, Send } from 'lucide-react';
import type { AttachedImage } from '@shared/types';
import { extractPastedImages, ImageThumbnailStrip } from './PromptDisplay';

interface ExpandableComposerModalProps {
  title: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  submitLabel: string;
  canSubmit: boolean;
  onSubmit: () => void;
  onClose: () => void;
  images?: AttachedImage[];
  uploadingImage?: boolean;
  onUploadImages?: (files: File[]) => void;
  onRemoveImage?: (id: string) => void;
  error?: string | null;
}

export function ExpandableComposerModal({
  title,
  value,
  onChange,
  placeholder,
  submitLabel,
  canSubmit,
  onSubmit,
  onClose,
  images,
  uploadingImage,
  onUploadImages,
  onRemoveImage,
  error,
}: ExpandableComposerModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSend = () => {
    if (!canSubmit) return;
    onClose();
    onSubmit();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[82vh] w-full max-w-4xl flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-zinc-100">{title}</span>
            {value.trim() && (
              <span className="font-mono text-[11px] text-zinc-500">
                {value.trim().length.toLocaleString()} chars
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {onUploadImages && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) onUploadImages(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-indigo-500/60 hover:text-indigo-200 disabled:opacity-45"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-indigo-400" />
                  Attach Image
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
              title="Minimize (Esc)"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Minimize
            </button>
          </div>
        </div>

        {images && images.length > 0 && (
          <ImageThumbnailStrip images={images} size="md" onRemove={onRemoveImage} />
        )}

        <textarea
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            if (!onUploadImages) return;
            const pasted = extractPastedImages(e);
            if (pasted.length > 0) {
              e.preventDefault();
              onUploadImages(pasted);
            }
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={placeholder}
          className="min-h-0 flex-1 resize-none rounded-lg border border-zinc-700 bg-zinc-950 p-3.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
        />

        {error && <div className="text-xs text-red-400">{error}</div>}

        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-500">
            <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">⌘↵</kbd> to send ·{' '}
            <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">Esc</kbd> to minimize
          </span>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSend}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

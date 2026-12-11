import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, X } from 'lucide-react';
import type { AttachedImage } from '@shared/types';

export interface ParsedAttachedFile {
  name: string;
  content: string;
}

const ATTACHED_FILE_RE = /<attached_file\s+name="([^"]+)">\n?([\s\S]*?)\n?<\/attached_file>/g;

export function parsePromptWithAttachments(raw: string): {
  text: string;
  attachments: ParsedAttachedFile[];
} {
  const attachments: ParsedAttachedFile[] = [];
  const text = raw
    .replace(ATTACHED_FILE_RE, (_match, name: string, content: string) => {
      attachments.push({ name, content });
      return '';
    })
    .trim();
  return { text, attachments };
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Extract image File(s) from a React ClipboardEvent if the user pasted a screenshot or image. */
export function extractPastedImages(e: React.ClipboardEvent): File[] {
  const items = e.clipboardData?.items;
  if (!items) return [];
  const out: File[] = [];
  for (const item of Array.from(items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  return out;
}

export function ImageThumbnailStrip({
  images,
  onRemove,
  size = 'md',
}: {
  images: AttachedImage[];
  onRemove?: (id: string) => void;
  size?: 'sm' | 'md';
}) {
  const [lightbox, setLightbox] = useState<AttachedImage | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  if (images.length === 0) return null;

  const dim = size === 'sm' ? 'h-12 w-12' : 'h-16 w-16';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {images.map((img) => (
          <div
            key={img.id}
            className="group relative overflow-hidden rounded-lg border border-zinc-700/80 bg-zinc-950"
          >
            <button
              type="button"
              onClick={() => setLightbox(img)}
              className="block focus:outline-none"
              title={`${img.name} (${formatByteSize(img.size)}) — click to zoom`}
            >
              <img src={img.url} alt={img.name} className={`${dim} object-cover transition group-hover:opacity-90`} />
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(img.id);
                }}
                className="absolute right-0.5 top-0.5 rounded-full bg-zinc-950/85 p-0.5 text-zinc-200 shadow transition hover:bg-red-600 hover:text-white"
                title={`Remove ${img.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-xs"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-[90vw] flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -right-2 -top-2 rounded-full border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-200 shadow-lg hover:bg-zinc-800"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightbox.url}
              alt={lightbox.name}
              className="max-h-[82vh] max-w-[86vw] rounded-xl border border-zinc-800 bg-zinc-950 object-contain shadow-2xl"
            />
            <span className="rounded-full bg-zinc-900/90 px-3 py-1 font-mono text-[11px] text-zinc-300">
              {lightbox.name} · {formatByteSize(lightbox.size)}
            </span>
          </div>
        </div>
      )}
    </>
  );
}

export function PromptDisplay({
  prompt,
  images,
  compact = false,
}: {
  prompt: string;
  images?: AttachedImage[];
  compact?: boolean;
}) {
  const { text, attachments } = parsePromptWithAttachments(prompt);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  return (
    <div className="space-y-2">
      {text && (
        <p
          className={
            compact
              ? 'whitespace-pre-wrap text-xs text-zinc-200 line-clamp-3'
              : 'whitespace-pre-wrap text-xs leading-relaxed text-zinc-200'
          }
        >
          {text}
        </p>
      )}
      {images && images.length > 0 && <ImageThumbnailStrip images={images} size="sm" />}
      {attachments.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {attachments.map((file, idx) => {
              const isOpen = expandedIdx === idx;
              const size = new TextEncoder().encode(file.content).length;
              return (
                <button
                  key={`${file.name}-${idx}`}
                  type="button"
                  onClick={() => setExpandedIdx(isOpen ? null : idx)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${
                    isOpen
                      ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                      : 'border-zinc-700/80 bg-zinc-950/70 text-zinc-300 hover:border-zinc-600 hover:text-zinc-100'
                  }`}
                  title={`Click to ${isOpen ? 'hide' : 'preview'} ${file.name}`}
                >
                  {isOpen ? (
                    <ChevronDown className="h-3 w-3 opacity-70" />
                  ) : (
                    <ChevronRight className="h-3 w-3 opacity-70" />
                  )}
                  <FileText className="h-3 w-3 text-indigo-400" />
                  <span className="max-w-[200px] truncate font-mono">{file.name}</span>
                  <span className="font-mono text-[10px] text-zinc-500">{formatByteSize(size)}</span>
                </button>
              );
            })}
          </div>
          {expandedIdx !== null && attachments[expandedIdx] && (
            <pre className="max-h-56 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
              {attachments[expandedIdx].content}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

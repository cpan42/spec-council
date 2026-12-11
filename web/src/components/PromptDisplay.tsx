import { useState } from 'react';
import { ChevronDown, ChevronRight, FileText } from 'lucide-react';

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

export function PromptDisplay({
  prompt,
  compact = false,
}: {
  prompt: string;
  compact?: boolean;
}) {
  const { text, attachments } = parsePromptWithAttachments(prompt);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  return (
    <div className="space-y-1.5">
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

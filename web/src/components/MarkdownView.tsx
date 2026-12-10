import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownViewProps {
  content: string;
  className?: string;
}

export function MarkdownView({ content, className = '' }: MarkdownViewProps) {
  if (!content.trim()) {
    return <p className="text-sm italic text-zinc-500">Waiting for response…</p>;
  }
  return (
    <div
      className={`prose prose-invert prose-sm max-w-none break-words prose-headings:scroll-mt-4 prose-headings:font-semibold prose-headings:text-zinc-100 prose-p:text-zinc-200 prose-strong:text-zinc-100 prose-code:rounded prose-code:bg-zinc-800/90 prose-code:px-1.5 prose-code:py-0.5 prose-code:text-indigo-200 prose-code:before:content-none prose-code:after:content-none prose-pre:overflow-x-auto prose-a:text-indigo-400 ${className}`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}

import { renderMarkdown } from '../lib/markdown';

interface MarkdownViewProps {
  source: string;
  className?: string;
}

/** Renders sanitised Markdown. Raw HTML is escaped by the renderer. */
export function MarkdownView({ source, className = '' }: MarkdownViewProps) {
  return (
    <div
      className={`kando-markdown ${className}`}
      dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }}
    />
  );
}

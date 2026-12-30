import { SafeMarkdown } from '../shared/SafeMarkdown';

/** Guide images belong to the cover or gallery; Markdown provides text formatting. */
export function GuideContent({ content }: { content: string }) {
  return <div className="collab-note-md-full text-body leading-relaxed [overflow-wrap:anywhere]">
    <SafeMarkdown components={{ img: () => null }}>{content}</SafeMarkdown>
  </div>;
}

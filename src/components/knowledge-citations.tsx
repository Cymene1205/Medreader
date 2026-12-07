import { ArrowUpRight } from "lucide-react";
import { knowledgeKinds, type KnowledgeCitation } from "@/lib/knowledge/shared";

export function KnowledgeCitations({
  citations,
  label = "引用资料",
  paperId,
  onJumpToPage,
}: {
  citations?: KnowledgeCitation[];
  label?: string;
  paperId?: string | null;
  onJumpToPage?: (page: number) => void;
}) {
  if (!citations?.length) return null;

  return (
    <div className="mt-2 border-t border-border/60 pt-2">
      <p className="mb-1 text-[11px] font-medium text-muted-foreground">{label}</p>
      <ul className="space-y-0.5">
        {citations.map((citation) => {
          const jump = citation.paperId === paperId && citation.page && onJumpToPage;
          return (
            <li key={citation.number}>
              <a
                href={citation.href}
                target={jump ? undefined : "_blank"}
                rel={jump ? undefined : "noopener"}
                onClick={jump ? (event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  jump(citation.page!);
                } : undefined}
                className="inline-flex max-w-full items-start gap-1 break-words text-[11px] leading-relaxed text-primary hover:underline"
              >
                <span>{citation.number}. {citation.title}{citation.label && ` · ${citation.label}`}</span>
                <ArrowUpRight className="mt-0.5 size-3 shrink-0" aria-label={knowledgeKinds[citation.kind]} />
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

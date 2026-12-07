import { ArrowUpRight } from "lucide-react";
import type { CnsEvidence } from "@/lib/cns/types";

export function CnsEvidenceLinks({ evidence }: { evidence: CnsEvidence[] }) {
  if (!evidence.length) return null;
  return (
    <ul aria-label="原文证据" className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
      {evidence.map(({ label, href }) => (
        <li key={href + label}>
          <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-[var(--hub-accent)] hover:underline">
            {label}<ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  );
}

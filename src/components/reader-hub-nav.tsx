"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenText, FolderOpen, House, MessageSquareText, Trophy } from "lucide-react";
import { READER_HOME } from "@/lib/reader-links";
import { KNOWLEDGE_PATH } from "@/lib/knowledge/shared";
import { cn } from "@/lib/utils";

const destinations = [
  { href: READER_HOME, label: "阅读首页", icon: House },
  { href: "/app/library", label: "文献", icon: FolderOpen },
  { href: "/app/annotations", label: "批注", icon: MessageSquareText },
  { href: KNOWLEDGE_PATH, label: "知识库", icon: BookOpenText },
  { href: "/app/cns", label: "CNS 指南", icon: Trophy },
];

export function ReaderHubNav() {
  const currentPath = usePathname();

  return (
    <aside className="border-b border-[var(--hub-border)] bg-[var(--hub-surface)] md:border-r md:border-b-0">
      <nav aria-label="阅读导航" className="relative z-10 flex gap-1 px-2 py-2 md:sticky md:top-16 md:flex-col md:gap-2 md:px-3 md:py-6">
        {destinations.map(({ href, label, icon: Icon }) => {
          const active = currentPath === href || ([KNOWLEDGE_PATH, "/app/cns"].includes(href) && currentPath.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-2 text-[11px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-2 sm:text-sm md:flex-none md:justify-start md:gap-3 md:px-4 md:py-3",
                active ? "bg-[var(--hub-accent-fill)] text-[var(--hub-on-accent)] shadow-sm" : "text-[var(--hub-text)] hover:bg-[var(--hub-highlight)]",
              )}
            >
              <Icon className="size-[18px] shrink-0" aria-hidden="true" />{label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

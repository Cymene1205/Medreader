"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FolderOpen, House, LayoutPanelTop, MessageSquareText } from "lucide-react";
import { READER_HOME } from "@/lib/reader-links";
import { cn } from "@/lib/utils";

const destinations = [
  { href: READER_HOME, label: "阅读首页", icon: House },
  { href: "/app/library", label: "文献", icon: FolderOpen },
  { href: "/app/annotations", label: "批注", icon: MessageSquareText },
  { href: "/app", label: "工作台", icon: LayoutPanelTop },
];

export function ReaderHubNav() {
  const currentPath = usePathname();

  return (
    <aside className="border-b border-[var(--hub-border)] bg-[var(--hub-surface)] md:border-r md:border-b-0">
      <nav aria-label="阅读导航" className="flex flex-wrap gap-1 px-3 py-2.5 md:sticky md:top-16 md:flex-col md:py-5">
        {destinations.map(({ href, label, icon: Icon }) => {
          const active = currentPath === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-10 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active ? "bg-[var(--hub-accent-fill)] text-[var(--hub-on-accent)]" : "text-[var(--hub-text)] hover:bg-[var(--hub-highlight)]",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />{label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

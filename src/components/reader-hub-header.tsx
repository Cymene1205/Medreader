"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { ArrowUpRight, BookOpen, ChevronDown, LogOut, Settings2, UserRound } from "lucide-react";
import LLMSettingsDialog, { loadSettings, PROVIDER_PRESETS } from "@/components/llm-settings-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { READER_HOME } from "@/lib/reader-links";

const settingsChanged = "medreader:home-model-settings";

function subscribeToModel(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(settingsChanged, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(settingsChanged, update);
  };
}

function configuredModel() {
  const settings = loadSettings();
  return settings.apiKey.trim() ? settings.model || PROVIDER_PRESETS[settings.provider]?.model || "已配置" : "";
}

export function ReaderHubHeader({ account, serverModel }: { account: string; serverModel?: string }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const clientModel = useSyncExternalStore(subscribeToModel, configuredModel, () => "");
  const model = clientModel || serverModel;

  return (
    <header className="relative z-20 border-b border-[var(--hub-border)] bg-[var(--hub-surface)] md:sticky md:top-0">
      <div className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:px-7 lg:px-9">
        <Link href={READER_HOME} className="mr-auto flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex size-8 items-center justify-center rounded-lg bg-[var(--hub-accent-fill)] text-[var(--hub-on-accent)]"><BookOpen className="size-4" /></span>
          MedReader
        </Link>
        <Button variant="ghost" asChild size="sm"><Link href="/">了解项目 <ArrowUpRight className="size-3.5" /></Link></Button>
        <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)}>
          <Settings2 /> 模型与 API
          <span className="hidden max-w-32 truncate text-xs font-normal text-muted-foreground sm:inline" title={model}>{model || "未配置"}</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" title={account}>
              <UserRound /><span className="hidden max-w-32 truncate md:inline">{account}</span><span className="md:hidden">账号</span><ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="max-w-64 break-all">{account}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void signOut({ callbackUrl: "/login" })}><LogOut />退出登录</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <LLMSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} onSaved={() => window.dispatchEvent(new Event(settingsChanged))} />
    </header>
  );
}

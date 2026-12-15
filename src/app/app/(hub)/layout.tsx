import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ReaderHubHeader } from "@/components/reader-hub-header";
import { ReaderHubNav } from "@/components/reader-hub-nav";
import { currentUser } from "@/lib/current-user";
import portal from "./portal.module.css";
import styles from "./hub.module.css";

export default async function ReaderHubLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const serverModel = process.env.CUSTOM_LLM_API_KEY && process.env.CUSTOM_LLM_MODEL
    ? process.env.CUSTOM_LLM_MODEL
    : process.env.DEEPSEEK_API_KEY ? "DeepSeek（服务端）" : undefined;
  return (
    <div className={`${styles.shell} ${portal.portal} flex flex-col`}>
      <ReaderHubHeader account={user.email || user.name || "我的账号"} serverModel={serverModel} />
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] md:grid-cols-[11.5rem_minmax(0,1fr)] md:grid-rows-1">
        <ReaderHubNav />
        <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-7 md:py-8 lg:px-9">{children}</main>
      </div>
    </div>
  );
}

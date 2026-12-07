import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { KnowledgeForm } from "@/components/knowledge-form";
import { KNOWLEDGE_PATH } from "@/lib/knowledge/shared";

export default function AddKnowledgePage() {
  return (
    <div className="max-w-3xl space-y-5">
      <Link href={KNOWLEDGE_PATH} className="inline-flex items-center gap-1.5 text-sm text-[var(--hub-secondary)] hover:underline">
        <ArrowLeft className="size-4" /> 返回知识库
      </Link>
      <div>
        <h1 className="font-serif-cn text-3xl font-semibold sm:text-4xl">添加资料</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--hub-secondary)]">保存后，你的工作台可以检索和引用这些资料。</p>
      </div>
      <KnowledgeForm />
    </div>
  );
}

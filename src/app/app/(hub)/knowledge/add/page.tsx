import Link from "next/link";
import { HubTitle } from "../../hub-title";
import { ArrowLeft, BookPlus } from "lucide-react";
import { KnowledgeForm } from "@/components/knowledge-form";
import { KNOWLEDGE_PATH } from "@/lib/knowledge/shared";

export default function AddKnowledgePage() {
  return (
    <div className="max-w-3xl space-y-5">
      <Link href={KNOWLEDGE_PATH} className="inline-flex items-center gap-1.5 text-sm text-[var(--hub-secondary)] hover:underline">
        <ArrowLeft className="size-4" /> 返回知识库
      </Link>
      <HubTitle icon={BookPlus} title="添加资料" description="保存后，工作台可以检索和引用这些资料。" />
      <KnowledgeForm />
    </div>
  );
}

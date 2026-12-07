import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { findAttempt } from "@/lib/cns/attempt";
import { ownedEvidencePaper } from "@/lib/cns/evidence";
import { ensureCnsSeeded, parseJson, parseQuestions, questionsForTrack } from "@/lib/cns/seed";
import { readAttemptState, summarize } from "@/lib/cns/score";
import { toPublicQuestion } from "@/lib/cns/public";
import { CnsPlayer } from "@/components/cns/cns-player";
import { CnsReview } from "@/components/cns/cns-review";
import type { CnsAnswerResponse, CnsBackgroundBlock, CnsStage, CnsTier } from "@/lib/cns/types";

export const dynamic = "force-dynamic";

export default async function CnsCasePage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ track?: string; review?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const user = await currentUser();
  if (!user) redirect("/login");

  await ensureCnsSeeded();
  const cnsCase = await db.cnsCase.findUnique({ where: { slug } });
  if (!cnsCase || cnsCase.status !== "published") notFound();

  const track = query.track === "quick" ? "quick" : "full";
  const questions = questionsForTrack(slug, parseQuestions(cnsCase.questionsJson, slug), track);
  if (!questions.length) notFound();

  const attempt = await findAttempt(user.id, cnsCase.id);
  const state = readAttemptState(attempt?.stateJson, track);
  const summary = summarize(questions, state);
  const finishedAt = state.finishedAt ?? (track === "full" ? attempt?.finishedAt?.toISOString() : undefined);
  const stages = parseJson<CnsStage[]>(cnsCase.stagesJson, []);
  const source = summary.finished ? parseJson<CnsAnswerResponse["reveal"]>(cnsCase.sourceJson, null) : null;

  if (query.review === "1" && summary.finished) {
    const paperId = await ownedEvidencePaper(user.id, cnsCase.paperId, questions);
    return <CnsReview slug={slug} title={cnsCase.title} questions={questions} stages={stages} state={state} track={track} source={source} paperId={paperId} />;
  }

  return (
    <CnsPlayer key={track}
      slug={slug}
      track={track}
      title={cnsCase.title}
      subtitle={cnsCase.subtitle ?? ""}
      authorName={user.name?.trim() || "研究者"}
      stages={track === "quick" ? stages.filter((stage) => questions.some((q) => q.stage === stage.id)) : stages}
      tiers={parseJson<CnsTier[]>(cnsCase.tiersJson, [])}
      background={parseJson<{ blocks: CnsBackgroundBlock[]; paradox: string }>(cnsCase.backgroundJson, { blocks: [], paradox: "" })}
      questions={questions.map(toPublicQuestion)}
      initialState={{ ...state, finishedAt }}
      initialReveal={source}
    />
  );
}

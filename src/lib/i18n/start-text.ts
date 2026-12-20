import type { Messages } from "@/lib/i18n/messages/en";

/** The Learn page text for one language, plus the stage project titles in that language. */
export type StartText = Messages["start"] & { projectTitles: Record<string, string> };
type StageText = { title: string; goal: string; skills: string[]; career: string };

/** Stage text by stage id, falling back to the English data when a stage is missing. */
export function stageText(t: StartText, stage: { id: string; title: string; goal: string; skills: string[]; career: string }): StageText {
  return (t.stages as Record<string, StageText>)[stage.id] ?? stage;
}

export function levelText(t: StartText, level: string): { label: string; short: string; who: string } {
  return (t.levels as Record<string, { label: string; short: string; who: string }>)[level];
}

export function questionText(t: StartText, q: { stageId: string; prompt: string; options: string[]; why: string }) {
  return (t.questions as Record<string, { prompt: string; options: string[]; why: string }>)[q.stageId] ?? q;
}

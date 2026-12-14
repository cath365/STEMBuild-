import { generateText } from "ai";
import { AI_COACH_MODEL } from "@/lib/ai-coach";
import { HELP_SYSTEM, helpAvailable, helpPrompt, isQuestion, problemWith } from "@/lib/articles/ai-help";
import { publicArticle } from "@/lib/articles/queries";
import { getCurrentUser } from "@/lib/session";

// AI help on a published article: signed-in readers, fixed questions, nothing about the reader is sent.
// The limit is kept in this server's memory, as for the Workshop's AI designer: several servers each count.
const WINDOW_MS = 3_600_000, PER_WINDOW = 15;
const recent = new Map<string, number[]>();

export const maxDuration = 60;

export async function POST(request: Request) {
  let sameOrigin = false;
  try { sameOrigin = new URL(request.headers.get("origin") ?? "").host === (request.headers.get("host") ?? new URL(request.url).host); } catch { /* no origin */ }
  if (!sameOrigin) return Response.json({ error: "Same-origin request required." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to use AI help." }, { status: 401 });
  if (!helpAvailable()) return Response.json({ error: "AI help is switched off on this server." }, { status: 503 });
  const body = await request.json().catch(() => null) as { slug?: unknown; question?: unknown } | null;
  if (!body || typeof body.slug !== "string" || !isQuestion(body.question)) return Response.json({ error: "Choose one of the questions." }, { status: 400 });
  const article = await publicArticle(body.slug);
  if (!article) return Response.json({ error: "This article is not available." }, { status: 404 });

  const now = Date.now(), used = (recent.get(user.id) ?? []).filter((t) => now - t < WINDOW_MS);
  if (used.length >= PER_WINDOW) return Response.json({ error: `You have asked ${PER_WINDOW} times in the last hour. Try again later.` }, { status: 429 });
  if (recent.size > 5000) recent.clear();
  recent.set(user.id, [...used, now]);

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { text } = await generateText({ model: AI_COACH_MODEL, timeout: 25_000, maxOutputTokens: 1800, system: HELP_SYSTEM, prompt: helpPrompt(body.question, article) });
      const problem = problemWith(body.question, text, article);
      if (!problem) return Response.json({ answer: text.trim() });
      console.warn("article help refused:", problem);
    }
    return Response.json({ error: "The AI's answer contained something the article does not say, so it is not shown. The article itself has the facts." }, { status: 422 });
  } catch (e) {
    console.error("article help failed", e instanceof Error ? e.message : e);
    return Response.json({ error: "AI help could not be reached just now. Try again in a minute." }, { status: 502 });
  }
}

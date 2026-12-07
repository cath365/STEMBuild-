import { generateText } from "ai";
import { designPrompt, DESIGN_PROMPT_VERSION, DESIGN_SYSTEM_PROMPT, MAX_DESCRIPTION, parseDesign } from "@/lib/workshop/ai-design";

// Describe it, AI designs it: one model call per request (plus one repair call from the client if the
// design does not build). Same-origin only, size-limited and rate-limited per visitor.

// Free models on Vercel AI Gateway's free tier (checked in the catalogue, November 2026), tried in order;
// one that is busy or not available to this account is skipped. Both are reasoning models: they think
// before answering, so they need a generous output limit or the design is cut off.
// Set WORKSHOP_DESIGN_MODEL to a comma-separated list to use other models (e.g. a paid Claude model).
const FREE_MODELS = ["nvidia/nemotron-3.5-lightning-free", "reflection/beam-free"];
const MODELS = (process.env.WORKSHOP_DESIGN_MODEL ?? "").split(",").map((m) => m.trim()).filter(Boolean);
const CANDIDATES = MODELS.length ? MODELS : FREE_MODELS;
/** Several free models may be tried in turn: allow up to two minutes. */
export const maxDuration = 120;
const WINDOW_MS = 60 * 60 * 1000, PER_WINDOW = 20;
const recent = new Map<string, number[]>();

function limited(key: string): boolean {
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= PER_WINDOW) { recent.set(key, list); return true; }
  list.push(now); recent.set(key, list);
  if (recent.size > 5000) for (const [k, v] of recent) if (!v.some((t) => now - t < WINDOW_MS)) recent.delete(k);
  return false;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  let sameOrigin = false;
  try { sameOrigin = !!origin && new URL(origin).host === host; } catch { /* bad origin */ }
  if (!sameOrigin) return Response.json({ error: "Same-origin request required." }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > 40_000) return Response.json({ error: "Request too large." }, { status: 413 });
  if (process.env.AI_COACH_DISABLE_MODEL === "true" || process.env.WORKSHOP_DESIGN_DISABLED === "true")
    return Response.json({ error: "The AI designer is switched off on this server. You can still design parts with the shapes, import a file, or pick a ready-made design." }, { status: 503 });
  const who = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (limited(who)) return Response.json({ error: `You have asked for ${PER_WINDOW} designs in the last hour. Try again later, or edit the designs you have.` }, { status: 429 });

  let body: { description?: unknown; previous?: unknown; error?: unknown };
  try { body = await request.json(); } catch { return Response.json({ error: "Send JSON." }, { status: 400 }); }
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 3) return Response.json({ error: "Describe the part you want, for example: a phone stand for a 10 mm thick phone." }, { status: 400 });
  if (description.length > MAX_DESCRIPTION) return Response.json({ error: `Keep the description under ${MAX_DESCRIPTION} characters.` }, { status: 400 });
  const repair = typeof body.previous === "string" && typeof body.error === "string" ? { previous: body.previous, error: body.error } : undefined;

  const started = Date.now();
  let lastReply: ReturnType<typeof parseDesign> | null = null;
  for (const model of CANDIDATES) {
    try {
      const left = 110_000 - (Date.now() - started);
      if (left < 15_000) break;
      const result = await generateText({ model, timeout: Math.min(90_000, left), maxOutputTokens: 24_000, system: DESIGN_SYSTEM_PROMPT, prompt: designPrompt(description, repair) });
      // Some reasoning models leave the answer at the end of their reasoning when the text is empty.
      const text = result.text.trim() || (result.reasoningText ?? "");
      const reply = parseDesign(text, `ai${Date.now().toString(36)}`);
      if (!reply.ok && !reply.refused) console.warn("workshop design reply from", model, "finish:", result.finishReason, "text chars:", result.text.length, "reasoning chars:", result.reasoningText?.length ?? 0, "output tokens:", result.usage?.outputTokens);
      // A model that answered but gave no usable design: try the next one (unless it refused on purpose).
      if (!reply.ok && !reply.refused) { lastReply = reply; console.warn("workshop design: unusable reply from", model, reply.message); continue; }
      return Response.json({ ...reply, raw: reply.ok ? text.slice(0, 20000) : undefined, model, promptVersion: DESIGN_PROMPT_VERSION, ms: Date.now() - started });
    } catch (e) {
      console.error("workshop design failed with", model, e instanceof Error ? e.message : e);
    }
  }
  if (lastReply && !lastReply.ok) return Response.json({ ...lastReply, ms: Date.now() - started });
  return Response.json({ error: "The AI designer could not be reached just now. Try again in a minute." }, { status: 502 });
}

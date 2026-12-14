"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { audit, requirePlatformAdmin } from "@/lib/admin-scope";
import { db } from "@/lib/db";
import { deleteEvidence, storeEvidence } from "@/lib/evidence-storage";
import { hitRateLimit, POLICIES } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { evidenceSignature } from "@/lib/validation";
import { httpsUrl, isStep, nextStatus, readArticleForm, readingMinutes, readyProblems, RESERVED_SLUGS, sectionsOf, slugify, statusAfterEdit, STATUS_LABEL, type Step } from "./content";
import { publicWhere } from "./queries";

export type EditorState = { problems?: string[]; message?: string; updatedAt?: string };
const ADMIN = "/dashboard/admin/articles";
const STALE = "Somebody changed this article after you opened it. Copy your text, reload the page and make the change again.";

// Public pages live under src/app/[lang]; revalidatePath names the route, so every language is refreshed.
function refresh() { revalidatePath(ADMIN, "layout"); revalidatePath("/[lang]/tech-intelligence", "layout"); }

async function freeSlug(title: string) {
  const base = slugify(title) || "article";
  const slug = RESERVED_SLUGS.has(base) ? `${base}-article` : base;
  return (await db.article.findUnique({ where: { slug }, select: { id: true } })) ? `${slug}-${randomUUID().slice(0, 6)}` : slug;
}

async function pictureProblem(file: File, userId: string) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "The picture must be a JPG, PNG or WEBP file.";
  if (file.size > 3_500_000) return "The picture must be 3.5 MB or smaller.";
  if (!evidenceSignature(new Uint8Array(await file.slice(0, 12).arrayBuffer()), file.type)) return "The picture's content does not match its file type.";
  const limit = await hitRateLimit(POLICIES.mediaUploadsPerUser, userId);
  return limit.allowed ? null : limit.message;
}

/** Creates (id null) or changes an article. Publishing is a separate step: see moveArticle. */
export async function saveArticle(id: string | null, _: EditorState, form: FormData): Promise<EditorState> {
  const { user } = await requirePlatformAdmin();
  const old = id ? await db.article.findUnique({ where: { id } }) : null;
  if (id && !old) return { problems: ["This article no longer exists."] };
  if (old && old.updatedAt.toISOString() !== String(form.get("updatedAt"))) return { problems: [STALE] };

  const { input, problems } = readArticleForm(form);
  const field = (name: string, max: number) => String(form.get(name) ?? "").trim().slice(0, max) || null;
  const image = { imageAlt: field("imageAlt", 220), imageCredit: field("imageCredit", 200), imageLicence: field("imageLicence", 120), imageSourceUrl: null as string | null };
  const imageSource = field("imageSourceUrl", 500);
  if (imageSource && !(image.imageSourceUrl = httpsUrl(imageSource))) problems.push("The picture's source must be a full https:// address.");
  const upload = form.get("image"), file = upload instanceof File && upload.size > 0 ? upload : null;
  const remove = form.get("removeImage") === "on" && !file;
  if (file) { const p = await pictureProblem(file, user.id); if (p) problems.push(p); }
  // A correction may not take away what approval required.
  if (old?.status === "PUBLISHED") problems.push(...readyProblems({ ...input, ...image, imagePath: file ? "new" : remove ? null : old.imagePath }));
  if (problems.length) return { problems };

  const stored = file ? { imagePath: (await storeEvidence(`articles/${randomUUID()}`, file)).pathname, imageType: file.type } : remove ? { imagePath: null, imageType: null } : {};
  const { sources, sections, ...fields } = input;
  const data = { ...fields, sections: sections as Prisma.InputJsonObject, ...image, ...stored, readingMinutes: readingMinutes(input.intro, sections) };
  const rows = sources.map((s, position) => ({ ...s, position, publishedAt: s.publishedAt ? new Date(`${s.publishedAt}T00:00:00Z`) : null }));
  let saved: { id: string; slug: string; updatedAt: Date } | null;
  try {
    if (!old) saved = await db.article.create({ data: { ...data, slug: await freeSlug(input.title), authorId: user.id, sources: { create: rows } }, select: { id: true, slug: true, updatedAt: true } });
    else {
      const status = statusAfterEdit(old.status);
      saved = await db.$transaction(async (tx) => {
        const { count } = await tx.article.updateMany({ where: { id: old.id, updatedAt: old.updatedAt, status: old.status }, data: { ...data, status, ...(status !== old.status ? { reviewerId: null, factsCheckedAt: null } : {}), ...(old.status === "PUBLISHED" && old.publishedAt && old.publishedAt <= new Date() ? { correctedAt: new Date() } : {}) } });
        if (!count) return null;
        await tx.articleSource.deleteMany({ where: { articleId: old.id } });
        await tx.articleSource.createMany({ data: rows.map((r) => ({ ...r, articleId: old.id })) });
        return tx.article.findUniqueOrThrow({ where: { id: old.id }, select: { id: true, slug: true, updatedAt: true } });
      });
    }
  } catch (error) {
    if (stored.imagePath) await deleteEvidence(stored.imagePath).catch(() => undefined);
    throw error;
  }
  if (!saved) { if (stored.imagePath) await deleteEvidence(stored.imagePath).catch(() => undefined); return { problems: [STALE] }; }
  if (old?.imagePath && "imagePath" in stored) await deleteEvidence(old.imagePath).catch(() => undefined);
  await audit(user.id, old?.status === "PUBLISHED" ? "article.correct" : old ? "article.edit" : "article.create", { targetLabel: input.title, details: { articleId: saved.id } });
  refresh();
  if (!old) redirect(`${ADMIN}/${saved.id}?saved=1`);
  return { message: old.status === "APPROVED" ? "Saved. Because the article changed after it was approved, it is back in review." : old.status === "PUBLISHED" ? "Correction saved. Readers see it now, with the date." : "Saved.", updatedAt: saved.updatedAt.toISOString() };
}

/** Moves an article one step along Draft → Review → Approved → Published. */
export async function moveArticle(id: string, step: string, _: EditorState, form: FormData): Promise<EditorState> {
  const { user } = await requirePlatformAdmin();
  const article = await db.article.findUnique({ where: { id }, include: { sources: { select: { url: true } } } });
  if (!article) return { problems: ["This article no longer exists."] };
  const to = isStep(step) ? nextStatus(article.status, step) : null;
  if (!to) return { problems: [`An article that is “${STATUS_LABEL[article.status]}” cannot do that. Reload the page.`] };
  if (article.updatedAt.toISOString() !== String(form.get("updatedAt"))) return { problems: [STALE] };
  const data: Prisma.ArticleUpdateManyMutationInput & { reviewerId?: string | null } = { status: to };
  if (step === "approve" || step === "publish") {
    const problems = readyProblems({ ...article, sections: sectionsOf(article.sections) });
    if (step === "approve" && form.get("factsChecked") !== "on") problems.push("Open every source and check the facts, then tick the box.");
    if (step === "publish" && !article.factsCheckedAt) problems.push("The facts have not been checked.");
    if (problems.length) return { problems };
  }
  if (step === "approve") Object.assign(data, { reviewerId: user.id, factsCheckedAt: new Date() });
  if (to === "DRAFT") Object.assign(data, { reviewerId: null, factsCheckedAt: null, publishedAt: null, correctedAt: null, featured: false });
  if (to === "ARCHIVED") data.featured = false;
  if (step === "publish") {
    const now = new Date(), asked = String(form.get("publishAt") ?? "");
    const at = asked ? new Date(asked) : now;
    if (Number.isNaN(at.getTime()) || at.getTime() > now.getTime() + 366 * 86_400_000) return { problems: ["Choose a date within the next year, or leave it empty to publish now."] };
    data.publishedAt = at < now ? now : at;
  }
  const { count } = await db.article.updateMany({ where: { id, status: article.status, updatedAt: article.updatedAt }, data });
  if (!count) return { problems: [STALE] };
  await audit(user.id, `article.${step as Step}`, { targetLabel: article.title, details: { articleId: id } });
  refresh();
  return { message: `Now: ${STATUS_LABEL[to]}.` };
}

export async function featureArticle(id: string, featured: boolean) {
  const { user } = await requirePlatformAdmin();
  const { count } = await db.article.updateMany({ where: { id, status: "PUBLISHED" }, data: { featured } });
  if (!count) return;
  const article = await db.article.findUniqueOrThrow({ where: { id }, select: { slug: true, title: true } });
  await audit(user.id, featured ? "article.feature" : "article.unfeature", { targetLabel: article.title });
  refresh();
}

/** For good. A published article must be taken down first, so it is never deleted by one wrong click. */
export async function deleteArticle(id: string, _: EditorState, form: FormData): Promise<EditorState> {
  const { user } = await requirePlatformAdmin();
  if (form.get("sure") !== "on") return { problems: ["Tick the box to delete this article for good."] };
  const article = await db.article.findUnique({ where: { id }, select: { title: true, slug: true, imagePath: true } });
  const { count } = await db.article.deleteMany({ where: { id, status: { in: ["DRAFT", "ARCHIVED"] } } });
  if (!article || !count) return { problems: ["Only a draft or an archived article can be deleted. Archive it first."] };
  if (article.imagePath) await deleteEvidence(article.imagePath).catch(() => undefined);
  await audit(user.id, "article.delete", { targetLabel: article.title });
  refresh();
  redirect(ADMIN);
}

// ---- Readers (any signed-in user, their own rows only) ----

export async function setBookmark(articleId: string, on: boolean): Promise<{ ok: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false };
  if (!on) await db.articleBookmark.deleteMany({ where: { userId: user.id, articleId } });
  else {
    if (!await db.article.findFirst({ where: { AND: [{ id: articleId }, publicWhere()] }, select: { id: true } })) return { ok: false };
    await db.articleBookmark.upsert({ where: { userId_articleId: { userId: user.id, articleId } }, create: { userId: user.id, articleId }, update: {} });
  }
  return { ok: true };
}

export async function recordRead(articleId: string) {
  const user = await getCurrentUser();
  if (!user || !await db.article.findFirst({ where: { AND: [{ id: articleId }, publicWhere()] }, select: { id: true } })) return;
  await db.articleRead.upsert({ where: { userId_articleId: { userId: user.id, articleId } }, create: { userId: user.id, articleId }, update: { readAt: new Date() } });
}

export async function clearReadingHistory() {
  const user = await getCurrentUser();
  if (user) await db.articleRead.deleteMany({ where: { userId: user.id } });
  revalidatePath("/[lang]/tech-intelligence/saved", "page");
}

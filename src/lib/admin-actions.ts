"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { requireRole } from "@/lib/session";
import { componentBySlug } from "@/lib/build-catalog";
import { deleteEvidence, storeEvidence } from "@/lib/evidence-storage";
import { evidenceSignature } from "@/lib/validation";
import { validateDisplayName, validateEmail, validateNewPassword } from "@/lib/account-tokens";
import type { FormState } from "@/lib/account-actions";
import { recordAudit } from "@/lib/audit";
import { POLICIES, enforceRateLimit } from "@/lib/rate-limit";

function slugify(value: string) { return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

export async function createSchool(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) throw new Error("School name is required.");
  await db.$transaction(async (tx) => {
    const school = await tx.school.create({ data: { name, slug: `${slugify(name)}-${Date.now().toString(36)}` } });
    await recordAudit({ actor: admin, action: "school.create", targetType: "School", targetId: school.id, summary: `School "${name}" created.` }, tx);
  });
  revalidatePath("/dashboard/admin/schools");
}

/** Returns a message for the form instead of throwing, so a mistake never shows an error page. */
export async function createUser(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("ADMIN");
  const name = validateDisplayName(String(formData.get("displayName") ?? ""));
  if ("error" in name) return { error: name.error };
  const email = validateEmail(String(formData.get("email") ?? ""));
  if ("error" in email) return { error: email.error };
  const role = String(formData.get("role") ?? "STUDENT") as "STUDENT" | "TEACHER" | "ADMIN";
  if (!["STUDENT", "TEACHER", "ADMIN"].includes(role)) return { error: "Choose a role." };
  const schoolId = String(formData.get("schoolId") ?? "") || null;
  if (schoolId && !await db.school.findUnique({ where: { id: schoolId } })) return { error: "That school no longer exists. Refresh the page and choose again." };
  const password = String(formData.get("password") ?? "");
  const problem = validateNewPassword(password, password, email.value);
  if (problem) return { error: problem };
  if (await db.user.findUnique({ where: { email: email.value } })) return { error: `An account already uses ${email.value}. Find it in the list below; use "Reset link" if that person has forgotten the password.` };
  const passwordHash = await hashPassword(password);
  try {
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { displayName: name.value, email: email.value, passwordHash, role, schoolId } });
      await recordAudit({ actor: admin, action: "user.create", targetType: "User", targetId: user.id, summary: `${role} account created for ${name.value} (${email.value}) with a temporary password.`, metadata: { role, schoolId } }, tx);
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { error: `An account already uses ${email.value}.` };   // created at the same moment
    throw error;
  }
  revalidatePath("/dashboard/admin/users");
  return { message: `${role[0] + role.slice(1).toLowerCase()} account created for ${name.value} (${email.value}). Share the temporary password privately.` };
}

export async function createHardware(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const name = String(formData.get("name") ?? "").trim();
  const family = String(formData.get("family") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!name || !family) throw new Error("Hardware name and family are required.");
  await db.$transaction(async (tx) => {
    const hardware = await tx.hardwarePlatform.create({ data: { name, family, description, slug: `${slugify(name)}-${Date.now().toString(36)}` } });
    await recordAudit({ actor: admin, action: "hardware.create", targetType: "HardwarePlatform", targetId: hardware.id, summary: `Hardware platform "${name}" (${family}) added.` }, tx);
  });
  revalidatePath("/dashboard/admin/hardware");
}



export async function createRoboticsKit(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const schoolId = String(formData.get("schoolId") ?? "");
  const hardwarePlatformId = String(formData.get("hardwarePlatformId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const code = String(formData.get("code") ?? "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);
  if (!schoolId || !hardwarePlatformId || !name || !code) throw new Error("School, hardware platform, kit name and kit code are required.");
  const [school, hardware] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { id: true } }),
    db.hardwarePlatform.findUnique({ where: { id: hardwarePlatformId }, select: { id: true } }),
  ]);
  if (!school || !hardware) throw new Error("School or hardware platform was not found.");
  await db.$transaction(async (tx) => {
    const kit = await tx.roboticsKit.create({ data: { schoolId, hardwarePlatformId, name, code } });
    await recordAudit({ actor: admin, action: "kit.create", targetType: "RoboticsKit", targetId: kit.id, summary: `Robotics kit "${name}" (${code}) added.`, metadata: { schoolId, hardwarePlatformId } }, tx);
  });
  revalidatePath("/dashboard/admin/hardware");
}

export async function toggleRoboticsKit(kitId: string) {
  const admin = await requireRole("ADMIN");
  const kit = await db.roboticsKit.findUnique({ where: { id: kitId }, select: { active: true, name: true, code: true } });
  if (!kit) throw new Error("Robotics kit not found.");
  await db.$transaction(async (tx) => {
    await tx.roboticsKit.update({ where: { id: kitId }, data: { active: !kit.active } });
    await recordAudit({ actor: admin, action: kit.active ? "kit.deactivate" : "kit.activate", targetType: "RoboticsKit", targetId: kitId, summary: `Robotics kit "${kit.name}" (${kit.code}) ${kit.active ? "deactivated" : "activated"}.` }, tx);
  });
  revalidatePath("/dashboard/admin/hardware");
}

export async function createOutcome(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const skillId = String(formData.get("skillId") ?? "") || null;
  if (!code || !title || !description) throw new Error("Code, title and description are required.");
  if (skillId && !(await db.skill.findUnique({ where: { id: skillId } }))) throw new Error("Skill not found.");
  await db.$transaction(async (tx) => {
    const outcome = await tx.learningOutcome.create({ data: { code, title, description, skillId } });
    await recordAudit({ actor: admin, action: "outcome.create", targetType: "LearningOutcome", targetId: outcome.id, summary: `Learning outcome ${code} "${title}" created.` }, tx);
  });
  revalidatePath("/dashboard/admin/outcomes");
}

export async function createCourse(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!title || !description) throw new Error("Title and description are required.");
  await db.$transaction(async (tx) => {
    const course = await tx.course.create({ data: { title, slug: `${slugify(title)}-${Date.now().toString(36)}`, description, status: "DRAFT", difficulty: "BEGINNER" } });
    await recordAudit({ actor: admin, action: "course.create", targetType: "Course", targetId: course.id, summary: `Draft course "${title}" created.` }, tx);
  });
  revalidatePath("/dashboard/admin/curriculum");
}

export async function upsertLessonHardwareVariant(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const lessonId = String(formData.get("lessonId") ?? "");
  const hardwarePlatformId = String(formData.get("hardwarePlatformId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const wiringInstructions = String(formData.get("wiringInstructions") ?? "").trim();
  const gpioMappings = String(formData.get("gpioMappings") ?? "").trim();
  const codeLanguage = String(formData.get("codeLanguage") ?? "").trim();
  const programmingFramework = String(formData.get("programmingFramework") ?? "").trim();
  const codeSnippet = String(formData.get("sourceCode") ?? "").trim();
  const uploadProcedure = String(formData.get("uploadProcedure") ?? "").trim();
  const expectedOutput = String(formData.get("expectedOutput") ?? "").trim();
  const troubleshooting = String(formData.get("troubleshooting") ?? "").trim();

  if (!lessonId || !hardwarePlatformId || !wiringInstructions || !codeLanguage || !codeSnippet || !expectedOutput || !troubleshooting) {
    throw new Error("Lesson, board, wiring, language, source code, expected output and troubleshooting are required.");
  }

  const [lesson, hardware] = await Promise.all([
    db.lesson.findUnique({ where: { id: lessonId }, select: { id: true, title: true } }),
    db.hardwarePlatform.findUnique({ where: { id: hardwarePlatformId }, select: { id: true, name: true, active: true } }),
  ]);
  if (!lesson || !hardware || !hardware.active) throw new Error("Lesson or active hardware platform was not found.");

  await db.$transaction(async (tx) => {
    const existed = await tx.lessonHardwareVariant.findUnique({ where: { lessonId_hardwarePlatformId: { lessonId, hardwarePlatformId } }, select: { id: true } });
    const variant = await tx.lessonHardwareVariant.upsert({
      where: { lessonId_hardwarePlatformId: { lessonId, hardwarePlatformId } },
      create: {
        lessonId,
        hardwarePlatformId,
        title: title || `${lesson.title} — ${hardware.name}`,
        wiringInstructions,
        gpioMappings,
        codeLanguage,
        programmingFramework,
        codeSnippet,
        uploadProcedure,
        expectedOutput,
        troubleshooting,
      },
      update: {
        title: title || `${lesson.title} — ${hardware.name}`,
        wiringInstructions,
        gpioMappings,
        codeLanguage,
        programmingFramework,
        codeSnippet,
        uploadProcedure,
        expectedOutput,
        troubleshooting,
      },
    });
    await recordAudit({ actor: admin, action: existed ? "lesson_variant.update" : "lesson_variant.create", targetType: "LessonHardwareVariant", targetId: variant.id, summary: `${existed ? "Updated" : "Added"} the ${hardware.name} wiring and code for lesson "${lesson.title}".`, metadata: { lessonId, hardwarePlatformId } }, tx);
  });
  revalidatePath("/dashboard/admin/hardware/variants");
  revalidatePath(`/dashboard/student/lessons/${lessonId}`);
}

export async function upsertProjectHardwareVariant(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const projectId = String(formData.get("projectId") ?? "");
  const hardwarePlatformId = String(formData.get("hardwarePlatformId") ?? "");
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const wiringInstructions = String(formData.get("wiringInstructions") ?? "").trim();
  const gpioMappings = String(formData.get("gpioMappings") ?? "").trim();
  const codeLanguage = String(formData.get("codeLanguage") ?? "").trim();
  const programmingFramework = String(formData.get("programmingFramework") ?? "").trim();
  const sourceCode = String(formData.get("sourceCode") ?? "").trim();
  const uploadProcedure = String(formData.get("uploadProcedure") ?? "").trim();
  const expectedOutput = String(formData.get("expectedOutput") ?? "").trim();
  const troubleshooting = String(formData.get("troubleshooting") ?? "").trim();

  if (!projectId || !hardwarePlatformId || !wiringInstructions || !codeLanguage || !sourceCode || !expectedOutput || !troubleshooting) {
    throw new Error("Project, board, wiring, language, source code, expected output and troubleshooting are required.");
  }

  const [project, hardware] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { id: true, title: true } }),
    db.hardwarePlatform.findUnique({ where: { id: hardwarePlatformId }, select: { id: true, active: true, name: true } }),
  ]);
  if (!project || !hardware || !hardware.active) throw new Error("Project or active hardware platform was not found.");

  await db.$transaction(async (tx) => {
    const existed = await tx.projectHardware.findUnique({ where: { projectId_hardwarePlatformId: { projectId, hardwarePlatformId } }, select: { projectId: true } });
    await tx.projectHardware.upsert({
      where: { projectId_hardwarePlatformId: { projectId, hardwarePlatformId } },
      create: {
        projectId,
        hardwarePlatformId,
        notes,
        wiringInstructions,
        gpioMappings,
        codeLanguage,
        programmingFramework,
        sourceCode,
        uploadProcedure,
        expectedOutput,
        troubleshooting,
      },
      update: {
        notes,
        wiringInstructions,
        gpioMappings,
        codeLanguage,
        programmingFramework,
        sourceCode,
        uploadProcedure,
        expectedOutput,
        troubleshooting,
      },
    });
    await recordAudit({ actor: admin, action: existed ? "project_variant.update" : "project_variant.create", targetType: "ProjectHardware", targetId: `${projectId}:${hardwarePlatformId}`, summary: `${existed ? "Updated" : "Added"} the ${hardware.name} wiring and code for project "${project.title}".`, metadata: { projectId, hardwarePlatformId } }, tx);
  });
  revalidatePath("/dashboard/admin/hardware/variants");
  revalidatePath("/dashboard/student/projects");
}

export async function toggleUserActive(userId: string) {
  const admin = await requireRole("ADMIN");
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("User not found.");
  if (user.id === admin.id && user.isActive) throw new Error("You cannot disable your own account.");
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { isActive: !user.isActive } });
    await recordAudit({ actor: admin, action: user.isActive ? "user.disable" : "user.enable", targetType: "User", targetId: userId, summary: `${user.role} account ${user.displayName} (${user.email}) ${user.isActive ? "disabled" : "enabled"}.` }, tx);
  });
  revalidatePath("/dashboard/admin/users");
}

export async function setCourseStatus(courseId: string, formData: FormData) {
  const admin = await requireRole("ADMIN");
  const status = String(formData.get("status") ?? "DRAFT") as "DRAFT" | "PUBLISHED" | "ARCHIVED";
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) throw new Error("Invalid course status.");
  const course = await db.course.findUnique({ where: { id: courseId }, select: { title: true, status: true } });
  if (!course) throw new Error("Course not found.");
  await db.$transaction(async (tx) => {
    await tx.course.update({ where: { id: courseId }, data: { status } });
    await recordAudit({ actor: admin, action: "course.status", targetType: "Course", targetId: courseId, summary: `Course "${course.title}" changed from ${course.status} to ${status}.`, metadata: { from: course.status, to: status } }, tx);
  });
  revalidatePath("/dashboard/admin/curriculum");
}

export async function toggleHardwareActive(hardwareId: string) {
  const admin = await requireRole("ADMIN");
  const hardware = await db.hardwarePlatform.findUnique({ where: { id: hardwareId } });
  if (!hardware) throw new Error("Hardware platform not found.");
  await db.$transaction(async (tx) => {
    await tx.hardwarePlatform.update({ where: { id: hardwareId }, data: { active: !hardware.active } });
    await recordAudit({ actor: admin, action: hardware.active ? "hardware.deactivate" : "hardware.activate", targetType: "HardwarePlatform", targetId: hardwareId, summary: `Hardware platform "${hardware.name}" ${hardware.active ? "deactivated" : "activated"}.` }, tx);
  });
  revalidatePath("/dashboard/admin/hardware");
}

export async function createRubric(formData: FormData) {
  const admin = await requireRole("ADMIN");
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const lines = String(formData.get("criteria") ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  const parsed = lines.map((line, index) => {
    const [label, skillTag, maxRaw, ...descParts] = line.split("|").map((part) => part.trim());
    const maxScore = Number(maxRaw);
    if (!label || !skillTag || !Number.isFinite(maxScore) || maxScore <= 0) throw new Error(`Invalid criterion on line ${index + 1}.`);
    return { label, skillTag, maxScore, description: descParts.join(" | ") || label, order: index + 1 };
  });
  if (!name || !description || parsed.length === 0) throw new Error("Rubric name, description and at least one criterion are required.");
  const skills = await db.skill.findMany({ where: { slug: { in: parsed.map((item) => item.skillTag) } } });
  const skillBySlug = new Map(skills.map((skill) => [skill.slug, skill.id]));
  const criteria = parsed.map((item, index) => {
    const skillId = skillBySlug.get(item.skillTag);
    if (!skillId) throw new Error(`Unknown skill taxonomy slug on line ${index + 1}: ${item.skillTag}`);
    return { ...item, skillId };
  });
  await db.$transaction(async (tx) => {
    const rubric = await tx.rubric.create({ data: { name, description, criteria: { create: criteria } } });
    await recordAudit({ actor: admin, action: "rubric.create", targetType: "Rubric", targetId: rubric.id, summary: `Rubric "${name}" created with ${criteria.length} criteria.`, metadata: { criteria: criteria.map((c) => ({ label: c.label, maxScore: c.maxScore, skill: c.skillTag })) } }, tx);
  });
  revalidatePath("/dashboard/admin/rubrics");
}


const COMPONENT_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const COMPONENT_MEDIA_KINDS = new Set(["PHOTO", "PINOUT", "WIRING", "EXPECTED_RESULT", "COMMON_MISTAKE"]);

async function assertComponentMediaFile(value: FormDataEntryValue | null) {
  if (!(value instanceof File) || value.size === 0) throw new Error("Choose a JPG, PNG or WEBP image.");
  if (!COMPONENT_MEDIA_TYPES.has(value.type)) throw new Error("Component media must be JPG, PNG or WEBP.");
  if (value.size > 3_500_000) throw new Error("Component media must be 3.5 MB or smaller.");
  if (!evidenceSignature(new Uint8Array(await value.slice(0, 12).arrayBuffer()), value.type)) throw new Error("Image content does not match its file type.");
  return value;
}

export async function uploadComponentMedia(formData: FormData) {
  const admin = await requireRole("ADMIN");
  await enforceRateLimit(POLICIES.mediaUploadsPerUser, admin.id);
  const componentSlug = String(formData.get("componentSlug") ?? "").trim();
  const kind = String(formData.get("kind") ?? "PHOTO");
  const altText = String(formData.get("altText") ?? "").trim();
  const caption = String(formData.get("caption") ?? "").trim();
  const credit = String(formData.get("credit") ?? "").trim() || null;
  const licenseName = String(formData.get("licenseName") ?? "").trim() || null;
  const licenseUrl = String(formData.get("licenseUrl") ?? "").trim() || null;
  const sourceUrl = String(formData.get("sourceUrl") ?? "").trim() || null;
  const sortOrder = Math.max(0, Math.min(999, Number(formData.get("sortOrder") ?? 0) || 0));
  const file = await assertComponentMediaFile(formData.get("media"));

  if (!componentBySlug(componentSlug)) throw new Error("Unknown public component slug.");
  if (!COMPONENT_MEDIA_KINDS.has(kind)) throw new Error("Invalid component media kind.");
  if (altText.length < 3 || altText.length > 220) throw new Error("Alt text must be 3–220 characters.");
  if (caption.length < 3 || caption.length > 600) throw new Error("Caption must be 3–600 characters.");

  for (const [label, url] of [["License URL", licenseUrl], ["Source URL", sourceUrl]] as const) {
    if (url && !/^https:\/\//i.test(url)) throw new Error(`${label} must use HTTPS.`);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
  const pathname = `component-media/${componentSlug}/${randomUUID()}-${safeName}`;
  const stored = await storeEvidence(pathname, file);

  try {
    await db.$transaction(async (tx) => {
      const media = await tx.componentMedia.create({
        data: {
          componentSlug,
          kind: kind as "PHOTO" | "PINOUT" | "WIRING" | "EXPECTED_RESULT" | "COMMON_MISTAKE",
          storagePath: stored.pathname,
          originalName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          altText,
          caption,
          credit,
          licenseName,
          licenseUrl,
          sourceUrl,
          sortOrder,
          verified: false,
        },
      });
      await recordAudit({ actor: admin, action: "media.upload", targetType: "ComponentMedia", targetId: media.id, summary: `${kind} image uploaded for component "${componentSlug}" (unverified).`, metadata: { componentSlug, kind, sizeBytes: file.size, licenseName } }, tx);
    });
  } catch (error) {
    await deleteEvidence(stored.pathname).catch(() => undefined);
    throw error;
  }

  revalidatePath("/dashboard/admin/hardware/visuals");
  revalidatePath(`/components/${componentSlug}`);
}

export async function setComponentMediaVerified(mediaId: string, formData: FormData) {
  const admin = await requireRole("ADMIN");
  const verified = String(formData.get("verified") ?? "false") === "true";
  const media = await db.componentMedia.findUnique({ where: { id: mediaId }, select: { componentSlug: true, kind: true } });
  if (!media) throw new Error("Component media not found.");
  await db.$transaction(async (tx) => {
    await tx.componentMedia.update({ where: { id: mediaId }, data: { verified } });
    await recordAudit({ actor: admin, action: verified ? "media.verify" : "media.unverify", targetType: "ComponentMedia", targetId: mediaId, summary: `${media.kind} image for "${media.componentSlug}" marked ${verified ? "verified" : "unverified"}.` }, tx);
  });
  revalidatePath("/dashboard/admin/hardware/visuals");
  revalidatePath(`/components/${media.componentSlug}`);
}

export async function deleteComponentMedia(mediaId: string) {
  const admin = await requireRole("ADMIN");
  const media = await db.componentMedia.findUnique({ where: { id: mediaId } });
  if (!media) throw new Error("Component media not found.");
  await db.$transaction(async (tx) => {
    await tx.componentMedia.delete({ where: { id: mediaId } });
    await recordAudit({ actor: admin, action: "media.delete", targetType: "ComponentMedia", targetId: mediaId, summary: `${media.kind} image "${media.originalName}" for "${media.componentSlug}" deleted.`, metadata: { verified: media.verified, credit: media.credit } }, tx);
  });
  await deleteEvidence(media.storagePath).catch(() => undefined);
  revalidatePath("/dashboard/admin/hardware/visuals");
  revalidatePath(`/components/${media.componentSlug}`);
}

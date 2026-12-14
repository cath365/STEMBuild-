import Link from "next/link";
import { notFound } from "next/navigation";
import { AiHelp } from "@/components/ai-help";
import { CompressedEvidenceInput } from "@/components/compressed-evidence-input";
import { OfflineLessonDownload } from "@/components/offline-lesson-download";
import { HardwareVariantSelector, type HardwareVariantOption } from "@/components/hardware-variant-selector";
import { ShowcaseLearningJourney } from "@/components/showcase-learning-journey";
import { HardwareMonitor } from "@/components/hardware-monitor";
import { StoredSerialCapture } from "@/components/stored-serial-capture";
import type { OfflineLessonPackage } from "@/lib/offline-types";
import { db } from "@/lib/db";
import { percent } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { LEVEL_INFO } from "@/lib/learn/levels";
import { startLesson, startPracticalTask, startQuiz, submitPractical, submitQuiz } from "@/lib/learning-actions";

function metadataString(value: unknown, key: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = (value as Record<string, unknown>)[key];
  return typeof item === "string" ? item : null;
}

export default async function LessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const user = await requireRole("STUDENT");
  const { lessonId } = await params;
  const lesson = await db.lesson.findUnique({
    where: { id: lessonId },
    include: {
      module: { include: { course: true } },
      outcomes: { include: { outcome: { include: { skill: true } } } },
      progress: { where: { studentId: user.id } },
      prerequisites: { where: { prerequisite: { status: "PUBLISHED" } }, include: { prerequisite: { select: { id: true, title: true, progress: { where: { studentId: user.id }, select: { status: true } } } } } },
      hardwareVariants: { include: { hardwarePlatform: true, components: { include: { component: true } } }, orderBy: { title: "asc" } },
      quiz: { include: { questions: { orderBy: { order: "asc" }, select: { id: true, prompt: true, type: true, options: true, points: true, order: true } }, attempts: { where: { studentId: user.id }, orderBy: { attemptNo: "desc" } } } },
      practicalTasks: { include: { rubric: { include: { criteria: { orderBy: { order: "asc" }, include: { skill: true } } } }, submissions: { where: { studentId: user.id }, include: { evidence: true, troubleshooting: true, assessment: { include: { scores: { include: { criterion: true } } } }, hardwarePlatform: true }, orderBy: { submissionNo: "desc" } } } },
    },
  });
  if (!lesson || lesson.status !== "PUBLISHED") notFound();

  const assigned = await db.lessonAssignment.findFirst({ where: { lessonId, status: "ACTIVE", classroom: { enrollments: { some: { studentId: user.id, status: "ACTIVE" } } } } });
  if (!assigned) notFound();

  const hardwareIds = lesson.hardwareVariants.map((variant) => variant.hardwarePlatformId);
  const [openStarts, offlineCheckpoints, availableKits] = await Promise.all([
    db.learningEvent.findMany({
      where: { learnerId: user.id, lessonId, type: { in: ["QUIZ_STARTED", "PRACTICAL_TASK_STARTED"] } },
      select: { type: true, quizId: true, practicalTaskId: true, attemptNo: true, hardwarePlatformId: true, metadata: true },
    }),
    db.offlineLessonCheckpoint.findMany({ where: { learnerId: user.id, lessonId } }),
    user.schoolId ? db.roboticsKit.findMany({
      where: { schoolId: user.schoolId, active: true, hardwarePlatformId: { in: hardwareIds } },
      include: { hardwarePlatform: true },
      orderBy: { code: "asc" },
    }) : Promise.resolve([]),
  ]);
  const progress = lesson.progress[0]?.status ?? "NOT_STARTED";
  // Guidance only: the learner can still open and do this lesson.
  const missingPrerequisites = lesson.prerequisites.map((p) => p.prerequisite).filter((p) => p.progress[0]?.status !== "COMPLETED");
  const hardwareOptions = lesson.hardwareVariants.map((v) => ({ id: v.hardwarePlatform.id, name: v.hardwarePlatform.name }));
  const hardwareVariantsForSelector: HardwareVariantOption[] = lesson.hardwareVariants.map((variant) => ({
    hardwarePlatformId: variant.hardwarePlatformId,
    hardwarePlatform: variant.hardwarePlatform.name,
    components: variant.components.map((item) => `${item.quantity}× ${item.component.name}${item.notes ? ` — ${item.notes}` : ""}`),
    wiringInstructions: variant.wiringInstructions,
    gpioMappings: variant.gpioMappings,
    codeLanguage: variant.codeLanguage,
    programmingFramework: variant.programmingFramework,
    sourceCode: variant.codeSnippet,
    uploadProcedure: variant.uploadProcedure,
    expectedOutput: variant.expectedOutput,
    troubleshooting: variant.troubleshooting,
  }));
  const checkpointByTask = new Map(offlineCheckpoints.filter((item) => item.practicalTaskId).map((item) => [item.practicalTaskId!, item]));
  const showcaseEvidenceSubmitted = lesson.practicalTasks.some((task) => task.submissions.some((submission) => ["SUBMITTED", "NEEDS_REVISION", "ASSESSED"].includes(submission.status)));
  const showcaseTeacherReviewed = lesson.practicalTasks.some((task) => task.submissions.some((submission) => Boolean(submission.assessment)));
  const showcaseQuizAttempted = Boolean(lesson.quiz?.attempts.length);
  const offlineLesson: OfflineLessonPackage = {
    version: 1,
    ownerId: user.id,
    lessonId: lesson.id,
    lessonVersion: lesson.updatedAt.toISOString(),
    downloadedAt: new Date().toISOString(),
    courseTitle: lesson.module.course.title,
    moduleTitle: lesson.module.title,
    title: lesson.title,
    concept: lesson.concept || lesson.title,
    difficulty: lesson.difficulty,
    estimatedMinutes: lesson.estimatedMinutes,
    objective: lesson.objective,
    theory: lesson.theory,
    safetyNotes: lesson.safetyNotes,
    practicalChallenge: lesson.practicalChallenge,
    expectedOutput: lesson.expectedOutput,
    outcomes: lesson.outcomes.map(({ outcome }) => ({ code: outcome.code, title: outcome.title, skill: outcome.skill?.name ?? null })),
    hardwareVariants: lesson.hardwareVariants.map((variant) => ({
      hardwarePlatformId: variant.hardwarePlatformId,
      hardwarePlatform: variant.hardwarePlatform.name,
      components: variant.components.map((item) => ({ quantity: item.quantity, name: item.component.name, notes: item.notes })),
      wiringInstructions: variant.wiringInstructions,
      gpioMappings: variant.gpioMappings,
      codeLanguage: variant.codeLanguage,
      programmingFramework: variant.programmingFramework,
      codeSnippet: variant.codeSnippet,
      uploadProcedure: variant.uploadProcedure,
      expectedOutput: variant.expectedOutput,
      troubleshooting: variant.troubleshooting,
    })),
    practicalTasks: lesson.practicalTasks.map((task) => ({
      id: task.id, title: task.title, instructions: task.instructions, successCriteria: task.successCriteria, evidencePrompt: task.evidencePrompt,
      rubric: task.rubric.criteria.map((criterion) => ({ label: criterion.label, maxScore: criterion.maxScore, skill: criterion.skill?.name ?? null })),
    })),
  };

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">{lesson.module.course.title} / {lesson.module.title}</div><h1 style={{fontSize:38}}>{lesson.title}</h1><div className="inline"><span className="badge">{lesson.difficulty}</span><span className="badge" title={LEVEL_INFO[lesson.level].who}>{LEVEL_INFO[lesson.level].label}</span><span className="badge">~{lesson.estimatedMinutes} min</span><span className={progress === "COMPLETED" ? "badge badge-green" : "badge badge-yellow"}>{progress.replaceAll("_", " ")}</span></div></div><Link className="btn" href="/dashboard/student/learning-path">Back to path</Link></div>
    {missingPrerequisites.length ? <div className="card card-muted" role="note" data-testid="lesson-prerequisites"><strong>Before this lesson</strong><p className="small muted">This lesson builds on {missingPrerequisites.map((p) => p.title).join(", ")}. You can carry on, but finishing {missingPrerequisites.length === 1 ? "it" : "them"} first will make this easier.</p></div> : null}
    {lesson.slug === "smart-environment-monitor" ? <ShowcaseLearningJourney lessonStarted={progress !== "NOT_STARTED"} quizAttempted={showcaseQuizAttempted} evidenceSubmitted={showcaseEvidenceSubmitted} teacherReviewed={showcaseTeacherReviewed}/> : null}
    <div className="lesson-layout">
      <div className="stack">
        <div className="card"><div className="eyebrow">Core concept</div><h2 style={{fontSize:28,marginTop:8}}>{lesson.concept || lesson.title}</h2><div className="eyebrow" style={{marginTop:18}}>Learning objective</div><h3 style={{fontSize:22,marginTop:8}}>{lesson.objective}</h3><p className="lead" style={{fontSize:16}}>{lesson.theory}</p><div className="inline">{lesson.outcomes.map(({outcome}) => <span className="badge" key={outcome.id}>{outcome.code}: {outcome.title}{outcome.skill ? ` · ${outcome.skill.name}` : ""}</span>)}</div></div>
        <div className="notice"><strong>Safety:</strong> {lesson.safetyNotes}</div>
        <div className="card"><h2 style={{fontSize:26}}>Choose your board</h2><p className="muted">The concept, objective, assessment and skills stay the same. Only the implementation details below change for the selected board.</p><HardwareVariantSelector variants={hardwareVariantsForSelector} label="Compatible hardware"/></div>
        <div className="card"><div className="eyebrow">Practical challenge</div><h2 style={{fontSize:26,marginTop:8}}>{lesson.practicalChallenge}</h2><p className="muted"><strong>Expected result:</strong> {lesson.expectedOutput}</p>{progress === "NOT_STARTED" ? <form action={startLesson.bind(null, lesson.id)}><button className="btn btn-primary">Start practical lesson</button></form> : null}</div>

        {lesson.practicalTasks.map((task) => {
          const nextAttempt = task.submissions.length + 1;
          const started = openStarts.find((event) => event.type === "PRACTICAL_TASK_STARTED" && event.practicalTaskId === task.id && event.attemptNo === nextAttempt);
          const checkpoint = checkpointByTask.get(task.id);
          const startedKitId = metadataString(started?.metadata, "kitId");
          return <div className="card" key={task.id}><div className="eyebrow">Practical evidence</div><h2 style={{fontSize:26,marginTop:8}}>{task.title}</h2><p className="muted">{task.evidencePrompt}</p>
            {!started ? <form action={startPracticalTask.bind(null, task.id)} className="form" style={{marginTop:14}}><div className="field"><label>Board you will use for attempt {nextAttempt}</label><select className="select" name="hardwarePlatformId" required>{hardwareOptions.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>{availableKits.length ? <div className="field"><label>Shared robotics kit (optional)</label><select className="select" name="roboticsKitId"><option value="">No registered shared kit</option>{availableKits.map((kit) => <option key={kit.id} value={kit.id}>{kit.code} · {kit.hardwarePlatform.name}</option>)}</select><span className="small muted">Several learners may use the same physical kit; your attempts and assessment remain individual.</span></div> : null}<button className="btn btn-primary">Start practical task</button><div className="small muted">Starting the task records the attempt start time so duration can be measured from real learner activity.</div></form> : <form action={submitPractical} className="form" style={{marginTop:14}}><input type="hidden" name="taskId" value={task.id}/><div className="field"><label>Microcontroller / platform actually used</label><select className="select" name="hardwarePlatformId" defaultValue={started.hardwarePlatformId ?? hardwareOptions[0]?.id} required>{hardwareOptions.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>{availableKits.length ? <div className="field"><label>Shared robotics kit</label><select className="select" name="roboticsKitId" defaultValue={startedKitId ?? ""}><option value="">No registered shared kit</option>{availableKits.map((kit) => <option key={kit.id} value={kit.id}>{kit.code} · {kit.hardwarePlatform.name}</option>)}</select></div> : null}<CompressedEvidenceInput label="Evidence photo or PDF"/><div className="small muted">Evidence stays online-only and private. Server upload limit: 3.5 MB after optional on-device compression.</div><details className="hw-evidence"><summary>Optional: attach live readings from your board (USB)</summary><HardwareMonitor evidenceInputName="serialCapture"/></details><div className="field"><label>What did you build / observe?</label><textarea className="textarea" name="studentNotes" defaultValue={checkpoint?.notes ?? ""} required/></div><div className="field"><label>Code used or changed</label><textarea className="textarea" name="codeSnippet" defaultValue={checkpoint?.codeDraft ?? ""} placeholder="Paste the relevant code or explain that no code was required."/></div><div className="grid grid-3"><div className="field"><label>Problem found</label><textarea className="textarea" name="issue" defaultValue={checkpoint?.troubleshooting ?? ""}/></div><div className="field"><label>What you tried</label><textarea className="textarea" name="actionTried"/></div><div className="field"><label>Result</label><textarea className="textarea" name="result"/></div></div>{checkpoint ? <div className="small muted">Offline draft last synchronized {checkpoint.syncedAt.toLocaleString()}.</div> : null}<button className="btn btn-primary">Submit practical evidence</button></form>}
            {task.submissions.length ? <div style={{marginTop:22}}><h3>Submission history</h3><div className="stack" style={{marginTop:10}}>{task.submissions.map((s) => <div className="card card-muted" key={s.id}><div className="inline"><span className="badge">Attempt {s.submissionNo}</span><span className={s.status === "ASSESSED" ? "badge badge-green" : s.status === "NEEDS_REVISION" ? "badge badge-yellow" : "badge"}>{s.status.replaceAll("_", " ")}</span><span className="badge">{s.hardwarePlatform.name}</span></div><p className="muted">{s.studentNotes}</p><div className="inline">{s.evidence.map((e) => <a className="btn" target="_blank" rel="noreferrer" href={`/api/evidence/${e.id}`} key={e.id}>View {e.type.toLowerCase()} evidence</a>)}</div><StoredSerialCapture value={s.serialCapture}/>{s.troubleshooting.length ? <><h3 style={{marginTop:14}}>Troubleshooting record</h3>{s.troubleshooting.map((t) => <p className="small muted" key={t.id}><strong>Issue:</strong> {t.issue} · <strong>Tried:</strong> {t.actionTried} · <strong>Result:</strong> {t.result}</p>)}</> : null}{s.assessment ? <div style={{marginTop:14}}><div className="inline"><strong>Teacher assessment</strong><span className="badge badge-green">{percent(s.assessment.totalScore, s.assessment.maxScore)}</span></div><p>{s.assessment.feedback}</p></div> : null}</div>)}</div></div> : null}
          </div>;
        })}

        {lesson.quiz ? (() => {
          const nextAttempt = lesson.quiz.attempts.length + 1;
          const started = openStarts.some((event) => event.type === "QUIZ_STARTED" && event.quizId === lesson.quiz!.id && event.attemptNo === nextAttempt);
          const latest = lesson.quiz.attempts[0];
          return <div className="card"><div className="eyebrow">Knowledge check</div><h2 style={{fontSize:26,marginTop:8}}>{lesson.quiz.title}</h2>{latest ? <p className="muted">Latest attempt: <strong>{percent(latest.score, latest.maxScore)}</strong> — {latest.passed ? "passed" : "retry recommended"}.</p> : null}{!started ? <form action={startQuiz.bind(null, lesson.quiz.id)}><button className="btn">Start quiz attempt {nextAttempt}</button></form> : <form action={submitQuiz.bind(null, lesson.quiz.id)} className="form">{lesson.quiz.questions.map((q) => <fieldset className="card card-muted" key={q.id} style={{borderColor:"var(--border)"}}><legend><strong>{q.order}. {q.prompt}</strong></legend><div className="form" style={{marginTop:10}}>{(Array.isArray(q.options) ? q.options : []).map((option) => <label className="inline" key={String(option)}><input type="radio" name={`q_${q.id}`} value={String(option)} required/> <span>{String(option)}</span></label>)}</div></fieldset>)}<button className="btn">Submit quiz</button></form>}</div>;
        })() : null}
      </div>
      <aside className="stack"><div className="card"><div className="eyebrow">Low-data mode</div><h3 style={{margin:"8px 0 12px"}}>Keep this lesson for offline study</h3><p className="small muted">Downloads only curriculum instructions and practical prompts. Assessments, evidence, teacher records and AI remain online-only.</p><OfflineLessonDownload lesson={offlineLesson}/></div><div className="card"><div className="eyebrow">STEMBuild AI Lab Coach</div><h3 style={{margin:"8px 0 12px"}}>Need a structured next-step plan?</h3><p className="small muted">The AI Lab Coach reviews your stored learning evidence and builds an OBSERVE → REASON → PLAN → GUIDE → CHECK → ADAPT sequence. It cannot mark practical work as passed.</p><Link className="btn btn-primary" href={`/dashboard/student/ai-lab-coach?lesson=${lesson.id}`}>Open AI Lab Coach</Link></div><div className="card"><div className="eyebrow">Approved lesson guidance</div><h3 style={{margin:"8px 0 12px"}}>Quick troubleshooting lookup</h3><AiHelp lessonId={lesson.id} hardware={hardwareOptions}/></div><div className="card"><h3>Teacher rubric</h3><p className="small muted">You are assessed on practical evidence, not only the quiz.</p><ul className="list">{lesson.practicalTasks[0]?.rubric.criteria.map((c) => <li key={c.id}>{c.label} — {c.maxScore} pts{c.skill ? ` · ${c.skill.name}` : ""}</li>)}</ul></div></aside>
    </div>
  </>;
}

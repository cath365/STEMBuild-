"use client";

// The assigned 3D Workshop task (opened from /workshop?task=…): what to do, and a "Check my work"
// button that checks the saved project and, for a signed-in pupil, records the result for the teacher.

import { useEffect, useState, useSyncExternalStore } from "react";
import { recordActivity } from "@/lib/activity-actions";
import { parseProject } from "@/lib/workshop/project";
import { findWorkshopTask, type TaskCheck, type WorkshopTask } from "@/lib/workshop/tasks";

const PROJECT_KEY = "stembuild-workshop-project-v1";

export function WorkshopTaskPanel() {
  const taskId = useSyncExternalStore(() => () => undefined, () => new URLSearchParams(location.search).get("task") ?? "", () => "");
  const task: WorkshopTask | null = findWorkshopTask(taskId);
  const [checks, setChecks] = useState<TaskCheck[] | null>(null);
  const [saved, setSaved] = useState<string>("");

  useEffect(() => {
    if (findWorkshopTask(taskId)) void recordActivity("WORKSHOP_PROJECT", taskId, false).catch(() => undefined);   // started
  }, [taskId]);
  if (!task) return null;

  const check = async () => {
    const p = parseProject(localStorage.getItem(PROJECT_KEY) ?? "");
    const result = p ? task.check(p) : [{ label: "Open or create a project in the Workshop first", ok: false }];
    setChecks(result);
    if (result.every((c) => c.ok)) {
      const r = await recordActivity("WORKSHOP_PROJECT", task.id, true).catch(() => ({ saved: false }));
      setSaved(r.saved ? "Your teacher can now see this task as done." : "Well done! (Sign in with your class account so your teacher sees it.)");
    } else setSaved("");
  };

  return <section className="container ws-task card" aria-labelledby="ws-task-title" data-testid="workshop-task" style={{ margin: "12px auto" }}>
    <div className="eyebrow">Assigned task · {task.level}</div>
    <h2 id="ws-task-title" style={{ fontSize: 22 }}>{task.title}</h2>
    <p className="muted">{task.brief}</p>
    <details><summary>Steps</summary><ol>{task.steps.map((s) => <li key={s}>{s}</li>)}</ol></details>
    <button type="button" className="btn btn-primary" onClick={() => void check()} data-testid="task-check">Check my work</button>
    {checks ? <ul className="ws-task-checks" data-testid="task-results">{checks.map((c) => <li key={c.label}>{c.ok ? "✓" : "✗"} {c.label}</li>)}</ul> : null}
    {checks ? <p role="status"><strong>{checks.every((c) => c.ok) ? `All checks passed. ${saved}` : "Not finished yet: fix the ✗ items and check again."}</strong></p> : null}
  </section>;
}

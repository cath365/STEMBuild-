"use client";

// Opens a Robot Builder robot in the 3D Workshop as a CAD project. The Workshop keeps one project in
// this browser: if one is there, the learner is asked first and a copy of it is downloaded (open it
// again with "Open project file"), so nothing is lost.

import type { RobotLayout } from "@/lib/parts3d/robot-layout";
import { readStoredValue, writeStoredValue } from "@/lib/use-stored-value";

const KEY = "stembuild-workshop-project-v1";

export async function openRobotInWorkshop(layout: RobotLayout, title: string) {
  const [{ robotWorkshopProject }, { parseProject }] = await Promise.all([import("@/lib/parts3d/workshop-robot"), import("@/lib/workshop/project")]);
  const existing = readStoredValue(KEY);
  const current = existing ? parseProject(existing) : null;
  if (current && (current.bodies.length || current.parts.length)) {
    const ok = window.confirm(`Your 3D Workshop already holds the project "${current.name}". Replace it with ${title}?\n\nA copy of "${current.name}" is downloaded first: open it again any time with "Open project file".`);
    if (!ok) return false;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(current, null, 1)], { type: "application/json" }));
    a.download = `${current.name.replace(/[^\w-]+/g, "_") || "project"}.stembuild-workshop.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  writeStoredValue(KEY, JSON.stringify(robotWorkshopProject(layout, title)));
  // A full page load, so the Workshop starts fresh with the new project.
  window.location.assign(new URL("/workshop", window.location.origin).href);
  return true;
}

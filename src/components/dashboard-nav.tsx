"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brand } from "@/components/brand";
import { SharedDeviceSignOut } from "@/components/shared-device-signout";
import { PwaInstallButton } from "@/components/pwa-install-button";

const links = {
  STUDENT: [
    ["Overview", "/dashboard/student"], ["Learning path", "/dashboard/student/learning-path"], ["Build library", "/projects"], ["Components", "/components"], ["Virtual lab", "/tools"], ["AI Lab Coach", "/dashboard/student/ai-lab-coach"], ["Saved articles", "/tech-intelligence/saved"], ["Projects", "/dashboard/student/projects"], ["Engineering projects", "/dashboard/engineering"], ["Progress", "/dashboard/student/progress"], ["My account", "/dashboard/account"],
  ],
  TEACHER: [
    ["Overview", "/dashboard/teacher"], ["Classes", "/dashboard/teacher/classes"], ["Reviews", "/dashboard/teacher/reviews"], ["Analytics", "/dashboard/teacher/analytics"], ["Engineering projects", "/dashboard/engineering"], ["My account", "/dashboard/account"],
  ],
  ADMIN: [
    ["Overview", "/dashboard/admin"], ["Users", "/dashboard/admin/users"], ["Schools", "/dashboard/admin/schools"], ["School requests", "/dashboard/admin/schools/requests"], ["Activity log", "/dashboard/admin/activity"], ["Content", "/dashboard/admin/content"], ["Articles", "/dashboard/admin/articles"], ["Curriculum", "/dashboard/admin/curriculum"], ["Hardware", "/dashboard/admin/hardware"], ["Visual media", "/dashboard/admin/hardware/visuals"], ["Board variants", "/dashboard/admin/hardware/variants"], ["Rubrics", "/dashboard/admin/rubrics"], ["Skills", "/dashboard/admin/skills"], ["Outcomes", "/dashboard/admin/outcomes"], ["My account", "/dashboard/account"],
  ],
} as const;

// Shared curriculum, hardware and assessment pages: whole-site administrators only.
const PLATFORM_ONLY = new Set(["/dashboard/admin/schools/requests", "/dashboard/admin/articles", "/dashboard/admin/curriculum", "/dashboard/admin/hardware", "/dashboard/admin/hardware/visuals", "/dashboard/admin/hardware/variants", "/dashboard/admin/rubrics", "/dashboard/admin/skills", "/dashboard/admin/outcomes"]);

export function DashboardNav({ role, name, learnerId, schoolAdmin = false }: { role: keyof typeof links; name: string; learnerId?: string; schoolAdmin?: boolean }) {
  const pathname = usePathname();
  const items = links[role].filter(([, href]) => !(schoolAdmin && PLATFORM_ONLY.has(href)));
  const activeHref = items.find(([, href]) => pathname === href)?.[1] ?? [...items].reverse().find(([label, href]) => label !== "Overview" && pathname.startsWith(`${href}/`))?.[1];
  return <aside className="sidebar">
    <Brand />
    <div className="workspace-label">{role === "STUDENT" ? "Learner workspace" : role === "TEACHER" ? "Teacher workspace" : schoolAdmin ? "School administration" : "Administration"}</div>
    <nav className="nav" aria-label="Workspace navigation">{items.map(([label, href]) => {
      const active = activeHref === href;
      return <Link key={href} href={href} aria-current={active ? "page" : undefined}>{label}</Link>;
    })}</nav>
    <div className="sidebar-footer">
      <PwaInstallButton />
      <div className="small muted" style={{marginBottom:10}}>{name}<br />{role.toLowerCase()}</div>
      <SharedDeviceSignOut learnerId={learnerId}/>
    </div>
  </aside>;
}

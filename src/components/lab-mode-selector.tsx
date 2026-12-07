"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { RobotGarage } from "@/components/robot-kits";
import { RobotCADWorkspace } from "@/components/robot-cad-workspace";
import { CircuitStudio } from "@/components/circuit-studio";
import Link from "next/link";

type LabMode = "circuit" | "robot" | "cad";
const modes: {
  id: LabMode;
  title: string;
  description: string;
  tag: string;
  anchor: string;
}[] = [
  {
    id: "circuit",
    title: "Circuit Builder",
    description: "Breadboard, Arduino and sketch, tested live.",
    tag: "Electronics",
    anchor: "workbench",
  },
  {
    id: "robot",
    title: "Robot Builder",
    description: "Bolt a real kit together, wire it, then drive it.",
    tag: "Robotics",
    anchor: "robot-arena",
  },
  {
    id: "cad",
    title: "CAD Workspace",
    description: "Arrange true-size parts, check fit, export.",
    tag: "Mechanical",
    anchor: "robot-cad",
  },
];

function ModeIcon({ id }: { id: LabMode }) {
  const paths: Record<LabMode, string> = {
    circuit: "M4 7h16v10H4zM7 7V4M11 7V4M15 7V4M7 20v-3M11 20v-3M15 20v-3M8 11h4v2H8z",
    robot: "M5 9h14v7H5zM8 9V6h8v3M7.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16.5 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM9 12.5h1M14 12.5h1",
    cad: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  };
  return <svg className="lab-mode-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[id]} /></svg>;
}

function modeFromHash(hash: string): LabMode | null {
  if (hash === "#robot-arena" || hash === "#robotics") return "robot";
  if (hash === "#robot-cad" || hash === "#cad") return "cad";
  if (hash === "#workbench" || hash === "#circuit") return "circuit";
  return null;
}

export function LabModeSelector() {
  const [mode, setMode] = useState<LabMode>("circuit");
  const [focused, setFocused] = useState(false);
  const tabs = useRef<Partial<Record<LabMode, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const followHash = () => {
      const destination = modeFromHash(window.location.hash);
      if (destination) setMode(destination);
    };
    followHash();
    window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, []);

  function chooseMode(next: LabMode) {
    setMode(next);
    setFocused(true);
    const anchor = modes.find((item) => item.id === next)?.anchor ?? "workbench";
    window.history.replaceState(null, "", `#${anchor}`);
  }

  useEffect(() => {
    if (!focused) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [focused]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const last = modes.length - 1;
    const target = event.key === "Home" ? 0
      : event.key === "End" ? last
      : event.key === "ArrowRight" ? (index + 1) % modes.length
      : (index + last) % modes.length;
    const next = modes[target].id;
    chooseMode(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className={focused ? "lab-modes lab-focus" : "lab-modes"} role={focused ? "dialog" : undefined} aria-modal={focused || undefined} aria-label={focused ? "STEMBuild full workspace" : undefined} onKeyDown={event => {
      if (!focused) return;
      if (event.key === "Escape") { event.preventDefault(); setFocused(false); tabs.current[mode]?.focus(); }
      if (event.key === "Tab") {
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button,select,input,textarea,a[href],[tabindex="0"]')).filter(node => node.getClientRects().length && !node.hasAttribute('disabled') && node.tabIndex >= 0);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }}>
      <div className="lab-focus-bar"><strong>STEMBuild Workbench</strong><button className="btn" onClick={() => setFocused(!focused)}>{focused ? "Back to lab page" : "Open full workspace"}</button></div>
      <div className="lab-modes-heading">
        <h2>Workbench</h2>
        <p>Switch workspaces at any time; your work in each is kept. Projects save in this browser. Download a backup to move them to another computer.</p>
      </div>

      <div className="lab-modes-tabs" role="tablist" aria-label="3D Lab workspaces">
        {modes.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => { tabs.current[item.id] = node; }}
            type="button"
            role="tab"
            id={`lab-tab-${item.id}`}
            aria-controls={`lab-panel-${item.id}`}
            aria-selected={mode === item.id}
            tabIndex={mode === item.id ? 0 : -1}
            onClick={() => chooseMode(item.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            className={mode === item.id ? "lab-mode-tab selected" : "lab-mode-tab"}
          >
            <ModeIcon id={item.id} />
            <span className="lab-mode-text"><strong>{item.title}</strong><span className="lab-mode-description">{item.description}</span></span>
            <span className="lab-mode-tag">{item.tag}</span>
          </button>
        ))}
      </div>

      <div id="lab-panel-circuit" role="tabpanel" aria-labelledby="lab-tab-circuit" tabIndex={0} className="lab-mode-panel" hidden={mode !== "circuit"}>
        <div className="bb-workshop-choices">
          <div>
            <p className="eyebrow">Circuit builder · Free workspace</p>
            <p>Build freely on the breadboard below. <Link href="/learn/arduino-led-blink">New to electronics? Start the complete Learn → Build → Remember LED journey.</Link> For step-by-step Arduino lessons and full AVR firmware simulation, use the guided circuit page.</p>
          </div>
          <Link className="btn" href="/3d-lab/guided">Open guided circuit lessons →</Link>
        </div>
        <CircuitStudio active={mode === "circuit"} />
      </div>
      <div id="lab-panel-robot" role="tabpanel" aria-labelledby="lab-tab-robot" tabIndex={0} className="lab-mode-panel" hidden={mode !== "robot"}>
        <RobotGarage active={mode === "robot"} />
      </div>
      <div id="lab-panel-cad" role="tabpanel" aria-labelledby="lab-tab-cad" tabIndex={0} className="lab-mode-panel" hidden={mode !== "cad"}>
        <RobotCADWorkspace active={mode === "cad"} />
      </div>
    </div>
  );
}

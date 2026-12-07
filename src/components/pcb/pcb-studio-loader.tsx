"use client";

import dynamic from "next/dynamic";

// PCB Studio keeps the design in browser storage and uses canvas / WebGL, so it renders only in the browser.
export const PcbStudioLoader = dynamic(() => import("@/components/pcb/pcb-studio").then((m) => m.PcbStudio), {
  ssr: false,
  loading: () => <div className="hw-loading" role="status"><span className="hw-spinner" aria-hidden="true" />Loading PCB Studio…</div>,
});

"use client";

import dynamic from "next/dynamic";

// The lab uses WebGL and browser storage, so it renders only in the browser. three.js loads with it,
// not with the rest of the site.
export const HardwareLabLoader = dynamic(() => import("@/components/hwlab/hardware-lab").then((m) => m.HardwareLab), {
  ssr: false,
  loading: () => <div className="hw-loading" role="status"><span className="hw-spinner" aria-hidden="true" />Loading the 3D Hardware Lab…</div>,
});

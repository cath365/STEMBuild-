"use client";

import dynamic from "next/dynamic";

// The Workshop uses WebGL, a geometry worker and browser storage, so it renders only in the browser.
export const WorkshopLoader = dynamic(() => import("@/components/workshop/workshop").then((m) => m.Workshop), {
  ssr: false,
  loading: () => <div className="hw-loading" role="status"><span className="hw-spinner" aria-hidden="true" />Loading the 3D Engineering Workshop…</div>,
});

"use client";

import dynamic from "next/dynamic";

// The studio keeps designs in this browser's storage and draws with browser-only APIs,
// so it is rendered on the client only.
export const DesignStudioLoader = dynamic(() => import("@/components/design/design-studio").then((m) => m.DesignStudio), {
  ssr: false,
  loading: () => <p className="muted">Loading the design studio…</p>,
});

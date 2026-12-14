"use client";

import dynamic from "next/dynamic";

/** Drawn in the browser only: the design is kept in this browser's storage. */
export const BoardDesignerLoader = dynamic(() => import("@/components/tools/board-designer").then((m) => m.BoardDesigner), { ssr: false, loading: () => <p className="muted">Opening the board designer…</p> });

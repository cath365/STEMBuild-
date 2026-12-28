"use client";

/** A button that opens the browser's print dialog. Hidden on paper. */
export function PrintButton({ label }: { label: string }) {
  return <button type="button" className="btn btn-primary no-print" onClick={() => window.print()}>{label}</button>;
}

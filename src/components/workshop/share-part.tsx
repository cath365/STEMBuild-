"use client";

import { useState } from "react";
import type { PartDef } from "@/lib/workshop/cad";
import { encodePart, shareUrl } from "@/lib/workshop/share";

/** Make a link that opens this part in anyone's virtual printer, ready to print. */
export function SharePart({ part }: { part: PartDef }) {
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const make = async () => {
    const payload = encodePart(part);
    if (!payload) { setNote("This part is too large to share as a link (big imported meshes): use Download STL instead."); return; }
    const url = shareUrl(window.location.origin, payload);
    setLink(url);
    try { await navigator.clipboard.writeText(url); setNote("Link copied. Anyone who opens it gets this part in their printer, ready to print."); }
    catch { setNote("Copy this link. Anyone who opens it gets this part in their printer, ready to print."); }
  };
  return <span className="ws-share">
    <button type="button" onClick={() => void make()} data-testid="share-part">Share link</button>
    {link ? <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} data-testid="share-link" aria-label="Share link" /> : null}
    {note ? <small className="pcb-muted">{note}</small> : null}
  </span>;
}

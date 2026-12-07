"use client";

// The practice API's data, shared by the terminal's curl and the HTTP client, kept on this device.

import { isPractice, newApiState, practiceApi, realFetch, type ApiRequest, type ApiResponse, type ApiState } from "@/lib/dev/api";

const KEY = "stembuild-dev-api-v1";
let state: ApiState | null = null;
function get(): ApiState {
  if (state) return state;
  try { state = JSON.parse(localStorage.getItem(KEY) ?? "") as ApiState; } catch { state = newApiState(); }
  return state!;
}
export function resetPracticeApi() { state = newApiState(); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full */ } }

/** Sends a request: the practice API answers here; any other address goes over the internet. */
export async function send(req: ApiRequest): Promise<ApiResponse> {
  if (!isPractice(req.url)) return realFetch(req);
  const t0 = performance.now();
  let res: ApiResponse;
  try {
    const r = practiceApi(get(), req);
    state = r.state;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full */ }
    res = r.res;
  } catch (e) {
    res = { status: 400, statusText: "Bad Request", headers: {}, body: `Invalid request: ${e instanceof Error ? e.message : String(e)}`, ms: 0, real: false };
  }
  await new Promise((r) => setTimeout(r, 30 + Math.random() * 40)); // a little network delay
  return { ...res, ms: Math.round(performance.now() - t0) };
}

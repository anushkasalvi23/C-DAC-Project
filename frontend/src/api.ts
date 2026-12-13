import type { DetectionRecord, DetectionSettings, HealthResponse, SampleVideo } from "./types";

const STORAGE_KEY = "agni.apiUrl";
export const DEFAULT_API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";

export const loadApiUrl = () => localStorage.getItem(STORAGE_KEY) || DEFAULT_API_URL;
export const saveApiUrl = (url: string) => localStorage.setItem(STORAGE_KEY, url.replace(/\/+$/, ""));

const clean = (u: string) => u.replace(/\/+$/, "");

export function resolveVideoUrl(base: string, videoUrl: string) {
  if (/^https?:\/\//i.test(videoUrl)) return videoUrl;
  return `${clean(base)}${videoUrl.startsWith("/") ? "" : "/"}${videoUrl}`;
}

export function toWsUrl(base: string, path: string) {
  return clean(base).replace(/^https:/i, "wss:").replace(/^http:/i, "ws:") + path;
}

async function request<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${clean(base)}${path}`, init);
  } catch {
    throw new Error(`Cannot reach the backend at ${clean(base)}. Is it running?`);
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const d = await res.json();
      if (d?.detail) detail = typeof d.detail === "string" ? d.detail : JSON.stringify(d.detail);
    } catch { /* non-JSON body */ }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: (b: string) => request<HealthResponse>(b, "/api/health"),
  samples: (b: string) => request<SampleVideo[]>(b, "/api/samples"),
  history: (b: string) => request<DetectionRecord[]>(b, "/api/history"),
  deleteHistory: (b: string, id: string) =>
    request<{ deleted: string }>(b, `/api/history/${encodeURIComponent(id)}`, { method: "DELETE" }),
  settings: (b: string) => request<DetectionSettings>(b, "/api/settings"),
  updateSettings: (b: string, s: DetectionSettings) =>
    request<DetectionSettings>(b, "/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(s),
    }),
  stageUpload: (b: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    return request<{ job_id: string; filename: string }>(b, "/api/detect/upload", { method: "POST", body: fd });
  },
  stageSample: (b: string, name: string) =>
    request<{ job_id: string; filename: string }>(b, `/api/detect/sample-init/${encodeURIComponent(name)}`, { method: "POST" }),
};

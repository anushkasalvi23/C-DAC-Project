import { Platform } from "react-native";
import {
  DetectionRecord,
  DetectionSettings,
  HealthResponse,
  PickedVideo,
  SampleVideo,
} from "./types";

export const DEFAULT_API_URL = "http://localhost:8000";

export function resolveVideoUrl(baseUrl: string, videoUrl: string): string {
  if (videoUrl.startsWith("http://") || videoUrl.startsWith("https://")) {
    return videoUrl;
  }
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = videoUrl.startsWith("/") ? videoUrl : `/${videoUrl}`;
  return `${cleanBase}${cleanPath}`;
}

export function toWsUrl(baseUrl: string, path: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const wsBase = cleanBase
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${wsBase}${cleanPath}`;
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function getHealth(baseUrl: string): Promise<HealthResponse> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/health`);
  return handleResponse<HealthResponse>(res);
}

export async function listSamples(baseUrl: string): Promise<SampleVideo[]> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/samples`);
  return handleResponse<SampleVideo[]>(res);
}

export async function stageVideoUpload(
  baseUrl: string,
  video: PickedVideo
): Promise<{ job_id: string; filename: string }> {
  const formData = new FormData();

  if (Platform.OS === "web" && video.file) {
    formData.append("file", video.file, video.name);
  } else {
    formData.append("file", {
      uri: video.uri,
      name: video.name,
      type: video.mimeType || "video/mp4",
    } as unknown as Blob);
  }

  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/detect/upload`, {
    method: "POST",
    body: formData,
  });
  return handleResponse<{ job_id: string; filename: string }>(res);
}

export async function stageSampleVideo(
  baseUrl: string,
  sampleName: string
): Promise<{ job_id: string; filename: string }> {
  const res = await fetch(
    `${baseUrl.replace(/\/+$/, "")}/api/detect/sample-init/${encodeURIComponent(sampleName)}`,
    { method: "POST" }
  );
  return handleResponse<{ job_id: string; filename: string }>(res);
}

export async function getHistory(baseUrl: string): Promise<DetectionRecord[]> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/history`);
  return handleResponse<DetectionRecord[]>(res);
}

export async function deleteHistoryItem(
  baseUrl: string,
  jobId: string
): Promise<{ deleted: string }> {
  const res = await fetch(
    `${baseUrl.replace(/\/+$/, "")}/api/history/${encodeURIComponent(jobId)}`,
    { method: "DELETE" }
  );
  return handleResponse<{ deleted: string }>(res);
}

export async function getSettings(baseUrl: string): Promise<DetectionSettings> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/settings`);
  return handleResponse<DetectionSettings>(res);
}

export async function updateSettings(
  baseUrl: string,
  settings: DetectionSettings
): Promise<DetectionSettings> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
  });
  return handleResponse<DetectionSettings>(res);
}

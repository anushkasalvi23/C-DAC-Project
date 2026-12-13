export type SeverityLevel = "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface DetectionSummary {
  total_frames: number;
  fps: number;
  duration_sec: number;
  fire_frames: number;
  smoke_frames: number;
  max_fire_confidence: number;
  max_smoke_confidence: number;
  first_fire_sec: number | null;
  first_smoke_sec: number | null;
  total_detections: number;
  peak_fire_area_ratio: number;
}

export interface DetectionRecord {
  job_id: string;
  filename: string;
  created_at: string;
  model_name: string;
  fire_detected: boolean;
  smoke_detected: boolean;
  alert_triggered: boolean;
  alert_message: string;
  video_url: string;
  summary: DetectionSummary;
  severity_score: number;
  severity_level: SeverityLevel;
}

export interface LiveIncident {
  id: string;
  started_at: string;
  ended_at: string | null;
  fire_detected: boolean;
  smoke_detected: boolean;
  max_fire_confidence: number | null;
  max_smoke_confidence: number | null;
  peak_fire_area_ratio: number | null;
  severity_score: number | null;
  severity_level: SeverityLevel | null;
  location_label: string | null;
}

export interface DetectionSettings {
  model_name: string;
  fire_confidence: number;
  smoke_confidence: number;
  iou_threshold: number;
  voice_alert_enabled: boolean;
}

export interface SampleVideo {
  name: string;
  size_mb: number;
}

export interface HealthResponse {
  status: string;
  active_model: string;
  available_models: string[];
}

export interface WsFrameMessage {
  type: "frame";
  frame_index?: number;
  progress?: number;
  fire_detected: boolean;
  smoke_detected: boolean;
  frame_fire?: boolean;
  frame_smoke?: boolean;
  alert_triggered: boolean;
  alert_message: string;
  fire_frames?: number;
  smoke_frames?: number;
  max_fire_confidence: number;
  max_smoke_confidence: number;
  inference_ms: number;
  image: string;
}

export interface WsCompleteMessage {
  type: "complete";
  record: DetectionRecord;
}

export interface WsErrorMessage {
  type: "error";
  detail: string;
}

export interface LiveBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: "fire" | "smoke" | string;
  conf: number;
}

export interface WsLiveBoxesMessage {
  type: "live_boxes";
  fire_detected: boolean;
  smoke_detected: boolean;
  alert_triggered: boolean;
  alert_message: string;
  max_fire_confidence: number;
  max_smoke_confidence: number;
  peak_fire_area_ratio?: number;
  severity_score?: number;
  severity_level?: SeverityLevel;
  boxes: LiveBox[];
  inference_ms: number;
}

export type WsMessage =
  | WsFrameMessage
  | WsLiveBoxesMessage
  | WsCompleteMessage
  | WsErrorMessage;

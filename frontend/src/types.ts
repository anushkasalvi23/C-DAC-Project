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

export interface PickedVideo {
  name: string;
  uri: string;
  mimeType?: string;
  size?: number;
  file?: File;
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
  boxes: LiveBox[];
  inference_ms: number;
}

export type WsMessage =
  | WsFrameMessage
  | WsLiveBoxesMessage
  | WsCompleteMessage
  | WsErrorMessage;

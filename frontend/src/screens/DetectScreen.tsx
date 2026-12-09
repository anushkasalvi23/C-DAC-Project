import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";

import {
  listSamples,
  resolveVideoUrl,
  stageSampleVideo,
  stageVideoUpload,
  toWsUrl,
} from "../api";
import { VideoPlayerBox } from "../components/VideoPlayerBox";
import {
  DetectionRecord,
  DetectionSettings,
  LiveBox,
  PickedVideo,
  SampleVideo,
  WsFrameMessage,
  WsLiveBoxesMessage,
  WsMessage,
} from "../types";
import { stopVoiceAlert, triggerVoiceAlert } from "../voiceAlert";

interface DetectScreenProps {
  apiBaseUrl: string;
  settings: DetectionSettings;
  onDetectionComplete: (record: DetectionRecord) => void;
}

type Mode = "upload" | "live";

export const DetectScreen: React.FC<DetectScreenProps> = ({
  apiBaseUrl,
  settings,
  onDetectionComplete,
}) => {
  const [mode, setMode] = useState<Mode>("upload");
  const [selectedVideo, setSelectedVideo] = useState<PickedVideo | null>(null);
  const [samples, setSamples] = useState<SampleVideo[]>([]);

  // Streaming & result state for Upload Video mode
  const [streaming, setStreaming] = useState(false);
  const [liveFrame, setLiveFrame] = useState<WsFrameMessage | null>(null);
  const [finalRecord, setFinalRecord] = useState<DetectionRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live Camera mode state (Web)
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<WsLiveBoxesMessage | null>(null);
  const videoWsRef = useRef<WebSocket | null>(null);
  const cameraWsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraActiveRef = useRef(false);
  const cameraInFlightRef = useRef(false);

  const spokenThisRunRef = useRef<{ fire: boolean; smoke: boolean }>({
    fire: false,
    smoke: false,
  });
  const lastLiveAlertAtRef = useRef<number>(0);

  useEffect(() => {
    listSamples(apiBaseUrl)
      .then(setSamples)
      .catch(() => setSamples([]));
  }, [apiBaseUrl]);

  useEffect(() => {
    return () => {
      closeVideoWs();
      stopCameraStream();
    };
  }, []);

  const closeVideoWs = () => {
    if (videoWsRef.current) {
      try {
        videoWsRef.current.close();
      } catch {
        // ignore
      }
      videoWsRef.current = null;
    }
  };

  const stopCameraStream = () => {
    cameraActiveRef.current = false;
    if (cameraWsRef.current) {
      try {
        cameraWsRef.current.close();
      } catch {
        // ignore
      }
      cameraWsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    cameraInFlightRef.current = false;
    setCameraActive(false);
  };

  const handleModeSwitch = (nextMode: Mode) => {
    if (nextMode === mode) return;
    stopVoiceAlert();
    setErrorMsg(null);
    if (nextMode === "upload") {
      stopCameraStream();
    } else {
      closeVideoWs();
      setStreaming(false);
    }
    setMode(nextMode);
  };

  const maybeSpeakOnFrame = (
    frame: {
      alert_triggered: boolean;
      alert_message: string;
      fire_detected: boolean;
      smoke_detected: boolean;
    },
    isCamera: boolean
  ) => {
    if (!settings.voice_alert_enabled || !frame.alert_triggered) return;

    if (isCamera) {
      const now = Date.now();
      if (now - lastLiveAlertAtRef.current > 8000) {
        lastLiveAlertAtRef.current = now;
        triggerVoiceAlert(frame.alert_message, true);
      }
      return;
    }

    const newFire = frame.fire_detected && !spokenThisRunRef.current.fire;
    const newSmoke = frame.smoke_detected && !spokenThisRunRef.current.smoke;
    if (newFire || newSmoke) {
      spokenThisRunRef.current.fire =
        spokenThisRunRef.current.fire || frame.fire_detected;
      spokenThisRunRef.current.smoke =
        spokenThisRunRef.current.smoke || frame.smoke_detected;
      triggerVoiceAlert(frame.alert_message, true);
    }
  };

  const openVideoStream = (jobId: string) => {
    closeVideoWs();
    setStreaming(true);
    setLiveFrame(null);
    setFinalRecord(null);
    spokenThisRunRef.current = { fire: false, smoke: false };

    const wsUrl = toWsUrl(apiBaseUrl, `/ws/detect/video/${jobId}`);
    const ws = new WebSocket(wsUrl);
    videoWsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as WsMessage;
        if (msg.type === "frame") {
          setLiveFrame(msg);
          maybeSpeakOnFrame(msg, false);
        } else if (msg.type === "complete") {
          setFinalRecord(msg.record);
          setStreaming(false);
          onDetectionComplete(msg.record);
          closeVideoWs();
        } else if (msg.type === "error") {
          setErrorMsg(msg.detail || "Detection failed.");
          setStreaming(false);
          closeVideoWs();
        }
      } catch {
        // ignore malformed frame
      }
    };

    ws.onerror = () => {
      setErrorMsg("WebSocket connection error. Check that the backend is running.");
      setStreaming(false);
    };

    ws.onclose = () => {
      setStreaming(false);
    };
  };

  const handlePickVideo = async () => {
    setErrorMsg(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "video/*",
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets || picked.assets.length === 0) return;

      const asset = picked.assets[0];
      setSelectedVideo({
        name: asset.name || "uploaded_video.mp4",
        uri: asset.uri,
        mimeType: asset.mimeType || "video/mp4",
        size: asset.size,
        file: (asset as unknown as { file?: File }).file,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to select video.");
    }
  };

  const handleStartUploadDetection = async () => {
    if (!selectedVideo) {
      setErrorMsg("Select a video file first.");
      return;
    }
    setErrorMsg(null);
    stopVoiceAlert();
    setStreaming(true);

    try {
      const staged = await stageVideoUpload(apiBaseUrl, selectedVideo);
      openVideoStream(staged.job_id);
    } catch (err) {
      setStreaming(false);
      setErrorMsg(err instanceof Error ? err.message : "Upload failed.");
    }
  };

  const handleStartSampleDetection = async (sampleName: string) => {
    setErrorMsg(null);
    stopVoiceAlert();
    setStreaming(true);

    try {
      const staged = await stageSampleVideo(apiBaseUrl, sampleName);
      openVideoStream(staged.job_id);
    } catch (err) {
      setStreaming(false);
      setErrorMsg(err instanceof Error ? err.message : "Sample failed.");
    }
  };

  const drawOverlayBoxes = (boxes: LiveBox[]) => {
    const canvas = overlayCanvasRef.current;
    const video = liveVideoRef.current;
    if (!canvas || !video) return;

    const w = video.clientWidth || video.videoWidth || 640;
    const h = video.clientHeight || video.videoHeight || 480;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    for (const b of boxes) {
      const x = b.x1 * w;
      const y = b.y1 * h;
      const bw = (b.x2 - b.x1) * w;
      const bh = (b.y2 - b.y1) * h;
      const isFire = b.label === "fire";
      const color = isFire ? "#ef4444" : "#f59e0b";

      ctx.fillStyle = isFire ? "rgba(239, 68, 68, 0.16)" : "rgba(245, 158, 11, 0.16)";
      ctx.fillRect(x, y, bw, bh);

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x, y, bw, bh);

      const labelText = `${b.label.toUpperCase()} ${(b.conf * 100).toFixed(0)}%`;
      ctx.font = "bold 13px sans-serif";
      const textW = ctx.measureText(labelText).width + 12;
      const labelY = y > 24 ? y - 22 : y + 2;
      ctx.fillStyle = color;
      ctx.fillRect(x, labelY, textW, 20);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(labelText, x + 6, labelY + 14);
    }
  };

  const sendNextCameraFrame = () => {
    if (
      !cameraActiveRef.current ||
      !cameraWsRef.current ||
      cameraWsRef.current.readyState !== WebSocket.OPEN ||
      cameraInFlightRef.current ||
      !liveVideoRef.current ||
      !captureCanvasRef.current
    ) {
      return;
    }

    const v = liveVideoRef.current;
    if (v.videoWidth === 0 || v.videoHeight === 0) {
      requestAnimationFrame(sendNextCameraFrame);
      return;
    }

    const targetW = 480;
    const targetH = Math.max(2, Math.round((v.videoHeight / v.videoWidth) * targetW));
    const c = captureCanvasRef.current;
    if (c.width !== targetW) c.width = targetW;
    if (c.height !== targetH) c.height = targetH;

    const ctx = c.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(v, 0, 0, targetW, targetH);
    cameraInFlightRef.current = true;
    c.toBlob(
      (blob) => {
        if (blob && cameraWsRef.current?.readyState === WebSocket.OPEN) {
          cameraWsRef.current.send(blob);
        } else {
          cameraInFlightRef.current = false;
        }
      },
      "image/jpeg",
      0.65
    );
  };

  const startCameraStream = async () => {
    if (Platform.OS !== "web" || typeof navigator === "undefined" || !navigator.mediaDevices) {
      setErrorMsg("Live camera streaming is supported in the web browser.");
      return;
    }
    setErrorMsg(null);
    stopVoiceAlert();
    setCameraStatus(null);

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = mediaStream;
      captureCanvasRef.current = document.createElement("canvas");
      setCameraActive(true);
      cameraActiveRef.current = true;

      // Attach stream once video element mounts
      setTimeout(async () => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = mediaStream;
          try {
            await liveVideoRef.current.play();
          } catch {
            // autoplay handled by muted+playsInline
          }
        }
      }, 30);

      const ws = new WebSocket(toWsUrl(apiBaseUrl, "/ws/detect/live"));
      cameraWsRef.current = ws;

      ws.onopen = () => {
        sendNextCameraFrame();
      };

      ws.onmessage = (event) => {
        cameraInFlightRef.current = false;
        try {
          const msg = JSON.parse(event.data) as WsMessage;
          if (msg.type === "live_boxes") {
            setCameraStatus(msg);
            drawOverlayBoxes(msg.boxes);
            maybeSpeakOnFrame(msg, true);
          } else if (msg.type === "error") {
            setErrorMsg(msg.detail);
          }
        } catch {
          // ignore
        }
        if (cameraActiveRef.current) {
          requestAnimationFrame(sendNextCameraFrame);
        }
      };

      ws.onerror = () => {
        setErrorMsg("Live WebSocket error. Verify backend is running.");
        stopCameraStream();
      };

      ws.onclose = () => {
        stopCameraStream();
      };
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to access camera.");
      stopCameraStream();
    }
  };

  // Derive active alert/output state for Upload mode
  const activeAlert = finalRecord
    ? {
        fire: finalRecord.fire_detected,
        smoke: finalRecord.smoke_detected,
        triggered: finalRecord.alert_triggered,
        message: finalRecord.alert_message,
        fireFrames: finalRecord.summary.fire_frames,
        smokeFrames: finalRecord.summary.smoke_frames,
        maxFire: finalRecord.summary.max_fire_confidence,
        maxSmoke: finalRecord.summary.max_smoke_confidence,
      }
    : liveFrame
    ? {
        fire: liveFrame.fire_detected,
        smoke: liveFrame.smoke_detected,
        triggered: liveFrame.alert_triggered,
        message: liveFrame.alert_message,
        fireFrames: liveFrame.fire_frames ?? 0,
        smokeFrames: liveFrame.smoke_frames ?? 0,
        maxFire: liveFrame.max_fire_confidence,
        maxSmoke: liveFrame.max_smoke_confidence,
      }
    : null;

  const outputVideoUrl = finalRecord
    ? resolveVideoUrl(apiBaseUrl, finalRecord.video_url)
    : "";

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      {/* Clean Mode Switcher */}
      <View style={styles.segmentWrap}>
        <Pressable
          style={[styles.segmentBtn, mode === "upload" && styles.segmentBtnActive]}
          onPress={() => handleModeSwitch("upload")}
        >
          <Text
            style={[styles.segmentText, mode === "upload" && styles.segmentTextActive]}
          >
            Upload Video
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segmentBtn, mode === "live" && styles.segmentBtnActive]}
          onPress={() => handleModeSwitch("live")}
        >
          <Text
            style={[styles.segmentText, mode === "live" && styles.segmentTextActive]}
          >
            Live Camera
          </Text>
        </Pressable>
      </View>

      {mode === "upload" ? (
        <>
          {/* Clean Uploader Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>Video Fire & Smoke Detection</Text>
              <Text style={styles.modelPill}>{settings.model_name}</Text>
            </View>

            <View style={styles.uploadRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.pickBtn,
                  pressed && styles.pressed,
                ]}
                onPress={handlePickVideo}
                disabled={streaming}
              >
                <Text style={styles.pickBtnText} numberOfLines={1}>
                  {selectedVideo ? selectedVideo.name : "Choose Video File"}
                </Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.primaryBtn,
                  (!selectedVideo || streaming) && styles.primaryBtnDisabled,
                  pressed && styles.pressed,
                ]}
                onPress={handleStartUploadDetection}
                disabled={!selectedVideo || streaming}
              >
                {streaming ? (
                  <View style={styles.inlineRow}>
                    <ActivityIndicator color="#ffffff" size="small" />
                    <Text style={styles.primaryBtnText}>Live...</Text>
                  </View>
                ) : (
                  <Text style={styles.primaryBtnText}>Analyze Live</Text>
                )}
              </Pressable>
            </View>

            {samples.length > 0 ? (
              <View style={styles.sampleRow}>
                <Text style={styles.sampleLabel}>Quick test:</Text>
                {samples.map((s) => (
                  <Pressable
                    key={s.name}
                    style={[styles.sampleChip, streaming && { opacity: 0.5 }]}
                    onPress={() => handleStartSampleDetection(s.name)}
                    disabled={streaming}
                  >
                    <Text style={styles.sampleChipText}>{s.name}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}
          </View>

          {/* Same-Screen Output Below: Voice Alert + Live Bounded Box Video */}
          {(activeAlert || liveFrame || finalRecord) && (
            <View style={styles.outputStack}>
              {activeAlert ? (
                <View
                  style={[
                    styles.alertCard,
                    activeAlert.fire
                      ? styles.alertFire
                      : activeAlert.smoke
                      ? styles.alertSmoke
                      : styles.alertClear,
                  ]}
                >
                  <View style={styles.alertTopRow}>
                    <View style={styles.badgeRow}>
                      {activeAlert.fire ? (
                        <View style={[styles.badge, styles.badgeFire]}>
                          <Text style={styles.badgeText}>FIRE DETECTED</Text>
                        </View>
                      ) : null}
                      {activeAlert.smoke ? (
                        <View style={[styles.badge, styles.badgeSmoke]}>
                          <Text style={styles.badgeText}>SMOKE DETECTED</Text>
                        </View>
                      ) : null}
                      {!activeAlert.triggered ? (
                        <View style={[styles.badge, styles.badgeClear]}>
                          <Text style={styles.badgeText}>CLEAR</Text>
                        </View>
                      ) : null}
                      {streaming && liveFrame ? (
                        <View style={styles.latencyPill}>
                          <Text style={styles.latencyText}>
                            LIVE • {liveFrame.inference_ms} ms
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.voiceActions}>
                      <Pressable
                        style={styles.voiceBtn}
                        onPress={() =>
                          triggerVoiceAlert(activeAlert.message, activeAlert.triggered)
                        }
                      >
                        <Text style={styles.voiceBtnText}>Speak</Text>
                      </Pressable>
                      <Pressable style={styles.ghostBtn} onPress={stopVoiceAlert}>
                        <Text style={styles.ghostBtnText}>Mute</Text>
                      </Pressable>
                    </View>
                  </View>

                  <Text style={styles.alertMsg}>{activeAlert.message}</Text>

                  <View style={styles.statsRow}>
                    <View style={styles.statItem}>
                      <Text style={styles.statVal}>{activeAlert.fireFrames}</Text>
                      <Text style={styles.statLbl}>Fire Frames</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={styles.statVal}>{activeAlert.smokeFrames}</Text>
                      <Text style={styles.statLbl}>Smoke Frames</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={styles.statVal}>
                        {(activeAlert.maxFire * 100).toFixed(0)}%
                      </Text>
                      <Text style={styles.statLbl}>Peak Fire</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={styles.statVal}>
                        {(activeAlert.maxSmoke * 100).toFixed(0)}%
                      </Text>
                      <Text style={styles.statLbl}>Peak Smoke</Text>
                    </View>
                  </View>
                </View>
              ) : null}

              {/* Bounded Box Video Output */}
              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>
                    {finalRecord
                      ? "Bounded Box Video Output"
                      : "Live Bounded Box Stream"}
                  </Text>
                  {finalRecord ? (
                    <Pressable
                      style={styles.ghostBtn}
                      onPress={() => Linking.openURL(outputVideoUrl)}
                    >
                      <Text style={styles.ghostBtnText}>Download MP4</Text>
                    </Pressable>
                  ) : liveFrame?.progress !== undefined ? (
                    <Text style={styles.progressText}>
                      {(liveFrame.progress * 100).toFixed(0)}%
                    </Text>
                  ) : null}
                </View>

                {streaming && liveFrame?.progress !== undefined ? (
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${Math.min(100, liveFrame.progress * 100)}%` },
                      ]}
                    />
                  </View>
                ) : null}

                {finalRecord ? (
                  <VideoPlayerBox videoUrl={outputVideoUrl} />
                ) : liveFrame?.image ? (
                  <Image
                    source={{ uri: `data:image/jpeg;base64,${liveFrame.image}` }}
                    style={styles.liveImage}
                    resizeMode="contain"
                  />
                ) : null}
              </View>
            </View>
          )}
        </>
      ) : (
        /* Live Camera Mode */
        <View style={styles.outputStack}>
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.cardTitle}>Live Camera Detection</Text>
                <Text style={styles.cardSubtitle}>
                  Real-time WebSocket stream with instant voice alerts
                </Text>
              </View>

              <Pressable
                style={[
                  styles.primaryBtn,
                  cameraActive && { backgroundColor: "#334155" },
                ]}
                onPress={cameraActive ? stopCameraStream : startCameraStream}
              >
                <Text style={styles.primaryBtnText}>
                  {cameraActive ? "Stop Camera" : "Start Camera"}
                </Text>
              </Pressable>
            </View>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {cameraStatus ? (
              <View
                style={[
                  styles.alertCard,
                  cameraStatus.fire_detected
                    ? styles.alertFire
                    : cameraStatus.smoke_detected
                    ? styles.alertSmoke
                    : styles.alertClear,
                ]}
              >
                <View style={styles.alertTopRow}>
                  <View style={styles.badgeRow}>
                    <View
                      style={[
                        styles.badge,
                        cameraStatus.fire_detected
                          ? styles.badgeFire
                          : cameraStatus.smoke_detected
                          ? styles.badgeSmoke
                          : styles.badgeClear,
                      ]}
                    >
                      <Text style={styles.badgeText}>
                        {cameraStatus.fire_detected
                          ? "FIRE DETECTED"
                          : cameraStatus.smoke_detected
                          ? "SMOKE DETECTED"
                          : "CLEAR"}
                      </Text>
                    </View>
                    <View style={styles.latencyPill}>
                      <Text style={styles.latencyText}>
                        0 ms video • {cameraStatus.inference_ms} ms AI
                      </Text>
                    </View>
                  </View>
                  <Pressable style={styles.ghostBtn} onPress={stopVoiceAlert}>
                    <Text style={styles.ghostBtnText}>Mute</Text>
                  </Pressable>
                </View>
                <Text style={styles.alertMsg}>{cameraStatus.alert_message}</Text>
              </View>
            ) : null}

            {cameraActive && Platform.OS === "web" ? (
              <View style={styles.liveStage}>
                <video
                  ref={liveVideoRef}
                  muted
                  playsInline
                  autoPlay
                  style={{
                    width: "100%",
                    height: 380,
                    objectFit: "contain",
                    borderRadius: 10,
                    backgroundColor: "#05070b",
                    display: "block",
                  }}
                />
                <canvas
                  ref={overlayCanvasRef}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    pointerEvents: "none",
                  }}
                />
              </View>
            ) : (
              <View style={styles.cameraPlaceholder}>
                <Text style={styles.cardSubtitle}>
                  Click Start Camera for 0 ms live video with real-time bounding-box overlay.
                </Text>
              </View>
            )}
          </View>
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: {
    padding: 16,
    paddingBottom: 36,
    gap: 14,
    maxWidth: 880,
    width: "100%",
    alignSelf: "center",
  },
  segmentWrap: {
    flexDirection: "row",
    backgroundColor: "#0f172a",
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: "center",
  },
  segmentBtnActive: {
    backgroundColor: "#1e293b",
  },
  segmentText: {
    color: "#94a3b8",
    fontSize: 13,
    fontWeight: "600",
  },
  segmentTextActive: {
    color: "#f8fafc",
    fontWeight: "700",
  },
  card: {
    backgroundColor: "#0f172a",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#1e293b",
    gap: 12,
  },
  cardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  cardTitle: {
    color: "#f8fafc",
    fontSize: 16,
    fontWeight: "700",
  },
  cardSubtitle: {
    color: "#94a3b8",
    fontSize: 12,
  },
  modelPill: {
    color: "#cbd5e1",
    fontSize: 11,
    fontWeight: "600",
    backgroundColor: "#1e293b",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  uploadRow: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
  },
  pickBtn: {
    flex: 1,
    minWidth: 180,
    backgroundColor: "#090d16",
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: "center",
  },
  pickBtnText: {
    color: "#e2e8f0",
    fontSize: 13,
    fontWeight: "600",
  },
  primaryBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnDisabled: {
    backgroundColor: "#7f1d1d",
    opacity: 0.6,
  },
  primaryBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sampleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  sampleLabel: {
    color: "#94a3b8",
    fontSize: 12,
  },
  sampleChip: {
    backgroundColor: "#1e293b",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  sampleChipText: {
    color: "#cbd5e1",
    fontSize: 12,
    fontWeight: "500",
  },
  errorBox: {
    backgroundColor: "#450a0a",
    borderRadius: 8,
    padding: 10,
  },
  errorText: {
    color: "#fecaca",
    fontSize: 12,
  },
  outputStack: {
    gap: 14,
  },
  alertCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    gap: 12,
  },
  alertFire: {
    backgroundColor: "#280a0d",
    borderColor: "#ef4444",
  },
  alertSmoke: {
    backgroundColor: "#261a07",
    borderColor: "#f59e0b",
  },
  alertClear: {
    backgroundColor: "#062117",
    borderColor: "#10b981",
  },
  alertTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeFire: { backgroundColor: "#dc2626" },
  badgeSmoke: { backgroundColor: "#d97706" },
  badgeClear: { backgroundColor: "#059669" },
  badgeText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  latencyPill: {
    backgroundColor: "rgba(15, 23, 42, 0.8)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  latencyText: {
    color: "#38bdf8",
    fontSize: 11,
    fontWeight: "700",
  },
  voiceActions: {
    flexDirection: "row",
    gap: 8,
  },
  voiceBtn: {
    backgroundColor: "#f97316",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  voiceBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
  },
  ghostBtn: {
    backgroundColor: "#1e293b",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  ghostBtnText: {
    color: "#e2e8f0",
    fontSize: 12,
    fontWeight: "600",
  },
  alertMsg: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "600",
  },
  statsRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  statItem: {
    flex: 1,
    minWidth: 90,
    backgroundColor: "rgba(9, 13, 22, 0.55)",
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  statVal: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "700",
  },
  statLbl: {
    color: "#94a3b8",
    fontSize: 11,
  },
  progressText: {
    color: "#38bdf8",
    fontSize: 12,
    fontWeight: "700",
  },
  progressTrack: {
    height: 4,
    backgroundColor: "#1e293b",
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#ef4444",
  },
  liveStage: {
    position: "relative",
    width: "100%",
    height: 380,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#05070b",
  },
  liveImage: {
    width: "100%",
    height: 380,
    borderRadius: 10,
    backgroundColor: "#05070b",
  },
  cameraPlaceholder: {
    height: 220,
    borderRadius: 10,
    backgroundColor: "#090d16",
    borderWidth: 1,
    borderColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  pressed: {
    opacity: 0.8,
  },
});

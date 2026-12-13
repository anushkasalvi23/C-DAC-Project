import { useEffect, useRef, useState, type DragEvent } from "react";
import { api, resolveVideoUrl, sendWebSocketAuth, toWsUrl } from "../../api";
import { useApp } from "../../context/AppContext";
import { stopVoiceAlert, triggerVoiceAlert } from "../../voice";
import type { DetectionRecord, LiveBox, SampleVideo, WsFrameMessage, WsLiveBoxesMessage, WsMessage } from "../../types";

type Mode = "upload" | "live";
type Alertish = { alert_triggered: boolean; alert_message: string; fire_detected: boolean; smoke_detected: boolean };

export default function Detect() {
  const { apiUrl, settings, addRecord, online } = useApp();
  const [mode, setMode] = useState<Mode>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [samples, setSamples] = useState<SampleVideo[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [frame, setFrame] = useState<WsFrameMessage | null>(null);
  const [record, setRecord] = useState<DetectionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const [camOn, setCamOn] = useState(false);
  const [camStatus, setCamStatus] = useState<WsLiveBoxesMessage | null>(null);
  const [cameraLocation, setCameraLocation] = useState("");

  const videoWs = useRef<WebSocket | null>(null);
  const camWs = useRef<WebSocket | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const videoEl = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const capture = useRef<HTMLCanvasElement | null>(null);
  const camActive = useRef(false);
  const inFlight = useRef(false);
  const spoken = useRef({ fire: false, smoke: false });
  const lastLiveAlert = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    api.samples(apiUrl).then(setSamples).catch(() => setSamples([]));
  }, [apiUrl, online]);

  useEffect(() => () => { closeVideoWs(); stopCamera(); stopVoiceAlert(); }, []);

  function closeVideoWs() {
    const ws = videoWs.current;
    videoWs.current = null;
    if (ws) { ws.onclose = null; ws.close(); }
  }

  function stopCamera() {
    camActive.current = false;
    camWs.current?.close(); camWs.current = null;
    stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null;
    if (videoEl.current) videoEl.current.srcObject = null;
    inFlight.current = false;
    setCamOn(false);
  }

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    stopVoiceAlert(); setError(null);
    if (m === "upload") stopCamera(); else { closeVideoWs(); setStreaming(false); }
    setMode(m);
  };

  const speak = (f: Alertish, camera: boolean) => {
    if (!settingsRef.current?.voice_alert_enabled || !f.alert_triggered) return;
    if (camera) {
      const now = Date.now();
      if (now - lastLiveAlert.current > 8000) { lastLiveAlert.current = now; triggerVoiceAlert(f.alert_message); }
      return;
    }
    const nf = f.fire_detected && !spoken.current.fire;
    const ns = f.smoke_detected && !spoken.current.smoke;
    if (nf || ns) {
      spoken.current.fire ||= f.fire_detected;
      spoken.current.smoke ||= f.smoke_detected;
      triggerVoiceAlert(f.alert_message);
    }
  };

  const openStream = (jobId: string) => {
    closeVideoWs();
    setStreaming(true); setFrame(null); setRecord(null);
    spoken.current = { fire: false, smoke: false };
    const ws = new WebSocket(toWsUrl(apiUrl, `/ws/detect/video/${jobId}`));
    videoWs.current = ws;
    let finished = false;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data) as WsMessage;
      if (msg.type === "frame") { setFrame(msg); speak(msg, false); }
      else if (msg.type === "complete") { finished = true; setRecord(msg.record); addRecord(msg.record); setStreaming(false); closeVideoWs(); }
      else if (msg.type === "error") { finished = true; setError(msg.detail || "Detection failed."); setStreaming(false); closeVideoWs(); }
    };
    ws.onopen = () => {
      void sendWebSocketAuth(ws).catch((e: unknown) => {
        finished = true;
        setStreaming(false);
        setError(e instanceof Error ? e.message : "Could not authenticate the detection stream.");
        closeVideoWs();
      });
    };
    ws.onerror = () => { setError("WebSocket connection error. Check that the backend is running."); setStreaming(false); };
    ws.onclose = (event) => {
      if (!finished) {
        setStreaming(false);
        setError(event.code === 4401 ? "Authentication failed. Please sign in again." : "Connection closed before detection finished.");
      }
    };
  };

  const begin = async (fn: () => Promise<{ job_id: string }>) => {
    setError(null); stopVoiceAlert(); setStreaming(true);
    try { openStream((await fn()).job_id); }
    catch (e) { setStreaming(false); setError(e instanceof Error ? e.message : "Failed to start detection."); }
  };

  const pick = (f?: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|avi|mkv|webm|m4v)$/i.test(f.name)) { setError("Please choose a video file."); return; }
    setError(null); setFile(f);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); };

  // ----- live camera -----
  const drawBoxes = (boxes: LiveBox[]) => {
    const c = overlay.current, v = videoEl.current;
    if (!c || !v) return;
    const w = v.clientWidth, h = v.clientHeight;
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    for (const b of boxes) {
      const x = b.x1 * w, y = b.y1 * h, bw = (b.x2 - b.x1) * w, bh = (b.y2 - b.y1) * h;
      const color = b.label === "fire" ? "#ef4444" : "#f59e0b";
      ctx.fillStyle = color + "28"; ctx.fillRect(x, y, bw, bh);
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.strokeRect(x, y, bw, bh);
      const t = `${b.label.toUpperCase()} ${(b.conf * 100).toFixed(0)}%`;
      ctx.font = "bold 13px sans-serif";
      const tw = ctx.measureText(t).width + 12, ly = y > 24 ? y - 22 : y + 2;
      ctx.fillStyle = color; ctx.fillRect(x, ly, tw, 20);
      ctx.fillStyle = "#fff"; ctx.fillText(t, x + 6, ly + 14);
    }
  };

  const sendNext = () => {
    const ws = camWs.current, v = videoEl.current, c = capture.current;
    if (!camActive.current || !ws || ws.readyState !== WebSocket.OPEN || inFlight.current || !v || !c) return;
    if (!v.videoWidth) { requestAnimationFrame(sendNext); return; }
    const w = 480, h = Math.max(2, Math.round((v.videoHeight / v.videoWidth) * w));
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(v, 0, 0, w, h);
    inFlight.current = true;
    c.toBlob((b) => {
      if (b && ws.readyState === WebSocket.OPEN) ws.send(b); else inFlight.current = false;
    }, "image/jpeg", 0.65);
  };

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { setError("Camera access isn't available in this browser (needs HTTPS or localhost)."); return; }
    setError(null); stopVoiceAlert(); setCamStatus(null);
    try {
      const ms = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      stream.current = ms;
      capture.current = document.createElement("canvas");
      camActive.current = true;
      setCamOn(true);
      requestAnimationFrame(async () => {
        if (videoEl.current) { videoEl.current.srcObject = ms; try { await videoEl.current.play(); } catch { /* muted autoplay */ } }
      });
      const wsUrl = toWsUrl(apiUrl, "/ws/detect/live");
      const query = new URLSearchParams();
      const location = cameraLocation.trim();
      if (location) query.set("location_label", location);
      const queryString = query.toString();
      const ws = new WebSocket(queryString ? `${wsUrl}?${queryString}` : wsUrl);
      camWs.current = ws;
      ws.onopen = () => {
        void sendWebSocketAuth(ws)
          .then(sendNext)
          .catch((e: unknown) => {
            setError(e instanceof Error ? e.message : "Could not authenticate the live camera.");
            stopCamera();
          });
      };
      ws.onmessage = (ev) => {
        inFlight.current = false;
        const msg = JSON.parse(ev.data) as WsMessage;
        if (msg.type === "live_boxes") { setCamStatus(msg); drawBoxes(msg.boxes); speak(msg, true); }
        else if (msg.type === "error") setError(msg.detail);
        if (camActive.current) requestAnimationFrame(sendNext);
      };
      ws.onerror = () => { setError("Live WebSocket error. Verify the backend is running."); stopCamera(); };
      ws.onclose = (event) => {
        if (camActive.current) {
          if (event.code === 4401) setError("Authentication failed. Please sign in again.");
          stopCamera();
        }
      };
    } catch (e) {
      stopCamera();
      setError(e instanceof Error ? e.message : "Unable to access the camera.");
    }
  };

  const alertBox = (a: Alertish | null, fallback: string) => {
    const danger = a?.alert_triggered;
    return (
      <div className={`alert-box ${danger ? "danger" : ""}`}>
        <div>
          <b>{danger ? "⚠ " : ""}{a ? (danger ? a.alert_message : "No fire or smoke detected so far.") : fallback}</b>
        </div>
        {danger && settings?.voice_alert_enabled && (
          <div className="alert-btns">
            <button className="btn btn-ghost btn-sm" onClick={() => triggerVoiceAlert(a!.alert_message)}>🔊 Speak</button>
            <button className="btn btn-ghost btn-sm" onClick={stopVoiceAlert}>🔇 Mute</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="stack">
      <div className="tabs wide">
        <button className={mode === "upload" ? "on" : ""} onClick={() => switchMode("upload")}>Upload video</button>
        <button className={mode === "live" ? "on" : ""} onClick={() => switchMode("live")}>Live camera</button>
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      {mode === "upload" ? (
        <>
          <section className="card">
            <h3>Upload a video</h3>
            <p className="muted">MP4, MOV, AVI, MKV, WEBM or M4V. Annotated frames stream back live.</p>
            <label className={`drop ${drag ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
              <input type="file" accept="video/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
              {file ? <><b>{file.name}</b><span>{(file.size / 1048576).toFixed(1)} MB · click to change</span></> : <><b>Drop a video here</b><span>or click to browse</span></>}
            </label>
            <div className="btn-row">
              <button className="btn btn-primary" disabled={!file || streaming || !online} onClick={() => begin(() => api.stageUpload(apiUrl, file!))}>
                {streaming ? "Analysing…" : "Analyse video"}
              </button>
              {streaming && <button className="btn btn-ghost" onClick={() => { closeVideoWs(); setStreaming(false); stopVoiceAlert(); }}>Cancel</button>}
            </div>
            {samples.length > 0 && (
              <>
                <h4 className="sub">Or try a sample</h4>
                <div className="chips">
                  {samples.map((s) => (
                    <button key={s.name} className="btn btn-ghost btn-sm" disabled={streaming} onClick={() => begin(() => api.stageSample(apiUrl, s.name))}>
                      ▶ {s.name} <small>({s.size_mb} MB)</small>
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          {(streaming || frame || record) && (
            <section className="card">
              <div className="an-head">
                <div><h3>{record ? "Detection complete" : "Live bounded-box stream"}</h3>
                  {streaming && frame && <p>{Math.round((frame.progress ?? 0) * 100)}% · {frame.inference_ms.toFixed(0)} ms/frame</p>}</div>
              </div>
              {alertBox(record ?? frame, "Waiting for first frame…")}
              {record ? (
                <video className="media" src={resolveVideoUrl(apiUrl, record.video_url)} controls autoPlay muted playsInline />
              ) : frame ? (
                <img className="media" alt="Live detection" src={`data:image/jpeg;base64,${frame.image}`} />
              ) : <div className="media ph">Starting analysis…</div>}
              {record && (
                <div className="kv">
                  <div><b>{record.summary.fire_frames}</b><span>Fire frames</span></div>
                  <div><b>{record.summary.smoke_frames}</b><span>Smoke frames</span></div>
                  <div><b>{(record.summary.max_fire_confidence * 100).toFixed(0)}%</b><span>Max fire conf.</span></div>
                  <div><b>{(record.summary.max_smoke_confidence * 100).toFixed(0)}%</b><span>Max smoke conf.</span></div>
                  <div><b>{record.summary.duration_sec.toFixed(1)}s</b><span>Duration</span></div>
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        <section className="card">
          <div className="an-head">
            <div><h3>Live camera detection</h3><p>Frames are analysed by the nano model in real time.</p></div>
            <button className={`btn ${camOn ? "btn-dark" : "btn-primary"}`} disabled={!online} onClick={camOn ? stopCamera : startCamera}>{camOn ? "Stop camera" : "Start camera"}</button>
          </div>
          <label className="camera-location">
            <span>Camera location (optional)</span>
            <input
              className="plain-input"
              maxLength={120}
              placeholder="e.g. North warehouse"
              value={cameraLocation}
              onChange={(e) => setCameraLocation(e.target.value)}
              disabled={camOn}
            />
          </label>
          {alertBox(camStatus, camOn ? "Analysing…" : "Start the camera to begin monitoring.")}
          <div className="cam" style={{ display: camOn ? "block" : "none" }}>
            <video ref={videoEl} muted playsInline className="media" />
            <canvas ref={overlay} className="overlay" />
          </div>
          {camOn && camStatus && <p className="muted">{camStatus.inference_ms.toFixed(0)} ms/frame · fire {(camStatus.max_fire_confidence * 100).toFixed(0)}% · smoke {(camStatus.max_smoke_confidence * 100).toFixed(0)}%</p>}
        </section>
      )}
    </div>
  );
}

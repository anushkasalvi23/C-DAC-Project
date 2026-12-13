# Agni-Rakshak — Real-Time Fire & Smoke Detection System

**Agni-Rakshak** is a full-stack, real-time Fire and Smoke Detection platform powered by **YOLO11**, a **Python FastAPI + Uvicorn** backend with **WebSocket streaming**, and a **React + Vite** web application with **Clerk** authentication.

It supports both **video file upload analysis** (streaming live bounded-box frames and instant voice alerts on the same screen, followed by a downloadable H.264 MP4) and **live camera monitoring** with 0 ms video display latency and sub-100 ms AI bounding-box overlays.

---

## Key Features

- **Video Uploader & Live Same-Screen Output**: Upload `.mp4`, `.mov`, `.avi`, `.mkv`, `.webm`, or `.m4v` files (or run built-in sample clips) and watch live bounded-box frames stream directly below the uploader.
- **Voice-Based Alerts**: Automatically speaks emergency warnings (`"Warning! Fire detected..."` / `"Caution! Smoke detected..."`) via the Web Speech API + Web Audio alert tones the moment fire or smoke is detected, with **Speak** and **Mute** controls.
- **0 ms Live Camera Mode**: Streams browser webcam frames over WebSocket (`/ws/detect/live`) and draws bounding boxes on a transparent HTML5 `<canvas>` overlay over the native 60 FPS `<video>` feed.
- **Bounded-Box Video Export**: Annotates frames with class labels (`FIRE`, `SMOKE`), confidence percentages, and a status bar, then transcodes to browser-compatible H.264 MP4 (`libx264`, `yuv420p`, `+faststart`) via FFmpeg.
- **Multi-Screen App**:
  - **Detect Video**: Upload Video & Live Camera modes with real-time alerts and bounded-box output.
  - **History & Alerts**: Persistent log of past analyses with inline video playback, voice alert replay, and record deletion.
  - **Settings**: Switch YOLO11 models (`best_nano_111.pt` / `best_small.pt`), tune Fire/Smoke confidence thresholds, configure backend URL, and test voice alerts.

---

## Model Overview, Datasets & Training Methodology

The fire and smoke detection models in **Agni-Rakshak** are custom-trained on the **Ultralytics YOLO11** architecture (`{0: 'Fire', 1: 'Smoke'}`) to balance ultra-low-latency live inference with reliable early-stage fire and smoke recall.

### Included Pre-Trained Models
| Model File | Architecture | Characteristics | Default Use |
| --- | --- | --- | --- |
| `best_nano_111.pt` | YOLO11-Nano (`yolo11n`) | Lightweight (~5.5 MB), ~34–61 ms CPU inference | Default for live camera & fast video streaming |
| `best_small.pt` | YOLO11-Small (`yolo11s`) | Higher capacity (~19.2 MB), stronger recall on early/small flames | Selectable in Settings for higher-accuracy offline video analysis |

### Datasets Used for Training
Our YOLO11 models were trained and evaluated on curated multi-environment fire and smoke imagery:
1. **D-Fire Dataset**: Large-scale annotated dataset containing diverse indoor, outdoor, industrial, traffic, and wildfire scenes across `Fire` and `Smoke` classes, including hard-negative samples (sunsets, headlights, clouds, steam) to reduce false positives.
2. **Kaggle / Roboflow Fire & Smoke Benchmarks**: Supplementary CCTV, vehicle fire, and structural smoke frames used for fine-tuning (`best_nano_111.pt`, `best_small.pt`) under varied lighting and camera angles.

### Training Pipeline & Technicalities
- **Backbone & Neck**: YOLO11 C3k2 blocks + SPPF (Spatial Pyramid Pooling - Fast) + C2PSA (Cross-Stage Partial with Spatial Attention) for multi-scale feature extraction on both small sparks and diffuse smoke plumes.
- **Input Resolution**: Trained at `640 × 640` letterboxed RGB resolution.
- **Data Augmentation**: Mosaic augmentation, random horizontal flip, scale/translation jitter, and HSV color-space perturbation to generalize across day/night CCTV and mobile cameras.
- **Loss Functions**:
  - **CIoU Loss + Distribution Focal Loss (DFL)** for bounding-box regression.
  - **Binary Cross-Entropy (BCE)** for class confidence (`Fire`, `Smoke`).
- **Post-Processing**: Non-Maximum Suppression (NMS) with configurable IoU threshold (`default: 0.25`) and independent per-class confidence thresholds (`default: Fire >= 0.20`, `Smoke >= 0.12`).

---

## System Architecture & Performance Technicalities

### Backend (`backend/`)
- **Framework**: Python 3.12, FastAPI, Uvicorn (ASGI + WebSockets).
- **Inference & Frame Processing**:
  - **Uploaded Video Streaming (`/ws/detect/video/{job_id}`)**: Stages the upload via `POST /api/detect/upload`, samples at `~6 FPS` (`stride = max(1, round(fps / 6))`) at `imgsz=640` with `target_height=480`, and pushes JPEG-encoded annotated frames over an `asyncio.Queue` as soon as each frame completes. Voice alerts trigger immediately on the first detected frame without waiting for the entire video or transcoding.
  - **Ultra-Low-Latency Live Camera (`/ws/detect/live`)**: Decodes incoming JPEG frames (`480px` width, `0.65` quality) and runs `best_nano_111.pt` at `imgsz=416` (`~34–65 ms` on CPU), returning lightweight normalized bounding-box JSON (`live_boxes`) instead of re-encoding full images.
  - **Startup Model Warm-Up**: Runs dummy `416×416` and `640×640` passes during FastAPI `lifespan` startup to eliminate first-frame PyTorch JIT overhead.
  - **Video Transcoding**: Uses `ffmpeg` (`-c:v libx264 -pix_fmt yuv420p -preset ultrafast -crf 24 -movflags +faststart`) so output MP4s stream with HTTP `206 Partial Content` range requests in all browsers and mobile WebViews.
- **Persistence**: Thread-safe JSON storage (`backend/data/settings.json` and `backend/data/history.json`).

### Frontend (`frontend/`)
- **Framework**: React 19 + Vite + TypeScript, React Router, and custom (non-prebuilt) **Clerk** login/signup flows.
- **Pages**: Landing, Login, Signup, and a protected dashboard (Home, Detect, History, Alerts, Settings, Profile) wired to the FastAPI backend.
- **WebSocket Pipelining**: Live Camera mode captures frames via an offscreen canvas and schedules the next frame via `requestAnimationFrame` only after the previous response arrives, preventing frame queuing/lag while keeping the `<video>` display at native 60 FPS.
- **Voice Synthesis**: Web Speech API paired with a dual-tone Web Audio API chime for immediate audible alerts.

---

## API & WebSocket Endpoints

| Method / Protocol | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Backend health check, active model, and available `.pt` models |
| `GET` | `/api/models` | List available YOLO11 model files |
| `GET` | `/api/samples` | List built-in sample videos |
| `POST` | `/api/detect/upload` | Stage an uploaded video and return `job_id` for WebSocket streaming |
| `POST` | `/api/detect/sample-init/{name}` | Stage a sample video and return `job_id` for WebSocket streaming |
| `WS` | `/ws/detect/video/{job_id}` | Stream live annotated frames, alerts, and final `DetectionRecord` |
| `WS` | `/ws/detect/live` | Low-latency camera frame inference returning normalized `live_boxes` JSON |
| `POST` | `/api/detect/video` | Synchronous REST video upload & detection |
| `GET` | `/api/outputs/{filename}` | Stream/download annotated H.264 MP4 output |
| `GET` / `DELETE` | `/api/history`, `/api/history/{job_id}` | List or delete past detection records |
| `GET` / `PUT` | `/api/settings` | Read or update model & threshold settings |

---

## Project Structure

```text
Agni-Rakshak/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── config.py          # Paths, allowed extensions, default model
│   │   ├── detector.py        # YOLO11 inference, live_boxes, FFmpeg H.264 export
│   │   ├── main.py            # FastAPI REST + WebSocket server
│   │   └── storage.py         # Thread-safe JSON history & settings store
│   ├── data/
│   │   ├── history.json
│   │   └── settings.json
│   ├── models/
│   │   ├── best_nano_111.pt
│   │   └── best_small.pt
│   ├── samples/
│   │   ├── gen_fire.mp4
│   │   └── police_car_fire_ccvt.mp4
│   ├── requirements.txt
│   └── run.py
├── frontend/
│   ├── src/
│   │   ├── components/ui.tsx
│   │   ├── context/AppContext.tsx
│   │   ├── pages/             # Landing, Login, Signup, DashboardLayout
│   │   ├── pages/dashboard/   # Home, Detect, History, Alerts, Settings, Profile
│   │   ├── api.ts
│   │   ├── types.ts
│   │   └── voice.ts
│   ├── .env.example           # VITE_CLERK_PUBLISHABLE_KEY
│   └── package.json
└── README.md
```

---

## Setup & Running Locally

### Prerequisites
- Python 3.10+
- Node.js 18+ & npm
- FFmpeg (recommended for H.264 browser-playable MP4 transcoding)

### 1. Start the Backend (FastAPI + Uvicorn)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\python run.py
```
The API and WebSocket server will run at `http://localhost:8000` (Swagger UI at `http://localhost:8000/docs`).

### 2. Start the Frontend (React + Vite)
```powershell
cd frontend
copy .env.example .env      # then set VITE_CLERK_PUBLISHABLE_KEY
npm install
npm run dev
```
Open `http://localhost:5173` in your browser. The backend URL defaults to `http://localhost:8000` and can be changed in **Settings**.

---

## Contributors

- **Apurv Saktepar**
- **Anushka Salvi**
- **Vedant Bhakare**
- **Nisha Pragane**


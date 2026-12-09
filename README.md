# PyroGuard AI — Real-Time Fire & Smoke Detection

Full-stack Fire & Smoke Detection system powered by **YOLO11** (model weights from [Real-Time-Smoke-Fire-Detection-YOLO11](https://github.com/sayedgamal99/Real-Time-Smoke-Fire-Detection-YOLO11)), a **Python FastAPI + Uvicorn** backend, and a **React Native / Expo (Web + Mobile)** multi-screen app.

## Project Structure

- `backend/` — FastAPI + Uvicorn server, YOLO11 fire/smoke detector, H.264 video annotation & transcoding, history & settings API
  - `models/` — `best_nano_111.pt`, `best_small.pt`
  - `samples/` — `gen_fire.mp4`, `police_car_fire_ccvt.mp4`
- `frontend/` — Expo React Native + Web multi-screen app
  - **Detect Video**: Video uploader + built-in sample runner, with **voice-based alert** and **bounded-box video output** rendered below on the same screen
  - **History & Alerts**: Past detection records, voice alert replay, and bounded-box video viewer
  - **Settings**: Backend URL, YOLO11 model selection, confidence thresholds, and voice alert controls

## Running the Backend

```powershell
cd backend
.\.venv\Scripts\python run.py
```

The API runs at `http://localhost:8000` (Swagger docs at `http://localhost:8000/docs`).

## Running the Frontend (Web / Mobile)

```powershell
cd frontend
npm run web
```

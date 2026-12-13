import { useEffect, useState } from "react";
import { api } from "../../api";
import { useApp } from "../../context/AppContext";
import { Spinner } from "../../components/ui";
import { triggerVoiceAlert } from "../../voice";
import type { DetectionSettings } from "../../types";

const sliders: { key: "fire_confidence" | "smoke_confidence" | "iou_threshold"; label: string; hint: string; min: number; max: number }[] = [
  { key: "fire_confidence", label: "Fire confidence", hint: "Minimum score to report fire", min: 0.05, max: 0.95 },
  { key: "smoke_confidence", label: "Smoke confidence", hint: "Minimum score to report smoke", min: 0.05, max: 0.95 },
  { key: "iou_threshold", label: "IoU threshold", hint: "Overlap threshold for NMS", min: 0.1, max: 0.9 },
];

export default function Settings() {
  const { settings, health, apiUrl, setApiUrl, saveSettings, loading, online } = useApp();
  const [draft, setDraft] = useState<DetectionSettings | null>(null);
  const [url, setUrl] = useState(apiUrl);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => { if (settings) setDraft(settings); }, [settings]);
  useEffect(() => setUrl(apiUrl), [apiUrl]);

  const dirty = draft && settings && JSON.stringify(draft) !== JSON.stringify(settings);

  const save = async () => {
    if (!draft) return;
    setSaving(true); setMsg(null);
    try { await saveSettings(draft); setMsg({ ok: true, text: "Settings saved." }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Save failed" }); }
    finally { setSaving(false); }
  };

  const testConn = async () => {
    setTesting(true); setMsg(null);
    try {
      const h = await api.health(url.replace(/\/+$/, ""));
      setApiUrl(url);
      setMsg({ ok: true, text: `Connected. Active model: ${h.active_model}` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Connection failed" }); }
    finally { setTesting(false); }
  };

  return (
    <div className="stack narrow">
      <section className="card">
        <h3>Backend connection</h3>
        <p className="muted">URL of the FastAPI detection server. Stored in this browser.</p>
        <div className="btn-row">
          <input className="plain-input grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:8000" />
          <button className="btn btn-primary" disabled={testing || !url.trim()} onClick={testConn}>{testing ? "Testing…" : "Test & save"}</button>
        </div>
      </section>

      {loading ? <Spinner /> : !draft ? (
        <div className="banner">{online === false ? "Settings are unavailable while the backend is offline." : "Settings unavailable."}</div>
      ) : (
        <>
          <section className="card">
            <h3>Model</h3>
            <p className="muted">Used for uploaded video analysis. Live camera always prefers the nano model.</p>
            <div className="chips">
              {(health?.available_models ?? [draft.model_name]).map((m) => (
                <button key={m} className={`btn btn-sm ${draft.model_name === m ? "btn-dark" : "btn-ghost"}`} onClick={() => setDraft({ ...draft, model_name: m })}>{m}</button>
              ))}
            </div>
          </section>

          <section className="card">
            <h3>Detection thresholds</h3>
            {sliders.map((s) => (
              <div className="slider" key={s.key}>
                <div><b>{s.label}</b><small>{s.hint}</small></div>
                <input type="range" min={s.min} max={s.max} step={0.05} value={draft[s.key]} onChange={(e) => setDraft({ ...draft, [s.key]: Number(Number(e.target.value).toFixed(2)) })} />
                <span className="val">{draft[s.key].toFixed(2)}</span>
              </div>
            ))}
          </section>

          <section className="card">
            <div className="slider">
              <div><b>Voice alerts</b><small>Speak a warning when fire or smoke is detected</small></div>
              <span />
              <button role="switch" aria-checked={draft.voice_alert_enabled} aria-label="Voice alerts" className={`switch ${draft.voice_alert_enabled ? "on" : ""}`} onClick={() => setDraft({ ...draft, voice_alert_enabled: !draft.voice_alert_enabled })} />
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => triggerVoiceAlert("Warning! Fire detected. This is a test alert.")}>🔊 Test voice alert</button>
          </section>

          <div className="btn-row sticky-save">
            <button className="btn btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : "Save changes"}</button>
            <button className="btn btn-ghost" disabled={!dirty} onClick={() => setDraft(settings)}>Reset</button>
          </div>
        </>
      )}
      {msg && <div className={msg.ok ? "success" : "error"} role="status">{msg.text}</div>}
    </div>
  );
}

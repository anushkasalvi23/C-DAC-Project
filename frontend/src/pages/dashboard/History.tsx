import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { resolveVideoUrl } from "../../api";
import { useApp } from "../../context/AppContext";
import { SeverityBadge, Spinner } from "../../components/ui";
import { triggerVoiceAlert } from "../../voice";
import type { DetectionRecord } from "../../types";

export function RecordCard({ r, open, onToggle }: { r: DetectionRecord; open: boolean; onToggle: () => void }) {
  const { apiUrl, removeRecord, settings } = useApp();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = r.summary;

  const del = async () => {
    if (!window.confirm(`Delete "${r.filename}" and its output video?`)) return;
    setBusy(true); setErr(null);
    try { await removeRecord(r.job_id); } catch (e) { setErr(e instanceof Error ? e.message : "Delete failed"); setBusy(false); }
  };

  return (
    <section className="card rec">
      <div className="rec-top">
        <div>
          <h3>{r.filename}</h3>
          <p>{new Date(r.created_at).toLocaleString()} · {r.model_name}</p>
        </div>
        <div className="rec-badges">
          {r.fire_detected && <span className="prio high">Fire</span>}
          {r.smoke_detected && <span className="prio medium">Smoke</span>}
          {!r.alert_triggered && <span className="prio low">Clear</span>}
          <SeverityBadge level={r.severity_level} score={r.severity_score} />
        </div>
      </div>
      <p className="rec-msg">{r.alert_message}</p>
      <div className="kv">
        <div><b>{s.fire_frames}</b><span>Fire frames</span></div>
        <div><b>{s.smoke_frames}</b><span>Smoke frames</span></div>
        <div><b>{(s.max_fire_confidence * 100).toFixed(0)}%</b><span>Max fire</span></div>
        <div><b>{(s.max_smoke_confidence * 100).toFixed(0)}%</b><span>Max smoke</span></div>
        <div><b>{s.first_fire_sec != null ? `${s.first_fire_sec}s` : "—"}</b><span>First fire</span></div>
        <div><b>{s.first_smoke_sec != null ? `${s.first_smoke_sec}s` : "—"}</b><span>First smoke</span></div>
      </div>
      {err && <div className="error">{err}</div>}
      <div className="btn-row">
        <button className="btn btn-ghost btn-sm" onClick={onToggle}>{open ? "Hide video" : "▶ Play video"}</button>
        {r.alert_triggered && settings?.voice_alert_enabled && <button className="btn btn-ghost btn-sm" onClick={() => triggerVoiceAlert(r.alert_message)}>🔊 Replay alert</button>}
        <a className="btn btn-ghost btn-sm" href={resolveVideoUrl(apiUrl, r.video_url)} download>Download</a>
        <button className="btn btn-ghost btn-sm danger-text" disabled={busy} onClick={del}>Delete</button>
      </div>
      {open && <video className="media" src={resolveVideoUrl(apiUrl, r.video_url)} controls autoPlay playsInline />}
    </section>
  );
}

export default function History() {
  const { history, loading, refresh, error } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "alerts" | "clear">("all");
  const [spin, setSpin] = useState(false);

  const list = useMemo(() => history.filter((r) => {
    if (filter === "alerts" && !r.alert_triggered) return false;
    if (filter === "clear" && r.alert_triggered) return false;
    return r.filename.toLowerCase().includes(q.trim().toLowerCase());
  }), [history, q, filter]);

  if (loading) return <Spinner />;
  return (
    <div className="stack">
      <div className="tools">
        <div className="tabs">
          {(["all", "alerts", "clear"] as const).map((f) => <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>)}
        </div>
        <div className="tool-btns">
          <input className="plain-input" placeholder="Search filename…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn btn-ghost btn-sm" disabled={spin} onClick={async () => { setSpin(true); await refresh(); setSpin(false); }}>{spin ? "Refreshing…" : "Refresh"}</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {list.length === 0 ? (
        <section className="card empty-card">
          <h3>{history.length ? "No matching records" : "No detections yet"}</h3>
          <p className="muted">{history.length ? "Try a different filter or search." : <>Upload a video on the <Link to="/dashboard/detect" className="link">Detect</Link> page to see results here.</>}</p>
        </section>
      ) : list.map((r) => <RecordCard key={r.job_id} r={r} open={open === r.job_id} onToggle={() => setOpen(open === r.job_id ? null : r.job_id)} />)}
    </div>
  );
}

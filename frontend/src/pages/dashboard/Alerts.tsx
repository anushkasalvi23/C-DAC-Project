import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { SeverityBadge, Spinner } from "../../components/ui";
import { useApp } from "../../context/AppContext";
import { RecordCard } from "./History";
import type { LiveIncident } from "../../types";

export default function Alerts() {
  const { apiUrl, history, loading } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<LiveIncident[]>([]);
  const [incidentsLoading, setIncidentsLoading] = useState(true);
  const [incidentsError, setIncidentsError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let active = true;
    const loadIncidents = async () => {
      try {
        const result = await api.incidents(apiUrl);
        if (active) {
          setIncidents(result);
          setIncidentsError(null);
        }
      } catch (e) {
        if (active) setIncidentsError(e instanceof Error ? e.message : "Could not load live incidents.");
      } finally {
        if (active) {
          setIncidentsLoading(false);
          setNow(Date.now());
        }
      }
    };

    void loadIncidents();
    const timer = window.setInterval(() => void loadIncidents(), 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [apiUrl]);

  if (loading) return <Spinner />;

  const alerts = history.filter((h) => h.alert_triggered);
  const fire = alerts.filter((a) => a.fire_detected).length;
  const smoke = alerts.filter((a) => a.smoke_detected).length;
  const formatDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
  };
  const formatDuration = (incident: LiveIncident) => {
    const start = Date.parse(incident.started_at);
    const end = incident.ended_at ? Date.parse(incident.ended_at) : now;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return "—";
    const seconds = Math.max(0, Math.floor((end - start) / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours
      ? `${hours}h ${minutes}m`
      : `${minutes}m ${remainder}s`;
  };

  return (
    <div className="stack">
      <div className="kv card">
        <div><b>{alerts.length}</b><span>Total alerts</span></div>
        <div><b className="red-text">{fire}</b><span>Fire</span></div>
        <div><b className="amber-text">{smoke}</b><span>Smoke</span></div>
      </div>
      <section className="card">
        <div className="an-head">
          <div><h3>Live incidents</h3><p className="muted">Incidents detected from live camera sessions.</p></div>
        </div>
        {incidentsError && <div className="error" role="alert">{incidentsError}</div>}
        {incidentsLoading && incidents.length === 0 ? <Spinner /> : incidents.length === 0 ? (
          <p className="empty-note">No live incidents recorded yet.</p>
        ) : (
          <div className="incident-list">
            {incidents.map((incident) => (
              <article className="incident-card" key={incident.id}>
                <div className="incident-heading">
                  <div>
                    <b>{incident.location_label || "Live camera"}</b>
                    <p>Started {formatDate(incident.started_at)}</p>
                  </div>
                  <div className="rec-badges">
                    <SeverityBadge
                      level={incident.severity_level ?? "NONE"}
                      score={incident.severity_score ?? 0}
                    />
                    <span className={`chip ${incident.ended_at ? "blue" : "green"}`}>
                      {incident.ended_at ? "Closed" : "Active"}
                    </span>
                  </div>
                </div>
                <div className="incident-meta">
                  <span>Duration<b>{formatDuration(incident)}</b></span>
                  <span>Fire<b>{incident.fire_detected ? "Detected" : "Not detected"}</b></span>
                  <span>Smoke<b>{incident.smoke_detected ? "Detected" : "Not detected"}</b></span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {alerts.length === 0 ? (
        <section className="card empty-card">
          <h3>No alerts 🎉</h3>
          <p className="muted">Nothing has triggered a fire or smoke alert yet. <Link to="/dashboard/detect" className="link">Run a detection</Link>.</p>
        </section>
      ) : alerts.map((r) => <RecordCard key={r.job_id} r={r} open={open === r.job_id} onToggle={() => setOpen(open === r.job_id ? null : r.job_id)} />)}
    </div>
  );
}

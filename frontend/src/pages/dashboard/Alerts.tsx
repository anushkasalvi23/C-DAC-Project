import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import { Spinner } from "../../components/ui";
import { RecordCard } from "./History";

export default function Alerts() {
  const { history, loading } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  if (loading) return <Spinner />;

  const alerts = history.filter((h) => h.alert_triggered);
  const fire = alerts.filter((a) => a.fire_detected).length;
  const smoke = alerts.filter((a) => a.smoke_detected).length;

  return (
    <div className="stack">
      <div className="kv card">
        <div><b>{alerts.length}</b><span>Total alerts</span></div>
        <div><b className="red-text">{fire}</b><span>Fire</span></div>
        <div><b className="amber-text">{smoke}</b><span>Smoke</span></div>
      </div>
      {alerts.length === 0 ? (
        <section className="card empty-card">
          <h3>No alerts 🎉</h3>
          <p className="muted">Nothing has triggered a fire or smoke alert yet. <Link to="/dashboard/detect" className="link">Run a detection</Link>.</p>
        </section>
      ) : alerts.map((r) => <RecordCard key={r.job_id} r={r} open={open === r.job_id} onToggle={() => setOpen(open === r.job_id ? null : r.job_id)} />)}
    </div>
  );
}

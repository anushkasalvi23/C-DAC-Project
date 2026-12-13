import { Link } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import { Spinner } from "../../components/ui";

export default function Home() {
  const { history, loading, health, settings } = useApp();
  if (loading) return <Spinner />;

  const fire = history.filter((h) => h.fire_detected).length;
  const smoke = history.filter((h) => h.smoke_detected).length;
  const clear = history.filter((h) => !h.alert_triggered).length;
  const stats = [
    { title: "Videos analysed", sub: "All time", n: history.length, unit: "Videos", foot: "View history", to: "/dashboard/history" },
    { title: "Fire detected", sub: "Videos with fire", n: fire, unit: "Videos", foot: "View alerts", to: "/dashboard/alerts", cls: "red" },
    { title: "Smoke detected", sub: "Videos with smoke", n: smoke, unit: "Videos", foot: "View alerts", to: "/dashboard/alerts", cls: "amber" },
    { title: "All clear", sub: "No alerts raised", n: clear, unit: "Videos", foot: "Run a detection", to: "/dashboard/detect", cls: "green" },
  ];
  const recent = history.slice(0, 7).reverse();
  const max = Math.max(1, ...recent.flatMap((r) => [r.summary.fire_frames, r.summary.smoke_frames]));

  return (
    <>
      <div className="grid-top">
        <div className="stats">
          {stats.map((s) => (
            <section key={s.title} className="card stat">
              <h3>{s.title}</h3><p>{s.sub}</p>
              <div className="stat-num"><b>{s.n}</b> {s.unit}</div>
              {s.cls && <span className={`chip ${s.cls}`}>{s.n ? "Needs review" : "None"}</span>}
              <Link to={s.to} className="stat-foot"><span>{s.foot}</span> ›</Link>
            </section>
          ))}
        </div>

        <section className="card analytics">
          <div className="an-head"><div><h3>Detection analytics</h3><p>Fire vs smoke frames in recent analyses</p></div></div>
          <div className="an-meta">Last {recent.length} videos</div>
          {recent.length === 0 ? <p className="empty-note">No data yet — run a detection to see analytics.</p> : (
            <>
              <div className="bars">
                <div className="yaxis">{[max, Math.round(max * .75), Math.round(max * .5), Math.round(max * .25), 0].map((v, i) => <span key={i}>{v}</span>)}</div>
                <div className="plot">
                  {recent.map((c) => (
                    <div className="bar-group" key={c.job_id} title={c.filename}>
                      <div className="pair">
                        <div className="bar fire" style={{ height: `${(c.summary.fire_frames / max) * 100}%` }} />
                        <div className="bar pend" style={{ height: `${(c.summary.smoke_frames / max) * 100}%` }} />
                      </div>
                      <span>{c.filename.slice(0, 7)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="legend"><i className="fire" /> Fire frames <i className="pend" /> Smoke frames</div>
            </>
          )}
        </section>
      </div>

      <section className="card table-card">
        <div className="tc-head">
          <div><h3>Recent detections</h3><p>Model: {settings?.model_name ?? "—"} · {health?.available_models.length ?? 0} models available</p></div>
          <Link to="/dashboard/detect" className="btn btn-primary">⊕ New detection</Link>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>File</th><th>Date</th><th>Duration</th><th>Result</th><th>Max confidence</th><th /></tr></thead>
            <tbody>
              {history.slice(0, 6).map((r) => (
                <tr key={r.job_id}>
                  <td><b>{r.filename}</b><br /><small>{r.model_name}</small></td>
                  <td>{new Date(r.created_at).toLocaleString()}</td>
                  <td>{r.summary.duration_sec.toFixed(1)}s</td>
                  <td>{r.alert_triggered ? <>{r.fire_detected && <span className="prio high">Fire</span>} {r.smoke_detected && <span className="prio medium">Smoke</span>}</> : <span className="prio low">Clear</span>}</td>
                  <td>🔥 {(r.summary.max_fire_confidence * 100).toFixed(0)}% · 💨 {(r.summary.max_smoke_confidence * 100).toFixed(0)}%</td>
                  <td><Link to="/dashboard/history" className="link">Open</Link></td>
                </tr>
              ))}
              {history.length === 0 && <tr><td colSpan={6} className="empty">No detections yet. <Link to="/dashboard/detect" className="link">Analyse your first video</Link>.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

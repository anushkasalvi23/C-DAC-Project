import { Link } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { Logo } from "../components/ui";

const features = [
  { t: "Real-time detection", d: "YOLO11-powered fire and smoke detection on live camera feeds and uploaded video." },
  { t: "Instant alerts", d: "Voice and visual warnings the moment a flame or smoke plume appears." },
  { t: "Inspection tracking", d: "Schedule routine, annual and fire-drill inspections and never miss a due date." },
  { t: "Compliance ready", d: "Export reports to PDF and keep a complete history of every safety record." },
];

export default function Landing() {
  const { isSignedIn } = useAuth();
  return (
    <div className="landing">
      <header className="nav">
        <Logo />
        <nav>
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
        </nav>
        <div className="nav-actions">
          {isSignedIn ? (
            <Link to="/dashboard" className="btn btn-dark">Open dashboard</Link>
          ) : (
            <>
              <Link to="/login" className="btn btn-text">Log in</Link>
              <Link to="/signup" className="btn btn-primary">Get started</Link>
            </>
          )}
        </div>
      </header>

      <section className="hero">
        <span className="pill">🔥 AI fire &amp; smoke safety platform</span>
        <h1>Spot fires <em>before</em> they spread.</h1>
        <p>Agni-Rakshak monitors your buildings around the clock, detects fire and smoke in seconds, and keeps every inspection on track.</p>
        <div className="hero-actions">
          <Link to={isSignedIn ? "/dashboard" : "/signup"} className="btn btn-primary btn-lg">Start for free</Link>
          <Link to="/login" className="btn btn-ghost btn-lg">Log in</Link>
        </div>
        <div className="hero-card">
          <div><b>YOLO11</b><span>Detection model</span></div>
          <div><b>Fire + Smoke</b><span>Detected classes</span></div>
          <div><b>24/7</b><span>Monitoring</span></div>
        </div>
      </section>

      <section id="features" className="section">
        <h2>Everything you need for fire safety</h2>
        <div className="grid4">
          {features.map((f) => (
            <div className="feature" key={f.t}>
              <div className="dot" />
              <h3>{f.t}</h3>
              <p>{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="section">
        <h2>How it works</h2>
        <div className="grid3">
          {["Create your account", "Connect cameras & buildings", "Get alerted and stay compliant"].map((s, i) => (
            <div className="step" key={s}><span>{i + 1}</span><p>{s}</p></div>
          ))}
        </div>
      </section>

      <footer className="footer">© {new Date().getFullYear()} Agni-Rakshak. All rights reserved.</footer>
    </div>
  );
}

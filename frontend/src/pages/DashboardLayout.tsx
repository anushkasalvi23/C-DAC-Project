import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useUser } from "@clerk/clerk-react";
import { Logo } from "../components/ui";
import { AppProvider, useApp } from "../context/AppContext";

const I = {
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  detect: "M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10",
  history: "M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2",
  alerts: "M12 3l9 16H3zM12 10v4M12 17v.5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 .5-1.500-1L15 4h-4l-.5 2.500-1.500 1L7 7l-2 4 2 1v2l-2 1 2 4 2-.5 1.500 1L11 20h4l.5-2.500 1.500-1 2 .5 2-4-2-1z",
  profile: "M20 21a8 8 0 0 0-16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
};
export const Icon = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

const items = [
  { to: "/dashboard", label: "Home", icon: I.home, end: true },
  { to: "/dashboard/detect", label: "Detect", icon: I.detect },
  { to: "/dashboard/history", label: "History", icon: I.history },
  { to: "/dashboard/alerts", label: "Alerts", icon: I.alerts, badge: true },
  { to: "/dashboard/settings", label: "Settings", icon: I.settings },
];
const titles: Record<string, [string, string]> = {
  "/dashboard": ["Home", "Overview"],
  "/dashboard/detect": ["Detect", "Detect fire & smoke"],
  "/dashboard/history": ["History", "Detection history"],
  "/dashboard/alerts": ["Alerts", "Fire & smoke alerts"],
  "/dashboard/settings": ["Settings", "Detection settings"],
  "/dashboard/profile": ["Profile", "Your profile"],
};

function Shell() {
  const { user } = useUser();
  const { online, history, apiUrl } = useApp();
  const { pathname } = useLocation();
  const [crumb, title] = titles[pathname.replace(/\/$/, "")] ?? titles["/dashboard"];
  const alertCount = history.filter((h) => h.alert_triggered).length;
  const name = user?.fullName ?? user?.primaryEmailAddress?.emailAddress ?? "Profile";

  return (
    <div className="app">
      <aside className="side">
        <Logo />
        <nav className="side-nav">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}>
              <Icon d={n.icon} /> <span>{n.label}</span>
              {n.badge && alertCount > 0 && <b className="badge">{alertCount > 99 ? "99+" : alertCount}</b>}
            </NavLink>
          ))}
        </nav>
        <div className="side-bottom">
          <NavLink to="/dashboard/profile" className={({ isActive }) => `profile-link ${isActive ? "active" : ""}`}>
            <span className="avatar sm">{user?.imageUrl ? <img src={user.imageUrl} alt="" /> : name[0]}</span>
            <span className="pl-text"><b>{name}</b><small>Profile</small></span>
          </NavLink>
        </div>
      </aside>

      <main className="main">
        <header className="top">
          <div>
            <div className="crumbs">Agni-Rakshak › <b>{crumb}</b></div>
            <h1>{title}</h1>
          </div>
          <div className="top-actions">
            <span className={`status ${online === null ? "wait" : online ? "ok" : "bad"}`} title={apiUrl}>
              <i /> {online === null ? "Connecting…" : online ? "Backend online" : "Backend offline"}
            </span>
          </div>
        </header>
        {online === false && (
          <div className="banner">
            Can't reach the detection backend at <code>{apiUrl}</code>. Start it with <code>cd backend &amp;&amp; python run.py</code> or change the URL in Settings.
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}

export default function DashboardLayout() {
  return <AppProvider><Shell /></AppProvider>;
}

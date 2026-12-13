import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, loadApiUrl, saveApiUrl } from "../api";
import type { DetectionRecord, DetectionSettings, HealthResponse } from "../types";

interface Ctx {
  apiUrl: string;
  setApiUrl: (u: string) => void;
  online: boolean | null; // null = checking
  health: HealthResponse | null;
  settings: DetectionSettings | null;
  history: DetectionRecord[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  saveSettings: (s: DetectionSettings) => Promise<DetectionSettings>;
  removeRecord: (id: string) => Promise<void>;
  addRecord: (r: DetectionRecord) => void;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [apiUrl, setUrl] = useState(loadApiUrl);
  const [online, setOnline] = useState<boolean | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [settings, setSettings] = useState<DetectionSettings | null>(null);
  const [history, setHistory] = useState<DetectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const [h, s, hist] = await Promise.all([api.health(apiUrl), api.settings(apiUrl), api.history(apiUrl)]);
      setHealth(h); setSettings(s); setHistory(hist); setOnline(true);
    } catch (e) {
      setOnline(false);
      setError(e instanceof Error ? e.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  useEffect(() => { setLoading(true); setOnline(null); refresh(); }, [refresh]);

  // lightweight heartbeat so the status pill and data recover when the backend comes up
  useEffect(() => {
    const id = setInterval(async () => {
      try { await api.health(apiUrl); if (online === false) refresh(); else setOnline(true); }
      catch { setOnline(false); }
    }, 10000);
    return () => clearInterval(id);
  }, [apiUrl, online, refresh]);

  const value = useMemo<Ctx>(() => ({
    apiUrl, online, health, settings, history, loading, error, refresh,
    setApiUrl: (u) => { const c = u.trim().replace(/\/+$/, ""); saveApiUrl(c); setUrl(c); },
    saveSettings: async (s) => { const r = await api.updateSettings(apiUrl, s); setSettings(r); return r; },
    removeRecord: async (id) => { await api.deleteHistory(apiUrl, id); setHistory((h) => h.filter((x) => x.job_id !== id)); },
    addRecord: (r) => setHistory((h) => [r, ...h.filter((x) => x.job_id !== r.job_id)]),
  }), [apiUrl, online, health, settings, history, loading, error, refresh]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

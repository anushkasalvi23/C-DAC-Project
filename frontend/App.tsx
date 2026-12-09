import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";

import { DEFAULT_API_URL, getHealth, getSettings } from "./src/api";
import { DetectScreen } from "./src/screens/DetectScreen";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { DetectionSettings } from "./src/types";

type TabKey = "detect" | "history" | "settings";

const FALLBACK_SETTINGS: DetectionSettings = {
  model_name: "best_nano_111.pt",
  fire_confidence: 0.20,
  smoke_confidence: 0.12,
  iou_threshold: 0.25,
  voice_alert_enabled: true,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("detect");
  const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_API_URL);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [settings, setSettings] = useState<DetectionSettings>(FALLBACK_SETTINGS);
  const [historyRefresh, setHistoryRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const syncBackend = async () => {
      try {
        const [health, remoteSettings] = await Promise.all([
          getHealth(apiBaseUrl),
          getSettings(apiBaseUrl),
        ]);
        if (!cancelled) {
          setBackendOnline(health.status === "ok");
          setAvailableModels(health.available_models || []);
          setSettings(remoteSettings);
        }
      } catch {
        if (!cancelled) {
          setBackendOnline(false);
        }
      }
    };

    syncBackend();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl]);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.logoDot} />
          <View>
            <Text style={styles.brandTitle}>PyroGuard AI</Text>
            <Text style={styles.brandSub}>YOLO11 Fire & Smoke Detection</Text>
          </View>
        </View>

        <View
          style={[
            styles.statusPill,
            backendOnline === true
              ? styles.statusOnline
              : backendOnline === false
              ? styles.statusOffline
              : styles.statusChecking,
          ]}
        >
          <Text style={styles.statusText}>
            {backendOnline === true
              ? "API Connected"
              : backendOnline === false
              ? "API Offline"
              : "Connecting..."}
          </Text>
        </View>
      </View>

      {/* Active Screen */}
      <View style={styles.body}>
        {activeTab === "detect" ? (
          <DetectScreen
            apiBaseUrl={apiBaseUrl}
            settings={settings}
            onDetectionComplete={() => setHistoryRefresh((n) => n + 1)}
          />
        ) : activeTab === "history" ? (
          <HistoryScreen
            apiBaseUrl={apiBaseUrl}
            refreshTrigger={historyRefresh}
          />
        ) : (
          <SettingsScreen
            apiBaseUrl={apiBaseUrl}
            onChangeApiBaseUrl={setApiBaseUrl}
            availableModels={availableModels}
            settings={settings}
            onSaveSettings={setSettings}
          />
        )}
      </View>

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        {(
          [
            { key: "detect", label: "Detect Video" },
            { key: "history", label: "History & Alerts" },
            { key: "settings", label: "Settings" },
          ] as { key: TabKey; label: string }[]
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={[styles.tabItem, isActive && styles.tabItemActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#060911",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: "#0b101b",
    borderBottomWidth: 1,
    borderBottomColor: "#1f2937",
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  logoDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "#ef4444",
  },
  brandTitle: {
    color: "#f9fafb",
    fontSize: 18,
    fontWeight: "800",
  },
  brandSub: {
    color: "#9ca3af",
    fontSize: 11,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusOnline: {
    backgroundColor: "#052e16",
    borderColor: "#16a34a",
  },
  statusOffline: {
    backgroundColor: "#450a0a",
    borderColor: "#dc2626",
  },
  statusChecking: {
    backgroundColor: "#1e293b",
    borderColor: "#475569",
  },
  statusText: {
    color: "#f9fafb",
    fontSize: 11,
    fontWeight: "700",
  },
  body: {
    flex: 1,
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "#0b101b",
    borderTopWidth: 1,
    borderTopColor: "#1f2937",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  tabItemActive: {
    backgroundColor: "#1f2937",
  },
  tabLabel: {
    color: "#9ca3af",
    fontSize: 13,
    fontWeight: "600",
  },
  tabLabelActive: {
    color: "#f9fafb",
    fontWeight: "700",
  },
});

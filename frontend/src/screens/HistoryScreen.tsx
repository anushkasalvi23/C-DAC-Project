import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { deleteHistoryItem, getHistory, resolveVideoUrl } from "../api";
import { VideoPlayerBox } from "../components/VideoPlayerBox";
import { DetectionRecord } from "../types";
import { triggerVoiceAlert } from "../voiceAlert";

interface HistoryScreenProps {
  apiBaseUrl: string;
  refreshTrigger: number;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  apiBaseUrl,
  refreshTrigger,
}) => {
  const [items, setItems] = useState<DetectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadHistory = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await getHistory(apiBaseUrl);
      setItems(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to fetch detection history."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [apiBaseUrl, refreshTrigger]);

  const handleDelete = async (jobId: string) => {
    try {
      await deleteHistoryItem(apiBaseUrl, jobId);
      setItems((prev) => prev.filter((item) => item.job_id !== jobId));
      if (expandedId === jobId) {
        setExpandedId(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete item.");
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Detection History & Alerts</Text>
          <Text style={styles.subtitle}>
            Past analyzed videos and recorded fire/smoke alerts
          </Text>
        </View>
        <Pressable style={styles.refreshBtn} onPress={loadHistory}>
          <Text style={styles.refreshBtnText}>Refresh</Text>
        </Pressable>
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color="#ef4444" size="large" />
          <Text style={styles.mutedText}>Loading history...</Text>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No detections yet</Text>
          <Text style={styles.mutedText}>
            Upload a video on the Detect tab to see bounded-box outputs and alerts here.
          </Text>
        </View>
      ) : (
        items.map((item) => {
          const isExpanded = expandedId === item.job_id;
          const fullVideoUrl = resolveVideoUrl(apiBaseUrl, item.video_url);
          return (
            <View key={item.job_id} style={styles.itemCard}>
              <View style={styles.itemTop}>
                <View style={styles.itemInfo}>
                  <Text style={styles.filename}>{item.filename}</Text>
                  <Text style={styles.timestamp}>
                    {new Date(item.created_at).toLocaleString()} • {item.model_name}
                  </Text>
                </View>
                <View style={styles.badges}>
                  {item.fire_detected ? (
                    <View style={[styles.badge, styles.badgeFire]}>
                      <Text style={styles.badgeText}>FIRE</Text>
                    </View>
                  ) : null}
                  {item.smoke_detected ? (
                    <View style={[styles.badge, styles.badgeSmoke]}>
                      <Text style={styles.badgeText}>SMOKE</Text>
                    </View>
                  ) : null}
                  {!item.alert_triggered ? (
                    <View style={[styles.badge, styles.badgeClear]}>
                      <Text style={styles.badgeText}>CLEAR</Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <Text style={styles.itemSummary}>
                Fire frames: {item.summary.fire_frames} (max{" "}
                {(item.summary.max_fire_confidence * 100).toFixed(0)}%) • Smoke frames:{" "}
                {item.summary.smoke_frames} (max{" "}
                {(item.summary.max_smoke_confidence * 100).toFixed(0)}%) •{" "}
                {item.summary.duration_sec}s
              </Text>

              <View style={styles.actionsRow}>
                <Pressable
                  style={styles.viewBtn}
                  onPress={() => setExpandedId(isExpanded ? null : item.job_id)}
                >
                  <Text style={styles.viewBtnText}>
                    {isExpanded ? "Hide Video" : "View Bounded Box Video"}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.voiceBtn}
                  onPress={() =>
                    triggerVoiceAlert(item.alert_message, item.alert_triggered)
                  }
                >
                  <Text style={styles.voiceBtnText}>Speak Alert</Text>
                </Pressable>
                <Pressable
                  style={styles.deleteBtn}
                  onPress={() => handleDelete(item.job_id)}
                >
                  <Text style={styles.deleteBtnText}>Delete</Text>
                </Pressable>
              </View>

              {isExpanded ? (
                <View style={styles.playerWrap}>
                  <VideoPlayerBox videoUrl={fullVideoUrl} />
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
    maxWidth: 960,
    width: "100%",
    alignSelf: "center",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
  },
  title: {
    color: "#f9fafb",
    fontSize: 20,
    fontWeight: "700",
  },
  subtitle: {
    color: "#9ca3af",
    fontSize: 13,
  },
  refreshBtn: {
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#374151",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  refreshBtnText: {
    color: "#e2e8f0",
    fontSize: 13,
    fontWeight: "600",
  },
  centerBox: {
    padding: 40,
    alignItems: "center",
    gap: 10,
  },
  emptyCard: {
    backgroundColor: "#111827",
    borderRadius: 14,
    padding: 28,
    borderWidth: 1,
    borderColor: "#1f2937",
    alignItems: "center",
    gap: 6,
  },
  emptyTitle: {
    color: "#f9fafb",
    fontSize: 16,
    fontWeight: "600",
  },
  mutedText: {
    color: "#9ca3af",
    fontSize: 13,
    textAlign: "center",
  },
  errorBox: {
    backgroundColor: "#450a0a",
    borderWidth: 1,
    borderColor: "#dc2626",
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: "#fecaca",
    fontSize: 13,
  },
  itemCard: {
    backgroundColor: "#111827",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#1f2937",
    gap: 10,
  },
  itemTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  itemInfo: {
    flex: 1,
    gap: 2,
  },
  filename: {
    color: "#f9fafb",
    fontSize: 15,
    fontWeight: "700",
  },
  timestamp: {
    color: "#9ca3af",
    fontSize: 12,
  },
  badges: {
    flexDirection: "row",
    gap: 6,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeFire: { backgroundColor: "#dc2626" },
  badgeSmoke: { backgroundColor: "#d97706" },
  badgeClear: { backgroundColor: "#059669" },
  badgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
  },
  itemSummary: {
    color: "#d1d5db",
    fontSize: 12,
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  viewBtn: {
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#38bdf8",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  viewBtnText: {
    color: "#e0f2fe",
    fontSize: 12,
    fontWeight: "600",
  },
  voiceBtn: {
    backgroundColor: "#9a3412",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  voiceBtnText: {
    color: "#ffedd5",
    fontSize: 12,
    fontWeight: "600",
  },
  deleteBtn: {
    backgroundColor: "#450a0a",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  deleteBtnText: {
    color: "#fecaca",
    fontSize: 12,
    fontWeight: "600",
  },
  playerWrap: {
    marginTop: 6,
  },
});

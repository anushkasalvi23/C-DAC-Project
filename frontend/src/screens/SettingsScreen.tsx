import React, { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { updateSettings } from "../api";
import { DetectionSettings } from "../types";
import { triggerVoiceAlert } from "../voiceAlert";

interface SettingsScreenProps {
  apiBaseUrl: string;
  onChangeApiBaseUrl: (url: string) => void;
  availableModels: string[];
  settings: DetectionSettings;
  onSaveSettings: (next: DetectionSettings) => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  apiBaseUrl,
  onChangeApiBaseUrl,
  availableModels,
  settings,
  onSaveSettings,
}) => {
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);
  const [draft, setDraft] = useState<DetectionSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const adjust = (
    key: "fire_confidence" | "smoke_confidence" | "iou_threshold",
    delta: number
  ) => {
    setDraft((prev) => {
      const nextVal = Math.min(0.95, Math.max(0.05, Number((prev[key] + delta).toFixed(2))));
      return { ...prev, [key]: nextVal };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    onChangeApiBaseUrl(draftUrl.trim());
    try {
      const saved = await updateSettings(draftUrl.trim(), draft);
      onSaveSettings(saved);
      setStatusMsg("Settings saved to backend.");
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Failed to save settings."
      );
    } finally {
      setSaving(false);
    }
  };

  const modelsToShow =
    availableModels.length > 0 ? availableModels : [draft.model_name];

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.card}>
        <Text style={styles.title}>Detection & Alert Settings</Text>

        <View style={styles.field}>
          <Text style={styles.label}>FastAPI Backend URL</Text>
          <TextInput
            style={styles.input}
            value={draftUrl}
            onChangeText={setDraftUrl}
            placeholder="http://localhost:8000"
            placeholderTextColor="#6b7280"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>YOLO11 Model</Text>
          <View style={styles.chipRow}>
            {modelsToShow.map((model) => {
              const active = draft.model_name === model;
              return (
                <Pressable
                  key={model}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setDraft((p) => ({ ...p, model_name: model }))}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {model}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.stepperRow}>
          <View style={styles.stepperInfo}>
            <Text style={styles.label}>Fire Confidence Threshold</Text>
            <Text style={styles.hint}>Minimum confidence to flag fire</Text>
          </View>
          <View style={styles.stepperControls}>
            <Pressable
              style={styles.stepBtn}
              onPress={() => adjust("fire_confidence", -0.05)}
            >
              <Text style={styles.stepBtnText}>-</Text>
            </Pressable>
            <Text style={styles.stepVal}>
              {(draft.fire_confidence * 100).toFixed(0)}%
            </Text>
            <Pressable
              style={styles.stepBtn}
              onPress={() => adjust("fire_confidence", 0.05)}
            >
              <Text style={styles.stepBtnText}>+</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.stepperRow}>
          <View style={styles.stepperInfo}>
            <Text style={styles.label}>Smoke Confidence Threshold</Text>
            <Text style={styles.hint}>Minimum confidence to flag smoke</Text>
          </View>
          <View style={styles.stepperControls}>
            <Pressable
              style={styles.stepBtn}
              onPress={() => adjust("smoke_confidence", -0.05)}
            >
              <Text style={styles.stepBtnText}>-</Text>
            </Pressable>
            <Text style={styles.stepVal}>
              {(draft.smoke_confidence * 100).toFixed(0)}%
            </Text>
            <Pressable
              style={styles.stepBtn}
              onPress={() => adjust("smoke_confidence", 0.05)}
            >
              <Text style={styles.stepBtnText}>+</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.stepperRow}>
          <View style={styles.stepperInfo}>
            <Text style={styles.label}>Voice-Based Alerts</Text>
            <Text style={styles.hint}>
              Automatically speak alert when fire or smoke is detected
            </Text>
          </View>
          <Switch
            value={draft.voice_alert_enabled}
            onValueChange={(val) =>
              setDraft((p) => ({ ...p, voice_alert_enabled: val }))
            }
            trackColor={{ false: "#374151", true: "#ef4444" }}
            thumbColor="#f9fafb"
          />
        </View>

        <View style={styles.btnRow}>
          <Pressable
            style={styles.testVoiceBtn}
            onPress={() =>
              triggerVoiceAlert(
                "Warning! Fire and smoke detected. This is a voice alert test.",
                true
              )
            }
          >
            <Text style={styles.testVoiceBtnText}>Test Voice Alert</Text>
          </Pressable>

          <Pressable
            style={[styles.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.saveBtnText}>
              {saving ? "Saving..." : "Save Settings"}
            </Text>
          </Pressable>
        </View>

        {statusMsg ? (
          <View style={styles.statusBox}>
            <Text style={styles.statusText}>{statusMsg}</Text>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  container: {
    padding: 16,
    paddingBottom: 40,
    maxWidth: 960,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    backgroundColor: "#111827",
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#1f2937",
    gap: 18,
  },
  title: {
    color: "#f9fafb",
    fontSize: 20,
    fontWeight: "700",
  },
  field: {
    gap: 8,
  },
  label: {
    color: "#f3f4f6",
    fontSize: 14,
    fontWeight: "600",
  },
  hint: {
    color: "#9ca3af",
    fontSize: 12,
  },
  input: {
    backgroundColor: "#0b1220",
    borderWidth: 1,
    borderColor: "#374151",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#f9fafb",
    fontSize: 14,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    backgroundColor: "#1f2937",
    borderWidth: 1,
    borderColor: "#374151",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  chipActive: {
    backgroundColor: "#7f1d1d",
    borderColor: "#ef4444",
  },
  chipText: {
    color: "#d1d5db",
    fontSize: 13,
    fontWeight: "500",
  },
  chipTextActive: {
    color: "#ffffff",
    fontWeight: "700",
  },
  stepperRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  stepperInfo: {
    flex: 1,
    gap: 2,
  },
  stepperControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepBtn: {
    backgroundColor: "#1f2937",
    borderWidth: 1,
    borderColor: "#374151",
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnText: {
    color: "#f9fafb",
    fontSize: 18,
    fontWeight: "700",
  },
  stepVal: {
    color: "#f9fafb",
    fontSize: 14,
    fontWeight: "700",
    minWidth: 44,
    textAlign: "center",
  },
  btnRow: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
  },
  testVoiceBtn: {
    backgroundColor: "#1e293b",
    borderWidth: 1,
    borderColor: "#f97316",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
  },
  testVoiceBtnText: {
    color: "#fed7aa",
    fontWeight: "700",
    fontSize: 14,
  },
  saveBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    flexGrow: 1,
    alignItems: "center",
  },
  saveBtnText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 14,
  },
  statusBox: {
    backgroundColor: "#0f172a",
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 10,
    padding: 12,
  },
  statusText: {
    color: "#e2e8f0",
    fontSize: 13,
  },
});

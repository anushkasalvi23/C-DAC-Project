import { Platform } from "react-native";
import * as Speech from "expo-speech";

function playAlertTone(): void {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    return;
  }
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [0, 0.22].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(idx === 0 ? 880 : 1046.5, now + offset);
      gain.gain.setValueAtTime(0.18, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.19);
    });
  } catch {
    // Ignore audio context restrictions if autoplay is blocked
  }
}

export function stopVoiceAlert(): void {
  try {
    Speech.stop();
  } catch {
    // ignore
  }
  if (Platform.OS === "web" && typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function triggerVoiceAlert(message: string, isDanger: boolean): void {
  stopVoiceAlert();

  if (isDanger) {
    playAlertTone();
  }

  const delayMs = isDanger ? 420 : 50;
  setTimeout(() => {
    try {
      Speech.speak(message, {
        language: "en-US",
        pitch: isDanger ? 1.08 : 1.0,
        rate: isDanger ? 0.96 : 1.0,
      });
    } catch {
      if (Platform.OS === "web" && typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(message);
        utter.lang = "en-US";
        window.speechSynthesis.speak(utter);
      }
    }
  }, delayMs);
}

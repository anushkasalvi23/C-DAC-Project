function tone() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const t = ctx.currentTime;
    [0, 0.22].forEach((o, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(i ? 1046.5 : 880, t + o);
      g.gain.setValueAtTime(0.18, t + o);
      g.gain.exponentialRampToValueAtTime(0.001, t + o + 0.18);
      osc.connect(g).connect(ctx.destination);
      osc.start(t + o);
      osc.stop(t + o + 0.19);
    });
  } catch { /* audio blocked */ }
}

export function stopVoiceAlert() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function triggerVoiceAlert(message: string, danger = true) {
  stopVoiceAlert();
  if (danger) tone();
  setTimeout(() => {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(message);
    u.lang = "en-US";
    u.rate = 0.96;
    window.speechSynthesis.speak(u);
  }, danger ? 420 : 50);
}

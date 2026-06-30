const DEFAULT_SNAPSHOT = {
  visualState: "idle",
  lastUserTranscript: "",
  lastAssistantText: "",
  lastError: "",
};

function nextVisualStateFromLifecycle(eventName, currentState) {
  switch (eventName) {
    case "call-start":
      return "listening";
    case "call-end":
      return "idle";
    case "speech-end":
      return currentState === "error" ? "error" : "thinking";
    case "error":
      return "error";
    default:
      return currentState;
  }
}

export function createCallStateTracker() {
  let snapshot = { ...DEFAULT_SNAPSHOT };

  return {
    applyLifecycleEvent(eventName, payload = {}) {
      snapshot = {
        ...snapshot,
        visualState: nextVisualStateFromLifecycle(eventName, snapshot.visualState),
        lastError: eventName === "error" ? payload.message ?? "Unknown Vapi error" : snapshot.lastError,
      };
      return snapshot;
    },
    applyMessage(message) {
      const nextSnapshot = { ...snapshot };

      if (message?.type === "transcript" && message.role === "user" && typeof message.transcript === "string") {
        nextSnapshot.lastUserTranscript = message.transcript;
        nextSnapshot.visualState = "listening";
      }

      if (message?.type === "assistant.speechStarted") {
        nextSnapshot.lastAssistantText = message.text ?? "";
        nextSnapshot.visualState = "speaking";
      }

      if (message?.type === "assistant-thinking") {
        nextSnapshot.visualState = "thinking";
      }

      snapshot = nextSnapshot;
      return snapshot;
    },
    getSnapshot() {
      return { ...snapshot };
    },
  };
}

export function createIdleAudioProfile(timeSeconds) {
  return {
    bass: 0.08 + (Math.sin(timeSeconds * 1.2) + 1) * 0.012,
    treble: 0.04 + (Math.cos(timeSeconds * 1.8) + 1) * 0.008,
    energy: 0.05 + (Math.sin(timeSeconds * 1.6) + 1) * 0.01,
  };
}

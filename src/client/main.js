import Vapi from "@vapi-ai/web";

import { createLiveAudioProfile } from "../shared/audio-reactivity.js";
import { createCallStateTracker } from "../shared/call-state.js";
import { createSceneController } from "./scene-controller.js";
import { loadRuntimeConfig } from "./runtime-config.js";

const canvas = document.getElementById("scene");
const introTitleTop = document.getElementById("introTitleTop");
const introTitleBottom = document.getElementById("introTitleBottom");
const ctaLayer = document.getElementById("ctaLayer");
const ctaButton = document.getElementById("ctaButton");
const appPage = document.getElementById("appPage");
const micButton = document.getElementById("micButton");
const statusAnnouncer = document.getElementById("statusAnnouncer");
const errorBox = document.getElementById("errorBox");

let localAudioMonitor = null;

const sceneController = createSceneController({
  canvas,
  introTitleTop,
  introTitleBottom,
  ctaLayer,
  ctaButton,
  appPage,
  micButton,
  statusAnnouncer,
  errorBox,
  readLiveAudioProfile: () => localAudioMonitor?.readProfile() ?? null,
});

const tracker = createCallStateTracker();

let runtimeConfig = null;
let vapi = null;
let isCallActive = false;

async function ensureLocalAudioMonitor() {
  if (localAudioMonitor) {
    await localAudioMonitor.resume();
    return localAudioMonitor;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Le navigateur ne permet pas l'analyse audio locale.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const audioContext = new AudioContext();
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.68;

  const source = audioContext.createMediaStreamSource(stream);
  source.connect(analyser);

  const frequencyData = new Uint8Array(analyser.frequencyBinCount);
  const waveformData = new Uint8Array(analyser.fftSize);

  localAudioMonitor = {
    async resume() {
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }
    },
    readProfile() {
      analyser.getByteFrequencyData(frequencyData);
      analyser.getByteTimeDomainData(waveformData);
      return createLiveAudioProfile(frequencyData, waveformData);
    },
    stop() {
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      if (audioContext.state !== "closed") {
        audioContext.close();
      }
    },
  };

  await localAudioMonitor.resume();
  return localAudioMonitor;
}

function stopLocalAudioMonitor() {
  if (!localAudioMonitor) {
    return;
  }

  localAudioMonitor.stop();
  localAudioMonitor = null;
}

function applySnapshot() {
  const snapshot = tracker.getSnapshot();
  sceneController.setVisualState(snapshot.visualState, snapshot.lastAssistantText || snapshot.lastUserTranscript);
}

function markThinking() {
  tracker.applyMessage({ type: "assistant-thinking" });
  applySnapshot();
}

function handleMessage(message) {
  if (!message) {
    return;
  }

  if (message.type === "transcript" && message.role === "user") {
    tracker.applyMessage(message);
    applySnapshot();
    return;
  }

  if (
    message.type === "tool-calls" ||
    message.type === "function-call" ||
    message.type === "conversation-update" ||
    message.type === "tool-call"
  ) {
    markThinking();
    return;
  }

  const assistantText =
    message.message ||
    message.text ||
    message.transcript ||
    message.content ||
    (typeof message === "string" ? message : "");

  if (
    message.role === "assistant" ||
    message.type === "assistant" ||
    message.type === "assistant-response" ||
    message.type === "assistant.speechStarted"
  ) {
    tracker.applyMessage({ type: "assistant.speechStarted", text: assistantText });
    applySnapshot();
  }
}

async function startCall() {
  if (!runtimeConfig?.vapiPublicKey || !runtimeConfig?.vapiAssistantId) {
    sceneController.showError("Configuration Vapi incomplète. Renseigne .env.local puis recharge.");
    tracker.applyLifecycleEvent("error", { message: "Missing Vapi config" });
    applySnapshot();
    return;
  }

  if (!vapi) {
    vapi = new Vapi(runtimeConfig.vapiPublicKey);

    vapi.on("call-start", () => {
      isCallActive = true;
      tracker.applyLifecycleEvent("call-start");
      applySnapshot();
    });

    vapi.on("call-end", () => {
      isCallActive = false;
      stopLocalAudioMonitor();
      tracker.applyLifecycleEvent("call-end");
      applySnapshot();
    });

    vapi.on("speech-start", () => {
      tracker.applyMessage({
        type: "assistant.speechStarted",
        text: tracker.getSnapshot().lastAssistantText,
      });
      applySnapshot();
    });

    vapi.on("speech-end", () => {
      if (isCallActive) {
        tracker.applyLifecycleEvent("speech-end");
        applySnapshot();
      }
    });

    vapi.on("message", handleMessage);

    vapi.on("error", (error) => {
      tracker.applyLifecycleEvent("error", { message: error?.message || "Vapi error" });
      applySnapshot();
      sceneController.showError(error?.message || "Erreur Vapi pendant l'appel.");
      isCallActive = false;
      stopLocalAudioMonitor();
    });
  }

  if (isCallActive) {
    await vapi.stop();
    return;
  }

  sceneController.clearError();
  await ensureLocalAudioMonitor();
  await vapi.start(runtimeConfig.vapiAssistantId, {
    variableValues: {
      backendBaseUrl: runtimeConfig.backendBaseUrl,
      frontendMode: "orb-ui",
    },
  });
}

async function bootstrap() {
  try {
    runtimeConfig = await loadRuntimeConfig();
  } catch (error) {
    sceneController.showError(error.message || "Configuration introuvable.");
  }
}

micButton.addEventListener("click", async (event) => {
  event.preventDefault();
  try {
    await startCall();
  } catch (error) {
    tracker.applyLifecycleEvent("error", { message: error?.message || "Call start failed" });
    applySnapshot();
    sceneController.showError(error?.message || "Impossible de lancer l'appel Vapi.");
  }
});

bootstrap();

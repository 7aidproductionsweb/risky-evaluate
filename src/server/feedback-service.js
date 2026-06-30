const STOP_PHRASES = [
  "fin d'enregistrement",
  "fin de mon avis",
  "fin de l'enregistrement",
];

function normalizeWhitespace(value) {
  return value.replace(/\s+/g, " ").trim();
}

function stripStopPhrases(value) {
  let output = value;
  for (const phrase of STOP_PHRASES) {
    const regex = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig");
    output = output.replace(regex, "");
  }
  return normalizeWhitespace(output);
}

export function createFeedbackSummary(transcript) {
  const cleaned = stripStopPhrases(normalizeWhitespace(transcript));
  if (!cleaned) {
    return "";
  }

  const firstSentence = cleaned.split(/(?<=[.!?])\s+/u)[0] ?? cleaned;
  return firstSentence.slice(0, 280).trim();
}

export function buildFeedbackRecord({
  testerName,
  callId,
  transcript,
  captureMode,
}) {
  const normalizedTesterName = normalizeWhitespace(testerName ?? "");
  const normalizedTranscript = normalizeWhitespace(transcript ?? "");

  if (!normalizedTesterName) {
    throw new Error("Tester name is required");
  }

  if (!normalizedTranscript) {
    throw new Error("Transcript is required");
  }

  return {
    tester_name: normalizedTesterName,
    call_id: callId ?? null,
    raw_feedback: normalizedTranscript,
    summary: createFeedbackSummary(normalizedTranscript),
    capture_mode: captureMode ?? "voice-feedback",
    source: "vapi",
    created_at: new Date().toISOString(),
  };
}

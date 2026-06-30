function averageRange(values, start, end) {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.max(safeStart + 1, Math.min(values.length, end));
  let total = 0;

  for (let index = safeStart; index < safeEnd; index += 1) {
    total += values[index];
  }

  return total / (safeEnd - safeStart);
}

function computeWaveformRms(waveformData) {
  if (!waveformData?.length) {
    return 0;
  }

  let sumSquares = 0;
  for (let index = 0; index < waveformData.length; index += 1) {
    const normalized = (waveformData[index] - 128) / 128;
    sumSquares += normalized * normalized;
  }

  return Math.sqrt(sumSquares / waveformData.length);
}

export function createLiveAudioProfile(frequencyData, waveformData) {
  if (!frequencyData?.length || !waveformData?.length) {
    return { bass: 0, treble: 0, energy: 0 };
  }

  const bassRangeEnd = Math.max(1, Math.floor(frequencyData.length * 0.2));
  const midRangeStart = bassRangeEnd;
  const midRangeEnd = Math.max(midRangeStart + 1, Math.floor(frequencyData.length * 0.55));
  const trebleRangeStart = midRangeEnd;

  const bass = averageRange(frequencyData, 0, bassRangeEnd) / 255;
  const mid = averageRange(frequencyData, midRangeStart, midRangeEnd) / 255;
  const treble = averageRange(frequencyData, trebleRangeStart, frequencyData.length) / 255;
  const rms = computeWaveformRms(waveformData);
  const energy = Math.min(1, rms * 1.45 + bass * 0.24 + mid * 0.16);

  return {
    bass: Math.min(1, bass * 0.95 + rms * 0.35),
    treble: Math.min(1, treble * 0.85 + rms * 0.18),
    energy,
  };
}

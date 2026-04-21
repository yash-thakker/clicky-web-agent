export function createWaveform(): HTMLElement {
  const container = document.createElement("div");
  container.className = "clicky-waveform";
  // TODO: Animate bars based on audio levels from AudioWorklet
  return container;
}

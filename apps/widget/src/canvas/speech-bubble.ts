export function createSpeechBubble(
  x: number,
  y: number,
  label: string
): HTMLElement {
  const bubble = document.createElement("div");
  bubble.style.cssText = `
    position: fixed;
    left: ${x + 16}px;
    top: ${y - 16}px;
    background: white;
    color: #1a1a1a;
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 13px;
    font-family: system-ui, sans-serif;
    box-shadow: 0 2px 8px rgba(0,0,0,0.15);
    pointer-events: none;
    z-index: 2147483647;
    transform: scale(0.5);
    transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  `;

  // Typewriter effect
  let i = 0;
  const interval = setInterval(() => {
    if (i < label.length) {
      bubble.textContent = label.slice(0, ++i);
    } else {
      clearInterval(interval);
    }
  }, 40);

  // Scale in
  requestAnimationFrame(() => {
    bubble.style.transform = "scale(1)";
  });

  return bubble;
}

export function screenshotToViewport(
  pointX: number,
  pointY: number,
  screenshotWidth: number,
  screenshotHeight: number
): { x: number; y: number } {
  const x = clamp(pointX, 0, screenshotWidth);
  const y = clamp(pointY, 0, screenshotHeight);

  return {
    x: (x / screenshotWidth) * window.innerWidth,
    y: (y / screenshotHeight) * window.innerHeight,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

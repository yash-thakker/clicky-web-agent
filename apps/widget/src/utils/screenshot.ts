export async function captureScreenshot(): Promise<{
  base64: string;
  width: number;
  height: number;
}> {
  // html2canvas will be dynamically imported at runtime
  const { default: html2canvas } = await import("html2canvas");

  const canvas = await html2canvas(document.body, {
    useCORS: true,
    logging: false,
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
  });

  // Scale down to max 1280px on longest edge
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));

  const scaled = document.createElement("canvas");
  scaled.width = Math.round(canvas.width * scale);
  scaled.height = Math.round(canvas.height * scale);

  const ctx = scaled.getContext("2d")!;
  ctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);

  const base64 = scaled.toDataURL("image/jpeg", 0.8).split(",")[1];

  return {
    base64,
    width: scaled.width,
    height: scaled.height,
  };
}

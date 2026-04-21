const CLICKY_BLUE = "#3380FF";

export function drawTriangle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rotation: number,
  scale: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);

  // Blue triangle cursor (macOS Clicky style)
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(8, 10);
  ctx.lineTo(-8, 10);
  ctx.closePath();

  ctx.fillStyle = CLICKY_BLUE;
  ctx.shadowColor = CLICKY_BLUE;
  ctx.shadowBlur = 12;
  ctx.fill();

  ctx.restore();
}

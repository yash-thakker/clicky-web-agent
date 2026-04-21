interface FlightParams {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function computeBezierPoint(
  params: FlightParams,
  t: number
): { x: number; y: number; rotation: number } {
  const { startX, startY, endX, endY } = params;

  // Control point: midpoint with upward arc
  const midX = (startX + endX) / 2;
  const dist = Math.hypot(endX - startX, endY - startY);
  const midY = (startY + endY) / 2 - dist / 3;

  // Quadratic bezier
  const oneMinusT = 1 - t;
  const x =
    oneMinusT * oneMinusT * startX +
    2 * oneMinusT * t * midX +
    t * t * endX;
  const y =
    oneMinusT * oneMinusT * startY +
    2 * oneMinusT * t * midY +
    t * t * endY;

  // Tangent for rotation
  const dx = 2 * oneMinusT * (midX - startX) + 2 * t * (endX - midX);
  const dy = 2 * oneMinusT * (midY - startY) + 2 * t * (endY - midY);
  const rotation = Math.atan2(dy, dx);

  return { x, y, rotation };
}

export function computeFlightDuration(params: FlightParams): number {
  const dist = Math.hypot(
    params.endX - params.startX,
    params.endY - params.startY
  );
  return Math.min(1.4, Math.max(0.6, dist / 800));
}

/** Smoothstep easing: 3t^2 - 2t^3 */
export function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export interface PointData {
  x: number;
  y: number;
  label: string;
}

const POINT_REGEX = /\[POINT:(\d+),(\d+):([^\]]+)\]/;

export function parsePoint(text: string): PointData | null {
  const match = text.match(POINT_REGEX);
  if (!match) return null;
  return {
    x: parseInt(match[1], 10),
    y: parseInt(match[2], 10),
    label: match[3],
  };
}

export function stripPointTag(text: string): string {
  return text.replace(/\[POINT:[^\]]*\]/, "").trim();
}

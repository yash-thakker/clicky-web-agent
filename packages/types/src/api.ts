/** POST /api/widget/chat request body */
export interface ChatRequest {
  transcript: string;
  screenshot: string; // base64 JPEG
  session_id: string;
  conversation_id: string | null;
  page_url: string;
}

/** SSE event from /api/widget/chat */
export interface ChatEvent {
  type: "text" | "point" | "done" | "error";
  /** Partial text chunk (type=text) or full error message (type=error) */
  data?: string;
  /** Parsed point data (type=point) */
  point?: PointData;
  /** Conversation ID (type=done) */
  conversation_id?: string;
}

/** POST /api/widget/tts request body */
export interface TTSRequest {
  text: string;
}

/** GET /api/widget/token response */
export interface TokenResponse {
  token: string;
}

/** Parsed [POINT:x,y:label] data */
export interface PointData {
  x: number;
  y: number;
  label: string;
}

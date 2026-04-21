export interface ChatRequest {
  transcript: string;
  screenshot: string;
  session_id: string;
  conversation_id: string | null;
  page_url: string;
}

export interface SSEEvent {
  type: string;
  data: string;
}

export async function* parseSSE(
  response: Response
): AsyncGenerator<SSEEvent> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    let eventType = "message";
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        yield { type: eventType, data: line.slice(5).trim() };
        eventType = "message";
      }
    }
  }
}

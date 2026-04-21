import type { STTProvider, STTSession } from "./stt-provider";

export class AssemblyAISTT implements STTProvider {
  private apiBase: string;
  private embedKey: string;

  constructor(apiBase: string, embedKey: string) {
    this.apiBase = apiBase;
    this.embedKey = embedKey;
  }

  async getToken(): Promise<string> {
    const res = await fetch(`${this.apiBase}/api/widget/token`, {
      method: "POST",
      headers: { "x-embed-key": this.embedKey },
    });
    const data = await res.json();
    return data.token;
  }

  createSession(
    onTranscript: (text: string, isFinal: boolean) => void
  ): STTSession {
    // TODO: Implement WebSocket connection to AssemblyAI
    return {
      sendAudio: () => {},
      requestFinalTranscript: () => {},
      close: () => {},
    };
  }
}

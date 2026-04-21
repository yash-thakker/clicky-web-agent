export interface STTSession {
  sendAudio(pcm16: ArrayBuffer): void;
  requestFinalTranscript(): void;
  close(): void;
}

export interface STTProvider {
  getToken(): Promise<string>;
  createSession(
    onTranscript: (text: string, isFinal: boolean) => void
  ): STTSession;
}

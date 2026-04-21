import type { TTSProvider } from "./tts-provider";

export class ElevenLabsTTS implements TTSProvider {
  private apiBase: string;
  private embedKey: string;

  constructor(apiBase: string, embedKey: string) {
    this.apiBase = apiBase;
    this.embedKey = embedKey;
  }

  async speak(text: string): Promise<HTMLAudioElement> {
    const res = await fetch(`${this.apiBase}/api/widget/tts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-embed-key": this.embedKey,
      },
      body: JSON.stringify({ text }),
    });

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.addEventListener("ended", () => URL.revokeObjectURL(url));
    return audio;
  }
}

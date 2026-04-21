import type { ChatRequest } from "./sse-parser";

export class ApiClient {
  private baseUrl: string;
  private embedKey: string;

  constructor(baseUrl: string, embedKey: string) {
    this.baseUrl = baseUrl;
    this.embedKey = embedKey;
  }

  async chat(body: ChatRequest): Promise<Response> {
    return fetch(`${this.baseUrl}/api/widget/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-embed-key": this.embedKey,
      },
      body: JSON.stringify(body),
    });
  }
}

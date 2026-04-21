import { createPanel } from "./ui/panel";
import { injectStyles } from "./ui/styles";

export type WidgetState =
  | "collapsed"
  | "open"
  | "recording"
  | "processing"
  | "responding";

export class Widget {
  private shadow: ShadowRoot;
  private embedKey: string;
  private state: WidgetState = "collapsed";
  private sessionId: string;
  private conversationId: string | null = null;

  constructor(shadow: ShadowRoot, embedKey: string) {
    this.shadow = shadow;
    this.embedKey = embedKey;
    this.sessionId = this.getOrCreateSessionId();
  }

  init() {
    injectStyles(this.shadow);
    this.renderCollapsed();
    this.bindKeyboardShortcut();
  }

  private getOrCreateSessionId(): string {
    const key = "clicky_session_id";
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  }

  private renderCollapsed() {
    const btn = document.createElement("button");
    btn.className = "clicky-fab";
    btn.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
    btn.style.pointerEvents = "auto";
    btn.addEventListener("click", () => this.toggle());
    this.shadow.appendChild(btn);
  }

  private toggle() {
    if (this.state === "collapsed") {
      this.state = "open";
      const panel = createPanel({
        onClose: () => {
          this.state = "collapsed";
          panel.remove();
        },
        onSend: (text: string) => {
          // TODO: wire to API client
          console.log("[Clicky] Send:", text);
        },
      });
      panel.style.pointerEvents = "auto";
      this.shadow.appendChild(panel);
    }
  }

  private bindKeyboardShortcut() {
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        this.toggle();
      }
    });
  }
}

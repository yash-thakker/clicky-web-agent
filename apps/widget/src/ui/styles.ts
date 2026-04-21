export function injectStyles(shadow: ShadowRoot) {
  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 14px;
      color: #1a1a1a;
    }

    .clicky-fab {
      position: fixed;
      bottom: 24px;
      right: 24px;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #3380FF;
      color: white;
      border: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(51, 128, 255, 0.4);
      transition: transform 0.2s, box-shadow 0.2s;
    }

    .clicky-fab:hover {
      transform: scale(1.08);
      box-shadow: 0 6px 20px rgba(51, 128, 255, 0.5);
    }

    .clicky-panel {
      position: fixed;
      bottom: 96px;
      right: 24px;
      width: 320px;
      max-height: 520px;
      background: white;
      border-radius: 12px;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.12);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .clicky-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      border-bottom: 1px solid #eee;
      font-weight: 600;
    }

    .clicky-close {
      background: none;
      border: none;
      cursor: pointer;
      color: #666;
      padding: 4px;
      line-height: 1;
      font-size: 18px;
    }

    .clicky-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      min-height: 200px;
    }

    .clicky-message {
      margin-bottom: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      max-width: 85%;
      line-height: 1.4;
    }

    .clicky-message.user {
      background: #3380FF;
      color: white;
      margin-left: auto;
    }

    .clicky-message.assistant {
      background: #f0f0f0;
      color: #1a1a1a;
    }

    .clicky-input-bar {
      display: flex;
      gap: 8px;
      padding: 12px 16px;
      border-top: 1px solid #eee;
    }

    .clicky-input {
      flex: 1;
      border: 1px solid #ddd;
      border-radius: 8px;
      padding: 8px 12px;
      font-size: 14px;
      font-family: inherit;
      outline: none;
    }

    .clicky-input:focus {
      border-color: #3380FF;
    }

    .clicky-send {
      background: #3380FF;
      color: white;
      border: none;
      border-radius: 8px;
      padding: 8px 12px;
      cursor: pointer;
      font-size: 14px;
      font-weight: 500;
    }

    .clicky-send:hover {
      background: #2970E6;
    }
  `;
  shadow.appendChild(style);
}

interface PanelOptions {
  onClose: () => void;
  onSend: (text: string) => void;
}

export function createPanel(options: PanelOptions): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "clicky-panel";

  // Header
  const header = document.createElement("div");
  header.className = "clicky-header";
  header.innerHTML = `<span>Support</span>`;

  const closeBtn = document.createElement("button");
  closeBtn.className = "clicky-close";
  closeBtn.textContent = "\u00d7";
  closeBtn.addEventListener("click", options.onClose);
  header.appendChild(closeBtn);

  // Messages area
  const messages = document.createElement("div");
  messages.className = "clicky-messages";

  // Input bar
  const inputBar = document.createElement("div");
  inputBar.className = "clicky-input-bar";

  const input = document.createElement("input");
  input.className = "clicky-input";
  input.type = "text";
  input.placeholder = "Type a message...";

  const sendBtn = document.createElement("button");
  sendBtn.className = "clicky-send";
  sendBtn.textContent = "Send";

  const handleSend = () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    options.onSend(text);
  };

  sendBtn.addEventListener("click", handleSend);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleSend();
  });

  inputBar.appendChild(input);
  inputBar.appendChild(sendBtn);

  panel.appendChild(header);
  panel.appendChild(messages);
  panel.appendChild(inputBar);

  return panel;
}

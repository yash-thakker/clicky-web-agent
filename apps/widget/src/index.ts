import { Widget } from "./widget";

(function () {
  // Find the script tag to read data-key
  const scripts = document.querySelectorAll("script[data-key]");
  const scriptTag = scripts[scripts.length - 1] as HTMLScriptElement | null;
  const embedKey = scriptTag?.getAttribute("data-key");

  if (!embedKey) {
    console.warn("[Clicky] Missing data-key attribute on script tag");
    return;
  }

  // Create shadow DOM container
  const host = document.createElement("div");
  host.id = "clicky-widget-host";
  host.style.cssText =
    "position:fixed;bottom:0;right:0;z-index:2147483646;pointer-events:none;";
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "closed" });

  // Boot the widget
  const widget = new Widget(shadow, embedKey);
  widget.init();
})();

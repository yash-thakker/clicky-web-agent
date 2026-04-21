export function createSpinner(): HTMLElement {
  const spinner = document.createElement("div");
  spinner.className = "clicky-spinner";
  spinner.textContent = "Thinking...";
  return spinner;
}

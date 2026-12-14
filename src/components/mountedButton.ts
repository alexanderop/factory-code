export function control(label: string, run: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "plain";
  button.textContent = label;
  button.onclick = run;

  return button;
}

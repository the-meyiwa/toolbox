// All accounts use automatic routing. Old saved preferences are deliberately ignored.
export function modelSelection() { return null; }
export function mountModelPicker(host) {
  if (host) { host.innerHTML = ''; host.hidden = true; }
  return () => {};
}

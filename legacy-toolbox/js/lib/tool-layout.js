/** Keep the panel for tools whose opening screen is only a file picker.
 * Inspect the rendered entry screen, rather than treating every file-capable
 * editor as an upload tool. Hidden result controls do not count as a workspace.
 */
export function isUploadOnlyEntry(root) {
  if(!root.querySelector('input[type="file"]')) return false;
  const controls=root.querySelectorAll('button,a[href],input:not([type="file"]):not([type="hidden"]),select,textarea,[contenteditable="true"],canvas,[role="tablist"]');
  for(const el of controls) {
    if(el.closest('[hidden],.hidden,[aria-hidden="true"]') || !el.getClientRects().length || el.disabled) continue;
    const style=getComputedStyle(el);
    if(style.display==='none'||style.visibility==='hidden')continue;
    if(el.closest('.fz,.drop-zone,.dropzone,.upload-zone,.upload-area,[data-drop-zone]'))continue;
    if(el.matches('button,a') && /^(?:upload|choose|browse|select|open|import|pick|add)\s+(?:(?:a|an|your|local|multiple|new)\s+)?(?:files?|images?|videos?|audio|documents?|pdfs?|folder)(?:\s|[.…]|$)/i.test(el.textContent.trim()))continue;
    return false;
  }
  return true;
}

// A visible, dismissible update notice; it grants no new data permissions.
const version = '2026-10-14';
export function installPolicyNotice() {
  const key = `toolbox.policy-notice:${version}`;
  try { if (localStorage.getItem(key)) return; } catch { /* show the disclosure without storage */ }
  const host = document.querySelector('.home-search-wrap')?.parentElement || document.querySelector('#page-home .lp-hero');
  if (!host) return;
  const notice = document.createElement('aside'); notice.className = 'policy-notice'; notice.setAttribute('aria-label', 'Policy update');
  notice.innerHTML = '<p>Updated for online Files, Assistant tasks and Books Library. <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="/terms.html" target="_blank" rel="noopener">Terms</a></p><button type="button" aria-label="Dismiss policy update">×</button>';
  notice.querySelector('button').onclick = () => { try { localStorage.setItem(key, 'seen'); } catch {} notice.remove(); };
  host.appendChild(notice);
}

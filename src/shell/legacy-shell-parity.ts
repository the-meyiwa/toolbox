/* Shell-level features carried over from Toolbox main's app.js.
   Each legacy module is self-contained (own DOM, own listeners) and is
   installed once on shell mount. */
import '../../legacy-toolbox/css/app-update.css';
import '../../legacy-toolbox/css/glass-contrast.css';
import '../../legacy-toolbox/css/quickstart.css';
import '../../legacy-toolbox/css/quickstart-scenes.css';

let installed = false;

export function installLegacyShellParity(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  void import('../../legacy-toolbox/js/lib/app-update.js')
    .then((m) => m.installAppUpdate())
    .catch(() => {});
  void import('../../legacy-toolbox/js/lib/glass-contrast.js')
    .then((m) => m.installGlassContrast())
    .catch(() => {});
  void import('../../legacy-toolbox/js/lib/music/popup.js')
    .then((m) => m.installMusicShortcut())
    .catch(() => {});
      void import('../../legacy-toolbox/js/lib/quickstart/guide.js')
        .then((m) => {
          m.installQuickStart();
          // Mirror main's boot call, but keep automated tests free of the launch modal.
          if (import.meta.env.MODE !== 'test') m.showQuickStartAtLaunch();
        })
        .catch(() => {});
}

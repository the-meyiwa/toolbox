/* ============================================================
   TOOLBOX — Profile Pictures & Avatar Registry
   Provides avatar definitions, default minimal silhouette placeholder,
   and reactive avatar rendering across settings, header, and Spaces.
   ============================================================ */

import { getSupporterState } from './supporter.js';
import { getCurrentUser } from './supabase.js';

export const PROFILE_PICTURES = [
  {
    id: 'default',
    name: 'Minimal Silhouette',
    src: null,
    story: 'The enigmatic ghost in the machine. No face, no identity, just pure incognito capability. Perfect for when you want your code to do all the talking.'
  },
  {
    id: 'Lara.jpg',
    name: 'Lara Croft',
    src: '/profile-pictures/Lara.jpg',
    story: 'Tomb-raiding archaeologist with dual pistols and an appetite for ancient traps. Debugs legacy codebases by dodging rolling boulders and swinging across chasms.'
  },
  {
    id: 'Tanya.jpg',
    name: 'Tanya',
    src: '/profile-pictures/Tanya.jpg',
    story: 'Deadly Edenian turncoat with explosive agility and zero loyalty to buggy systems. She never came here to negotiate—only to deliver a flawless victory.'
  },
  {
    id: 'adalovelace.jpg',
    name: 'Ada Lovelace',
    src: '/profile-pictures/adalovelace.jpg',
    story: "The world's very first computer programmer. Saw the poetry in analytical engines two centuries ahead of everyone else. Mother of all modern software."
  },
  {
    id: 'beethoven.jpg',
    name: 'Beethoven',
    src: '/profile-pictures/beethoven.jpg',
    story: 'Composed the 9th Symphony while stone-deaf. If Ludwig could orchestrate transcendent symphonies without audio feedback, you can definitely fix this deployment.'
  },
  {
    id: 'burnaboy.jpg',
    name: 'Burna Boy',
    src: '/profile-pictures/burnaboy.jpg',
    story: 'The African Giant. Grammy-winning Afrofusion royalty, twice as tall, and utterly unapologetic. For when your code commands stadium-filling reverence.'
  },
  {
    id: 'cr7.jpg',
    name: 'Cristiano Ronaldo',
    src: '/profile-pictures/cr7.jpg',
    story: 'SIUUU! Five Ballon d\'Ors, endless gym reps, and an obsessive hatred of losing. Calm down—the clutch pull request is hitting the top corner in the 90th minute.'
  },
  {
    id: 'davido.jpg',
    name: 'Davido',
    src: '/profile-pictures/davido.jpg',
    story: 'O.B.O. Timeless chart-topper, billionaire energy, and boundless generosity. We rise by lifting others—and by shipping zero-defect releases before deadline.'
  },
  {
    id: 'donald.jpg',
    name: 'Donald',
    src: '/profile-pictures/donald.jpg',
    story: 'The art of the deal. Huge commits, tremendous performance, believe me. Nobody builds better interfaces than this—everybody agrees, it\'s incredible.'
  },
  {
    id: 'elon.jpg',
    name: 'Elon Musk',
    src: '/profile-pictures/elon.jpg',
    story: 'Electric hypercars, reusable rockets, neural links, and late-night memes. Why solve terrestrial bugs when we could introduce brand-new ones on Mars?'
  },
  {
    id: 'ezio.jpg',
    name: 'Ezio Auditore',
    src: '/profile-pictures/ezio.jpg',
    story: 'Master Assassin of Renaissance Florence. Silent blade, rooftop parkour, and a personal vendetta against memory leaks. Requiescat in pace, bugs.'
  },
  {
    id: 'khabylame.jpg',
    name: 'Khaby Lame',
    src: '/profile-pictures/khabylame.jpg',
    story: 'Points silently with both palms open. Why write a 500-line convoluted microservice when a 2-line standard function does the exact same thing without drama?'
  },
  {
    id: 'kratos.jpg',
    name: 'Kratos',
    src: '/profile-pictures/kratos.jpg',
    story: 'The Ghost of Sparta. Demolished the entire Greek pantheon and restructured Scandinavia. One word: "Boy." You do not argue with his architectural decisions.'
  },
  {
    id: 'messi.jpg',
    name: 'Lionel Messi',
    src: '/profile-pictures/messi.jpg',
    story: 'La Pulga. 8 Ballon d\'Ors, World Cup legend, defying the laws of physics with effortless grace. Makes insurmountable coding problems look like child\'s play.'
  },
  {
    id: 'miakhalifa.jpg',
    name: 'Mia Khalifa',
    src: '/profile-pictures/miakhalifa.jpg',
    story: 'Cultural icon, internet royalty, and spectacles enthusiast. Always commands 100% of the room\'s attention, regardless of what\'s in the commit logs.'
  },
  {
    id: 'mrbeast.jpg',
    name: 'MrBeast',
    src: '/profile-pictures/mrbeast.jpg',
    story: '"I just trapped 100 developers in a single Docker container, and whoever fixes this concurrency race condition first wins a private island!" Extreme energy.'
  },
  {
    id: 'scorpion.jpg',
    name: 'Scorpion',
    src: '/profile-pictures/scorpion.jpg',
    story: '"GET OVER HERE!" Netherrealm ninja, hellfire master, and kunai spear marksman. Never lets an errant background task escape execution.'
  },
  {
    id: 'tinubu.jpg',
    name: 'Tinubu',
    src: '/profile-pictures/tinubu.jpg',
    story: 'The Jagaban of Borgu. Emilokan. Grandmaster of political strategy and economic recalibration. Whether the market fluctuates or not, the structure remains intact.'
  },
  {
    id: 'triborg.jpg',
    name: 'Triborg',
    src: '/profile-pictures/triborg.jpg',
    story: 'Cyber Lin Kuei lethal prototype combining Sektor, Cyrax, Smoke, and Cyber Sub-Zero. Maximum automation, zero organic fatigue, infinite uptime.'
  },
  {
    id: 'v.jpg',
    name: 'V',
    src: '/profile-pictures/v.jpg',
    story: 'Night City mercenary surviving with a legendary rockerboy in their head. Wake up, samurai—we\'ve got an entire production codebase to burn.'
  },
  {
    id: 'amelie(fitgirl).jpg',
    name: 'Amélie',
    src: '/profile-pictures/amelie(fitgirl).jpg',
    story: 'Whimsical Parisian soul with an imaginative spirit and a knack for orchestrating quiet magic across the everyday world.'
  },
  {
    id: 'billybutcher.jpg',
    name: 'Billy Butcher',
    src: '/profile-pictures/billybutcher.jpg',
    story: 'Diabolical. A trenchcoat-wearing anti-supe vigilante who treats bloated npm dependencies and memory leaks like rogue Vought experiments that need putting down.'
  },
  {
    id: 'colsanders.jpg',
    name: 'Colonel Sanders',
    src: '/profile-pictures/colsanders.jpg',
    story: 'White suit, black string tie, and 11 herbs and spices locked in an impenetrable cryptographic safe. Proves that consistent recipe execution scales to 150 countries.'
  },
  {
    id: 'drlisasu.jpg',
    name: 'Dr. Lisa Su',
    src: '/profile-pictures/drlisasu.jpg',
    story: 'Semiconductor visionary and engineering titan. Engineered the chiplet revolution, turning silicon architecture into high-performance multi-threaded dominance.'
  },
  {
    id: 'homelander.jpg',
    name: 'Homelander',
    src: '/profile-pictures/homelander.jpg',
    story: 'Laser eyes, red-white-and-blue cape, and a glass of milk. Convinced he is the real hero and can merge directly into production main whenever he feels like it.'
  },
  {
    id: 'jensen.jpg',
    name: 'Jensen Huang',
    src: '/profile-pictures/jensen.jpg',
    story: 'Perennial leather jacket, accelerated computing prophet, and trillion-dollar silicon architect. "The more you buy, the more you save." Your GPU fan is already spinning.'
  },
  {
    id: 'lebron.jpg',
    name: 'LeBron James',
    src: '/profile-pictures/lebron.jpg',
    story: 'The King. Four championships, all-time scoring crown, and generational athletic durability. Entering his 22nd season without missing a single pull request.'
  },
  {
    id: 'monalisa.jpg',
    name: 'Mona Lisa',
    src: '/profile-pictures/monalisa.jpg',
    story: 'Leonardo da Vinci\'s timeless Renaissance masterpiece. Sitting behind bulletproof Louvre glass with an enigmatic half-smile, silently judging your variable naming.'
  },
  {
    id: 'silverhand.jpg',
    name: 'Johnny Silverhand',
    src: '/profile-pictures/silverhand.jpg',
    story: 'Cybernetic silver forearm, aviator shades, and pure anti-corpo attitude. "Wake up, samurai—we\'ve got an entire legacy infrastructure stack to burn to the ground."'
  },
  {
    id: 'tiabillinger.jpg',
    name: 'Bonnie Blue',
    src: '/profile-pictures/tiabillinger.jpg',
    story: 'Bold, unapologetic, and unforgettable. High-voltage energy and magnetic screen presence that commands any room without asking for permission.'
  },
  {
    id: 'timcook.jpg',
    name: 'Tim Cook',
    src: '/profile-pictures/timcook.jpg',
    story: 'Master of global logistics, quiet discipline, and the iconic "Good morning!" Ships two billion active devices with clockwork precision and seamless ecosystem lock-in.'
  }
];

export function getProfilePictureSrc(id) {
  if (!id || id === 'default') return null;
  const found = PROFILE_PICTURES.find(p => p.id === id);
  const src = found?.src;
  if (!src) return null;
  // Presets are shown at avatar sizes, so they are served as small WebP files (a few KB each)
  // rather than the ~1 MB originals.
  const m = /^\/profile-pictures\/([^/]+)\.(?:jpe?g|png)$/i.exec(src);
  return m ? `/profile-pictures/small/${m[1]}.webp` : src;
}

let warmed = false;
/** Fetch every preset in the background once, so the avatar gallery opens with them ready. */
export function warmProfilePictures() {
  if (warmed || typeof Image === 'undefined') return;
  warmed = true;
  const go = () => PROFILE_PICTURES.forEach(p => { const src = getProfilePictureSrc(p.id); if (src) { const img = new Image(); img.decoding = 'async'; img.src = src; } });
  (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(go);
}

/**
 * The one rule for which picture a person shows, used everywhere an avatar
 * appears: a chosen preset or an owner-assigned avatar, else the minimal
 * silhouette. Accepts app users, profile rows (snake_case) and
 * Messages rows (other_*), so every surface resolves the same picture.
 */
export function avatarSrcOf(p) {
  if (!p) return null;
  if (typeof p === 'string') return getProfilePictureSrc(p);
  const preset = p.profilePicture || p.profile_picture || p.other_profile_picture || p.user_metadata?.profile_picture;
  if (preset?.startsWith('assigned:')) return p.avatarUrl || p.avatar_url || p.other_avatar_url || p.user_metadata?.avatar_url || null;
  if (preset && preset !== 'default') return getProfilePictureSrc(preset);
  return null;
}

export function getUserAvatarHtml(userOrId, size = 32, className = '') {
  const avatar = renderAvatar(userOrId, size, className);
  if (!userOrId?.id || userOrId.id !== getCurrentUser()?.id) return avatar;
  const state = getSupporterState();
  const style = state.supporter && ['etched','halo','orbit'].includes(state.profileStyle) ? state.profileStyle : 'classic';
  const id = String(userOrId.id).replace(/[^a-zA-Z0-9_-]/g, '');
  return `<span class="supporter-avatar" data-self-avatar="${size}" data-avatar-class="${String(className).replace(/"/g, '')}" data-supporter-account="${id}" data-supporter-style="${style}">${avatar}${state.supporter ? '<span class="supporter-avatar-badge" title="Toolbox Supporter" aria-label="Toolbox Supporter">S</span>' : ''}</span>`;
}

function renderAvatar(userOrId, size = 32, className = '') {
  const src = avatarSrcOf(userOrId);
  const iconSize = Math.max(14, Math.round(size * 0.55));

  if (src) {
    return `
      <img src="${String(src).replace(/"/g, '&quot;')}" alt="Profile Picture" referrerpolicy="no-referrer" class="${className}" style="width:${size}px; height:${size}px; border-radius:50%; object-fit:cover; border:1px solid var(--border); display:inline-block; vertical-align:middle; background:var(--bg-subtle);" onerror="this.style.display='none'; this.nextElementSibling ? this.nextElementSibling.style.display='flex' : null;" />
      <div style="display:none; width:${size}px; height:${size}px; border-radius:50%; background:var(--bg-subtle); border:1px solid var(--border); align-items:center; justify-content:center; color:var(--text);">
        <svg viewBox="0 0 24 24" width="${iconSize}" height="${iconSize}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
          <circle cx="12" cy="7" r="4"></circle>
        </svg>
      </div>
    `;
  }

  return `
    <div class="${className}" style="width:${size}px; height:${size}px; border-radius:50%; background:var(--bg-subtle); border:1px solid var(--border); display:inline-flex; align-items:center; justify-content:center; color:var(--text); vertical-align:middle;">
      <svg viewBox="0 0 24 24" width="${iconSize}" height="${iconSize}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
        <circle cx="12" cy="7" r="4"></circle>
      </svg>
    </div>
  `;
}

/* Every avatar of the signed-in user on screen follows profile changes,
   whichever device or screen made them. */
if (typeof window !== 'undefined' && !window.__toolboxAvatarSync) {
  window.__toolboxAvatarSync = true;
  window.addEventListener('toolbox:authchange', () => {
    const me = getCurrentUser();
    for (const el of document.querySelectorAll('[data-self-avatar]')) {
      if (!me || el.dataset.supporterAccount !== String(me.id).replace(/[^a-zA-Z0-9_-]/g, '')) continue;
      const badge = el.querySelector('.supporter-avatar-badge');
      el.innerHTML = renderAvatar(me, Number(el.dataset.selfAvatar) || 32, el.dataset.avatarClass || '');
      if (badge) el.appendChild(badge);
    }
  });
}

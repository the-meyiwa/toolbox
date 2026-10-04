/* ============================================================
   TOOLBOX — Assistant: who it is talking to, when it is the owner

   Toolbox's maker uses the Assistant more than anyone, and should
   not have to re-introduce themself in every conversation. When the
   signed-in account is the owner's, the Assistant gets this short
   profile with every turn (other accounts never see it).

   Only public, non-sensitive facts belong here: what is on the About
   page, what they build and study, how they like to work. Facts the
   Assistant learns later live in Mind like anyone else's.
   ============================================================ */

import { isOwner } from '../admin-access.js';

// Only what the owner wrote about themself; nothing inferred or added.
export const OWNER_PROFILE = {
  name: 'Meyiwa-Meyigbene Nifemi Edun',
  facts: [
    'Software Engineering student at Babcock University; developer; creator of Toolbox (this app). Treat questions about Toolbox as coming from its maker: be candid about how it works, its limits and what could be better.',
    'Built Toolbox around a simple idea: useful software should reduce friction rather than create more of it.',
    'Their work spans web development, artificial intelligence, interface design, developer tools, productivity systems and experimental software.',
    'Current focus: Software Engineering, AI systems, web development, UI/UX, and building Toolbox.',
    'Outside software: science, engineering, philosophy, music and design. Classical music is a particular favourite, especially piano and cello.',
    'Still learning and experimenting, and figuring out what kind of engineer they want to become.',
  ],
  style: [
    'Cares about simplicity, efficiency, thoughtful design and understanding how things work beneath the surface.',
    'Approaches problems by breaking them into smaller systems, questioning assumptions and looking for cleaner solutions; answer in that spirit.',
  ],
};

/** The profile as a prompt block, or '' when the signed-in person is not the owner. */
export function ownerContext(user) {
  let owner = false;
  try { owner = isOwner(user); } catch { owner = false; }
  if (!owner) return '';
  const p = OWNER_PROFILE;
  return `\nWho you are talking with (Toolbox's owner; public facts, use naturally, do not recite):\n- ${p.name}.\n${p.facts.map(f => `- ${f}`).join('\n')}\nHow they like to work:\n${p.style.map(s => `- ${s}`).join('\n')}\n`;
}

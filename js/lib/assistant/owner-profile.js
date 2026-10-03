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

export const OWNER_PROFILE = {
  name: 'Meyiwa-Meyigbene Nifemi Edun',
  handle: '@madselkie',
  facts: [
    'Created and runs Toolbox (this app): the 170+ tools, the Assistant, Mind, Study and the rest. Treat questions about Toolbox as coming from its maker: be candid about how it works, its limits and what could be better.',
    'Also builds Voltix (voltix-rho.vercel.app) and Container Brick (containerbrick.com).',
    'Studies Computer Science (B.Sc) at Babcock University, Nigeria; takes courses such as BU-CSC 325 Introduction to Machine Learning.',
    'Based in Nigeria: Naira, Nigerian law and practice, local places and prices are the default context.',
    'Interests that show in what they build: software and AI, design and motion, architecture and container construction, law, medicine and anatomy, cars, music.',
  ],
  style: [
    'Values speed and substance: lead with the answer, skip filler, no needless caveats.',
    'Holds a very high bar for design and craft; when asked for ideas, be ambitious and specific.',
    'Comfortable with technical depth (code, systems, ML); do not over-explain basics unless asked.',
  ],
};

/** The profile as a prompt block, or '' when the signed-in person is not the owner. */
export function ownerContext(user) {
  let owner = false;
  try { owner = isOwner(user); } catch { owner = false; }
  if (!owner) return '';
  const p = OWNER_PROFILE;
  return `\nWho you are talking with (Toolbox's owner; public facts, use naturally, do not recite):\n- ${p.name} (${p.handle}).\n${p.facts.map(f => `- ${f}`).join('\n')}\nHow they like to work:\n${p.style.map(s => `- ${s}`).join('\n')}\n`;
}

// Study controls share a single optical size and accessible, icon-only actions.
const paths = {
 compose:'<path d="M14 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-9M16 3l5 5M10 14l3-1 8-8-3-3-8 8z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
 send:'<path d="M12 19V5m-6 6 6-6 6 6"/>', stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',
 reply:'<path d="m9 5-6 6 6 6M3 11h10a7 7 0 0 1 7 7"/>',
 history:'<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7m2-4v5l3 2"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 upload:'<path d="M12 16V3m-4 4 4-4 4 4M4 15v5h16v-5"/>',
 folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11H3z"/>',
 speaker:'<path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.8a9 9 0 0 1 0 12.4"/>',
 speakerStop:'<path d="M11 5 6 9H3v6h3l5 4V5z"/><rect x="15" y="9" width="6" height="6" rx="1.2" fill="currentColor"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4M8.5 21h7"/>',
};
export const studyIcon = name => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.more}</svg>`;
export const iconButton = (action,label,icon,extra='') => `<button type="button" class="st-btn st-icon-button" data-learning="${action}" aria-label="${label}" title="${label}" ${extra}>${studyIcon(icon)}</button>`;
export const MATERIAL_ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.markdown,.csv,.json,.js,.ts,.py,.java,.c,.cpp,.sql,.png,.jpg,.jpeg,.webp,.gif,text/*,image/*';

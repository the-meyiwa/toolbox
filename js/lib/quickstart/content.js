/* ============================================================
   TOOLBOX — Quick start: what it says

   The chapters of the quick start, the worked examples, the
   shortcuts, and toolGuide(tool), which writes a full guide for any
   tool from what the registry knows about it: what it does, how to
   use it step by step, what it is good for, what to ask the
   Assistant, what it works with, and tips. Pure data, so it can be
   tested and the guide stays in step with the catalogue.
   ============================================================ */

import { kindLabel } from '../../registry/kinds.js';

/* ---------------- the quick start ---------------- */

export const CHAPTERS = [
  {
    id: 'welcome', scene: 'welcome', kicker: 'Welcome',
    title: 'Every tool you reach for, in one place',
    lead: 'Toolbox brings focused tools into your browser: for files, PDFs, pictures, writing, numbers, code, music, law, science and everyday life. Many utilities run locally; account features, connected services and AI also use servers.',
    points: [
      ['Private by default', 'Many utilities process files on your device. Online Files, sharing, connected accounts and Assistant tasks use the services and permissions needed for that feature.'],
      ['Works offline', 'Tools marked Offline can work after their required resources are available. Account sync, current information, streaming and AI need a connection.'],
      ['Nothing to install', 'Open a tool, use it, and come back to where you were. Install Toolbox as an app if you like.'],
    ],
  },
  {
    id: 'find', scene: 'find', kicker: 'Find a tool',
    title: 'Say what you want to do',
    lead: 'You do not need to know a tool’s name. Press / anywhere, or use the search on Home, and type what you are trying to do.',
    points: [
      ['Type the job, not the name', '“shrink a pdf”, “count words”, “json to csv”, “split the bill”: Toolbox finds the tool that does it.'],
      ['Browse by category', 'Tools are grouped: Text, Numbers & Calculators, Business & Finance, Developer, Law, Science and more.'],
      ['Your recent tools come first', 'What you used lately is one click away on Home.'],
    ],
  },
  {
    id: 'files', scene: 'files', kicker: 'Files',
    title: 'Your files, all in one place',
    lead: 'Files keeps what you upload and what tools make. Keep files in this browser (Offline Files) or in your account (Online Files), in folders, with tags.',
    points: [
      ['Drop anything in', 'Drag files onto Files, or use Upload. Results from tools can be saved straight here.'],
      ['Double-click to open', 'Every file opens full screen, just as it is: pictures, PDFs, Word, Excel and PowerPoint files, text, audio and video.'],
      ['Right-click for more', 'Rename, move, tag, download, or pick what else to do with it: compress, check, convert…'],
    ],
  },
  {
    id: 'viewer', scene: 'viewer', kicker: 'The viewer',
    title: 'Work right on the file',
    lead: 'The full-screen viewer is where files get worked on. Everything you can do is in the menus at the top (on a phone, under ⋯), and the file’s details sit on the right.',
    points: [
      ['Documents edit in place', 'Open a Word, Excel or PowerPoint file and just start typing: it becomes an edit, and Save writes it back.'],
      ['Picture and PDF tools are built in', 'Compress, convert, resize, crop or remove a watermark; merge, split, crop or protect a PDF. The result appears beside the file, ready to save or download.'],
      ['Step through a folder', '← and → move to the next file, I shows the details, A asks the Assistant about the file.'],
    ],
  },
  {
    id: 'assistant', scene: 'assistant', kicker: 'The Assistant',
    title: 'Ask, from anywhere',
    lead: 'The Assistant knows Toolbox. Ask it a question, hand it a file, or ask it to do something with your tools.',
    points: [
      ['Ctrl + K opens it over any page', 'It sees what you are working on, so you can ask about it directly.'],
      ['Ask about a file without leaving it', 'In the viewer, press Ctrl + K: a small box answers about the file you are looking at.'],
      ['It suggests the full chat for bigger jobs', 'Writing, research, many steps: continue in chat and it gets them done.'],
    ],
  },
  {
    id: 'together', scene: 'together', kicker: 'Tools together',
    title: 'One tool’s result is the next tool’s start',
    lead: 'Results are not stuck where they were made. Every result and every file offers what else can be done with it.',
    points: [
      ['Do more', 'A compressed picture can go into a PDF; a table can become a chart; a recording can be trimmed.'],
      ['Side by side', 'Open a second tool beside the one you are using and pass work between them.'],
      ['Drag between tools', 'Files can be dragged from a result into another tool, or into Files.'],
    ],
  },
  {
    id: 'learn', scene: 'learn', kicker: 'Learning', tool: 'korelearn',
    title: 'Study with KoreLearn',
    lead: 'KoreLearn is our learning platform: courses, practice questions and study plans for school, exams and new skills. It is one search away in Toolbox.',
    points: [
      ['Courses and lessons', 'Work through a subject a lesson at a time, at your own pace.'],
      ['Practice questions', 'Test yourself as you go, with past-paper style questions for exams like WAEC and JAMB.'],
      ['A plan that fits', 'Set the exam date and the time you have; KoreLearn plans what to study each day.'],
      ['Toolbox alongside', 'Keep Calculator, Notes, Word Counter or the Assistant open while you study: Toolbox stays in its tab.'],
    ],
    cta: 'Open KoreLearn', ctaIcon: 'external',
  },
  { id: 'examples', scene: 'examples', kicker: 'Ideas', title: 'Things people do with Toolbox', lead: 'A few everyday jobs, step by step. Pick one to see how, or try it straight away.' },
  { id: 'keys', scene: 'keys', kicker: 'Shortcuts', title: 'Faster with the keyboard', lead: 'Toolbox works with the mouse and the touch screen, and everything common has a key.' },
  {
    id: 'ready', scene: 'ready', kicker: 'You’re set',
    title: 'Open a tool and get going',
    lead: 'This guide is always here: press ? or choose Guide in the header. Inside any tool, ? opens that tool’s own guide.',
  },
];

export const EXAMPLES = [
  { id: 'photo-email', title: 'Send a large photo by email', tool: 'files', tags: ['Pictures'], steps: ['Open Files and drop the photo in.', 'Double-click it to open it full screen.', 'Choose Edit › Compress (on a phone, Compress in the bar at the bottom).', 'Pick the quality; the size before and after is shown as you go.', 'Choose Download, or Save to… to keep it in Files.'] },
  { id: 'pdf-sign', title: 'Put several PDFs into one and sign it', tool: 'files', tags: ['PDF'], steps: ['Select the PDFs in Files (Shift or Ctrl + click).', 'Right-click › PDF tools › Merge.', 'Drag the files into order and Merge.', 'Open the merged PDF and choose Edit PDF › Sign.', 'Save it back to Files or download it.'] },
  { id: 'essay', title: 'Check an essay’s length and reading time', tool: 'word-counter', tags: ['Writing'], steps: ['Open Word Counter.', 'Paste the essay, or open the document from Files.', 'Words, characters, sentences and reading time update as you type.', 'See the words you use most, to tighten it.'] },
  { id: 'vat', title: 'Work out a price with VAT', tool: 'vat-calculator', tags: ['Money'], steps: ['Search “add vat” (press /).', 'Enter the price and the rate, or pick your country.', 'The price with and without tax, and the tax itself, appear as you type.', 'Copy any figure into your invoice or message.'] },
  { id: 'json-csv', title: 'Turn a JSON export into a spreadsheet', tool: 'data-converter', tags: ['Data'], steps: ['Open Data Converter.', 'Paste the JSON, or open the .json file from Files.', 'Choose CSV as the output.', 'Copy it, download it, or open it as a spreadsheet to edit.'] },
  { id: 'word-edit', title: 'Fix a typo in a Word document', tool: 'files', tags: ['Documents'], steps: ['Double-click the .docx in Files.', 'It opens as it is. Click where the typo is and type.', 'The viewer switches to editing on its own.', 'Press Ctrl + S: the file in Files is updated.'] },
  { id: 'ask-file', title: 'Ask what a long document says', tool: 'files', tags: ['Assistant'], steps: ['Open the document in the viewer.', 'Press Ctrl + K, or choose File › Ask Assistant.', 'Ask: “What are the deadlines in this?”', 'For a full summary or a reply letter, choose Continue in chat.'] },
  { id: 'qr', title: 'Make a QR code for your Wi-Fi', tool: 'qr-generator', tags: ['Everyday'], steps: ['Search “qr code”.', 'Choose Wi-Fi and enter the network name and password.', 'Download the QR code, or print it for guests.'] },
  { id: 'music', title: 'Put music on while you work', tool: 'music', tags: ['Music'], steps: ['Open Music and connect YouTube Music or Spotify.', 'Search, or play from your library.', 'Use Add to library to save music, or Remove to take it out. YouTube albums copy into private playlists.', 'Desktop playback lives in the top bar. Settings → Music can switch it to a floating player that snaps to corners; Ctrl + M brings Music back.'] },
  { id: 'study', title: 'Get ready for an exam', tool: 'korelearn', tags: ['Learning'], steps: ['Search “study” or “exam” (press /) and open KoreLearn; it opens in a new tab.', 'Pick your exam or subject and set the date.', 'Follow the daily plan: a lesson, then practice questions.', 'Keep Toolbox open beside it: Calculator for the sums, Notes for what to remember, the Assistant for a quick explanation.'] },
  { id: 'code', title: 'Try out a piece of code', tool: 'code-playground', tags: ['Code'], steps: ['Open Code Playground.', 'Pick the language: Python, JavaScript, Swift, C++, Java and more.', 'Write or paste the code and Run. Output and errors appear underneath.'] },
];

export const SHORTCUTS = [
  ['/', 'Search for a tool from anywhere'],
  ['Ctrl + K', 'Open the Assistant over the page you are on'],
  ['?', 'Open this guide (in a tool: that tool’s guide)'],
  ['Ctrl + M', 'Open Music (a pop-up while something plays)'],
  ['Space', 'Quick Look at the selected file'],
  ['Enter', 'Open the selected file full screen'],
  ['F2', 'Rename the selected file'],
  ['← →', 'In the viewer: previous and next file'],
  ['E', 'In the viewer: start editing the document (or Edit PDF)'],
  ['I', 'In the viewer: show or hide the details'],
  ['Ctrl + S', 'Save the document you are editing'],
  ['Esc', 'Close the viewer, a menu or a pop-up'],
];

/* ---------------- a guide for every tool ---------------- */

const cap = (s = '') => s.charAt(0).toUpperCase() + s.slice(1);
const list = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`);
const kinds = (ks = []) => list(ks.map((k) => kindLabel(k).toLowerCase().replace('pdf document', 'PDF').replace('word document', 'Word document').replace('json', 'JSON').replace('csv', 'CSV').replace('yaml', 'YAML').replace('sql', 'SQL').replace('html', 'HTML').replace('svg', 'SVG')));

/** How a tool in each category is usually used: the middle steps of its guide. */
const CATEGORY_STEPS = {
  text: ['Paste or type your text into the box (or open a text file from Files).', 'Choose the options you want; the result updates as you go.', 'Copy the result, or save it to Files.'],
  developer: ['Paste the input (code, JSON, a token, a URL…) into the box.', 'Pick the mode or options at the top; errors are pointed out where they are.', 'Copy the output, or save it as a file.'],
  reference: ['Search or browse for what you need.', 'Open an entry for the full details.', 'Copy what you need, or ask the Assistant to explain it.'],
  numbers: ['Enter your numbers; the answer appears as you type.', 'Change units or options to see how the result changes.', 'Copy the result, or see the working to check how it was reached.'],
  business: ['Fill in the figures or details the form asks for.', 'The totals and summaries update as you go.', 'Download or save the result (a PDF, a sheet or a summary).'],
  design: ['Pick or paste the colour, shape or image you are working with.', 'Adjust it with the controls; the preview follows.', 'Copy the values or download what you made.'],
  security: ['Enter or paste what you want to check or protect.', 'Choose the strength or method.', 'Copy the result. It is made on your device and is not sent anywhere.'],
  networking: ['Enter the address, range or value.', 'Read the breakdown that appears.', 'Copy any part of it.'],
  modeling: ['Start from a template or a blank workspace.', 'Add and arrange parts; move the view to look around.', 'Save your work to Files or export it.'],
  everyday: ['Fill in what you know.', 'The answer and the details appear straight away.', 'Save, share or copy the result.'],
  law: ['Add the document or case you are working on.', 'Choose what you need from it.', 'Review the result, then save or download it.'],
  music: ['Pick what you want to play, learn or explore.', 'Use the controls to listen, change it or practise.', 'Save what you made, or keep playing while you use other tools.'],
  science: ['Enter the formula, compound or values.', 'Read the result with the steps that led to it.', 'Copy it, or open related details.'],
  media: ['Add the video or audio file (or open it from Files).', 'Set what to change: the part to keep, the speed, the format…', 'Run it, then save the result to Files or download it.'],
  'images-files': ['Add the file (or open it from Files).', 'Choose the options.', 'Save the result to Files or download it.'],
  pdf: ['Add the PDF (or open it from Files).', 'Choose what to do with it.', 'Save the result to Files or download it.'],
  private: ['Open it and follow the prompts.', 'Your work is kept as you go.', 'Come back to it any time.'],
};

/** The animated demo a tool's guide shows: what goes in, the tool, what comes out. */
function demoFor(tool) {
  const accepts = tool.accepts || [];
  const produces = Array.isArray(tool.produces) ? tool.produces : tool.produces ? [tool.produces] : [];
  const input = accepts.length ? kindLabel(accepts[0]) : { text: 'Your text', developer: 'Your input', numbers: 'Your numbers', business: 'Your details', reference: 'A search', everyday: 'What you know', science: 'Your values', design: 'A colour', security: 'Your text', networking: 'An address', modeling: 'A template', music: 'A song', law: 'A case', media: 'A video', private: 'Your notes' }[tool.category] || 'Your input';
  const output = produces.length ? kindLabel(produces[0]) : { numbers: 'The answer', reference: 'The details', networking: 'The breakdown', security: 'The result', text: 'The result', developer: 'The output', business: 'The summary', everyday: 'The answer', science: 'The answer', design: 'The result', music: 'Music', law: 'The result', media: 'The result' }[tool.category] || 'The result';
  return { input, output };
}

/**
 * A complete guide for one tool.
 * @returns {{ id, name, category, summary, demo, steps: string[], goodFor: string[], ask: string[], aka: string[], related: string[], tips: string[], takes: string, makes: string }}
 */
export function toolGuide(tool, { categoryLabel = (c) => c, related = [] } = {}) {
  const accepts = tool.accepts || [];
  const produces = Array.isArray(tool.produces) ? tool.produces : tool.produces ? [tool.produces] : [];
  const intents = (tool.intents || []).filter(Boolean);
  if (tool.external) return externalGuide(tool, { categoryLabel, related, intents });
  const steps = [];
  steps.push(`Open ${tool.name}: search “${intents[0] || tool.name.toLowerCase()}” (press /), or find it under ${categoryLabel(tool.category)}.`);
  if (accepts.length) steps.push(`Got the ${kinds(accepts.slice(0, 3))} in Files already? Right-click it there and choose what to do; ${tool.name} opens with it loaded.`);
  steps.push(...(CATEGORY_STEPS[tool.category] || CATEGORY_STEPS.everyday));
  if (produces.length && !steps.some((s) => /save|download/i.test(s))) steps.push(`Save the ${kinds(produces.slice(0, 2))} to Files or download it.`);
  steps.push('Need something else done with the result? Its menu offers what other tools can do with it.');

  const tips = [];
  if (tool.offline !== false) tips.push('Works offline once it has loaded, and keeps your data on this device.');
  else tips.push('Needs a connection: it looks things up online.');
  if (tool.account || tool.hideSignedOut) tips.push('Needs a Toolbox account: sign in from the top right.');
  if (accepts.length) tips.push(`Drop a ${kinds(accepts.slice(0, 2))} straight onto it to start.`);
  tips.push(`Press ? inside ${tool.name} to come back to this guide; Ctrl + K asks the Assistant about what you are doing.`);

  return {
    id: tool.id,
    name: tool.name,
    category: categoryLabel(tool.category),
    summary: tool.description || '',
    demo: demoFor(tool),
    takes: accepts.length ? cap(kinds(accepts)) : '',
    makes: produces.length ? cap(kinds(produces)) : '',
    steps,
    goodFor: intents.slice(0, 8).map(cap),
    ask: intents.slice(0, 3).map((i) => `“${cap(i)}”`),
    aka: (tool.synonyms || []).filter((s) => s.toLowerCase() !== tool.name.toLowerCase()).slice(0, 6),
    related: related.filter(Boolean),
    tips,
  };
}

/** Guides for services outside Toolbox (KoreLearn): they open in their own tab. */
function externalGuide(tool, { categoryLabel, related, intents }) {
  const host = (() => { try { return new URL(tool.external).hostname.replace(/^www\./, ''); } catch { return 'its website'; } })();
  return {
    id: tool.id,
    name: tool.name,
    category: categoryLabel(tool.category),
    summary: tool.description || '',
    demo: { input: cap(intents[0] || 'Your question'), output: 'Opens in a new tab' },
    takes: '',
    makes: '',
    steps: [
      `Search “${intents[0] || tool.name.toLowerCase()}” (press /), or find ${tool.name} under ${categoryLabel(tool.category)}.`,
      `Open it: ${tool.name} opens on ${host} in a new tab, and Toolbox stays where you left it.`,
      'Sign in or create a free account there to keep your progress.',
      'Pick a course or an exam, then follow the lessons and practice questions.',
      'Switch back to the Toolbox tab whenever you need a calculator, notes or the Assistant.',
    ],
    goodFor: intents.slice(0, 8).map(cap),
    ask: intents.slice(0, 3).map((i) => `“${cap(i)}”`),
    aka: (tool.synonyms || []).slice(0, 6),
    related: related.filter(Boolean),
    tips: [`${tool.name} is a separate service on ${host}; it needs a connection.`, `Press ? in Toolbox any time to come back to this guide.`],
  };
}

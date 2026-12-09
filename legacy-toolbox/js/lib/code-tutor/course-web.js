/* ============================================================
   Code Tutor — Responsive Web Design (HTML and CSS)

   Projects built one step at a time: each step starts from the
   previous step's finished code (its `solution`), so only the first
   step of a section lists a `seed`. Checks run against the drawn
   page: document, window, style(sel, prop), rule(selector), media().
   ============================================================ */

const page = (body, { head = '', title = 'Party Jollof Rice' } = {}) => `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${title}</title>${head}
  </head>
  <body>
${body}
  </body>
</html>
`;

/* ---------- 1. HTML: a recipe page ---------- */

const R = {
  h1: '    <h1>Party Jollof Rice</h1>',
  p: '    <p>Smoky, tomatoey and best cooked for a crowd.</p>',
  img: '    <img src="jollof.jpg" alt="A tray of party jollof rice with fried plantain">',
  h2a: '    <h2>Ingredients</h2>',
  ul: `    <ul>
      <li>3 cups long-grain parboiled rice</li>
      <li>6 plum tomatoes and 3 red bell peppers</li>
      <li>2 scotch bonnet peppers</li>
      <li>1 large onion</li>
      <li>2 tablespoons tomato paste</li>
    </ul>`,
  h2b: '    <h2>Method</h2>',
  ol: `    <ol>
      <li>Blend the tomatoes, peppers and half the onion.</li>
      <li>Fry the tomato paste, then cook the blend down until thick.</li>
      <li>Stir in the rice and stock, cover and steam on low heat.</li>
    </ol>`,
  olStrong: `    <ol>
      <li>Blend the tomatoes, peppers and half the onion.</li>
      <li>Fry the tomato paste, then cook the blend down until <strong>thick</strong>.</li>
      <li>Stir in the rice and stock, cover and steam on low heat.</li>
    </ol>`,
  a: '    <p>Read about the <a href="https://en.wikipedia.org/wiki/Jollof_rice">history of jollof</a>.</p>',
};
const recipe = (...parts) => page(parts.join('\n'));
const indent = (s) => s.split('\n').map(l => `  ${l}`).join('\n');

const recipeSteps = [
  {
    title: 'Your first heading',
    text: `HTML describes the content of a page with **elements**. Most elements have an opening tag like \`<h1>\` and a closing tag like \`</h1>\`, with the content between them.

\`h1\` is the main heading of a page. Inside the \`body\` element, add an \`h1\` element with the text \`Party Jollof Rice\`.`,
    seed: page(''),
    tests: [
      ['There should be an h1 element.', "assert(document.querySelector('h1'), 'Add an h1 element inside the body.')"],
      ['The h1 should say Party Jollof Rice.', "assert(document.querySelector('h1')?.textContent.trim() === 'Party Jollof Rice', 'The h1 text should be exactly Party Jollof Rice.')"],
      ['The h1 should be inside the body.', "assert(document.body.querySelector('h1'), 'Put the h1 between <body> and </body>.')"],
    ],
    hint: 'Write <h1>Party Jollof Rice</h1> on a new line between <body> and </body>.',
    solution: recipe(R.h1),
  },
  {
    title: 'A paragraph',
    text: `Paragraphs use the \`p\` element.

Below your \`h1\`, add a \`p\` element with a sentence that describes the dish.`,
    tests: [
      ['There should be a p element.', "assert(document.querySelector('p'), 'Add a p element.')"],
      ['The paragraph should come after the h1.', "assert(document.querySelector('h1 + p'), 'Place the p directly after the h1.')"],
      ['The paragraph should have some text.', "assert(document.querySelector('p').textContent.trim().length > 5, 'Write a short sentence in the paragraph.')"],
    ],
    hint: 'Under the h1, add <p>Smoky, tomatoey and best cooked for a crowd.</p>',
    solution: recipe(R.h1, R.p),
  },
  {
    title: 'An image with alt text',
    text: `The \`img\` element shows a picture. It has no closing tag. Its \`src\` attribute says where the picture is, and its \`alt\` attribute describes it for people who cannot see it (and shows if it fails to load).

After the paragraph, add an \`img\` with \`src="jollof.jpg"\` and an \`alt\` that describes the photo.`,
    tests: [
      ['There should be an img element.', "assert(document.querySelector('img'), 'Add an img element.')"],
      ['The image src should be jollof.jpg.', "assert(document.querySelector('img')?.getAttribute('src') === 'jollof.jpg', 'Set src=\"jollof.jpg\".')"],
      ['The image should have a meaningful alt text.', "assert((document.querySelector('img')?.getAttribute('alt') || '').trim().length > 8, 'Describe the photo in the alt attribute.')"],
    ],
    hint: '<img src="jollof.jpg" alt="A tray of party jollof rice with fried plantain">',
    solution: recipe(R.h1, R.p, R.img),
  },
  {
    title: 'A second-level heading',
    text: `Headings go from \`h1\` (most important) to \`h6\`. Sections of a page usually use \`h2\`.

After the image, add an \`h2\` with the text \`Ingredients\`.`,
    tests: [
      ['There should be an h2 element.', "assert(document.querySelector('h2'), 'Add an h2 element.')"],
      ['The h2 should say Ingredients.', "assert(document.querySelector('h2')?.textContent.trim() === 'Ingredients', 'The h2 text should be Ingredients.')"],
      ['The h2 should come after the image.', "assert(document.querySelector('img ~ h2'), 'Place the h2 after the img.')"],
    ],
    hint: '<h2>Ingredients</h2>',
    solution: recipe(R.h1, R.p, R.img, R.h2a),
  },
  {
    title: 'An unordered list',
    text: `A list where order does not matter is an **unordered list**, \`ul\`. Each item inside it is an \`li\` (list item).

Under the Ingredients heading, add a \`ul\` with at least four \`li\` items.`,
    tests: [
      ['There should be a ul element after the h2.', "assert(document.querySelector('h2 + ul'), 'Add a ul right after the Ingredients h2.')"],
      ['The list should have at least four items.', "assert(document.querySelectorAll('ul > li').length >= 4, 'Add at least four li elements inside the ul.')"],
      ['Every item should have text.', "assert([...document.querySelectorAll('ul > li')].every(li => li.textContent.trim()), 'Write an ingredient in every li.')"],
    ],
    hint: '<ul>\n  <li>3 cups rice</li>\n  <li>6 tomatoes</li>\n  …\n</ul>',
    solution: recipe(R.h1, R.p, R.img, R.h2a, R.ul),
  },
  {
    title: 'An ordered list',
    text: `When order matters, use an **ordered list**, \`ol\`. The browser numbers its items for you.

Add a second \`h2\` that says \`Method\`, then an \`ol\` with at least three steps.`,
    tests: [
      ['There should be a second h2 that says Method.', "assert([...document.querySelectorAll('h2')].some(h => h.textContent.trim() === 'Method'), 'Add <h2>Method</h2>.')"],
      ['An ol should follow the Method heading.', "assert([...document.querySelectorAll('h2')].find(h => h.textContent.trim() === 'Method')?.nextElementSibling?.tagName === 'OL', 'Put the ol right after the Method heading.')"],
      ['The ol should have at least three items.', "assert(document.querySelectorAll('ol > li').length >= 3, 'Add at least three li elements to the ol.')"],
    ],
    hint: '<h2>Method</h2>\n<ol>\n  <li>Blend…</li>\n  …\n</ol>',
    solution: recipe(R.h1, R.p, R.img, R.h2a, R.ul, R.h2b, R.ol),
  },
  {
    title: 'Strong importance',
    text: `\`strong\` marks words that are important. Browsers show them in bold.

In one of the method steps, wrap a word in a \`strong\` element.`,
    tests: [
      ['There should be a strong element inside the ordered list.', "assert(document.querySelector('ol li strong'), 'Wrap a word inside an li of the ol with <strong>…</strong>.')"],
      ['The strong element should contain text.', "assert(document.querySelector('ol strong')?.textContent.trim(), 'Put a word inside the strong element.')"],
    ],
    hint: 'cook the blend down until <strong>thick</strong>',
    solution: recipe(R.h1, R.p, R.img, R.h2a, R.ul, R.h2b, R.olStrong),
  },
  {
    title: 'A link',
    text: `Links use the anchor element, \`a\`. Its \`href\` attribute is where it goes, and its text is what people click.

At the end of the page, add a paragraph containing a link to \`https://en.wikipedia.org/wiki/Jollof_rice\`.`,
    tests: [
      ['There should be an a element.', "assert(document.querySelector('a'), 'Add an a element.')"],
      ['The link should go to the Wikipedia page.', "assert(document.querySelector('a')?.getAttribute('href') === 'https://en.wikipedia.org/wiki/Jollof_rice', 'Set the href to https://en.wikipedia.org/wiki/Jollof_rice')"],
      ['The link should have text to click.', "assert(document.querySelector('a')?.textContent.trim().length > 2, 'Write some link text between <a> and </a>.')"],
      ['The link should be inside a paragraph.', "assert(document.querySelector('p a'), 'Wrap the link in a p element.')"],
    ],
    hint: '<p>Read about the <a href="https://en.wikipedia.org/wiki/Jollof_rice">history of jollof</a>.</p>',
    solution: recipe(R.h1, R.p, R.img, R.h2a, R.ul, R.h2b, R.olStrong, R.a),
  },
  {
    title: 'Semantic structure',
    text: `Elements like \`main\`, \`header\` and \`footer\` say what part of the page something is. Screen readers and search engines use them.

Wrap everything inside the body in a \`main\` element.`,
    tests: [
      ['There should be a main element.', "assert(document.querySelector('main'), 'Add a main element.')"],
      ['main should contain the h1 and both lists.', "assert(document.querySelector('main h1') && document.querySelector('main ul') && document.querySelector('main ol'), 'Move the heading and lists inside main.')"],
      ['main should be a direct child of body.', "assert(document.querySelector('body > main'), 'main should sit directly inside body.')"],
    ],
    hint: 'Put <main> right after <body> and </main> right before </body>.',
    solution: page(`    <main>\n${indent([R.h1, R.p, R.img, R.h2a, R.ul, R.h2b, R.olStrong, R.a].join('\n'))}\n    </main>`),
  },
  {
    title: 'A footer',
    text: `Finish the page with a \`footer\` after \`main\`. Inside it, add a paragraph with the copyright sign \`©\` and your name.

That completes your first web page.`,
    tests: [
      ['There should be a footer after main.', "assert(document.querySelector('main + footer'), 'Add a footer right after </main>.')"],
      ['The footer should contain a paragraph.', "assert(document.querySelector('footer p'), 'Put a p inside the footer.')"],
      ['The footer should contain ©.', "assert(document.querySelector('footer').textContent.includes('©'), 'Include the © sign (or write &copy;).')"],
    ],
    hint: '<footer>\n  <p>© 2026 Your name</p>\n</footer>',
    solution: page(`    <main>\n${indent([R.h1, R.p, R.img, R.h2a, R.ul, R.h2b, R.olStrong, R.a].join('\n'))}\n    </main>\n    <footer>\n      <p>© 2026 Toolbox Kitchen</p>\n    </footer>`),
  },
];

/* ---------- 2. CSS: a café menu ---------- */

const MENU = `    <div class="menu">
      <h1>Mama Put Café</h1>
      <p class="established">Est. 2026</p>
      <h2>Drinks</h2>
      <article class="item"><p class="flavor">Zobo</p><p class="price">800</p></article>
      <article class="item"><p class="flavor">Chapman</p><p class="price">1500</p></article>
      <article class="item"><p class="flavor">Kunu</p><p class="price">700</p></article>
      <h2>Small chops</h2>
      <article class="item"><p class="flavor">Puff-puff</p><p class="price">500</p></article>
      <article class="item"><p class="flavor">Spring rolls</p><p class="price">1200</p></article>
      <p class="address"><a href="https://maps.example/menu">Find us</a></p>
    </div>`;
const css = (...rules) => page(MENU, { title: 'Mama Put Café', head: `\n    <style>\n${rules.join('\n')}\n    </style>` });
const C = [
  `      body {\n        background-color: #f4ece1;\n      }`,
  `      h1, h2 {\n        text-align: center;\n      }`,
  `      .menu {\n        width: 80%;\n      }`,
  `      .menu {\n        width: 80%;\n        margin-left: auto;\n        margin-right: auto;\n      }`,
  `      body {\n        background-color: #f4ece1;\n        font-family: sans-serif;\n      }`,
  `      .item p {\n        display: inline-block;\n      }`,
  `      .flavor {\n        width: 75%;\n        text-align: left;\n      }\n      .price {\n        width: 25%;\n        text-align: right;\n      }`,
  `      .menu {\n        width: 80%;\n        margin-left: auto;\n        margin-right: auto;\n        background-color: #fffaf3;\n        padding: 20px;\n        border: 2px solid #6b3e26;\n      }`,
  `      h1 {\n        color: #6b3e26;\n      }`,
  `      a {\n        color: #6b3e26;\n      }\n      a:hover {\n        color: #c0622b;\n      }`,
];

const menuSteps = [
  {
    title: 'Selecting the body',
    text: `CSS styles a page with **rules**: a selector, then declarations in braces.

\`\`\`css
p {
  color: green;
}
\`\`\`

The \`style\` element in the head holds this page's CSS. Inside it, write a rule for \`body\` that sets \`background-color\` to \`#f4ece1\`.`,
    seed: css(''),
    tests: [
      ['There should be a rule for body.', "assert(rule('body'), 'Write a body { … } rule inside the style element.')"],
      ['The body background should be #f4ece1.', "assert(style('body', 'background-color') === 'rgb(244, 236, 225)', 'Set background-color: #f4ece1;')"],
    ],
    hint: 'body {\n  background-color: #f4ece1;\n}',
    solution: css(C[0]),
  },
  {
    title: 'Centering headings',
    text: `One rule can style several selectors at once: separate them with commas.

Add a rule for \`h1, h2\` that sets \`text-align\` to \`center\`.`,
    tests: [
      ['The h1 should be centered.', "assert(style('h1', 'text-align') === 'center', 'Set text-align: center; for h1.')"],
      ['The h2 elements should be centered.', "assert(style('h2', 'text-align') === 'center', 'Set text-align: center; for h2 too.')"],
      ['Use one rule with both selectors.', "assert(/h1\\s*,\\s*h2\\s*\\{/.test(__code), 'Write h1, h2 { … } as a single rule.')"],
    ],
    hint: 'h1, h2 {\n  text-align: center;\n}',
    solution: css(C[0], C[1]),
  },
  {
    title: 'Class selectors',
    text: `A class selector starts with a dot and styles every element with that class. The menu's container has \`class="menu"\`.

Add a rule for \`.menu\` that sets its \`width\` to \`80%\`.`,
    tests: [
      ['There should be a .menu rule.', "assert(rule('.menu'), 'Add a .menu { … } rule.')"],
      ['.menu should be 80% wide.', "assert(rule('.menu')?.width === '80%', 'Set width: 80%;')"],
    ],
    hint: '.menu {\n  width: 80%;\n}',
    solution: css(C[0], C[1], C[2]),
  },
  {
    title: 'Centering a block',
    text: `A block narrower than its parent can be centered by giving it automatic margins on both sides.

In the \`.menu\` rule, set \`margin-left\` and \`margin-right\` to \`auto\`.`,
    tests: [
      ['margin-left should be auto.', "assert(rule('.menu')?.marginLeft === 'auto', 'Add margin-left: auto;')"],
      ['margin-right should be auto.', "assert(rule('.menu')?.marginRight === 'auto', 'Add margin-right: auto;')"],
    ],
    hint: 'margin-left: auto;\nmargin-right: auto;',
    solution: css(C[0], C[1], C[3]),
  },
  {
    title: 'Choosing a font',
    text: `\`font-family\` sets the typeface. The generic name \`sans-serif\` picks the system's clean, unadorned font.

In the \`body\` rule, set \`font-family\` to \`sans-serif\`. Every element inherits it.`,
    tests: [
      ['body should use a sans-serif font.', "assert(/sans-serif/.test(style('body', 'font-family')), 'Add font-family: sans-serif; to body.')"],
      ['The paragraphs should inherit it.', "assert(/sans-serif/.test(style('.flavor', 'font-family')), 'Set it on body so everything inherits it.')"],
    ],
    hint: 'body {\n  background-color: #f4ece1;\n  font-family: sans-serif;\n}',
    solution: css(C[4], C[1], C[3]),
  },
  {
    title: 'Inline blocks',
    text: `Each item has two paragraphs, the flavor and the price. Paragraphs are blocks, so they stack. \`display: inline-block\` lets them sit side by side.

Using the descendant selector \`.item p\`, set \`display\` to \`inline-block\`.`,
    tests: [
      ['The paragraphs inside .item should be inline-block.', "assert(style('.item p', 'display') === 'inline-block', 'Write .item p { display: inline-block; }')"],
      ['Use the .item p selector.', "assert(rule('.item p'), 'The selector should be .item p')"],
    ],
    hint: '.item p {\n  display: inline-block;\n}',
    solution: css(C[4], C[1], C[3], C[5]),
  },
  {
    title: 'Widths and alignment',
    text: `Now give the flavor 75% of the row and the price 25%, with the prices lined up on the right.

Add a \`.flavor\` rule with \`width: 75%\` and \`text-align: left\`, and a \`.price\` rule with \`width: 25%\` and \`text-align: right\`.

They may still wrap: \`inline-block\` keeps the space between the tags. Put the two paragraphs on one line in the HTML (they already are) and it fits.`,
    tests: [
      ['.flavor should be 75% wide and left-aligned.', "assert(rule('.flavor')?.width === '75%' && rule('.flavor')?.textAlign === 'left', '.flavor { width: 75%; text-align: left; }')"],
      ['.price should be 25% wide and right-aligned.', "assert(rule('.price')?.width === '25%' && rule('.price')?.textAlign === 'right', '.price { width: 25%; text-align: right; }')"],
    ],
    hint: '.flavor {\n  width: 75%;\n  text-align: left;\n}\n.price {\n  width: 25%;\n  text-align: right;\n}',
    solution: css(C[4], C[1], C[3], C[5], C[6]),
  },
  {
    title: 'Padding and a border',
    text: `Every element is a box: content, then **padding** inside the border, then **margin** outside it.

In \`.menu\`, set \`background-color: #fffaf3\`, \`padding: 20px\` and \`border: 2px solid #6b3e26\`.`,
    tests: [
      ['.menu should have 20px padding.', "assert(style('.menu', 'padding-top') === '20px', 'Add padding: 20px;')"],
      ['.menu should have a 2px solid border.', "assert(style('.menu', 'border-top-width') === '2px' && style('.menu', 'border-top-style') === 'solid', 'Add border: 2px solid #6b3e26;')"],
      ['.menu should have a background colour.', "assert(style('.menu', 'background-color') === 'rgb(255, 250, 243)', 'Add background-color: #fffaf3;')"],
    ],
    hint: 'background-color: #fffaf3;\npadding: 20px;\nborder: 2px solid #6b3e26;',
    solution: css(C[4], C[1], C[7], C[5], C[6]),
  },
  {
    title: 'Colour',
    text: `\`color\` sets the colour of text. Colours can be names, hex codes like \`#6b3e26\`, or \`rgb()\`.

Add an \`h1\` rule (separate from the centered one) that sets \`color\` to \`#6b3e26\`.`,
    tests: [
      ['The h1 should be #6b3e26.', "assert(style('h1', 'color') === 'rgb(107, 62, 38)', 'h1 { color: #6b3e26; }')"],
      ['The h2 should keep its default colour.', "assert(style('h2', 'color') !== 'rgb(107, 62, 38)', 'Only the h1 changes colour.')"],
    ],
    hint: 'h1 {\n  color: #6b3e26;\n}',
    solution: css(C[4], C[1], C[7], C[5], C[6], C[8]),
  },
  {
    title: 'Link states',
    text: `Links have states you can style: \`:hover\` while the pointer is over them, \`:visited\` after a visit, \`:active\` while pressed.

Give \`a\` the colour \`#6b3e26\`, then add an \`a:hover\` rule with the colour \`#c0622b\`.`,
    tests: [
      ['Links should be #6b3e26.', "assert(style('a', 'color') === 'rgb(107, 62, 38)', 'a { color: #6b3e26; }')"],
      ['There should be an a:hover rule with #c0622b.', "assert(rule('a:hover') && /c0622b|192, 98, 43/i.test(rule('a:hover').color), 'a:hover { color: #c0622b; }')"],
    ],
    hint: 'a {\n  color: #6b3e26;\n}\na:hover {\n  color: #c0622b;\n}',
    solution: css(C[4], C[1], C[7], C[5], C[6], C[8], C[9]),
  },
];

/* ---------- 3. Flexbox: a photo gallery ---------- */

const GALLERY = `    <h1>Lagos in pictures</h1>
    <div class="gallery">
      <img src="https://picsum.photos/id/1011/400/300" alt="Lagoon at dusk">
      <img src="https://picsum.photos/id/1015/400/300" alt="River valley">
      <img src="https://picsum.photos/id/1016/400/300" alt="Rocky canyon">
      <img src="https://picsum.photos/id/1018/400/300" alt="Mountain range">
      <img src="https://picsum.photos/id/1019/400/300" alt="Beach at sunrise">
      <img src="https://picsum.photos/id/1022/400/300" alt="Northern lights">
    </div>`;
const gal = (rules) => page(GALLERY, { title: 'Gallery', head: `\n    <style>\n      body {\n        font-family: sans-serif;\n        margin: 0;\n        background: #111;\n        color: #fff;\n      }\n      h1 {\n        text-align: center;\n      }\n${rules}\n    </style>` });
const G = {
  flex: '      .gallery {\n        display: flex;\n      }',
  wrap: '      .gallery {\n        display: flex;\n        flex-wrap: wrap;\n      }',
  center: '      .gallery {\n        display: flex;\n        flex-wrap: wrap;\n        justify-content: center;\n      }',
  gap: '      .gallery {\n        display: flex;\n        flex-wrap: wrap;\n        justify-content: center;\n        gap: 16px;\n        padding: 16px;\n      }',
  img: '      .gallery img {\n        width: 100%;\n        max-width: 350px;\n      }',
  fit: '      .gallery img {\n        width: 100%;\n        max-width: 350px;\n        height: 240px;\n        object-fit: cover;\n      }',
  round: '      .gallery img {\n        width: 100%;\n        max-width: 350px;\n        height: 240px;\n        object-fit: cover;\n        border-radius: 12px;\n      }',
  hover: '      .gallery img {\n        width: 100%;\n        max-width: 350px;\n        height: 240px;\n        object-fit: cover;\n        border-radius: 12px;\n        transition: transform 0.3s ease;\n      }\n      .gallery img:hover {\n        transform: scale(1.04);\n      }',
};
const gallerySteps = [
  {
    title: 'A flex container',
    text: `Flexbox lays out a row (or column) of items. Setting \`display: flex\` on a parent makes its children **flex items**.

Add a \`.gallery\` rule with \`display: flex\`.`,
    seed: gal(''),
    tests: [['.gallery should be a flex container.', "assert(style('.gallery', 'display') === 'flex', '.gallery { display: flex; }')"]],
    hint: '.gallery {\n  display: flex;\n}',
    solution: gal(G.flex),
  },
  {
    title: 'Wrapping',
    text: `By default flex items squeeze onto one line. \`flex-wrap: wrap\` lets them move to the next line when there is no room.

Add \`flex-wrap: wrap\` to \`.gallery\`.`,
    tests: [['.gallery should wrap its items.', "assert(style('.gallery', 'flex-wrap') === 'wrap', 'Add flex-wrap: wrap;')"]],
    hint: 'flex-wrap: wrap;',
    solution: gal(G.wrap),
  },
  {
    title: 'Justify content',
    text: `\`justify-content\` places items along the main axis (the row): \`flex-start\`, \`center\`, \`space-between\`, \`space-around\`…

Center the photos with \`justify-content: center\`.`,
    tests: [['Items should be centered on the row.', "assert(style('.gallery', 'justify-content') === 'center', 'Add justify-content: center;')"]],
    hint: 'justify-content: center;',
    solution: gal(G.center),
  },
  {
    title: 'Gap',
    text: `\`gap\` puts space between flex items without adding margins to them.

Give \`.gallery\` a \`gap\` of \`16px\` and \`padding: 16px\`.`,
    tests: [
      ['The gap should be 16px.', "assert(/16px/.test(style('.gallery', 'row-gap')) && /16px/.test(style('.gallery', 'column-gap')), 'Add gap: 16px;')"],
      ['The padding should be 16px.', "assert(style('.gallery', 'padding-top') === '16px', 'Add padding: 16px;')"],
    ],
    hint: 'gap: 16px;\npadding: 16px;',
    solution: gal(G.gap),
  },
  {
    title: 'Sizing the images',
    text: `Images are drawn at their natural size. Let each one fill its space but never grow beyond 350px.

Add a \`.gallery img\` rule with \`width: 100%\` and \`max-width: 350px\`.`,
    tests: [
      ['The images should have width: 100%.', "assert(rule('.gallery img')?.width === '100%', 'width: 100%;')"],
      ['The images should be at most 350px wide.', "assert(style('.gallery img', 'max-width') === '350px', 'max-width: 350px;')"],
    ],
    hint: '.gallery img {\n  width: 100%;\n  max-width: 350px;\n}',
    solution: gal(`${G.gap}\n${G.img}`),
  },
  {
    title: 'Object fit',
    text: `Photos come in different shapes. Give them all the same height and let \`object-fit: cover\` crop each to fill its box without stretching.

Add \`height: 240px\` and \`object-fit: cover\` to \`.gallery img\`.`,
    tests: [
      ['The images should be 240px tall.', "assert(style('.gallery img', 'height') === '240px', 'height: 240px;')"],
      ['The images should use object-fit: cover.', "assert(style('.gallery img', 'object-fit') === 'cover', 'object-fit: cover;')"],
    ],
    hint: 'height: 240px;\nobject-fit: cover;',
    solution: gal(`${G.gap}\n${G.fit}`),
  },
  {
    title: 'Rounded corners',
    text: `\`border-radius\` rounds an element's corners.

Give the images \`border-radius: 12px\`.`,
    tests: [['The images should have 12px rounded corners.', "assert(style('.gallery img', 'border-top-left-radius') === '12px', 'border-radius: 12px;')"]],
    hint: 'border-radius: 12px;',
    solution: gal(`${G.gap}\n${G.round}`),
  },
  {
    title: 'A hover effect',
    text: `\`transition\` animates a property when it changes, and \`transform: scale()\` grows an element without moving its neighbours.

Add \`transition: transform 0.3s ease\` to the images, and a \`.gallery img:hover\` rule with \`transform: scale(1.04)\`. Hover a photo in the preview.`,
    tests: [
      ['The images should transition their transform.', "assert(/transform/.test(style('.gallery img', 'transition-property')), 'transition: transform 0.3s ease;')"],
      ['There should be a hover rule that scales the image.', "assert(/scale\\(1\\.04\\)/.test(rule('.gallery img:hover')?.transform || ''), '.gallery img:hover { transform: scale(1.04); }')"],
    ],
    hint: '.gallery img:hover {\n  transform: scale(1.04);\n}',
    solution: gal(`${G.gap}\n${G.hover}`),
  },
];

/* ---------- 4. Forms: a sign-up form ---------- */

const FORM_HEAD = { title: 'Join the club', head: '\n    <style>\n      body { font-family: sans-serif; max-width: 520px; margin: 24px auto; padding: 0 16px; }\n      label, legend { display: block; margin-top: 12px; }\n      input:not([type="radio"]):not([type="checkbox"]), select, textarea { width: 100%; padding: 8px; box-sizing: border-box; }\n    </style>' };
const F = {
  name: '        <label for="name">Full name</label>\n        <input id="name" name="name" type="text">',
  email: '        <label for="email">Email</label>\n        <input id="email" name="email" type="email" required>',
  pass: '        <label for="password">Password</label>\n        <input id="password" name="password" type="password" minlength="8" required>',
  level: '        <fieldset>\n          <legend>Your level</legend>\n          <label><input type="radio" name="level" value="beginner" checked> Beginner</label>\n          <label><input type="radio" name="level" value="intermediate"> Intermediate</label>\n        </fieldset>',
  track: '        <label for="track">Track</label>\n        <select id="track" name="track">\n          <option value="web">Web</option>\n          <option value="javascript">JavaScript</option>\n          <option value="python">Python</option>\n        </select>',
  bio: '        <label for="bio">About you</label>\n        <textarea id="bio" name="bio" rows="4"></textarea>',
  terms: '        <label><input type="checkbox" name="terms" required> I agree to the club rules</label>',
  submit: '        <button type="submit">Sign up</button>',
};
const form = (...fields) => page(`    <h1>Join the coding club</h1>\n    <form action="https://example.com/join" method="post">\n${fields.join('\n')}\n    </form>`, FORM_HEAD);
const formSteps = [
  {
    title: 'Labels and inputs',
    text: `Forms collect answers. Each \`input\` needs a \`label\` that says what it is for: the label's \`for\` matches the input's \`id\`, so clicking the label focuses the field and screen readers announce it.

Inside the form, add a label \`Full name\` with \`for="name"\` and a text input with \`id="name"\` and \`name="name"\`.`,
    seed: form(''),
    tests: [
      ['There should be a text input with id name.', "assert(document.querySelector('form input#name[type=\"text\"]'), 'Add <input id=\"name\" name=\"name\" type=\"text\">')"],
      ['A label should point to it.', "assert(document.querySelector('label[for=\"name\"]'), 'Add <label for=\"name\">Full name</label>')"],
      ['The input should have name=\"name\".', "assert(document.querySelector('#name')?.getAttribute('name') === 'name', 'The name attribute is what the server receives.')"],
    ],
    hint: '<label for="name">Full name</label>\n<input id="name" name="name" type="text">',
    solution: form(F.name),
  },
  {
    title: 'Email and validation',
    text: `\`type="email"\` checks the address looks like one and shows the right keyboard on phones. \`required\` stops the form submitting while it is empty.

Add a labelled email input with \`id="email"\`, \`name="email"\` and \`required\`.`,
    tests: [
      ['There should be an email input.', "assert(document.querySelector('input#email[type=\"email\"]'), 'Add <input id=\"email\" type=\"email\" …>')"],
      ['It should be required.', "assert(document.querySelector('#email')?.required, 'Add the required attribute.')"],
      ['It should have a label.', "assert(document.querySelector('label[for=\"email\"]'), 'Add <label for=\"email\">Email</label>')"],
    ],
    hint: '<label for="email">Email</label>\n<input id="email" name="email" type="email" required>',
    solution: form(F.name, F.email),
  },
  {
    title: 'Passwords',
    text: `\`type="password"\` hides what is typed. \`minlength\` sets the shortest allowed answer.

Add a labelled password input (\`id="password"\`) that is required and at least 8 characters long.`,
    tests: [
      ['There should be a password input.', "assert(document.querySelector('input#password[type=\"password\"]'), 'Add a password input with id=\"password\".')"],
      ['It should need at least 8 characters.', "assert(document.querySelector('#password')?.minLength === 8, 'Add minlength=\"8\".')"],
      ['It should be required and labelled.', "assert(document.querySelector('#password')?.required && document.querySelector('label[for=\"password\"]'), 'Add required and a label.')"],
    ],
    hint: '<input id="password" name="password" type="password" minlength="8" required>',
    solution: form(F.name, F.email, F.pass),
  },
  {
    title: 'Radio buttons in a fieldset',
    text: `Radio buttons let you pick one option. Buttons with the same \`name\` form a group. A \`fieldset\` groups related controls and its \`legend\` labels the group.

Add a fieldset with the legend \`Your level\` and two radio buttons named \`level\` (values \`beginner\` and \`intermediate\`). Check the first one.`,
    tests: [
      ['There should be a fieldset with a legend.', "assert(document.querySelector('fieldset > legend'), 'Add <fieldset><legend>Your level</legend>…</fieldset>')"],
      ['There should be two radio buttons named level.', "assert(document.querySelectorAll('fieldset input[type=\"radio\"][name=\"level\"]').length === 2, 'Add two radio inputs with name=\"level\".')"],
      ['One should be checked by default.', "assert(document.querySelector('input[name=\"level\"]:checked'), 'Add checked to the first radio button.')"],
    ],
    hint: '<label><input type="radio" name="level" value="beginner" checked> Beginner</label>',
    solution: form(F.name, F.email, F.pass, F.level),
  },
  {
    title: 'A dropdown',
    text: `\`select\` shows a dropdown; each choice is an \`option\` with a \`value\`.

Add a labelled select with \`id="track"\` and three options: \`web\`, \`javascript\` and \`python\`.`,
    tests: [
      ['There should be a select with id track.', "assert(document.querySelector('select#track'), 'Add <select id=\"track\" name=\"track\">')"],
      ['It should have three options.', "assert(document.querySelectorAll('#track option').length === 3, 'Add three option elements.')"],
      ['The options should have the right values.', "assert([...document.querySelectorAll('#track option')].map(o => o.value).join() === 'web,javascript,python', 'Use the values web, javascript and python.')"],
    ],
    hint: '<select id="track" name="track">\n  <option value="web">Web</option>\n  …\n</select>',
    solution: form(F.name, F.email, F.pass, F.level, F.track),
  },
  {
    title: 'Longer answers',
    text: `\`textarea\` is a box for several lines of text. Its \`rows\` attribute sets its height in lines.

Add a labelled textarea with \`id="bio"\` and \`rows="4"\`.`,
    tests: [
      ['There should be a textarea with id bio.', "assert(document.querySelector('textarea#bio'), 'Add <textarea id=\"bio\" name=\"bio\" rows=\"4\"></textarea>')"],
      ['It should be four rows tall.', "assert(document.querySelector('#bio')?.rows === 4, 'Add rows=\"4\".')"],
      ['It should have a label.', "assert(document.querySelector('label[for=\"bio\"]'), 'Add <label for=\"bio\">About you</label>')"],
    ],
    hint: '<label for="bio">About you</label>\n<textarea id="bio" name="bio" rows="4"></textarea>',
    solution: form(F.name, F.email, F.pass, F.level, F.track, F.bio),
  },
  {
    title: 'A required checkbox',
    text: `A checkbox can be on or off. Putting the input inside its label links them without needing \`for\` and \`id\`.

Add a required checkbox named \`terms\`, inside a label that says \`I agree to the club rules\`.`,
    tests: [
      ['There should be a checkbox named terms.', "assert(document.querySelector('input[type=\"checkbox\"][name=\"terms\"]'), 'Add <input type=\"checkbox\" name=\"terms\" required>')"],
      ['It should be required.', "assert(document.querySelector('input[name=\"terms\"]')?.required, 'Add required.')"],
      ['It should be inside a label.', "assert(document.querySelector('label > input[name=\"terms\"]'), 'Wrap the checkbox in a label.')"],
    ],
    hint: '<label><input type="checkbox" name="terms" required> I agree to the club rules</label>',
    solution: form(F.name, F.email, F.pass, F.level, F.track, F.bio, F.terms),
  },
  {
    title: 'Submitting',
    text: `A \`button\` with \`type="submit"\` sends the form to its \`action\` (after the browser has checked every \`required\` and \`minlength\`).

Finish the form with a submit button that says \`Sign up\`.`,
    tests: [
      ['There should be a submit button.', "assert(document.querySelector('form button[type=\"submit\"]'), 'Add <button type=\"submit\">Sign up</button>')"],
      ['It should say Sign up.', "assert(document.querySelector('button[type=\"submit\"]')?.textContent.trim() === 'Sign up', 'The button text should be Sign up.')"],
      ['It should be the last thing in the form.', "assert(document.querySelector('form')?.lastElementChild?.matches('button'), 'Put the button at the end of the form.')"],
    ],
    hint: '<button type="submit">Sign up</button>',
    solution: form(F.name, F.email, F.pass, F.level, F.track, F.bio, F.terms, F.submit),
  },
];

/* ---------- 5. Responsive design ---------- */

const CARDS = `    <header>
      <h1>Toolbox Academy</h1>
    </header>
    <section class="cards">
      <article class="card"><h2>HTML</h2><p>Structure every page.</p></article>
      <article class="card"><h2>CSS</h2><p>Make it look good.</p></article>
      <article class="card"><h2>JavaScript</h2><p>Make it do things.</p></article>
      <article class="card"><h2>Python</h2><p>Automate the rest.</p></article>
    </section>`;
const BASE_CSS = '      body {\n        font-family: sans-serif;\n        margin: 0;\n        padding: 16px;\n      }\n      .card {\n        background: #eef2ff;\n        border-radius: 12px;\n        padding: 16px;\n      }';
const resp = (head, rules) => page(CARDS, { title: 'Academy', head: `${head}\n    <style>\n${BASE_CSS}${rules ? `\n${rules}` : ''}\n    </style>` });
const VP = '\n    <meta name="viewport" content="width=device-width, initial-scale=1">';
const S = {
  grid: '      .cards {\n        display: grid;\n        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));\n        gap: 16px;\n      }',
  rem: '      html {\n        font-size: 100%;\n      }\n      p {\n        font-size: 1.125rem;\n      }',
  clamp: '      h1 {\n        font-size: clamp(1.75rem, 5vw, 3rem);\n      }',
  mq: '      @media (max-width: 600px) {\n        body {\n          padding: 8px;\n        }\n        .card {\n          padding: 12px;\n        }\n      }',
};
const respSteps = [
  {
    title: 'The viewport meta tag',
    text: `Phones pretend to be wide desktop screens unless the page says otherwise. This tag in the \`head\` tells them to use their real width:

\`\`\`html
<meta name="viewport" content="width=device-width, initial-scale=1">
\`\`\`

Add it to the head.`,
    seed: resp('', ''),
    tests: [
      ['There should be a viewport meta tag.', "assert(document.querySelector('meta[name=\"viewport\"]'), 'Add <meta name=\"viewport\" …> to the head.')"],
      ['It should use the device width.', "assert(/width=device-width/.test(document.querySelector('meta[name=\"viewport\"]')?.content || ''), 'content=\"width=device-width, initial-scale=1\"')"],
    ],
    hint: '<meta name="viewport" content="width=device-width, initial-scale=1">',
    solution: resp(VP, ''),
  },
  {
    title: 'A responsive grid',
    text: `CSS Grid can make as many columns as fit, each at least 200px wide, sharing the rest of the space:

\`\`\`css
grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
\`\`\`

Make \`.cards\` a grid with those columns and a \`gap\` of \`16px\`. Resize the preview to watch it reflow.`,
    tests: [
      ['.cards should be a grid.', "assert(style('.cards', 'display') === 'grid', 'display: grid;')"],
      ['The columns should use repeat(auto-fit, minmax(200px, 1fr)).', "assert(/repeat\\(\\s*auto-fit\\s*,\\s*minmax\\(\\s*200px\\s*,\\s*1fr\\s*\\)\\s*\\)/.test(rule('.cards')?.gridTemplateColumns || ''), 'grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));')"],
      ['The gap should be 16px.', "assert(style('.cards', 'column-gap') === '16px', 'gap: 16px;')"],
    ],
    hint: '.cards {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));\n  gap: 16px;\n}',
    solution: resp(VP, S.grid),
  },
  {
    title: 'Relative units',
    text: `\`rem\` is relative to the root font size, so text scales when someone raises their browser's font size. Pixels do not.

Set \`html { font-size: 100% }\` and make paragraphs \`1.125rem\`.`,
    tests: [
      ['Paragraphs should be 1.125rem.', "assert(rule('p')?.fontSize === '1.125rem', 'p { font-size: 1.125rem; }')"],
      ['The root size should be 100%.', "assert(rule('html')?.fontSize === '100%', 'html { font-size: 100%; }')"],
    ],
    hint: 'html {\n  font-size: 100%;\n}\np {\n  font-size: 1.125rem;\n}',
    solution: resp(VP, `${S.grid}\n${S.rem}`),
  },
  {
    title: 'Fluid type with clamp()',
    text: `\`clamp(min, preferred, max)\` picks the preferred value but never goes outside the limits. With \`vw\` (1% of the viewport width) the heading grows with the screen.

Give \`h1\` the font size \`clamp(1.75rem, 5vw, 3rem)\`.`,
    tests: [['The h1 should use clamp(1.75rem, 5vw, 3rem).', "assert(/clamp\\(\\s*1\\.75rem\\s*,\\s*5vw\\s*,\\s*3rem\\s*\\)/.test(rule('h1')?.fontSize || ''), 'h1 { font-size: clamp(1.75rem, 5vw, 3rem); }')"]],
    hint: 'h1 {\n  font-size: clamp(1.75rem, 5vw, 3rem);\n}',
    solution: resp(VP, `${S.grid}\n${S.rem}\n${S.clamp}`),
  },
  {
    title: 'Media queries',
    text: `A media query applies rules only when a condition is true, such as a narrow screen:

\`\`\`css
@media (max-width: 600px) {
  body { padding: 8px; }
}
\`\`\`

Add that query, and inside it also give \`.card\` a padding of \`12px\`.`,
    tests: [
      ['There should be a max-width: 600px media query.', "assert(media().some(m => /max-width:\\s*600px/.test(m)), '@media (max-width: 600px) { … }')"],
      ['It should change the body padding.', "assert(/@media[^{]*600px[^{]*\\{[\\s\\S]*body\\s*\\{[^}]*padding:\\s*8px/.test(__code), 'Inside the query: body { padding: 8px; }')"],
      ['It should change the card padding.', "assert(/@media[^{]*600px[^{]*\\{[\\s\\S]*\\.card\\s*\\{[^}]*padding:\\s*12px/.test(__code), 'Inside the query: .card { padding: 12px; }')"],
    ],
    hint: '@media (max-width: 600px) {\n  body {\n    padding: 8px;\n  }\n  .card {\n    padding: 12px;\n  }\n}',
    solution: resp(VP, `${S.grid}\n${S.rem}\n${S.clamp}\n${S.mq}`),
  },
];

export const WEB = {
  id: 'web',
  title: 'Responsive Web Design',
  short: 'HTML & CSS',
  lang: 'web',
  file: 'index.html',
  blurb: 'Build real pages with HTML and CSS: a recipe, a café menu, a photo gallery, a sign-up form and a layout that fits every screen.',
  sections: [
    { id: 'recipe', title: 'Learn HTML by building a recipe page', blurb: 'Headings, paragraphs, images, lists, links and page structure.', steps: recipeSteps },
    { id: 'cafe', title: 'Learn CSS by styling a café menu', blurb: 'Selectors, classes, the box model, colour and link states.', steps: menuSteps },
    { id: 'gallery', title: 'Learn Flexbox by building a photo gallery', blurb: 'Flex containers, wrapping, alignment, gaps and hover effects.', steps: gallerySteps },
    { id: 'forms', title: 'Learn forms by building a sign-up form', blurb: 'Labels, input types, validation, radio buttons, selects and submit.', steps: formSteps },
    { id: 'responsive', title: 'Learn responsive design', blurb: 'The viewport, CSS Grid, relative units, fluid type and media queries.', steps: respSteps },
  ],
};

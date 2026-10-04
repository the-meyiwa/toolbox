/* ============================================================
   Code Tutor — JavaScript Algorithms and Data Structures

   Short challenges, each with its own starting code. Checks run in
   the same scope as the learner's code (assert, __code, __logs).
   ============================================================ */

const t = (text, test) => [text, test];

const basics = [
  {
    title: 'Hello, console',
    text: `\`console.log()\` prints a value to the console, which is where you see what your program is doing.

Log the exact text \`Hello, World!\`.`,
    seed: '// Write your code below this line\n',
    tests: [t('You should log Hello, World!', "assert(__logs.some(l => l.text === 'Hello, World!'), 'Call console.log(\"Hello, World!\")')")],
    hint: 'console.log("Hello, World!");',
    solution: 'console.log("Hello, World!");\n',
  },
  {
    title: 'Declaring variables',
    text: `A variable is a named box for a value. Declare one with \`let\` when it may change later.

Declare a variable \`city\` with \`let\` and give it the string \`"Lagos"\`.`,
    seed: '',
    tests: [
      t('city should be "Lagos".', "assert.equal(city, 'Lagos', 'city should hold the string \"Lagos\"')"),
      t('Use let to declare it.', "assert.match(__code, /let\\s+city\\s*=/, 'Declare it with let city = …')"),
    ],
    hint: 'let city = "Lagos";',
    solution: 'let city = "Lagos";\n',
  },
  {
    title: 'Constants',
    text: `Use \`const\` for a value that should never be reassigned. Trying to reassign a \`const\` is an error.

Declare a constant \`year\` with the number \`2026\`.`,
    seed: '',
    tests: [
      t('year should be 2026.', "assert.equal(year, 2026, 'year should be the number 2026 (no quotes)')"),
      t('Use const.', "assert.match(__code, /const\\s+year\\s*=/, 'Declare it with const year = …')"),
    ],
    hint: 'const year = 2026;',
    solution: 'const year = 2026;\n',
  },
  {
    title: 'Arithmetic',
    text: `JavaScript has \`+\`, \`-\`, \`*\`, \`/\`, and \`%\` (the remainder after dividing).

Set \`total\` to 7 multiplied by 6, and \`leftover\` to the remainder of 17 divided by 5.`,
    seed: 'const total = 0;\nconst leftover = 0;\n',
    tests: [
      t('total should be 42.', "assert.equal(total, 42, 'total should be 7 * 6')"),
      t('leftover should be 2.', "assert.equal(leftover, 2, 'leftover should be 17 % 5')"),
      t('Use * and %.', "assert(/7\\s*\\*\\s*6/.test(__code) && /17\\s*%\\s*5/.test(__code), 'Write the operations, not the answers')"),
    ],
    hint: 'const total = 7 * 6;\nconst leftover = 17 % 5;',
    solution: 'const total = 7 * 6;\nconst leftover = 17 % 5;\n',
  },
  {
    title: 'Template literals',
    text: `Backtick strings can include values with \`\${…}\`:

\`\`\`js
const name = "Ada";
const hi = \`Hi, \${name}!\`; // "Hi, Ada!"
\`\`\`

Using a template literal and the \`city\` variable, set \`greeting\` to \`Hello, Lagos!\`.`,
    seed: 'const city = "Lagos";\nconst greeting = "";\n',
    tests: [
      t('greeting should be "Hello, Lagos!".', "assert.equal(greeting, 'Hello, Lagos!')"),
      t('Use a template literal with ${city}.', "assert.match(__code, /`Hello, \\$\\{city\\}!`/, 'Write `Hello, ${city}!`')"),
    ],
    hint: 'const greeting = `Hello, ${city}!`;',
    solution: 'const city = "Lagos";\nconst greeting = `Hello, ${city}!`;\n',
  },
  {
    title: 'Comparisons and booleans',
    text: `Comparisons give \`true\` or \`false\`: \`===\` (equal), \`!==\`, \`<\`, \`>\`, \`<=\`, \`>=\`. Always prefer \`===\`; \`==\` converts types first and can surprise you.

Set \`isAdult\` to whether \`age\` is at least 18, using a comparison.`,
    seed: 'const age = 21;\nconst isAdult = false;\n',
    tests: [
      t('isAdult should be true.', "assert.equal(isAdult, true)"),
      t('Compare age with >=.', "assert.match(__code, /age\\s*>=\\s*18/, 'Write age >= 18')"),
    ],
    hint: 'const isAdult = age >= 18;',
    solution: 'const age = 21;\nconst isAdult = age >= 18;\n',
  },
  {
    title: 'Updating variables',
    text: `\`count++\` adds one; \`count += 5\` adds five; \`count -= 2\` takes two away.

Starting from \`count = 0\`, use \`++\` once and \`+= 5\` once so that \`count\` ends at 6.`,
    seed: 'let count = 0;\n',
    tests: [
      t('count should be 6.', "assert.equal(count, 6)"),
      t('Use ++ and +=.', "assert(/count\\+\\+/.test(__code) && /count\\s*\\+=\\s*5/.test(__code), 'Use count++ and count += 5')"),
    ],
    hint: 'count++;\ncount += 5;',
    solution: 'let count = 0;\ncount++;\ncount += 5;\n',
  },
  {
    title: 'Types',
    text: `\`typeof\` tells you a value's type: \`"number"\`, \`"string"\`, \`"boolean"\`, \`"undefined"\`, \`"object"\`, \`"function"\`…

Set \`kind\` to \`typeof 3.14\`, and \`num\` to the string \`"42"\` converted to a number with \`Number()\`.`,
    seed: 'const kind = "";\nconst num = "42";\n',
    tests: [
      t('kind should be "number".', "assert.equal(kind, 'number')"),
      t('num should be the number 42.', "assert(num === 42, 'num should be 42 as a number, not a string')"),
      t('Use typeof and Number().', "assert(/typeof\\s+3\\.14/.test(__code) && /Number\\(/.test(__code), 'Use typeof 3.14 and Number(\"42\")')"),
    ],
    hint: 'const kind = typeof 3.14;\nconst num = Number("42");',
    solution: 'const kind = typeof 3.14;\nconst num = Number("42");\n',
  },
];

const functions = [
  {
    title: 'Your first function',
    text: `A function is reusable code. \`return\` hands a value back to whoever called it.

Write a function \`greet\` that returns the string \`"Hello"\`.`,
    seed: 'function greet() {\n\n}\n',
    tests: [
      t('greet should be a function.', 'assert.isFunction(greet)'),
      t('greet() should return "Hello".', "assert.equal(greet(), 'Hello')"),
    ],
    hint: 'function greet() {\n  return "Hello";\n}',
    solution: 'function greet() {\n  return "Hello";\n}\n',
  },
  {
    title: 'Parameters',
    text: `Parameters are a function's inputs, named in its parentheses.

Write \`add(a, b)\` that returns the sum of its two arguments.`,
    seed: 'function add(a, b) {\n\n}\n',
    tests: [
      t('add(2, 3) should return 5.', 'assert.equal(add(2, 3), 5)'),
      t('add(-1, 10) should return 9.', 'assert.equal(add(-1, 10), 9)'),
      t('add(0.5, 0.25) should return 0.75.', 'assert.equal(add(0.5, 0.25), 0.75)'),
    ],
    hint: 'return a + b;',
    solution: 'function add(a, b) {\n  return a + b;\n}\n',
  },
  {
    title: 'Default parameters',
    text: `A parameter can have a default value, used when the caller leaves it out: \`function f(x = 1) {…}\`.

Write \`power(base, exponent = 2)\` that returns \`base\` raised to \`exponent\` (use \`**\`).`,
    seed: 'function power(base, exponent) {\n\n}\n',
    tests: [
      t('power(3) should return 9.', 'assert.equal(power(3), 9)'),
      t('power(2, 10) should return 1024.', 'assert.equal(power(2, 10), 1024)'),
      t('exponent should default to 2.', "assert.match(__code, /exponent\\s*=\\s*2/, 'Write exponent = 2 in the parameter list')"),
    ],
    hint: 'function power(base, exponent = 2) {\n  return base ** exponent;\n}',
    solution: 'function power(base, exponent = 2) {\n  return base ** exponent;\n}\n',
  },
  {
    title: 'Arrow functions',
    text: `Arrow functions are a shorter way to write functions. With one expression, the result is returned automatically:

\`\`\`js
const square = n => n * n;
\`\`\`

Write an arrow function \`double\` that returns its argument times two.`,
    seed: '',
    tests: [
      t('double(4) should return 8.', 'assert.equal(double(4), 8)'),
      t('double(-3) should return -6.', 'assert.equal(double(-3), -6)'),
      t('Use an arrow function.', "assert.match(__code, /double\\s*=\\s*\\(?\\s*\\w*\\s*\\)?\\s*=>/, 'const double = n => …')"),
    ],
    hint: 'const double = n => n * 2;',
    solution: 'const double = n => n * 2;\n',
  },
  {
    title: 'Returning booleans',
    text: `A function can return the result of a comparison directly.

Write \`isEven(n)\` that returns \`true\` for even numbers and \`false\` for odd ones. (\`n % 2\` is 0 for even numbers.)`,
    seed: 'function isEven(n) {\n\n}\n',
    tests: [
      t('isEven(4) should be true.', 'assert.equal(isEven(4), true)'),
      t('isEven(7) should be false.', 'assert.equal(isEven(7), false)'),
      t('isEven(0) should be true.', 'assert.equal(isEven(0), true)'),
      t('isEven(-2) should be true.', 'assert.equal(isEven(-2), true)'),
    ],
    hint: 'return n % 2 === 0;',
    solution: 'function isEven(n) {\n  return n % 2 === 0;\n}\n',
  },
  {
    title: 'Using Math',
    text: `\`Math\` has constants and helpers: \`Math.PI\`, \`Math.round()\`, \`Math.max()\`, \`Math.sqrt()\`…

Write \`circleArea(r)\` that returns the area of a circle (π r²) rounded to two decimal places. Hint: \`Math.round(x * 100) / 100\`.`,
    seed: 'function circleArea(r) {\n\n}\n',
    tests: [
      t('circleArea(1) should return 3.14.', 'assert.equal(circleArea(1), 3.14)'),
      t('circleArea(2.5) should return 19.63.', 'assert.equal(circleArea(2.5), 19.63)'),
      t('circleArea(0) should return 0.', 'assert.equal(circleArea(0), 0)'),
    ],
    hint: 'return Math.round(Math.PI * r * r * 100) / 100;',
    solution: 'function circleArea(r) {\n  return Math.round(Math.PI * r * r * 100) / 100;\n}\n',
  },
  {
    title: 'Closures',
    text: `A function remembers the variables around it when it was made: a **closure**.

Write \`makeCounter()\` that returns a function. Each call to that function returns the next number: 1, then 2, then 3. Two counters must count separately.`,
    seed: 'function makeCounter() {\n\n}\n',
    tests: [
      t('The counter should return 1, 2, 3.', 'const c = makeCounter(); assert.equal([c(), c(), c()], [1, 2, 3])'),
      t('Two counters should be independent.', 'const a = makeCounter(), b = makeCounter(); a(); a(); assert.equal(b(), 1, "A new counter starts at 1")'),
    ],
    hint: 'function makeCounter() {\n  let n = 0;\n  return () => ++n;\n}',
    solution: 'function makeCounter() {\n  let n = 0;\n  return () => ++n;\n}\n',
  },
  {
    title: 'Functions as arguments',
    text: `Functions are values, so you can pass one to another function (a **callback**).

Write \`applyTwice(fn, x)\` that calls \`fn\` on \`x\`, then calls \`fn\` again on the result, and returns that.`,
    seed: 'function applyTwice(fn, x) {\n\n}\n',
    tests: [
      t('applyTwice(n => n + 3, 1) should return 7.', 'assert.equal(applyTwice(n => n + 3, 1), 7)'),
      t('applyTwice(s => s + "!", "hi") should return "hi!!".', "assert.equal(applyTwice(s => s + '!', 'hi'), 'hi!!')"),
    ],
    hint: 'return fn(fn(x));',
    solution: 'function applyTwice(fn, x) {\n  return fn(fn(x));\n}\n',
  },
];

const arrays = [
  {
    title: 'Making an array',
    text: `An array is an ordered list: \`[1, 2, 3]\`. Items can be any type.

Create \`fruits\` with the strings \`"mango"\`, \`"pawpaw"\` and \`"orange"\`, in that order.`,
    seed: '',
    tests: [
      t('fruits should be an array.', "assert(Array.isArray(fruits), 'Use square brackets')"),
      t('It should hold mango, pawpaw, orange.', "assert.equal(fruits, ['mango', 'pawpaw', 'orange'])"),
    ],
    hint: 'const fruits = ["mango", "pawpaw", "orange"];',
    solution: 'const fruits = ["mango", "pawpaw", "orange"];\n',
  },
  {
    title: 'Indexes and length',
    text: `Arrays count from 0: \`arr[0]\` is the first item. \`arr.length\` is how many there are, so the last item is \`arr[arr.length - 1]\`.

Set \`first\` and \`last\` from \`cities\` using indexes (the code should work for any array).`,
    seed: 'const cities = ["Lagos", "Abuja", "Kano", "Enugu"];\nconst first = "";\nconst last = "";\n',
    tests: [
      t('first should be "Lagos".', "assert.equal(first, 'Lagos')"),
      t('last should be "Enugu".', "assert.equal(last, 'Enugu')"),
      t('Use cities.length for the last item.', "assert.match(__code, /cities\\[\\s*cities\\.length\\s*-\\s*1\\s*\\]/, 'Write cities[cities.length - 1]')"),
    ],
    hint: 'const first = cities[0];\nconst last = cities[cities.length - 1];',
    solution: 'const cities = ["Lagos", "Abuja", "Kano", "Enugu"];\nconst first = cities[0];\nconst last = cities[cities.length - 1];\n',
  },
  {
    title: 'push and pop',
    text: `\`push()\` adds to the end of an array; \`pop()\` removes the last item and returns it. \`unshift()\` and \`shift()\` do the same at the start.

Write \`swapLast(list, item)\`: remove the last element, add \`item\` to the end, and return the element you removed.`,
    seed: 'function swapLast(list, item) {\n\n}\n',
    tests: [
      t('It should return the removed element.', "assert.equal(swapLast([1, 2, 3], 9), 3)"),
      t('The array should end with the new item.', "const a = ['a', 'b']; swapLast(a, 'z'); assert.equal(a, ['a', 'z'])"),
    ],
    hint: 'const removed = list.pop();\nlist.push(item);\nreturn removed;',
    solution: 'function swapLast(list, item) {\n  const removed = list.pop();\n  list.push(item);\n  return removed;\n}\n',
  },
  {
    title: 'map',
    text: `\`map()\` makes a new array by calling a function on every item:

\`\`\`js
[1, 2, 3].map(n => n * 10); // [10, 20, 30]
\`\`\`

Set \`squares\` to the square of each number in \`nums\` using \`map\`.`,
    seed: 'const nums = [1, 2, 3, 4, 5];\nconst squares = [];\n',
    tests: [
      t('squares should be [1, 4, 9, 16, 25].', 'assert.equal(squares, [1, 4, 9, 16, 25])'),
      t('Use map.', "assert.match(__code, /nums\\.map\\(/, 'Call nums.map(…)')"),
      t('nums should not change.', 'assert.equal(nums, [1, 2, 3, 4, 5])'),
    ],
    hint: 'const squares = nums.map(n => n * n);',
    solution: 'const nums = [1, 2, 3, 4, 5];\nconst squares = nums.map(n => n * n);\n',
  },
  {
    title: 'filter',
    text: `\`filter()\` keeps the items for which a function returns true.

Set \`evens\` to the even numbers in \`nums\`.`,
    seed: 'const nums = [3, 8, 11, 14, 20, 7];\nconst evens = [];\n',
    tests: [
      t('evens should be [8, 14, 20].', 'assert.equal(evens, [8, 14, 20])'),
      t('Use filter.', "assert.match(__code, /nums\\.filter\\(/, 'Call nums.filter(…)')"),
    ],
    hint: 'const evens = nums.filter(n => n % 2 === 0);',
    solution: 'const nums = [3, 8, 11, 14, 20, 7];\nconst evens = nums.filter(n => n % 2 === 0);\n',
  },
  {
    title: 'reduce',
    text: `\`reduce()\` folds an array into one value. It takes a function \`(running, item) => newRunning\` and a starting value:

\`\`\`js
[1, 2, 3].reduce((sum, n) => sum + n, 0); // 6
\`\`\`

Set \`total\` to the sum of \`prices\` with \`reduce\`.`,
    seed: 'const prices = [1500, 800, 2750, 450];\nconst total = 0;\n',
    tests: [
      t('total should be 5500.', 'assert.equal(total, 5500)'),
      t('Use reduce.', "assert.match(__code, /prices\\.reduce\\(/, 'Call prices.reduce(…)')"),
    ],
    hint: 'const total = prices.reduce((sum, p) => sum + p, 0);',
    solution: 'const prices = [1500, 800, 2750, 450];\nconst total = prices.reduce((sum, p) => sum + p, 0);\n',
  },
  {
    title: 'includes and find',
    text: `\`includes(x)\` says whether an array contains \`x\`. \`find(fn)\` returns the first item for which \`fn\` is true (or \`undefined\`).

Write \`firstLong(words)\` that returns the first word longer than 5 letters, using \`find\`.`,
    seed: 'function firstLong(words) {\n\n}\n',
    tests: [
      t('firstLong(["go", "banana", "kiwi", "cherries"]) should be "banana".', "assert.equal(firstLong(['go', 'banana', 'kiwi', 'cherries']), 'banana')"),
      t('It should return undefined when there is none.', "assert.equal(firstLong(['a', 'bb']), undefined)"),
      t('Use find.', "assert.match(__code, /\\.find\\(/, 'Use words.find(…)')"),
    ],
    hint: 'return words.find(w => w.length > 5);',
    solution: 'function firstLong(words) {\n  return words.find(w => w.length > 5);\n}\n',
  },
  {
    title: 'Sorting numbers',
    text: `\`sort()\` sorts in place, and by default it compares items as **strings**, so \`[10, 9, 1].sort()\` gives \`[1, 10, 9]\`. Give it a compare function for numbers: \`(a, b) => a - b\`.

Write \`sortAscending(arr)\` that returns a **new** sorted array and leaves \`arr\` unchanged. (Copy first with \`[...arr]\`.)`,
    seed: 'function sortAscending(arr) {\n\n}\n',
    tests: [
      t('sortAscending([10, 9, 1, 100]) should be [1, 9, 10, 100].', 'assert.equal(sortAscending([10, 9, 1, 100]), [1, 9, 10, 100])'),
      t('The original array should not change.', 'const a = [3, 1, 2]; sortAscending(a); assert.equal(a, [3, 1, 2], "Sort a copy, not the original")'),
    ],
    hint: 'return [...arr].sort((a, b) => a - b);',
    solution: 'function sortAscending(arr) {\n  return [...arr].sort((a, b) => a - b);\n}\n',
  },
];

const objects = [
  {
    title: 'Object literals',
    text: `Objects group values under names (keys):

\`\`\`js
const user = { name: "Ada", age: 36 };
\`\`\`

Create \`book\` with \`title\` \`"Things Fall Apart"\`, \`author\` \`"Chinua Achebe"\` and \`year\` \`1958\`.`,
    seed: '',
    tests: [t('book should have the right title, author and year.', "assert.equal(book, { title: 'Things Fall Apart', author: 'Chinua Achebe', year: 1958 })")],
    hint: 'const book = { title: "Things Fall Apart", author: "Chinua Achebe", year: 1958 };',
    solution: 'const book = { title: "Things Fall Apart", author: "Chinua Achebe", year: 1958 };\n',
  },
  {
    title: 'Bracket notation',
    text: `\`obj.key\` reads a property you know by name. When the key is in a variable, use brackets: \`obj[key]\`.

Write \`getProp(obj, key)\` that returns the value of \`key\` in \`obj\`.`,
    seed: 'function getProp(obj, key) {\n\n}\n',
    tests: [
      t('getProp({ a: 1 }, "a") should be 1.', "assert.equal(getProp({ a: 1 }, 'a'), 1)"),
      t('getProp({ color: "red" }, "color") should be "red".', "assert.equal(getProp({ color: 'red' }, 'color'), 'red')"),
      t('A missing key should give undefined.', "assert.equal(getProp({}, 'x'), undefined)"),
    ],
    hint: 'return obj[key];',
    solution: 'function getProp(obj, key) {\n  return obj[key];\n}\n',
  },
  {
    title: 'Updating records',
    text: `Assigning to a property adds or changes it; \`delete obj.key\` removes it.

Write \`updateRecord(record, prop, value)\`: if \`value\` is an empty string, delete \`prop\`; otherwise set it. Return the record.`,
    seed: 'function updateRecord(record, prop, value) {\n\n}\n',
    tests: [
      t('It should set a property.', "assert.equal(updateRecord({ a: 1 }, 'b', 2), { a: 1, b: 2 })"),
      t('It should change a property.', "assert.equal(updateRecord({ a: 1 }, 'a', 5), { a: 5 })"),
      t('An empty value should delete the property.', "assert.equal(updateRecord({ a: 1, b: 2 }, 'a', ''), { b: 2 })"),
    ],
    hint: 'if (value === "") delete record[prop];\nelse record[prop] = value;\nreturn record;',
    solution: 'function updateRecord(record, prop, value) {\n  if (value === "") delete record[prop];\n  else record[prop] = value;\n  return record;\n}\n',
  },
  {
    title: 'Methods and this',
    text: `A function stored on an object is a **method**. Inside it, \`this\` is the object it was called on.

Give \`counter\` a method \`increment()\` that adds 1 to \`this.value\` and returns the new value.`,
    seed: 'const counter = {\n  value: 0,\n};\n',
    tests: [
      t('counter.increment should be a function.', 'assert.isFunction(counter.increment)'),
      t('It should count up from the current value.', 'const start = counter.value; assert.equal(counter.increment(), start + 1); assert.equal(counter.increment(), start + 2)'),
      t('Use this.value.', "assert.match(__code, /this\\.value/, 'Read and change this.value')"),
    ],
    hint: 'increment() {\n  this.value++;\n  return this.value;\n},',
    solution: 'const counter = {\n  value: 0,\n  increment() {\n    this.value++;\n    return this.value;\n  },\n};\n',
  },
  {
    title: 'Object.keys and entries',
    text: `\`Object.keys(obj)\` lists the keys; \`Object.values(obj)\` the values; \`Object.entries(obj)\` gives \`[key, value]\` pairs.

Write \`totalStock(stock)\` that adds up all the values of the object.`,
    seed: 'function totalStock(stock) {\n\n}\n',
    tests: [
      t('totalStock({ rice: 4, beans: 6 }) should be 10.', 'assert.equal(totalStock({ rice: 4, beans: 6 }), 10)'),
      t('totalStock({}) should be 0.', 'assert.equal(totalStock({}), 0)'),
    ],
    hint: 'return Object.values(stock).reduce((a, b) => a + b, 0);',
    solution: 'function totalStock(stock) {\n  return Object.values(stock).reduce((a, b) => a + b, 0);\n}\n',
  },
  {
    title: 'Destructuring',
    text: `Destructuring pulls values out into variables:

\`\`\`js
const { name, age } = person;
const [first, second] = list;
\`\`\`

Destructure \`name\` and \`city\` from \`person\`, and \`top\` (the first item) from \`scores\`.`,
    seed: 'const person = { name: "Chioma", city: "Enugu", age: 28 };\nconst scores = [98, 87, 75];\n',
    tests: [
      t('name should be "Chioma" and city "Enugu".', "assert(name === 'Chioma' && city === 'Enugu', 'Destructure name and city')"),
      t('top should be 98.', 'assert.equal(top, 98)'),
      t('Use destructuring.', "assert(/\\{\\s*name\\s*,\\s*city\\s*\\}\\s*=\\s*person/.test(__code) && /\\[\\s*top\\s*\\]\\s*=\\s*scores/.test(__code), 'const { name, city } = person; const [top] = scores;')"),
    ],
    hint: 'const { name, city } = person;\nconst [top] = scores;',
    solution: 'const person = { name: "Chioma", city: "Enugu", age: 28 };\nconst scores = [98, 87, 75];\nconst { name, city } = person;\nconst [top] = scores;\n',
  },
  {
    title: 'Arrays of objects',
    text: `Real data is often a list of objects. Combine what you know.

Write \`cheapest(products)\` that returns the **name** of the product with the lowest \`price\`.`,
    seed: 'function cheapest(products) {\n\n}\n',
    tests: [
      t('It should find the cheapest product.', "assert.equal(cheapest([{ name: 'Suya', price: 2000 }, { name: 'Akara', price: 300 }, { name: 'Moi moi', price: 500 }]), 'Akara')"),
      t('It should work with one product.', "assert.equal(cheapest([{ name: 'Gala', price: 200 }]), 'Gala')"),
    ],
    hint: 'return products.reduce((best, p) => (p.price < best.price ? p : best)).name;',
    solution: 'function cheapest(products) {\n  return products.reduce((best, p) => (p.price < best.price ? p : best)).name;\n}\n',
  },
  {
    title: 'JSON',
    text: `JSON is text that looks like JavaScript objects; it is how most data travels between programs. \`JSON.stringify(value)\` turns a value into JSON text and \`JSON.parse(text)\` turns it back.

Write \`roundTrip(obj)\` that stringifies \`obj\` and parses the result, returning the copy.`,
    seed: 'function roundTrip(obj) {\n\n}\n',
    tests: [
      t('It should return an equal object.', "assert.equal(roundTrip({ a: 1, b: [2, 3] }), { a: 1, b: [2, 3] })"),
      t('It should be a copy, not the same object.', "const o = { x: 1 }; assert(roundTrip(o) !== o, 'Return the parsed copy')"),
      t('Use JSON.stringify and JSON.parse.', "assert(/JSON\\.stringify/.test(__code) && /JSON\\.parse/.test(__code), 'Use both')"),
    ],
    hint: 'return JSON.parse(JSON.stringify(obj));',
    solution: 'function roundTrip(obj) {\n  return JSON.parse(JSON.stringify(obj));\n}\n',
  },
];

const logic = [
  {
    title: 'if, else if, else',
    text: `\`if\` runs code only when a condition is true; \`else if\` tries another condition; \`else\` catches the rest.

Write \`grade(score)\` that returns \`"A"\` for 70 and above, \`"B"\` for 60–69, \`"C"\` for 50–59 and \`"F"\` below 50.`,
    seed: 'function grade(score) {\n\n}\n',
    tests: [
      t('grade(85) should be "A".', "assert.equal(grade(85), 'A')"),
      t('grade(70) should be "A".', "assert.equal(grade(70), 'A')"),
      t('grade(65) should be "B".', "assert.equal(grade(65), 'B')"),
      t('grade(50) should be "C".', "assert.equal(grade(50), 'C')"),
      t('grade(12) should be "F".', "assert.equal(grade(12), 'F')"),
    ],
    hint: 'if (score >= 70) return "A";\nelse if (score >= 60) return "B";\n…',
    solution: 'function grade(score) {\n  if (score >= 70) return "A";\n  else if (score >= 60) return "B";\n  else if (score >= 50) return "C";\n  else return "F";\n}\n',
  },
  {
    title: 'switch',
    text: `\`switch\` compares one value against several cases. Cases without \`break\` (or \`return\`) fall through to the next, which lets several share an answer.

Write \`dayType(day)\` that returns \`"weekend"\` for \`"Saturday"\` and \`"Sunday"\`, and \`"weekday"\` for anything else, using \`switch\`.`,
    seed: 'function dayType(day) {\n\n}\n',
    tests: [
      t('Saturday should be a weekend.', "assert.equal(dayType('Saturday'), 'weekend')"),
      t('Sunday should be a weekend.', "assert.equal(dayType('Sunday'), 'weekend')"),
      t('Monday should be a weekday.', "assert.equal(dayType('Monday'), 'weekday')"),
      t('Use switch.', "assert.match(__code, /switch\\s*\\(/, 'Use a switch statement')"),
    ],
    hint: 'switch (day) {\n  case "Saturday":\n  case "Sunday":\n    return "weekend";\n  default:\n    return "weekday";\n}',
    solution: 'function dayType(day) {\n  switch (day) {\n    case "Saturday":\n    case "Sunday":\n      return "weekend";\n    default:\n      return "weekday";\n  }\n}\n',
  },
  {
    title: 'for loops',
    text: `A \`for\` loop repeats with a counter:

\`\`\`js
for (let i = 1; i <= 3; i++) {
  console.log(i); // 1, 2, 3
}
\`\`\`

Write \`sumTo(n)\` that adds every whole number from 1 to \`n\` with a \`for\` loop.`,
    seed: 'function sumTo(n) {\n\n}\n',
    tests: [
      t('sumTo(4) should be 10.', 'assert.equal(sumTo(4), 10)'),
      t('sumTo(100) should be 5050.', 'assert.equal(sumTo(100), 5050)'),
      t('sumTo(0) should be 0.', 'assert.equal(sumTo(0), 0)'),
      t('Use a for loop.', "assert.match(__code, /for\\s*\\(/, 'Use for (…; …; …)')"),
    ],
    hint: 'let total = 0;\nfor (let i = 1; i <= n; i++) total += i;\nreturn total;',
    solution: 'function sumTo(n) {\n  let total = 0;\n  for (let i = 1; i <= n; i++) total += i;\n  return total;\n}\n',
  },
  {
    title: 'while loops',
    text: `A \`while\` loop repeats as long as its condition is true. Make sure something inside it moves toward stopping.

Write \`countDigits(n)\` that returns how many digits a positive whole number has, by dividing by 10 in a \`while\` loop (\`Math.floor(n / 10)\`).`,
    seed: 'function countDigits(n) {\n\n}\n',
    tests: [
      t('countDigits(7) should be 1.', 'assert.equal(countDigits(7), 1)'),
      t('countDigits(2026) should be 4.', 'assert.equal(countDigits(2026), 4)'),
      t('countDigits(1000000) should be 7.', 'assert.equal(countDigits(1000000), 7)'),
      t('Use a while loop.', "assert.match(__code, /while\\s*\\(/, 'Use while (…)')"),
    ],
    hint: 'let digits = 1;\nwhile (n >= 10) {\n  n = Math.floor(n / 10);\n  digits++;\n}\nreturn digits;',
    solution: 'function countDigits(n) {\n  let digits = 1;\n  while (n >= 10) {\n    n = Math.floor(n / 10);\n    digits++;\n  }\n  return digits;\n}\n',
  },
  {
    title: 'for…of',
    text: `\`for (const item of list)\` walks through the items of an array (or the letters of a string) without a counter.

Write \`longestWord(words)\` that returns the longest word in the array (the first one, if there is a tie).`,
    seed: 'function longestWord(words) {\n\n}\n',
    tests: [
      t('longestWord(["sun", "moonlight", "star"]) should be "moonlight".', "assert.equal(longestWord(['sun', 'moonlight', 'star']), 'moonlight')"),
      t('It should keep the first of equal lengths.', "assert.equal(longestWord(['abc', 'xyz']), 'abc')"),
      t('Use for…of.', "assert.match(__code, /for\\s*\\(\\s*(const|let)\\s+\\w+\\s+of\\s+/, 'Use for (const w of words)')"),
    ],
    hint: 'let best = "";\nfor (const w of words) if (w.length > best.length) best = w;\nreturn best;',
    solution: 'function longestWord(words) {\n  let best = "";\n  for (const w of words) if (w.length > best.length) best = w;\n  return best;\n}\n',
  },
  {
    title: 'FizzBuzz',
    text: `The classic. Write \`fizzBuzz(n)\` that returns an array of the numbers from 1 to \`n\`, except:
- multiples of 3 become \`"Fizz"\`
- multiples of 5 become \`"Buzz"\`
- multiples of both become \`"FizzBuzz"\`

Check for "both" first.`,
    seed: 'function fizzBuzz(n) {\n\n}\n',
    tests: [
      t('fizzBuzz(5) should be [1, 2, "Fizz", 4, "Buzz"].', "assert.equal(fizzBuzz(5), [1, 2, 'Fizz', 4, 'Buzz'])"),
      t('The 15th item should be "FizzBuzz".', "assert.equal(fizzBuzz(15)[14], 'FizzBuzz')"),
      t('fizzBuzz(15) should have 15 items.', 'assert.equal(fizzBuzz(15).length, 15)'),
    ],
    hint: 'if (i % 15 === 0) out.push("FizzBuzz");\nelse if (i % 3 === 0) …',
    solution: 'function fizzBuzz(n) {\n  const out = [];\n  for (let i = 1; i <= n; i++) {\n    if (i % 15 === 0) out.push("FizzBuzz");\n    else if (i % 3 === 0) out.push("Fizz");\n    else if (i % 5 === 0) out.push("Buzz");\n    else out.push(i);\n  }\n  return out;\n}\n',
  },
  {
    title: 'The ternary operator',
    text: `\`condition ? a : b\` is an \`if…else\` that gives a value.

Write \`absolute(n)\` that returns \`n\` without its minus sign, using a ternary (not \`Math.abs\`).`,
    seed: 'function absolute(n) {\n\n}\n',
    tests: [
      t('absolute(-5) should be 5.', 'assert.equal(absolute(-5), 5)'),
      t('absolute(3) should be 3.', 'assert.equal(absolute(3), 3)'),
      t('Use ? and :, not Math.abs.', "assert(/\\?[^:]+:/.test(__code) && !/Math\\.abs/.test(__code), 'Use a ternary')"),
    ],
    hint: 'return n < 0 ? -n : n;',
    solution: 'function absolute(n) {\n  return n < 0 ? -n : n;\n}\n',
  },
  {
    title: 'Nested loops',
    text: `A loop inside a loop runs the inner one completely for each turn of the outer one.

Write \`timesTable(n)\` that returns an n×n grid (an array of rows) where row \`r\`, column \`c\` holds \`(r + 1) * (c + 1)\`.`,
    seed: 'function timesTable(n) {\n\n}\n',
    tests: [
      t('timesTable(3) should be [[1,2,3],[2,4,6],[3,6,9]].', 'assert.equal(timesTable(3), [[1, 2, 3], [2, 4, 6], [3, 6, 9]])'),
      t('timesTable(1) should be [[1]].', 'assert.equal(timesTable(1), [[1]])'),
    ],
    hint: 'for (let r = 0; r < n; r++) {\n  const row = [];\n  for (let c = 0; c < n; c++) row.push((r + 1) * (c + 1));\n  grid.push(row);\n}',
    solution: 'function timesTable(n) {\n  const grid = [];\n  for (let r = 0; r < n; r++) {\n    const row = [];\n    for (let c = 0; c < n; c++) row.push((r + 1) * (c + 1));\n    grid.push(row);\n  }\n  return grid;\n}\n',
  },
];

const algorithms = [
  {
    title: 'Reverse a string',
    text: `Write \`reverseString(str)\` that returns the string backwards.

Strings have no \`reverse\`, but arrays do: \`split("")\`, \`reverse()\`, \`join("")\`.`,
    seed: 'function reverseString(str) {\n  return str;\n}\n',
    tests: [
      t('reverseString("hello") should be "olleh".', "assert.equal(reverseString('hello'), 'olleh')"),
      t('reverseString("Howdy") should be "ydwoH".', "assert.equal(reverseString('Howdy'), 'ydwoH')"),
      t('reverseString("") should be "".', "assert.equal(reverseString(''), '')"),
    ],
    hint: 'return str.split("").reverse().join("");',
    solution: 'function reverseString(str) {\n  return str.split("").reverse().join("");\n}\n',
  },
  {
    title: 'Factorialize a number',
    text: `The factorial of n (written n!) is the product of every whole number from 1 to n: 5! = 1 × 2 × 3 × 4 × 5 = 120. By definition 0! = 1.

Write \`factorialize(num)\`.`,
    seed: 'function factorialize(num) {\n  return num;\n}\n',
    tests: [
      t('factorialize(5) should be 120.', 'assert.equal(factorialize(5), 120)'),
      t('factorialize(10) should be 3628800.', 'assert.equal(factorialize(10), 3628800)'),
      t('factorialize(0) should be 1.', 'assert.equal(factorialize(0), 1)'),
    ],
    hint: 'let p = 1;\nfor (let i = 2; i <= num; i++) p *= i;\nreturn p;',
    solution: 'function factorialize(num) {\n  let p = 1;\n  for (let i = 2; i <= num; i++) p *= i;\n  return p;\n}\n',
  },
  {
    title: 'Longest word length',
    text: `Write \`findLongestWordLength(str)\` that returns the length of the longest word in a sentence.`,
    seed: 'function findLongestWordLength(str) {\n  return str.length;\n}\n',
    tests: [
      t('"The quick brown fox jumped over the lazy dog" should give 6.', "assert.equal(findLongestWordLength('The quick brown fox jumped over the lazy dog'), 6)"),
      t('"May the force be with you" should give 5.', "assert.equal(findLongestWordLength('May the force be with you'), 5)"),
      t('"What is the average airspeed velocity of an unladen swallow" should give 8.', "assert.equal(findLongestWordLength('What is the average airspeed velocity of an unladen swallow'), 8)"),
    ],
    hint: 'return Math.max(...str.split(" ").map(w => w.length));',
    solution: 'function findLongestWordLength(str) {\n  return Math.max(...str.split(" ").map(w => w.length));\n}\n',
  },
  {
    title: 'Title case a sentence',
    text: `Write \`titleCase(str)\` that capitalises the first letter of every word and lowercases the rest.

\`titleCase("I'm a little tea pot")\` → \`"I'm A Little Tea Pot"\``,
    seed: 'function titleCase(str) {\n  return str;\n}\n',
    tests: [
      t('"I\'m a little tea pot" → "I\'m A Little Tea Pot".', "assert.equal(titleCase(\"I'm a little tea pot\"), \"I'm A Little Tea Pot\")"),
      t('"sHoRt AnD sToUt" → "Short And Stout".', "assert.equal(titleCase('sHoRt AnD sToUt'), 'Short And Stout')"),
    ],
    hint: 'str.toLowerCase().split(" ").map(w => w[0].toUpperCase() + w.slice(1)).join(" ")',
    solution: 'function titleCase(str) {\n  return str.toLowerCase().split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");\n}\n',
  },
  {
    title: 'Confirm the ending',
    text: `Write \`confirmEnding(str, target)\` that returns whether \`str\` ends with \`target\`, **without** using \`endsWith\`. Use \`slice\` with a negative start.`,
    seed: 'function confirmEnding(str, target) {\n  return str;\n}\n',
    tests: [
      t('("Bastian", "n") should be true.', "assert.equal(confirmEnding('Bastian', 'n'), true)"),
      t('("Connor", "n") should be false.', "assert.equal(confirmEnding('Connor', 'n'), false)"),
      t('("He has to give me a new name", "name") should be true.', "assert.equal(confirmEnding('He has to give me a new name', 'name'), true)"),
      t('Do not use endsWith.', "assert.notMatch(__code, /endsWith/, 'Solve it without .endsWith()')"),
    ],
    hint: 'return str.slice(-target.length) === target;',
    solution: 'function confirmEnding(str, target) {\n  return str.slice(-target.length) === target;\n}\n',
  },
  {
    title: 'Chunky monkey',
    text: `Write \`chunkArrayInGroups(arr, size)\` that splits an array into groups of \`size\` and returns them as an array of arrays.

\`chunkArrayInGroups(["a", "b", "c", "d"], 2)\` → \`[["a", "b"], ["c", "d"]]\``,
    seed: 'function chunkArrayInGroups(arr, size) {\n  return arr;\n}\n',
    tests: [
      t('(["a","b","c","d"], 2) → [["a","b"],["c","d"]].', "assert.equal(chunkArrayInGroups(['a', 'b', 'c', 'd'], 2), [['a', 'b'], ['c', 'd']])"),
      t('([0..5], 4) → [[0,1,2,3],[4,5]].', 'assert.equal(chunkArrayInGroups([0, 1, 2, 3, 4, 5], 4), [[0, 1, 2, 3], [4, 5]])'),
    ],
    hint: 'for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));',
    solution: 'function chunkArrayInGroups(arr, size) {\n  const out = [];\n  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));\n  return out;\n}\n',
  },
  {
    title: 'Palindrome checker',
    text: `A palindrome reads the same forwards and backwards, ignoring punctuation, case and spacing ("A man, a plan, a canal. Panama").

Write \`palindrome(str)\` that returns true or false. Remove everything except letters and digits first: \`str.toLowerCase().replace(/[^a-z0-9]/g, "")\`.`,
    seed: 'function palindrome(str) {\n  return true;\n}\n',
    tests: [
      t('"eye" should be true.', "assert.equal(palindrome('eye'), true)"),
      t('"A man, a plan, a canal. Panama" should be true.', "assert.equal(palindrome('A man, a plan, a canal. Panama'), true)"),
      t('"nope" should be false.', "assert.equal(palindrome('nope'), false)"),
      t('"My age is 0, 0 si ega ym." should be true.', "assert.equal(palindrome('My age is 0, 0 si ega ym.'), true)"),
      t('"1 eye for of 1 eye." should be false.', "assert.equal(palindrome('1 eye for of 1 eye.'), false)"),
    ],
    hint: 'const s = str.toLowerCase().replace(/[^a-z0-9]/g, "");\nreturn s === s.split("").reverse().join("");',
    solution: 'function palindrome(str) {\n  const s = str.toLowerCase().replace(/[^a-z0-9]/g, "");\n  return s === s.split("").reverse().join("");\n}\n',
  },
  {
    title: 'Roman numeral converter',
    text: `Write \`convertToRoman(num)\` for numbers from 1 to 3999.

Walk a table from largest to smallest, subtracting while you can: 1000 M, 900 CM, 500 D, 400 CD, 100 C, 90 XC, 50 L, 40 XL, 10 X, 9 IX, 5 V, 4 IV, 1 I.`,
    seed: 'function convertToRoman(num) {\n  return num;\n}\n',
    tests: [
      t('2 → "II".', "assert.equal(convertToRoman(2), 'II')"),
      t('4 → "IV".', "assert.equal(convertToRoman(4), 'IV')"),
      t('29 → "XXIX".', "assert.equal(convertToRoman(29), 'XXIX')"),
      t('649 → "DCXLIX".', "assert.equal(convertToRoman(649), 'DCXLIX')"),
      t('3999 → "MMMCMXCIX".', "assert.equal(convertToRoman(3999), 'MMMCMXCIX')"),
    ],
    hint: 'const table = [[1000, "M"], [900, "CM"], …];\nfor (const [v, s] of table) while (num >= v) { out += s; num -= v; }',
    solution: 'function convertToRoman(num) {\n  const table = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];\n  let out = "";\n  for (const [v, s] of table) {\n    while (num >= v) {\n      out += s;\n      num -= v;\n    }\n  }\n  return out;\n}\n',
  },
  {
    title: 'Caesar cipher (ROT13)',
    text: `ROT13 shifts every letter 13 places along the alphabet (wrapping round), leaving everything else alone. Applying it twice gives back the original.

Write \`rot13(str)\` for upper-case text. \`charCodeAt\` and \`String.fromCharCode\` help: "A" is 65.`,
    seed: 'function rot13(str) {\n  return str;\n}\n',
    tests: [
      t('"SERR PBQR PNZC" → "FREE CODE CAMP".', "assert.equal(rot13('SERR PBQR PNZC'), 'FREE CODE CAMP')"),
      t('"SERR CVMMN!" → "FREE PIZZA!".', "assert.equal(rot13('SERR CVMMN!'), 'FREE PIZZA!')"),
      t('Applying it twice gives the original.', "assert.equal(rot13(rot13('HELLO, LAGOS')), 'HELLO, LAGOS')"),
    ],
    hint: 'str.replace(/[A-Z]/g, c => String.fromCharCode((c.charCodeAt(0) - 65 + 13) % 26 + 65))',
    solution: 'function rot13(str) {\n  return str.replace(/[A-Z]/g, c => String.fromCharCode((c.charCodeAt(0) - 65 + 13) % 26 + 65));\n}\n',
  },
  {
    title: 'Sum all primes',
    text: `A prime number has exactly two divisors: 1 and itself (2, 3, 5, 7, 11…).

Write \`sumPrimes(num)\` that adds up every prime less than or equal to \`num\`.`,
    seed: 'function sumPrimes(num) {\n  return num;\n}\n',
    tests: [
      t('sumPrimes(10) should be 17.', 'assert.equal(sumPrimes(10), 17)'),
      t('sumPrimes(977) should be 73156.', 'assert.equal(sumPrimes(977), 73156)'),
      t('sumPrimes(2) should be 2.', 'assert.equal(sumPrimes(2), 2)'),
    ],
    hint: 'const isPrime = n => { for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return n > 1; };',
    solution: 'function sumPrimes(num) {\n  const isPrime = n => {\n    for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;\n    return n > 1;\n  };\n  let sum = 0;\n  for (let i = 2; i <= num; i++) if (isPrime(i)) sum += i;\n  return sum;\n}\n',
  },
];

export const JS = {
  id: 'javascript',
  title: 'JavaScript Algorithms and Data Structures',
  short: 'JavaScript',
  lang: 'js',
  file: 'script.js',
  blurb: 'Variables, functions, arrays, objects and logic, then the classic algorithm challenges: palindromes, Roman numerals, ciphers and primes.',
  sections: [
    { id: 'basics', title: 'Basic JavaScript', blurb: 'Values, variables, operators and types.', steps: basics },
    { id: 'functions', title: 'Functions', blurb: 'Parameters, return values, arrows, closures and callbacks.', steps: functions },
    { id: 'arrays', title: 'Arrays', blurb: 'Indexes, push and pop, map, filter, reduce, find and sort.', steps: arrays },
    { id: 'objects', title: 'Objects', blurb: 'Properties, methods, keys, destructuring and JSON.', steps: objects },
    { id: 'logic', title: 'Logic and loops', blurb: 'if, switch, for, while, for…of, FizzBuzz and nested loops.', steps: logic },
    { id: 'algorithms', title: 'Algorithm challenges', blurb: 'The classic interview-style problems, one at a time.', steps: algorithms },
  ],
};

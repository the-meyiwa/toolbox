/* ============================================================
   Code Tutor — Swift

   The learner's code is the top of main.swift (its own top-level code
   runs first, so print-based steps check its output); the tests follow
   as Swift statements using try check(cond, msg). Compiled on Wandbox.
   ============================================================ */

const t = (text, test) => [text, test];
const src = (re, msg) => ({ src: re, msg });
const out = (re, msg) => ({ out: re, msg });

const basics = [
  {
    title: 'Hello, Swift',
    text: `In Swift, top-level code runs from the top of the file. \`print(…)\` writes a line.

Print exactly \`Hello, World!\`.`,
    seed: '// Write your code below\n',
    tests: [out('^Hello, World!$', 'Call print("Hello, World!")')],
    hint: 'print("Hello, World!")',
    solution: 'print("Hello, World!")\n',
  },
  {
    title: 'let and var',
    text: `\`let\` makes a constant, \`var\` a variable that can change. Swift works out the type: \`let year = 2026\` is an \`Int\`.

Declare a constant \`city\` set to \`"Lagos"\` and a variable \`visitors\` starting at \`0\`, then add \`250\` to \`visitors\`.`,
    seed: '',
    tests: [
      t('city should be "Lagos".', '  try check(city == "Lagos", "city should be \\"Lagos\\"")'),
      t('visitors should be 250.', '  try check(visitors == 250, "start at 0, then add 250")'),
      src('let\\s+city', 'Declare city with let.'),
      src('var\\s+visitors', 'Declare visitors with var.'),
    ],
    hint: 'let city = "Lagos"\nvar visitors = 0\nvisitors += 250',
    solution: 'let city = "Lagos"\nvar visitors = 0\nvisitors += 250\n',
  },
  {
    title: 'String interpolation',
    text: `Put a value inside a string with \`\\(…)\`: \`"Hi, \\(name)!"\`.

Write a function \`greet(name:)\` that returns \`"Hello, <name>!"\`.`,
    seed: 'func greet(name: String) -> String {\n    return ""\n}\n',
    tests: [
      t('greet(name: "Ada") should be "Hello, Ada!".', '  try check(greet(name: "Ada") == "Hello, Ada!", "got \\(greet(name: "Ada"))")'),
      src('\\\\\\(name\\)', 'Use string interpolation: \\(name).'),
    ],
    hint: 'return "Hello, \\(name)!"',
    solution: 'func greet(name: String) -> String {\n    return "Hello, \\(name)!"\n}\n',
  },
  {
    title: 'if and switch',
    text: `Swift's \`switch\` can match ranges: \`case 70...: \`, \`case 60..<70:\`. Every \`switch\` must cover all cases (\`default\`).

Write \`grade(_ score: Int)\` returning \`"A"\` for 70+, \`"B"\` for 60–69, \`"C"\` for 50–59 and \`"F"\` otherwise, using \`switch\`.`,
    seed: 'func grade(_ score: Int) -> String {\n    return ""\n}\n',
    tests: [
      t('grade(85) should be "A".', '  try check(grade(85) == "A", "85 is an A")'),
      t('grade(60) should be "B".', '  try check(grade(60) == "B", "60 is a B")'),
      t('grade(55) should be "C".', '  try check(grade(55) == "C", "55 is a C")'),
      t('grade(10) should be "F".', '  try check(grade(10) == "F", "10 is an F")'),
      src('switch\\s', 'Use switch.'),
    ],
    hint: 'switch score {\ncase 70...: return "A"\ncase 60..<70: return "B"\n…\ndefault: return "F"\n}',
    solution: 'func grade(_ score: Int) -> String {\n    switch score {\n    case 70...: return "A"\n    case 60..<70: return "B"\n    case 50..<60: return "C"\n    default: return "F"\n    }\n}\n',
  },
  {
    title: 'Optionals',
    text: `A value that might be missing is an optional: \`Int?\`. \`Int("42")\` gives \`Int?\` because the text might not be a number. Unwrap safely with \`if let\`, \`guard let\` or \`??\` (a default).

Write \`parseOrZero(_ text: String)\` returning the number in the text, or \`0\` if it is not a number.`,
    seed: 'func parseOrZero(_ text: String) -> Int {\n    return -1\n}\n',
    tests: [
      t('parseOrZero("42") should be 42.', '  try check(parseOrZero("42") == 42, "42 is a number")'),
      t('parseOrZero("forty") should be 0.', '  try check(parseOrZero("forty") == 0, "not a number gives 0")'),
      src('\\?\\?|if let|guard let', 'Unwrap the optional with ??, if let or guard let.'),
    ],
    hint: 'return Int(text) ?? 0',
    solution: 'func parseOrZero(_ text: String) -> Int {\n    return Int(text) ?? 0\n}\n',
  },
];

const collections = [
  {
    title: 'Loops and ranges',
    text: `\`for i in 1...n\` counts from 1 to n inclusive; \`1..<n\` stops before n.

Write \`sumTo(_ n: Int)\` adding 1 + 2 + … + n with a \`for\` loop.`,
    seed: 'func sumTo(_ n: Int) -> Int {\n    return 0\n}\n',
    tests: [
      t('sumTo(4) should be 10.', '  try check(sumTo(4) == 10, "1+2+3+4 is 10")'),
      t('sumTo(100) should be 5050.', '  try check(sumTo(100) == 5050, "sumTo(100) is 5050")'),
      src('for\\s+\\w+\\s+in', 'Use a for-in loop.'),
    ],
    hint: 'var total = 0\nfor i in 1...n { total += i }\nreturn total',
    solution: 'func sumTo(_ n: Int) -> Int {\n    var total = 0\n    for i in 1...n {\n        total += i\n    }\n    return total\n}\n',
  },
  {
    title: 'Arrays',
    text: `Arrays: \`var nums = [3, 1, 4]\`, \`nums.append(5)\`, \`nums.count\`, \`nums[0]\`. \`max()\` returns an optional (the array might be empty).

Write \`largest(_ nums: [Int])\` returning the largest number, or \`0\` for an empty array.`,
    seed: 'func largest(_ nums: [Int]) -> Int {\n    return 0\n}\n',
    tests: [
      t('largest([3, 9, 2]) should be 9.', '  try check(largest([3, 9, 2]) == 9, "the largest is 9")'),
      t('largest([-5, -2, -8]) should be -2.', '  try check(largest([-5, -2, -8]) == -2, "negative numbers too")'),
      t('largest([]) should be 0.', '  try check(largest([]) == 0, "empty gives 0")'),
    ],
    hint: 'return nums.max() ?? 0',
    solution: 'func largest(_ nums: [Int]) -> Int {\n    return nums.max() ?? 0\n}\n',
  },
  {
    title: 'map, filter and reduce',
    text: `Collections have functional methods that take closures: \`nums.filter { $0 > 2 }\`, \`nums.map { $0 * 2 }\`, \`nums.reduce(0, +)\`.

Write \`sumOfEvenSquares(_ nums: [Int])\`: square the even numbers and add them up, with filter, map and reduce.`,
    seed: 'func sumOfEvenSquares(_ nums: [Int]) -> Int {\n    return 0\n}\n',
    tests: [
      t('sumOfEvenSquares([1, 2, 3, 4]) should be 20.', '  try check(sumOfEvenSquares([1, 2, 3, 4]) == 20, "4 + 16 = 20")'),
      src('\\.filter', 'Use filter.'),
      src('\\.reduce', 'Use reduce.'),
    ],
    hint: 'return nums.filter { $0 % 2 == 0 }.map { $0 * $0 }.reduce(0, +)',
    solution: 'func sumOfEvenSquares(_ nums: [Int]) -> Int {\n    return nums.filter { $0 % 2 == 0 }.map { $0 * $0 }.reduce(0, +)\n}\n',
  },
  {
    title: 'Dictionaries',
    text: `A dictionary maps keys to values: \`var stock: [String: Int] = [:]\`. Reading gives an optional; \`counts[w, default: 0] += 1\` counts in one line.

Write \`wordCount(_ text: String)\` returning how many times each word appears (\`text.split(separator: " ")\` gives the words).`,
    seed: 'func wordCount(_ text: String) -> [String: Int] {\n    return [:]\n}\n',
    tests: [
      t('wordCount("a b a") should be ["a": 2, "b": 1].', '  try check(wordCount("a b a") == ["a": 2, "b": 1], "got \\(wordCount("a b a"))")'),
    ],
    hint: 'var counts: [String: Int] = [:]\nfor w in text.split(separator: " ") { counts[String(w), default: 0] += 1 }',
    solution: 'func wordCount(_ text: String) -> [String: Int] {\n    var counts: [String: Int] = [:]\n    for w in text.split(separator: " ") {\n        counts[String(w), default: 0] += 1\n    }\n    return counts\n}\n',
  },
  {
    title: 'Sorting',
    text: `\`sorted()\` returns a new sorted array; \`sorted(by:)\` takes a rule: \`words.sorted { $0.count < $1.count }\`.

Write \`byLength(_ words: [String])\` returning the words from shortest to longest.`,
    seed: 'func byLength(_ words: [String]) -> [String] {\n    return words\n}\n',
    tests: [
      t('byLength(["banana", "fig", "kiwi"]) should be ["fig", "kiwi", "banana"].', '  try check(byLength(["banana", "fig", "kiwi"]) == ["fig", "kiwi", "banana"], "shortest first")'),
    ],
    hint: 'return words.sorted { $0.count < $1.count }',
    solution: 'func byLength(_ words: [String]) -> [String] {\n    return words.sorted { $0.count < $1.count }\n}\n',
  },
];

const types = [
  {
    title: 'Structs',
    text: `A \`struct\` groups values and methods. Swift writes its initializer for you: \`Book(title: "…", year: 1958)\`.

Add a method \`describe()\` to \`Book\` returning \`"Things Fall Apart (1958)"\` for that book.`,
    seed: 'struct Book {\n    let title: String\n    let year: Int\n}\n',
    tests: [
      t('describe() should give "Things Fall Apart (1958)".', '  try check(Book(title: "Things Fall Apart", year: 1958).describe() == "Things Fall Apart (1958)", "use \\\\(title) (\\\\(year))")'),
    ],
    hint: 'func describe() -> String {\n    return "\\(title) (\\(year))"\n}',
    solution: 'struct Book {\n    let title: String\n    let year: Int\n\n    func describe() -> String {\n        return "\\(title) (\\(year))"\n    }\n}\n',
  },
  {
    title: 'mutating methods',
    text: `Structs are values; a method that changes one must be marked \`mutating\`.

Complete \`Account\`: \`deposit(_:)\` adds a positive amount, \`withdraw(_:)\` takes it out only if there is enough and returns whether it did.`,
    seed: 'struct Account {\n    private(set) var balance = 0\n\n    func deposit(_ amount: Int) {\n    }\n\n    func withdraw(_ amount: Int) -> Bool {\n        return false\n    }\n}\n',
    tests: [
      t('Depositing should raise the balance.', '  var a = Account()\n  a.deposit(500)\n  try check(a.balance == 500, "deposit 500 → 500")'),
      t('Withdrawing what is there should work.', '  var a = Account()\n  a.deposit(500)\n  let ok = a.withdraw(200)\n  try check(ok && a.balance == 300, "500 - 200 = 300")'),
      t('Withdrawing too much should fail.', '  var a = Account()\n  a.deposit(100)\n  let ok = a.withdraw(150)\n  try check(!ok && a.balance == 100, "cannot go below zero")'),
    ],
    hint: 'mutating func deposit(_ amount: Int) {\n    if amount > 0 { balance += amount }\n}',
    solution: 'struct Account {\n    private(set) var balance = 0\n\n    mutating func deposit(_ amount: Int) {\n        if amount > 0 { balance += amount }\n    }\n\n    mutating func withdraw(_ amount: Int) -> Bool {\n        if amount <= 0 || amount > balance { return false }\n        balance -= amount\n        return true\n    }\n}\n',
  },
  {
    title: 'Protocols',
    text: `A protocol lists what a type promises to have. Types adopt it after a colon.

Make \`Circle\` and \`Rectangle\` adopt \`Shape\` with their own \`area\`, then write \`totalArea(_:)\`.`,
    seed: 'protocol Shape {\n    var area: Double { get }\n}\n\nstruct Circle {\n    let r: Double\n}\n\nstruct Rectangle {\n    let w: Double\n    let h: Double\n}\n\nfunc totalArea(_ shapes: [Shape]) -> Double {\n    return 0\n}\n',
    tests: [
      t('A 2 × 3 rectangle should have area 6.', '  let s: Any = Rectangle(w: 2, h: 3)\n  try check((s as? Shape)?.area == 6, "Rectangle: Shape, area is w * h")'),
      t('A circle of radius 1 should have area π.', '  let s: Any = Circle(r: 1)\n  try check(abs(((s as? Shape)?.area ?? 0) - Double.pi) < 1e-9, "Circle: Shape, area is Double.pi * r * r")'),
      t('totalArea should add them up.', '  let shapes = [Rectangle(w: 2, h: 3), Rectangle(w: 1, h: 1)] as [Any]\n  try check(totalArea(shapes.compactMap { $0 as? Shape }) == 7, "6 + 1 = 7")'),
    ],
    hint: 'struct Rectangle: Shape {\n    …\n    var area: Double { w * h }\n}',
    solution: 'protocol Shape {\n    var area: Double { get }\n}\n\nstruct Circle: Shape {\n    let r: Double\n    var area: Double { Double.pi * r * r }\n}\n\nstruct Rectangle: Shape {\n    let w: Double\n    let h: Double\n    var area: Double { w * h }\n}\n\nfunc totalArea(_ shapes: [Shape]) -> Double {\n    return shapes.reduce(0) { $0 + $1.area }\n}\n',
  },
  {
    title: 'Enums',
    text: `Swift enums can have methods and are checked exhaustively in a \`switch\`.

Give \`TrafficLight\` a method \`next()\` returning the next light: red → green → yellow → red.`,
    seed: 'enum TrafficLight {\n    case red, yellow, green\n\n    func next() -> TrafficLight {\n        return self\n    }\n}\n',
    tests: [
      t('red.next() should be green.', '  try check(TrafficLight.red.next() == .green, "red → green")'),
      t('green.next() should be yellow.', '  try check(TrafficLight.green.next() == .yellow, "green → yellow")'),
      t('yellow.next() should be red.', '  try check(TrafficLight.yellow.next() == .red, "yellow → red")'),
    ],
    hint: 'switch self {\ncase .red: return .green\n…\n}',
    solution: 'enum TrafficLight {\n    case red, yellow, green\n\n    func next() -> TrafficLight {\n        switch self {\n        case .red: return .green\n        case .green: return .yellow\n        case .yellow: return .red\n        }\n    }\n}\n',
  },
];

const algorithms = [
  {
    title: 'Palindromes',
    text: `Write \`isPalindrome(_ text: String)\` ignoring case and anything that is not a letter or digit (\`text.lowercased().filter { $0.isLetter || $0.isNumber }\`).`,
    seed: 'func isPalindrome(_ text: String) -> Bool {\n    return false\n}\n',
    tests: [
      t('"Racecar" is a palindrome.', '  try check(isPalindrome("Racecar"), "Racecar reads the same both ways")'),
      t('"A man, a plan, a canal: Panama" is a palindrome.', '  try check(isPalindrome("A man, a plan, a canal: Panama"), "ignore spaces and punctuation")'),
      t('"Swift" is not.', '  try check(!isPalindrome("Swift"), "Swift is not a palindrome")'),
    ],
    hint: 'let s = text.lowercased().filter { $0.isLetter || $0.isNumber }\nreturn s == String(s.reversed())',
    solution: 'func isPalindrome(_ text: String) -> Bool {\n    let s = text.lowercased().filter { $0.isLetter || $0.isNumber }\n    return s == String(s.reversed())\n}\n',
  },
  {
    title: 'Binary search',
    text: `Write \`binarySearch(_ items: [Int], _ target: Int)\` returning the index in a sorted array, or \`nil\` when it is missing (the return type is \`Int?\`).`,
    seed: 'func binarySearch(_ items: [Int], _ target: Int) -> Int? {\n    return nil\n}\n',
    tests: [
      t('It should find 7 at index 3.', '  try check(binarySearch([1, 3, 5, 7, 9, 11], 7) == 3, "7 is at index 3")'),
      t('A missing item should give nil.', '  try check(binarySearch([1, 3, 5], 4) == nil, "4 is missing")'),
      { nosrc: 'firstIndex', msg: 'Write the search yourself.' },
    ],
    hint: 'var lo = 0, hi = items.count - 1\nwhile lo <= hi {\n    let mid = (lo + hi) / 2\n    …\n}',
    solution: 'func binarySearch(_ items: [Int], _ target: Int) -> Int? {\n    var lo = 0\n    var hi = items.count - 1\n    while lo <= hi {\n        let mid = (lo + hi) / 2\n        if items[mid] == target { return mid }\n        if items[mid] < target { lo = mid + 1 } else { hi = mid - 1 }\n    }\n    return nil\n}\n',
  },
  {
    title: 'FizzBuzz',
    text: `Write \`fizzBuzz(_ n: Int)\` returning \`[String]\` from 1 to n: \`"Fizz"\` for multiples of 3, \`"Buzz"\` of 5, \`"FizzBuzz"\` of both, otherwise the number as text (\`String(i)\`).`,
    seed: 'func fizzBuzz(_ n: Int) -> [String] {\n    return []\n}\n',
    tests: [
      t('fizzBuzz(5) should be ["1", "2", "Fizz", "4", "Buzz"].', '  try check(fizzBuzz(5) == ["1", "2", "Fizz", "4", "Buzz"], "got \\(fizzBuzz(5))")'),
      t('The 15th item should be FizzBuzz.', '  try check(fizzBuzz(15)[14] == "FizzBuzz", "15 is a multiple of both")'),
    ],
    hint: '(1...n).map { i in i % 15 == 0 ? "FizzBuzz" : i % 3 == 0 ? "Fizz" : … }',
    solution: 'func fizzBuzz(_ n: Int) -> [String] {\n    var out: [String] = []\n    for i in 1...n {\n        if i % 15 == 0 { out.append("FizzBuzz") }\n        else if i % 3 == 0 { out.append("Fizz") }\n        else if i % 5 == 0 { out.append("Buzz") }\n        else { out.append(String(i)) }\n    }\n    return out\n}\n',
  },
  {
    title: 'Fibonacci',
    text: `Write \`fibonacci(_ n: Int)\` returning the first n Fibonacci numbers as an array (0, 1, 1, 2, 3…), with a loop.`,
    seed: 'func fibonacci(_ n: Int) -> [Int] {\n    return []\n}\n',
    tests: [
      t('fibonacci(8) should be [0, 1, 1, 2, 3, 5, 8, 13].', '  try check(fibonacci(8) == [0, 1, 1, 2, 3, 5, 8, 13], "got \\(fibonacci(8))")'),
      t('fibonacci(0) should be [].', '  try check(fibonacci(0) == [], "no numbers")'),
    ],
    hint: 'var out: [Int] = []\nvar a = 0, b = 1\nfor _ in 0..<n { out.append(a); (a, b) = (b, a + b) }',
    solution: 'func fibonacci(_ n: Int) -> [Int] {\n    var out: [Int] = []\n    var a = 0\n    var b = 1\n    for _ in 0..<n {\n        out.append(a)\n        (a, b) = (b, a + b)\n    }\n    return out\n}\n',
  },
];

export const SWIFT = {
  id: 'swift',
  title: 'Swift Programming',
  short: 'Swift',
  lang: 'swift',
  file: 'main.swift',
  remote: true,
  blurb: 'The language of Apple platforms: constants and optionals, switch, arrays and dictionaries with closures, structs, protocols and enums, then algorithms. Checked by a real Swift compiler.',
  sections: [
    { id: 'basics', title: 'Swift basics', blurb: 'print, let and var, interpolation, switch and optionals.', steps: basics },
    { id: 'collections', title: 'Loops and collections', blurb: 'Ranges, arrays, map/filter/reduce, dictionaries and sorting.', steps: collections },
    { id: 'types', title: 'Structs, protocols and enums', blurb: 'Methods, mutating, protocols and enums.', steps: types },
    { id: 'algorithms', title: 'Algorithm challenges', blurb: 'Palindromes, binary search, FizzBuzz and Fibonacci.', steps: algorithms },
  ],
};

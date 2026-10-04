/* ============================================================
   Code Tutor — C++

   The learner writes functions, structs and classes (no main: the
   tests supply it). Tests are C++ statements using check(cond, msg)
   and out([]{ … }) to capture printing; compiled as C++17 on Wandbox.
   ============================================================ */

const t = (text, test) => [text, test];
const src = (re, msg) => ({ src: re, msg });
const nosrc = (re, msg) => ({ nosrc: re, msg });

const basics = [
  {
    title: 'Hello, C++',
    text: `\`#include <iostream>\` brings in input and output. \`std::cout << "text" << std::endl;\` prints a line.

Inside \`hello()\`, print exactly \`Hello, World!\` followed by a newline.`,
    seed: '#include <iostream>\n\nvoid hello() {\n  \n}\n',
    tests: [t('hello() should print Hello, World!', 'check(out([] { hello(); }) == "Hello, World!\\n", "hello() should print exactly Hello, World! and a newline");')],
    hint: 'std::cout << "Hello, World!" << std::endl;',
    solution: '#include <iostream>\n\nvoid hello() {\n  std::cout << "Hello, World!" << std::endl;\n}\n',
  },
  {
    title: 'Types and arithmetic',
    text: `C++ is typed: \`int\`, \`double\`, \`bool\`, \`char\`, and \`std::string\` from \`<string>\`. Dividing two \`int\`s drops the remainder; \`%\` gives it.

Write \`share(total, people)\` (whole part) and \`leftover(total, people)\` (remainder).`,
    seed: 'int share(int total, int people) {\n  return 0;\n}\n\nint leftover(int total, int people) {\n  return 0;\n}\n',
    tests: [
      t('share(17, 5) should be 3.', 'check(share(17, 5) == 3, "17 / 5 is 3");'),
      t('leftover(17, 5) should be 2.', 'check(leftover(17, 5) == 2, "17 % 5 is 2");'),
    ],
    hint: 'return total / people;  …  return total % people;',
    solution: 'int share(int total, int people) {\n  return total / people;\n}\n\nint leftover(int total, int people) {\n  return total % people;\n}\n',
  },
  {
    title: 'Strings',
    text: `\`std::string\` holds text: \`+\` joins, \`.size()\` counts characters, \`==\` compares text.

Write \`greet(name)\` returning \`"Hello, <name>!"\`.`,
    seed: '#include <string>\n\nstd::string greet(const std::string& name) {\n  return "";\n}\n',
    tests: [
      t('greet("Ada") should be "Hello, Ada!".', 'check(greet("Ada") == "Hello, Ada!", "got " + greet("Ada"));'),
      t('greet("Tunde") should be "Hello, Tunde!".', 'check(greet("Tunde") == "Hello, Tunde!", "got " + greet("Tunde"));'),
    ],
    hint: 'return "Hello, " + name + "!";',
    solution: '#include <string>\n\nstd::string greet(const std::string& name) {\n  return "Hello, " + name + "!";\n}\n',
  },
  {
    title: 'if and else',
    text: `Write \`grade(score)\` returning \`'A'\` for 70+, \`'B'\` for 60–69, \`'C'\` for 50–59 and \`'F'\` otherwise. A \`char\` uses single quotes.`,
    seed: 'char grade(int score) {\n  return \' \';\n}\n',
    tests: [
      t("grade(85) should be 'A'.", "check(grade(85) == 'A', \"85 is an A\");"),
      t("grade(60) should be 'B'.", "check(grade(60) == 'B', \"60 is a B\");"),
      t("grade(10) should be 'F'.", "check(grade(10) == 'F', \"10 is an F\");"),
    ],
    hint: "if (score >= 70) return 'A';",
    solution: "char grade(int score) {\n  if (score >= 70) return 'A';\n  if (score >= 60) return 'B';\n  if (score >= 50) return 'C';\n  return 'F';\n}\n",
  },
  {
    title: 'References',
    text: `By default C++ copies arguments. A reference parameter (\`int& x\`) lets a function change the caller's variable.

Write \`swapValues(a, b)\` that swaps two ints in place.`,
    seed: 'void swapValues(int a, int b) {\n}\n',
    tests: [
      t('After swapValues(x, y), x and y should be swapped.', 'int x = 1, y = 2; swapValues(x, y); check(x == 2 && y == 1, "take the parameters by reference: int& a, int& b");'),
    ],
    hint: 'void swapValues(int& a, int& b) {\n  int tmp = a; a = b; b = tmp;\n}',
    solution: 'void swapValues(int& a, int& b) {\n  int tmp = a;\n  a = b;\n  b = tmp;\n}\n',
  },
];

const loops = [
  {
    title: 'for loops',
    text: `Write \`sumTo(n)\` that adds 1 + 2 + … + n with a \`for\` loop.`,
    seed: 'int sumTo(int n) {\n  return 0;\n}\n',
    tests: [
      t('sumTo(4) should be 10.', 'check(sumTo(4) == 10, "1+2+3+4 is 10");'),
      t('sumTo(100) should be 5050.', 'check(sumTo(100) == 5050, "sumTo(100) is 5050");'),
      src('for\\s*\\(', 'Use a for loop.'),
    ],
    hint: 'int total = 0;\nfor (int i = 1; i <= n; i++) total += i;',
    solution: 'int sumTo(int n) {\n  int total = 0;\n  for (int i = 1; i <= n; i++) total += i;\n  return total;\n}\n',
  },
  {
    title: 'std::vector',
    text: `\`std::vector<int>\` (from \`<vector>\`) is a resizable array: \`v.push_back(x)\`, \`v.size()\`, \`v[0]\`, and \`for (int x : v)\` to walk it.

Write \`evens(nums)\` returning a new vector of the even numbers.`,
    seed: '#include <vector>\n\nstd::vector<int> evens(const std::vector<int>& nums) {\n  return {};\n}\n',
    tests: [
      t('evens({1, 2, 3, 4, 6}) should be {2, 4, 6}.', 'check(evens({1, 2, 3, 4, 6}) == std::vector<int>({2, 4, 6}), "keep the even numbers");'),
      t('evens({1, 3}) should be empty.', 'check(evens({1, 3}).empty(), "no even numbers");'),
    ],
    hint: 'std::vector<int> out;\nfor (int n : nums) if (n % 2 == 0) out.push_back(n);',
    solution: '#include <vector>\n\nstd::vector<int> evens(const std::vector<int>& nums) {\n  std::vector<int> out;\n  for (int n : nums) if (n % 2 == 0) out.push_back(n);\n  return out;\n}\n',
  },
  {
    title: 'while loops',
    text: `Write \`countDigits(n)\` returning how many digits a positive number has, with a \`while\` loop.`,
    seed: 'int countDigits(int n) {\n  return 0;\n}\n',
    tests: [
      t('countDigits(7) should be 1.', 'check(countDigits(7) == 1, "7 has one digit");'),
      t('countDigits(2026) should be 4.', 'check(countDigits(2026) == 4, "2026 has four digits");'),
      src('while\\s*\\(', 'Use a while loop.'),
    ],
    hint: 'int digits = 1;\nwhile (n >= 10) { n /= 10; digits++; }',
    solution: 'int countDigits(int n) {\n  int digits = 1;\n  while (n >= 10) {\n    n /= 10;\n    digits++;\n  }\n  return digits;\n}\n',
  },
  {
    title: 'The standard algorithms',
    text: `\`<algorithm>\` has ready-made loops: \`std::sort(v.begin(), v.end())\`, \`std::max_element\`, \`std::count\`, \`std::reverse\`… and \`<numeric>\` has \`std::accumulate\`.

Write \`sorted(nums)\` returning a sorted copy (the parameter is already a copy) and \`total(nums)\` using \`std::accumulate\`.`,
    seed: '#include <vector>\n#include <algorithm>\n#include <numeric>\n\nstd::vector<int> sorted(std::vector<int> nums) {\n  return nums;\n}\n\nint total(const std::vector<int>& nums) {\n  return 0;\n}\n',
    tests: [
      t('sorted({3, 1, 2}) should be {1, 2, 3}.', 'check(sorted({3, 1, 2}) == std::vector<int>({1, 2, 3}), "use std::sort");'),
      t('total({1500, 800, 2750}) should be 5050.', 'check(total({1500, 800, 2750}) == 5050, "use std::accumulate(begin, end, 0)");'),
      src('std::accumulate', 'Use std::accumulate.'),
    ],
    hint: 'std::sort(nums.begin(), nums.end());\nreturn std::accumulate(nums.begin(), nums.end(), 0);',
    solution: '#include <vector>\n#include <algorithm>\n#include <numeric>\n\nstd::vector<int> sorted(std::vector<int> nums) {\n  std::sort(nums.begin(), nums.end());\n  return nums;\n}\n\nint total(const std::vector<int>& nums) {\n  return std::accumulate(nums.begin(), nums.end(), 0);\n}\n',
  },
  {
    title: 'std::map',
    text: `\`std::map<std::string, int>\` keeps keys in order; \`counts[word]++\` creates a missing key at 0 and adds one.

Write \`wordCount(text)\` counting each word. Read words with \`std::istringstream in(text); while (in >> w)\`.`,
    seed: '#include <map>\n#include <string>\n#include <sstream>\n\nstd::map<std::string, int> wordCount(const std::string& text) {\n  return {};\n}\n',
    tests: [
      t('wordCount("a b a") should be {a: 2, b: 1}.', 'auto m = wordCount("a b a"); check(m.size() == 2 && m["a"] == 2 && m["b"] == 1, "count every word");'),
    ],
    hint: 'std::map<std::string, int> counts;\nstd::istringstream in(text);\nstd::string w;\nwhile (in >> w) counts[w]++;',
    solution: '#include <map>\n#include <string>\n#include <sstream>\n\nstd::map<std::string, int> wordCount(const std::string& text) {\n  std::map<std::string, int> counts;\n  std::istringstream in(text);\n  std::string w;\n  while (in >> w) counts[w]++;\n  return counts;\n}\n',
  },
];

const types = [
  {
    title: 'Structs',
    text: `A \`struct\` groups values: \`struct Point { double x, y; };\`.

Write \`distance(a, b)\` returning the distance between two points (\`std::sqrt\` from \`<cmath>\`).`,
    seed: '#include <cmath>\n\nstruct Point {\n  double x, y;\n};\n\ndouble distance(Point a, Point b) {\n  return 0;\n}\n',
    tests: [
      t('distance({0,0}, {3,4}) should be 5.', 'check(std::abs(distance({0, 0}, {3, 4}) - 5) < 1e-9, "the 3-4-5 triangle");'),
    ],
    hint: 'double dx = a.x - b.x, dy = a.y - b.y;\nreturn std::sqrt(dx * dx + dy * dy);',
    solution: '#include <cmath>\n\nstruct Point {\n  double x, y;\n};\n\ndouble distance(Point a, Point b) {\n  double dx = a.x - b.x, dy = a.y - b.y;\n  return std::sqrt(dx * dx + dy * dy);\n}\n',
  },
  {
    title: 'Classes',
    text: `A \`class\` keeps its data \`private\` and offers \`public\` methods. Methods that do not change the object are marked \`const\`.

Complete \`Account\`: \`deposit\` adds positive amounts, \`withdraw\` only takes out what is there (returning true or false), \`balance()\` reports.`,
    seed: 'class Account {\n  int bal = 0;\npublic:\n  void deposit(int amount) {}\n  bool withdraw(int amount) { return false; }\n  int balance() const { return bal; }\n};\n',
    tests: [
      t('Depositing should raise the balance.', 'Account a; a.deposit(500); check(a.balance() == 500, "deposit 500 → 500");'),
      t('Withdrawing what is there should work.', 'Account a; a.deposit(500); check(a.withdraw(200) && a.balance() == 300, "500 - 200 = 300");'),
      t('Withdrawing too much should fail.', 'Account a; a.deposit(100); check(!a.withdraw(150) && a.balance() == 100, "cannot go below zero");'),
    ],
    hint: 'void deposit(int amount) { if (amount > 0) bal += amount; }',
    solution: 'class Account {\n  int bal = 0;\npublic:\n  void deposit(int amount) { if (amount > 0) bal += amount; }\n  bool withdraw(int amount) {\n    if (amount <= 0 || amount > bal) return false;\n    bal -= amount;\n    return true;\n  }\n  int balance() const { return bal; }\n};\n',
  },
  {
    title: 'Virtual functions',
    text: `A base class with \`virtual\` methods lets each derived class answer in its own way, called through a pointer or reference to the base.

Make \`Circle\` and \`Rectangle\` derive from \`Shape\` and \`override\` \`area()\`.`,
    seed: 'struct Shape {\n  virtual double area() const { return 0; }\n  virtual ~Shape() = default;\n};\n\nstruct Circle : Shape {\n  double r;\n  Circle(double r) : r(r) {}\n};\n\nstruct Rectangle : Shape {\n  double w, h;\n  Rectangle(double w, double h) : w(w), h(h) {}\n};\n',
    tests: [
      t('A 2 × 3 rectangle should have area 6.', 'Rectangle rect(2, 3); const Shape& s = rect; check(s.area() == 6, "w * h");'),
      t('A circle of radius 1 should have area π.', 'Circle c(1); const Shape& s = c; check(s.area() > 3.14159 && s.area() < 3.1416, "3.14159265 * r * r");'),
      src('override', 'Mark the methods override.'),
    ],
    hint: 'double area() const override { return w * h; }',
    solution: 'struct Shape {\n  virtual double area() const { return 0; }\n  virtual ~Shape() = default;\n};\n\nstruct Circle : Shape {\n  double r;\n  Circle(double r) : r(r) {}\n  double area() const override { return 3.14159265358979 * r * r; }\n};\n\nstruct Rectangle : Shape {\n  double w, h;\n  Rectangle(double w, double h) : w(w), h(h) {}\n  double area() const override { return w * h; }\n};\n',
  },
  {
    title: 'Templates',
    text: `A template writes one function for many types: \`template <typename T> T biggest(T a, T b)\`.

Write \`biggest(a, b)\` as a template so it works for ints, doubles and strings.`,
    seed: 'int biggest(int a, int b) {\n  return a;\n}\n',
    tests: [
      t('biggest(3, 9) should be 9.', 'check(biggest(3, 9) == 9, "9 is bigger");'),
      t('biggest(2.5, 1.5) should be 2.5.', 'check(biggest(2.5, 1.5) == 2.5, "works for double");'),
      t('biggest of two strings should compare them.', 'check(biggest(std::string("apple"), std::string("pear")) == "pear", "works for std::string");'),
    ],
    hint: 'template <typename T>\nT biggest(T a, T b) {\n  return a > b ? a : b;\n}',
    solution: 'template <typename T>\nT biggest(T a, T b) {\n  return a > b ? a : b;\n}\n',
  },
];

const algorithms = [
  {
    title: 'Palindromes',
    text: `Write \`isPalindrome(text)\` ignoring case and anything that is not a letter or digit (\`std::isalnum\`, \`std::tolower\` from \`<cctype>\`).`,
    seed: '#include <string>\n#include <cctype>\n\nbool isPalindrome(const std::string& text) {\n  return false;\n}\n',
    tests: [
      t('"Racecar" is a palindrome.', 'check(isPalindrome("Racecar"), "Racecar reads the same both ways");'),
      t('"A man, a plan, a canal: Panama" is a palindrome.', 'check(isPalindrome("A man, a plan, a canal: Panama"), "ignore spaces and punctuation");'),
      t('"C++" is not.', 'check(!isPalindrome("Cpp"), "Cpp is not a palindrome");'),
    ],
    hint: 'std::string s;\nfor (char c : text) if (std::isalnum((unsigned char) c)) s += std::tolower((unsigned char) c);\nreturn std::string(s.rbegin(), s.rend()) == s;',
    solution: '#include <string>\n#include <cctype>\n\nbool isPalindrome(const std::string& text) {\n  std::string s;\n  for (char c : text) if (std::isalnum((unsigned char) c)) s += (char) std::tolower((unsigned char) c);\n  return std::string(s.rbegin(), s.rend()) == s;\n}\n',
  },
  {
    title: 'Binary search',
    text: `Write \`binarySearch(items, target)\` on a sorted vector, returning the index or \`-1\`, without \`std::binary_search\` or \`std::lower_bound\`.`,
    seed: '#include <vector>\n\nint binarySearch(const std::vector<int>& items, int target) {\n  return -1;\n}\n',
    tests: [
      t('It should find 7 at index 3.', 'check(binarySearch({1, 3, 5, 7, 9, 11}, 7) == 3, "7 is at index 3");'),
      t('A missing item should give -1.', 'check(binarySearch({1, 3, 5}, 4) == -1, "4 is missing");'),
      nosrc('binary_search|lower_bound', 'Write the search yourself.'),
    ],
    hint: 'int lo = 0, hi = (int) items.size() - 1;\nwhile (lo <= hi) { int mid = lo + (hi - lo) / 2; … }',
    solution: '#include <vector>\n\nint binarySearch(const std::vector<int>& items, int target) {\n  int lo = 0, hi = (int) items.size() - 1;\n  while (lo <= hi) {\n    int mid = lo + (hi - lo) / 2;\n    if (items[mid] == target) return mid;\n    if (items[mid] < target) lo = mid + 1;\n    else hi = mid - 1;\n  }\n  return -1;\n}\n',
  },
  {
    title: 'Fibonacci with long long',
    text: `\`int\` overflows past about 2.1 billion. \`long long\` holds up to about 9.2 × 10¹⁸.

Write \`fibonacci(n)\` (fibonacci(0) = 0) returning \`long long\`, with a loop.`,
    seed: 'long long fibonacci(int n) {\n  return 0;\n}\n',
    tests: [
      t('fibonacci(10) should be 55.', 'check(fibonacci(10) == 55, "fibonacci(10) is 55");'),
      t('fibonacci(90) should be 2880067194370816120.', 'check(fibonacci(90) == 2880067194370816120LL, "use long long and a loop");'),
    ],
    hint: 'long long a = 0, b = 1;\nfor (int i = 0; i < n; i++) { long long next = a + b; a = b; b = next; }\nreturn a;',
    solution: 'long long fibonacci(int n) {\n  long long a = 0, b = 1;\n  for (int i = 0; i < n; i++) {\n    long long next = a + b;\n    a = b;\n    b = next;\n  }\n  return a;\n}\n',
  },
  {
    title: 'Sum of primes',
    text: `Write \`sumPrimes(n)\` adding every prime up to and including n. Check divisors only up to the square root (\`d * d <= x\`).`,
    seed: 'long long sumPrimes(int n) {\n  return 0;\n}\n',
    tests: [
      t('sumPrimes(10) should be 17.', 'check(sumPrimes(10) == 17, "2 + 3 + 5 + 7 = 17");'),
      t('sumPrimes(977) should be 73156.', 'check(sumPrimes(977) == 73156, "got " + std::to_string(sumPrimes(977)));'),
    ],
    hint: 'for (int x = 2; x <= n; x++) { bool prime = true; for (int d = 2; d * d <= x; d++) if (x % d == 0) { prime = false; break; } if (prime) sum += x; }',
    solution: 'long long sumPrimes(int n) {\n  long long sum = 0;\n  for (int x = 2; x <= n; x++) {\n    bool prime = true;\n    for (int d = 2; d * d <= x; d++) {\n      if (x % d == 0) { prime = false; break; }\n    }\n    if (prime) sum += x;\n  }\n  return sum;\n}\n',
  },
];

export const CPP = {
  id: 'cpp',
  title: 'C++ Programming',
  short: 'C++',
  lang: 'cpp',
  file: 'main.cpp',
  remote: true,
  blurb: 'Modern C++17: types and references, loops, vectors and the standard algorithms, maps, structs, classes, virtual functions and templates, then algorithms. Checked by a real C++ compiler.',
  sections: [
    { id: 'basics', title: 'C++ basics', blurb: 'Printing, types, strings, if and references.', steps: basics },
    { id: 'loops', title: 'Loops and the standard library', blurb: 'for, while, std::vector, <algorithm> and std::map.', steps: loops },
    { id: 'types', title: 'Structs, classes and templates', blurb: 'Structs, encapsulation, virtual functions and templates.', steps: types },
    { id: 'algorithms', title: 'Algorithm challenges', blurb: 'Palindromes, binary search, Fibonacci and primes.', steps: algorithms },
  ],
};

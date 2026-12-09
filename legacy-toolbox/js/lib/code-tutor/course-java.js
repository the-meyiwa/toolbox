/* ============================================================
   Code Tutor — Java

   The learner writes a class called Solution. Tests are Java
   statements run against it with check(cond, msg) and out(() -> …),
   compiled on Wandbox (lib/code-tutor/compiled.js).
   ============================================================ */

const t = (text, test) => [text, test];
const src = (re, msg) => ({ src: re, msg });
const nosrc = (re, msg) => ({ nosrc: re, msg });

const basics = [
  {
    title: 'Hello, Java',
    text: `Java code lives in classes, and work is done in methods. \`System.out.println(…)\` prints a line.

Inside \`hello()\`, print exactly \`Hello, World!\`.`,
    seed: 'class Solution {\n  static void hello() {\n    \n  }\n}\n',
    tests: [t('hello() should print Hello, World!', 'check(out(() -> Solution.hello()).equals("Hello, World!\\n"), "hello() should print exactly Hello, World!");')],
    hint: 'System.out.println("Hello, World!");',
    solution: 'class Solution {\n  static void hello() {\n    System.out.println("Hello, World!");\n  }\n}\n',
  },
  {
    title: 'Variables and types',
    text: `Java variables have a type: \`int\` for whole numbers, \`double\` for decimals, \`boolean\`, \`char\` and \`String\` for text.

Give the three fields their values: \`city\` is \`"Lagos"\`, \`year\` is \`2026\` and \`price\` is \`1500.5\`.`,
    seed: 'class Solution {\n  static String city;\n  static int year;\n  static double price;\n}\n',
    tests: [
      t('city should be "Lagos".', 'check("Lagos".equals(Solution.city), "city should be \\"Lagos\\"");'),
      t('year should be 2026.', 'check(Solution.year == 2026, "year should be 2026");'),
      t('price should be 1500.5.', 'check(Solution.price == 1500.5, "price should be 1500.5");'),
    ],
    hint: 'static String city = "Lagos";',
    solution: 'class Solution {\n  static String city = "Lagos";\n  static int year = 2026;\n  static double price = 1500.5;\n}\n',
  },
  {
    title: 'Integer division',
    text: `Dividing two \`int\`s throws away the remainder: \`17 / 5\` is \`3\`. \`%\` gives the remainder, and making one side a \`double\` gives a decimal answer.

Write \`share(total, people)\` returning how many each person gets (whole number), and \`leftover(total, people)\` returning what is left.`,
    seed: 'class Solution {\n  static int share(int total, int people) {\n    return 0;\n  }\n  static int leftover(int total, int people) {\n    return 0;\n  }\n}\n',
    tests: [
      t('share(17, 5) should be 3.', 'check(Solution.share(17, 5) == 3, "17 / 5 is 3");'),
      t('leftover(17, 5) should be 2.', 'check(Solution.leftover(17, 5) == 2, "17 % 5 is 2");'),
      t('share(100, 4) should be 25 with nothing left over.', 'check(Solution.share(100, 4) == 25 && Solution.leftover(100, 4) == 0, "100 shares into 25 each");'),
    ],
    hint: 'return total / people;  …  return total % people;',
    solution: 'class Solution {\n  static int share(int total, int people) {\n    return total / people;\n  }\n  static int leftover(int total, int people) {\n    return total % people;\n  }\n}\n',
  },
  {
    title: 'Comparing strings',
    text: `\`==\` asks whether two objects are the *same object*. For text, compare with \`a.equals(b)\` (or \`equalsIgnoreCase\`).

Write \`isLagos(city)\` that is true when \`city\` is \`"lagos"\` in any case.`,
    seed: 'class Solution {\n  static boolean isLagos(String city) {\n    return city == "Lagos";\n  }\n}\n',
    tests: [
      t('isLagos("LAGOS") should be true.', 'check(Solution.isLagos("LAGOS"), "case should not matter");'),
      t('isLagos(new String("Lagos")) should be true.', 'check(Solution.isLagos(new String("Lagos")), "compare text with equals, not ==");'),
      t('isLagos("Abuja") should be false.', 'check(!Solution.isLagos("Abuja"), "Abuja is not Lagos");'),
    ],
    hint: 'return city.equalsIgnoreCase("Lagos");',
    solution: 'class Solution {\n  static boolean isLagos(String city) {\n    return city.equalsIgnoreCase("Lagos");\n  }\n}\n',
  },
  {
    title: 'if and else',
    text: `Write \`grade(score)\` returning \`"A"\` for 70 and above, \`"B"\` for 60–69, \`"C"\` for 50–59 and \`"F"\` below 50.`,
    seed: 'class Solution {\n  static String grade(int score) {\n    return "";\n  }\n}\n',
    tests: [
      t('grade(85) should be "A".', 'check(Solution.grade(85).equals("A"), "85 is an A");'),
      t('grade(60) should be "B".', 'check(Solution.grade(60).equals("B"), "60 is a B");'),
      t('grade(55) should be "C".', 'check(Solution.grade(55).equals("C"), "55 is a C");'),
      t('grade(10) should be "F".', 'check(Solution.grade(10).equals("F"), "10 is an F");'),
    ],
    hint: 'if (score >= 70) return "A";\nelse if (score >= 60) return "B";',
    solution: 'class Solution {\n  static String grade(int score) {\n    if (score >= 70) return "A";\n    else if (score >= 60) return "B";\n    else if (score >= 50) return "C";\n    else return "F";\n  }\n}\n',
  },
];

const loops = [
  {
    title: 'for loops',
    text: `\`for (int i = 1; i <= n; i++) { … }\` repeats with a counter.

Write \`sumTo(n)\` that adds 1 + 2 + … + n.`,
    seed: 'class Solution {\n  static int sumTo(int n) {\n    return 0;\n  }\n}\n',
    tests: [
      t('sumTo(4) should be 10.', 'check(Solution.sumTo(4) == 10, "1+2+3+4 is 10");'),
      t('sumTo(100) should be 5050.', 'check(Solution.sumTo(100) == 5050, "sumTo(100) is 5050");'),
      src('for\\s*\\(', 'Use a for loop.'),
    ],
    hint: 'int total = 0;\nfor (int i = 1; i <= n; i++) total += i;\nreturn total;',
    solution: 'class Solution {\n  static int sumTo(int n) {\n    int total = 0;\n    for (int i = 1; i <= n; i++) total += i;\n    return total;\n  }\n}\n',
  },
  {
    title: 'Arrays',
    text: `An array has a fixed length: \`int[] nums = {3, 1, 4};\`. \`nums.length\` is its size and \`nums[0]\` its first item.

Write \`max(nums)\` returning the largest number in the array.`,
    seed: 'class Solution {\n  static int max(int[] nums) {\n    return 0;\n  }\n}\n',
    tests: [
      t('max({3, 9, 2}) should be 9.', 'check(Solution.max(new int[]{3, 9, 2}) == 9, "the largest is 9");'),
      t('max({-5, -2, -8}) should be -2.', 'check(Solution.max(new int[]{-5, -2, -8}) == -2, "start from the first item, not 0");'),
    ],
    hint: 'int best = nums[0];\nfor (int n : nums) if (n > best) best = n;',
    solution: 'class Solution {\n  static int max(int[] nums) {\n    int best = nums[0];\n    for (int n : nums) if (n > best) best = n;\n    return best;\n  }\n}\n',
  },
  {
    title: 'while loops',
    text: `A \`while\` loop repeats while its condition is true.

Write \`countDigits(n)\` returning how many digits a positive number has (divide by 10 until it is below 10).`,
    seed: 'class Solution {\n  static int countDigits(int n) {\n    return 0;\n  }\n}\n',
    tests: [
      t('countDigits(7) should be 1.', 'check(Solution.countDigits(7) == 1, "7 has one digit");'),
      t('countDigits(2026) should be 4.', 'check(Solution.countDigits(2026) == 4, "2026 has four digits");'),
      src('while\\s*\\(', 'Use a while loop.'),
    ],
    hint: 'int digits = 1;\nwhile (n >= 10) { n /= 10; digits++; }',
    solution: 'class Solution {\n  static int countDigits(int n) {\n    int digits = 1;\n    while (n >= 10) {\n      n /= 10;\n      digits++;\n    }\n    return digits;\n  }\n}\n',
  },
  {
    title: 'StringBuilder',
    text: `Strings never change; joining them in a loop makes a new string each time. \`StringBuilder\` builds text efficiently: \`sb.append(x)\`, then \`sb.toString()\`.

Write \`reverse(s)\` returning the text backwards (\`StringBuilder\` has a \`reverse()\` method).`,
    seed: 'class Solution {\n  static String reverse(String s) {\n    return s;\n  }\n}\n',
    tests: [
      t('reverse("hello") should be "olleh".', 'check(Solution.reverse("hello").equals("olleh"), "hello backwards is olleh");'),
      t('reverse("") should be "".', 'check(Solution.reverse("").equals(""), "an empty string stays empty");'),
    ],
    hint: 'return new StringBuilder(s).reverse().toString();',
    solution: 'class Solution {\n  static String reverse(String s) {\n    return new StringBuilder(s).reverse().toString();\n  }\n}\n',
  },
  {
    title: 'FizzBuzz',
    text: `Write \`fizzBuzz(n)\` returning a \`String[]\` from 1 to n where multiples of 3 are \`"Fizz"\`, of 5 \`"Buzz"\`, of both \`"FizzBuzz"\`, and other numbers are their digits (\`String.valueOf(i)\`).`,
    seed: 'class Solution {\n  static String[] fizzBuzz(int n) {\n    return new String[0];\n  }\n}\n',
    tests: [
      t('fizzBuzz(5) should be [1, 2, Fizz, 4, Buzz].', 'check(Arrays.equals(Solution.fizzBuzz(5), new String[]{"1", "2", "Fizz", "4", "Buzz"}), "got " + Arrays.toString(Solution.fizzBuzz(5)));'),
      t('The 15th item should be FizzBuzz.', 'check(Solution.fizzBuzz(15)[14].equals("FizzBuzz"), "15 is a multiple of both");'),
    ],
    hint: 'String[] out = new String[n];\nfor (int i = 1; i <= n; i++) out[i - 1] = i % 15 == 0 ? "FizzBuzz" : …',
    solution: 'class Solution {\n  static String[] fizzBuzz(int n) {\n    String[] out = new String[n];\n    for (int i = 1; i <= n; i++) {\n      if (i % 15 == 0) out[i - 1] = "FizzBuzz";\n      else if (i % 3 == 0) out[i - 1] = "Fizz";\n      else if (i % 5 == 0) out[i - 1] = "Buzz";\n      else out[i - 1] = String.valueOf(i);\n    }\n    return out;\n  }\n}\n',
  },
];

const collections = [
  {
    title: 'ArrayList',
    text: `\`ArrayList\` is a list that grows: \`List<String> names = new ArrayList<>();\`, \`names.add(x)\`, \`names.size()\`, \`names.get(0)\`.

Write \`evens(nums)\` returning a new \`List<Integer>\` of the even numbers in the array.`,
    seed: 'import java.util.*;\n\nclass Solution {\n  static List<Integer> evens(int[] nums) {\n    return new ArrayList<>();\n  }\n}\n',
    tests: [
      t('evens({1, 2, 3, 4, 6}) should be [2, 4, 6].', 'check(Solution.evens(new int[]{1, 2, 3, 4, 6}).equals(List.of(2, 4, 6)), "got " + Solution.evens(new int[]{1, 2, 3, 4, 6}));'),
      t('evens({1, 3}) should be empty.', 'check(Solution.evens(new int[]{1, 3}).isEmpty(), "no even numbers");'),
    ],
    hint: 'List<Integer> out = new ArrayList<>();\nfor (int n : nums) if (n % 2 == 0) out.add(n);',
    solution: 'import java.util.*;\n\nclass Solution {\n  static List<Integer> evens(int[] nums) {\n    List<Integer> out = new ArrayList<>();\n    for (int n : nums) if (n % 2 == 0) out.add(n);\n    return out;\n  }\n}\n',
  },
  {
    title: 'HashMap',
    text: `A \`Map\` stores values by key: \`map.put(k, v)\`, \`map.get(k)\`, \`map.getOrDefault(k, 0)\`.

Write \`wordCount(text)\` returning how many times each word appears (split on spaces with \`text.split(" ")\`).`,
    seed: 'import java.util.*;\n\nclass Solution {\n  static Map<String, Integer> wordCount(String text) {\n    return new HashMap<>();\n  }\n}\n',
    tests: [
      t('wordCount("a b a") should be {a=2, b=1}.', 'check(Solution.wordCount("a b a").equals(Map.of("a", 2, "b", 1)), "got " + Solution.wordCount("a b a"));'),
    ],
    hint: 'for (String w : text.split(" ")) counts.put(w, counts.getOrDefault(w, 0) + 1);',
    solution: 'import java.util.*;\n\nclass Solution {\n  static Map<String, Integer> wordCount(String text) {\n    Map<String, Integer> counts = new HashMap<>();\n    for (String w : text.split(" ")) counts.put(w, counts.getOrDefault(w, 0) + 1);\n    return counts;\n  }\n}\n',
  },
  {
    title: 'Sorting',
    text: `\`Collections.sort(list)\` sorts a list in place; \`list.sort(Comparator.comparing(…))\` sorts by a key. Copy first if you must not change the original: \`new ArrayList<>(list)\`.

Write \`byLength(words)\` returning a new list sorted from shortest to longest.`,
    seed: 'import java.util.*;\n\nclass Solution {\n  static List<String> byLength(List<String> words) {\n    return words;\n  }\n}\n',
    tests: [
      t('byLength([banana, fig, kiwi]) should be [fig, kiwi, banana].', 'check(Solution.byLength(List.of("banana", "fig", "kiwi")).equals(List.of("fig", "kiwi", "banana")), "shortest first");'),
      t('The original list should not change.', 'List<String> w = new ArrayList<>(List.of("ccc", "a")); Solution.byLength(w); check(w.equals(List.of("ccc", "a")), "sort a copy");'),
    ],
    hint: 'List<String> out = new ArrayList<>(words);\nout.sort(Comparator.comparing(String::length));',
    solution: 'import java.util.*;\n\nclass Solution {\n  static List<String> byLength(List<String> words) {\n    List<String> out = new ArrayList<>(words);\n    out.sort(Comparator.comparing(String::length));\n    return out;\n  }\n}\n',
  },
  {
    title: 'Streams',
    text: `Streams chain operations on a collection: \`list.stream().filter(…).map(…).collect(…)\`, or \`.mapToInt(…).sum()\`.

Write \`totalOfSquares(nums)\` returning the sum of the squares of a \`List<Integer>\`, using a stream.`,
    seed: 'import java.util.*;\n\nclass Solution {\n  static int totalOfSquares(List<Integer> nums) {\n    return 0;\n  }\n}\n',
    tests: [
      t('totalOfSquares([1, 2, 3]) should be 14.', 'check(Solution.totalOfSquares(List.of(1, 2, 3)) == 14, "1 + 4 + 9 is 14");'),
      src('\\.stream\\(\\)', 'Use a stream.'),
    ],
    hint: 'return nums.stream().mapToInt(n -> n * n).sum();',
    solution: 'import java.util.*;\n\nclass Solution {\n  static int totalOfSquares(List<Integer> nums) {\n    return nums.stream().mapToInt(n -> n * n).sum();\n  }\n}\n',
  },
];

const classes = [
  {
    title: 'A class with fields',
    text: `A class is a blueprint for objects. Its constructor sets the fields when you write \`new\`.

Complete the class \`Book\`: a constructor that stores \`title\` and \`year\`, and a method \`describe()\` returning \`"Things Fall Apart (1958)"\` for that book.`,
    seed: 'class Book {\n  String title;\n  int year;\n\n  Book(String title, int year) {\n  }\n\n  String describe() {\n    return "";\n  }\n}\n\nclass Solution {}\n',
    tests: [
      t('describe() should give "Things Fall Apart (1958)".', 'check(new Book("Things Fall Apart", 1958).describe().equals("Things Fall Apart (1958)"), "got " + new Book("Things Fall Apart", 1958).describe());'),
      t('The constructor should store the fields.', 'Book b = new Book("Purple Hibiscus", 2003); check(b.title.equals("Purple Hibiscus") && b.year == 2003, "use this.title = title");'),
    ],
    hint: 'this.title = title;\nthis.year = year;\n…\nreturn title + " (" + year + ")";',
    solution: 'class Book {\n  String title;\n  int year;\n\n  Book(String title, int year) {\n    this.title = title;\n    this.year = year;\n  }\n\n  String describe() {\n    return title + " (" + year + ")";\n  }\n}\n\nclass Solution {}\n',
  },
  {
    title: 'Encapsulation',
    text: `Keep fields \`private\` and change them only through methods, so an object can never get into a bad state.

Complete \`Account\`: \`deposit(amount)\` adds a positive amount, \`withdraw(amount)\` takes it out only if there is enough (returning true or false), and \`balance()\` reports it.`,
    seed: 'class Account {\n  private int balance = 0;\n\n  void deposit(int amount) {\n  }\n\n  boolean withdraw(int amount) {\n    return false;\n  }\n\n  int balance() {\n    return balance;\n  }\n}\n\nclass Solution {}\n',
    tests: [
      t('Depositing should raise the balance.', 'Account a = new Account(); a.deposit(500); check(a.balance() == 500, "deposit 500 → 500");'),
      t('Withdrawing what is there should work.', 'Account a = new Account(); a.deposit(500); check(a.withdraw(200) && a.balance() == 300, "500 - 200 = 300");'),
      t('Withdrawing too much should fail and change nothing.', 'Account a = new Account(); a.deposit(100); check(!a.withdraw(150) && a.balance() == 100, "cannot go below zero");'),
      t('Negative deposits should be ignored.', 'Account a = new Account(); a.deposit(-50); check(a.balance() == 0, "ignore amounts below 1");'),
    ],
    hint: 'if (amount > 0) balance += amount;\n…\nif (amount > balance) return false;',
    solution: 'class Account {\n  private int balance = 0;\n\n  void deposit(int amount) {\n    if (amount > 0) balance += amount;\n  }\n\n  boolean withdraw(int amount) {\n    if (amount <= 0 || amount > balance) return false;\n    balance -= amount;\n    return true;\n  }\n\n  int balance() {\n    return balance;\n  }\n}\n\nclass Solution {}\n',
  },
  {
    title: 'Interfaces',
    text: `An interface lists methods a class promises to have. Code can then work with any class that implements it.

Make \`Circle\` and \`Rectangle\` implement \`Shape\`, each with its own \`area()\`. Then write \`totalArea(shapes)\` in \`Solution\`.`,
    seed: 'interface Shape {\n  double area();\n}\n\nclass Circle {\n  double r;\n  Circle(double r) { this.r = r; }\n}\n\nclass Rectangle {\n  double w, h;\n  Rectangle(double w, double h) { this.w = w; this.h = h; }\n}\n\nclass Solution {\n  static double totalArea(Shape[] shapes) {\n    return 0;\n  }\n}\n',
    tests: [
      t('A 2 × 3 rectangle should have area 6.', 'Shape s = (Shape) (Object) new Rectangle(2, 3); check(Math.abs(s.area() - 6) < 1e-9, "w * h");'),
      t('A circle of radius 1 should have area π.', 'Shape s = (Shape) (Object) new Circle(1); check(Math.abs(s.area() - Math.PI) < 1e-9, "Math.PI * r * r");'),
      t('totalArea should add them up.', 'Shape[] all = { (Shape) (Object) new Rectangle(2, 3), (Shape) (Object) new Rectangle(1, 1) }; check(Math.abs(Solution.totalArea(all) - 7) < 1e-9, "6 + 1 = 7");'),
    ],
    hint: 'class Circle implements Shape {\n  …\n  public double area() { return Math.PI * r * r; }\n}',
    solution: 'interface Shape {\n  double area();\n}\n\nclass Circle implements Shape {\n  double r;\n  Circle(double r) { this.r = r; }\n  public double area() { return Math.PI * r * r; }\n}\n\nclass Rectangle implements Shape {\n  double w, h;\n  Rectangle(double w, double h) { this.w = w; this.h = h; }\n  public double area() { return w * h; }\n}\n\nclass Solution {\n  static double totalArea(Shape[] shapes) {\n    double total = 0;\n    for (Shape s : shapes) total += s.area();\n    return total;\n  }\n}\n',
  },
];

const algorithms = [
  {
    title: 'Palindromes',
    text: `Write \`isPalindrome(text)\` that ignores case and anything that is not a letter or digit (\`Character.isLetterOrDigit\`).`,
    seed: 'class Solution {\n  static boolean isPalindrome(String text) {\n    return false;\n  }\n}\n',
    tests: [
      t('"Racecar" is a palindrome.', 'check(Solution.isPalindrome("Racecar"), "Racecar reads the same both ways");'),
      t('"A man, a plan, a canal: Panama" is a palindrome.', 'check(Solution.isPalindrome("A man, a plan, a canal: Panama"), "ignore spaces and punctuation");'),
      t('"Java" is not.', 'check(!Solution.isPalindrome("Java"), "Java is not a palindrome");'),
    ],
    hint: 'StringBuilder sb = new StringBuilder();\nfor (char c : text.toLowerCase().toCharArray()) if (Character.isLetterOrDigit(c)) sb.append(c);',
    solution: 'class Solution {\n  static boolean isPalindrome(String text) {\n    StringBuilder sb = new StringBuilder();\n    for (char c : text.toLowerCase().toCharArray()) if (Character.isLetterOrDigit(c)) sb.append(c);\n    String s = sb.toString();\n    return s.equals(new StringBuilder(s).reverse().toString());\n  }\n}\n',
  },
  {
    title: 'Binary search',
    text: `In a sorted array, check the middle and discard the half that cannot hold the target.

Write \`binarySearch(items, target)\` returning the index, or \`-1\`. Do not use \`Arrays.binarySearch\`.`,
    seed: 'class Solution {\n  static int binarySearch(int[] items, int target) {\n    return -1;\n  }\n}\n',
    tests: [
      t('It should find 7 at index 3.', 'check(Solution.binarySearch(new int[]{1, 3, 5, 7, 9, 11}, 7) == 3, "7 is at index 3");'),
      t('A missing item should give -1.', 'check(Solution.binarySearch(new int[]{1, 3, 5}, 4) == -1, "4 is missing");'),
      nosrc('Arrays\\.binarySearch', 'Write the search yourself.'),
    ],
    hint: 'int lo = 0, hi = items.length - 1;\nwhile (lo <= hi) { int mid = (lo + hi) / 2; … }',
    solution: 'class Solution {\n  static int binarySearch(int[] items, int target) {\n    int lo = 0, hi = items.length - 1;\n    while (lo <= hi) {\n      int mid = (lo + hi) / 2;\n      if (items[mid] == target) return mid;\n      if (items[mid] < target) lo = mid + 1;\n      else hi = mid - 1;\n    }\n    return -1;\n  }\n}\n',
  },
  {
    title: 'Fibonacci with long',
    text: `\`int\` holds numbers up to about 2.1 billion; \`long\` goes to about 9.2 × 10¹⁸.

Write \`fibonacci(n)\` returning the nth Fibonacci number (fibonacci(0) = 0, fibonacci(1) = 1) as a \`long\`, with a loop.`,
    seed: 'class Solution {\n  static long fibonacci(int n) {\n    return 0;\n  }\n}\n',
    tests: [
      t('fibonacci(10) should be 55.', 'check(Solution.fibonacci(10) == 55, "fibonacci(10) is 55");'),
      t('fibonacci(90) should be 2880067194370816120.', 'check(Solution.fibonacci(90) == 2880067194370816120L, "use long, and a loop");'),
    ],
    hint: 'long a = 0, b = 1;\nfor (int i = 0; i < n; i++) { long next = a + b; a = b; b = next; }\nreturn a;',
    solution: 'class Solution {\n  static long fibonacci(int n) {\n    long a = 0, b = 1;\n    for (int i = 0; i < n; i++) {\n      long next = a + b;\n      a = b;\n      b = next;\n    }\n    return a;\n  }\n}\n',
  },
  {
    title: 'Roman numerals',
    text: `Write \`toRoman(num)\` for 1 to 3999. Walk the values 1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1 and their symbols M, CM, D, CD, C, XC, L, XL, X, IX, V, IV, I.`,
    seed: 'class Solution {\n  static String toRoman(int num) {\n    return "";\n  }\n}\n',
    tests: [
      t('4 → IV.', 'check(Solution.toRoman(4).equals("IV"), "4 is IV");'),
      t('649 → DCXLIX.', 'check(Solution.toRoman(649).equals("DCXLIX"), "got " + Solution.toRoman(649));'),
      t('3999 → MMMCMXCIX.', 'check(Solution.toRoman(3999).equals("MMMCMXCIX"), "got " + Solution.toRoman(3999));'),
    ],
    hint: 'int[] v = {1000, 900, …};\nString[] s = {"M", "CM", …};\nfor (int i = 0; i < v.length; i++) while (num >= v[i]) { sb.append(s[i]); num -= v[i]; }',
    solution: 'class Solution {\n  static String toRoman(int num) {\n    int[] v = {1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1};\n    String[] s = {"M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"};\n    StringBuilder sb = new StringBuilder();\n    for (int i = 0; i < v.length; i++) {\n      while (num >= v[i]) {\n        sb.append(s[i]);\n        num -= v[i];\n      }\n    }\n    return sb.toString();\n  }\n}\n',
  },
];

export const JAVA = {
  id: 'java',
  title: 'Java Programming',
  short: 'Java',
  lang: 'java',
  file: 'Solution.java',
  remote: true,
  blurb: 'Typed, object-oriented Java: variables and methods, loops and arrays, ArrayList and HashMap, classes and interfaces, then classic algorithms. Checked by a real Java compiler.',
  sections: [
    { id: 'basics', title: 'Java basics', blurb: 'Printing, types, division, comparing strings and if.', steps: basics },
    { id: 'loops', title: 'Loops and arrays', blurb: 'for, while, arrays, StringBuilder and FizzBuzz.', steps: loops },
    { id: 'collections', title: 'Collections', blurb: 'ArrayList, HashMap, sorting and streams.', steps: collections },
    { id: 'classes', title: 'Classes and objects', blurb: 'Fields, constructors, encapsulation and interfaces.', steps: classes },
    { id: 'algorithms', title: 'Algorithm challenges', blurb: 'Palindromes, binary search, Fibonacci and Roman numerals.', steps: algorithms },
  ],
};

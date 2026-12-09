/* ============================================================
   Code Tutor — Python

   Short challenges. The learner's code runs first; each check is
   Python run in the same globals (asserts with a message). Printed
   output so far is in __out, the source in __code.
   ============================================================ */

const t = (text, test) => [text, test];

const basics = [
  {
    title: 'Printing',
    text: `\`print()\` shows a value. Text goes in quotes.

Print the exact text \`Hello, World!\`.`,
    seed: '# Write your code below\n',
    tests: [t('You should print Hello, World!', 'assert "Hello, World!" in __out.splitlines(), "Call print(\\"Hello, World!\\")"')],
    hint: 'print("Hello, World!")',
    solution: 'print("Hello, World!")\n',
  },
  {
    title: 'Variables',
    text: `A variable is created the first time you assign to it. Names use \`snake_case\`.

Create \`city\` with the value \`"Lagos"\` and \`population\` with the number \`15_000_000\` (underscores make long numbers readable).`,
    seed: '',
    tests: [
      t('city should be "Lagos".', 'assert city == "Lagos", "city should be the string \\"Lagos\\""'),
      t('population should be 15000000.', 'assert population == 15_000_000 and isinstance(population, int), "population should be the number 15_000_000"'),
    ],
    hint: 'city = "Lagos"\npopulation = 15_000_000',
    solution: 'city = "Lagos"\npopulation = 15_000_000\n',
  },
  {
    title: 'f-strings',
    text: `Put an \`f\` before a string to fill in values with braces:

\`\`\`python
name = "Ada"
print(f"Hi, {name}!")   # Hi, Ada!
\`\`\`

Set \`message\` to \`Lagos has 15000000 people\` using an f-string with \`city\` and \`population\`.`,
    seed: 'city = "Lagos"\npopulation = 15000000\nmessage = ""\n',
    tests: [
      t('message should be "Lagos has 15000000 people".', 'assert message == "Lagos has 15000000 people", f"message is {message!r}"'),
      t('Use an f-string.', 'import re\nassert re.search(r"f[\\"\\\'].*\\{city\\}.*\\{population\\}", __code), "Write f\\"{city} has {population} people\\""'),
    ],
    hint: 'message = f"{city} has {population} people"',
    solution: 'city = "Lagos"\npopulation = 15000000\nmessage = f"{city} has {population} people"\n',
  },
  {
    title: 'Numbers and operators',
    text: `Python has \`+ - * /\`, plus \`//\` (whole-number division), \`%\` (remainder) and \`**\` (power). \`/\` always gives a float.

Set \`whole\` to 17 // 5, \`rest\` to 17 % 5 and \`big\` to 2 to the power 10.`,
    seed: 'whole = 0\nrest = 0\nbig = 0\n',
    tests: [
      t('whole should be 3.', 'assert whole == 3, "17 // 5 is 3"'),
      t('rest should be 2.', 'assert rest == 2, "17 % 5 is 2"'),
      t('big should be 1024.', 'assert big == 1024, "2 ** 10 is 1024"'),
      t('Use the operators.', 'assert "//" in __code and "%" in __code and "**" in __code, "Write the operations, not the answers"'),
    ],
    hint: 'whole = 17 // 5\nrest = 17 % 5\nbig = 2 ** 10',
    solution: 'whole = 17 // 5\nrest = 17 % 5\nbig = 2 ** 10\n',
  },
  {
    title: 'Converting types',
    text: `\`int()\`, \`float()\` and \`str()\` convert between types. \`input()\` always gives text, so numbers typed by a user need \`int()\`.

Set \`total\` to the sum of the numbers in the strings \`a\` and \`b\`.`,
    seed: 'a = "40"\nb = "2"\ntotal = a + b\n',
    tests: [
      t('total should be 42.', 'assert total == 42, f"total is {total!r}: convert with int() first"'),
      t('total should be a number.', 'assert isinstance(total, int), "total should be an int, not a string"'),
    ],
    hint: 'total = int(a) + int(b)',
    solution: 'a = "40"\nb = "2"\ntotal = int(a) + int(b)\n',
  },
  {
    title: 'String methods',
    text: `Strings have methods: \`.upper()\`, \`.lower()\`, \`.strip()\` (trim spaces), \`.replace(a, b)\`, \`.split()\`…

Set \`clean\` to \`raw\` with the surrounding spaces removed and in capitals.`,
    seed: 'raw = "   jollof rice  "\nclean = raw\n',
    tests: [t('clean should be "JOLLOF RICE".', 'assert clean == "JOLLOF RICE", f"clean is {clean!r}"')],
    hint: 'clean = raw.strip().upper()',
    solution: 'raw = "   jollof rice  "\nclean = raw.strip().upper()\n',
  },
  {
    title: 'Booleans and comparisons',
    text: `Comparisons give \`True\` or \`False\`: \`==\`, \`!=\`, \`<\`, \`>\`, \`<=\`, \`>=\`. Combine them with \`and\`, \`or\`, \`not\`.

Set \`can_vote\` to whether \`age\` is at least 18 **and** \`registered\` is true.`,
    seed: 'age = 20\nregistered = True\ncan_vote = False\n',
    tests: [
      t('can_vote should be True.', 'assert can_vote is True, "20 is at least 18 and registered is True"'),
      t('Use a comparison and and.', 'assert ">=" in __code and " and " in __code, "Write age >= 18 and registered"'),
    ],
    hint: 'can_vote = age >= 18 and registered',
    solution: 'age = 20\nregistered = True\ncan_vote = age >= 18 and registered\n',
  },
];

const control = [
  {
    title: 'if, elif, else',
    text: `Indentation shows which lines belong to a block:

\`\`\`python
if temp > 30:
    print("hot")
elif temp > 20:
    print("warm")
else:
    print("cool")
\`\`\`

Write \`grade(score)\` that returns \`"A"\` for 70+, \`"B"\` for 60–69, \`"C"\` for 50–59 and \`"F"\` otherwise.`,
    seed: 'def grade(score):\n    pass\n',
    tests: [
      t('grade(85) should be "A".', 'assert grade(85) == "A"'),
      t('grade(60) should be "B".', 'assert grade(60) == "B"'),
      t('grade(55) should be "C".', 'assert grade(55) == "C"'),
      t('grade(10) should be "F".', 'assert grade(10) == "F"'),
    ],
    hint: 'if score >= 70:\n    return "A"\nelif score >= 60:\n    return "B"\n…',
    solution: 'def grade(score):\n    if score >= 70:\n        return "A"\n    elif score >= 60:\n        return "B"\n    elif score >= 50:\n        return "C"\n    else:\n        return "F"\n',
  },
  {
    title: 'for loops and range',
    text: `\`for x in something:\` repeats once per item. \`range(a, b)\` counts from a up to (not including) b.

Write \`sum_to(n)\` that adds 1 + 2 + … + n with a \`for\` loop.`,
    seed: 'def sum_to(n):\n    pass\n',
    tests: [
      t('sum_to(4) should be 10.', 'assert sum_to(4) == 10'),
      t('sum_to(100) should be 5050.', 'assert sum_to(100) == 5050'),
      t('Use a for loop.', 'assert "for " in __code, "Use for i in range(…)"'),
    ],
    hint: 'total = 0\nfor i in range(1, n + 1):\n    total += i\nreturn total',
    solution: 'def sum_to(n):\n    total = 0\n    for i in range(1, n + 1):\n        total += i\n    return total\n',
  },
  {
    title: 'range with a step',
    text: `\`range(start, stop, step)\` counts in steps: \`range(0, 10, 3)\` gives 0, 3, 6, 9. \`list(range(…))\` turns it into a list.

Write \`evens_up_to(n)\` that returns a list of the even numbers from 0 to n inclusive.`,
    seed: 'def evens_up_to(n):\n    pass\n',
    tests: [
      t('evens_up_to(10) should be [0, 2, 4, 6, 8, 10].', 'assert evens_up_to(10) == [0, 2, 4, 6, 8, 10]'),
      t('evens_up_to(5) should be [0, 2, 4].', 'assert evens_up_to(5) == [0, 2, 4]'),
    ],
    hint: 'return list(range(0, n + 1, 2))',
    solution: 'def evens_up_to(n):\n    return list(range(0, n + 1, 2))\n',
  },
  {
    title: 'while loops',
    text: `A \`while\` loop repeats while its condition holds.

Write \`countdown(n)\` that returns a list counting down from n to 1, built with a \`while\` loop.`,
    seed: 'def countdown(n):\n    pass\n',
    tests: [
      t('countdown(3) should be [3, 2, 1].', 'assert countdown(3) == [3, 2, 1]'),
      t('countdown(0) should be [].', 'assert countdown(0) == []'),
      t('Use while.', 'assert "while " in __code, "Use a while loop"'),
    ],
    hint: 'out = []\nwhile n > 0:\n    out.append(n)\n    n -= 1\nreturn out',
    solution: 'def countdown(n):\n    out = []\n    while n > 0:\n        out.append(n)\n        n -= 1\n    return out\n',
  },
  {
    title: 'break',
    text: `\`break\` leaves a loop early.

Write \`first_negative(numbers)\` that returns the first negative number in the list, or \`None\` if there is none.`,
    seed: 'def first_negative(numbers):\n    pass\n',
    tests: [
      t('first_negative([4, 2, -3, -7]) should be -3.', 'assert first_negative([4, 2, -3, -7]) == -3'),
      t('first_negative([1, 2]) should be None.', 'assert first_negative([1, 2]) is None'),
    ],
    hint: 'for n in numbers:\n    if n < 0:\n        return n\nreturn None',
    solution: 'def first_negative(numbers):\n    found = None\n    for n in numbers:\n        if n < 0:\n            found = n\n            break\n    return found\n',
  },
  {
    title: 'FizzBuzz',
    text: `Write \`fizz_buzz(n)\` that returns a list from 1 to n where multiples of 3 are \`"Fizz"\`, of 5 \`"Buzz"\`, of both \`"FizzBuzz"\`, and other numbers stay numbers.`,
    seed: 'def fizz_buzz(n):\n    pass\n',
    tests: [
      t('fizz_buzz(5) should be [1, 2, "Fizz", 4, "Buzz"].', 'assert fizz_buzz(5) == [1, 2, "Fizz", 4, "Buzz"]'),
      t('The 15th item should be "FizzBuzz".', 'assert fizz_buzz(15)[14] == "FizzBuzz"'),
    ],
    hint: 'if i % 15 == 0: … elif i % 3 == 0: …',
    solution: 'def fizz_buzz(n):\n    out = []\n    for i in range(1, n + 1):\n        if i % 15 == 0:\n            out.append("FizzBuzz")\n        elif i % 3 == 0:\n            out.append("Fizz")\n        elif i % 5 == 0:\n            out.append("Buzz")\n        else:\n            out.append(i)\n    return out\n',
  },
];

const functions = [
  {
    title: 'Defining functions',
    text: `\`def\` defines a function; \`return\` sends back a value.

Write \`greet(name)\` that returns \`"Hello, <name>!"\`.`,
    seed: 'def greet(name):\n    pass\n',
    tests: [
      t('greet("Ada") should be "Hello, Ada!".', 'assert greet("Ada") == "Hello, Ada!"'),
      t('greet("Tunde") should be "Hello, Tunde!".', 'assert greet("Tunde") == "Hello, Tunde!"'),
    ],
    hint: 'return f"Hello, {name}!"',
    solution: 'def greet(name):\n    return f"Hello, {name}!"\n',
  },
  {
    title: 'Default arguments',
    text: `Parameters can have defaults: \`def f(x, times=2):\`.

Write \`repeat(text, times=2)\` that returns \`text\` repeated \`times\` times, joined by a space.`,
    seed: 'def repeat(text, times):\n    pass\n',
    tests: [
      t('repeat("ha") should be "ha ha".', 'assert repeat("ha") == "ha ha"'),
      t('repeat("go", 3) should be "go go go".', 'assert repeat("go", 3) == "go go go"'),
    ],
    hint: 'return " ".join([text] * times)',
    solution: 'def repeat(text, times=2):\n    return " ".join([text] * times)\n',
  },
  {
    title: 'Returning several values',
    text: `Return several values separated by commas and Python packs them into a tuple; the caller can unpack them: \`low, high = min_max(nums)\`.

Write \`min_max(numbers)\` that returns the smallest and largest numbers.`,
    seed: 'def min_max(numbers):\n    pass\n',
    tests: [
      t('min_max([3, 9, 1, 4]) should be (1, 9).', 'assert min_max([3, 9, 1, 4]) == (1, 9)'),
      t('It should unpack into two variables.', 'low, high = min_max([5])\nassert (low, high) == (5, 5)'),
    ],
    hint: 'return min(numbers), max(numbers)',
    solution: 'def min_max(numbers):\n    return min(numbers), max(numbers)\n',
  },
  {
    title: '*args',
    text: `\`*args\` collects any number of positional arguments into a tuple.

Write \`total(*numbers)\` that returns the sum of however many numbers it is given.`,
    seed: 'def total():\n    pass\n',
    tests: [
      t('total(1, 2, 3) should be 6.', 'assert total(1, 2, 3) == 6'),
      t('total() should be 0.', 'assert total() == 0'),
      t('Use *numbers.', 'assert "*numbers" in __code, "def total(*numbers):"'),
    ],
    hint: 'def total(*numbers):\n    return sum(numbers)',
    solution: 'def total(*numbers):\n    return sum(numbers)\n',
  },
  {
    title: 'Lambdas and sorting',
    text: `\`lambda x: …\` is a small unnamed function. \`sorted(items, key=…)\` sorts by whatever the key function returns.

Write \`by_length(words)\` that returns the words sorted from shortest to longest, using \`sorted\` with a lambda.`,
    seed: 'def by_length(words):\n    pass\n',
    tests: [
      t('by_length(["banana", "fig", "kiwi"]) should be ["fig", "kiwi", "banana"].', 'assert by_length(["banana", "fig", "kiwi"]) == ["fig", "kiwi", "banana"]'),
      t('Use a lambda.', 'assert "lambda" in __code, "sorted(words, key=lambda w: len(w))"'),
    ],
    hint: 'return sorted(words, key=lambda w: len(w))',
    solution: 'def by_length(words):\n    return sorted(words, key=lambda w: len(w))\n',
  },
  {
    title: 'Recursion',
    text: `A recursive function calls itself on a smaller problem until it reaches a base case it can answer directly.

Write \`factorial(n)\` recursively: 0! is 1, and n! is n × (n − 1)!.`,
    seed: 'def factorial(n):\n    pass\n',
    tests: [
      t('factorial(0) should be 1.', 'assert factorial(0) == 1'),
      t('factorial(5) should be 120.', 'assert factorial(5) == 120'),
      t('factorial should call itself.', 'assert __code.count("factorial(") >= 2, "Call factorial inside factorial"'),
    ],
    hint: 'if n == 0:\n    return 1\nreturn n * factorial(n - 1)',
    solution: 'def factorial(n):\n    if n == 0:\n        return 1\n    return n * factorial(n - 1)\n',
  },
];

const collections = [
  {
    title: 'Lists',
    text: `Lists hold items in order: \`[1, 2, 3]\`. \`.append(x)\` adds to the end; \`len(lst)\` counts them.

Append \`"pawpaw"\` to \`fruits\`, then set \`count\` to how many fruits there are.`,
    seed: 'fruits = ["mango", "orange"]\ncount = 0\n',
    tests: [
      t('fruits should end with "pawpaw".', 'assert fruits == ["mango", "orange", "pawpaw"]'),
      t('count should be 3.', 'assert count == 3'),
      t('Use append and len.', 'assert ".append(" in __code and "len(" in __code'),
    ],
    hint: 'fruits.append("pawpaw")\ncount = len(fruits)',
    solution: 'fruits = ["mango", "orange"]\nfruits.append("pawpaw")\ncount = len(fruits)\n',
  },
  {
    title: 'Slicing',
    text: `\`lst[a:b]\` is the items from index a up to (not including) b. Leave a side out to go to the end, and use negatives to count from the end: \`lst[-2:]\` is the last two.

Set \`first_three\` and \`last_two\` from \`nums\`.`,
    seed: 'nums = [10, 20, 30, 40, 50, 60]\nfirst_three = []\nlast_two = []\n',
    tests: [
      t('first_three should be [10, 20, 30].', 'assert first_three == [10, 20, 30]'),
      t('last_two should be [50, 60].', 'assert last_two == [50, 60]'),
      t('Use slices.', 'assert "nums[:3]" in __code.replace(" ", "") and "nums[-2:]" in __code.replace(" ", "")'),
    ],
    hint: 'first_three = nums[:3]\nlast_two = nums[-2:]',
    solution: 'nums = [10, 20, 30, 40, 50, 60]\nfirst_three = nums[:3]\nlast_two = nums[-2:]\n',
  },
  {
    title: 'List comprehensions',
    text: `A comprehension builds a list in one line:

\`\`\`python
doubled = [n * 2 for n in nums]
evens = [n for n in nums if n % 2 == 0]
\`\`\`

Set \`squares\` to the squares of the odd numbers in \`nums\`, with one comprehension.`,
    seed: 'nums = [1, 2, 3, 4, 5, 6, 7]\nsquares = []\n',
    tests: [
      t('squares should be [1, 9, 25, 49].', 'assert squares == [1, 9, 25, 49]'),
      t('Use a comprehension.', 'import re\nassert re.search(r"\\[.+for .+ in .+if .+\\]", __code), "[n * n for n in nums if …]"'),
    ],
    hint: 'squares = [n * n for n in nums if n % 2 == 1]',
    solution: 'nums = [1, 2, 3, 4, 5, 6, 7]\nsquares = [n * n for n in nums if n % 2 == 1]\n',
  },
  {
    title: 'Dictionaries',
    text: `A dictionary maps keys to values: \`{"rice": 4}\`. Read with \`d[key]\` or \`d.get(key, default)\`; write with \`d[key] = value\`.

Write \`word_count(text)\` that returns a dictionary of how many times each word appears.`,
    seed: 'def word_count(text):\n    pass\n',
    tests: [
      t('word_count("a b a") should be {"a": 2, "b": 1}.', 'assert word_count("a b a") == {"a": 2, "b": 1}'),
      t('word_count("") should be {}.', 'assert word_count("") == {}'),
    ],
    hint: 'counts = {}\nfor w in text.split():\n    counts[w] = counts.get(w, 0) + 1\nreturn counts',
    solution: 'def word_count(text):\n    counts = {}\n    for w in text.split():\n        counts[w] = counts.get(w, 0) + 1\n    return counts\n',
  },
  {
    title: 'Sets',
    text: `A set holds each value once and checks membership fast. \`set(lst)\` removes duplicates; \`a & b\` is what two sets share.

Write \`common(a, b)\` that returns a **sorted list** of the items that appear in both lists.`,
    seed: 'def common(a, b):\n    pass\n',
    tests: [
      t('common([1, 2, 3, 3], [3, 4, 1]) should be [1, 3].', 'assert common([1, 2, 3, 3], [3, 4, 1]) == [1, 3]'),
      t('common(["x"], ["y"]) should be [].', 'assert common(["x"], ["y"]) == []'),
    ],
    hint: 'return sorted(set(a) & set(b))',
    solution: 'def common(a, b):\n    return sorted(set(a) & set(b))\n',
  },
  {
    title: 'Tuples and unpacking',
    text: `Tuples are fixed lists: \`point = (3, 4)\`. Unpack them straight into names: \`x, y = point\`. Swapping is one line: \`a, b = b, a\`.

Swap \`a\` and \`b\` with one line of tuple unpacking.`,
    seed: 'a = "left"\nb = "right"\n',
    tests: [
      t('a should be "right" and b "left".', 'assert (a, b) == ("right", "left")'),
      t('Swap with a, b = b, a.', 'assert "a,b=b,a" in __code.replace(" ", ""), "a, b = b, a"'),
    ],
    hint: 'a, b = b, a',
    solution: 'a = "left"\nb = "right"\na, b = b, a\n',
  },
  {
    title: 'Sorting a dictionary',
    text: `\`d.items()\` gives \`(key, value)\` pairs. Sort them by value with a key function, and \`reverse=True\` for largest first.

Write \`top_scorer(scores)\` that returns the name with the highest score.`,
    seed: 'def top_scorer(scores):\n    pass\n',
    tests: [
      t('It should return the top name.', 'assert top_scorer({"Ada": 81, "Bola": 95, "Chidi": 77}) == "Bola"'),
      t('It should work with one entry.', 'assert top_scorer({"Zainab": 50}) == "Zainab"'),
    ],
    hint: 'return max(scores, key=scores.get)',
    solution: 'def top_scorer(scores):\n    return max(scores, key=scores.get)\n',
  },
];

const algorithms = [
  {
    title: 'Palindromes',
    text: `Write \`is_palindrome(text)\` that ignores case and anything that is not a letter or digit (\`ch.isalnum()\`), and says whether the text reads the same both ways. \`s[::-1]\` reverses a string.`,
    seed: 'def is_palindrome(text):\n    pass\n',
    tests: [
      t('"Racecar" is a palindrome.', 'assert is_palindrome("Racecar") is True'),
      t('"A man, a plan, a canal: Panama" is a palindrome.', 'assert is_palindrome("A man, a plan, a canal: Panama") is True'),
      t('"Python" is not.', 'assert is_palindrome("Python") is False'),
    ],
    hint: 's = "".join(ch.lower() for ch in text if ch.isalnum())\nreturn s == s[::-1]',
    solution: 'def is_palindrome(text):\n    s = "".join(ch.lower() for ch in text if ch.isalnum())\n    return s == s[::-1]\n',
  },
  {
    title: 'Reverse the words',
    text: `Write \`reverse_words(sentence)\` that returns the words in the opposite order, separated by single spaces.`,
    seed: 'def reverse_words(sentence):\n    pass\n',
    tests: [
      t('"I love Python" → "Python love I".', 'assert reverse_words("I love Python") == "Python love I"'),
      t('Extra spaces should not matter.', 'assert reverse_words("  hello   world ") == "world hello"'),
    ],
    hint: 'return " ".join(sentence.split()[::-1])',
    solution: 'def reverse_words(sentence):\n    return " ".join(sentence.split()[::-1])\n',
  },
  {
    title: 'Count the vowels',
    text: `Write \`count_vowels(text)\` that counts a, e, i, o and u, in either case.`,
    seed: 'def count_vowels(text):\n    pass\n',
    tests: [
      t('count_vowels("Education") should be 5.', 'assert count_vowels("Education") == 5'),
      t('count_vowels("rhythm") should be 0.', 'assert count_vowels("rhythm") == 0'),
    ],
    hint: 'return sum(1 for ch in text.lower() if ch in "aeiou")',
    solution: 'def count_vowels(text):\n    return sum(1 for ch in text.lower() if ch in "aeiou")\n',
  },
  {
    title: 'Binary search',
    text: `In a **sorted** list, binary search checks the middle item and throws away the half that cannot hold the target, so it needs only about log₂(n) steps.

Write \`binary_search(items, target)\` that returns the index of \`target\`, or \`-1\` if it is missing. Do not use \`.index()\`.`,
    seed: 'def binary_search(items, target):\n    pass\n',
    tests: [
      t('It should find 7 at index 3.', 'assert binary_search([1, 3, 5, 7, 9, 11], 7) == 3'),
      t('It should find the first and last items.', 'assert binary_search([1, 3, 5], 1) == 0 and binary_search([1, 3, 5], 5) == 2'),
      t('A missing item should give -1.', 'assert binary_search([1, 3, 5], 4) == -1'),
      t('Do not use .index().', 'assert ".index(" not in __code, "Write the search yourself"'),
    ],
    hint: 'lo, hi = 0, len(items) - 1\nwhile lo <= hi:\n    mid = (lo + hi) // 2\n    …',
    solution: 'def binary_search(items, target):\n    lo, hi = 0, len(items) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if items[mid] == target:\n            return mid\n        if items[mid] < target:\n            lo = mid + 1\n        else:\n            hi = mid - 1\n    return -1\n',
  },
  {
    title: 'Bubble sort',
    text: `Bubble sort walks the list again and again, swapping neighbours that are out of order, until a pass makes no swaps.

Write \`bubble_sort(items)\` that returns a new sorted list, without using \`sorted\` or \`.sort\`.`,
    seed: 'def bubble_sort(items):\n    pass\n',
    tests: [
      t('bubble_sort([5, 1, 4, 2, 8]) should be [1, 2, 4, 5, 8].', 'assert bubble_sort([5, 1, 4, 2, 8]) == [1, 2, 4, 5, 8]'),
      t('The original list should not change.', 'xs = [3, 1, 2]\nbubble_sort(xs)\nassert xs == [3, 1, 2], "Sort a copy: items[:]"'),
      t('Do not use sorted or .sort.', 'assert "sorted(" not in __code and ".sort(" not in __code'),
    ],
    hint: 'xs = items[:]\nswapped = True\nwhile swapped:\n    swapped = False\n    for i in range(len(xs) - 1):\n        if xs[i] > xs[i + 1]:\n            xs[i], xs[i + 1] = xs[i + 1], xs[i]\n            swapped = True',
    solution: 'def bubble_sort(items):\n    xs = items[:]\n    swapped = True\n    while swapped:\n        swapped = False\n        for i in range(len(xs) - 1):\n            if xs[i] > xs[i + 1]:\n                xs[i], xs[i + 1] = xs[i + 1], xs[i]\n                swapped = True\n    return xs\n',
  },
  {
    title: 'Fibonacci',
    text: `Each Fibonacci number is the sum of the two before it: 0, 1, 1, 2, 3, 5, 8, 13…

Write \`fibonacci(n)\` that returns a list of the first n numbers, using a loop (recursion here would be very slow).`,
    seed: 'def fibonacci(n):\n    pass\n',
    tests: [
      t('fibonacci(8) should be [0, 1, 1, 2, 3, 5, 8, 13].', 'assert fibonacci(8) == [0, 1, 1, 2, 3, 5, 8, 13]'),
      t('fibonacci(1) should be [0].', 'assert fibonacci(1) == [0]'),
      t('fibonacci(0) should be [].', 'assert fibonacci(0) == []'),
      t('fibonacci(90) should finish quickly.', 'assert fibonacci(90)[-1] == 1779979416004714189'),
    ],
    hint: 'out = []\na, b = 0, 1\nfor _ in range(n):\n    out.append(a)\n    a, b = b, a + b\nreturn out',
    solution: 'def fibonacci(n):\n    out = []\n    a, b = 0, 1\n    for _ in range(n):\n        out.append(a)\n        a, b = b, a + b\n    return out\n',
  },
];

export const PYTHON = {
  id: 'python',
  title: 'Scientific Computing with Python',
  short: 'Python',
  lang: 'python',
  file: 'main.py',
  blurb: 'Python from the first print: types, control flow, functions, lists, dictionaries and sets, then searching and sorting.',
  sections: [
    { id: 'basics', title: 'Python basics', blurb: 'print, variables, f-strings, numbers, strings and booleans.', steps: basics },
    { id: 'control', title: 'Control flow', blurb: 'if, for, range, while, break and FizzBuzz.', steps: control },
    { id: 'functions', title: 'Functions', blurb: 'Arguments, defaults, tuples, *args, lambdas and recursion.', steps: functions },
    { id: 'collections', title: 'Lists, dictionaries and sets', blurb: 'Slicing, comprehensions, counting, sets and sorting.', steps: collections },
    { id: 'algorithms', title: 'Algorithm challenges', blurb: 'Palindromes, binary search, bubble sort and Fibonacci.', steps: algorithms },
  ],
};

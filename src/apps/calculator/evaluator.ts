export type AngleMode = 'deg' | 'rad';
export type CalculatorMode = 'standard' | 'scientific' | 'programmer';

export interface EvaluateOptions {
  mode?: CalculatorMode;
  angleMode?: AngleMode;
}

export interface EvaluateResult {
  value: number;
  formatted: string;
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input.trim();

  while (i < s.length) {
    const ch = s[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }

    // Multi-char operators
    const two = s.slice(i, i + 2);
    if (two === '**' || two === '<<' || two === '>>') {
      tokens.push({ type: 'op', op: two });
      i += 2;
      continue;
    }

    if ('+-*/%^~&|'.includes(ch)) {
      tokens.push({ type: 'op', op: ch });
      i++;
      continue;
    }

    // Numeric literals: hex (0x), bin (0b), oct (0o), decimal/scientific
    if (/\d/.test(ch) || (ch === '.' && i + 1 < s.length && /\d/.test(s[i + 1]!))) {
      if (ch === '0' && i + 2 < s.length && /[xXbBoO]/.test(s[i + 1]!)) {
        const prefix = s[i + 1]!.toLowerCase();
        const start = i + 2;
        let end = start;
        const digitRe =
          prefix === 'x'
            ? /[0-9a-fA-F]/
            : prefix === 'b'
              ? /[01]/
              : /[0-7]/;
        while (end < s.length && digitRe.test(s[end]!)) end++;
        if (end === start) {
          throw new Error(`Invalid base literal at position ${i}.`);
        }
        const radix = prefix === 'x' ? 16 : prefix === 'b' ? 2 : 8;
        const parsed = parseInt(s.slice(start, end), radix);
        tokens.push({ type: 'num', value: parsed });
        i = end;
        continue;
      }

      const numMatch = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
      if (!numMatch) {
        throw new Error(`Invalid number at position ${i}.`);
      }
      const parsed = Number(numMatch[0]);
      if (!Number.isFinite(parsed)) {
        throw new Error('Numeric literal overflow.');
      }
      tokens.push({ type: 'num', value: parsed });
      i += numMatch[0].length;
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const idMatch = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(s.slice(i));
      if (!idMatch) throw new Error(`Unexpected identifier at position ${i}.`);
      tokens.push({ type: 'ident', name: idMatch[0].toLowerCase() });
      i += idMatch[0].length;
      continue;
    }

    throw new Error(`Unsupported character "${ch}" in expression.`);
  }

  return tokens;
}

class Parser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly mode: CalculatorMode,
    private readonly angleMode: AngleMode,
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const t = this.tokens[this.pos++];
    if (!t) throw new Error('Unexpected end of expression.');
    return t;
  }

  parse(): number {
    if (this.tokens.length === 0) throw new Error('Empty expression.');
    const value = this.parseBitOr();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing tokens in expression.');
    }
    if (!Number.isFinite(value)) {
      throw new Error('Expression evaluated to an indeterminate or infinite value.');
    }
    return value;
  }

  private parseBitOr(): number {
    let left = this.parseBitXor();
    while (this.peek()?.type === 'op' && (this.peek() as { type: 'op'; op: string }).op === '|') {
      this.consume();
      const right = this.parseBitXor();
      left = (left | right);
    }
    return left;
  }

  private parseBitXor(): number {
    let left = this.parseBitAnd();
    while (
      this.mode === 'programmer' &&
      this.peek()?.type === 'op' &&
      (this.peek() as { type: 'op'; op: string }).op === '^'
    ) {
      this.consume();
      const right = this.parseBitAnd();
      left = (left ^ right);
    }
    return left;
  }

  private parseBitAnd(): number {
    let left = this.parseShift();
    while (this.peek()?.type === 'op' && (this.peek() as { type: 'op'; op: string }).op === '&') {
      this.consume();
      const right = this.parseShift();
      left = (left & right);
    }
    return left;
  }

  private parseShift(): number {
    let left = this.parseAddSub();
    while (this.peek()?.type === 'op') {
      const op = (this.peek() as { type: 'op'; op: string }).op;
      if (op !== '<<' && op !== '>>') break;
      this.consume();
      const right = this.parseAddSub();
      left = op === '<<' ? (left << right) : (left >> right);
    }
    return left;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (this.peek()?.type === 'op') {
      const op = (this.peek() as { type: 'op'; op: string }).op;
      if (op !== '+' && op !== '-') break;
      this.consume();
      const right = this.parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parsePower();
    while (this.peek()?.type === 'op') {
      const op = (this.peek() as { type: 'op'; op: string }).op;
      if (op !== '*' && op !== '/' && op !== '%') break;
      this.consume();
      const right = this.parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero.');
      }
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  private parsePower(): number {
    const base = this.parseUnary();
    const next = this.peek();
    if (
      next?.type === 'op' &&
      (next.op === '**' || (next.op === '^' && this.mode !== 'programmer'))
    ) {
      this.consume();
      const exponent = this.parsePower(); // right-associative
      return Math.pow(base, exponent);
    }
    return base;
  }

  private parseUnary(): number {
    const next = this.peek();
    if (next?.type === 'op' && (next.op === '+' || next.op === '-' || next.op === '~')) {
      this.consume();
      const operand = this.parseUnary();
      if (next.op === '-') return -operand;
      if (next.op === '~') return ~operand;
      return operand;
    }
    return this.parsePrimary();
  }

  private callFn(name: string, args: number[]): number {
    const toRad = (degOrRad: number) =>
      this.angleMode === 'deg' ? (degOrRad * Math.PI) / 180 : degOrRad;
    const fromRad = (rad: number) =>
      this.angleMode === 'deg' ? (rad * 180) / Math.PI : rad;

    const unary = () => {
      if (args.length !== 1) throw new Error(`Function "${name}" expects 1 argument.`);
      return args[0]!;
    };

    switch (name) {
      case 'sin':
        return Math.sin(toRad(unary()));
      case 'cos':
        return Math.cos(toRad(unary()));
      case 'tan':
        return Math.tan(toRad(unary()));
      case 'asin':
        return fromRad(Math.asin(unary()));
      case 'acos':
        return fromRad(Math.acos(unary()));
      case 'atan':
        return fromRad(Math.atan(unary()));
      case 'sqrt': {
        const v = unary();
        if (v < 0) throw new Error('Square root of negative number.');
        return Math.sqrt(v);
      }
      case 'cbrt':
        return Math.cbrt(unary());
      case 'abs':
        return Math.abs(unary());
      case 'ln': {
        const v = unary();
        if (v <= 0) throw new Error('Natural logarithm domain requires positive value.');
        return Math.log(v);
      }
      case 'log': {
        const v = unary();
        if (v <= 0) throw new Error('Logarithm domain requires positive value.');
        return Math.log10(v);
      }
      case 'exp':
        return Math.exp(unary());
      case 'floor':
        return Math.floor(unary());
      case 'ceil':
        return Math.ceil(unary());
      case 'round':
        return Math.round(unary());
      case 'pow':
        if (args.length !== 2) throw new Error('Function "pow" expects 2 arguments.');
        return Math.pow(args[0]!, args[1]!);
      default:
        throw new Error(`Unknown function "${name}".`);
    }
  }

  private parsePrimary(): number {
    const t = this.consume();
    if (t.type === 'num') return t.value;

    if (t.type === 'ident') {
      if (this.peek()?.type === 'paren' && (this.peek() as { type: 'paren'; value: string }).value === '(') {
        this.consume(); // '('
        const args: number[] = [];
        if (
          !(
            this.peek()?.type === 'paren' &&
            (this.peek() as { type: 'paren'; value: string }).value === ')'
          )
        ) {
          args.push(this.parseBitOr());
          while (this.peek()?.type === 'comma') {
            this.consume();
            args.push(this.parseBitOr());
          }
        }
        const close = this.consume();
        if (close.type !== 'paren' || close.value !== ')') {
          throw new Error(`Expected closing ")" after arguments to "${t.name}".`);
        }
        return this.callFn(t.name, args);
      }
      if (t.name in CONSTANTS) {
        return CONSTANTS[t.name]!;
      }
      throw new Error(`Unknown symbol "${t.name}".`);
    }

    if (t.type === 'paren' && t.value === '(') {
      const inner = this.parseBitOr();
      const close = this.consume();
      if (close.type !== 'paren' || close.value !== ')') {
        throw new Error('Mismatched parentheses.');
      }
      return inner;
    }

    throw new Error('Unexpected token in expression.');
  }
}

export function formatNumberResult(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  if (Object.is(n, -0)) return '0';
  const rounded = Math.abs(n) < 1e-15 ? 0 : Number(n.toPrecision(12));
  return String(rounded);
}

export function evaluateExpression(expr: string, opts: EvaluateOptions = {}): EvaluateResult {
  const mode = opts.mode || 'standard';
  const angleMode = opts.angleMode || 'deg';
  const tokens = tokenize(expr);
  const parser = new Parser(tokens, mode, angleMode);
  const value = parser.parse();
  return {
    value,
    formatted: formatNumberResult(value),
  };
}

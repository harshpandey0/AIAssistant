/**
 * Safe recursive-descent arithmetic expression evaluator.
 * Supports: +, -, *, /, %, ^ (power), unary +/-, parentheses, decimals, and scientific notation.
 * NEVER uses eval() or new Function().
 */

type TokenType = 'NUMBER' | 'OP' | 'LPAREN' | 'RPAREN';

interface Token {
  type: TokenType;
  value: string;
}

const MAX_EXPRESSION_LENGTH = 500;
const MAX_NESTING_DEPTH = 32;

function tokenize(expression: string): Token[] {
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(`Expression exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters`);
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < expression.length) {
    const ch = expression[i]!;

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let seenDot = false;

      while (i < expression.length && /[0-9.]/.test(expression[i]!)) {
        if (expression[i] === '.') {
          if (seenDot) throw new Error(`Invalid number literal near index ${i}`);
          seenDot = true;
        }
        numStr += expression[i];
        i += 1;
      }

      if (numStr === '.') {
        throw new Error(`Invalid number literal "." at index ${i - 1}`);
      }

      // Optional scientific notation exponent (e.g., 1e5, 2.5e-3)
      if (i < expression.length && (expression[i] === 'e' || expression[i] === 'E')) {
        numStr += expression[i];
        i += 1;
        if (i < expression.length && (expression[i] === '+' || expression[i] === '-')) {
          numStr += expression[i];
          i += 1;
        }
        let expDigits = '';
        while (i < expression.length && /[0-9]/.test(expression[i]!)) {
          expDigits += expression[i];
          i += 1;
        }
        if (!expDigits) {
          throw new Error(`Invalid exponent in number literal near index ${i}`);
        }
        numStr += expDigits;
      }

      tokens.push({ type: 'NUMBER', value: numStr });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^') {
      tokens.push({ type: 'OP', value: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: ch });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unsupported character "${ch}" at index ${i}`);
  }

  return tokens;
}

class Parser {
  private pos = 0;
  private depth = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    if (!tok) throw new Error('Unexpected end of expression');
    this.pos += 1;
    return tok;
  }

  parse(): number {
    if (this.tokens.length === 0) {
      throw new Error('Expression cannot be empty');
    }
    const value = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new Error(`Unexpected token "${this.tokens[this.pos]?.value}"`);
    }
    if (!Number.isFinite(value)) {
      throw new Error('Calculation resulted in a non-finite number');
    }
    return value;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (this.peek()?.type === 'OP' && (this.peek()?.value === '+' || this.peek()?.value === '-')) {
      const op = this.consume().value;
      const right = this.parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parsePower();
    while (
      this.peek()?.type === 'OP' &&
      (this.peek()?.value === '*' || this.peek()?.value === '/' || this.peek()?.value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parsePower();
      if (op === '*') {
        left *= right;
      } else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero');
        left %= right;
      }
    }
    return left;
  }

  private parsePower(): number {
    const base = this.parseUnary();
    if (this.peek()?.type === 'OP' && this.peek()?.value === '^') {
      this.consume();
      // Right-associative exponentiation
      const exponent = this.parsePower();
      if (Math.abs(exponent) > 1000) {
        throw new Error('Exponent magnitude is too large');
      }
      return Math.pow(base, exponent);
    }
    return base;
  }

  private parseUnary(): number {
    if (this.peek()?.type === 'OP' && (this.peek()?.value === '+' || this.peek()?.value === '-')) {
      const op = this.consume().value;
      const operand = this.parseUnary();
      return op === '-' ? -operand : operand;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) throw new Error('Unexpected end of expression');

    if (tok.type === 'NUMBER') {
      this.consume();
      const num = Number(tok.value);
      if (!Number.isFinite(num)) throw new Error(`Invalid numeric value "${tok.value}"`);
      return num;
    }

    if (tok.type === 'LPAREN') {
      this.depth += 1;
      if (this.depth > MAX_NESTING_DEPTH) {
        throw new Error('Expression nesting depth exceeds limit');
      }
      this.consume();
      const value = this.parseAddSub();
      const closing = this.peek();
      if (!closing || closing.type !== 'RPAREN') {
        throw new Error('Missing closing parenthesis');
      }
      this.consume();
      this.depth -= 1;
      return value;
    }

    throw new Error(`Unexpected token "${tok.value}"`);
  }
}

export function evaluateSafeMath(expression: string): number {
  const tokens = tokenize(expression);
  const parser = new Parser(tokens);
  const result = parser.parse();
  // Round away tiny IEEE-754 floating-point noise like 0.1 + 0.2 = 0.30000000000000004
  return Number(result.toPrecision(12));
}

import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '../../src/apps/calculator/evaluator';

describe('Calculator recursive-descent evaluator', () => {
  it('evaluates standard arithmetic with operator precedence and parentheses', () => {
    expect(evaluateExpression('2 + 3 * 4').formatted).toBe('14');
    expect(evaluateExpression('(2 + 3) * 4').formatted).toBe('20');
    expect(evaluateExpression('2 ^ 3 ^ 2', { mode: 'scientific' }).formatted).toBe('512');
    expect(evaluateExpression('-5 + +12 / 3').formatted).toBe('-1');
    expect(evaluateExpression('17 % 5').formatted).toBe('2');
  });

  it('supports scientific functions and deg/rad angle units', () => {
    expect(evaluateExpression('sqrt(144) + pow(2, 5)').formatted).toBe('44');
    expect(evaluateExpression('sin(90)', { mode: 'scientific', angleMode: 'deg' }).formatted).toBe('1');
    expect(evaluateExpression('cos(0)', { mode: 'scientific', angleMode: 'rad' }).formatted).toBe('1');
    expect(evaluateExpression('log(1000)').formatted).toBe('3');
    expect(evaluateExpression('round(pi * 100) / 100').formatted).toBe('3.14');
  });

  it('supports programmer bitwise operations and hex/binary/octal literals', () => {
    expect(evaluateExpression('0xff & 0x0f', { mode: 'programmer' }).formatted).toBe('15');
    expect(evaluateExpression('0b1010 | 0b0101', { mode: 'programmer' }).formatted).toBe('15');
    expect(evaluateExpression('0o10 << 2', { mode: 'programmer' }).formatted).toBe('32');
    expect(evaluateExpression('12 ^ 10', { mode: 'programmer' }).formatted).toBe('6');
  });

  it('rejects division by zero, unknown symbols, and arbitrary code injection attempts', () => {
    expect(() => evaluateExpression('10 / 0')).toThrow(/zero/i);
    expect(() => evaluateExpression('sqrt(-9)')).toThrow(/negative/i);
    expect(() => evaluateExpression('window.alert(1)')).toThrow();
    expect(() => evaluateExpression('process.exit(1)')).toThrow();
  });
});

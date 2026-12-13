import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv.js';

describe('csvCell', () => {
  it.each([
    ['=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
    ['+1', "'+1"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tx', "'\tx"],
    ['texto, com vírgula', '"texto, com vírgula"'],
    ['linha\nnova', '"linha\nnova"'],
    ['normal', 'normal'],
  ])('%j', (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it('números, nulos e datas', () => {
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(null)).toBe('');
    expect(csvCell(new Date('2026-12-12T00:00:00Z'))).toBe('2026-12-12T00:00:00.000Z');
  });

  it('monta linhas com CRLF', () => {
    expect(toCsv(['a', 'b'], [[1, '=x']])).toBe("a,b\r\n1,'=x\r\n");
  });
});

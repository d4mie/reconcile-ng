import { describe, expect, it } from 'vitest';
import { parseCsv, sniffDelimiter, toCsv } from '../src/csv';

describe('parseCsv', () => {
  it('parses simple rows and skips blank lines', () => {
    expect(parseCsv('a,b\n1,2\n\n3,4\n')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
  });
  it('handles quotes, embedded commas, quotes and newlines', () => {
    expect(parseCsv('x,y\n"1,000.00","he said ""hi"""\n"multi\nline",z')).toEqual([
      ['x', 'y'],
      ['1,000.00', 'he said "hi"'],
      ['multi\nline', 'z'],
    ]);
  });
  it('handles CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('keeps empty trailing fields', () => {
    expect(parseCsv('a,b,c\n1,,\n')).toEqual([['a', 'b', 'c'], ['1', '', '']]);
  });
  it('sniffs semicolons and tabs', () => {
    expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('toCsv', () => {
  it('quotes when needed and round-trips', () => {
    const csv = toCsv(['h1', 'h2'], [['a,b', 'say "x"'], [1, null]]);
    expect(parseCsv(csv)).toEqual([['h1', 'h2'], ['a,b', 'say "x"'], ['1', '']]);
  });
  it('neutralises spreadsheet formulas but keeps negative numbers', () => {
    const csv = toCsv(['v'], [['=HYPERLINK("x")'], ['-1500.00'], ['@SUM(A1)']]);
    const rows = parseCsv(csv).slice(1).map((r) => r[0]);
    expect(rows).toEqual([`'=HYPERLINK("x")`, '-1500.00', `'@SUM(A1)`]);
  });
});

import { describe, expect, it } from 'vitest';
import { INDEXED_SALARIES } from '../config/indexed-salaries.mjs';
import { isIndexed, LPA_BRACKETS } from './brackets';

describe('indexed salaries', () => {
  it('all have a page', () => {
    const pages: readonly number[] = LPA_BRACKETS;
    for (const lpa of INDEXED_SALARIES) expect(pages).toContain(lpa);
  });

  it('leave the in-between salaries out', () => {
    expect(isIndexed(12)).toBe(true);
    expect(isIndexed(13.5)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { VERSION } from '../../src/index.js';

describe('Package entry point', (): void => {
  it('should expose the current package version', (): void => {
    expect(VERSION).toBe('0.1.0');
  });
});

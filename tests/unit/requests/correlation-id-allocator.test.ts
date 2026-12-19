import { describe, expect, it, vi } from 'vitest';
import { WebSocketClientError } from '../../../src/errors/websocket-client-error.js';
import type { WebSocketClientErrorCode } from '../../../src/errors/websocket-client-error.js';
import { CorrelationIdAllocator } from '../../../src/requests/correlation-id-allocator.js';

function createId(value: number): string {
  return `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
}

function expectAllocationFailure(
  allocator: CorrelationIdAllocator,
  pending: ReadonlyMap<string, unknown>,
  code: WebSocketClientErrorCode,
  message: string,
): void {
  let failure: unknown;

  try {
    allocator.allocate(pending);
  } catch (error: unknown) {
    failure = error;
  }

  expect(failure).toBeInstanceOf(WebSocketClientError);
  expect(failure).toMatchObject({ code, message });
}

describe('CorrelationIdAllocator', (): void => {
  const generationMessage: string = 'WebSocket request correlation identifier generation failed.';
  const collisionMessage: string =
    'Unable to allocate an unused WebSocket request correlation identifier.';

  it('should generate a secure UUID version 4 by default', (): void => {
    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator();

    const identifier: string = allocator.allocate(new Map<string, unknown>());

    expect(identifier).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    );
    expect(allocator.recentCount).toBe(1);
  });

  it('should support a replaceable generator and canonicalize identifiers', (): void => {
    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator(
      (): string => 'C127EF99-7C91-4AD7-8FD8-3282E364FD41',
    );

    expect(allocator.allocate(new Map<string, unknown>())).toBe(
      'c127ef99-7c91-4ad7-8fd8-3282e364fd41',
    );
  });

  it('should fail when secure UUID generation is unavailable', (): void => {
    vi.stubGlobal('crypto', undefined);

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator();

    expectAllocationFailure(
      allocator,
      new Map<string, unknown>(),
      'CORRELATION_ID_GENERATION_FAILED',
      generationMessage,
    );
    expect(allocator.recentCount).toBe(0);
  });

  it('should sanitize generator exceptions', (): void => {
    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => {
      throw new Error('Sensitive generator failure.');
    });

    expectAllocationFailure(
      allocator,
      new Map<string, unknown>(),
      'CORRELATION_ID_GENERATION_FAILED',
      generationMessage,
    );
    expect(allocator.recentCount).toBe(0);
  });

  it('should reject non-string results from an untyped generator', (): void => {
    vi.stubGlobal('crypto', {
      randomUUID: (): number => 123,
    });

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator();

    expectAllocationFailure(
      allocator,
      new Map<string, unknown>(),
      'CORRELATION_ID_GENERATION_FAILED',
      generationMessage,
    );
  });

  it('should reject malformed identifiers and unsupported UUID versions', (): void => {
    const invalid: string[] = [
      '',
      'private-token',
      '00000000-0000-1000-8000-000000000001',
      '00000000-0000-4000-0000-000000000001',
      createId(1) + '\n',
    ];

    for (const candidate of invalid) {
      const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => candidate);

      expectAllocationFailure(
        allocator,
        new Map<string, unknown>(),
        'CORRELATION_ID_GENERATION_FAILED',
        generationMessage,
      );
    }
  });

  it('should retry a collision with an active pending identifier', (): void => {
    const pending: Map<string, unknown> = new Map<string, unknown>([
      [createId(1), 'existing request'],
    ]);
    let calls: number = 0;

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => {
      calls += 1;

      return createId(calls);
    });

    expect(allocator.allocate(pending)).toBe(createId(2));
    expect(calls).toBe(2);
    expect(pending.get(createId(1))).toBe('existing request');
    expect(pending.size).toBe(1);
  });

  it('should not reuse a recently allocated identifier after settlement', (): void => {
    const pending: Map<string, unknown> = new Map<string, unknown>();
    let calls: number = 0;

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => {
      calls += 1;

      return createId(calls <= 2 ? 1 : 2);
    });

    const first: string = allocator.allocate(pending);

    pending.set(first, 'request');
    pending.delete(first);

    expect(allocator.allocate(pending)).toBe(createId(2));
    expect(calls).toBe(3);
    expect(allocator.recentCount).toBe(2);
  });

  it('should stop after a bounded number of collisions', (): void => {
    let calls: number = 0;

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => {
      calls += 1;

      return createId(1);
    });

    const pending: Map<string, unknown> = new Map<string, unknown>();

    allocator.allocate(pending);
    calls = 0;

    expectAllocationFailure(allocator, pending, 'CORRELATION_ID_COLLISION', collisionMessage);

    expect(calls).toBe(8);
    expect(allocator.recentCount).toBe(1);
    expect(pending.size).toBe(0);
  });

  it('should bound recent history while protecting older active requests', (): void => {
    const pending: Map<string, unknown> = new Map<string, unknown>();
    let sequence: number = 0;
    let repeatOldest: boolean = false;

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => {
      if (repeatOldest) {
        repeatOldest = false;

        return createId(1);
      }

      sequence += 1;

      return createId(sequence);
    });

    const first: string = allocator.allocate(pending);

    pending.set(first, 'long-running request');

    for (let index: number = 0; index < 1024; index += 1) {
      allocator.allocate(pending);
    }

    expect(allocator.recentCount).toBe(1024);

    repeatOldest = true;

    expect(allocator.allocate(pending)).toBe(createId(1026));
    expect(allocator.recentCount).toBe(1024);
    expect(pending.get(first)).toBe('long-running request');
  });

  it('should maintain independent identifier histories', (): void => {
    const first: CorrelationIdAllocator = new CorrelationIdAllocator((): string => createId(1));
    const second: CorrelationIdAllocator = new CorrelationIdAllocator((): string => createId(1));

    expect(first.allocate(new Map<string, unknown>())).toBe(createId(1));
    expect(second.allocate(new Map<string, unknown>())).toBe(createId(1));

    expect(first.recentCount).toBe(1);
    expect(second.recentCount).toBe(1);
  });
});

import { describe, expect, it } from 'vitest';
import { WebSocketClientError } from '../../../src/errors/websocket-client-error.js';
import type { WebSocketClientErrorCode } from '../../../src/errors/websocket-client-error.js';
import { CorrelationIdAllocator } from '../../../src/requests/correlation-id-allocator.js';
import { PendingRequestRegistry } from '../../../src/requests/pending-request-registry.js';
import type { PendingRequestIdentity } from '../../../src/requests/pending-request-registry.js';

interface TestRequest extends PendingRequestIdentity {
  readonly operation: string;
}

function createRequest(
  correlationId: string,
  generation: symbol,
  operation: string = 'example.read',
): TestRequest {
  return { correlationId, generation, operation };
}

function createRegistry(capacity: number): PendingRequestRegistry<TestRequest> {
  return new PendingRequestRegistry<TestRequest>(capacity);
}

function expectRegistrationFailure(
  registry: PendingRequestRegistry<TestRequest>,
  request: TestRequest,
  code: WebSocketClientErrorCode,
): void {
  let failure: unknown;

  try {
    registry.register(request);
  } catch (error: unknown) {
    failure = error;
  }

  expect(failure).toBeInstanceOf(WebSocketClientError);
  expect(failure).toMatchObject({ code });
}

describe('PendingRequestRegistry', (): void => {
  it('should reject invalid internal capacities', (): void => {
    const invalid: number[] = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY];

    for (const capacity of invalid) {
      expect((): void => {
        new PendingRequestRegistry<TestRequest>(capacity);
      }).toThrow(RangeError);
    }
  });

  it('should initialize an empty registry', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const generation: symbol = Symbol();

    expect(registry.size).toBe(0);
    expect(registry.full).toBe(false);
    expect(registry.has('unknown')).toBe(false);
    expect(registry.get('unknown', generation)).toBeUndefined();
  });

  it('should register and retrieve a request by identifier and generation', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const generation: symbol = Symbol();
    const request: TestRequest = createRequest('first', generation, 'example.update');

    registry.register(request);

    expect(registry.size).toBe(1);
    expect(registry.has('first')).toBe(true);
    expect(registry.get('first', generation)).toBe(request);
    expect(registry.get('first', generation)?.operation).toBe('example.update');
    expect(registry.get('first', Symbol())).toBeUndefined();
  });

  it('should support out-of-order request lookup and removal', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(3);
    const generation: symbol = Symbol();
    const first: TestRequest = createRequest('first', generation);
    const second: TestRequest = createRequest('second', generation);
    const third: TestRequest = createRequest('third', generation);

    registry.register(first);
    registry.register(second);
    registry.register(third);

    expect(registry.get('third', generation)).toBe(third);
    expect(registry.remove(third)).toBe(true);
    expect(registry.get('first', generation)).toBe(first);
    expect(registry.remove(first)).toBe(true);
    expect(registry.get('second', generation)).toBe(second);
    expect(registry.size).toBe(1);
  });

  it('should reject duplicate identifiers even across generations', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const generation: symbol = Symbol();
    const replacementGeneration: symbol = Symbol();
    const request: TestRequest = createRequest('first', generation);

    registry.register(request);

    expectRegistrationFailure(
      registry,
      createRequest('first', generation),
      'CORRELATION_ID_COLLISION',
    );
    expectRegistrationFailure(
      registry,
      createRequest('first', replacementGeneration),
      'CORRELATION_ID_COLLISION',
    );

    expect(registry.get('first', generation)).toBe(request);
    expect(registry.get('first', replacementGeneration)).toBeUndefined();
    expect(registry.size).toBe(1);
  });

  it('should enforce capacity and allow registration after removal', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const generation: symbol = Symbol();
    const first: TestRequest = createRequest('first', generation);
    const second: TestRequest = createRequest('second', generation);
    const third: TestRequest = createRequest('third', generation);

    registry.register(first);
    registry.register(second);

    expect(registry.full).toBe(true);

    expectRegistrationFailure(registry, third, 'MAX_PENDING_REQUESTS');

    expect(registry.size).toBe(2);
    expect(registry.has('third')).toBe(false);

    expect(registry.remove(first)).toBe(true);
    expect(registry.full).toBe(false);

    registry.register(third);

    expect(registry.get('third', generation)).toBe(third);
    expect(registry.full).toBe(true);
  });

  it('should remove only the exact registered request once', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const generation: symbol = Symbol();
    const request: TestRequest = createRequest('first', generation);

    registry.register(request);

    expect(registry.remove(createRequest('first', generation))).toBe(false);
    expect(registry.remove(request)).toBe(true);
    expect(registry.remove(request)).toBe(false);
    expect(registry.get('first', generation)).toBeUndefined();
    expect(registry.size).toBe(0);
  });

  it('should prevent obsolete request references from removing replacements', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const previousGeneration: symbol = Symbol();
    const currentGeneration: symbol = Symbol();
    const previous: TestRequest = createRequest('first', previousGeneration);
    const current: TestRequest = createRequest('first', currentGeneration);

    registry.register(previous);
    registry.remove(previous);

    registry.register(current);

    expect(registry.remove(previous)).toBe(false);
    expect(registry.get('first', previousGeneration)).toBeUndefined();
    expect(registry.get('first', currentGeneration)).toBe(current);
    expect(registry.size).toBe(1);
  });

  it('should detach all requests of one generation before returning them', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(3);
    const previousGeneration: symbol = Symbol();
    const currentGeneration: symbol = Symbol();
    const first: TestRequest = createRequest('first', previousGeneration);
    const second: TestRequest = createRequest('second', currentGeneration);
    const third: TestRequest = createRequest('third', previousGeneration);

    registry.register(first);
    registry.register(second);
    registry.register(third);

    const removed: TestRequest[] = registry.takeGeneration(previousGeneration);

    expect(removed).toEqual([first, third]);
    expect(registry.size).toBe(1);
    expect(registry.get('first', previousGeneration)).toBeUndefined();
    expect(registry.get('third', previousGeneration)).toBeUndefined();
    expect(registry.get('second', currentGeneration)).toBe(second);
    expect(registry.takeGeneration(previousGeneration)).toEqual([]);
  });

  it('should detach every request and allow subsequent registration', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(2);
    const first: TestRequest = createRequest('first', Symbol());
    const second: TestRequest = createRequest('second', Symbol());
    const third: TestRequest = createRequest('third', Symbol());

    registry.register(first);
    registry.register(second);

    expect(registry.takeAll()).toEqual([first, second]);
    expect(registry.size).toBe(0);
    expect(registry.full).toBe(false);
    expect(registry.takeAll()).toEqual([]);

    registry.register(third);

    expect(registry.get('third', third.generation)).toBe(third);
  });

  it('should support allocation without exposing the internal map', (): void => {
    const registry: PendingRequestRegistry<TestRequest> = createRegistry(3);
    const generation: symbol = Symbol();
    const firstId: string = '00000000-0000-4000-8000-000000000001';
    const secondId: string = '00000000-0000-4000-8000-000000000002';
    const first: TestRequest = createRequest(firstId, generation);
    let calls: number = 0;

    registry.register(first);

    const allocator: CorrelationIdAllocator = new CorrelationIdAllocator((): string => {
      calls += 1;

      return calls === 1 ? firstId : secondId;
    });

    const identifier: string = allocator.allocate(registry);

    expect(identifier).toBe(secondId);

    registry.register(createRequest(identifier, generation));

    expect(calls).toBe(2);
    expect(registry.size).toBe(2);
    expect(registry.get(firstId, generation)).toBe(first);
  });
});

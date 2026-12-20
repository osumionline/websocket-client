# Testing and Quality Strategy

## 1. Principles

Testing is an integral part of incremental development.

Each development block introduces tests for its actual behavior.

Separate deterministic unit tests, real integration tests and
performance measurements.

Do not introduce placeholder tests for unimplemented functionality.

Do not report expected results as observed results.

## 2. Current development checks

Both repositories provide:

```text
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:coverage
npm run build
npm run check
npm pack --dry-run
```

The `check` script combines formatting, linting, type checking,
unit tests and package building.

Coverage and package inspection are separate checks.

The runtime repository additionally provides:

```text
npm run test:package
```

This command builds, packs, installs and validates the runtime
in an isolated temporary consumer.

Use `npm ci` for clean dependency installation.

Integration and benchmark scripts will be introduced when
their respective implementations are available.

## 3. Test organization

The intended test organization includes:

```text
tests/
├── unit/
├── integration/
├── fixtures/
├── types/
└── performance/
```

Consumer fixtures and real example applications may use
independent directories outside the primary unit test suite.

Each test category must have a documented execution command
when introduced.

Unit tests must not require access to external servers.

## 4. Unit testing

Use Vitest for deterministic unit testing.

The runtime uses replaceable transports, clocks, timers and
identifier generation where required.

The generator uses controlled contract and filesystem fixtures.

Prefer precise assertions over broad snapshots.

Snapshots may supplement tests when their generated contents
are intentionally reviewed.

Do not update snapshots automatically to hide regressions.

## 5. L02 - Transport and connection tests

Validate:

- Constructor does not open a connection.
- Native transport abstraction.
- Replaceable transport factory.
- Static URL configuration.
- Asynchronous URL providers.
- Invalid configuration.
- Successful connection.
- Connection failure.
- Connection timeout.
- Concurrent connect calls.
- Explicit disconnection.
- Closing timeout.
- Explicit reconnect.
- Idempotent lifecycle operations.
- Disposal.
- Obsolete connection callbacks.
- Cancellation of active connection attempts.
- Listener and timer cleanup.
- Reentrant lifecycle operations.

Verify that obsolete transports cannot modify the current
logical connection.

### 5.1. Implemented transport unit tests

L02.1 introduces two transport unit test suites:

- `tests/unit/transport/native-websocket-transport.test.ts`.
- `tests/unit/transport/fake-websocket-transport.test.ts`.

The native transport suite replaces the global WebSocket
constructor with a controlled EventTarget-based stub.

The fake transport suite validates deterministic connection,
message, send failure, closure and listener behavior.

The fake transport also supports captured callbacks that can
be invoked after unsubscription to simulate obsolete
connection notifications.

Both suites run through the regular Vitest unit test command.

They do not require a real network connection.

Real WebSocket interoperability remains subject to subsequent
integration testing.

### 5.2. Implemented configuration unit tests

L02.2 adds 15 unit tests covering:

- Static WebSocket URL validation.
- Asynchronous URL provider configuration.
- Subprotocol validation and duplicate detection.
- Preservation of subprotocol ordering.
- Default and custom transport factories.
- Connection and closing timeout validation.
- Defensive configuration copying and freezing.
- Typed configuration errors.
- Protection of sensitive configuration values.

Configuration validation does not establish a connection
or execute asynchronous URL providers.

URL resolution, connection deadlines and the initial
connection establishment error behavior are covered by
the L02.4 tests described below.

### 5.3. Implemented connection state unit tests

L02.3 introduces two additional unit test suites:

- `tests/unit/connection/connection-state-store.test.ts`.
- `tests/unit/client/websocket-client.test.ts`.

The connection state store suite contains nine tests covering:

- Immutable initial snapshots.
- Immediate delivery of the current snapshot.
- Snapshot changes without mutation of previous snapshots.
- Suppression of redundant notifications.
- Metadata changes without logical state transitions.
- Independent subscriptions and idempotent unsubscription.
- Isolation of synchronous and asynchronous listener failures.
- Reentrant snapshot updates.
- Subscription changes during notification.

The public client suite contains six tests covering:

- Construction without creating a physical connection.
- State observation without creating a physical connection.
- Deferred evaluation of asynchronous URL providers.
- Invalid configuration rejection.
- Snapshot immutability and sensitive configuration isolation.
- Independence of client instances.

These tests do not establish physical WebSocket connections.

Connection establishment and its initial concurrency
behavior are covered by the L02.4 tests.

### 5.4. Implemented connection establishment tests

L02.4 introduces four additional unit test suites:

- `tests/unit/connection/connection-attempt.test.ts`.
- `tests/unit/connection/resolve-connection-url.test.ts`.
- `tests/unit/client/websocket-client-connect.test.ts`.
- `tests/unit/client/websocket-client-connect-regression.test.ts`.

The connection attempt and URL resolution suites contain
15 tests covering:

- Connection attempt deadline management.
- Idempotent attempt settlement.
- Abort signal propagation.
- Static and asynchronous URL resolution.
- URL validation.
- Sanitized URL provider failures.
- Cancellation while resolving a URL.
- Ignoring late provider fulfillment and rejection.

The public connection establishment suite contains
10 tests covering the initial connect() lifecycle,
shared connection attempts, connection timeouts,
transport failures and state snapshot updates.

The connection establishment regression suite contains
10 additional tests covering:

- Late URL provider fulfillment and rejection.
- Obsolete events from timed-out transports.
- Duplicate lifecycle events.
- Messages received before protocol processing is implemented.
- Shared connection failures and reentrant retries.
- Transport listener registration failures.
- Exceptions during listener removal and transport closure.
- Outgoing buffer inspection failures.
- Transport closure during listener registration.
- Reentrant closure during outgoing buffer inspection.

The regression suite verifies that an invalidated connection
cannot become the current connected transport again.

L02.4 adds 35 unit tests in total, resulting in
90 passing tests across 10 test files.

Tests use controlled providers, deterministic transports
and simulated lifecycle events. They do not demonstrate
real WebSocket server interoperability.

### 5.5. Implemented explicit lifecycle operation tests

L02.5 introduces four additional client unit test suites:

- `tests/unit/client/websocket-client-disconnect.test.ts`.
- `tests/unit/client/websocket-client-reconnect.test.ts`.
- `tests/unit/client/websocket-client-dispose.test.ts`.
- `tests/unit/client/websocket-client-lifecycle-regression.test.ts`.

Additional terminal state behavior is tested in the
existing connection state store suite.

Explicit disconnection tests cover:

- Idempotent disconnection.
- Shared concurrent disconnection operations.
- Cancellation of active connection attempts.
- Closing state transitions.
- Successful transport closing.
- Transport closing timeouts.
- Exceptional transport closing behavior.
- Retention of state subscriptions.

Explicit reconnection tests cover:

- Reconnection from disconnected, connecting and connected states.
- Shared concurrent connection and reconnection operations.
- Closing the previous transport before creating a replacement.
- Repeated asynchronous URL resolution.
- Cancellation of active reconnection operations.
- Independent connection and closing deadlines.
- Closing failures that prevent replacement connections.

Disposal tests cover:

- Immediate prevention of new connection operations.
- Idempotent disposal.
- Disposal during other lifecycle operations.
- Reuse of active closing operations.
- Final disposed state notification.
- State listener removal and terminal snapshot access.
- Disposal completion following transport closing failures.

Lifecycle regression tests additionally cover:

- Reentrant lifecycle operations from state notifications.
- Synchronous close events during listener registration.
- Synchronous close events during transport state inspection.
- Exceptions after successful synchronous closure.
- Exceptional listener registration and removal.
- Repeated connection and disconnection cycles.
- Isolation between independent clients.
- Disposal during transport factory execution.
- Obsolete cleanup that must not overwrite newer lifecycle states.

L02.5 adds 50 unit tests.

At the end of L02.5, the runtime contained
140 passing unit tests across 14 files.

The tests use controlled transport implementations and
deterministic lifecycle scenarios.

These results do not establish interoperability with
real WebSocket servers.

### 5.6. Implemented lifecycle hardening tests

L02.6 introduces three additional client unit test suites:

- `tests/unit/client/websocket-client-establishment-reentrancy.test.ts`.
- `tests/unit/client/websocket-client-generation-isolation.test.ts`.
- `tests/unit/client/websocket-client-lifecycle-hardening.test.ts`.

Additional tests extend the existing suites:

- `tests/unit/connection/resolve-connection-url.test.ts`.
- `tests/unit/connection/connection-state-store.test.ts`.

L02.6.A adds six tests covering:

- Synchronous opening during listener registration.
- Opening followed by listener registration failure.
- Opening followed by closure during registration.
- Reentrant opening during outgoing buffer inspection.
- Reentrant opening followed by buffer inspection failure.
- Cancellation of deferred opening.

L02.6.B adds five tests covering:

- Obsolete cleanup after a newer cancelled reconnection.
- Reentrant lifecycle operations during listener removal.
- Reentrant lifecycle operations during transport state inspection.
- Obsolete transport and closing callbacks after replacement.
- Late closure after a closing timeout.
- Late URL provider rejection after explicit reconnection.

L02.6.C adds seven tests covering:

- Abort listener removal after successful URL resolution.
- Callback detachment after cancellation.
- Ignored late provider fulfillment and rejection.
- Cleanup when a provider promise never settles.
- Cancellation during provider execution.
- Subscription release during reentrant terminal notification.

L02.6.D adds six tests covering:

- Connection timeout despite interrupted provider abort event propagation.
- Disconnection and disposal despite interrupted abort event propagation.
- Synthetic abort events dispatched by a provider.
- Cancelled URL resolution followed by synchronous replacement
  opening and terminal disposal.
- Disposal during outgoing buffer inspection.

Tests verify relevant promise outcomes, immutable snapshots,
transport listener counts and timer cleanup.

Temporary Node.js diagnostics using WeakRef and explicit garbage
collection were used to investigate reference retention.

Garbage collection timing is implementation-dependent.

The deterministic unit test suite does not require garbage
collection to run at a specific time.

L02.6 adds 24 unit tests.

The runtime contains 164 passing unit tests across 17 files.

Real WebSocket server interoperability and performance
measurements remain pending.

### 5.7. Installed package and final L02 validation

L02.7 introduces the following files:

- `scripts/check-package.mjs`.
- `tests/package/public-api.mts`.

The isolated consumer installs the local npm tarball offline
and compiles with TypeScript 6.0.3 in strict NodeNext mode
without Node.js ambient types.

The check validates the packaged files, root runtime exports,
public type declarations, custom transport integration,
explicit lifecycle operations, typed errors and restrictions
on internal package imports.

It requires no real WebSocket server.

The consumer check runs separately from Vitest and is included
in every runtime CI matrix job.

All four jobs passed 164 unit tests across 17 files and the
installed package check.

The final L02 regression review completes the current
transport and lifecycle acceptance criteria.

Real server interoperability, broader compatibility and
performance validation remain pending.

## 6. L03 - Correlation and request tests

Validate:

- Successful request and response.
- Multiple concurrent requests.
- Out-of-order responses.
- Unknown correlation identifiers.
- Duplicate identifiers.
- Incorrect action or response discriminator.
- Incorrect connection generation.
- Timeout.
- Delayed timeout callbacks.
- Cancellation before sending.
- Cancellation after sending.
- Late responses.
- Duplicate responses.
- Transport send failures.
- Pending request limits.
- Buffered outgoing data limits.
- Connection loss with pending requests.
- Correlated native errors.
- Uncorrelated native errors.
- Remote application errors.
- Not-sent and possibly-sent delivery states.
- Pending request cleanup.

Verify that an operation is not automatically replayed.

### 6.1. Implemented L03.1 foundation tests

The runtime contains the following dedicated unit test files:

- `tests/unit/requests/correlation-id-allocator.test.ts`
  (11 tests): secure generation, invalid results, sanitized
  failures, lowercase normalization, active and recent identifier
  collisions, bounded retries and bounded independent histories.
- `tests/unit/requests/pending-request-registry.test.ts`
  (11 tests): capacity, duplicate rejection, generation-aware
  lookup, out-of-order access, identity-safe removal, bulk
  generation detachment and complete registry detachment.
- `tests/unit/requests/request-config.test.ts`
  (7 tests): defaults, immutable configuration, positive safe
  integer capacity boundaries, invalid generator configuration
  and generator inactivity during the connection lifecycle.

The installed package consumer also configures a custom
generator and capacity through the public package API.

At the L03.1.C revision all 193 unit tests in 20 files passed
in the four configured CI environments.

These tests validate request management foundations only.
They do not yet demonstrate real request transmission,
response settlement, deadlines or cancellation behavior.

### 6.2. Implemented L03.2.A and L03.2.B tests

L03.2.A adds seven tests in
`tests/unit/requests/websocket-request-error.test.ts`
covering error inheritance, optional correlation identifiers,
delivery classifications for cancellation and timeout, and
preservation of the existing connection and configuration errors.

L03.2.B extends request-config.test.ts to nine tests,
including request timeout defaults, independent valid timeout
boundaries, invalid values and absence of request timers
during client construction.

L03.2.B additionally adds eleven tests in
`tests/unit/requests/request-lifetime.test.ts` covering:

- Deadline capture without timer scheduling.
- One notification at the monotonic deadline.
- Independent detection before a delayed timer callback.
- Rescheduling when a timer executes early.
- Already expired deadlines and already aborted signals.
- Isolation from caller-owned abort listeners.
- Ignoring synthetic abort events.
- Cleanup before interruption notification.
- Idempotent finish and rejection of repeated observation.

The installed TypeScript package consumer verifies public
request error exports, delivery state typing and request timeout
configuration.

All 213 tests across 22 files passed at the L03.2.B revision.
At that revision actual send classification, response matching
and combined request settlement remained pending.

### 6.3. Implemented L03.2.C and L03.2.D tests

L03.2.C adds fourteen tests in
`tests/unit/requests/pending-request-manager.test.ts` covering:

- Registration, immutable handles, count updates and capacity.
- Single settlement and identity-safe rejection.
- Prevention of premature response acceptance and duplicate send attempts.
- Delivery classification before and after a marked send attempt.
- Deadline checks at send and response boundaries.
- Synchronous expiry and cancellation during registration.
- Registration collision and capacity failures.
- Obsolete and forged request handles.
- Generation-specific and complete bulk rejection.
- Resource cleanup before reentrant count notification.
- Lifetime reuse protection and cleanup after unexpected observation failure.

At the L03.2.C revision, 227 tests across 23 files passed.

L03.2.D.1 extends the lifetime suite to thirteen tests,
including cancellation during a monotonic clock reading and
cancellation precedence during deadline evaluation.

Four additional tests in
`tests/unit/requests/pending-request-regression.test.ts` cover:

- Reentrant send and response checks during caller cancellation.
- Synchronous successful settlement followed by a send failure.
- Reentrant single request cleanup and replacement registration.
- Thirty-two deterministic mixed settlement cycles using the
  allocator and manager, with 96 requests in total.

Each mixed cycle verifies capacity recovery, zero pending entries
and zero remaining request timers. This is a deterministic
cleanup regression, not a memory-leak proof or performance benchmark.

At the final L03.2.D.1 revision all 233 tests across 24 files
passed in the four CI environments, including the installed
package consumer in every job.

The tests exercise the internal request manager, not actual
transport transmission, public request execution or real
protocol response matching. Those acceptance checks remain
pending.

### 6.4. L03.3.A outgoing request preparation

The L03.3.A tests exercise independently reviewable stages:

- Request option defaulting, valid overrides, invalid inputs,
  AbortSignal validation and option accessor failures.
- UTF-8 byte counting, including surrogate pairs and unmatched
  surrogates, outgoing size limits and buffered amount limits.
- Public request and validation type compatibility in the
  installed package consumer.
- Contract normalization, defensive copying, freezing, exact
  descriptor identity, duplicate detection, metadata and collection
  bounds, and invalid property and array shapes.
- Registered descriptor resolution, synchronous validator result
  checking, exception sanitization and rejection of transformed
  and asynchronous validator results.
- JSON snapshot independence, deep freezing, reserved fields,
  prototype-safe properties, numeric and structural constraints,
  cycle detection, shared references, depth, nodes and size bounds.
- Complete Osumi JSON envelopes, envelope validation, exact encoding
  and limits including metadata, escaped keys and string values.
- Interrupted preparation, cancellation and deadline precedence,
  logical generation invalidation, capacity changes, correlation
  allocation failures, checkpoints around application callbacks
  and lifetime cleanup or transfer.

The Node.js 24 failure in the initial request options suite
was resolved by replacing a version-dependent transparent
AbortSignal proxy assertion with a revoked-proxy case.

The final L03.3.A.5 revision passes 349 tests in 34 files.
All four CI jobs pass, including the installed package consumer.
See the validation log for intermediate revisions and coverage.

Preparation tests do not execute the transport send call,
perform actual pending registration or demonstrate response
matching. Public execution and lifecycle integration require
additional tests in L03.3.B and subsequent sub-blocks.

## 7. L04 - Events and validation tests

Validate:

- Interleaved events and responses.
- Multiple event listeners.
- Event listener removal.
- Listener registration during dispatch.
- Listener removal during dispatch.
- Listener exceptions.
- Rejected asynchronous listener callbacks.
- Unknown events.
- Invalid event schemas.
- Unsupported protocol versions.
- Unsupported event schema versions.
- Duplicate JSON property names.
- Equivalent escaped property names.
- Malformed JSON.
- Excessive message size.
- Excessive JSON depth.
- Excessive JSON node count.
- Unsafe numeric representations.
- Exact string values.
- Immutable incoming messages.
- Outgoing validation without caller object mutation.

Verify that malformed messages do not reach typed application
callbacks.

## 8. Reconnection tests

Validate:

- Automatic reconnection disabled by default.
- Explicitly enabled reconnection.
- Exponential backoff.
- Bounded jitter.
- Maximum delay.
- Maximum attempts.
- Stable connection counter reset.
- Cancellation of reconnect timers.
- Manual disconnect during reconnect.
- Disposal during reconnect.
- Fresh URL resolution.
- Obsolete connection callbacks.
- No automatic replay of requests.

Use deterministic time and randomness in unit tests.

Do not use real elapsed time when a fake clock can validate
the same behavior reliably.

## 9. RxJS tests

Validate:

- No connection when subscribing to state.
- Synchronous initial state emission.
- Distinct readiness changes.
- Cold request observables.
- Independent execution per request subscription.
- Subscription cancellation.
- External abort signal handling.
- Shared hot event streams.
- Listener reuse.
- Listener removal after the final unsubscribe.
- No implicit event replay.
- Subscription limits.
- Adapter-only disposal.
- Client ownership disposal.
- Stream completion.
- Reentrant subscription and disposal.

Verify that multiple subscribers do not create multiple
physical WebSocket connections.

## 10. L05 - AsyncAPI processing tests

Validate:

- Loading a valid local JSON document.
- Loading a valid document through HTTP or HTTPS.
- Failed retrieval.
- Source timeout.
- Source size limits.
- Malformed JSON.
- Duplicate JSON keys.
- Unsupported AsyncAPI specification version.
- Correct server perspective.
- Explicit server selection.
- Supported channel structures.
- Local reference resolution.
- Missing references.
- Unsupported external references.
- Cyclic reference handling.
- Supported requests and replies.
- Notification classification.
- Event classification.
- Independent correlation paths.
- Unsupported communication profiles.
- Ambiguous discriminators.
- Unsupported bindings and extensions.

Use real AsyncAPI parser execution.

A valid specification document that is outside the supported
subset must be rejected explicitly.

## 11. L06 - Models and validators

Validate:

- Primitive types.
- Reusable models.
- Nested objects and arrays.
- Required and optional properties.
- Nullable properties.
- Enumerations.
- Literal values.
- Supported unions and intersections.
- Additional property restrictions.
- Composed schema semantics.
- Recursive schemas where supported.
- Safe integers.
- Exact BIGINT strings.
- Exact DECIMAL strings.
- Supported formats.
- Unsupported schema constructs.

Validate generated runtime behavior with both valid and
invalid values.

Verify that validators do not coerce, remove, insert or
silently modify data.

Compile generated TypeScript declarations.

Execute standalone validators.

Verify that their packaging does not import the runtime
schema compiler or AsyncAPI parser into browser applications.

## 12. L07 - CLI and generation tests

Validate:

- CLI help and version.
- Missing required options.
- Mutually exclusive sources.
- Invalid names.
- Unsupported server selection.
- Angular 21 generation.
- Angular 22 generation.
- Identifier collisions.
- Filename collisions.
- Case-insensitive collisions.
- Deterministic output.
- Stable content hashes.
- Valid manifests.
- Missing generated files.
- Modified generated files.
- Stale generated files.
- Manual file protection.
- Unsafe path rejection.
- Symbolic link protection.
- Invalid manifest handling.
- Generation failure before writes.
- Write failure handling and rollback.
- Check-only execution.

Compare file bytes rather than relying exclusively on
semantic equality.

Verify that check-only mode does not modify destination
contents or create missing directories.

Use temporary isolated destination directories.

## 13. Type-level tests

Test public API types and generated models using strict
TypeScript compilation.

Include positive and negative consumer examples.

Use `@ts-expect-error` where an invalid operation must be
rejected by the type system.

Validate:

- Required request parameters.
- Optional parameters.
- Nullability.
- Invalid property types.
- Correct response types.
- Read-only incoming values.
- Event payload types.
- Public exports.
- Runtime declaration compatibility.

Do not rely only on transpilation without type checking.

## 14. Angular integration tests

Create real Angular 21 and Angular 22 consumer fixtures.

Install actual locally packed versions of both packages.

Compile and execute generated services.

Verify:

- Correct Angular decorators.
- Dependency injection.
- Provider configuration.
- Service scope and ownership.
- No automatic connection on service construction.
- Requests and responses.
- Event subscriptions.
- Resource cleanup.
- Production bundle generation.
- Restrictive Content Security Policy compatibility.

Use real browser execution.

Do not substitute a mocked browser DOM for network and CSP
integration tests.

## 15. L08 - Osumi Framework integration

Use an independent messaging server based on the real
Osumi Framework plugin-websocket.

The integration environment initially targets
plugin-websocket 2.1.0.

Validate:

- Actual WebSocket transport.
- Request envelope compatibility.
- Concurrent request correlation.
- Native dispatcher errors.
- Uncorrelated errors.
- Application-level responses.
- Event delivery.
- Strict JSON behavior.
- Authentication boundaries.
- Channel authorization behavior where applicable.
- Resource cleanup.
- Connection interruption.
- Notification reply behavior.

Use synthetic application data.

The example must not depend on the Void Universe backend,
database or production infrastructure.

## 16. L09 and L11 - STOMP integration

Introduce protocol-specific unit tests during L09.

Use a real Apache ActiveMQ Artemis environment during L11.

Validate:

- STOMP connection negotiation.
- Runtime connection headers.
- Publishing.
- Subscriptions.
- Unsubscription.
- Multiple destinations.
- Heartbeats.
- Receipts.
- Supported acknowledgement modes.
- Negative acknowledgement behavior.
- Broker errors.
- Connection interruption.
- Reconnection.
- Subscription recovery.
- Runtime message validation.
- Generated Angular service integration.

Evaluate interoperability with a compatible maintained
STOMP client, including STOMP.js where appropriate.

Do not use internal workplace broker credentials or
production messages.

## 17. Adversarial testing

L12 expands the failure and resource-protection tests.

Important scenarios include:

- Rapid connection and disconnection cycles.
- Repeated cancellation.
- Unexpected transport callback sequences.
- Listener reentrancy.
- Oversized messages.
- Excessive parsing complexity.
- Ambiguous JSON.
- Unsafe numbers.
- Invalid schema combinations.
- Potentially expensive regular expressions.
- Excessive contract complexity.
- Invalid reference graphs.
- Malicious generated identifiers.
- Path traversal.
- Modified ownership manifests.
- Unexpected filesystem changes.

Verify that resource-protection failures are deterministic
and do not silently corrupt client or generator state.

## 18. Coverage objectives

The initial stable release coverage objectives are:

| Metric     | Target |
| ---------- | ------ |
| Statements | 90%    |
| Lines      | 90%    |
| Functions  | 90%    |
| Branches   | 85%    |

Coverage thresholds will be introduced when meaningful
functional coverage exists.

Do not exclude important implementation files merely to
increase reported coverage.

Coverage does not replace meaningful assertions or real
integration testing.

Generated third-party helper code and justified exclusions
must be documented separately.

## 19. Runtime performance measurements

Measure representative JSON message sizes:

- 256 bytes.
- 1 KiB.
- 8 KiB.
- 32 KiB.
- 64 KiB.

Measure concurrent request counts:

- 1.
- 8.
- 16.
- 32.

Measure where appropriate:

- Message processing throughput.
- Request latency.
- Validation cost.
- Strict JSON processing cost.
- Deep immutability cost.
- Event distribution cost.
- Resource cleanup.
- Memory usage.

Report median and relevant percentile measurements,
including p50, p95 and p99 latency where appropriate.

Distinguish local runtime processing from network or
server execution latency.

## 20. Generator performance measurements

Use representative synthetic contracts containing
approximately:

- 1 operation.
- 10 operations.
- 50 operations.
- 200 operations.
- 500 operations.

Measure:

- Contract loading and parsing.
- Normalization.
- Model generation.
- Validator compilation.
- Service generation.
- Total generation duration.
- Memory usage.
- Generated source size.
- Production bundle impact.

Benchmark fixtures must exercise realistic reusable schemas
rather than only repeated empty operations.

## 21. Resource cleanup measurements

Use repeated lifecycle and request execution scenarios.

Include representative short, medium and extended
execution runs, such as:

- 30 seconds.
- 10 minutes.
- 60 minutes.

Measure resource counts and memory behavior where supported.

Distinguish an observed memory trend from proof that no
memory leak exists.

Use the same execution environment when comparing results.

Document warmup, sample counts and measurement methodology.

## 22. Performance result reporting

Record:

- Date.
- Tested commit.
- Package versions.
- Node.js and browser versions.
- Operating system.
- Relevant hardware.
- Test configuration.
- Actual measurement results.
- Known limitations.

Do not invent benchmark values.

Do not compare measurements from substantially different
environments without appropriate qualification.

Avoid unstable timing thresholds in the regular unit
test workflow.

Introduce regression budgets only after establishing
repeatable baseline measurements.

## 23. CI validation

The initial CI workflow validates:

- Clean dependency installation.
- Formatting.
- Linting.
- Type checking.
- Unit tests.
- Package building.
- Coverage.
- Package content inspection.

The runtime workflow additionally compiles and executes the
installed package consumer through `npm run test:package`.

The initial matrix uses Ubuntu and Windows with
Node.js 24.15.0 and 26.15.0.

Integration and browser workflows are introduced as
their corresponding tests become available.

Both repositories use the SHA-256 Git object format.

The checkout action explicitly sets `GIT_DEFAULT_HASH`
to `sha256`.

The workflow verifies the object format and checked-out
commit before installing dependencies.

The complete initial CI matrix passed on 2026-12-18.

Record checkout failures separately from application
test failures.

A workflow that does not reach test execution does
not provide functional test coverage.

## 24. Release acceptance

Before publication:

- Complete the relevant functional tests.
- Complete the required compatibility matrix.
- Complete applicable integration tests.
- Review adversarial test results.
- Record applicable benchmarks.
- Inspect package contents.
- Install actual npm tarballs.
- Review public documentation and changelogs.
- Complete and verify JSDoc for both packages (P067).
- Review dependency compatibility.
- Obtain explicit publication approval.

After publication, install the published versions and
execute smoke tests.

Record actual release validation in
[validation-log.md](validation-log.md).

# Shared Architecture Decisions

## Purpose

This document records the architecture decisions shared by
`@osumi/websocket-client` and `@osumi/asyncapi-to-angular`.

Accepted decisions may be superseded when justified by implementation,
compatibility or testing requirements.

A superseded decision must remain documented together with its replacement.

## ADR-001 - Independent repositories

Status: Accepted.

Maintain two independent GitHub repositories:

- `osumionline/websocket-client`.
- `osumionline/asyncapi-to-angular`.

Each repository owns its dependencies, tests, CI configuration,
documentation and release history.

A monorepo is not required.

## ADR-002 - Package names and license

Status: Accepted.

Use the npm package names:

- `@osumi/websocket-client`.
- `@osumi/asyncapi-to-angular`.

Both projects use the MIT license.

## ADR-003 - Independent releases

Status: Accepted.

Packages follow semantic versioning independently.

Initial development starts at version 0.1.0 with `private: true`
to prevent accidental publication.

Compatibility between the generator and runtime is expressed explicitly
rather than requiring identical package versions.

## ADR-004 - Framework-independent runtime

Status: Accepted.

The WebSocket runtime is implemented in TypeScript without a mandatory
Angular or RxJS dependency.

The core must remain usable by applications that do not use Angular.

## ADR-005 - Optional RxJS integration

Status: Accepted.

RxJS integration is implemented as a separate public entry point
within the runtime package.

RxJS is an optional peer dependency when that integration is introduced.

Observable subscriptions must not create additional physical WebSocket
connections.

## ADR-006 - One connection per client

Status: Accepted.

Each client instance manages one logical connection and its lifecycle.

Application components and observable subscriptions reuse the client.

Connection generation tracking prevents callbacks from previous
connections from modifying the current connection.

The implementation must account for the limitations of native WebSocket
closing and must not claim that a socket can be forcibly terminated
through unsupported browser APIs.

## ADR-007 - Explicit communication profiles

Status: Accepted.

Separate transport concerns from application protocol concerns.

The first stable release supports:

- JSON over WebSocket.
- STOMP over WebSocket.

Protocol-specific behavior is implemented explicitly.

Do not treat every communication protocol as interchangeable.

## ADR-008 - No application-specific business logic

Status: Accepted.

Neither package implements Void Universe business logic.

Authentication workflows, ticket renewal, state recovery, business
event deduplication and REST reconciliation belong to the consumer.

Broker credentials and connection metadata are supplied at runtime.

## ADR-009 - No automatic request replay

Status: Accepted.

Potentially executed operations must not be automatically resent.

Cancellation is local unless the application contract explicitly defines
a remote cancellation operation.

Connection loss must distinguish known local failures from unknown
remote operation outcomes.

Do not promise exactly-once delivery.

Do not implement unlimited offline queues.

L03.2.A represents request failures through WebSocketRequestError,
which extends WebSocketClientError. The delivery classification is
not-sent or possibly-sent and is independent of the error code.
A send attempt is conservatively considered possibly-sent before
entering the transport send call. An allocated correlation identifier
is optional; do not invent one.

L03.2.B uses a monotonic request deadline, independent of the
connection and closing deadlines. A delayed timeout callback
does not extend the validity of a response.

Local cancellation uses a private derived AbortSignal. Synthetic
abort events on the caller signal do not cancel the lifetime,
and ordinary caller listeners cannot suppress its internal
notification through stopImmediatePropagation().

If cancellation and expiry are both detected before either has
been notified, cancellation takes precedence. Once notified, an
interruption cannot be emitted again. This policy does not imply
remote operation cancellation or rollback.

L03.2.C introduces one-way delivery classification through
PendingRequestManager. A request is initially not-sent and
can transition to possibly-sent only once, after interruption
checking and immediately before the future transport send call.
A response cannot resolve an unmarked request. A later send
failure cannot overwrite an already accepted response.

L03.2.D checks cancellation and completion after a monotonic
clock reading, before scheduling or reporting expiry. The timer
is calculated from a single reading to avoid retaining resources
after reentrant completion. Internal regression tests validate
these boundaries without implementing real transport sending.

L03.3.A implements local request option normalization and
interruptible preparation before any transport send. Preparation
captures a monotonic deadline after option normalization and checks
cancellation before expiry, then current connection validity, at
the relevant checkpoints. All preparation failures are not-sent.
A correlation identifier is included only after successful allocation.
Preparation does not reserve a pending slot or schedule a timer.

A successful prepared request belongs to its original generation.
The subsequent execution path must either transfer its lifetime
to the pending manager or finish it, and must recheck validity
and interruption at the actual send boundary.

## ADR-010 - Correlation integrity

Status: Accepted.

Only an explicit, valid correlation identifier may associate an
incoming message with a pending request.

Arrival order, request count and temporal proximity are not correlation
mechanisms.

Validate both correlation and the expected response contract.

Uncorrelated errors must remain uncorrelated.

The policy for resolving pending operations after an uncorrelated
native error will be specified by the communication profile.

L03.1 implements correlation allocation with secure UUID
version 4 generation by default, without an insecure fallback.

Identifiers are validated and canonicalized to lowercase.
Collisions with active request identifiers or any of the
1024 most recently allocated identifiers are retried, with
a maximum of eight generation attempts per allocation.

The history is per client and survives reconnection.
It is bounded, not a proof of lifetime uniqueness.

A custom synchronous generator must produce fresh UUID
version 4 identifiers without deliberately reusing them
during the client lifetime.

Reject invalid generation results and exhausted collision
retries with sanitized typed errors.

L03.2.C requires exact immutable handle identity together with
correlation identifier and generation to settle an active entry.
Before completing promises, remove entries by identity, release
their lifetime resources and publish the live pending count.
For bulk rejection, detach and clean the entire affected batch
before notifying observers. Reentrant registrations or callbacks
cannot complete an obsolete entry or remove a replacement.

The request manager is internal. Actual connection readiness,
current generation checks and protocol contract matching must
still be enforced by the future request execution and response
processing paths.

L03.3.A introduces the fixed per-client contract registry.
Resolve requests by exact original registered descriptor identity;
matching operation IDs or copying metadata is not registration.
Retain normalized immutable metadata and validator references.
Do not invoke validators during configuration normalization.

Before each allocation attempt and after successful allocation,
interruptible preparation rechecks the relevant lifetime,
generation and capacity constraints. A successfully allocated
identifier remains in the bounded allocation history even if
subsequent preparation fails.

## ADR-011 - Strict runtime validation

Status: Accepted.

Use runtime validation without implicit coercion, default insertion
or silent property removal.

Detect ambiguous or malformed JSON before relying on its decoded value.

Duplicate decoded property names must be detected using the original
JSON representation.

Do not rely exclusively on `JSON.parse()` for duplicate detection
or exact numeric representation.

Preserve exact application-level integer and decimal values as strings
when required by the contract.

L03.3.A adds public type-only request and validation contracts.
Validators are synchronous and must return the original validated
value, not a coerced, mutated or replacement value. Runtime checks
require own data properties for the successful result discriminant
and value, with Object.is identity. Exceptions and malformed or
asynchronous results fail validation without exposing raw input.

For outgoing JSON, copy the caller's parameters into a deeply
frozen independent snapshot before validation. Reject unsupported
JavaScript values, accessors, symbols, sparse arrays, cycles,
non-finite numbers, unsafe integers and negative zero. Reject
reserved requestId and protocolVersion fields at the parameter root.
Do not invoke container toJSON hooks during encoding.

Only the outgoing JavaScript representation is implemented here.
Duplicate decoded incoming names, original numeric tokens and the
incoming immutability policy still require L04 implementation.

## ADR-012 - Bounded resources

Status: Accepted.

Provide configurable limits for pending requests, message size,
JSON depth, parsing work, buffered data and subscriptions.

Reconnection must use bounded backoff with jitter.

Resource limits must have documented semantics and must not imply
absolute process memory or network delivery guarantees.

L03.3.A implements configurable outgoing application-message
and buffered outgoing limits (65536 and 262144 UTF-8 bytes by
default). Use an exact UTF-8 byte count and compare against
the remaining buffer capacity without unsafe addition.

Outgoing JSON processing bounds depth (64) and value nodes
(32768), counting the root as depth 1 and every value as a node,
including scalars. Repeated references are copied and counted
independently; cycles fail. Envelope metadata and containers
count toward the same limits. An early size lower bound limits
snapshot work; exact encoded size is enforced separately.

Contract normalization also applies bounded descriptor metadata
and collection limits. These are application-level controls,
not guarantees of absolute memory consumption or protection
against arbitrary application callbacks or proxy behavior.

## ADR-013 - AsyncAPI specification and supported subset

Status: Accepted.

Use AsyncAPI 3.1.0.

Contracts are written from the server perspective.

For the initial JSON WebSocket profile:

- `receive` identifies an operation received by the server.
- `send` identifies messages sent by the server.
- Replies use AsyncAPI reply structures.
- Correlation identifiers are defined by the contract.

Specification validity does not imply generator support.

Reject unsupported constructions instead of silently approximating
their meaning.

## ADR-014 - Manual contracts

Status: Accepted.

Initial AsyncAPI contracts are maintained manually.

Automatic contract generation by Osumi Framework plugin-websocket
is a future enhancement and must not block these packages.

## ADR-015 - Build-time validator compilation

Status: Accepted.

Use the official AsyncAPI parser for contract processing.

Evaluate and implement Ajv standalone validator generation.

Perform schema compilation during CLI execution.

Generated browser code must not require dynamic code generation,
an AsyncAPI parser or a runtime schema compiler.

Validate the resulting browser code under a restrictive Content
Security Policy.

## ADR-016 - Angular integration

Status: Accepted.

Support Angular 21 and Angular 22.

The generator targets Angular 22 by default.

Use:

- Angular 21: `@Injectable({ providedIn: 'root' })`.
- Angular 22: `@Service()`.

Angular 21 output is selected with `--angular21`.

Generated services delegate transport and protocol behavior to the
runtime package.

## ADR-017 - Deterministic generation

Status: Accepted.

Equivalent input, options and tool versions must produce equivalent
generated output.

Generation must not depend on execution timestamps, local absolute
paths or filesystem enumeration order.

Use deterministic ordering, normalized output and generation manifests.

## ADR-018 - File ownership and generation safety

Status: Accepted.

The generator must distinguish generated files from manually maintained
files.

Detect filename and identifier collisions, including case-insensitive
filesystem collisions.

Do not overwrite unrelated manual files.

Detect modified generated files and stale generated files.

Validate the complete generation result before making filesystem changes.

Avoid partial results after failures.

Implement `--check` without modifying generated output.

## ADR-019 - Development environment

Status: Accepted.

Node.js 24 is the minimum declared Node.js version.

Node.js 26 is the primary development environment.

Use npm 12, TypeScript, ESLint, Prettier and Vitest.

Use exact direct development dependency versions and commit
`package-lock.json`.

Dependency upgrades are explicit and require validation.

## ADR-020 - TypeScript conventions

Status: Accepted.

Use strict TypeScript and explicit typing.

Code, comments and identifiers are written in English.

All classes require concise JSDoc describing their responsibility.

All constructors, methods, getters and named or assigned helper
functions, including private members and test utilities, require
English JSDoc explaining their behavior. Document every input
parameter with `@param`, return values with `@returns` where
applicable, and relevant exceptions with `@throws`.

Apply this convention to new and modified code immediately.
A complete review of remaining JSDoc omissions and accuracy
in both libraries is scheduled for L13 (P067).

Use default exports for files exporting one entity.

Use named exports for files exporting multiple entities.

Public package entry points expose a deliberate public API.

Do not add artificial exports.

Use ESM and an ES2022 compilation target.

The browser runtime must not depend on Node.js-specific APIs.

## ADR-021 - Testing and compatibility

Status: Accepted.

Separate unit tests, integration tests and performance measurements.

Use replaceable transports and deterministic test controls.

Validate both successful and unsuccessful communication paths.

Compile and execute real Angular 21 and Angular 22 consumers.

Validate npm tarballs instead of relying exclusively on repository
source imports.

## ADR-022 - Continuous integration

Status: Accepted.

Both repositories include a GitHub Actions workflow.

The initial matrix contains:

- Ubuntu with Node.js 24.15.0.
- Ubuntu with Node.js 26.15.0.
- Windows with Node.js 24.15.0.
- Windows with Node.js 26.15.0.

The workflow installs dependencies, runs development checks,
generates coverage and inspects package contents.

CI execution results are tracked independently of the workflow
configuration.

The checkout step explicitly sets `GIT_DEFAULT_HASH`
to `sha256` to match both repositories.

A subsequent verification step checks the repository
object format and confirms that HEAD matches the
workflow commit identifier.

No automatic publication is enabled.

## ADR-023 - Independent integration environments

Status: Accepted.

Use an independent messaging example for integration testing.

The JSON WebSocket integration uses the real Osumi Framework plugin.

The STOMP integration uses Apache ActiveMQ Artemis.

Neither environment depends on a functional Void Universe backend
or access to a private workplace broker.

## ADR-024 - STOMP scope

Status: Accepted.

Support STOMP over WebSocket as part of the initial stable
release scope.

Publishing, subscribing, heartbeats, receipts, acknowledgement modes
and reconnect behavior must respect STOMP semantics.

A receipt is not an application-level request response.

The choice of STOMP implementation is deferred to L09.

Native AMQP protocol clients are outside the initial release scope.

## ADR-025 - Security and diagnostics

Status: Accepted.

Do not log credentials, authentication tokens, private payloads
or sensitive connection information.

Expose typed errors and sanitized diagnostics.

Treat both network messages and imported contracts as untrusted input.

Validation and diagnostics must not create unbounded resource usage.

## ADR-026 - Documentation and approval workflow

Status: Accepted.

Develop in small, reviewable blocks.

Agree relevant architecture decisions before implementation.

The maintainer applies changes, executes tests, commits and pushes.

Review the published repository state before closing a development block.

Keep the development plan, decisions, pending work, validation results
and continuity documentation up to date.

Publications and GitHub releases require explicit maintainer approval.

## ADR-027 - Osumi correlation interoperability

Status: Accepted as an interoperability constraint.

Osumi Framework plugin-websocket uses an `action` and `data` request
envelope.

When native error correlation is configured to extract `data.requestId`,
the dispatcher returns that identifier in `meta.requestId`.

The distinction between outgoing correlation paths and incoming
correlation paths must be preserved.

Application-level successful responses and events remain defined by
their contracts.

The plugin does not automatically add correlation metadata to
successful component responses.

The exact default profile and its error recovery policy will be
consolidated in the runtime architecture documentation.

Reference:

- [plugin-websocket 2.1.0 message format](https://github.com/osumionline/plugin-websocket/blob/v2.1.0/docs/message-format.md)

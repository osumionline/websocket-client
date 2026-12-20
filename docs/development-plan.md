# Osumi WebSocket and AsyncAPI Development Plan

## 1. Overview

This development plan coordinates two independent packages belonging to the
Osumi ecosystem:

- [@osumi/websocket-client](https://github.com/osumionline/websocket-client)
- [@osumi/asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular)

Both packages are reusable libraries and must remain independent of the
business logic of their consuming applications.

The initial requirements originated during the technical design of Void
Universe. The scope was subsequently extended to support STOMP over WebSocket,
allowing the libraries to be used with compatible message brokers.

## 2. Package responsibilities

### 2.1. websocket-client

A TypeScript runtime library responsible for:

- Native WebSocket transport.
- Connection lifecycle management.
- Observable connection state.
- Request and response correlation.
- Concurrent requests.
- Timeouts and local cancellation.
- Event distribution.
- Runtime message validation.
- Configurable resource limits.
- Typed errors and diagnostics.
- Reconnection and backoff.
- Optional RxJS integration.
- JSON over WebSocket communication.
- STOMP over WebSocket communication.

The package must be usable independently of Angular and the AsyncAPI generator.

### 2.2. asyncapi-to-angular

A development-time CLI responsible for:

- Loading and validating AsyncAPI contracts.
- Identifying supported communication profiles.
- Generating TypeScript models.
- Generating operation parameters and event types.
- Generating runtime validators.
- Generating Angular services.
- Generating contract metadata.
- Creating deterministic generation manifests.
- Protecting manually maintained files.
- Checking whether generated files are up to date.

Generated services delegate communication responsibilities to
`@osumi/websocket-client`.

AsyncAPI parsers and schema compilers must not be included in the browser
application solely because generated services are used.

## 3. Communication profiles

### 3.1. JSON over WebSocket

The first supported profile targets JSON messages exchanged through native
WebSocket connections.

It supports:

- Requests and responses.
- Concurrent request correlation.
- Server-generated events.
- Operations without an application-level reply, where supported.
- Runtime validation.
- Configurable protocol metadata.
- Compatibility with Osumi Framework plugin-websocket.

The first real integration target is plugin-websocket 2.1.0.

### 3.2. STOMP over WebSocket

The second supported profile targets STOMP communication through WebSocket
connections with compatible message brokers.

Its initial integration target is Apache ActiveMQ Artemis.

The profile will address:

- Broker connection establishment.
- Runtime connection headers.
- Publishing messages.
- Subscribing to destinations.
- Unsubscribing.
- Heartbeats.
- Acknowledgement modes.
- Receipts.
- Reconnection.
- Subscription recovery policies.
- Typed message validation.
- Angular service generation.

STOMP-specific semantics must not be incorrectly mapped to JSON
request-response semantics.

The implementation strategy, including whether to reuse an existing STOMP
implementation, will be evaluated during L09.

### 3.3. Out of scope

The initial stable release does not require:

- Native AMQP 1.0 clients.
- Native AMQP 0-9-1 clients.
- MQTT.
- Kafka.
- Arbitrary AsyncAPI protocol support.
- Server-side broker administration.
- Durable offline message queues.
- Exactly-once delivery guarantees.
- Application-specific authentication or business logic.

Additional protocols may be considered after the initial stable releases.

## 4. Development blocks

| Block | Scope                                                 |
| ----- | ----------------------------------------------------- |
| L01   | Foundations, architecture, infrastructure and design  |
| L02   | WebSocket transport, lifecycle and connection state   |
| L03   | Requests, correlation, cancellation and errors        |
| L04   | Events, validation, reconnection and RxJS integration |
| L05   | AsyncAPI loading, parsing and contract normalization  |
| L06   | TypeScript models and runtime validator generation    |
| L07   | Angular services, CLI and deterministic generation    |
| L08   | Real Osumi Framework WebSocket integration            |
| L09   | STOMP runtime support                                 |
| L10   | STOMP contract support and Angular generation         |
| L11   | Real ActiveMQ Artemis integration                     |
| L12   | Adversarial testing, performance and regressions      |
| L13   | Documentation, examples and package preparation       |
| L14   | Publication, GitHub releases and smoke tests          |

## 5. L01 - Foundations

- L01.1: Repository organization, package names and licenses.
- L01.2: Development tools and dependency strategy.
- L01.3: Communication profiles and supported contracts.
- L01.4: Runtime architecture and public API design.
- L01.5: Testing, compatibility and validation strategy.
- L01.6: Repository initialization and development infrastructure.
- L01.7: Documentation consolidation and continuity.

L01 is complete when the foundations have been agreed, documented and
reviewed in both repositories.

Outstanding infrastructure validation must remain explicitly tracked.
An unsuccessful CI execution must never be recorded as a successful test.

## 6. L02 - WebSocket transport

Implement the native transport abstraction and its test replacement.

Implement connection configuration, lifecycle transitions, connection
timeouts, closing, disposal and resource cleanup.

Prevent callbacks belonging to previous connection generations from
modifying the current connection.

No request correlation or Angular integration is required to complete L02.

### 6.1. Implementation progress

L02.1 is complete.

The runtime provides public transport interfaces, a
replaceable native WebSocket transport factory and
a deterministic fake transport for unit testing.

L02.2 is complete.

The runtime provides validated and normalized connection
configuration, static and asynchronous URL provider types,
subprotocol validation, connection and closing timeout
configuration, and the initial typed error hierarchy.

The initial cross-platform CI matrix has been successfully
executed in both repositories after resolving the
SHA-256 repository checkout issue.

L02.3 is complete.

The public WebSocketClient class validates and encapsulates
its configuration without establishing a physical connection.

The runtime provides logical connection states, immutable
state snapshots and framework-independent state observations.

State subscriptions immediately receive the current snapshot,
support independent unsubscription and isolate listener failures.

L02.4 is complete.

The implementation was divided into three independently
validated sub-blocks:

- L02.4.A: Connection attempt deadlines and URL resolution.
- L02.4.B: Public connection establishment.
- L02.4.C: Connection establishment regression coverage.

The public connect() method reuses concurrent connection
attempts and establishes transports through the configured
transport factory.

A single connection timeout covers asynchronous URL resolution
and transport establishment.

Failed connection attempts are invalidated before cleanup.
Obsolete asynchronous results and transport callbacks cannot
modify the current connection.

At the end of L02.4, the runtime contained
90 passing unit tests.

L02.5 is complete.

The implementation was divided into four independently
validated sub-blocks:

- L02.5.A: Explicit disconnection and transport closing.
- L02.5.B: Explicit reconnection.
- L02.5.C: Terminal disposal.
- L02.5.D: Lifecycle coordination regression coverage.

The runtime now implements the public disconnect(),
reconnect() and dispose() methods.

Explicit closing uses an independent configurable
closing deadline.

Lifecycle operations coordinate active connection attempts,
transport closure, cancellation and terminal disposal.

Disposed clients cannot establish new connections.

State subscriptions survive disconnection and reconnection,
but are released after terminal disposal notification.

Fifty unit tests were added during L02.5.

At the end of L02.5, the runtime contained
140 passing unit tests across 14 files.

All four configured CI environments passed.

L02.6 is complete.

The implementation was divided into four independently
validated sub-blocks:

- L02.6.A: Connection establishment and reentrant opening events.
- L02.6.B: Connection generation isolation.
- L02.6.C: URL resolution and state subscription resource cleanup.
- L02.6.D: Joint lifecycle hardening regression coverage and cancellation isolation.

The runtime prevents premature or duplicate connection
establishment caused by synchronous transport callbacks.

Lifecycle generation identifiers prevent obsolete cleanup
from overwriting more recent lifecycle snapshots.

Cancelled URL provider callbacks and released state
subscriptions detach unnecessary references.

Provider cancellation and internal connection cancellation
use independent signals controlled by one connection attempt
and one connection deadline.

Twenty-four unit tests were added during L02.6.

The runtime now contains 164 passing unit tests
distributed across 17 test files.

All four configured CI environments passed.

No new public client methods, dependencies or configuration
requirements were introduced.

L02.7 is complete.

- L02.7.A: Installed package and public API validation.
- L02.7.B: Final lifecycle and regression review.
- L02.7.C: Documentation and L02 closure.

The runtime package includes an automated installed consumer
check using a locally packed npm tarball.

All four configured CI environments passed 164 unit tests
across 17 files and the independent installed package check.

The final L02 review completes P005, P006 and P007.
Request-related error behavior remains subject to L03.

L02 is complete. L03 is the next implementation block.

## 7. L03 - Requests and correlation

Implement pending request management, unique request identifiers,
response matching, timeouts, local cancellation and capacity limits.

Distinguish operations that were not sent from operations whose outcome
may be unknown.

Handle correlated and uncorrelated errors without inventing correlations.

Never automatically resend a potentially executed operation.

### 7.1. Implementation progress

L03.1 is complete.

- L03.1.A: Secure UUID version 4 correlation identifier allocation.
- L03.1.B: Bounded, generation-aware pending request registry.
- L03.1.C: Request configuration and internal client integration.
- L03.1.D: Documentation consolidation.

The allocator validates identifier format, canonicalizes
identifiers to lowercase and rejects collisions with active
requests and the bounded recent identifier history.

Each client owns an allocator and a pending request registry
that survive reconnection. Each connection context also owns
a stable generation identifier.

The default pending request capacity is 32.

At the end of L03.1 no actual request execution or settlement
was implemented. The request configuration and internal request
management components were ready for subsequent implementation.

At the L03.1.C revision the runtime contains 193 passing unit
tests across 20 files, with all four CI jobs passing.

L03.2 is complete.

- L03.2.A: Request errors and delivery states.
- L03.2.B: Request deadlines and cancellation.
- L03.2.C: Unified settlement and resource cleanup.
- L03.2.D.1: Joint regressions and lifetime hardening.
- L03.2.D.2: Documentation consolidation.

L03.2.A introduces WebSocketRequestError, RequestDeliveryState
and the additional runtime codes TRANSPORT_SEND_FAILED,
REQUEST_TIMEOUT and REQUEST_CANCELLED. The delivery state
is independent of the error code. An allocated correlation
identifier is preserved when available.

L03.2.B implements the default request timeout configuration
and the internal RequestLifetime primitive. The deadline is
monotonic and can be checked independently of timer scheduling.
Cancellation is isolated from consumer-owned signal listeners.
The interruption callback runs at most once after resource cleanup.

At the L03.2.B revision the runtime contains 213 passing unit
tests across 22 files, with all four CI jobs passing.

L03.2.C implements PendingRequestManager, an internal per-client
manager combining registry removal, lifetime cleanup, live
pending request counts, conservative delivery classification
and single promise settlement. Immutable handles preserve
exact request identity. Bulk rejection supports one generation
or all current entries. The manager detects interruption before
send or response settlement and refuses duplicate attempts.

At the L03.2.C revision the runtime contains 227 passing unit
tests across 23 files, with all four CI jobs passing.

L03.2.D.1 prevents scheduling after reentrant lifetime completion
and adds six joint regression tests. The final implementation
contains 233 passing unit tests across 24 files, with all four
CI jobs and the installed package consumer passing.

L03.2.D.2 consolidates the implementation and validation record.
Actual request transmission and protocol handling are not
implemented by this block.

### 7.2. Request execution and transport integration

L03.3 is in progress. L03.3.A is complete.

- L03.3.A.1: Individual request options and validation.
- L03.3.A.2: Outgoing message and buffer limits.
- L03.3.A.3.1: Typed request and validation contracts.
- L03.3.A.3.2: Immutable application contract registry.
- L03.3.A.3.3: Registered descriptor and parameter validation.
- L03.3.A.4.1: Bounded immutable JSON parameter snapshots.
- L03.3.A.4.2: Osumi JSON envelope validation and encoding.
- L03.3.A.5: Interruptible outgoing request preparation.
- Documentation consolidation after L03.3.A.5.

The implemented preparation pipeline validates options and logical
connection state, resolves exact registered descriptors, copies and
bounds JSON parameters, checks validators without accepting transformed
values, allocates a correlation identifier, builds and validates the
Osumi JSON envelope and encodes it within the configured byte limit.

It preserves one original generation and uses monotonic interruption
checks around callback boundaries. No pending slot is reserved and
no request timer is started during preparation. The caller must take
ownership of the returned lifetime or finish it. Preparation alone
does not send requests or handle responses.

The final L03.3.A.5 implementation revision contains 349 passing
unit tests across 34 files. All four CI jobs passed development
checks and installed package validation.

### 7.3. Next implementation sub-block

L03.3.B integrates the prepared request with actual pending
registration, the current transport and logical connection lifecycle.
Preserve the expected normalized descriptor for response matching,
transfer or release lifetime ownership, and enforce buffer limits
using the current transport state.

No public request execution method is implemented at the end of
L03.3.A.

Subsequent implementation must preserve bounded registration,
pre-send interruption checks, current connection generation
and exact request identity. Mark possible delivery immediately
before entering the transport send call. Use the existing
settlement mechanism on send failure and lifecycle invalidation.

Actual protocol response matching and the remaining L03
acceptance criteria must be implemented and validated before
closing L03. Do not equate the existing internal manager tests
with real WebSocket interoperability.

## 8. L04 - Events and runtime integration

Implement event descriptors, event distribution and message validation.

Add strict JSON processing, bounded parsing, protocol version handling
and protection against malformed or ambiguous messages.

Implement configurable reconnection with backoff and jitter.

Introduce optional RxJS integration without creating additional physical
WebSocket connections.

## 9. L05 - AsyncAPI contract processing

Implement bounded contract loading and parsing.

Validate AsyncAPI 3.1.0 documents using the official parser.

Normalize supported servers, channels, messages, operations, replies,
correlation identifiers and reusable schemas.

Reject unsupported or ambiguous constructions explicitly.

Validate representative contracts against the supported communication
profile in addition to validating the AsyncAPI specification itself.

## 10. L06 - Models and validators

Generate TypeScript models and operation-specific public types.

Preserve required and optional properties, nullable values, enums,
unions and supported reusable structures.

Generate standalone runtime validators without requiring dynamic code
generation in the consumer's browser.

Verify that validation does not coerce, remove or silently modify data.

## 11. L07 - Angular and CLI generation

Implement the public CLI and Angular service generation.

Support Angular 21 and Angular 22 using their agreed decorator conventions.

Implement deterministic output, generation manifests, collision
detection, generated file protection and check-only mode.

Compile and execute real Angular consumers using locally packed versions
of both packages.

## 12. L08 - Osumi Framework integration

Create an independent example server using the real Osumi Framework
WebSocket plugin.

Validate request correlation, events, errors, authentication boundaries,
connection loss and strict JSON behavior.

Use an independent messaging example rather than Void Universe
business logic.

This block establishes the first usable JSON WebSocket milestone.

Pre-1.0 releases may be considered after successful validation and
explicit publication approval.

## 13. L09 - STOMP runtime

Evaluate the STOMP implementation strategy and available maintained
dependencies.

Implement the STOMP runtime while reusing suitable transport and
lifecycle infrastructure.

Validate connection negotiation, publishing, subscriptions, receipts,
heartbeats, acknowledgements and recovery behavior.

Keep broker-specific and application-specific behavior separate.

## 14. L10 - STOMP generation

Extend contract normalization and code generation for the supported
STOMP profile.

Generate typed publishing and subscription APIs.

Define the relationship between AsyncAPI channels, broker destinations
and supported STOMP operations.

Reuse model and validator generation wherever appropriate.

Reject unsupported or ambiguous contract constructions.

## 15. L11 - Artemis integration

Create an independent integration environment using Apache ActiveMQ
Artemis.

Validate real broker communication, subscriptions, acknowledgements,
reconnection and interoperability.

Use synthetic accounts and messages.

Production credentials, internal company addresses and private
workplace data must never be required by the public test environment.

This block establishes the first usable STOMP milestone.

## 16. L12 - Quality and performance

Complete adversarial tests, regression tests and benchmarks.

Measure message processing, concurrent requests, validator performance,
resource cleanup and generated code size.

Record actual measurements together with their execution environment.

Do not invent benchmark results or introduce unstable performance
thresholds into the normal unit test workflow.

## 17. L13 - Package preparation

Complete README files, API documentation, examples and changelogs.

Review and complete English JSDoc across both packages (P067).
Cover every class, constructor, method, getter and named or
assigned helper function, including private implementation and
test utilities. Verify descriptions, parameter documentation,
return values and relevant exceptions against the actual code.
Review generated classes and methods as part of the generator
output documentation. Complete the review before publication.

Review dependencies, supported versions and licenses.

Inspect package contents and install npm tarballs in real consumers.

Complete the Angular compatibility matrix and integration validation.

Prepare the packages for independent stable releases.

## 18. L14 - Publication

Agree the final versions of both packages independently.

Publish only after explicit maintainer approval.

Create the corresponding GitHub releases.

Run installation and execution smoke tests against the published npm
packages.

Update the documentation and continuity records with the actual results.

## 19. Release milestones

| Milestone         | Target block | Expected capability                         |
| ----------------- | ------------ | ------------------------------------------- |
| Foundation        | L01          | Initialized and documented repositories     |
| JSON runtime      | L04          | Independent JSON WebSocket client           |
| JSON generator    | L07          | Angular generation from supported contracts |
| JSON integration  | L08          | Validated Osumi Framework compatibility     |
| STOMP integration | L11          | Validated Artemis communication             |
| Stable release    | L14          | Both supported communication profiles       |

Both packages start development at version 0.1.0.

They have independent versions and release histories. Their version
numbers are not required to remain synchronized.

The initial stable release target is 1.0.0, subject to the completion
of both communication profiles and their acceptance criteria.

## 20. References

- [Original Void Universe development plan](https://github.com/igorosabel/Void/blob/main/docs/technical/asyncapi-to-angular-development-plan.md)
- [Void Universe realtime design](https://github.com/igorosabel/Void/blob/main/docs/technical/realtime.md)
- [Osumi Framework](https://github.com/osumionline/framework)
- [Osumi plugin-websocket](https://github.com/osumionline/plugin-websocket)
- [Osumi swagger-to-angular](https://github.com/osumionline/swagger-to-angular)
- [AsyncAPI specification](https://www.asyncapi.com/docs/reference/specification/v3.1.0)
- [STOMP 1.2 specification](https://stomp.github.io/stomp-specification-1.2.html)
- [Apache ActiveMQ Artemis](https://artemis.apache.org/)

The development documentation in these two repositories is the
authoritative reference for their implementation.

Void Universe requirements remain authoritative for Void Universe
itself, but they must not introduce application-specific business
logic into either reusable library.

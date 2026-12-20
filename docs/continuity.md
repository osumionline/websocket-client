# Development Continuity Guide

## 1. Project context

These two independent Osumi packages are developed together:

- https://github.com/osumionline/websocket-client
- https://github.com/osumionline/asyncapi-to-angular

They are reusable libraries originating from the technical
requirements of Void Universe.

Their business behavior must remain independent of that game.

The initial stable release scope includes:

- JSON over WebSocket.
- STOMP over WebSocket.
- Optional RxJS integration.
- AsyncAPI-based generation for Angular 21 and Angular 22.

The STOMP requirement also supports future use in applications
communicating with compatible message brokers such as Artemis.

## 2. Documentation reading order

When resuming development, read the current files in both
repositories in this order:

1. `docs/continuity.md`.
2. `docs/development-plan.md`.
3. `docs/decisions.md`.
4. `docs/architecture.md`.
5. `docs/compatibility.md`.
6. `docs/testing.md`.
7. `docs/pending.md`.
8. `docs/validation-log.md`.

The architecture file is specific to each repository.

The shared documents are initially synchronized between
both repositories.

Do not rely on outdated conversation summaries when the
published repository documentation is available.

Review the actual source code and latest commits before
proposing implementation changes.

## 3. Current milestone

L01 architecture, design and documentation were completed
and reviewed on 2026-12-17.

Both repositories are initialized at version 0.1.0.

The complete development documentation is available in
both repositories.

L02.1 transport abstraction was completed and reviewed
on 2026-12-17.

L02.2 connection configuration and lifecycle error
foundations were completed and reviewed on 2026-12-18.

The recurring GitHub Actions checkout failure has been
resolved by explicitly configuring the SHA-256 Git
object format.

Both repositories have successfully executed the
complete initial cross-platform CI matrix.

L02.3 connection state and observable state snapshots
were completed and reviewed on 2026-12-18.

L02.4 connection establishment, asynchronous URL resolution
and connection timeouts were completed and reviewed
on 2026-12-18.

L02.5 explicit disconnection, reconnection, disposal
and lifecycle coordination regression coverage
were completed and reviewed on 2026-12-18.

L02.6 generation isolation, reentrancy, resource cleanup
and lifecycle hardening were completed and reviewed
on 2026-12-18.

L02.7 package consumer validation, final regression review
and documentation were completed on 2026-12-18.

L02 is complete.

L03.1 request correlation foundations, pending request registry,
configuration and integration were implemented and reviewed
on 2026-12-19.

L03.2 request errors, delivery states, deadlines, cancellation,
unified settlement and regression validation were implemented
and reviewed on 2026-12-19.

L03.2 is complete for the internal request management foundations.

L03.3 request execution and transport integration is in progress.
L03.3.A request execution contracts and outgoing preparation were
implemented and reviewed on 2026-12-19 and 2026-12-20.

The next implementation sub-block is L03.3.B: integrate
request execution, pending registration and the actual transport
send boundary with the current connection lifecycle.

## 4. Current implementation state

### websocket-client

The package contains the initial development infrastructure,
public entry point and package foundation tests.

L02.1 implements the public transport interfaces,
the native WebSocket transport factory and a deterministic
fake transport for unit testing.

L02.2 implements connection configuration normalization,
URL and subprotocol validation, timeout configuration
and the initial typed error hierarchy.

L02.3 introduces the public WebSocketClient class,
logical connection state types, immutable state snapshots
and framework-independent state subscriptions.

L02.4 implements public connection establishment through
connect(), asynchronous URL resolution, connection deadlines,
shared connection attempts, transport lifecycle listeners
and initial generation isolation.

Connection establishment failures invalidate the affected
connection and attempt to release the associated resources.

Regression tests cover obsolete callbacks, reentrant operations
and exceptional custom transport behavior.

L02.5 implements explicit disconnection, explicit
reconnection and terminal disposal.

Concurrent lifecycle operations share or cancel existing
operations according to their respective semantics.

Closing deadlines, cancellation, terminal state handling
and initial resource cleanup have been implemented.

Dedicated regression tests cover interactions between
lifecycle operations, reentrant callbacks, exceptional
transports and repeated connection cycles.

L02.6 strengthens connection establishment, connection
generation isolation and lifecycle resource cleanup.

Synchronous transport opening is deferred until listener
registration has completed successfully.

Reentrant opening events cannot establish a connection
more than once.

Internal lifecycle generation identifiers prevent obsolete
cleanup from modifying newer connection snapshots.

Cancelled URL resolution operations detach their callbacks
even when the underlying provider promise never settles.

Released state subscriptions no longer retain references
to their listener or subscription collection.

URL providers receive a cancellation signal independent
of the internal connection cancellation signal.

Dedicated joint regression tests validate these guarantees
across cancellation, reconnection, timeout and disposal.

At the end of L02, the runtime contained 164 passing unit
tests across 17 files.

All four configured CI environments passed.

L02.7 validates the compiled and installed runtime package
in a standalone strict TypeScript consumer without Angular,
RxJS or Node.js ambient types.

All four CI jobs passed the installed package check.

The L02 acceptance criteria have been reviewed.

P005, P006 and P007 are complete. P008 remains in progress
until request error behavior is implemented during L03.

L03.1 implements the correlation identifier allocator, bounded
recent identifier history, generation-aware pending request
registry and per-client request management configuration.

The default request capacity is 32. The default identifier
generator uses secure UUID version 4 generation without a
non-cryptographic fallback.

Construction and connection lifecycle operations do not generate
request identifiers.

L03.2.A introduces the public WebSocketRequestError class
and RequestDeliveryState type. Request-specific errors preserve
their delivery classification and optional correlation identifier.

L03.2.B introduces requestTimeoutMs (default 10000 milliseconds)
and the internal RequestLifetime class. The class uses a monotonic
deadline, checks expiry independently of timer callback execution,
isolates cancellation using a derived AbortSignal, and releases
its timer and cancellation listener before reporting interruption.

L03.2.C introduces the internal PendingRequestManager. Each
client owns one manager containing its bounded registry.
The manager returns immutable request handles, matches exact
identity and generation, and releases registry entries and
lifetime resources before updating the state snapshot count
and completing promises. A request may be marked possibly-sent
only once. Send and response boundaries check interruption.

Generation-specific and complete bulk rejection detach all
affected entries and release all their resources before publishing
the count. The manager preserves typed delivery-aware failures,
including synchronous cancellation and expired deadlines.

L03.2.D.1 hardens RequestLifetime against reentrant clock
readings and adds combined settlement regressions. Scheduling
uses one monotonic reading, then rechecks cancellation and
completion. The joint tests cover reentrant cancellation and
cleanup, synchronous resolution followed by a send error, and
32 deterministic cycles containing 96 internal requests.

L03.3.A.1 implements public RequestOptions and internal
request-specific timeout and AbortSignal normalization.
L03.3.A.2 implements configurable UTF-8 outgoing message and
buffered outgoing byte limits and pre-send checking helpers.

L03.3.A.3 implements typed validation and request contracts,
optional contract configuration, an immutable per-client
contract registry, exact descriptor identity resolution and
strict synchronous parameter validator result checking.

L03.3.A.4 implements bounded, deeply immutable JSON parameter
snapshots, reserved metadata protection, Osumi JSON envelope
construction, whole-envelope validation and exact UTF-8 encoding.
The original caller object is never frozen or modified.

L03.3.A.5 coordinates these primitives through the internal
prepareOutgoingRequest function. Preparation is bound to the
original connection generation and checks interruption,
connection invalidation and capacity around application callbacks.
The successful result contains an allocated identifier, a
normalized descriptor, an encoded message and a fresh lifetime
whose ownership must be transferred or released.

Preparation does not register requests, start timers, invoke
transport send or expose a public request execution method.
Actual buffered amount checks at the transport send boundary,
response matching and lifecycle rejection integration remain
pending. A completed preparation does not prove delivery.

P009 is complete. P008, P010 and P011 remain in progress.
Outgoing JSON counting, numeric and immutability rules are
implemented; P012, P014 and P015 remain open for incoming
message processing in L04.

The runtime contains 349 passing unit tests across 34 files.
All four configured CI environments passed at the L03.3.A.5
revision, including the installed package consumer.

The next implementation sub-block is L03.3.B.

### asyncapi-to-angular

The package contains the initial CLI infrastructure,
version and help handling, dependencies and foundation tests.

AsyncAPI loading, normalization, model generation,
standalone validators and Angular service generation
remain to be implemented.

Do not mistake these package foundations for usable
production implementations.

## 5. Next implementation block

L02 implements the framework-independent WebSocket
transport and connection lifecycle.

The completed L02 implementation sequence is:

| Sub-block | Responsibility                                                      |
| --------- | ------------------------------------------------------------------- |
| L02.1     | Transport interfaces and deterministic test transport (complete)    |
| L02.2     | Connection configuration and lifecycle error foundations (complete) |
| L02.3     | Connection state and observable state snapshots (complete)          |
| L02.4     | Connect, asynchronous URL resolution and timeout (complete)         |
| L02.5     | Disconnect, explicit reconnect and disposal (complete)              |
| L02.6     | Generation isolation, reentrancy and resource cleanup (complete)    |
| L02.7     | L02 regression validation and documentation (complete)              |

L03 implements requests, correlation, cancellation
and errors.

The completed L03.1 sequence is:

| Sub-block | Responsibility                            |
| --------- | ----------------------------------------- |
| L03.1.A   | Correlation identifier allocation         |
| L03.1.B   | Generation-aware pending request registry |
| L03.1.C   | Configuration and client integration      |
| L03.1.D   | Documentation consolidation               |

The completed L03.2 sequence is:

- L03.2.A: Request errors and delivery states.
- L03.2.B: Request deadlines and cancellation.
- L03.2.C: Unified settlement and resource cleanup.
- L03.2.D.1: Joint regression validation and lifetime hardening.
- L03.2.D.2: Documentation consolidation.

The completed L03.3.A implementation sequence is:

- L03.3.A.1: Individual request options and validation.
- L03.3.A.2: Outgoing message and buffer limits.
- L03.3.A.3.1: Typed request and validation contracts.
- L03.3.A.3.2: Immutable application contract registry.
- L03.3.A.3.3: Registered descriptor and parameter validation.
- L03.3.A.4.1: Bounded immutable JSON parameter snapshots.
- L03.3.A.4.2: Osumi JSON envelope validation and encoding.
- L03.3.A.5: Interruptible outgoing request preparation.
- Documentation consolidation after L03.3.A.5.

Continue with L03.3.B: integrate preparation with the current
connection, pending request manager and actual transport send.
Review the existing source before finalizing the public method
and pending response context. Transfer lifetime ownership exactly
once or release it on failure, check the original connection
generation and pending handle after reentrant operations, and
enforce the actual transport buffer and send boundary checks.

Mark possible delivery immediately before entering transport send.
Use identity-safe unique settlement and release resources on
failure or connection invalidation. Do not automatically resend
a possibly-sent operation.

The internal preparation and settlement tests do not demonstrate
actual request transmission or real protocol response matching.
Both remain subsequent work. Strict incoming JSON processing,
automatic reconnection and Angular integration remain subject
to later blocks.

Each sub-block must remain independently reviewable.

## 6. Development conventions

- English code, comments and identifiers.
- JSDoc for all classes, constructors, methods, getters and
  named or assigned helper functions, including private members.
- Class JSDoc briefly explains the class responsibility.
- Function and method JSDoc explains behavior, parameters
  through `@param`, return values through `@returns` where
  applicable, and relevant exceptions through `@throws`.
- Document new or modified methods and functions during
  development; review existing omissions in both packages
  during L13 (P067).
- Strict TypeScript.
- Explicit variable, property, parameter and return types.
- Default export for files exporting one entity.
- Named exports for files exporting multiple entities.
- No artificial exports.
- ESM packages.
- Explicit public entry points.
- ESLint and Prettier.
- Relative internal imports unless another convention is
  explicitly agreed.
- No unnecessary dependencies.
- No Node.js-specific dependencies in the browser runtime.
- Separate TS, HTML and SCSS files for Angular example
  components.

Do not introduce Void Universe business logic into
either package.

## 7. Development workflow

The maintainer applies changes locally.

For every implementation block:

1. Inspect the published repository state.
2. Review related architecture requirements.
3. Explain relevant implementation decisions.
4. Provide exact file paths and requested changes.
5. Provide complete contents for new or small files.
6. Use replacement snippets for existing files where practical.
7. Provide scripts or downloadable files for extensive changes
   when appropriate.
8. The maintainer applies the changes.
9. The maintainer executes the requested validations.
10. The maintainer commits and pushes.
11. Review the actual published code and validation results.
12. Update documentation before closing the block.

Do not directly modify the maintainer's repositories.

Do not automatically create releases or publish packages.

## 8. Maintainer environments

The maintainer alternates between Windows computers and
a Debian server.

The Debian server may be accessed remotely from a mobile
device.

The maintainer can edit files through SFTP.

Provide commands appropriate to the currently stated
environment.

On Windows, use `python` for Python scripts.

On Debian, use `python3` for Python scripts.

Node.js versions may be managed with nvm.

Review the actual environment rather than assuming that
all computers use identical versions.

## 9. Validation discipline

Actual validation results belong in
`docs/validation-log.md`.

Record the relevant commit and execution environment.

Distinguish:

- Maintainer-reported local execution.
- Independently reviewed repository contents.
- GitHub Actions results.
- Integration test results.
- Performance measurements.
- Planned but unexecuted tests.

Do not invent results.

Do not mark failed checkout jobs as application test
failures or successful tests.

Outstanding decisions belong in `docs/pending.md`.

## 10. Release strategy

Both packages are independently versioned.

The current packages are at version 0.1.0 and are
protected from accidental npm publication.

The intended JSON integration milestone is L08.

The intended STOMP integration milestone is L11.

The initial stable release milestone is L14.

Preliminary releases may be considered after verified
integration milestones.

Publication and GitHub releases require explicit
maintainer approval.

## 11. External references

Initial requirements:

- https://github.com/igorosabel/Void/blob/main/docs/technical/asyncapi-to-angular-development-plan.md

Related repositories:

- https://github.com/igorosabel/Void
- https://github.com/igorosabel/ApiVoid
- https://github.com/igorosabel/VoidAdmin
- https://github.com/osumionline/framework
- https://github.com/osumionline/plugin-websocket
- https://github.com/osumionline/swagger-to-angular
- https://github.com/osumionline/plugin-email-smtp
- https://github.com/osumionline/void-ui

The original Void Universe technical design remains
authoritative for the game.

The current architecture documentation in these two
repositories defines their generic library responsibilities.

## 12. Resuming the conversation

When starting a new development conversation:

- State the current development block.
- Identify both repository URLs.
- Request inspection of the current documentation and commits.
- Preserve the agreed implementation workflow.
- Preserve the distinction between completed and pending work.
- Continue from the documented next sub-block.

Do not restart the entire architecture discussion unless a
new requirement or implementation finding justifies a change.

Update this continuity guide after completing significant
development milestones.

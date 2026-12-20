# Pending Work and Open Decisions

## Purpose

This document tracks unresolved decisions, outstanding validation
and future implementation requirements.

Items are assigned to their intended resolution block.

Completed items must be recorded with their actual resolution
and relevant validation evidence.

## 1. Infrastructure

| ID   | Item                                           | Target  | Status    |
| ---- | ---------------------------------------------- | ------- | --------- |
| P001 | Successful cross-platform CI execution         | L01/L02 | Completed |
| P002 | Diagnose recurring repository checkout failure | L01/L02 | Completed |

Both items were completed on 2026-12-18.

The checkout issue was resolved by explicitly configuring
the SHA-256 Git object format during repository checkout.

All four CI jobs in each repository completed successfully.

See [validation-log.md](validation-log.md) for the
diagnostic evidence and successful workflow runs.

## 2. WebSocket runtime

| ID   | Item                                      | Target  | Status      |
| ---- | ----------------------------------------- | ------- | ----------- |
| P003 | Final transport interfaces                | L02     | Completed   |
| P004 | Deterministic fake transport              | L02     | Completed   |
| P005 | Exact connection transition rules         | L02     | Completed   |
| P006 | Lifecycle concurrency behavior            | L02     | Completed   |
| P007 | Closing timeout and cleanup semantics     | L02     | Completed   |
| P008 | Public runtime error interfaces           | L02/L03 | In progress |
| P009 | Correlation identifier collision policy   | L03     | Completed   |
| P010 | Pending request settlement implementation | L03     | In progress |
| P011 | Delivery state and cancellation errors    | L03     | In progress |
| P012 | Exact JSON depth and node counting rules  | L04     | Open        |
| P013 | Raw JSON parser implementation strategy   | L04     | Open        |
| P014 | Exact numeric representation policy       | L04     | Open        |
| P015 | Runtime immutability implementation       | L04     | Open        |
| P016 | Event dispatch reentrancy semantics       | L04     | Open        |
| P017 | Metrics definitions and reset behavior    | L04     | Open        |
| P018 | Reconnection failure classification       | L04     | Open        |
| P019 | Optional application heartbeat API        | L04     | Open        |
| P020 | Optional RxJS peer dependency range       | L04     | Open        |

P003 and P004 were completed during L02.1 in
websocket-client revision `2972fed`.

L02.2 implements the initial runtime error hierarchy
and configuration errors as part of P008.

Lifecycle error behavior was implemented and validated
in L02. Request error behavior remains subject to L03.

L02.3 implements the public connection state types,
immutable snapshots and state subscriptions.

Initial reentrant state notification behavior has been
implemented and tested.

L02.4 partially implements P005 and P006 through
connection establishment transitions, shared connection
attempts, reentrant connection handling and initial
connection generation isolation.

L02.5 extends P005 and P006 with explicit disconnection,
reconnection, disposal and lifecycle coordination tests.

L02.6 strengthens connection establishment, reentrant
lifecycle behavior and connection generation isolation.

Internal lifecycle generation identity prevents obsolete
cleanup from overwriting newer snapshots.

Internal cancellation is isolated from URL provider
abort event propagation.

Dedicated unit tests and the configured CI matrix
have validated these changes.

P005 and P006 were completed during L02.7 after the
final regression review and successful installed consumer
validation in all four runtime CI environments.

Independent closing deadlines, closing error handling
and initial lifecycle resource cleanup are implemented
and tested.

L02.6 additionally implements cancellable URL resolution
callback detachment and state subscription reference release.

Deterministic unit tests validate listener and timer cleanup,
including obsolete asynchronous provider operations.

P007 was completed during L02.7 after the final review
of closing deadlines, cancellation and resource cleanup.

Physical transport termination cannot be guaranteed
after a closing timeout or exceptional transport failure.

P008 remains in progress.

URL resolution failures, connection establishment failures,
connection timeouts, lifecycle cancellation, closing
timeouts, transport closing failures and terminal client
errors are implemented and tested.

L03.2.A implements the public request error subclass, delivery
state type and the initial request-specific error codes.
Integration with actual request execution and all settlement
paths remains subject to subsequent L03 implementation. P008
therefore remains in progress.

P009 was completed during L03.1. The allocator validates UUID
version 4 identifiers and canonicalizes them to lowercase.
It protects active identifiers and maintains a per-client
history of up to 1024 recently allocated identifiers, with
at most eight attempts per allocation. Invalid generation
and collision exhaustion produce typed errors.

P010 is in progress. L03.1 implements the bounded registry,
generation-aware lookup, identity-safe removal and bulk
detachment. L03.2.B implements the deadline and cancellation
primitive. L03.2.C combines these through PendingRequestManager
with immutable handles, identity-safe unique settlement,
lifetime cleanup, live pending counts and bulk rejection.
L03.2.D validates these guarantees with reentrant and repeated
settlement regressions. Actual request registration during
execution, real response matching and lifecycle integration
remain pending.

P011 is in progress. L03.2.A implements delivery-aware errors,
L03.2.B implements local interruption detection and cleanup,
and L03.2.C implements request-aware error rejection and the
one-way markSendAttempt transition. Send and response boundary
checks and reentrant cancellation have been tested internally
in L03.2.C and L03.2.D. The actual transport send boundary and
connection loss, disconnection, reconnection and disposal
settlement still require integration and validation.

L03.3.A adds request option, descriptor, parameter, encoding
and outgoing size/buffer error paths. P008 remains in progress
because actual transport and response error behavior is pending.

L03.3.A coordinates bounded request preparation without pending
registration, timer scheduling or transport use. P010 and P011
remain in progress until lifetime transfer, live pending tracking,
send boundaries, response settlement and lifecycle integration
are validated in the actual execution path.

P012, P014 and P015 have outgoing implementations: depth and
node counting, safe JavaScript numeric representation and deep
immutable independent request snapshots. Keep these items open
for the strict incoming JSON parser and incoming immutability
policy in L04. P013 remains open; outgoing encoding is not raw
incoming JSON parsing.

The architecture documentation contains the agreed design
constraints and proposed defaults.

These details require implementation and tests before they
become demonstrated public guarantees.

## 3. AsyncAPI generator

| ID   | Item                                              | Target  |
| ---- | ------------------------------------------------- | ------- |
| P021 | Verify official parser support for AsyncAPI 3.1.0 | L05     |
| P022 | Contract loading size and time defaults           | L05     |
| P023 | Redirect and external reference policy            | L05     |
| P024 | Supported schema vocabulary and dialect matrix    | L05/L06 |
| P025 | Exact `x-osumi-*` extension definitions           | L05     |
| P026 | Executable independent messaging contract         | L05     |
| P027 | Recursive schema support boundaries               | L05/L06 |
| P028 | Composed schema generation semantics              | L06     |
| P029 | Exact numeric string validation                   | L06     |
| P030 | Supported format list                             | L06     |
| P031 | Standalone validator packaging                    | L06     |
| P032 | Validator helper dependency isolation             | L06     |
| P033 | Generated TypeScript compatibility                | L06/L07 |
| P034 | Final CLI exit code mapping                       | L07     |
| P035 | Final generated file layout                       | L07     |
| P036 | Angular provider and configuration API            | L07     |
| P037 | Manifest format and ownership rules               | L07     |
| P038 | Filesystem staging and rollback                   | L07     |
| P039 | Deterministic toolchain reproducibility strategy  | L07/L13 |

All entries are open unless an implementation result is
recorded in a subsequent validation entry.

Do not interpret the selected dependencies as proof that
all intended generator behavior is already supported.

## 4. Integration and STOMP

| ID   | Item                                              | Target |
| ---- | ------------------------------------------------- | ------ |
| P040 | Independent real Osumi Framework example          | L08    |
| P041 | Real plugin notification reply behavior           | L08    |
| P042 | Complete JSON integration validation              | L08    |
| P043 | STOMP implementation dependency decision          | L09    |
| P044 | STOMP protocol version support                    | L09    |
| P045 | Broker acknowledgement and subscription semantics | L09    |
| P046 | STOMP contract representation                     | L10    |
| P047 | Real Artemis version and test environment         | L11    |
| P048 | STOMP interoperability validation                 | L11    |
| P049 | Real broker reconnection and recovery tests       | L11    |

STOMP over WebSocket forms part of the initial stable
release scope.

Native AMQP clients do not.

The exact workplace broker version is currently unknown.

The public integration environment must remain independent
of private workplace infrastructure.

## 5. Quality and publication

| ID   | Item                                         | Target  |
| ---- | -------------------------------------------- | ------- |
| P050 | Browser automation dependency selection      | L07     |
| P051 | Real Angular 21 consumer                     | L07     |
| P052 | Real Angular 22 consumer                     | L07     |
| P053 | Browser CSP and production bundle validation | L07/L12 |
| P054 | Full browser matrix                          | L12     |
| P055 | Adversarial and regression test completion   | L12     |
| P056 | Runtime performance baselines                | L12     |
| P057 | Generator performance baselines              | L12     |
| P058 | Coverage threshold enforcement               | L12/L13 |
| P059 | Final dependency and license review          | L13     |
| P060 | Final npm tarball installation validation    | L13     |
| P061 | Package compatibility range review           | L13     |
| P062 | README, examples and changelogs              | L13     |
| P063 | Independent release version decisions        | L14     |
| P064 | Explicit publication approval                | L14     |
| P065 | GitHub releases                              | L14     |
| P066 | Published package smoke tests                | L14     |
| P067 | JSDoc coverage and accuracy review           | L13     |

P067 covers both repositories. Review all classes, constructors,
methods, getters and named or assigned helper functions, including
private code and test utilities. Complete missing English JSDoc
and verify documented parameters, return values and exceptions
before publication.

Pre-1.0 releases may be considered after verified integration
milestones and explicit maintainer approval.

Both package manifests currently prevent accidental publication
through `private: true`.

Do not remove this protection as part of unrelated development.

## 6. Deferred features

The following capabilities are outside the initial stable
release scope:

- Native AMQP 1.0 communication.
- Native AMQP 0-9-1 communication.
- MQTT.
- Kafka.
- General binary communication profiles.
- Arbitrary AsyncAPI schema dialect support.
- Unlimited offline queues.
- Transparent exactly-once delivery.
- Automatic server-side AsyncAPI generation.

Automatic contract generation by plugin-websocket is a separate
future Osumi Framework concern.

Deferred features are not blockers for the current plan.

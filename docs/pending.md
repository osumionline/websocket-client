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
| P001 | Successful cross-platform CI execution         | L01/L02 | Pending   |
| P002 | Diagnose recurring repository checkout failure | L01/L02 | Open      |
| P003 | Final transport interfaces                     | L02     | Completed |
| P004 | Deterministic fake transport                   | L02     | Completed |

The CI workflow configuration is present in both repositories.

Repeated checkout failures have prevented dependency
installation and test execution in GitHub Actions.

Local development may continue according to the agreed
maintainer decision.

Successful CI validation is not waived.

Revisit the infrastructure issue during early functional
implementation rather than allowing repeated checkout
failures to remain permanently uninvestigated.

P003 and P004 were completed during L02.1.

The transport contracts, native transport factory,
deterministic test transport and related unit tests
were implemented in websocket-client revision `2972fed`.

The remaining lifecycle behavior will be implemented
and validated during L02.2-L02.7.

## 2. WebSocket runtime

| ID   | Item                                      | Target  |
| ---- | ----------------------------------------- | ------- |
| P003 | Final transport interfaces                | L02     |
| P004 | Deterministic fake transport              | L02     |
| P005 | Exact connection transition rules         | L02     |
| P006 | Lifecycle concurrency behavior            | L02     |
| P007 | Closing timeout and cleanup semantics     | L02     |
| P008 | Public runtime error interfaces           | L02/L03 |
| P009 | Correlation identifier collision policy   | L03     |
| P010 | Pending request settlement implementation | L03     |
| P011 | Delivery state and cancellation errors    | L03     |
| P012 | Exact JSON depth and node counting rules  | L04     |
| P013 | Raw JSON parser implementation strategy   | L04     |
| P014 | Exact numeric representation policy       | L04     |
| P015 | Runtime immutability implementation       | L04     |
| P016 | Event dispatch reentrancy semantics       | L04     |
| P017 | Metrics definitions and reset behavior    | L04     |
| P018 | Reconnection failure classification       | L04     |
| P019 | Optional application heartbeat API        | L04     |
| P020 | Optional RxJS peer dependency range       | L04     |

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

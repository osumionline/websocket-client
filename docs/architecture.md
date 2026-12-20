# WebSocket Client Architecture

## 1. Purpose

This document defines the architecture of `@osumi/websocket-client`.

It describes the agreed design and intended public behavior. It does
not imply that the described features have already been implemented.

The implementation is divided into small development blocks according
to [development-plan.md](development-plan.md).

Shared architecture decisions are recorded in [decisions.md](decisions.md).

## 2. Design objectives

The package provides a reusable, typed and bounded communication runtime.

Its primary objectives are:

- Framework-independent operation.
- Native WebSocket connectivity.
- Predictable connection lifecycle management.
- Safe concurrent request correlation.
- Runtime message validation.
- Explicit error handling.
- Bounded resource usage.
- Reliable resource cleanup.
- Optional reactive integration.
- Support for JSON and STOMP communication profiles.

The package must remain usable without `@osumi/asyncapi-to-angular`.

Application-specific authentication, authorization, state management
and business operations remain outside its responsibilities.

## 3. Architecture layers

The architecture separates the following responsibilities:

1. Transport abstraction.
2. Connection lifecycle management.
3. Protocol-specific message processing.
4. Requests, responses and events.
5. Validation and resource protection.
6. Diagnostics and metrics.
7. Optional RxJS adapters.

The JSON and STOMP clients reuse common infrastructure where their
semantics are compatible.

Protocol-specific behavior must not be hidden behind abstractions that
misrepresent delivery or acknowledgement guarantees.

Shared infrastructure will be extracted when justified by actual
implementation requirements.

## 4. Public package entry points

The intended public entry points are:

| Entry point                          | Responsibility            |
| ------------------------------------ | ------------------------- |
| `@osumi/websocket-client`            | JSON WebSocket runtime    |
| `@osumi/websocket-client/rxjs`       | JSON runtime RxJS adapter |
| `@osumi/websocket-client/stomp`      | STOMP runtime             |
| `@osumi/websocket-client/stomp/rxjs` | STOMP RxJS adapter        |

Entry points are introduced when their implementations become available.

The root entry point must not require RxJS or STOMP dependencies merely
because the package also supports those features.

The public API may include:

- Client classes.
- Configuration types.
- Transport interfaces.
- Contract descriptors.
- Validation interfaces.
- Connection state types.
- Error classes.
- Diagnostic and metrics types.

Internal implementation classes are not automatically part of
the public API.

The exact public exports will be reviewed during implementation.

## 5. Source organization

The following source organization is proposed:

```text
src/
├── index.ts
├── core/
├── transport/
├── client/
├── connection/
├── protocol/
├── contracts/
├── requests/
├── events/
├── validation/
├── errors/
├── diagnostics/
├── rxjs/
└── stomp/
```

Directories are introduced as their responsibilities are implemented.

Do not create empty directories or placeholder classes merely to
match this proposed structure.

The final internal organization may evolve without changing the
public package entry points.

## 6. Transport abstraction

The runtime uses a replaceable WebSocket transport factory.

The default implementation uses the native WebSocket API available
in the execution environment.

The transport abstraction exposes only the capabilities required by
the client, including:

- Opening a connection.
- Sending messages.
- Closing a connection.
- Observing open, message, error and close notifications.
- Inspecting transport readiness.
- Inspecting buffered outgoing bytes.

The abstraction must not depend on Angular or RxJS.

A replacement transport can be supplied for testing or compatible
custom environments.

The default transport must not require Node.js-specific modules.

Tests use predictable fake transports instead of depending on
a real network connection.

The transport abstraction must allow tests to simulate:

- Successful connections.
- Connection failures.
- Delayed open notifications.
- Incoming messages.
- Send failures.
- Delayed closing.
- Abnormal disconnection.
- Buffered outgoing data.
- Callbacks from obsolete transports.

### 6.1. Implemented transport contract

L02.1 introduces the following public transport types:

- `WebSocketTransport`.
- `WebSocketTransportFactory`.
- `TransportReadyState`.
- `TransportEvent`.
- `TransportListener`.

The native factory is exposed as
`createNativeWebSocketTransport`.

Each factory invocation creates an independent physical
transport and initiates its connection.

Initial transport notifications must be deferred until
the caller can register its listeners.

The physical transport states are:

- `connecting`.
- `open`.
- `closing`.
- `closed`.

Physical transport readiness is independent of logical
client and protocol readiness.

Transport notifications use a discriminated union containing
open, message, error and close events.

Incoming message contents remain unknown until processed
by the corresponding protocol and codec.

The native transport uses the arraybuffer binary
representation. Outgoing messages are initially text-only.

The transport rejects sends when it is not open.

Close notifications expose the close code and clean
closure indicator without exposing potentially sensitive
remote close reasons.

The subscribe method returns an idempotent unsubscribe
function. Removing a subscription does not close the
underlying transport.

The native implementation encapsulates the WebSocket
instance and does not expose it directly.

Connection orchestration, typed lifecycle errors,
timeouts and generation isolation belong to the
client lifecycle layer.

The deterministic test transport and its factory are
maintained under tests/fixtures and are not distributed
as part of the npm package.

## 7. JSON WebSocket client

The primary JSON client is named `WebSocketClient`.

A client instance manages one logical WebSocket connection.

The intended lifecycle operations are:

- `connect()`.
- `disconnect()`.
- `reconnect()`.
- `dispose()`.

They return promises representing completion of their respective
lifecycle operations.

The constructor must not open a connection.

Creating a client, registering an event listener or subscribing to
an observable must not implicitly create a physical WebSocket.

A consumer explicitly controls the client lifecycle.

Multiple application components may reuse the same client.

A client does not maintain a global connection registry.

### 7.1. Implemented client foundation

L02.3 introduces the public `WebSocketClient` class.

The constructor validates and normalizes its configuration
using the configuration implementation introduced in L02.2.

The normalized configuration and internal state store are
encapsulated in an ECMAScript private field.

Construction does not evaluate URL providers, create
transports or establish physical connections.

The initial public methods are:

- `getSnapshot()`.
- `subscribeState(listener)`.

L02.4 additionally implements the public method:

- `connect(): Promise<void>`.

Connection establishment is initiated explicitly.

Construction, snapshot access and state subscriptions
continue to require no physical WebSocket connection.

L02.5 additionally implements:

- `disconnect(): Promise<void>`.
- `reconnect(): Promise<void>`.
- `dispose(): Promise<void>`.

These methods coordinate explicit lifecycle operations
without introducing automatic reconnection.

Disposal is a permanent terminal operation.

L02.7 validates the public entry point and declarations
through an independently installed TypeScript consumer.

The package consumer exercises a custom transport and
the implemented lifecycle using only public exports.

No production dependencies or public methods were added
during final L02 validation.

### 7.2. Implemented request management foundation

L03.1 adds a private correlation identifier allocator and
pending request registry to each client context.

L03.2.C introduces PendingRequestManager, which owns the registry
and coordinates request lifetimes, delivery classification,
settlement and pending request count updates.

The allocator and manager are created once per client and
retained across disconnect and reconnect operations. They remain
private implementation details.

The constructor does not allocate identifiers or schedule
request timers.

The manager implements internal request settlement. No public
request execution method, actual transport sending or public
lifecycle integration of pending request rejection has been
implemented yet.

## 8. Configuration

Configuration is supplied when constructing the client.

Configuration may include:

- A static WebSocket URL.
- An asynchronous URL provider.
- WebSocket subprotocols.
- A transport factory.
- A communication protocol implementation.
- A message codec.
- A contract descriptor.
- Connection and closing timeouts.
- Request timeout defaults.
- Resource limits.
- Reconnection policy.
- Diagnostic configuration.
- Runtime message immutability policy.

Validate configuration before opening a connection.

Defensively copy mutable configuration structures when necessary.

A consumer must not be able to accidentally change internal client
configuration by modifying previously supplied configuration objects.

Do not log configuration values containing URLs, connection
credentials or other potentially sensitive information.

### 8.1. Implemented connection configuration

L02.2 introduces `WebSocketClientConfig` and
`WebSocketUrlProvider`.

URL providers receive an `AbortSignal` and may return
a string or a promise resolving to a string.

Only absolute `ws://` and `wss://` URLs are accepted.

Fragments, embedded credentials, raw whitespace,
control characters and backslashes are rejected.

Original valid URLs are preserved, including query
parameters.

Subprotocols must be valid, unique protocol tokens.
Their original ordering is preserved.

The native WebSocket transport factory is the default.

The initial timeout defaults are:

| Timeout    | Default  |
| ---------- | -------- |
| Connection | 10000 ms |
| Closing    | 5000 ms  |

Timeouts must be positive integers no greater than
2147483647 milliseconds.

Normalized configuration and copied protocol arrays
are frozen.

Configuration normalization does not execute URL
providers or create transports.

### 8.2. Implemented request configuration

L03.1.C adds the following optional public configuration fields:

| Field                    | Default                   |
| ------------------------ | ------------------------- |
| `maxPendingRequests`     | 32                        |
| `correlationIdGenerator` | Secure UUID v4 generation |

The maximum pending request count must be a positive safe
integer. The generator is a synchronous function returning
a fresh UUID version 4 string. Its type,
`CorrelationIdGenerator`, is exported at the root entry point.

Normalization validates the callable shape of a custom
generator without executing it. Identifier results are
validated by the allocator at allocation time.

The normalized configuration is frozen. Invalid configuration
reports the corresponding field through
`WebSocketConfigurationError`.

L03.2.B adds the optional requestTimeoutMs field, with a default
of 10000 milliseconds. Its validation uses the same positive
integer range as connection and closing timeouts: 1 through
2147483647 milliseconds. The three deadlines are independent.

Construction normalizes and freezes configuration without
creating a request timer.

L03.3.A.1 adds the public RequestOptions type with optional
timeoutMs and signal. The internal normalizeRequestOptions
function uses the configured default for absent timeoutMs.
The override must be a positive integer no greater than
2147483647 milliseconds. The optional signal must be a
valid AbortSignal. Check the native aborted getter and derive
a private cancellation signal with AbortSignal.any(). Read option
values once and normalize
invalid values or access failures into INVALID_REQUEST_OPTIONS.

L03.3.A.2 adds maxOutgoingMessageBytes (65536) and
maxBufferedOutgoingBytes (262144). Both must be positive
safe integers. L03.3.A.3.2 adds an optional contract field.
The normalized per-client registry is fixed for the client
lifetime. Construction does not execute contract validators
or custom identifier generators.

## 9. Connection URL providers

The WebSocket URL can be supplied directly or resolved for each
connection attempt.

An asynchronous URL provider receives an abort signal associated
with that attempt.

The connection timeout includes URL resolution.

A provider result belonging to an obsolete attempt must be ignored.

Cancellation of the provider is cooperative. A provider that ignores
its abort signal must not be able to modify the current connection
after cancellation.

A URL provider must not introduce application-specific authentication
requirements into the runtime.

Consumers are responsible for obtaining fresh credentials when
required.

### 9.1. Implemented URL resolution

L02.4 introduces an internal connection attempt abstraction
with an AbortController and a connection timeout timer.

Static URLs and asynchronous URL providers are evaluated
after connection establishment has been requested.

URL provider results are validated before transport creation.

The URL resolution operation observes the abort signal and
rejects when the associated attempt is cancelled or times out.

An asynchronous provider does not have to settle its own
promise before the client can abandon the attempt.

Late provider results and rejections are consumed without
modifying the current connection.

A single timeout timer covers URL resolution and subsequent
transport establishment.

Successful attempt completion clears the timer without
aborting its cancellation signals.

Raw provider failures and sensitive URL details are not
included in public connection error messages.

### 9.2. Provider callback cleanup and cancellation isolation

L02.6 separates provider promise observation from the
internal context responsible for URL resolution.

An intermediate observer contains the active fulfillment
and rejection callbacks.

Resolution, rejection or cancellation removes the internal
abort listener and clears both observer callback references.

A provider promise that remains pending therefore does not
need to retain the cancelled URL resolution context through
these observer callbacks.

Late provider fulfillment and rejection are still consumed
without modifying the current connection.

The runtime cannot force an independently owned provider
promise to settle or release provider-owned resources.

Each connection attempt uses independent internal and
provider AbortControllers.

The internal signal controls URL resolution and transport
establishment cancellation.

Only the provider signal is passed to the configured URL
provider.

Both controllers are associated with the same connection
attempt and the same connection deadline.

Cancellation and timeout notify the internal controller
before notifying the provider controller.

Both signals receive the corresponding cancellation reason.

Provider abort listeners cannot suppress the internal
cancellation notification through stopImmediatePropagation().

Synthetic abort events dispatched on the provider signal
do not cancel the internal connection attempt.

Successful establishment releases the deadline without
aborting either signal.

These mechanisms require no additional timers, dependencies
or public configuration.

## 10. Connection states

The initial public connection states are:

| State        | Meaning                          |
| ------------ | -------------------------------- |
| disconnected | No active logical connection     |
| connecting   | A connection attempt is active   |
| connected    | The client protocol is ready     |
| closing      | A connection is being closed     |
| reconnecting | A reconnect sequence is active   |
| disposed     | The client is permanently closed |

For the JSON client, protocol readiness initially corresponds to
a successfully opened WebSocket transport.

For the future STOMP client, WebSocket opening is not sufficient
to establish protocol readiness. The broker handshake must complete.

Application-level authentication readiness is independent of the
client connection state.

The client does not expose an application-specific authenticated state.

## 11. Connection snapshots

The client exposes a read-only snapshot of its connection state.

The intended snapshot information includes:

- Current connection state.
- Whether the connection is ready.
- Connection establishment timestamp.
- Reconnection attempt number.
- Number of pending requests.
- Buffered outgoing bytes.
- Last known close code.
- Next scheduled reconnection timestamp, when available.

Snapshots must not contain credentials, URLs, request payloads
or arbitrary transport error objects.

Snapshot access must not create listeners or new connections.

State listeners receive the current snapshot when subscribing
and subsequent state changes.

Listeners must not be able to mutate internal client state.

Avoid emitting redundant snapshots unnecessarily.

### 11.1. Implemented connection snapshot contract

L02.3 introduces the public `ConnectionState`,
`ConnectionSnapshot` and `ConnectionStateListener` types.

The initial snapshot contains:

| Property           | Initial value  |
| ------------------ | -------------- |
| `state`            | `disconnected` |
| `ready`            | `false`        |
| `connectedAt`      | `null`         |
| `reconnectAttempt` | `0`            |
| `pendingRequests`  | `0`            |
| `bufferedAmount`   | `0`            |
| `lastCloseCode`    | `null`         |
| `nextReconnectAt`  | `null`         |

The `ready` property is derived from the logical state
and is true only when the state is `connected`.

Timestamps use Unix milliseconds.
Unavailable timestamp and close code values use `null`.

The internal `ConnectionStateStore` creates frozen
snapshots and preserves previous snapshots unchanged.

Updates that do not change any snapshot property reuse
the current snapshot and do not notify subscribers.

Metadata changes may produce notifications without
a logical state transition.

The state store is not exported through the public
package entry point.

### 11.2. Implemented state subscription behavior

State listeners receive the current snapshot synchronously
when subscribing.

Each registration represents an independent subscription.

The returned unsubscribe function is idempotent.

Listener return values are not used to manage the
connection lifecycle.

Synchronous listener exceptions and asynchronous listener
rejections are isolated and do not interrupt notification
of unrelated listeners.

Listener failures are currently suppressed without logging
or diagnostic reporting.

During a reentrant update, publication of a superseded
snapshot stops and publication continues with the latest
snapshot.

Intermediate snapshots may therefore be skipped by some
listeners during reentrant updates.

Subscription removal and registration during notification
are handled without duplicate or obsolete delivery.

L02.5 introduces terminal state store behavior.

The final disposed snapshot is published before retained
state listeners are removed.

Subscriptions created after terminal disposal receive
the final snapshot without being retained.

Subsequent state updates cannot modify the disposed snapshot.

L02.6 extends state subscription resource cleanup.

Each active subscription owns references to its listener,
last delivered snapshot and subscription collection.

Explicit unsubscription removes the subscription and
clears these references.

The returned unsubscribe function remains idempotent.

Retaining an inactive unsubscribe function no longer
requires retaining its previous listener or collection.

Terminal disposal releases the remaining active subscriptions
after final snapshot publication.

Late terminal subscriptions return an inactive unsubscribe
function that does not retain the state store.

Subscriptions explicitly removed during notification
do not receive subsequent notifications.

Final L02 regression validation was completed during L02.7.

## 12. Lifecycle rules

### 12.1. Connect

Calling `connect()` while disconnected starts a connection attempt.

Concurrent calls during the same connection attempt reuse that attempt.

Calling `connect()` while already connected does not open a second
connection.

A failed connection attempt rejects the corresponding promise.

A connection attempt must settle within the configured timeout,
subject to the execution environment's scheduling limitations.

#### 12.1.1. Implemented connection establishment

The public connect() method is not declared async, allowing
concurrent callers to receive the same pending promise.

The connection attempt is registered before publication of
the connecting state, allowing reentrant connect() calls
to reuse the current attempt.

Calling connect() on an already connected client does not
create another transport.

The implemented establishment sequence is:

1. Register the connection attempt.
2. Publish the connecting state.
3. Resolve and validate the connection URL.
4. Create the transport using the configured factory.
5. Register transport lifecycle listeners.
6. Wait for successful transport establishment.
7. Update connection metadata and publish the connected state.

The connected state is not published until transport
establishment has been confirmed.

Transport closure or failure during establishment invalidates
the attempt and rejects its shared connection promise.

The connection timestamp and connected transport metadata
are maintained as part of the immutable state snapshot.

A connection loss clears the active connection timestamp.

The last observed close code is updated only when an actual
transport close event provides that information.

Transport errors after establishment invalidate the current
connection and trigger best-effort resource cleanup.

No automatic reconnection is performed.

Incoming transport messages are not processed as application
messages during L02.

Request handling, protocol processing and connection loss
diagnostics are implemented during subsequent blocks.

### 12.2. Disconnect

Calling `disconnect()` cancels active connection attempts and
scheduled automatic reconnection.

Pending requests are settled according to their delivery state.

Application-managed event and state listeners remain registered.

Closing an already disconnected client is safe.

#### 12.2.1. Implemented explicit disconnection

L02.5 implements explicit disconnection as a coordinated
asynchronous lifecycle operation.

Concurrent disconnection calls share the active operation.

The current logical connection is invalidated before
its connection attempt and resources are released.

An active connection attempt is cancelled with
`CONNECTION_CANCELLED` when it has not already settled.

The closing state clears active connection metadata
and indicates that the client is no longer ready.

The internal transport closing helper registers a close
listener before initiating transport closure.

Normal explicit closure requests use close code 1000.

A transport that is already closing is not instructed
to close again.

An already closed transport does not require another
closing handshake.

The closing timeout applies independently of the connection
establishment timeout.

A transport error event alone does not confirm closure.

A close event completes the closing operation regardless
of whether the event reports a clean closing handshake.

Closing timeout and transport failures are reported through
sanitized public runtime errors.

The client remains logically disconnected even when
physical transport closure cannot be confirmed.

State subscriptions remain registered.

### 12.3. Reconnect

Calling `reconnect()` intentionally replaces the logical connection.

Pending requests from the previous connection are not transferred
or replayed.

An explicit reconnect obtains a new URL from the configured provider
when applicable.

Lifecycle operations must be coordinated so that conflicting calls
do not create multiple active logical connections.

#### 12.3.1. Implemented explicit reconnection

Explicit reconnection can be requested while disconnected,
connecting or connected.

The active connection context is invalidated and any
unsettled connection attempt is cancelled.

The previous transport is closed before a replacement
connection is established.

A new connection attempt resolves the configured URL
again and invokes the configured transport factory.

The reconnecting state covers both transport replacement
and new connection establishment.

Concurrent connect() and reconnect() calls share the
active reconnection operation.

Reconnection requested during an independent closing
operation is rejected with `NOT_CONNECTED`.

Explicit disconnection or disposal cancels active
reconnection and prevents a replacement connection.

A closing failure prevents creation of a new transport.

Closing and connection establishment have independent
timeout deadlines.

Explicit reconnection does not enable automatic retries.

Automatic reconnect counters and scheduling metadata
retain their initial values until automatic reconnection
is implemented.

### 12.4. Dispose

Disposal is terminal.

It cancels connection attempts, reconnection timers, pending requests
and internal listeners.

It releases client-owned resources.

Repeated disposal is safe.

A disposed client must not establish a new connection.

The final disposed state is available to state observers before
their streams are completed or their listeners removed.

#### 12.4.1. Implemented terminal disposal

L02.5 implements disposal as an irreversible operation.

The terminal disposal marker is established synchronously,
before asynchronous resource cleanup begins.

New connect() and reconnect() calls are immediately
rejected with `CLIENT_DISPOSED`.

Repeated dispose() calls return the original disposal
promise, including when disposal has failed.

Disposal cancels active connection and reconnection
operations and reuses an existing closing operation.

The final disposed state is published even when transport
closure fails or exceeds the closing timeout.

Disposal rejects when its required closing operation fails.

Disconnection requested during disposal shares the
disposal operation.

Disconnection after terminal disposal is a safe no-op.

An idle client can transition directly to disposed.

An active client transitions from closing to disposed
without an intermediate disconnected state notification.

The final immutable state snapshot remains accessible.

Retained state listeners are removed after the final
disposed state is published.

Pending request disposal, application event subscriptions,
automatic reconnection timers and RxJS integration remain
subject to their respective implementation blocks.

## 13. Connection generations

Each new connection attempt receives a distinct internal generation.

All transport callbacks, asynchronous provider results, pending
requests and connection timers are associated with their generation.

A callback from an obsolete generation must not:

- Change the current connection state.
- Resolve a current request.
- Deliver an application event.
- Start an unexpected reconnect sequence.
- Replace the active transport.
- Modify current connection metrics incorrectly.

Invalidate the generation before releasing obsolete resources.

Detach listeners from the obsolete transport.

Native WebSocket APIs do not expose a portable force-termination
operation.

After a closing timeout, a previous physical transport may still
be completing its closing handshake. It must remain logically
inactive and isolated from the current client.

Do not promise that native transports can always be physically
terminated immediately.

### 13.1. Implemented establishment isolation

L02.4 associates each attempt with a distinct internal
connection context.

Transport callbacks and asynchronous establishment operations
verify that their context is still current before modifying
the client.

A failed connection is invalidated before listener removal,
best-effort transport closure and state notification.

Obsolete callbacks cannot restore a previous connection,
even when captured by an external transport implementation.

The current connection is checked again after potentially
reentrant transport operations, including outgoing buffer
inspection.

A synchronous close event during listener registration
does not leave an invalidated connection active.

Exceptions from listener removal or transport closure do not
restore an invalidated connection or prevent its logical
failure from being reported.

A custom transport that throws during cleanup cannot be
guaranteed to release its physical resources.

Establishment failure does not wait for a transport
closing handshake.

Explicit closing deadlines are implemented in L02.5.

### 13.2. Implemented explicit lifecycle isolation

Explicit disconnection, reconnection and disposal
invalidate obsolete logical connection contexts.

Reconnection operation identity prevents cancelled
operations from establishing replacement transports.

Resource release paths verify that obsolete cleanup
cannot overwrite a more recent lifecycle operation.

Listener removal is performed on a best-effort basis.

The internal closing helper coordinates synchronous
close notification, exceptional custom transports
and independent closing deadlines.

A confirmed synchronous close event is not turned into
a closing failure by a subsequent transport exception.

Closing timeouts and exceptional transport cleanup do
not guarantee termination of an underlying physical
WebSocket connection.

### 13.3. Implemented lifecycle hardening

L02.6 strengthens connection establishment and lifecycle
generation isolation.

An open event received during synchronous listener
registration is deferred until registration succeeds.

The connected state is not published until the transport
listener has been registered and its unsubscribe function
has been obtained.

Duplicate reentrant open events cannot establish one
connection more than once.

Closure, cancellation or registration failure before
successful establishment prevents connected state
publication.

Outgoing buffer inspection is treated as a potentially
reentrant transport operation.

Connection context identity continues to protect transport
event processing and asynchronous establishment operations.

A separate lifecycle generation identifier uses a unique
Symbol value whenever a new establishment or explicit
reconnection operation is initiated.

Repeated calls that share an existing operation do not
initiate another lifecycle generation.

An explicit reconnection changes lifecycle generation
even when cancelled before creating a replacement transport.

Resource release captures the current lifecycle generation
before invalidating and releasing the connection.

Cleanup cannot update the snapshot when a more recent
lifecycle generation has been initiated.

This also prevents obsolete lastCloseCode updates after
a newer lifecycle generation has already published
its own snapshot.

URL resolution and state subscription cleanup are
strengthened as described in sections 9.2 and 11.

Joint regression tests cover synchronous replacement
opening, obsolete provider results, reentrant disposal
and independent provider cancellation signals.

Resource cleanup remains best-effort where an external
transport or provider owns the underlying resources.

Final L02 regression validation was completed during L02.7.

### 13.4. Implemented request generation identity

L03.1.C assigns a unique Symbol to every new connection
context. The context retains that stable identifier for
later generation-aware request registration and lookup.

The separate lifecycle generation still changes when an
explicit reconnection begins, before a replacement connection
is established. The new connection uses its own generation
as the current lifecycle generation when establishment starts.

L03.2.C uses generation identity in the request manager.
Lookup matches correlation identifier and generation, and
settlement additionally requires the exact immutable handle.
Actual request execution must still check the current client
connection before registration, sending and response processing.

## 14. Default limits and timeouts

The initial defaults are:

| Configuration                   | Default  |
| ------------------------------- | -------- |
| Connection timeout              | 10000 ms |
| Closing timeout                 | 5000 ms  |
| Request timeout                 | 10000 ms |
| Maximum pending requests        | 32       |
| Maximum incoming message bytes  | 65536    |
| Maximum outgoing message bytes  | 65536    |
| Maximum buffered outgoing bytes | 262144   |
| Maximum JSON depth              | 64       |
| Maximum JSON value nodes        | 32768    |
| Maximum listeners per event     | 64       |
| Maximum total event listeners   | 1024     |

All applicable limits must be validated and documented.

Message size limits represent UTF-8 encoded application message bytes,
not JavaScript string length or WebSocket frame size.

JSON depth and node counting must have precise, tested definitions.

The same numeric depth setting does not necessarily imply identical
semantics to PHP `json_decode()`.

Browser message limits are application-level protections. They do
not prevent the browser from receiving or allocating a message
before delivering it to the application.

Do not describe configured limits as guarantees of absolute memory
usage or network backpressure.

### 14.1. Implemented outgoing limits

L03.3.A.2 counts UTF-8 bytes without allocating a second
encoded byte array. A valid surrogate pair uses four bytes;
an unmatched surrogate in a raw string counts as the UTF-8
replacement character, using three bytes.

The message limit applies to encoded text. The buffered amount
preflight compares message bytes with the remaining capacity
after validating the transport-reported bufferedAmount as a
nonnegative safe integer. Invalid reported counts produce
TRANSPORT_SEND_FAILED. Limit failures use
MESSAGE_SIZE_LIMIT or OUTGOING_BUFFER_LIMIT.

L03.3.A.4 bounds outgoing JSON depth to 64 and value nodes
to 32768. The root is at depth 1; each scalar, object and array
counts as one node. Object property names do not count as value
nodes. The full envelope, including metadata, is checked using
the same rules. Incoming counting and parsing remain L04 work.

Preparation does not yet read the actual transport buffer or
send. The buffer must be checked at the actual send boundary.

## 15. Protocol and codec separation

The JSON runtime does not assume that every WebSocket server uses
the same application message format.

A protocol implementation defines the supported application message
structure and behavior.

A codec defines message encoding and decoding.

The protocol is responsible for:

- Creating request envelopes.
- Creating notification envelopes.
- Classifying responses.
- Classifying events.
- Classifying remote errors.
- Extracting correlation identifiers.
- Extracting operation and event discriminators.
- Interpreting protocol and event versions.
- Selecting the appropriate validation contract.

The transport is not responsible for any of these application-level
operations.

The default JSON codec supports text messages.

Binary messages are outside the initial JSON profile unless explicitly
supported by a future codec.

Protocol implementations and codecs must respect the client's
resource and validation limits.

## 16. Contract descriptors

The runtime uses typed descriptors rather than interpreting an
AsyncAPI document in the browser.

The intended descriptor families are:

- `ContractDescriptor`.
- `RequestDescriptor<TRequest, TResponse>`.
- `NotificationDescriptor<TPayload>`.
- `EventDescriptor<TPayload>`.

Descriptors describe message identity, encoding, expected responses
and applicable validators.

A contract descriptor identifies the supported operations and events.

The registered contract is fixed for the lifetime of a client instance.

Do not allow uncontrolled dynamic registration to bypass resource
limits or contract checks.

Descriptors may be written manually or generated by
`@osumi/asyncapi-to-angular`.

The runtime does not depend on the AsyncAPI parser.

The initial request contract interfaces are implemented in L03.3.A.
Other descriptor families will be finalized in their corresponding
implementation blocks.

### 16.1. Implemented Osumi JSON request contracts

L03.3.A.3.1 exports ValidationIssue, ValidationResult,
MessageValidator, RequestDescriptor and ContractDescriptor
as type-only public contracts, together with request and
reply message descriptor interfaces.

A request message describes its messageId, action,
protocolVersion, correlationPointer, envelope validator
and parameter validator. A reply message describes corresponding
metadata, envelope validation and payload validation.
A request descriptor declares an operation ID and a nonempty
collection of success variants plus error variants.

The initial contract profile is osumi-json. Request metadata
uses /data/requestId and reply metadata uses /meta/requestId
for correlation pointers.

### 16.2. Implemented immutable registry

L03.3.A.3.2 introduces ContractRegistry, an immutable normalized
registry owned by each client. It retains the original validator
references but copies and freezes metadata and collections.
Resolve the original registered descriptor by exact object
identity through a WeakMap, without rereading descriptor fields
or accepting equivalent copies or foreign descriptors.

Metadata identifiers are trimmed, nonempty strings bounded
to 1024 UTF-16 code units. Protocol versions are positive
safe integers. Bound contracts to 1024 operations and a total
of 32 response variants per operation. Collections require dense
own data properties, with invalid metadata or access failures
normalized to INVALID_CONFIGURATION for the contract field.

Reject duplicated operation IDs, descriptor identities and
outgoing action/version pairs across the contract. Reject
duplicate message IDs within an operation, including its
request and all reply variants. Reject duplicate action/version
pairs separately within success variants or error variants.
The same pair may be present in different response kinds,
and message IDs may be reused across different operations.

Notification and event descriptors, generated contracts and
actual response classification remain subsequent work.

## 17. Request execution

Requests use a promise-based API in the framework-independent client.

A request provides:

- A registered request descriptor.
- Typed public operation parameters.
- Optional request-specific timeout.
- Optional abort signal.

The runtime adds required protocol metadata.

The consumer does not manually populate reserved correlation fields.

A request must not be sent when:

- The client is not connected.
- The client is disposed.
- Its abort signal is already aborted.
- The request exceeds configured limits.
- The outgoing buffer limit would be exceeded.
- Its payload fails validation.
- Its descriptor is not supported by the registered contract.

Such failures must be distinguished from errors occurring after
a transport send has been attempted.

### 17.1. Implemented outgoing preparation

L03.3.A.3 resolves registered request descriptors and validates
parameters. Unregistered descriptors fail with
UNREGISTERED_REQUEST_DESCRIPTOR. Validators are applied to
an independent immutable snapshot, not the original caller object.

L03.3.A.4 snapshots eligible JSON parameter objects. Accept
ordinary objects (Object.prototype or null prototype) and
ordinary dense arrays in the current realm, with enumerable
own string data properties (except array length). Reject
accessors, symbols, hidden properties, unsupported values,
cycles, unsafe numbers and invalid root reserved fields.
Shared references are copied independently. Prototype-sensitive
property names remain ordinary data in the snapshot.
Do not mutate or freeze the caller's original values.

The root must be an object and cannot contain requestId or
protocolVersion. Reject invalid structures with
INVALID_REQUEST_PARAMETERS. An early size lower bound
can reject oversized inputs with MESSAGE_SIZE_LIMIT before
finishing the snapshot.

The Osumi request envelope is an immutable JSON object with
action and data. Data contains the normalized protocolVersion,
allocated canonical requestId and copied public parameters.
Validate the complete envelope before encoding. The encoder
traverses the prepared JSON tree, serializes primitive values
and property names, does not call container toJSON hooks,
and computes the exact encoded UTF-8 length incrementally.
The frozen EncodedJsonMessage contains text and byteLength.

L03.3.A.5 introduces prepareOutgoingRequest as an internal
coordinator. It uses a context tied to the original connection
generation, checks the initial logical connection before options,
normalizes options and constructs a RequestLifetime without
starting its timer. Check cancellation before expiry, then
logical connection failure and available capacity at relevant
checkpoints. Validate and snapshot parameters before allocation;
recheck around application callbacks, including each correlation
generation attempt. After allocation, preserve the identifier
in subsequent preparation errors.

The successful frozen prepared result contains generation,
normalized descriptor, correlationId, lifetime and encoded
message. Preparation does not reserve pending capacity,
register a request, start the lifetime observation, read the
transport buffer or send. On failure it finishes any created
lifetime. The next execution stage must transfer ownership of
the fresh lifetime to the manager or release it; a prepared
request cannot migrate to a different connection generation.

No public request execution API is implemented in L03.3.A.
The transport boundary, registration, response matching and
lifecycle integration remain separate subsequent work.

## 18. Correlation identifiers

Generate correlation identifiers internally.

The default identifier generator uses cryptographically secure
UUID version 4 generation where available.

Do not use `Math.random()` as a fallback for identifier generation.

A replaceable identifier generator is available for controlled tests.

An identifier must never overwrite an existing pending request.

The runtime must not deliberately reuse identifiers.

Late replies must not settle an unrelated request.

Cryptographically generated UUIDs provide probabilistic uniqueness.
Do not claim mathematically guaranteed lifetime uniqueness.

### 18.1. Implemented identifier allocation

L03.1.A implements `CorrelationIdAllocator` in
`src/requests/correlation-id-allocator.ts`.

The default generator uses `globalThis.crypto.randomUUID()`.
There is no insecure fallback if secure generation is unavailable.

Candidates must be valid UUID version 4 strings, including
the RFC variant. Valid identifiers are canonicalized to lowercase.

The allocator checks both active request identifiers and
its own ordered history of up to 1024 recently allocated
identifiers. The oldest entry is removed when that history
exceeds its limit. Active requests are protected independently
of history eviction.

A collision triggers another generation attempt, up to a total
of eight attempts. Invalid results or generator exceptions
produce `CORRELATION_ID_GENERATION_FAILED`; exhausted collision
retries produce `CORRELATION_ID_COLLISION`.

The history records allocated identifiers, not just completed
requests. The allocator is per client and survives reconnections.
A custom generator must not deliberately reuse identifiers;
a bounded history cannot guarantee lifetime uniqueness.

The allocator and default generator remain internal to the
package. Only the `CorrelationIdGenerator` type is publicly
exported.

## 19. Pending request management

Pending requests are indexed by correlation identifier.

A pending request includes the information required to identify:

- The request.
- Its connection generation.
- The expected response descriptor.
- Its timeout deadline.
- Its delivery state.
- Its completion callbacks.
- Its cancellation listener.
- Its timeout resource.

Register a pending request before calling the transport send operation.

This prevents a fast or synchronous test transport response from
arriving before the request can be correlated.

Never associate a response solely by arrival order.

A response must match the pending request identifier, expected
operation, supported protocol version and current generation.

Validate the expected response contract before resolving the request.

### 19.1. Implemented pending request registry

L03.1.B implements `PendingRequestRegistry<TRequest>` in
`src/requests/pending-request-registry.ts`.

The internal `PendingRequestIdentity` contains a correlation
identifier and connection generation. The registry owns a
private map indexed by correlation identifier.

| Operation        | Responsibility                              |
| ---------------- | ------------------------------------------- |
| `size`, `full`   | Current count and capacity state            |
| `has`            | Check identifier presence                   |
| `register`       | Reject duplicate keys and excess capacity   |
| `get`            | Match identifier and generation             |
| `remove`         | Remove only the exact stored request object |
| `takeGeneration` | Detach all entries of one generation        |
| `takeAll`        | Detach all entries                          |

The capacity is a positive safe integer. Duplicate registration
produces `CORRELATION_ID_COLLISION` and excess capacity
produces `MAX_PENDING_REQUESTS`.

Bulk detachment removes entries before returning them to the
caller. The registry does not execute external callbacks,
manage timers, abort listeners or settle promises.

L03.1.C constructs a registry per client from the normalized
capacity configuration. L03.2.C transfers registry ownership
to the per-client PendingRequestManager. Actual registration
for transport sending remains subsequent work.

## 20. Pending request settlement

All pending request completion paths share a consistent cleanup
mechanism.

A request can be completed only once.

Before invoking completion callbacks:

1. Remove the pending request from its registry.
2. Clear the associated timeout.
3. Remove its abort listener.
4. Update internal counters.
5. Settle the request promise.

Consider reentrant callbacks when implementing cleanup.

A completed request must not remain reachable through internal
timers or listener registries.

Late replies are ignored or reported through sanitized diagnostics.

A reply with an unknown correlation identifier must not resolve
another request.

### 20.1. Implemented unified request settlement

L03.2.C implements PendingRequestManager in
`src/requests/pending-request-manager.ts` and constructs one
manager per client using the existing state store and capacity.

The manager owns the registry and returns an immutable
PendingRequest handle containing the correlation identifier,
connection generation and internal Promise of unknown.
The handle has no direct reference to the manager, lifetime,
delivery state or completion callbacks. Registered entries
retain those internal resources until settlement.

Registration requires a fresh RequestLifetime that has never
started observation or finished. The lifetime deadline can
therefore be captured before registration. Register the entry
before starting lifetime observation, which may report an
interruption synchronously. An unexpected observation failure
during registration removes the entry and releases the lifetime.

Duplicate identifiers and exhausted capacity reject the returned
promise with a delivery-aware request error without removing
existing entries. An already detected cancellation or expiry
takes precedence over the proposed failure.

The manager provides size, full, has, get, register, markSendAttempt,
resolve, reject, rejectGeneration and rejectAll operations.
Lookup requires the identifier and generation. Individual settlement
requires exact handle identity and removes only the corresponding
registry entry.

All completion paths release the affected lifetime resources
before publishing the live registry size and resolving or
rejecting promises. A count observer can reenter the manager;
obsolete handles and callbacks cannot settle a replacement
entry. Bulk rejection detaches the affected batch before
releasing all of its lifetimes, publishing the current count
and completing its promises.

markSendAttempt checks interruption, rechecks identity and
marks possible delivery only once. resolve checks interruption
before accepting an already validated response for a marked
request. An expired request is rejected even when its timer
has not executed. A response accepted before a later send
exception cannot be overwritten by that exception.

The manager does not open a transport, allocate identifiers
by itself, match protocol descriptors or verify the client's
current logical connection. The actual caller must use the
allocator, validate the active connection and wire the send
and lifecycle paths to the manager.

L03.2.D.1 validates combined request settlement, reentrant
cancellation, cleanup and repeated request cycles.

## 21. Delivery state

Errors affecting requests distinguish at least:

- `not-sent`.
- `possibly-sent`.

The `not-sent` state identifies requests that were rejected before
a send attempt reached the transport.

The `possibly-sent` state identifies requests whose operation may
have reached the remote system.

A transport send exception is classified conservatively when the
transport cannot guarantee that no data was accepted.

A successful native WebSocket `send()` call is not a remote receipt.

Cancellation, timeouts and connection loss do not imply that the
remote operation was rolled back.

The runtime must not automatically retry possibly-sent operations.

### 21.1. Implemented delivery state foundation

L03.2.A exports the RequestDeliveryState type at the root
entry point. WebSocketRequestError carries that state independently
of its error code and may preserve a locally allocated correlation
identifier.

L03.2.C implements the one-way markSendAttempt transition in
the internal manager. The caller must invoke it immediately
before entering transport.send(), after pre-send validation
and a current connection check. A successful transition is
not proof that send has run or that the remote system received
the operation. The state cannot return to not-sent.

The actual transport send path and lifecycle rejection
integration remain to be implemented.

## 22. Timeouts

A request timeout is configurable per client and per request.

Use a monotonic time source for measuring elapsed time.

A replaceable clock and timer implementation may be used for
deterministic testing.

The runtime must account for delayed timer callbacks, including
browser background scheduling.

An incoming response must not be accepted after its request deadline
merely because the timeout callback has not yet been executed.

Timeouts settle pending requests and release their resources.

### 22.1. Implemented request lifetime primitive

L03.2.B implements RequestLifetime in
`src/requests/request-lifetime.ts`.

The constructor captures an absolute deadline using performance.now()
by default. The clock is replaceable internally for deterministic
tests. The timeout must already be validated before construction.
The constructor does not schedule a timer.

The getInterruption() method detects expiration at or beyond
the deadline independently of timer callback execution.
It checks cancellation first when both conditions are observed.
A finished lifetime reports no further interruption.

The start() method begins observation after the request is
registered. It can notify synchronously when the deadline has
expired or the signal is already aborted. Register before
starting observation, and recheck request identity after
potentially reentrant callbacks.

An early timer callback schedules the remaining interval,
rounded up to a positive millisecond delay.

The finish() method permanently releases the timer,
cancellation listener, signal and interruption callback.
It is idempotent and subsequent start attempts are rejected.

Before invoking its one interruption callback, the primitive
finishes itself and releases these resources. The callback
receives REQUEST_TIMEOUT or REQUEST_CANCELLED; it does not
receive the consumer's arbitrary cancellation reason.

RequestLifetime is internal. It does not directly update the
registry or settle promises. L03.2.C integrates it with
PendingRequestManager as described in section 20.1.

The canStart getter prevents reuse of an active or finished
lifetime during registration.

L03.2.D.1 evaluates scheduling with a single monotonic clock
reading, then rechecks completion and cancellation. A reentrant
cancellation during the clock reading cannot schedule a timer
after lifetime cleanup. Deadline evaluation also rechecks
cancellation after reading the clock.

The internal clock is a trusted monotonic source, replaceable
for deterministic tests. It is not a consumer configuration
option.

## 23. Local cancellation

Requests accept an optional `AbortSignal`.

An already aborted signal prevents request execution.

Cancellation before sending produces a known local failure.

Cancellation after sending produces a potentially unknown
remote operation outcome.

Cancellation removes the request from the pending registry.

It does not implicitly send a remote cancellation message.

If an application defines remote cancellation, the operation must
be explicitly described and invoked through its own contract.

### 23.1. Implemented cancellation foundation

When supplied with a caller-owned AbortSignal, RequestLifetime
creates a private derived signal through AbortSignal.any().

The private signal is not exposed to the caller. A synthetic
abort event on the caller signal is not treated as actual
cancellation. Caller listeners using stopImmediatePropagation()
do not prevent the derived signal's internal notification.

An already aborted signal is detected before scheduling a timer.
The primitive removes its listener from the derived signal
and releases its reference when it finishes.

L03.2.C integrates local interruption with the manager's
delivery-aware rejection and cleanup. L03.2.D validates
reentrant send and response checks during caller cancellation
even when a caller listener stops event propagation.

These internal behaviors have been tested in the configured
Node.js CI environments. Actual transport sending, public request
execution and real browser compatibility remain subject to
later implementation and validation.

## 24. Notifications

A notification sends an operation that does not require an
application-level reply.

The runtime validates and sends the notification without creating
a pending request.

The notification API reports local sending failures.

Successful local sending does not guarantee delivery, processing
or acknowledgement.

Servers may still produce protocol-level or uncorrelated errors.

Whether an Osumi Framework component can operate without producing
a reply must be verified against the real plugin during L08.

Do not claim server-side notification behavior before that validation.

## 25. Event handling

Incoming events are classified and validated using registered
event descriptors.

The framework-independent API supports event listener registration
and returns an idempotent unsubscribe function.

Registering a local listener does not implicitly create a server-side
subscription or a new connection.

An event is validated once before being distributed to its listeners.

Event listeners are notified in registration order.

Listener failures must not prevent unrelated listeners from
receiving valid events.

Handle synchronous exceptions and asynchronous listener rejections
without creating recursive diagnostic failures.

Specify listener removal and registration behavior during event
dispatch and test reentrant cases.

Local event listeners remain registered after disconnection.

Events do not have an implicit replay buffer.

Application-level event deduplication, ordering and reconciliation
remain responsibilities of the consumer.

## 26. Message validation

Treat decoded network messages as unknown data.

TypeScript interfaces are not runtime validators.

Validators return a discriminated result representing either:

- A valid typed value.
- Validation issues.

Validation must not modify the incoming message.

Do not perform:

- Implicit type coercion.
- Silent default insertion.
- Silent property removal.
- Automatic string-to-number conversion.
- Automatic conversion of exact decimal values to floating point.

Validate complete outgoing envelopes as well as incoming messages.

Do not freeze or otherwise mutate objects owned by the request caller.

Incoming validated values are intended to be deeply immutable
by default.

Expose deep read-only types and evaluate the runtime cost of
recursive freezing during performance validation.

The immutability policy may be configured where appropriate.

### 26.1. Implemented outgoing validator result checks

The request and envelope validator helpers invoke the relevant
synchronous validator once. Successful results must expose own
data properties for valid (true) and value, where Object.is
matches the original validated snapshot. Do not read arbitrary
validation issue data, invoke result accessors or accept
transformed values. Invalid or exceptional results produce
SCHEMA_VALIDATION_FAILED. Asynchronous results are not accepted;
native Promise rejection observation is best-effort without
reading arbitrary thenable properties.

The snapshot is deeply frozen before validation, protecting
ordinary JSON data against mutation. These checks are not a
sandbox for application code. Strict incoming validation,
error payload processing and the incoming immutability policy
remain to be implemented.

## 27. Strict JSON processing

Strict JSON processing must inspect the original message before
information is lost through normal JavaScript decoding.

The processing pipeline addresses:

- Maximum UTF-8 message size.
- Valid JSON syntax.
- Duplicate decoded property names.
- Maximum nesting depth.
- Maximum number of value nodes.
- Numeric representation safety.
- Protocol envelope validation.
- Contract validation.

Duplicate properties must be rejected even when equivalent names
are represented using different JSON escape sequences.

A `JSON.parse()` reviver cannot recover duplicate names that have
already been discarded by the parser.

Avoid unsafe object construction and prototype mutation.

Reject numeric values outside the supported representation policy
before silent precision loss can affect validation.

Ordinary non-integer numeric values use JavaScript number semantics
where allowed by the contract.

Exact BIGINT and DECIMAL values are transported as strings when
required by the schema.

The exact raw parsing implementation and numeric policy are
validated during L04.

No absolute CPU or memory bound is implied by these controls.

## 28. Osumi JSON communication profile

The Osumi profile supports the application request envelope
accepted by Osumi Framework plugin-websocket.

Example request:

```json
{
  "action": "example.read",
  "data": {
    "protocolVersion": 1,
    "requestId": "c127ef99-7c91-4ad7-8fd8-3282e364fd41",
    "id": "123"
  }
}
```

The `data` property is a JSON object.

An empty parameter object is not represented as a JSON array.

The request correlation path is:

    /data/requestId

For the versioned application response envelope used by Void
Universe, the response correlation path is:

    /meta/requestId

Example application response:

```json
{
  "type": "response",
  "protocolVersion": 1,
  "action": "example.read",
  "data": {
    "id": "123",
    "name": "Example"
  },
  "meta": {
    "requestId": "c127ef99-7c91-4ad7-8fd8-3282e364fd41"
  }
}
```

Application responses use the contract-defined success or error
representation.

For this versioned profile, a response contains `data` or `error`,
but not both.

Incoming responses must match the expected action and version.

Application event discriminators and schema versions are validated
according to their registered descriptors.

Additional envelope metadata is determined by the application
contract.

The profile does not hardcode any Void Universe operations or
business event definitions.

The schema and protocol metadata remain configurable to support
other compatible applications.

## 29. Osumi native dispatcher errors

Plugin-websocket 2.1.0 supports configurable extraction of request
correlation identifiers for native dispatcher errors.

When configured with the `data.requestId` extraction path, a native
correlated error may be represented as:

```json
{
  "status": "error",
  "error": "unknown_action",
  "meta": {
    "requestId": "c127ef99-7c91-4ad7-8fd8-3282e364fd41"
  }
}
```

The plugin does not automatically add the application action,
protocol version or successful response metadata to native errors.

Native errors require a separate validation and normalization path.

A valid native error carrying a known correlation identifier
rejects the corresponding pending request.

Do not require application response fields that are absent from
the native error contract.

An error carrying a valid but unknown correlation identifier is
reported without assigning it to another pending request.

A native error may also be uncorrelated:

```json
{
  "status": "error",
  "error": "invalid_json"
}
```

The initial conservative Osumi profile policy for a recognized
uncorrelated native error is to reject the outstanding requests
associated with the current connection generation as having
unknown operation outcomes.

This behavior does not imply that the error belongs to every
pending request.

Do not attach an invented request identifier to the original error.

Expose the original uncorrelated nature through sanitized
diagnostics and typed errors.

Other protocol implementations may explicitly choose a policy
that reports the error and allows pending requests to time out.

The runtime does not automatically replay affected operations.

Application-specific recovery remains the responsibility of
the consumer.

## 30. Error hierarchy

Use a common `WebSocketClientError` base class.

The intended error categories include:

- Configuration errors.
- Connection errors.
- Transport errors.
- Protocol errors.
- Validation errors.
- Remote errors.
- Timeout errors.
- Cancellation errors.
- Capacity errors.

Errors expose stable machine-readable codes.

Initial error codes include:

| Code                     | Meaning                            |
| ------------------------ | ---------------------------------- |
| INVALID_CONFIGURATION    | Invalid client configuration       |
| CLIENT_DISPOSED          | Permanently disposed client        |
| NOT_CONNECTED            | No ready connection                |
| CONNECTION_TIMEOUT       | Connection deadline exceeded       |
| CONNECTION_LOST          | Connection interrupted             |
| TRANSPORT_SEND_FAILED    | Transport send failure             |
| REQUEST_TIMEOUT          | Request deadline exceeded          |
| REQUEST_CANCELLED        | Locally cancelled request          |
| MAX_PENDING_REQUESTS     | Pending request capacity exceeded  |
| OUTGOING_BUFFER_LIMIT    | Outgoing buffer limit exceeded     |
| MESSAGE_SIZE_LIMIT       | Message byte limit exceeded        |
| INVALID_JSON             | Invalid JSON message               |
| DUPLICATE_JSON_KEY       | Duplicate property name            |
| SCHEMA_VALIDATION_FAILED | Message contract validation failed |
| UNEXPECTED_RESPONSE      | Unexpected correlated response     |
| REMOTE_ERROR             | Remote application or native error |

### 30.1. Implemented error foundations

L02.2 introduces the public `WebSocketClientError`
base class and `WebSocketClientErrorCode` type.

`WebSocketConfigurationError` extends the base class
and identifies the invalid configuration field.

Configuration error messages do not include raw
configuration values or sensitive URL information.

The implemented initial lifecycle error codes are:

- `INVALID_CONFIGURATION`.
- `CLIENT_DISPOSED`.
- `NOT_CONNECTED`.
- `URL_RESOLUTION_FAILED`.
- `CONNECTION_FAILED`.
- `CONNECTION_TIMEOUT`.
- `CONNECTION_CANCELLED`.
- `CONNECTION_LOST`.
- `CLOSING_TIMEOUT`.
- `TRANSPORT_CLOSE_FAILED`.

L02.4 implements connection establishment behavior for:

- `URL_RESOLUTION_FAILED`.
- `CONNECTION_FAILED`.
- `CONNECTION_TIMEOUT`.

L02.5 implements explicit lifecycle behavior for:

- `CONNECTION_CANCELLED`.
- `CLIENT_DISPOSED`.
- `NOT_CONNECTED`.
- `CLOSING_TIMEOUT`.
- `TRANSPORT_CLOSE_FAILED`.

Lifecycle cancellation is distinct from transport closing
failure.

A cancelled reconnection cannot establish a replacement
transport even when the previous transport fails to close.

Operations that share a failed closing operation receive
its corresponding closing error.

Terminal disposal prevents connection establishment
regardless of the result of physical transport closure.

Request-related connection loss handling remains subject
to subsequent implementation.

Exceptions from URL providers and custom transports
are normalized into sanitized public errors where
connection establishment fails.

L03.1 adds the implemented request foundation codes:

- `CORRELATION_ID_GENERATION_FAILED`.
- `CORRELATION_ID_COLLISION`.
- `MAX_PENDING_REQUESTS`.

These codes are implemented by the internal allocation
and registry components.

L03.2.A introduces WebSocketRequestError, a public subclass
of WebSocketClientError. It preserves the common code and
message, an explicit deliveryState and an optional correlationId.
No identifier or delivery classification is inferred by the class.

The common error code type is extended with:

- TRANSPORT_SEND_FAILED.
- REQUEST_TIMEOUT.
- REQUEST_CANCELLED.

Existing connection and configuration errors retain their
original hierarchy and public properties.

L03.2.B also adds requestTimeoutMs as a valid
WebSocketConfigurationError field.

L03.2.C constructs delivery-aware request errors for internal
registration failures, interruption, explicit rejection and
bulk rejection. L03.2.D validates unique settlement and cleanup.
Integration with the actual public request execution, transport
send and lifecycle failure paths remains subject to subsequent
L03 implementation and validation.

L03.3.A adds or implements the outgoing preparation codes:

- INVALID_REQUEST_OPTIONS.
- UNREGISTERED_REQUEST_DESCRIPTOR.
- INVALID_REQUEST_PARAMETERS.
- SCHEMA_VALIDATION_FAILED.
- MESSAGE_ENCODING_FAILED.
- MESSAGE_SIZE_LIMIT.
- OUTGOING_BUFFER_LIMIT.

TRANSPORT_SEND_FAILED is also used for invalid outgoing buffer
readings. Contract configuration failures use INVALID_CONFIGURATION
with field contract. All preparation failures are not-sent.
The correlation identifier is absent before successful allocation
and retained for subsequent failures. No actual send occurs in
this sub-block.

The final error code set is refined and tested during implementation.

Remote application error codes remain separate from runtime
error codes.

Remote error details may be exposed to the consumer only through
explicitly validated contract-defined structures.

Do not copy arbitrary remote error messages, raw payloads or
sensitive transport information into diagnostic output.

## 31. Automatic reconnection

Automatic reconnection is disabled by default.

When enabled, the initial reconnection defaults are:

| Configuration              | Default  |
| -------------------------- | -------- |
| Initial delay              | 1000 ms  |
| Backoff multiplier         | 2        |
| Maximum delay              | 30000 ms |
| Jitter ratio               | 0.2      |
| Maximum reconnect attempts | 10       |
| Stable connection duration | 30000 ms |

Backoff uses exponential growth with bounded jitter.

The final delay must remain within the configured maximum.

A replaceable randomness source supports deterministic
reconnection tests.

Do not reuse insecure jitter randomness for correlation
identifier generation.

Reset the reconnect attempt counter after the configured stable
connection duration, not merely after a brief successful opening.

The initial connection attempt normally resolves or rejects
independently of automatic recovery from an established connection.

Reconnect behavior is configurable according to failure
classification.

Do not automatically reconnect after an explicit disconnect
or disposal.

Do not automatically retry normal, authentication-related or
protocol-incompatibility closures unless explicitly configured
and appropriate.

Do not treat every close code as transient.

Only one automatic reconnect sequence may be active at a time.

## 32. Network availability and heartbeats

Browser online and offline notifications may be used as auxiliary
information.

They do not prove that the configured server is reachable.

Do not require browser visibility changes to create new connections.

The native browser WebSocket API does not expose application
control of WebSocket ping and pong frames.

Optional JSON application-level heartbeat support must use an
explicitly configured contract operation.

Do not invent a heartbeat action for an arbitrary server.

STOMP heartbeat negotiation is protocol-specific and will be
implemented separately.

## 33. Diagnostics

The runtime exposes optional sanitized diagnostic notifications.

Diagnostic levels include:

- Debug.
- Info.
- Warning.
- Error.

The default diagnostic threshold is warning.

Diagnostics must not write directly to the console.

Consumers may register a diagnostic handler or another compatible
integration.

Never include:

- Connection credentials.
- Authentication tokens.
- Full connection URLs.
- Raw request or response payloads.
- Arbitrary remote error objects.
- Unvalidated sensitive exception details.

Diagnostic handler failures must not cause recursive
diagnostic notifications.

Diagnostic events are distinct from request promise rejection.

## 34. Metrics

Expose lightweight, bounded client metrics.

The initial metrics include:

- Current pending requests.
- Peak pending requests.
- Requests started.
- Requests completed.
- Requests failed.
- Requests timed out.
- Requests cancelled.
- Messages sent.
- Messages received.
- Application bytes sent.
- Application bytes received.
- Invalid messages.
- Unmatched responses.
- Reconnection attempts.

Metric definitions must distinguish application bytes from actual
WebSocket frame or network traffic bytes.

Metrics must not retain message history or sensitive payloads.

Reading metrics must not alter connection behavior.

Counter reset and lifetime semantics will be explicitly defined
during implementation.

## 35. RxJS integration

RxJS integration is supplied through a separate package entry point.

The intended adapter is named `RxWebSocketClient`.

It wraps and delegates to a framework-independent client.

The adapter does not maintain an independent physical connection.

Connection lifecycle methods retain their promise-based behavior.

Reactive APIs are provided for state, requests, events and
diagnostic notifications.

RxJS remains optional for consumers using only the core runtime.

## 36. Reactive requests

Request observables are cold.

Each subscription represents a new request execution.

The subscription receives its own local abort controller.

Unsubscribing cancels only the local request represented by that
subscription.

An external abort signal must be combined with subscription
cancellation without leaking listeners.

Unsubscribing from a request does not disconnect the client.

Repeated subscription or RxJS retry operators may execute another
operation on the server.

Do not imply that observable sharing provides exactly-once
delivery or server-side idempotency.

Generated Angular services use these semantics.

## 37. Reactive events

Event observables are shared, hot streams.

Multiple subscribers to the same event descriptor reuse the
corresponding local listener.

The adapter registers a core listener when the first subscriber
requires it.

It removes the listener when the last subscriber unsubscribes.

A stream cache is bounded by the registered contract.

Do not create an unbounded cache using arbitrary event names.

Event streams do not replay previous business events to new
subscribers.

Subscription does not implicitly create a remote subscription
or physical connection.

## 38. Reactive state and diagnostics

The state observable provides the current state synchronously
when subscribed to.

It subsequently emits state changes.

A connected-state observable exposes distinct readiness changes.

This behavior supports Angular consumers requiring an immediate
initial signal value.

Diagnostic and general error streams expose notifications as values.

Recoverable errors must not terminate persistent state or
diagnostic streams.

Persistent streams survive ordinary disconnection and reconnection.

They complete when their owning adapter or client is disposed,
as appropriate.

## 39. Reactive disposal and limits

The adapter exposes two distinct disposal responsibilities:

- Disposing the adapter and its own resources.
- Disposing the adapter together with the underlying client.

The intended API provides `disposeAdapter()` for adapter-only
cleanup and `dispose()` for client ownership cleanup.

Disposing an adapter must not destroy an independently owned
client through adapter-only cleanup.

The initial reactive subscription limits are:

| Configuration                  | Default |
| ------------------------------ | ------- |
| Maximum subscribers per stream | 256     |
| Maximum total subscribers      | 4096    |

Subscriber accounting includes applicable persistent and
request subscriptions.

All counters and internal listeners must be released when
subscriptions terminate.

Test reentrant subscription, unsubscription and disposal.

## 40. Application authentication boundary

The runtime is responsible for establishing protocol-ready
connections.

It does not establish an application-specific authenticated
session.

For example, Void Universe obtains a fresh ticket through REST,
opens its WebSocket and explicitly invokes an application-defined
authentication operation.

The application then performs the required REST confirmation,
state recovery and subscription rebuilding.

This workflow is outside the runtime.

Do not embed its operation names, ticket formats or state
transitions in the generic client.

The runtime must not automatically reuse credentials from an
obsolete connection.

## 41. STOMP architecture

The future STOMP runtime is intended to expose a separate
`StompClient`.

It reuses transport and lifecycle components where appropriate.

It must respect protocol-specific semantics for:

- Broker connection negotiation.
- Runtime connection headers.
- Destination publishing.
- Destination subscriptions.
- Subscription identifiers.
- Unsubscription.
- Heartbeats.
- Receipts.
- Acknowledgement modes.
- Negative acknowledgements.
- Broker errors.
- Reconnection.

A WebSocket open notification does not imply a successfully
connected STOMP session.

A receipt acknowledges a protocol operation according to STOMP
semantics. It is not a business request-response correlation.

Broker acknowledgements must not be automatically abstracted
as JSON request completion.

Subscription sharing requires an explicit policy that respects
destination and acknowledgement configuration.

The choice between implementing STOMP protocol processing and
reusing a maintained implementation remains deferred to L09.

The corresponding reactive adapter is also introduced during
the STOMP implementation blocks.

## 42. Implementation allocation

| Block | Runtime responsibilities                       |
| ----- | ---------------------------------------------- |
| L02   | Transport, configuration, lifecycle and states |
| L03   | Requests, correlation, cancellation and errors |
| L04   | Events, validation, reconnection and RxJS      |
| L08   | Real Osumi Framework integration               |
| L09   | STOMP runtime                                  |
| L11   | Real Artemis integration                       |
| L12   | Adversarial testing and performance            |
| L13   | Public documentation and package preparation   |
| L14   | Publication and smoke tests                    |

The architecture is implemented incrementally.

Do not introduce a premature generic framework for features that
have not yet been implemented or verified.

## 43. References

- [Development plan](development-plan.md)
- [Shared architecture decisions](decisions.md)
- [Validation log](validation-log.md)
- [AsyncAPI to Angular](https://github.com/osumionline/asyncapi-to-angular)
- [Osumi WebSocket plugin 2.1.0](https://github.com/osumionline/plugin-websocket/tree/v2.1.0)
- [Osumi WebSocket message format](https://github.com/osumionline/plugin-websocket/blob/v2.1.0/docs/message-format.md)
- [Void Universe message protocol](https://github.com/igorosabel/Void/blob/main/docs/technical/realtime/02-message-protocol.md)
- [Void Universe authentication](https://github.com/igorosabel/Void/blob/main/docs/technical/realtime/03-authentication.md)
- [STOMP 1.2 specification](https://stomp.github.io/stomp-specification-1.2.html)

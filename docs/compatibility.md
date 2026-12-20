# Compatibility Strategy

## 1. Purpose

This document defines the compatibility targets and validation
strategy for the two Osumi communication packages.

Declared requirements, intended compatibility and demonstrated
compatibility are distinct concepts.

A platform is not considered functionally supported solely
because its version satisfies package metadata.

## 2. Package requirements

| Requirement                 | websocket-client | asyncapi-to-angular |
| --------------------------- | ---------------- | ------------------- |
| Module system               | ESM              | ESM                 |
| Build target                | ES2022           | ES2022              |
| Node.js engine              | >=24.0.0         | >=24.0.0            |
| Reference npm               | 12.2.3           | 12.2.3              |
| Primary development Node.js | 26.15.0          | 26.15.0             |

The Node.js engine requirement applies to Node.js execution
and development environments.

The browser runtime does not require Node.js to be installed
in the end user's browser.

Browser compatibility must be established separately.

CommonJS support is outside the initial package scope.

## 3. Development toolchain

The initial shared development versions are:

| Dependency          | Version |
| ------------------- | ------- |
| TypeScript          | 6.0.3   |
| ESLint              | 10.17.0 |
| typescript-eslint   | 8.76.0  |
| Prettier            | 3.10.3  |
| Vitest              | 5.1.2   |
| Vite                | 8.4.4   |
| @types/node         | 24.19.5 |
| @vitest/coverage-v8 | 5.1.2   |

Both repositories commit their npm lockfiles.

Direct development dependencies use exact versions.

Dependency updates require compatibility and regression checks.

Do not upgrade to TypeScript 7 until the required Angular
compatibility has been established.

## 4. Runtime package dependencies

The framework-independent JSON runtime must not require Angular
or RxJS.

RxJS 7.8.2 is the initial reactive integration development version.

RxJS will become an optional peer dependency when the reactive
entry point is implemented.

The supported peer dependency range will be finalized after
compatibility testing.

The root WebSocket client entry point must remain usable without
installing RxJS.

The STOMP implementation dependency strategy is deferred to L09.

## 5. Generator package dependencies

The initially selected CLI dependencies are:

| Dependency       | Version |
| ---------------- | ------- |
| @asyncapi/parser | 3.6.6   |
| Ajv              | 8.20.0  |
| ajv-formats      | 3.0.1   |
| Commander        | 15.1.0  |
| esbuild          | 0.28.2  |

Different compatible Ajv-related dependencies may coexist
within the dependency tree.

Do not force dependency deduplication through overrides without
a demonstrated compatibility or security requirement.

The CLI supports development-time contract processing.

Generated applications must not depend on these development-time
tools solely because generated services are used.

## 6. TypeScript compatibility

The packages are developed with strict TypeScript 6.0.3.

Generated output and runtime declarations must remain compatible
with the TypeScript versions required by the supported Angular
consumer environments.

The initial standalone runtime package has been tested by the
maintainer in a TypeScript 5.9.3 consumer.

This validates the initial package structure only.

L02.7 additionally validates the implemented runtime in a
strict TypeScript 6.0.3 NodeNext consumer installed from an
actual local npm tarball, without Node.js ambient types.

The installed consumer check passed in all four configured
runtime CI environments.

Angular consumer compatibility remains subject to L07.

New public types and generated declarations must continue to
be tested against the required consumer TypeScript versions.

Do not use TypeScript syntax unavailable in a supported
consumer compiler.

## 7. Angular compatibility targets

The initial compatibility targets are:

| Angular target | Node.js | TypeScript target | Service decorator |
| -------------- | ------- | ----------------- | ----------------- |
| Angular 21     | 24      | 5.9.3             | Injectable        |
| Angular 22     | 26      | 6.0.3             | Service           |

Angular 21 generation uses:

    @Injectable({ providedIn: 'root' })

Angular 22 generation uses:

    @Service()

Angular 22 is the default target.

Angular 21 output is selected using `--angular21`.

The exact Angular and Angular CLI versions used by each
consumer fixture will be recorded when those fixtures are created.

The primary Angular 22 reference environment initially uses:

- Angular 22.3.3.
- Angular CLI 22.3.1.
- TypeScript 6.0.3.

These are development reference versions, not an unconditional
compatibility guarantee for every package combination.

## 8. Real consumer validation

Maintain independent Angular consumer fixtures for both
supported Angular targets.

Each fixture uses its own package manifest and lockfile.

Install locally generated npm tarballs of the actual packages.

Validate:

- Dependency installation.
- Generated code compilation.
- Production builds.
- Dependency injection.
- Runtime connection lifecycle.
- Typed request execution.
- Event subscriptions.
- Validation behavior.
- Resource cleanup.
- Browser Content Security Policy compatibility.

Do not substitute package source imports for final tarball
installation validation.

Do not use forced peer dependency resolution as evidence
that a consumer is supported.

## 9. Operating system compatibility

The initial development CI matrix is:

| Operating system | Node.js |
| ---------------- | ------- |
| Ubuntu           | 24.15.0 |
| Ubuntu           | 26.15.0 |
| Windows          | 24.15.0 |
| Windows          | 26.15.0 |

Use npm 12.2.3 in the initial CI workflow.

The maintainer also validates development on Debian.

The configured matrix is not considered successfully validated
until its jobs complete successfully.

## 10. Browser compatibility

Validate the actual runtime in Chromium, Firefox and WebKit
through browser integration tests.

Chromium is the initial regular browser integration target.

The complete browser matrix is required for appropriate
integration and release validation.

WebKit automation is not equivalent to testing every actual
Safari or iOS device.

Document any separately verified real-device compatibility.

Playwright is the intended browser automation tool.

Its exact version will be selected when browser tests are
introduced.

## 11. Protocol compatibility

The JSON profile targets WebSocket and secure WebSocket
communication using text-based JSON messages.

The primary Osumi integration target is:

- Osumi Framework 9.12.1.
- plugin-websocket 2.1.0.
- PHP 8.6.0 reference environment.

Compatibility with future Osumi Framework or plugin versions
must be validated rather than assumed.

The STOMP profile targets WebSocket communication with
compatible STOMP brokers.

Apache ActiveMQ Artemis is the initial real integration target.

The exact tested broker version will be recorded during L11.

Do not claim universal broker or native AMQP compatibility.

## 12. Generator and runtime compatibility

The packages have independent semantic versions.

Generated manifests identify a compatible runtime version range.

Do not require matching package version numbers when the public
runtime API remains compatible.

Changes to runtime contract descriptor interfaces require
coordinated compatibility review.

A published generator must be tested with its documented
runtime version combinations.

## 13. Reproducibility

Commit dependency lockfiles for both development repositories
and real consumer fixtures.

Record relevant generator tool versions in generation manifests.

The CLI repository lockfile does not automatically guarantee
identical transitive dependency resolution in every npm
installation of the published CLI.

Evaluate the appropriate reproducibility strategy before
publication.

Equivalent source bytes, generation options and toolchain
versions must produce deterministic generated output.

## 14. Current validation status

The initial repository foundations and implemented
L02, L03.1, L03.2 and L03.3.A runtime functionality have passed
local validation reported by the maintainer.

All four runtime CI jobs passed at the final L03.3.A.5 revision,
including 349 unit tests and the installed package consumer.
Secure UUID generation is deferred until identifier allocation
and requires the default cryptographic API to be available
at that point.

RequestLifetime uses performance.now() and, when cancellation
is supplied, AbortSignal.any() to isolate the internal signal.
These standard APIs have been exercised in the configured
Node.js CI environments. Their real-browser behavior and
compatibility remain subject to browser integration validation.
No fallback or additional runtime dependency has been introduced.

PendingRequestManager and the joint regressions exercise
identity-safe settlement, conservative delivery classification,
reentrant cancellation and timer cleanup in all four Node.js
CI environments. These tests do not validate actual request
transmission or browser cancellation behavior.

L03.3.A uses standard browser-compatible APIs for options,
immutable snapshots, synchronous validation and bounded JSON
encoding without a Node.js-specific runtime dependency.

The initial request option tests assumed that every proxy
around an AbortSignal would be rejected. Node.js 24 and 26
differ in transparent proxy behavior. The test was corrected
to use a revoked proxy for the invalid-signal case rather than
assuming a universal transparent-proxy result. Both Node.js
versions pass the corrected suite. This is not a guarantee of
identical proxy behavior in every browser.

The generator remains at its existing foundation stage; its
L03.2 documentation consolidation passed all four CI jobs.
The new runtime descriptor types and installed consumer
checks do not yet demonstrate generated Angular compatibility.

The GitHub Actions checkout issue has been resolved.

Both repositories have successfully completed their
initial CI matrix:

- Ubuntu with Node.js 24.15.0.
- Ubuntu with Node.js 26.15.0.
- Windows with Node.js 24.15.0.
- Windows with Node.js 26.15.0.

These results demonstrate compatibility of the currently
implemented functionality and development tooling.

They do not yet demonstrate real WebSocket, STOMP or
Angular consumer interoperability.

Full functional compatibility is pending implementation and
execution of the relevant integration tests.

See [validation-log.md](validation-log.md) for actual results.

Do not advertise unverified compatibility targets as tested
production support.

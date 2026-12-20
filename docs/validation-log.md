# Development Validation Log

## Purpose

This document records actual development validation results.

Planned tests and expected results are not recorded as successful
executions.

Each entry should identify the development block, relevant repository
revision, execution environment and observed result where available.

Results reported by the maintainer are distinguished from results
independently inspected in GitHub Actions.

## Validation statuses

- PASS: The validation completed successfully.
- FAIL: The validation was executed and failed.
- PENDING: The required validation has not completed successfully.
- NOT APPLICABLE: The validation does not apply to the current block.

## 2026-12-16 - L01.2 - Dependency review

Status: PASS.

Source: Maintainer npm registry queries and dependency inspection.

The following development dependency versions were selected:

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
| RxJS                | 7.8.2   |

RxJS is currently a development dependency of websocket-client.
Its optional peer dependency configuration will be introduced with
the public RxJS integration.

The following CLI dependencies were selected:

| Dependency       | Version |
| ---------------- | ------- |
| Commander        | 15.1.0  |
| @asyncapi/parser | 3.6.6   |
| Ajv              | 8.20.0  |
| ajv-formats      | 3.0.1   |
| esbuild          | 0.28.2  |

The npm package names returned E404 during the initial availability check.

The package names have not been reserved by publication.

## 2026-12-16 - L01.6 - websocket-client initialization

Status: PASS.

Source: Maintainer local execution reports and repository inspection.

Repository:

- https://github.com/osumionline/websocket-client

Initialization revision:

- `5c98d4b`

Validation included:

- Dependency installation.
- Formatting checks.
- ESLint.
- Strict TypeScript compilation.
- Unit tests.
- Coverage execution.
- Package build.
- Local npm package installation.
- Standalone ESM import.
- TypeScript 5.9.3 consumer compatibility.
- Consumer installation without a mandatory RxJS dependency.

Initial setup required explicitly installing `@types/node` and
`@vitest/coverage-v8`.

The maintainer reported successful execution after these additions.

These checks validate the package foundation, not the future
WebSocket runtime implementation.

## 2026-12-16 - L01.6 - asyncapi-to-angular initialization

Status: PASS.

Source: Maintainer local execution reports and repository inspection.

Repository:

- https://github.com/osumionline/asyncapi-to-angular

Initialization revision:

- `f52aabf`

Validation included:

- Dependency installation.
- Formatting checks.
- ESLint.
- Strict TypeScript compilation.
- Unit tests.
- Coverage execution.
- Package build.
- Local npm package installation.
- CLI version output.
- CLI help output.
- CLI argument handling.
- Runtime dependency imports from an installed tarball.

The maintainer reported the expected results.

These checks validate the CLI foundation, not AsyncAPI contract
generation.

## 2026-12-16 - L01.6 - CLI dependency resolution

Status: PASS.

Source:

    npm ls ajv ajv-formats --all

Observed dependency resolution:

- CLI Ajv: 8.20.0.
- CLI ajv-formats: 3.0.1.
- AsyncAPI parser Ajv: deduplicated to 8.20.0.
- AsyncAPI parser ajv-formats: 2.1.1.
- ESLint Ajv: 6.15.0.

Different ajv-formats versions are expected for the current
dependency requirements.

The Ajv 6 dependency belongs to the ESLint development
dependency tree.

No dependency override was introduced.

Standalone validator generation and browser CSP compatibility
remain pending functional validation.

## 2026-12-16 - L01.6.E - Debian environment

Status: PASS.

Source: Maintainer environment inspection and local validation.

Observed environment:

| Component | Version      |
| --------- | ------------ |
| Platform  | Linux x86_64 |
| Node.js   | 26.15.0      |
| npm       | 12.2.0       |
| Python    | 3.13.5       |
| Git       | 2.47.3       |

The maintainer also uses Node.js 24 on Windows.

The declared reference npm version is 12.2.3. The inspected Debian
environment reported npm 12.2.0.

The maintainer reported the expected package installation and
execution results.

## 2026-12-16 - L01.6.F - CI configuration

Status: PASS.

Source: GitHub repository inspection.

The same GitHub Actions workflow has been committed to both
repositories.

| Repository          | Revision |
| ------------------- | -------- |
| websocket-client    | ee596e2  |
| asyncapi-to-angular | 22daf3e  |

Configured validation matrix:

- Ubuntu, Node.js 24.15.0.
- Ubuntu, Node.js 26.15.0.
- Windows, Node.js 24.15.0.
- Windows, Node.js 26.15.0.

Configured npm version: 12.2.3.

Each job includes dependency installation, development checks,
coverage and package inspection.

This entry validates the presence and configuration of CI only.

## 2026-12-16 - L01.6.F - First CI execution

Status: FAIL.

Source: GitHub Actions jobs and logs.

Observed results:

| Repository          | Passed | Failed |
| ------------------- | ------ | ------ |
| websocket-client    | 0      | 4      |
| asyncapi-to-angular | 0      | 4      |

All eight jobs failed during repository checkout.

The Git error reported that the requested remote ref could not
be found.

Node.js installation and subsequent package checks were skipped.

No application test failures were observed because the tests
did not execute.

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/49880641575)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/49880531760)

The underlying checkout failure has not been conclusively
diagnosed.

## 2026-12-16 - L01.6.F - Remote reference verification

Status: PASS.

Source: Maintainer Git commands and GitHub API inspection.

Commands:

    git rev-parse HEAD
    git ls-remote origin refs/heads/main

The local HEAD and remote main branch references matched
for both repositories.

The maintainer agreed to continue development without manually
rerunning the failed workflows.

CI execution validation remains PENDING and will be checked
after the next repository update.

## 2026-12-16 - L01.7.A - Shared documentation

Status: PASS.

Source: GitHub repository inspection.

| Repository          | Revision |
| ------------------- | -------- |
| websocket-client    | 5541190  |
| asyncapi-to-angular | 36ed68c  |

The following documents were reviewed:

- `docs/development-plan.md`.
- `docs/decisions.md`.
- `docs/validation-log.md`.

The corresponding document blob hashes match between both
repositories.

L01.7.A is complete.

## 2026-12-16 - L01.6.F - Second CI execution

Status: FAIL.

Source: GitHub Actions job inspection and checkout logs.

| Repository          | Passed | Failed |
| ------------------- | ------ | ------ |
| websocket-client    | 0      | 4      |
| asyncapi-to-angular | 0      | 4      |

All eight jobs failed during repository checkout again.

The Git error reported that the requested remote ref could not
be found.

Dependency installation and development checks were not executed.

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/49885969605)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/49886035705)

The underlying checkout failure remains unresolved.

The maintainer agreed to continue development without blocking
the documentation phase.

Successful CI execution remains pending.

## 2026-12-16 - L01.7.B - Runtime architecture

Status: PASS.

Source: GitHub repository inspection.

| Repository          | Revision |
| ------------------- | -------- |
| websocket-client    | a3d305d  |
| asyncapi-to-angular | 2d53c1b  |

The websocket-client architecture document was reviewed.

The document consolidates the runtime design, including:

- Transport and lifecycle.
- Connection state and generations.
- Request correlation and cancellation.
- Event processing.
- Strict JSON validation.
- Resource limits.
- Error handling and diagnostics.
- Reconnection.
- RxJS integration.
- Future STOMP support.

The shared validation log remains synchronized between
both repositories.

L01.7.B is complete.

This entry validates the architecture documentation,
not the functional runtime implementation.

## 2026-12-16 - L01.6.F - Third CI execution

Status: FAIL.

Source: GitHub Actions job inspection and checkout logs.

| Repository          | Passed | Failed |
| ------------------- | ------ | ------ |
| websocket-client    | 0      | 4      |
| asyncapi-to-angular | 0      | 4      |

All eight jobs failed during repository checkout.

The requested remote refs could not be retrieved.

Dependency installation and development checks were not executed.

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/49892939467)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/49892836573)

The checkout failure remains unresolved.

Successful CI execution remains pending.

## 2026-12-16 - L01.7.C - Generator architecture

Status: PASS.

Source: GitHub repository inspection.

| Repository          | Revision |
| ------------------- | -------- |
| websocket-client    | 69f1466  |
| asyncapi-to-angular | 8350277  |

The asyncapi-to-angular architecture document was reviewed.

The document consolidates:

- CLI execution and input loading.
- AsyncAPI parsing.
- Supported contract semantics.
- Communication profiles.
- Normalized contract representation.
- TypeScript model generation.
- Standalone validators.
- Angular service generation.
- Deterministic generation.
- Manifest ownership and filesystem safety.
- Future STOMP support.

The shared validation log remains synchronized between
both repositories.

L01.7.C is complete.

This entry validates the architecture documentation,
not the functional generator implementation.

## 2026-12-16 - L01.6.F - Fourth CI execution

Status: FAIL.

Source: GitHub Actions job inspection and checkout logs.

| Repository          | Passed | Failed |
| ------------------- | ------ | ------ |
| websocket-client    | 0      | 4      |
| asyncapi-to-angular | 0      | 4      |

All eight jobs failed during repository checkout.

The requested remote refs could not be retrieved.

Application development checks were not executed.

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/49895248267)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/49895058335)

The checkout issue remains unresolved.

Successful CI execution remains pending.

## 2026-12-17 - L01.7.D - Development foundations closure

Status: PASS.

Source: GitHub repository inspection.

| Repository          | Revision |
| ------------------- | -------- |
| websocket-client    | 8e79fcd  |
| asyncapi-to-angular | 81947fd  |

Both repositories contain the complete development
documentation.

The seven shared documents have matching blob hashes.
Each repository retains its own architecture document.

Both README files link to the development documentation.

L01 architecture, design and documentation are complete.

The next development block is L02.

## 2026-12-17 - L01.6.F - Fifth CI execution

Status: FAIL.

Source: GitHub Actions job inspection and checkout logs.

All eight jobs failed during repository checkout.

Development checks were not executed.

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/49991692604)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/49991772527)

Infrastructure validation remains pending.

This does not prevent the agreed continuation of local
functional development.

## 2026-12-17 - L01.6.F - Sixth CI execution

Status: FAIL.

Source: GitHub Actions job inspection.

All eight jobs failed during repository checkout after
the final L01 documentation commits.

Application development checks were not executed.

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/49994397344)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/49994457256)

Infrastructure validation remains pending.

## 2026-12-17 - L02.1 - Transport abstraction

Status: PASS.

Source: Maintainer-reported local validation and
GitHub repository inspection.

Repository:

- https://github.com/osumionline/websocket-client

Implementation revision:

- `2972fed`

Implemented:

- Public transport interfaces.
- Replaceable transport factory.
- Native WebSocket transport.
- Physical transport state mapping.
- Transport event normalization.
- Outgoing buffer inspection.
- Listener registration and cleanup.
- Deterministic fake transport and factory.
- Simulation of send failures and obsolete callbacks.

The initial implementation required eight explicit
type annotation corrections in the unit test files.

The maintainer confirmed successful continuation
after applying the corrections and local checks.

The repository contains 25 unit test cases:

| Test suite                 | Cases |
| -------------------------- | ----- |
| Package foundation         | 1     |
| Native WebSocket transport | 13    |
| Fake WebSocket transport   | 11    |
| Total                      | 25    |

Exact coverage percentages and execution timings are
not recorded in this entry.

No dependency or package version changes were introduced.

P003 and P004 are complete.

Real network interoperability and client lifecycle
validation remain pending.

## 2026-12-17 - L02.1 - CI execution

Status: FAIL.

Source: GitHub Actions job inspection and checkout logs.

All four websocket-client jobs failed during repository
checkout.

The checkout action attempted to fetch the exact commit
identifier but Git reported that the remote ref could
not be found.

The failure was observed on both Ubuntu and Windows.

Workflow run:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/50001955468)

Dependency installation and application development
checks were not executed.

The checkout failure remains unresolved.

P001 and P002 remain open.

L02.1 local development is complete.

## 2026-12-18 - L02.2 - Connection configuration

Status: PASS.

Source: Maintainer-reported local validation and
GitHub repository inspection.

Repository: websocket-client.

Implementation revision:

- `06c8dbfd3a5cdc201ecc3645ada2dcf3dcb75c7b65de690dbac4ac4c470a26a1`

Implemented:

- Public connection configuration types.
- Static and asynchronous URL provider configuration.
- WebSocket URL and subprotocol validation.
- Replaceable transport factory configuration.
- Connection and closing timeout defaults and validation.
- Defensive configuration normalization.
- Initial WebSocketClientError hierarchy.
- Sanitized configuration errors.

Five dot-notation lint errors were corrected before
successful local execution of `npm run check`.

The runtime contains 40 unit tests, including 15
new configuration test cases.

No dependency or package version changes were introduced.

L02.2 is complete.

Actual connection lifecycle behavior remains pending.

## 2026-12-18 - GitHub Actions checkout diagnosis

Status: RESOLVED.

Source: Maintainer-reported Git diagnostics, repository
inspection and successful GitHub Actions execution.

Both repositories use the SHA-256 Git object format.

Previous checkout executions initialized a repository
without explicitly specifying its object format and
failed to fetch the expected commit identifier.

The maintainer successfully fetched the websocket-client
implementation revision using a repository explicitly
initialized with:

`git init --object-format=sha256`

Relevant unsuccessful workflow runs:

- [websocket-client L02.1](https://github.com/osumionline/websocket-client/actions/runs/50144776471)
- [asyncapi-to-angular L02.1](https://github.com/osumionline/asyncapi-to-angular/actions/runs/50144679063)
- [websocket-client L02.2](https://github.com/osumionline/websocket-client/actions/runs/50239127558)

Both workflows now explicitly set `GIT_DEFAULT_HASH`
to `sha256` during checkout.

A verification step confirms the Git object format
and checked-out commit identifier.

The missing object format configuration is consistent
with the observed failures and successful correction.

## 2026-12-18 - Initial successful CI matrix

Status: PASS.

Source: GitHub Actions job and log inspection.

Revisions:

- websocket-client: `19a131c`
- asyncapi-to-angular: `9954ea3`

Workflow runs:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/50243078302)
- [asyncapi-to-angular](https://github.com/osumionline/asyncapi-to-angular/actions/runs/50243657987)

| Environment               | websocket-client | asyncapi-to-angular |
| ------------------------- | ---------------- | ------------------- |
| Ubuntu / Node.js 24.15.0  | PASS             | PASS                |
| Ubuntu / Node.js 26.15.0  | PASS             | PASS                |
| Windows / Node.js 24.15.0 | PASS             | PASS                |
| Windows / Node.js 26.15.0 | PASS             | PASS                |

All eight jobs completed successfully.

The checkout verification, dependency installation,
formatting, linting, type checking, unit tests, build,
coverage and package content inspection passed.

| Metric             | websocket-client | asyncapi-to-angular |
| ------------------ | ---------------- | ------------------- |
| Test files         | 4                | 2                   |
| Passed tests       | 40               | 11                  |
| Statement coverage | 98.91%           | 100%                |
| Branch coverage    | 96.82%           | 100%                |
| Function coverage  | 100%             | 100%                |
| Line coverage      | 98.90%           | 100%                |
| Package size       | 9.0 kB           | 3.5 kB              |
| Packaged files     | 27               | 9                   |

These results apply only to the functionality
implemented at the validated revisions.

P001 and P002 are complete.

No packages have been published.

## 2026-12-18 - L02.3 - Connection state

Status: PASS.

Source: Maintainer-reported local validation,
GitHub repository inspection and GitHub Actions logs.

Repository: websocket-client.

Implementation revision:

- `1a910cbb59cb645159f7f23c60fd412626ed27590cfb713b02ba5be48c5ca952`

Implemented:

- Public WebSocketClient class.
- Logical connection state types.
- Immutable connection snapshots.
- Framework-independent state subscriptions.
- Immediate delivery of the current snapshot.
- Independent subscriptions and idempotent unsubscription.
- Redundant snapshot suppression.
- Synchronous and asynchronous listener failure isolation.
- Initial reentrant state notification handling.
- Private runtime configuration encapsulation.

The constructor, snapshot access and state subscriptions
do not establish physical connections or evaluate
asynchronous URL providers.

The implementation adds 15 unit tests:

| Test suite              | Cases |
| ----------------------- | ----- |
| Connection state store  | 9     |
| Public WebSocket client | 6     |
| New tests               | 15    |
| Total runtime tests     | 55    |

Workflow run:

- [websocket-client](https://github.com/osumionline/websocket-client/actions/runs/50250748093)

| Environment               | Result |
| ------------------------- | ------ |
| Ubuntu / Node.js 24.15.0  | PASS   |
| Ubuntu / Node.js 26.15.0  | PASS   |
| Windows / Node.js 24.15.0 | PASS   |
| Windows / Node.js 26.15.0 | PASS   |

All four jobs completed successfully.

Repository checkout verification, dependency installation,
formatting, linting, type checking, unit tests, build,
coverage and package content inspection passed.

All four environments produced the same results:

| Metric                | Result  |
| --------------------- | ------- |
| Test files            | 6       |
| Passed tests          | 55      |
| Statement coverage    | 99.23%  |
| Branch coverage       | 97.59%  |
| Function coverage     | 100%    |
| Line coverage         | 99.22%  |
| Package size          | 12.9 kB |
| Unpacked package size | 52.7 kB |
| Packaged files        | 36      |

Both executable implementation files introduced during
L02.3 achieved 100% coverage in all four categories.

No dependency or package version changes were introduced.

L02.3 is complete.

Actual connection establishment, connection timeouts,
lifecycle transitions and generation isolation remain
pending.

No packages have been published.

## 2026-12-18 - L02.4 - Connection establishment

Status: PASS.

Source: Maintainer-reported local validation,
GitHub repository inspection and GitHub Actions logs.

Repository: websocket-client.

Implementation revisions:

- L02.4.A:
  `a88793cfd50aaeb0c2cef91aa58ebf6d0363c55e6f80dba72078b8ce07f48002`
- L02.4.B:
  `2c79c69be50b811e1c56edda10eee41a6c3777423944b3f5f03b6bdb02361f12`
- L02.4.C:
  `2c7b16f39c0e9488d7803d220ac51cd9ce30e2a2646da0d3073a33d350eb6a71`

Implemented:

- Internal connection attempt abstraction.
- Shared connection establishment timeout.
- Abort-aware asynchronous URL resolution.
- Public connect() method.
- Concurrent connection attempt reuse.
- Transport factory integration.
- Connection establishment state transitions.
- Connection metadata updates.
- Initial connection generation isolation.
- Best-effort transport cleanup.
- Reentrant connection establishment regression coverage.
- Sanitized connection establishment errors.

The implementation adds 35 unit tests:

| Sub-block | New tests | Total tests |
| --------- | --------- | ----------- |
| L02.4.A   | 15        | 70          |
| L02.4.B   | 10        | 80          |
| L02.4.C   | 10        | 90          |

Workflow runs:

- [L02.4.A](https://github.com/osumionline/websocket-client/actions/runs/50262751706)
- [L02.4.B](https://github.com/osumionline/websocket-client/actions/runs/50264700272)
- [L02.4.C](https://github.com/osumionline/websocket-client/actions/runs/50304483310)

All three workflow runs completed successfully
in all four configured environments.

Final cross-platform validation:

| Environment               | Result |
| ------------------------- | ------ |
| Ubuntu / Node.js 24.15.0  | PASS   |
| Ubuntu / Node.js 26.15.0  | PASS   |
| Windows / Node.js 24.15.0 | PASS   |
| Windows / Node.js 26.15.0 | PASS   |

Repository checkout, dependency installation,
formatting, linting, type checking, unit tests,
build, coverage and package inspection passed.

Coverage evolution:

| Metric             | L02.4.A | L02.4.B | L02.4.C |
| ------------------ | ------- | ------- | ------- |
| Test files         | 8       | 9       | 10      |
| Passed tests       | 70      | 80      | 90      |
| Statement coverage | 99.40%  | 95.27%  | 97.65%  |
| Branch coverage    | 97.97%  | 92.08%  | 95.03%  |
| Function coverage  | 100%    | 100%    | 100%    |
| Line coverage      | 99.40%  | 95.25%  | 97.64%  |

Final package inspection:

| Metric                | Result  |
| --------------------- | ------- |
| Package size          | 19.2 kB |
| Unpacked package size | 81.8 kB |
| Packaged files        | 42      |

All four final CI jobs produced identical test totals
and coverage results.

No dependency or package version changes were introduced.

L02.4 is complete.

Explicit disconnection, reconnection, disposal and
comprehensive lifecycle resource cleanup remain pending.

Real WebSocket server interoperability has not yet
been validated.

No packages have been published.

## 2026-12-18 - L02.5 - Explicit lifecycle operations

Repository: `osumionline/websocket-client`.

Implementation commits:

- L02.5.A: `2faa8413c4ed80bd219728e16d3ae9e9b6d5f29f3b1d7e29d2483e1dc0cf3c06`.
- L02.5.B: `aeee30a5a15a60097f04e9502f337919a96372ee42a0edfc65511351aeb17936`.
- L02.5.C: `9460b4fb5877b2a65e0eff17c1894d6c6d1b96f0da519b270042b37e67195cba`.
- L02.5.D: `37f586d090071f2e459d6a80c04d47cc514a71339bdedd75a47660f74c65e158`.

GitHub Actions workflow runs:

- [L02.5.A](https://github.com/osumionline/websocket-client/actions/runs/50312207920).
- [L02.5.B](https://github.com/osumionline/websocket-client/actions/runs/50334968017).
- [L02.5.C](https://github.com/osumionline/websocket-client/actions/runs/50359377796).
- [L02.5.D](https://github.com/osumionline/websocket-client/actions/runs/50361089906).

All four workflow runs completed successfully in all
four configured environments.

Final cross-platform validation:

| Environment               | Result |
| ------------------------- | ------ |
| Ubuntu / Node.js 24.15.0  | PASS   |
| Ubuntu / Node.js 26.15.0  | PASS   |
| Windows / Node.js 24.15.0 | PASS   |
| Windows / Node.js 26.15.0 | PASS   |

Repository checkout, dependency installation,
formatting, linting, type checking, unit tests,
build, coverage and package inspection passed.

Coverage evolution:

| Metric             | L02.5.A | L02.5.B | L02.5.C | L02.5.D |
| ------------------ | ------- | ------- | ------- | ------- |
| Test files         | 11      | 12      | 13      | 14      |
| Passed tests       | 102     | 114     | 128     | 140     |
| Statement coverage | 97.54%  | 97.54%  | 97.75%  | 99%     |
| Branch coverage    | 94.82%  | 95.16%  | 95.65%  | 97.82%  |
| Function coverage  | 100%    | 100%    | 100%    | 100%    |
| Line coverage      | 97.53%  | 97.52%  | 97.74%  | 98.99%  |

Fifty unit tests were added during L02.5.

Final runtime component coverage:

| Component                 | Statements | Branches | Functions | Lines  |
| ------------------------- | ---------- | -------- | --------- | ------ |
| websocket-client.ts       | 98.39%     | 97.16%   | 100%      | 98.39% |
| close-transport.ts        | 100%       | 100%     | 100%      | 100%   |
| connection-state-store.ts | 100%       | 100%     | 100%      | 100%   |

Final package inspection:

| Metric                | Result   |
| --------------------- | -------- |
| Package size          | 23.9 kB  |
| Unpacked package size | 112.8 kB |
| Packaged files        | 48       |

All four final CI jobs produced identical test totals
and coverage results.

L02.5.D introduces regression tests without modifying
production runtime code.

No dependency or package version changes were introduced.

No generator implementation changes were required.

L02.5 is complete.

Comprehensive generation isolation, reentrancy and resource
cleanup validation remain subject to L02.6 and L02.7.

Real WebSocket server interoperability has not yet
been validated.

No packages have been published.

## 2026-12-18 - L02.6 - Lifecycle hardening

Repository: `osumionline/websocket-client`.

Implementation commits:

- L02.6.A: `5d9d653910a2450f360222454b47b1800a329d9be9e4127020d1a89e10043b5a`.
- L02.6.B: `69736a7e8f71ca7c8a1b390a3763f3bddf7cb4955a0e5b597208ce9627b29736`.
- L02.6.C: `e34a3a120401b3499593441466e627dd3d2d395b9bb131da92db707ced549832`.
- L02.6.D: `02445f9cddcb0424ed163f9027bdb76bc5d8ffbf87a00cd3e1926281acb855ab`.
- L02.6.D type import correction: `e55f983f1bac4102cde42a2199507460243dafb27d70296c593b871abfe9525d`.

GitHub Actions workflow runs:

- [L02.6.A](https://github.com/osumionline/websocket-client/actions/runs/50366161764).
- [L02.6.B](https://github.com/osumionline/websocket-client/actions/runs/50369195568).
- [L02.6.C](https://github.com/osumionline/websocket-client/actions/runs/50381615202).
- [L02.6.D initial run](https://github.com/osumionline/websocket-client/actions/runs/50386776942).
- [L02.6.D corrected run](https://github.com/osumionline/websocket-client/actions/runs/50387503531).

The initial L02.6.D workflow failed linting in all four
configured environments because a type-only test import
was declared as a regular import.

Repository checkout succeeded.

The issue was corrected without modifying production code.

All four implementation sub-blocks subsequently had
successful workflow validation in all configured environments.

Final cross-platform validation:

| Environment               | Result |
| ------------------------- | ------ |
| Ubuntu / Node.js 24.15.0  | PASS   |
| Ubuntu / Node.js 26.15.0  | PASS   |
| Windows / Node.js 24.15.0 | PASS   |
| Windows / Node.js 26.15.0 | PASS   |

Repository checkout, dependency installation,
formatting, linting, type checking, unit tests,
build, coverage and package inspection passed.

Coverage evolution:

| Metric             | L02.6.A | L02.6.B | L02.6.C | L02.6.D |
| ------------------ | ------- | ------- | ------- | ------- |
| Test files         | 15      | 16      | 16      | 17      |
| Passed tests       | 146     | 151     | 158     | 164     |
| Statement coverage | 99.03%  | 99.04%  | 98.63%  | 98.63%  |
| Branch coverage    | 97.90%  | 97.91%  | 97.08%  | 97.09%  |
| Function coverage  | 100%    | 100%    | 100%    | 100%    |
| Line coverage      | 99.03%  | 99.03%  | 98.62%  | 98.63%  |

Twenty-four unit tests were added during L02.6.

Final runtime component coverage:

| Component                 | Statements | Branches | Functions | Lines  |
| ------------------------- | ---------- | -------- | --------- | ------ |
| websocket-client.ts       | 98.53%     | 97.41%   | 100%      | 98.52% |
| connection-attempt.ts     | 100%       | 100%     | 100%      | 100%   |
| connection-state-store.ts | 100%       | 100%     | 100%      | 100%   |
| close-transport.ts        | 100%       | 100%     | 100%      | 100%   |
| resolve-connection-url.ts | 93.75%     | 81.81%   | 100%      | 93.75% |

Final package inspection:

| Metric                | Result   |
| --------------------- | -------- |
| Package size          | 25.0 kB  |
| Unpacked package size | 119.2 kB |
| Packaged files        | 48       |

All four final CI jobs produced identical test totals
and coverage results.

L02.6 validates establishment reentrancy, lifecycle generation
isolation, URL resolution callback detachment, subscription
resource cleanup and independent provider cancellation signals.

Temporary Node.js diagnostics investigated reference retention
using WeakRef and explicit garbage collection.

These diagnostics are exploratory and do not establish
deterministic garbage collection guarantees.

No dependency or package version changes were introduced.

No generator implementation changes were required.

L02.6 is complete.

Final L02 regression validation and documentation
remain subject to L02.7.

Real WebSocket server interoperability has not yet
been validated.

No packages have been published.

## 2026-12-18 - L02.7 - Final runtime lifecycle validation

Status: PASS.

Repository: `osumionline/websocket-client`.

Source: Maintainer local validation and independently inspected GitHub Actions logs.

Runtime revision:
`8c74876e8cc39eea64b352afaf72402c56f2cefe8f0271a9d79b329380444677`.

CI: [50394047141](https://github.com/osumionline/websocket-client/actions/runs/50394047141).

All four configured Ubuntu and Windows jobs with Node.js
24.15.0 and 26.15.0 passed the development checks, coverage,
package inspection and installed package consumer check.

| Metric                | Result                  |
| --------------------- | ----------------------- |
| Unit tests            | 164 passed              |
| Test files            | 17 passed               |
| Statement coverage    | 98.63%                  |
| Branch coverage       | 97.09%                  |
| Function coverage     | 100%                    |
| Line coverage         | 98.63%                  |
| Package size          | 25.1 kB                 |
| Unpacked package size | 119.2 kB                |
| Packaged files        | 48                      |
| Installed consumer    | Passed in all four jobs |

The installed consumer check uses a local tarball and
strict TypeScript compilation, followed by execution
of the public API lifecycle.

The initial local package check required adaptation to
the keyed JSON output of npm 12. The corrected script
accepts both array-based and keyed npm pack output.

The final regression review confirms the implemented L02
transition, concurrency, closing and cleanup semantics.

P005, P006 and P007 are complete. P008 remains in progress
for request-related error behavior during L03.

L02 is complete. No production dependencies or package
version changes were introduced.

Real WebSocket interoperability, Angular consumers,
STOMP integration and performance measurements remain
pending. Neither package has been published.

## 2026-12-19 - L03.1 - Request correlation foundations

Status: PASS for implemented foundations.

Repository: `osumionline/websocket-client`.

Source: Maintainer-reported local validation, reviewed source
revisions and GitHub Actions results.

L03.1.A implements secure correlation identifier allocation.

Revision:
`f33b2641acc6f73dea5d169a8107fd0cc31367a0d04ca0d4a3d57ad9dcf6019a`.

CI: [50464671232](https://github.com/osumionline/websocket-client/actions/runs/50464671232).

Result: 175 tests across 18 files.

L03.1.B implements the pending request registry.

An initial CI run ([50468332170](https://github.com/osumionline/websocket-client/actions/runs/50468332170))
failed the ESLint optional chaining rule. The corrected
implementation passed the matrix.

Corrected revision:
`f5072151e53325c1c449dca0bab9c555debaf3d4fd816e7099897e2283beda3b`.

CI: [50469128074](https://github.com/osumionline/websocket-client/actions/runs/50469128074).

Result: 186 tests across 19 files.

L03.1.C implements request configuration and internal integration.

Revision:
`d25e37a4c297982a037dc2e32fd0adb867b84e012dbe1ddfe74bfad5ecbb8637`.

CI: [50472062035](https://github.com/osumionline/websocket-client/actions/runs/50472062035).

All four configured Ubuntu and Windows jobs with Node.js
24.15.0 and 26.15.0 passed development checks, coverage,
package inspection and installed package validation.

| Metric                | Result                  |
| --------------------- | ----------------------- |
| Unit tests            | 193 passed              |
| Test files            | 20 passed               |
| Statement coverage    | 98.81%                  |
| Branch coverage       | 97.14%                  |
| Function coverage     | 100%                    |
| Line coverage         | 98.80%                  |
| Package size          | 30.7 kB                 |
| Unpacked package size | 143.6 kB                |
| Packaged files        | 54                      |
| Installed consumer    | Passed in all four jobs |

Review of L03.1.C found that the installed consumer's disposal
state assertion had been replaced instead of preserved alongside
the new generator inactivity assertion. Both assertions were
restored in the L03.1.D runtime revision
`e5730e9861e1d7e218fc46c4e85b834c6146fade19c1f3b1c3f7e42a1ab42e74`.
The results above refer to L03.1.C, not to the subsequent
correction.

The first documentation consolidation runs failed Prettier
format validation for continuity.md and pending.md:

- Runtime: [50481335384](https://github.com/osumionline/websocket-client/actions/runs/50481335384).
- Generator: [50481408244](https://github.com/osumionline/asyncapi-to-angular/actions/runs/50481408244).

These failures occurred before unit tests and were not
functional test failures. Formatting was corrected in the
runtime revision `1e109401eb6d45d4a783afb22c6e0064fbdf88559a454f508f22dd9a9f1d15f3`
and generator revision `5e95a69b4586ba7362d5dcba6152e160774a9730cde8f9eb0787d2bc23824112`.
The corrected generator CI matrix passed
([50482828037](https://github.com/osumionline/asyncapi-to-angular/actions/runs/50482828037)).
The runtime passed its subsequent L03.2.A matrix.

P009 is complete. P008, P010 and P011 still require
subsequent request behavior implementation.

No production dependencies, new request methods or version
changes were introduced. Actual request transmission and
settlement remain pending.

L03.1.D consolidates documentation and introduces the mandatory
JSDoc convention, with a final review tracked as P067.

## 2026-12-19 - L03.2.A - Request errors and delivery states

Status: PASS.

Repository: `osumionline/websocket-client`.

Source: Maintainer-reported local validation, reviewed source
revision and GitHub Actions results.

Revision:
`55f19d0bb7d8f7b3e23f1076ac6ba3fbf8498ea5a44e88698ae26ac27863765b`.

CI: [50482771396](https://github.com/osumionline/websocket-client/actions/runs/50482771396).

All four configured CI jobs passed development checks,
coverage, package inspection and installed package validation.

Results: 200 tests across 21 files; 98.82% statement,
97.14% branch, 100% function and 98.81% line coverage.
Package size 31.9 kB; unpacked size 149.2 kB; 57 packaged files.

The initial local installed consumer required adding the
missing RequestDeliveryState type import. The corrected
consumer passed. Request errors are implemented as a public
type and class foundation, not yet as real request failures.

## 2026-12-19 - L03.2.B - Request deadlines and cancellation

Status: PASS for implemented foundations.

Repository: `osumionline/websocket-client`.

Source: Maintainer-reported local validation, independently
reviewed source revision and GitHub Actions results.

Revision:
`5ad00907e666b135f24a39ab5a34721f408c7b51e7395f5438e361d8b2759210`.

CI: [50492085364](https://github.com/osumionline/websocket-client/actions/runs/50492085364).

All four configured Ubuntu and Windows jobs with Node.js
24.15.0 and 26.15.0 passed development checks, coverage,
package inspection and installed package validation.

Results recorded in the successful Windows Node.js 24 job:

- Unit tests: 213 passed across 22 files.
- Statement coverage: 98.55%.
- Branch coverage: 96.36%.
- Function coverage: 100%.
- Line coverage: 98.54%.
- Package size: 35.4 kB; unpacked size: 163.3 kB.
- Packaged files: 60.
- Installed consumer: passed in all four jobs.

The implementation adds the validated default request timeout
and internal RequestLifetime primitive. Eleven dedicated lifetime
tests and two additional configuration tests validate the new code.

The primitive does not execute requests, classify actual transport
send attempts or settle their promises. Real request integration,
browser validation and the remaining L03.2 acceptance checks
are pending. No new runtime dependencies or version changes
were introduced.

Next: L03.2.C, unified request settlement and resource cleanup.

## 2026-12-19 - L03.2.A/B - Documentation consolidation CI

Status: PASS.

The shared documentation and runtime architecture consolidation
commits were reviewed and both configured CI matrices passed.

- Runtime revision: `0b469cb434bf9cc7aaf6bbdebf100d7ab9edde9206f25a99cbb865ef1cb40951`.
- Runtime CI: [50494305483](https://github.com/osumionline/websocket-client/actions/runs/50494305483).
- Generator revision: `9f5c871c4c2d9a6b16a47fdfec76bcdc6850aef469951f1c2160719894ff0940`.
- Generator CI: [50494423603](https://github.com/osumionline/asyncapi-to-angular/actions/runs/50494423603).

The runtime had 213 passing tests across 22 files. The generator
had 11 passing tests across two files. No production changes
were introduced by the documentation commits.

## 2026-12-19 - L03.2.C - Unified settlement

Status: PASS for implemented internal functionality.

Repository: `osumionline/websocket-client`.

Source: Maintainer-reported local validation, independently
reviewed source revision and GitHub Actions results.

Revision:
`6af3816f7f1df1ad792165c43cf3ad1263737bb6a15ca98bdb6229235b8abc4e`.

CI: [50500810742](https://github.com/osumionline/websocket-client/actions/runs/50500810742).

All four configured Ubuntu and Windows jobs with Node.js
24.15.0 and 26.15.0 passed development checks, coverage,
package inspection and installed package validation.

Results recorded in the successful Windows Node.js 24 job:

- Unit tests: 227 passed across 23 files.
- Statement coverage: 98.25%.
- Branch coverage: 95.84%.
- Function coverage: 100%.
- Line coverage: 98.24%.
- Package size: 42.9 kB; unpacked size: 198.2 kB.
- Packaged files: 63.
- Installed consumer: passed in all four jobs.

PendingRequestManager combines the registry with RequestLifetime
and delivery-aware errors. Fourteen dedicated tests validate
immutable handle identity, unique settlement, synchronous
interruption, count publication, delivery boundaries, capacity
and generation-specific or complete rejection.

A single manager is constructed per client, reusing the state
store. Actual request execution, transport send operations and
public lifecycle rejection integration remain pending.

## 2026-12-19 - L03.2.D.1 - Joint regression validation

Status: PASS.

Repository: `osumionline/websocket-client`.

Source: Maintainer-reported local validation, independently
reviewed source revision and GitHub Actions job logs.

Revision:
`232905f02a0114e5be5918f401370bb6df5a831cfe5bca4c8613a49bcfa45c57`.

CI: [50508965537](https://github.com/osumionline/websocket-client/actions/runs/50508965537).

All four jobs passed development checks, coverage, package
inspection and installed package validation:

- Ubuntu, Node.js 24.15.0: PASS.
- Ubuntu, Node.js 26.15.0: PASS.
- Windows, Node.js 24.15.0: PASS.
- Windows, Node.js 26.15.0: PASS.

All four job logs report identical test, coverage and package
results:

- Unit tests: 233 passed across 24 files.
- Statement coverage: 98.12%.
- Branch coverage: 95.65%.
- Function coverage: 100%.
- Line coverage: 98.11%.
- Package size: 43.2 kB; unpacked size: 200.5 kB.
- Packaged files: 63.
- Installed consumer: passed in all four jobs.

Review of L03.2.C reproduced a timer scheduled after reentrant
cancellation during an injected internal clock reading.
L03.2.D.1 corrects this by evaluating scheduling with one
monotonic reading and rechecking completion and cancellation.

Two new lifetime tests and four combined request regression
tests validate the changes. The regression suite checks
reentrant cancellation, response settlement followed by a send
failure, reentrant count notification and 32 mixed settlement
cycles (96 internal requests).

The repeated cycles demonstrate deterministic recovery of the
registry capacity and release of request timers. They do not
establish a performance baseline or prove absence of memory leaks.

L03.2.A-D.1 add 40 unit tests in total. L03.2.D.2 consolidates
the documentation. L03.2 is complete for its internal
foundations; P008, P010 and P011 remain in progress pending
actual request execution, transport and lifecycle integration.

No new production dependencies, package version changes or
public request execution methods were introduced.

Next at that revision: L03.3.A, request execution contract and pre-send checks.

## 2026-12-19 to 2026-12-20 - L03.3.A - Outgoing request preparation

Status: PASS after the documented Node.js 24 test correction.

Repository: `osumionline/websocket-client`.

Source: Maintainer-reported local validation, reviewed source
revisions and GitHub Actions job logs.

The initial request options revision
`0e2f2fe44bb94ab68a4c3d0e5c6ffcbe95edb6723750330c934356c457ee291f`
had two successful Node.js 26 jobs and two failing Node.js 24 jobs
in [50514003797](https://github.com/osumionline/websocket-client/actions/runs/50514003797).
The assertion assumed transparent AbortSignal proxies were always
invalid. The correction tests a revoked proxy instead and preserves
the runtime validation policy. All four jobs passed the corrected
revision.

For the following successful checkpoints all four configured CI
jobs passed. Coverage and package sizes recorded below are from
the reviewed job logs, not cross-platform performance measurements.

### L03.3.A.1 - Individual request options (corrected Node.js 24 test)

Revision: `3eaf75dcabfa8812c8b7eae0e69f2610818eb700a3b2c09e88f86139014a3b40`.

CI: [50514963105](https://github.com/osumionline/websocket-client/actions/runs/50514963105).

- CI: four jobs passed.
- Unit tests: 245 passed across 25 files.
- Coverage: statements 98.19%, branches 95.83%, functions 100%, lines 98.17%.
- Package: 72 files; 46.1 kB packed; 212.9 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.2 - Outgoing message and buffer limits

Revision: `56657ae5b1aedca6cde770178bd13dea75af8d9e8ecd0c14d042b179ee8d20ad`.

CI: [50519263507](https://github.com/osumionline/websocket-client/actions/runs/50519263507).

- CI: four jobs passed.
- Unit tests: 260 passed across 26 files.
- Coverage: statements 98.26%, branches 96.09%, functions 100%, lines 98.25%.
- Package: 75 files; 49.2 kB packed; 226.0 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.3.1 - Typed request and validation contracts

Revision: `5f751d9d5c139480ff0ee4b079405dff2442edab3f0b367eba89d1774c9f2524`.

CI: [50521501105](https://github.com/osumionline/websocket-client/actions/runs/50521501105).

- CI: four jobs passed.
- Unit tests: 266 passed across 27 files.
- Coverage: statements 98.26%, branches 96.09%, functions 100%, lines 98.25%.
- Package: 84 files; 51.7 kB packed; 235.2 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.3.2 - Immutable application contract registry

Revision: `baecb019b9df4ea66ff5047200adf4316626060f9629fd7555e53e84ce4d0981`.

CI: [50530830010](https://github.com/osumionline/websocket-client/actions/runs/50530830010).

- CI: four jobs passed.
- Unit tests: 284 passed across 28 files.
- Coverage: statements 98.49%, branches 96.57%, functions 100%, lines 98.48%.
- Package: 90 files; 59.6 kB packed; 273.3 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.3.3 - Registered descriptor and parameter validation

Revision: `057326bd5b3100ff2bb5cd27f12c4d916bf5d0c5c927fdbd42eb090c2626b0c0`.

CI: [50533041174](https://github.com/osumionline/websocket-client/actions/runs/50533041174).

- CI: four jobs passed.
- Unit tests: 303 passed across 30 files.
- Coverage: statements 98.54%, branches 96.79%, functions 100%, lines 98.53%.
- Package: 96 files; 62.7 kB packed; 286.3 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.4.1 - Immutable bounded JSON parameters

Revision: `0a8e8bfaf306c36c741211d1799e11589fa7abe2414ac892a969c33b51f084a5`.

CI: [50603317372](https://github.com/osumionline/websocket-client/actions/runs/50603317372).

- CI: four jobs passed.
- Unit tests: 320 passed across 31 files.
- Coverage: statements 98.45%, branches 96.62%, functions 100%, lines 98.44%.
- Package: 102 files; 68.3 kB packed; 310.6 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.4.2 - Osumi request envelope and encoding

Revision: `902c9d175a2e16f4476385e9f1ca52a16630eb345220f15ed1d9f0cde637d312`.

CI: [50605348252](https://github.com/osumionline/websocket-client/actions/runs/50605348252).

- CI: four jobs passed.
- Unit tests: 333 passed across 33 files.
- Coverage: statements 98.33%, branches 96.57%, functions 100%, lines 98.32%.
- Package: 111 files; 72.9 kB packed; 332.8 kB unpacked.
- Installed package consumer: passed.

### L03.3.A.5 - Interruptible outgoing preparation

Revision: `b7a5c5e238ebf3fef9209a5c039618e5579c67874f3c99ca80ba6c18f8cb4a93`.

CI: [50611462554](https://github.com/osumionline/websocket-client/actions/runs/50611462554).

- CI: four jobs passed.
- Unit tests: 349 passed across 34 files.
- Coverage: statements 98.29%, branches 96.46%, functions 100%, lines 98.28%.
- Package: 114 files; 77.0 kB packed; 352.9 kB unpacked.
- Installed package consumer: passed.

L03.3.A adds 116 unit tests since the final L03.2.D.1 revision.
The last revision validates interruptible preparation across
option normalization, descriptor lookup, caller data snapshot,
validator execution, UUID generation and message encoding.
No request is sent or registered during preparation.

The final L03.2 documentation commit of asyncapi-to-angular
`897749461d8079ca43b88ca59cd05be44bcbdc0c7644992b4244b09c50e1f77e`
passed all four jobs in
[50510709263](https://github.com/osumionline/asyncapi-to-angular/actions/runs/50510709263).
No generator implementation changes were required for L03.3.A.

L03.3.A documentation consolidation records the completed
preparation stage. P008, P010 and P011 remain in progress.
P012, P014 and P015 remain open for incoming processing.
No public request execution method, actual send, response
matching, real browser integration or publication is claimed.

Next: L03.3.B, actual request execution and transport integration.

## Pending validation

- Real WebSocket transport and lifecycle tests.
- Request correlation and event distribution tests.
- Strict JSON processing.
- AsyncAPI contract compatibility.
- Standalone validator generation.
- Real Angular 21 and Angular 22 consumers.
- Real Osumi Framework plugin-websocket integration.
- STOMP runtime and generator validation.
- Real Apache ActiveMQ Artemis integration.
- Adversarial testing.
- Performance measurements.
- Final npm package validation.
- Post-publication smoke tests.

No functional or performance results are claimed for features
that have not been implemented.

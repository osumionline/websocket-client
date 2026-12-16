# @osumi/websocket-client

A lightweight, typed WebSocket client with request correlation, runtime
validation and optional RxJS integration.

## Development status

This package is currently under initial development and is not ready for
production use.

## Planned features

- Native WebSocket transport.
- Typed request-response communication.
- Request correlation, cancellation and timeouts.
- Event subscriptions.
- Runtime message validation.
- Configurable reconnection.
- Optional RxJS integration.
- Osumi Framework compatibility.
- STOMP over WebSocket support.
- Integration with `@osumi/asyncapi-to-angular`.

## Development requirements

- Node.js 24 or later.
- npm 12.
- Node.js 26 is the primary development environment.

## Development

Install dependencies:

```bash
npm ci
```

Run the development checks:

```bash
npm run check
```

Run unit tests:

```bash
npm test
```

Generate a coverage report:

```bash
npm run test:coverage
```

Build the package:

```bash
npm run build
```

## License

MIT.

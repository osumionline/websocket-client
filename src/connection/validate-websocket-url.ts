import { WebSocketConfigurationError } from '../errors/websocket-configuration-error.js';

export default function validateWebSocketUrl(value: unknown): string {
  if (typeof value !== 'string' || !/^wss?:\/\//iu.test(value)) {
    throw new WebSocketConfigurationError('url', 'Expected an absolute ws:// or wss:// URL.');
  }

  if (value.includes('#') || value.includes('\\') || /\s/u.test(value)) {
    throw new WebSocketConfigurationError(
      'url',
      'WebSocket URLs must not contain fragments, backslashes or whitespace.',
    );
  }

  for (let index: number = 0; index < value.length; index += 1) {
    const characterCode: number = value.charCodeAt(index);

    if (characterCode <= 32 || characterCode === 127) {
      throw new WebSocketConfigurationError(
        'url',
        'WebSocket URLs must not contain control characters.',
      );
    }
  }

  const authority: string = value.slice(value.indexOf('://') + 3).split(/[/?]/u, 1)[0] ?? '';

  if (authority.length === 0 || authority.includes('@')) {
    throw new WebSocketConfigurationError(
      'url',
      'WebSocket URLs require a hostname and must not contain embedded credentials.',
    );
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(value);
  } catch {
    throw new WebSocketConfigurationError('url', 'Invalid WebSocket URL.');
  }

  if (
    parsedUrl.hostname.length === 0 ||
    parsedUrl.username.length > 0 ||
    parsedUrl.password.length > 0
  ) {
    throw new WebSocketConfigurationError('url', 'Invalid WebSocket URL authority.');
  }

  return value;
}

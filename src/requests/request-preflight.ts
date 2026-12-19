import type ContractRegistry from '../contracts/contract-registry.js';
import type { RegisteredRequestDescriptor } from '../contracts/registered-contract.js';
import { WebSocketRequestError } from '../errors/websocket-request-error.js';
import isMessageValid from '../validation/is-message-valid.js';

/**
 * Checks the outer object shape required for Osumi JSON request parameters.
 *
 * @param value - Unvalidated request parameters.
 * @returns Whether the value is a non-array object.
 */
function isParameterObject(value: unknown): boolean {
  try {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

/**
 * Resolves an operation without trusting metadata from a candidate descriptor.
 *
 * @param registry - Fixed contract registry, if configured.
 * @param descriptor - Candidate request descriptor.
 * @returns The registered immutable operation.
 * @throws WebSocketRequestError if the operation is not registered.
 */
export function resolveRequestDescriptor(
  registry: ContractRegistry | undefined,
  descriptor: unknown,
): RegisteredRequestDescriptor {
  const request: RegisteredRequestDescriptor | undefined = registry?.getRequest(descriptor);

  if (request === undefined) {
    throw new WebSocketRequestError(
      'UNREGISTERED_REQUEST_DESCRIPTOR',
      'Request descriptor is not registered for this client.',
      'not-sent',
    );
  }

  return request;
}

/**
 * Validates application parameters against the registered request contract.
 *
 * @param request - Previously resolved immutable operation.
 * @param parameters - Unvalidated application parameters.
 * @throws WebSocketRequestError if the parameters are not accepted.
 */
export function validateRequestParameters(
  request: RegisteredRequestDescriptor,
  parameters: unknown,
): void {
  if (
    !isParameterObject(parameters) ||
    !isMessageValid(request.request.validateParameters, parameters)
  ) {
    throw new WebSocketRequestError(
      'SCHEMA_VALIDATION_FAILED',
      'Request parameters failed contract validation.',
      'not-sent',
    );
  }
}

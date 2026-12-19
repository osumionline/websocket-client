import type { RequestDescriptor } from './request-descriptor.js';

/**
 * Identifies an application contract and its supported request operations.
 */
export default interface ContractDescriptor {
  /**
   * Stable contract identity.
   */
  readonly id: string;

  /**
   * Application contract version.
   */
  readonly version: string;

  /**
   * Communication profile used by this contract.
   */
  readonly profile: 'osumi-json';

  /**
   * Request operations supported by this contract.
   *
   * Concrete operation types are preserved by their individual descriptors.
   */
  readonly requests: readonly RequestDescriptor<object, unknown>[];
}

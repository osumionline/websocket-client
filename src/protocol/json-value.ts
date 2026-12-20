/**
 * A value representable in the supported JSON data model.
 */
export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * An immutable JSON object.
 */
export type JsonObject = Readonly<Record<string, JsonValue>>;

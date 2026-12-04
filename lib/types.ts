/**
 * Use this type to represent a property that can either be a link to another object (represented
 * as a string) or an embedded object itself (represented as a generic type T). This is useful for
 * handling cases where an API might return either a reference to another resource or the full
 * resource data.
 */
export type LinkTo<T> = string | T;

/**
 * Use this type to represent a property that can either be an array of links to other objects
 * (represented as an array of strings) or an array of embedded objects (represented as a generic
 * type T). This is useful for handling cases where an API might return either references to
 * multiple resources or the full resource data.
 */
export type LinkToArray<T> = string[] | T[];

/**
 * Check whether a value is an array of strings. And undefined or null `value` returns false.
 *
 * @param value - Value to check if it is an array of strings
 * @returns True if the value is an array of strings, false otherwise.
 */
export function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/**
 * Check whether a value is a path with one or more nonempty segments and a trailing slash.
 *
 * @param value - Object property to check
 * @returns True if the property is a supported link
 */
export function isPath<T>(value: LinkTo<T>): value is string {
  return (
    typeof value === "string" &&
    /^\/(?:[^/\\\s?#]+\/)+$/.test(value) &&
    !/%(?![\da-f]{2})/i.test(value)
  );
}

/**
 * Type guard to check if a LinkTo<T> value is an array of links (strings) rather than an array of
 * embedded objects (T). This is useful for properties that can be arrays of either links or
 * embedded objects.
 *
 * @param value - Object property to check if it's an array of links (string)
 * @returns True if the property is an array of links (strings)
 */
export function isPathArray<T>(
  value: LinkTo<T>[] | undefined | null
): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => isPath(item))
  );
}

/**
 * Type guard to check if a LinkTo<T> value is an embedded object (T) rather than a string (i.e., a
 * link).
 *
 * @param value - Object property to check if it is an embedded object (T)
 * @returns True if the property is an embedded object (T), false if it is a link (string).
 */
export function isEmbedded<T>(value: LinkTo<T>): value is T {
  return typeof value === "object" && !Array.isArray(value) && value !== null;
}

/**
 * Type guard to check if a LinkTo<T> value is an array of embedded objects (T) rather than an array of
 * links (strings). This is useful for properties that can be arrays of either links or embedded objects.
 *
 * @param value - Object property to check if it's an array of embedded objects (T)
 * @returns True if the property is an array of embedded objects (T)
 */
export function isEmbeddedArray<T>(
  value: LinkTo<T>[] | undefined | null
): value is T[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => isEmbedded(item))
  );
}

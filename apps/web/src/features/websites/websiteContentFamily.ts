/**
 * Website content is a union of café content (versions 1–3) and the newer
 * personal/shared families. Only the newer families carry a `schema` marker.
 */
export type CafeFamilyContent<T> = Exclude<T, { schema: unknown }>;

export function isCafeFamilyContent<T extends object>(content: T): content is CafeFamilyContent<T> {
  return !("schema" in content);
}

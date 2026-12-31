// 상속 속성·접근자·숨은 필드를 근거로 읽지 않는다. 입력 객체의 참조를 진단으로 내보내지 않는다.
export type Row = Record<string, unknown>;
export function record(input: unknown, limit = 32): Row | null {
  if (!input || typeof input !== "object") return null;
  try {
    const proto = Object.getPrototypeOf(input);
    if (proto !== Object.prototype && proto !== null) return null;
    const keys = Reflect.ownKeys(input);
    if (keys.length > limit) return null;
    const copy: Row = Object.create(null);
    for (const key of keys) {
      if (typeof key !== "string") return null;
      const d = Object.getOwnPropertyDescriptor(input, key);
      if (!d?.enumerable || !Object.hasOwn(d, "value")) return null;
      copy[key] = d.value;
    }
    return copy;
  } catch {
    return null;
  }
}

export function data(value: unknown): Row {
  return record(value) ?? Object.create(null);
}

export function matches(value: unknown, expected: Row) {
  const raw = record(value);
  return raw !== null && Object.keys(raw).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, expectedValue]) => Object.hasOwn(raw, key) && raw[key] === expectedValue);
}

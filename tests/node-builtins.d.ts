declare module 'node:assert/strict' {
  const assert: {
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    ok(value: unknown, message?: string): asserts value;
    throws(fn: () => unknown, validator?: (err: unknown) => boolean): void;
    rejects(fn: () => Promise<unknown>, validator?: (err: unknown) => boolean): Promise<void>;
  };
  export default assert;
}

declare module 'node:module' {
  export function register(specifier: string | URL, parentURL?: string | URL): void;
}

declare module 'node:test' {
  export default function test(
    name: string,
    fn: () => void | Promise<void>
  ): void;
}

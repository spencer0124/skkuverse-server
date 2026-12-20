export type PublicOf<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : T[K];
};

export function asReal<T>(fake: PublicOf<T>): T {
  return fake as T;
}

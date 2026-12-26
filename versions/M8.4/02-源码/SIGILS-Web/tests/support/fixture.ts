/** Fail at the lookup rather than silently skipping an assertion on missing data. */
export function fixtureAt<T extends object, K extends keyof T>(values: T, key: K): T[K] {
  const value = values[key];
  if (!Object.prototype.hasOwnProperty.call(values, key) || value === undefined)
    throw new Error('Missing test fixture entry: ' + String(key));
  return value;
}

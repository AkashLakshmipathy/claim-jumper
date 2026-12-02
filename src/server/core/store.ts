/**
 * The small slice of Redis the game needs. Devvit's `redis` client satisfies
 * this type directly. Tests and the local preview use `memoryStore`.
 */
export type Store = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<unknown>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<unknown>;
  /** Sets the field only if it is absent. Returns 1 if set, 0 if not. */
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
};

export const memoryStore = (): Store => {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const hash = (key: string): Map<string, string> => {
    let h = hashes.get(key);
    if (!h) {
      h = new Map();
      hashes.set(key, h);
    }
    return h;
  };
  return {
    get: async (key) => strings.get(key),
    set: async (key, value) => {
      strings.set(key, value);
    },
    hGet: async (key, field) => hash(key).get(field),
    hGetAll: async (key) => Object.fromEntries(hash(key)),
    hSet: async (key, fieldValues) => {
      for (const [f, v] of Object.entries(fieldValues)) hash(key).set(f, v);
    },
    hSetNX: async (key, field, value) => {
      if (hash(key).has(field)) return 0;
      hash(key).set(field, value);
      return 1;
    },
    hIncrBy: async (key, field, value) => {
      const next = Number(hash(key).get(field) ?? 0) + value;
      hash(key).set(field, String(next));
      return next;
    },
    hDel: async (key, fields) => {
      let removed = 0;
      for (const f of fields) if (hash(key).delete(f)) removed++;
      return removed;
    },
  };
};

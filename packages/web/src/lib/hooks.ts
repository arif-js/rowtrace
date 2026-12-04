import { useEffect, useState } from 'react';
import type { ColumnInfo } from '@rowtrace/core';
import { useApp } from '../app/store';

/** Schema of a dataset table if it exists in the engine. */
export function useSchema(dataset: string | undefined | null): ColumnInfo[] | null {
  const { session, dataVersion } = useApp();
  const [schema, setSchema] = useState<ColumnInfo[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!session || !dataset) {
      setSchema(null);
      return;
    }
    void (async () => {
      try {
        const exists = await session.engine.tableExists(dataset);
        const s = exists ? await session.engine.getSchema(dataset) : null;
        if (!cancelled) setSchema(s);
      } catch {
        if (!cancelled) setSchema(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, dataset, dataVersion]);
  return schema;
}

export function useSchemas(datasets: string[]): Record<string, ColumnInfo[]> {
  const { session, dataVersion } = useApp();
  const [out, setOut] = useState<Record<string, ColumnInfo[]>>({});
  const key = datasets.join('|');
  useEffect(() => {
    let cancelled = false;
    if (!session) return;
    void (async () => {
      const r: Record<string, ColumnInfo[]> = {};
      for (const d of key ? key.split('|') : []) {
        try {
          if (await session.engine.tableExists(d)) r[d] = await session.engine.getSchema(d);
        } catch {
          /* ignore */
        }
      }
      if (!cancelled) setOut(r);
    })();
    return () => {
      cancelled = true;
    };
  }, [session, key, dataVersion]);
  return out;
}

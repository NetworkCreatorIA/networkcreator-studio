'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { orderTakes } from './takes';

/** Cuando todas las tomas están analizadas, se ordenan y se manda montarlas, sin pulsar nada. */
export default function AutoOrderTakes({ ids }: { ids: string[] }) {
  const router = useRouter();
  const done = useRef(new Set<string>());
  const key = ids.join(',');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let any = false;
      for (const id of ids) {
        if (cancelled || done.current.has(id)) continue;
        done.current.add(id);
        any = true;
        await orderTakes(id).catch(() => null);
      }
      if (any && !cancelled) router.refresh();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

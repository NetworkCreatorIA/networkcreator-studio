'use client';

import { useRouter } from 'next/navigation';
import { useSafeTransition } from '@/app/useSafeTransition';
import { retryInstagram } from '@/app/instagram-actions';

export default function RetryIg({ kind, id }: { kind: 'variant' | 'animation'; id: string }) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  return (
    <button type="button" className="chip" disabled={pending}
      onClick={() => start(async () => {
        const r = await retryInstagram({ kind, id });
        if (!r.ok) window.dispatchEvent(new CustomEvent('nc-toast', { detail: r.error }));
        router.refresh();
      })}>
      {pending ? 'Reintentando…' : 'Reintentar subida'}
    </button>
  );
}

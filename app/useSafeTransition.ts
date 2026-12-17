'use client';

import { useCallback, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { reportClientError } from './reportClientError';

export const NET_ERROR = 'Se ha cortado la conexión mientras lo hacíamos. Lo que ya estuviera hecho está guardado: mira la página otra vez.';

/**
 * Como useTransition, pero si la llamada al servidor falla (en el móvil se corta la
 * conexión en llamadas largas a la IA) no rompe la página: avisa, apunta el error y
 * vuelve a cargar los datos (el servidor puede haber terminado el trabajo).
 */
export function useSafeTransition() {
  const [pending, startRaw] = useTransition();
  const router = useRouter();
  const start = useCallback(
    (fn: () => Promise<void> | void) =>
      startRaw(async () => {
        try {
          await fn();
        } catch (e) {
          console.error(e);
          reportClientError(e, 'action');
          window.dispatchEvent(new CustomEvent('nc-toast', { detail: NET_ERROR }));
          router.refresh();
        }
      }),
    [router],
  );
  return [pending, start] as const;
}

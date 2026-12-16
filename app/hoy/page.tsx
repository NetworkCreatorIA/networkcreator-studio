import { redirect } from 'next/navigation';

// "Hoy" ahora es el día de hoy del Calendario (se programa solo).
export default function HoyPage() {
  redirect('/calendario');
}

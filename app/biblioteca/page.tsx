import { redirect } from 'next/navigation';

// La biblioteca ahora es "Inicio" (proyectos + Nuevo proyecto).
export default function BibliotecaPage({ searchParams }: { searchParams: { idea?: string } }) {
  redirect(searchParams.idea ? `/inicio?idea=${encodeURIComponent(searchParams.idea)}` : '/inicio');
}

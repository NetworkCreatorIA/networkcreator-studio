import { redirect } from 'next/navigation';

// Antes «1 clip → 10 vídeos»; ahora cada clip es un proyecto con su pantalla.
export default function VariantesPage({ searchParams }: { searchParams: { clip?: string } }) {
  const id = searchParams.clip;
  redirect(id && /^[0-9a-f-]{36}$/i.test(id) ? `/proyectos/${id}` : '/inicio');
}

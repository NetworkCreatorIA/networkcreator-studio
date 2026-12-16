import { currentIsAdmin } from '@/utils/admin';

const LINKS = [
  { id: 'ideas', href: '/ideas', label: 'Ideas' },
  { id: 'biblioteca', href: '/biblioteca', label: 'Biblioteca' },
  { id: 'variantes', href: '/variantes', label: 'Variantes' },
  { id: 'hoy', href: '/hoy', label: 'Hoy' },
  { id: 'perfil', href: '/perfil', label: 'Perfil' },
] as const;

const ADMIN = { id: 'admin', href: '/admin', label: 'Equipo' } as const;

export default async function Nav({ active }: { active: (typeof LINKS)[number]['id'] | 'admin' }) {
  const links = (await currentIsAdmin()) ? [...LINKS, ADMIN] : LINKS;
  return (
    <nav aria-label="Secciones" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', fontSize: 14 }}>
      <strong style={{ fontFamily: 'Space Grotesk, sans-serif', marginRight: 'auto', flexBasis: 'auto' }}>
        Network Creator <span style={{ color: '#8fd0ff' }}>Studio</span>
      </strong>
      {links.map((l) => (
        <a key={l.id} href={l.href} aria-current={l.id === active ? 'page' : undefined}
          style={{ color: l.id === active ? '#edecff' : '#9a99c9', fontWeight: l.id === active ? 700 : 500 }}>
          {l.label}
        </a>
      ))}
      <a href="/logout" style={{ color: '#9a99c9' }}>Salir</a>
    </nav>
  );
}

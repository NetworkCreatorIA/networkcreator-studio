const LINKS = [
  { id: 'biblioteca', href: '/biblioteca', label: 'Biblioteca' },
  { id: 'variantes', href: '/variantes', label: 'Variantes' },
  { id: 'hoy', href: '/hoy', label: 'Hoy' },
] as const;

export default function Nav({ active }: { active: (typeof LINKS)[number]['id'] }) {
  return (
    <nav aria-label="Secciones" style={{ display: 'flex', gap: 16, alignItems: 'center', fontSize: 14 }}>
      <strong style={{ fontFamily: 'Space Grotesk, sans-serif', marginRight: 'auto' }}>
        Network Creator <span style={{ color: '#8fd0ff' }}>Studio</span>
      </strong>
      {LINKS.map((l) => (
        <a key={l.id} href={l.href} aria-current={l.id === active ? 'page' : undefined}
          style={{ color: l.id === active ? '#edecff' : '#9a99c9', fontWeight: l.id === active ? 700 : 500 }}>
          {l.label}
        </a>
      ))}
      <a href="/logout" style={{ color: '#9a99c9' }}>Salir</a>
    </nav>
  );
}

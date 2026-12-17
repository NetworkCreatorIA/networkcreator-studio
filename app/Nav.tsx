// Cabecera + barra de pestañas abajo (como CapCut / Edits): Inicio,
// Calendario, Estadísticas y Perfil. Las pantallas de antes (Biblioteca,
// Variantes, Ideas, Hoy) cuelgan de alguna de estas pestañas.

type Tab = 'inicio' | 'calendario' | 'estadisticas' | 'perfil';
type Active = Tab | 'ideas' | 'animaciones' | 'referencias' | 'biblioteca' | 'variantes' | 'proyectos' | 'hoy' | 'admin';

const TAB_OF: Record<Active, Tab> = {
  inicio: 'inicio',
  biblioteca: 'inicio',
  variantes: 'inicio',
  proyectos: 'inicio',
  ideas: 'inicio',
  animaciones: 'inicio',
  referencias: 'inicio',
  calendario: 'calendario',
  hoy: 'calendario',
  estadisticas: 'estadisticas',
  perfil: 'perfil',
  admin: 'perfil',
};

const ICON: Record<Tab, React.ReactNode> = {
  inicio: (
    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
  ),
  calendario: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  estadisticas: <path d="M5 20V13M12 20V5M19 20v-9" />,
  perfil: (
    <>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
    </>
  ),
};

const TABS: { id: Tab; href: string; label: string }[] = [
  { id: 'inicio', href: '/inicio', label: 'Inicio' },
  { id: 'calendario', href: '/calendario', label: 'Calendario' },
  { id: 'estadisticas', href: '/estadisticas', label: 'Estadísticas' },
  { id: 'perfil', href: '/perfil', label: 'Perfil' },
];

export default function Nav({ active }: { active: Active }) {
  const tab = TAB_OF[active];
  return (
    <>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <a href="/inicio" style={{ fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: 17, color: 'var(--text)', textDecoration: 'none' }}>
          Network Creator <span style={{ color: '#8fd0ff' }}>Studio</span>
        </a>
      </header>
      <nav aria-label="Secciones" className="tabbar">
        {TABS.map((t) => (
          <a key={t.id} href={t.href} aria-current={t.id === tab ? 'page' : undefined} className="tab">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICON[t.id]}
            </svg>
            <span>{t.label}</span>
          </a>
        ))}
      </nav>
    </>
  );
}

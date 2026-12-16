import { login } from './actions';
import PasswordField from './PasswordField';

export default async function LoginPage({ searchParams }: { searchParams: { error?: string } }) {
  const error = searchParams?.error;
  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div className="card" style={{ width: '100%', maxWidth: 380, padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'center' }}>
          <span className="eyebrow">Network Creator · Studio</span>
          <h1 style={{ fontSize: 26 }}>Inicia sesión</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>Con la misma cuenta de Network Creator.</p>
        </div>
        <form action={login} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label htmlFor="email" className="muted" style={{ fontSize: 13 }}>Email</label>
          <input id="email" name="email" type="email" required className="input" autoComplete="email" />
          <label htmlFor="password" className="muted" style={{ fontSize: 13 }}>Contraseña</label>
          <PasswordField />
          {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a', textAlign: 'center' }}>{error}</p>}
          <button type="submit" className="btn btn-primary" style={{ marginTop: 6 }}>Entrar</button>
        </form>
      </div>
    </main>
  );
}

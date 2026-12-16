import { login } from './actions';
import PasswordField from './PasswordField';
import AuthCard, { Notice } from '../AuthCard';

export default function LoginPage({ searchParams }: { searchParams: { error?: string; message?: string } }) {
  return (
    <AuthCard title="Inicia sesión" subtitle="Con la misma cuenta de Network Creator.">
      <form action={login} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label htmlFor="email" className="muted" style={{ fontSize: 13 }}>Email</label>
        <input id="email" name="email" type="email" required className="input" autoComplete="email" />
        <label htmlFor="password" className="muted" style={{ fontSize: 13 }}>Contraseña</label>
        <PasswordField />
        <a href="/forgot-password" style={{ fontSize: 13, color: '#b6a6ff', alignSelf: 'flex-end' }}>¿Olvidaste la contraseña?</a>
        {searchParams.message && <Notice kind="ok">{searchParams.message}</Notice>}
        {searchParams.error && <Notice kind="error">{searchParams.error}</Notice>}
        <button type="submit" className="btn btn-primary" style={{ marginTop: 6 }}>Entrar</button>
      </form>
      <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
        ¿Nuevo? <a href="/signup" style={{ color: '#b6a6ff' }}>Crea tu cuenta</a>
      </p>
    </AuthCard>
  );
}

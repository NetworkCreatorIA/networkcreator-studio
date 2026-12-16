import { signup } from '../auth-actions';
import AuthCard, { Notice } from '../AuthCard';
import PasswordField from '../login/PasswordField';

export default function SignupPage({ searchParams }: { searchParams: { error?: string; message?: string } }) {
  if (searchParams.message) {
    return (
      <AuthCard title="Revisa tu email">
        <Notice kind="ok">{searchParams.message}</Notice>
        <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
          ¿No llega? Mira en spam o <a href="/signup" style={{ color: '#b6a6ff' }}>vuelve a intentarlo</a>.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Crea tu cuenta" subtitle="Si ya usas Network Creator, no hace falta: entra con esa cuenta.">
      <form action={signup} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label htmlFor="name" className="muted" style={{ fontSize: 13 }}>Nombre</label>
        <input id="name" name="name" required maxLength={80} className="input" autoComplete="name" />
        <label htmlFor="email" className="muted" style={{ fontSize: 13 }}>Email (el mismo con el que pagas en Hotmart)</label>
        <input id="email" name="email" type="email" required className="input" autoComplete="email" />
        <label htmlFor="password" className="muted" style={{ fontSize: 13 }}>Contraseña (mínimo 6 caracteres)</label>
        <PasswordField autoComplete="new-password" />
        <label htmlFor="confirm" className="muted" style={{ fontSize: 13 }}>Repite la contraseña</label>
        <PasswordField id="confirm" name="confirm" autoComplete="new-password" />
        {searchParams.error && <Notice kind="error">{searchParams.error}</Notice>}
        <button type="submit" className="btn btn-primary" style={{ marginTop: 6 }}>Crear cuenta</button>
      </form>
      <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
        ¿Ya tienes cuenta? <a href="/login" style={{ color: '#b6a6ff' }}>Entra</a>
      </p>
    </AuthCard>
  );
}

import { updatePassword } from '../auth-actions';
import AuthCard, { Notice } from '../AuthCard';
import PasswordField from '../login/PasswordField';

// Se llega desde el enlace del email (la sesión de recuperación la abre /auth/confirm).
export default function UpdatePasswordPage({ searchParams }: { searchParams: { error?: string } }) {
  return (
    <AuthCard title="Nueva contraseña" subtitle="Sirve también para Network Creator: es la misma cuenta.">
      <form action={updatePassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label htmlFor="password" className="muted" style={{ fontSize: 13 }}>Contraseña nueva (mínimo 6 caracteres)</label>
        <PasswordField autoComplete="new-password" />
        <label htmlFor="confirm" className="muted" style={{ fontSize: 13 }}>Repítela</label>
        <PasswordField id="confirm" name="confirm" autoComplete="new-password" />
        {searchParams.error && <Notice kind="error">{searchParams.error}</Notice>}
        <button type="submit" className="btn btn-primary" style={{ marginTop: 6 }}>Guardar y entrar</button>
      </form>
    </AuthCard>
  );
}

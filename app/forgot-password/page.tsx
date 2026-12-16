import { requestReset } from '../auth-actions';
import AuthCard, { Notice } from '../AuthCard';

export default function ForgotPasswordPage({ searchParams }: { searchParams: { error?: string; message?: string } }) {
  return (
    <AuthCard title="¿Olvidaste la contraseña?" subtitle="Te mandamos un enlace para poner una nueva.">
      {searchParams.message ? (
        <Notice kind="ok">{searchParams.message}</Notice>
      ) : (
        <form action={requestReset} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label htmlFor="email" className="muted" style={{ fontSize: 13 }}>Email</label>
          <input id="email" name="email" type="email" required className="input" autoComplete="email" />
          {searchParams.error && <Notice kind="error">{searchParams.error}</Notice>}
          <button type="submit" className="btn btn-primary" style={{ marginTop: 6 }}>Enviar enlace</button>
        </form>
      )}
      <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
        <a href="/login" style={{ color: '#b6a6ff' }}>Volver a entrar</a>
      </p>
    </AuthCard>
  );
}

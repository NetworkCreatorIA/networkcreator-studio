'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { grantAccess } from './actions';

function Submit() {
  const { pending } = useFormStatus();
  return <button className="btn btn-primary" disabled={pending}>{pending ? 'Dando acceso…' : 'Dar acceso Pro'}</button>;
}

export default function GrantAccess() {
  const [state, action] = useFormState(grantAccess, {} as { ok?: string; error?: string });
  return (
    <form action={action} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span className="eyebrow">Dar acceso (prueba piloto)</span>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        Crea la cuenta ya confirmada y con plan Pro, sin emails ni pagos. Si ya tiene cuenta, solo le activa el Pro.
      </p>
      <input className="input" name="email" type="email" required placeholder="email@socio.com" autoComplete="off" />
      <input className="input" name="password" type="text" placeholder="Contraseña temporal (solo si es nuevo)" autoComplete="off" />
      <Submit />
      {state.error && <p role="alert" style={{ margin: 0, color: '#ff8a8a', fontSize: 13 }}>{state.error}</p>}
      {state.ok && <p role="status" style={{ margin: 0, color: '#8fd0ff', fontSize: 13 }}>{state.ok}</p>}
    </form>
  );
}

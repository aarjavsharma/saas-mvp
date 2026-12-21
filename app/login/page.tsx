import Notice from '@/components/Notice';
import { acceptInvite, login } from '../actions';

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; token?: string }> }) {
  const { error, token } = await searchParams;
  return (
    <>
      <h1>{token ? 'Set your password' : 'Log in'}</h1>
      <Notice error={error} />
      <form action={token ? acceptInvite : login}>
        {token ? <input type="hidden" name="token" value={token} /> : <input name="email" type="email" placeholder="Email" aria-label="Email" required />}
        <input name="password" type="password" placeholder="Password" aria-label="Password" minLength={8} required />
        <button>{token ? 'Accept invite' : 'Log in'}</button>
      </form>
    </>
  );
}

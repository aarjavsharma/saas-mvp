import Link from 'next/link';
import type { ReactNode } from 'react';
import { logout } from './actions';
import './globals.css';

export const metadata = { title: 'Workspaces' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          {['workspaces', 'projects', 'members', 'billing', 'audit'].map((p) => <Link key={p} href={`/${p}`} prefetch={false}>{p[0]!.toUpperCase() + p.slice(1)}</Link>)}
          <form action={logout}><button>Log out</button></form>
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Logo } from './Logo';

const COPY = {
  login: { title: 'Sign in', action: 'Sign in', other: 'New here?', link: 'Create an account', href: '/register' },
  register: { title: 'Create your account', action: 'Create account', other: 'Already have an account?', link: 'Sign in', href: '/login' },
};

export function AuthScreen({ mode }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState('');
  // Until React is running, the browser would submit the form itself and put the password in the URL.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
    const wanted = new URLSearchParams(window.location.search).get('next') ?? '';
    // Only our own document links, so a crafted link cannot send people to another site.
    if (/^\/d\/[a-f\d]{24}$/.test(wanted)) setNext(wanted);
  }, []);
  const isNew = mode === 'register';
  const { title, action, other, link, href } = COPY[mode];

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post(`/auth/${mode}`, Object.fromEntries(new FormData(event.currentTarget)));
      router.replace(next || '/w');
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="auth-form">
        <Logo />
        <h1>{title}</h1>
        <form method="post" onSubmit={submit}>
          {isNew && (
            <label>
              Name
              <input name="name" autoComplete="name" required maxLength={60} autoFocus />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required autoFocus={!isNew} />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={isNew ? 'new-password' : 'current-password'}
              required
              minLength={isNew ? 8 : undefined}
              aria-describedby={isNew ? 'password-hint' : undefined}
            />
          </label>
          {isNew && <p id="password-hint" className="hint">At least 8 characters.</p>}
          {error && <p className="field-error" role="alert">{error}</p>}
          <button className="button primary wide" disabled={!ready || busy}>{action}</button>
        </form>
        <p>
          {other} <Link href={next ? `${href}?next=${next}` : href}>{link}</Link>
        </p>
      </div>
      <SamplePage />
    </main>
  );
}

function SamplePage() {
  return (
    <div className="auth-sample" aria-hidden="true">
      <div className="sample-sheet">
        <h2>Field trip, day two</h2>
        <p>
          The bus leaves from the east gate at 7:40. Everyone brings water, a hat and the
          signed form<i style={{ '--tab': '#0B7285' }} />
          <span className="sample-tab" style={{ '--tab': '#0B7285' }}>Meera</span>
        </p>
        <p>
          Lunch is at the visitor centre. <mark>Two people still need a vegetarian option.</mark>
        </p>
        <p>
          We split into three groups at the ridge, and meet again at the lower car park by
          <i style={{ '--tab': '#C2255C' }} />
          <span className="sample-tab" style={{ '--tab': '#C2255C' }}>Jonas</span>
        </p>
      </div>
    </div>
  );
}

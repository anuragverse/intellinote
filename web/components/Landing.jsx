'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ChevronRight, FolderTree, Pencil, Sparkles, UsersRound } from 'lucide-react';
import { api } from '@/lib/api';
import { Logo } from './Logo';
import styles from './Landing.module.css';

const FEATURES = [
  [UsersRound, 'Write at the same time', 'Everyone types in the same document. A name in the margin shows who is on which line.'],
  [Pencil, 'Sketch where you write', 'Add a drawing between two paragraphs and pass the pencil around. Strokes appear as they are drawn.'],
  [Sparkles, 'Ask AI, then decide', 'Have it shorten, summarize or describe. You read the answer first and choose where it goes.'],
  [FolderTree, 'Keep it in order', 'Sort documents into folders, choose who can edit, and restore anything from the archive.'],
];

export function Landing() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    api.get('/auth/me').then(() => setSignedIn(true), () => {});
  }, []);

  const start = signedIn ? { href: '/w', label: 'Open your notes' } : { href: '/register', label: 'Start writing' };
  const startLink = (className) => (
    <Link href={start.href} className={`${styles.pill} ${className ?? ''}`}>
      {start.label}
      <span className={styles.disc} aria-hidden><ChevronRight size={17} strokeWidth={2.6} /></span>
    </Link>
  );

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <header className={styles.bar}>
          <Logo />
          {!signedIn && <Link href="/login" className={styles.signIn}>Sign in</Link>}
        </header>

        <div className={styles.sheetArea}>
          <i className={`${styles.line} ${styles.top}`} /><i className={`${styles.line} ${styles.bottom}`} />
          <i className={`${styles.line} ${styles.left}`} /><i className={`${styles.line} ${styles.right}`} />
          <div className={styles.sheet}>
            <div className={styles.paper} />
            <span className={styles.fold} aria-hidden />
            <h1>
              <span className={styles.row}>
                <b className={styles.tab} style={{ '--tab': '#0b7285' }} aria-hidden>Meera</b>
                Good notes take
              </span>
              <span className={styles.row}>
                <b className={styles.tab} style={{ '--tab': '#c2255c' }} aria-hidden>Jonas</b>
                more than one hand
                <i className={styles.caret} aria-hidden />
              </span>
            </h1>
            <p>Intellinote is a shared notebook. Write, sketch and think in one document, with everyone in it at once.</p>
            {startLink(styles.dark)}
          </div>
        </div>
        <a href="#inside" className={styles.more}>See inside <ArrowDown size={16} aria-hidden /></a>
      </section>

      <section id="inside" className={styles.inside}>
        <h2>One page, everyone on it</h2>
        <div className={styles.shot}>
          <img className={styles.light} src="/app-light.webp" width={1440} height={900} loading="lazy" alt="A document in Intellinote with a list, a drawing, and two other people’s names in the margin" />
          <img className={styles.darkShot} src="/app-dark.webp" width={1440} height={900} loading="lazy" alt="" />
        </div>
        <ul className={styles.features}>
          {FEATURES.map(([Icon, title, text]) => (
            <li key={title}>
              <Icon size={22} aria-hidden />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className={styles.end}>
        <h2>Open a page and invite someone</h2>
        {startLink()}
      </footer>
    </div>
  );
}

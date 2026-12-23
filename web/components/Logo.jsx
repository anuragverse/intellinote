export const LogoMark = () => (
  <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="var(--pen-fill)" />
    <path d="M11 5v22" stroke="#ff9db0" strokeWidth="2" />
    <path d="M15 11h10M15 16h10M15 21h6" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

export const Logo = () => (
  <span className="logo">
    <LogoMark /> Intellinote
  </span>
);

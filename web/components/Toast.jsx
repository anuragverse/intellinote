'use client';

import { createContext, useContext, useMemo, useRef, useState } from 'react';

const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [message, setMessage] = useState(null);
  const timer = useRef();

  const toast = useMemo(() => {
    const show = (text, tone = 'info') => {
      clearTimeout(timer.current);
      setMessage({ text, tone });
      timer.current = setTimeout(() => setMessage(null), tone === 'error' ? 7000 : 3500);
    };
    return { show, error: (error) => show(error.message, 'error') };
  }, []);

  return (
    <ToastContext value={toast}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {message && <div className={`toast ${message.tone}`}>{message.text}</div>}
      </div>
    </ToastContext>
  );
}

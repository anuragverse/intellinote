'use client';

import { useEffect, useId, useRef, useState } from 'react';

export function Dialog({ title, onClose, children, className = '' }) {
  const ref = useRef();
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => event.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

function useSubmit(work, onClose) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await work();
      onClose();
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

export function ConfirmDialog({ title, body, action, onConfirm, onClose }) {
  const { busy, error, submit } = useSubmit(onConfirm, onClose);
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <p>{body}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button className="button danger" disabled={busy}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function NameDialog({ title, label = 'Name', initial = '', action, maxLength = 120, onSave, onClose }) {
  const [name, setName] = useState(initial);
  const { busy, error, submit } = useSubmit(() => onSave(name.trim()), onClose);
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          {label}
          <input autoFocus required maxLength={maxLength} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={busy || !name.trim()}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Link2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { titleOf } from '@/lib/format';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';
import { useToast } from './Toast';

const ROLES = [['viewer', 'Can view'], ['editor', 'Can edit']];
const roleOptions = ROLES.map(([role, label]) => <option key={role} value={role}>{label}</option>);

export function ShareDialog({ documentId, title, onClose }) {
  const toast = useToast();
  const [people, setPeople] = useState([]);
  const [invite, setInvite] = useState({ email: '', role: 'viewer' });
  const [error, setError] = useState('');
  const base = `/documents/${documentId}/shares`;

  const load = useCallback(
    () => api.get(base).then((data) => setPeople(data.people), (problem) => setError(problem.message)),
    [base],
  );
  useEffect(() => {
    load();
  }, [load]);

  const attempt = async (work) => {
    setError('');
    try {
      await work();
      await load();
    } catch (problem) {
      setError(problem.message);
    }
  };

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/d/${documentId}`);
      toast.show('Link copied');
      onClose();
    } catch {
      setError('The browser blocked copying. Copy the address from the address bar instead.');
    }
  }

  return (
    <Dialog title={`Share “${titleOf({ title })}”`} onClose={onClose} className="share">
      <p className="hint">They can open this document only, not the rest of your workspace.</p>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          attempt(async () => {
            await api.post(base, invite);
            setInvite({ ...invite, email: '' });
          });
        }}
      >
        <label className="grow">
          Email
          <input type="email" required autoFocus value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} />
        </label>
        <label>
          Access
          <select value={invite.role} onChange={(event) => setInvite({ ...invite, role: event.target.value })}>
            {roleOptions}
          </select>
        </label>
        <button className="button primary">Share</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {people.length > 0 && (
        <ul className="share-people">
          {people.map((person) => (
            <li key={person.id} className="row">
              <Avatar user={person} />
              <span className="row-title" title={person.email}>{person.name}</span>
              <select
                aria-label={`Access for ${person.name}`}
                value={person.role}
                onChange={(event) => attempt(() => api.patch(`${base}/${person.id}`, { role: event.target.value }))}
              >
                {roleOptions}
              </select>
              <button className="icon-button" aria-label={`Stop sharing with ${person.name}`} title="Stop sharing" onClick={() => attempt(() => api.delete(`${base}/${person.id}`))}>
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="share-link">
        <span className="hint">Only people with access can open the link.</span>
        <button className="button small" onClick={copyLink}><Link2 size={15} aria-hidden /> Copy link</button>
      </div>
    </Dialog>
  );
}

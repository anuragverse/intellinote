'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Avatar } from '@/components/Avatar';
import { ConfirmDialog } from '@/components/Dialog';
import { useToast } from '@/components/Toast';
import { useWorkspace } from '@/components/WorkspaceProvider';

const ROLES = {
  admin: 'Admin: edit, invite people, delete',
  editor: 'Editor: create and edit',
  viewer: 'Viewer: read only',
};
const LABEL = { owner: 'Owner', admin: 'Admin', editor: 'Editor', viewer: 'Viewer' };

export default function SettingsPage() {
  const { workspace, user, canManage, refresh } = useWorkspace();
  const isOwner = workspace.role === 'owner';
  const router = useRouter();
  const toast = useToast();
  const [members, setMembers] = useState([]);
  const [name, setName] = useState(workspace.name);
  const [invite, setInvite] = useState({ email: '', role: 'editor' });
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(null);
  const base = `/workspaces/${workspace.id}`;
  const roles = Object.keys(ROLES).filter((role) => isOwner || role !== 'admin');

  const load = useCallback(
    () => api.get(`${base}/members`).then((data) => setMembers(data.members), toast.error),
    [base, toast],
  );
  useEffect(() => {
    load();
  }, [load]);

  const attempt = async (work) => {
    try {
      await work();
    } catch (problem) {
      toast.error(problem);
    }
    await load();
  };

  async function addMember(event) {
    event.preventDefault();
    setError('');
    try {
      const { member } = await api.post(`${base}/members`, invite);
      setInvite({ ...invite, email: '' });
      toast.show(`${member.name} can now open this workspace`);
      await load();
    } catch (problem) {
      setError(problem.message);
    }
  }

  async function rename(event) {
    event.preventDefault();
    await attempt(async () => {
      await api.patch(base, { name });
      await refresh();
      toast.show('Name saved');
    });
  }

  const manageable = (member) =>
    canManage && member.role !== 'owner' && member.id !== user.id && (isOwner || member.role !== 'admin');

  return (
    <div className="page">
      <header className="page-head">
        <h1>People and settings</h1>
      </header>

      <section aria-labelledby="people">
        <h2 id="people">People</h2>
        {canManage && (
          <form className="inline-form" onSubmit={addMember}>
            <label className="grow">
              Email
              <input
                type="email"
                required
                value={invite.email}
                onChange={(event) => setInvite({ ...invite, email: event.target.value })}
                placeholder="name@company.com"
              />
            </label>
            <label>
              Role
              <select value={invite.role} onChange={(event) => setInvite({ ...invite, role: event.target.value })}>
                {roles.map((role) => (
                  <option key={role} value={role}>{ROLES[role]}</option>
                ))}
              </select>
            </label>
            <button className="button primary">Add person</button>
            {error && <p className="field-error" role="alert">{error}</p>}
          </form>
        )}
        <ul className="rows">
          {members.map((member) => (
            <li key={member.id} className="row">
              <Avatar user={member} />
              <span className="row-title">
                {member.name}
                {member.id === user.id && ' (you)'}
              </span>
              <span className="row-meta">{member.email}</span>
              {manageable(member) ? (
                <>
                  <select
                    aria-label={`Role for ${member.name}`}
                    value={member.role}
                    onChange={(event) =>
                      attempt(() => api.patch(`${base}/members/${member.id}`, { role: event.target.value }))
                    }
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>{LABEL[role]}</option>
                    ))}
                  </select>
                  <button className="button small" onClick={() => setConfirming({ type: 'remove', member })}>
                    Remove
                  </button>
                </>
              ) : (
                <span className="row-meta">{LABEL[member.role]}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {canManage && (
        <section aria-labelledby="name">
          <h2 id="name">Workspace name</h2>
          <form className="inline-form" onSubmit={rename}>
            <label className="grow">
              Name
              <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <button className="button" disabled={!name.trim() || name === workspace.name}>Save name</button>
          </form>
        </section>
      )}

      <section aria-labelledby="leave">
        <h2 id="leave">{isOwner ? 'Delete workspace' : 'Leave workspace'}</h2>
        <p>
          {isOwner
            ? 'Deletes every folder, document and image in this workspace for everyone.'
            : 'You will lose access until someone adds you again.'}
        </p>
        <button className="button danger" onClick={() => setConfirming({ type: 'leave' })}>
          {isOwner ? 'Delete workspace' : 'Leave workspace'}
        </button>
      </section>

      {confirming?.type === 'remove' && (
        <ConfirmDialog
          title={`Remove ${confirming.member.name}?`}
          body="They lose access right away. Documents they wrote stay here."
          action="Remove"
          onConfirm={() => attempt(() => api.delete(`${base}/members/${confirming.member.id}`))}
          onClose={() => setConfirming(null)}
        />
      )}
      {confirming?.type === 'leave' && (
        <ConfirmDialog
          title={isOwner ? `Delete “${workspace.name}”?` : `Leave “${workspace.name}”?`}
          body={isOwner ? 'Everything in it is deleted for good. This cannot be undone.' : 'You will lose access to its documents.'}
          action={isOwner ? 'Delete workspace' : 'Leave workspace'}
          onConfirm={async () => {
            await api.delete(isOwner ? base : `${base}/members/${user.id}`);
            router.replace('/w');
          }}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  );
}

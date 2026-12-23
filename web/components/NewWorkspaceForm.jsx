'use client';

import { useState } from 'react';
import { api } from '@/lib/api';

export function NewWorkspaceForm({ onCreated }) {
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    try {
      const name = new FormData(event.currentTarget).get('name');
      const { workspace } = await api.post('/workspaces', { name });
      onCreated(workspace);
    } catch (problem) {
      setError(problem.message);
    }
  }

  return (
    <form onSubmit={submit}>
      <label>
        Name
        <input name="name" required maxLength={80} autoFocus />
      </label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="button primary">Create workspace</button>
    </form>
  );
}

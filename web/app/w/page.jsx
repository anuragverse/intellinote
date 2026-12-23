'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { NewWorkspaceForm } from '@/components/NewWorkspaceForm';
import { lastWorkspace } from '@/components/WorkspaceProvider';

export default function WorkspacesPage() {
  const router = useRouter();
  const [state, setState] = useState('loading');

  useEffect(() => {
    api.get('/workspaces').then(
      ({ workspaces }) => {
        if (!workspaces.length) return setState('empty');
        const last = workspaces.find((workspace) => workspace.id === lastWorkspace.get());
        router.replace(`/w/${(last ?? workspaces[0]).id}`);
      },
      (error) => (error.status === 401 ? router.replace('/login') : setState(error.message)),
    );
  }, [router]);

  if (state === 'loading') return null;
  return (
    <main className="notice">
      {state === 'empty' ? (
        <>
          <h1>Create a workspace</h1>
          <p>A workspace holds your folders, documents and the people you share them with.</p>
          <NewWorkspaceForm onCreated={(workspace) => router.replace(`/w/${workspace.id}`)} />
        </>
      ) : (
        <>
          <h1>Workspaces did not load</h1>
          <p>{state}</p>
          <button className="button" onClick={() => window.location.reload()}>Try again</button>
        </>
      )}
    </main>
  );
}

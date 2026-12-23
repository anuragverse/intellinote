'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { readSetting, saveSetting } from '@/lib/settings';
import { useToast } from './Toast';

const WorkspaceContext = createContext(null);
export const useWorkspace = () => useContext(WorkspaceContext);

const REFRESH_MS = 20_000;

export const lastWorkspace = {
  get: () => readSetting('workspace', null),
  set: (id) => saveSetting('workspace', id),
};

export function WorkspaceProvider({ workspaceId, children }) {
  const router = useRouter();
  const toast = useToast();
  const { documentId } = useParams();
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [{ user }, { workspaces }, tree, { features }, shared] = await Promise.all([
        api.get('/auth/me'),
        api.get('/workspaces'),
        api.get(`/workspaces/${workspaceId}/tree`),
        api.get('/health'),
        api.get('/shared'),
      ]);
      const workspace = workspaces.find(({ id }) => id === workspaceId);
      if (!workspace) return router.replace('/w');
      setData({ user, workspaces, workspace, tree, features, shared: shared.documents });
      setFailure('');
    } catch (error) {
      if (error.status === 401) router.replace(documentId ? `/login?next=/d/${documentId}` : '/login');
      else if ([400, 404].includes(error.status)) {
        lastWorkspace.set('');
        // The link may be to a single shared document rather than to a workspace of theirs.
        router.replace(documentId ? `/d/${documentId}` : '/w');
      } else setFailure(error.message);
    }
  }, [workspaceId, documentId, router]);

  useEffect(() => {
    lastWorkspace.set(workspaceId);
    refresh();
    const refreshIfVisible = () => document.visibilityState === 'visible' && refresh();
    const timer = setInterval(refreshIfVisible, REFRESH_MS);
    window.addEventListener('focus', refreshIfVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshIfVisible);
    };
  }, [workspaceId, refresh]);

  const change = useCallback(
    async (work, done) => {
      try {
        const result = await work();
        if (done) toast.show(done);
        return result ?? true;
      } catch (error) {
        toast.error(error);
        return null;
      } finally {
        await refresh();
      }
    },
    [refresh, toast],
  );

  const createDocument = useCallback(
    async (folderId = null) => {
      const created = await change(() => api.post(`/workspaces/${workspaceId}/documents`, { folderId }));
      if (created) router.push(`/w/${workspaceId}/d/${created.document.id}`);
    },
    [change, router, workspaceId],
  );

  const showTitle = useCallback((documentId, title) => {
    const rename = (documents) =>
      documents.map((document) => (document.id === documentId ? { ...document, title } : document));
    setData((current) => ({
      ...current,
      tree: { ...current.tree, documents: rename(current.tree.documents) },
      shared: rename(current.shared),
    }));
  }, []);

  const value = useMemo(() => {
    if (!data) return null;
    const { role } = data.workspace;
    return {
      ...data,
      canEdit: role !== 'viewer',
      canManage: role === 'owner' || role === 'admin',
      refresh,
      change,
      createDocument,
      showTitle,
    };
  }, [data, refresh, change, createDocument, showTitle]);

  if (!value) {
    return failure ? (
      <main className="notice">
        <h1>This workspace did not load</h1>
        <p>{failure}</p>
        <button className="button" onClick={refresh}>Try again</button>
      </main>
    ) : null;
  }
  return <WorkspaceContext value={value}>{children}</WorkspaceContext>;
}

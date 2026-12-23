'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Folder, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { timeAgo, titleOf } from '@/lib/format';
import { ConfirmDialog } from '@/components/Dialog';
import { useToast } from '@/components/Toast';
import { useWorkspace } from '@/components/WorkspaceProvider';

const contents = ({ documentCount }) =>
  documentCount === 1 ? '1 document inside' : `${documentCount} documents inside`;

export default function ArchivePage() {
  const { workspace, canEdit, canManage, refresh } = useWorkspace();
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(
    () => api.get(`/workspaces/${workspace.id}/archive`).then((data) => setItems(data.items), toast.error),
    [workspace.id, toast],
  );
  useEffect(() => {
    load();
  }, [load]);

  async function restore(item) {
    try {
      await api.post(`/${item.type}s/${item.id}/restore`);
      toast.show(`Restored “${titleOf(item)}”`);
      await Promise.all([load(), refresh()]);
    } catch (error) {
      toast.error(error);
    }
  }

  async function remove(item) {
    await api.delete(`/${item.type}s/${item.id}`);
    toast.show(`Deleted “${titleOf(item)}”`);
    await load();
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Archive</h1>
      </header>
      {items?.length === 0 && (
        <div className="empty">
          <h2>Nothing is archived</h2>
          <p>Archived folders and documents are kept here until you restore or delete them.</p>
        </div>
      )}
      {items?.length > 0 && (
        <ul className="rows">
          {items.map((item) => (
            <li key={item.id} className="row">
              {item.type === 'folder' ? <Folder size={17} aria-label="Folder" /> : <FileText size={17} aria-label="Document" />}
              <span className="row-title">{titleOf(item)}</span>
              <span className="row-meta">{item.type === 'folder' && contents(item)}</span>
              <span className="row-meta row-time">Archived {timeAgo(item.archivedAt)}</span>
              {canEdit && (
                <button className="button small" onClick={() => restore(item)}>
                  <RotateCcw size={14} aria-hidden /> Restore
                </button>
              )}
              {canManage && (
                <button className="icon-button danger" onClick={() => setDeleting(item)} aria-label={`Delete ${titleOf(item)}`}>
                  <Trash2 size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete “${titleOf(deleting)}”?`}
          body={
            deleting.documentCount
              ? `This also deletes the ${deleting.documentCount === 1 ? 'document' : `${deleting.documentCount} documents`} archived with it. It cannot be undone.`
              : 'This cannot be undone.'
          }
          action="Delete"
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { X } from 'lucide-react';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { api } from '@/lib/api';
import { buildPreviewExtensions } from '@/lib/editor';
import { timeAgo, titleOf } from '@/lib/format';
import { ConfirmDialog, NameDialog } from './Dialog';
import { useToast } from './Toast';

const when = (date) =>
  new Date(date).toLocaleString('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const heading = ({ kind, name, createdAt }) =>
  name || (kind === 'before-restore' ? 'Before a restore' : when(createdAt));

export function HistoryView({ documentId, title, onClose }) {
  const toast = useToast();
  const [versions, setVersions] = useState(null);
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(null);
  const [dialog, setDialog] = useState(null);
  const base = `/documents/${documentId}/versions`;

  const load = useCallback(async () => {
    try {
      const { versions: found } = await api.get(base);
      setVersions(found);
      setSelected((current) => found.find((version) => version.id === current?.id) ?? found[0] ?? null);
    } catch (error) {
      toast.error(error);
    }
  }, [base, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    api.get(`${base}/${selectedId}`, { signal: controller.signal }).then(
      ({ state }) => {
        Y.applyUpdate(doc, Uint8Array.from(atob(state), (character) => character.charCodeAt(0)));
        setPreview({ id: selectedId, doc, awareness });
      },
      (error) => controller.signal.aborted || toast.error(error),
    );
    return () => {
      controller.abort();
      setPreview(null);
      awareness.destroy();
      doc.destroy();
    };
  }, [base, selectedId, toast]);

  return (
    <div className="workspace-area with-panel">
      <div className="desk">
        <article className="sheet">
          <h1 className="title-text">{titleOf({ title })}</h1>
          {preview && <Preview key={preview.id} provider={preview} />}
        </article>
      </div>

      <aside className="history" aria-labelledby="history-title">
        <header>
          <h2 id="history-title">Version history</h2>
          <button className="icon-button" aria-label="Back to the document" title="Back to the document" onClick={onClose}>
            <X size={17} />
          </button>
        </header>
        {versions?.length === 0 && (
          <p>No versions yet. One is kept when you pause writing or leave the document.</p>
        )}
        <ul>
          {versions?.map((version) => (
            <li key={version.id}>
              <button className="version" aria-current={version.id === selectedId || undefined} onClick={() => setSelected(version)}>
                <strong>{heading(version)}</strong>
                <span>
                  {timeAgo(version.createdAt)}, {version.words} {version.words === 1 ? 'word' : 'words'}
                </span>
                {version.editors.length > 0 && <span>{version.editors.join(', ')}</span>}
              </button>
            </li>
          ))}
        </ul>
        <footer>
          <button className="button primary" disabled={!preview} onClick={() => setDialog('restore')}>
            Restore this version
          </button>
          <button className="button" onClick={() => setDialog('name')}>Name the current version</button>
        </footer>
      </aside>

      {dialog === 'restore' && (
        <ConfirmDialog
          title={`Restore “${heading(selected)}”?`}
          body="Everyone in the document will see this version. The current text is kept in the history, so you can go back."
          action="Restore"
          onConfirm={async () => {
            await api.post(`${base}/${selectedId}/restore`);
            toast.show('Version restored');
            onClose();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'name' && (
        <NameDialog
          title="Name the current version"
          action="Save version"
          maxLength={80}
          onSave={async (name) => {
            await api.post(base, { name });
            await load();
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function Preview({ provider }) {
  const editor = useEditor({
    extensions: buildPreviewExtensions(provider),
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { 'aria-label': 'Selected version' } },
  });
  return <EditorContent editor={editor} className="editor" />;
}

'use client';

import Link from 'next/link';
import { FilePlus2, FileText } from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceProvider';
import { pathTo } from '@/lib/tree';
import { timeAgo, titleOf } from '@/lib/format';

const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

export default function WorkspaceHome() {
  const { workspace, tree, canEdit, createDocument } = useWorkspace();
  const recent = [...tree.documents].sort((a, b) => b.editedAt.localeCompare(a.editedAt)).slice(0, 15);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{workspace.name}</h1>
          <p className="page-sub">
            {count(tree.documents.length, 'document')} and {count(tree.folders.length, 'folder')}, shared by{' '}
            {count(workspace.memberCount, 'person', 'people')}
          </p>
        </div>
        {canEdit && (
          <button className="button primary" onClick={() => createDocument()}>
            <FilePlus2 size={16} aria-hidden /> New document
          </button>
        )}
      </header>

      {recent.length === 0 ? (
        <div className="empty">
          <h2>No documents yet</h2>
          <p>
            {canEdit
              ? 'Create one to start writing. Anyone you invite can edit it with you.'
              : 'Documents show up here once an editor creates them.'}
          </p>
        </div>
      ) : (
        <section aria-labelledby="recent">
          <h2 id="recent">Recently edited</h2>
          <ul className="rows">
            {recent.map((document) => (
              <li key={document.id}>
                <Link className="row" href={`/w/${workspace.id}/d/${document.id}`}>
                  <span className="row-icon"><FileText size={17} aria-hidden /></span>
                  <span className="row-title">{titleOf(document)}</span>
                  <span className="row-meta">
                    {pathTo(tree.folders, document.folderId).map((folder) => folder.name).join(' / ')}
                  </span>
                  <span className="row-meta row-time">
                    {timeAgo(document.editedAt)}
                    {document.editedBy && ` by ${document.editedBy}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

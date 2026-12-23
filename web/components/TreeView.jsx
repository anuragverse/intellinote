'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Archive, ChevronRight, FilePlus2, FileText, Folder, FolderInput, FolderPlus, MoreHorizontal, Pencil } from 'lucide-react';
import { api } from '@/lib/api';
import { titleOf } from '@/lib/format';
import { groupByParent, pathTo, subtreeIds } from '@/lib/tree';
import { Dialog, NameDialog } from './Dialog';
import { Menu } from './Menu';
import { useWorkspace } from './WorkspaceProvider';

const plural = (type) => (type === 'folder' ? 'folders' : 'documents');

export function TreeView() {
  const { workspace, tree, canEdit, change, createDocument } = useWorkspace();
  const { documentId: openDocument } = useParams();
  const router = useRouter();
  const [expanded, setExpanded] = useState(() => new Set());
  const [dialog, setDialog] = useState(null);
  const [dragged, setDragged] = useState(null);
  const [dropTarget, setDropTarget] = useState(undefined);
  const children = useMemo(() => groupByParent(tree), [tree]);

  const openFolder = tree.documents.find((document) => document.id === openDocument)?.folderId;
  useEffect(() => {
    if (!openFolder) return;
    setExpanded((current) => new Set([...current, ...pathTo(tree.folders, openFolder).map(({ id }) => id)]));
    // Only when a different document opens, so people can still collapse its folder.
  }, [openDocument, openFolder]);

  const expand = (id) => setExpanded((current) => new Set(current).add(id));
  const toggle = (id) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  async function move(item, destination) {
    const body = item.type === 'folder' ? { parentId: destination } : { folderId: destination };
    if (destination) expand(destination);
    return change(() => api.post(`/${plural(item.type)}/${item.id}/move`, body));
  }

  async function archive(item) {
    const openIsInside =
      item.type === 'folder' ? subtreeIds(tree.folders, item.id).has(openFolder) : item.id === openDocument;
    const done = await change(
      () => api.post(`/${plural(item.type)}/${item.id}/archive`),
      `Moved “${item.name}” to the archive`,
    );
    if (done && openIsInside) router.push(`/w/${workspace.id}`);
  }

  const locationOf = (item) => item.parentId ?? item.folderId ?? null;
  function canDrop(destination) {
    if (!dragged || locationOf(dragged) === destination) return false;
    return dragged.type !== 'folder' || !destination || !subtreeIds(tree.folders, dragged.id).has(destination);
  }
  const dropProps = (destination) => ({
    onDragOver: (event) => {
      event.stopPropagation();
      if (!canDrop(destination)) return setDropTarget(undefined);
      event.preventDefault();
      setDropTarget(destination);
    },
    onDrop: (event) => {
      event.preventDefault();
      event.stopPropagation();
      setDropTarget(undefined);
      if (canDrop(destination)) move(dragged, destination);
    },
  });
  const dragProps = (item) =>
    canEdit && {
      draggable: true,
      onDragStart: (event) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.name);
        setDragged(item);
      },
      onDragEnd: () => {
        setDragged(null);
        setDropTarget(undefined);
      },
    };

  const actions = (item) =>
    canEdit && (
      <Menu
        className="icon-button tree-more"
        label={`Actions for ${item.name}`}
        items={[
          ...(item.type === 'folder'
            ? [
                { label: 'New document', icon: FilePlus2, onSelect: () => { expand(item.id); createDocument(item.id); } },
                { label: 'New folder', icon: FolderPlus, onSelect: () => setDialog({ type: 'new', item }) },
                'divider',
              ]
            : []),
          { label: 'Rename', icon: Pencil, onSelect: () => setDialog({ type: 'rename', item }) },
          { label: 'Move to…', icon: FolderInput, onSelect: () => setDialog({ type: 'move', item }) },
          { label: 'Archive', icon: Archive, onSelect: () => archive(item) },
        ]}
      >
        <MoreHorizontal size={15} />
      </Menu>
    );

  function level(parentId, depth) {
    const folders = children.folders.get(parentId) ?? [];
    const documents = children.documents.get(parentId) ?? [];
    const indent = { paddingLeft: 6 + depth * 14 };
    return (
      <ul>
        {folders.map((folder) => {
          const item = { ...folder, type: 'folder' };
          const isOpen = expanded.has(folder.id);
          const isEmpty = !children.folders.has(folder.id) && !children.documents.has(folder.id);
          return (
            <li key={folder.id} {...dropProps(folder.id)}>
              <div className={`tree-row ${dropTarget === folder.id ? 'drop' : ''}`} {...dragProps(item)}>
                <button className="tree-label" style={indent} aria-expanded={isOpen} onClick={() => toggle(folder.id)}>
                  <ChevronRight className="chevron" size={14} aria-hidden />
                  <Folder size={15} aria-hidden />
                  <span className="truncate">{folder.name}</span>
                </button>
                {actions(item)}
              </div>
              {isOpen && level(folder.id, depth + 1)}
              {isOpen && isEmpty && <p className="tree-empty" style={{ paddingLeft: 40 + depth * 14 }}>Empty</p>}
            </li>
          );
        })}
        {documents.map((document) => {
          const item = { ...document, type: 'document', name: titleOf(document) };
          return (
            <li key={document.id}>
              <div className="tree-row" {...dragProps(item)}>
                <Link
                  className="tree-label"
                  style={{ paddingLeft: indent.paddingLeft + 18 }}
                  href={`/w/${workspace.id}/d/${document.id}`}
                  aria-current={document.id === openDocument ? 'page' : undefined}
                  draggable={false}
                >
                  <FileText size={15} aria-hidden />
                  <span className="truncate">{item.name}</span>
                </Link>
                {actions(item)}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className={`tree ${dropTarget === null ? 'drop' : ''}`} {...dropProps(null)}>
      {level(null, 0)}

      {dialog?.type === 'new' && (
        <NameDialog
          title={`New folder in “${dialog.item.name}”`}
          action="Create folder"
          onSave={(name) => {
            expand(dialog.item.id);
            return change(() => api.post(`/workspaces/${workspace.id}/folders`, { name, parentId: dialog.item.id }));
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'rename' && (
        <NameDialog
          title={`Rename ${dialog.item.type}`}
          action="Rename"
          initial={dialog.item.type === 'folder' ? dialog.item.name : dialog.item.title}
          maxLength={dialog.item.type === 'folder' ? 120 : 200}
          onSave={(name) =>
            change(() =>
              api.patch(
                `/${plural(dialog.item.type)}/${dialog.item.id}`,
                dialog.item.type === 'folder' ? { name } : { title: name },
              ),
            )
          }
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'move' && (
        <MoveDialog
          item={dialog.item}
          folders={tree.folders}
          current={locationOf(dialog.item)}
          onMove={(destination) => move(dialog.item, destination)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function MoveDialog({ item, folders, current, onMove, onClose }) {
  const blocked = item.type === 'folder' ? subtreeIds(folders, item.id) : new Set();
  const options = folders
    .filter((folder) => !blocked.has(folder.id))
    .map((folder) => ({ id: folder.id, label: pathTo(folders, folder.id).map(({ name }) => name).join(' / ') }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const [destination, setDestination] = useState(current ?? '');

  return (
    <Dialog title={`Move “${item.name}”`} onClose={onClose}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await onMove(destination || null)) onClose();
        }}
      >
        <label>
          Folder
          <select value={destination} onChange={(event) => setDestination(event.target.value)}>
            <option value="">Top level</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
        </label>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={destination === (current ?? '')}>Move</button>
        </div>
      </form>
    </Dialog>
  );
}

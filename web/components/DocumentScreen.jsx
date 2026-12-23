'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, CloudOff, CloudAlert, Eye, History, LoaderCircle, UserPlus } from 'lucide-react';
import * as Y from 'yjs';
import { api } from '@/lib/api';
import { titleOf } from '@/lib/format';
import { CollabProvider } from '@/lib/provider';
import { pathTo } from '@/lib/tree';
import { Avatar } from './Avatar';
import { HistoryView } from './HistoryView';
import { ShareDialog } from './ShareDialog';
import { EditorView } from './EditorView';
import { useToast } from './Toast';
import { useWorkspace } from './WorkspaceProvider';

/** "localhost" in the setting means this computer, which from a phone has another address. */
function socketUrl() {
  const url = new URL(process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:4000/collab');
  if (url.hostname === 'localhost') url.hostname = window.location.hostname;
  return url.href;
}

export function DocumentScreen({ documentId }) {
  const { workspace, tree, shared, user, showTitle } = useWorkspace();
  const router = useRouter();
  const [provider, setProvider] = useState(null);
  const [state, setState] = useState(null);
  const [denied, setDenied] = useState(null);
  const [everSynced, setEverSynced] = useState(false);
  const [access, setAccess] = useState({ canShare: false, isMember: true });
  const [view, setView] = useState('editor');
  const [sharing, setSharing] = useState(false);
  const known = [...tree.documents, ...shared].find((document) => document.id === documentId);
  const [title, setTitle] = useState(known?.title ?? '');
  const titleInput = useRef();

  useEffect(() => {
    api.get(`/documents/${documentId}`).then(({ document, canShare, isMember }) => {
      setAccess({ canShare, isMember });
      if (window.document.activeElement !== titleInput.current) setTitle(document.title);
    }, () => {});
  }, [documentId]);

  useEffect(() => {
    const doc = new Y.Doc();
    const created = new CollabProvider({
      doc,
      url: socketUrl(),
      getTicket: () => api.post(`/documents/${documentId}/ticket`),
    });
    created.on('change', (next) => {
      setState(next);
      if (next.synced) setEverSynced(true);
    });
    created.on('denied', (error) => (error.status === 401 ? router.replace('/login') : setDenied(error)));
    created.on('title', ({ title: next, by }) => {
      // Our own rename comes back too. Applying it while typing would undo newer letters.
      const isTyping = window.document.activeElement === titleInput.current;
      if (by === user.id && isTyping) return;
      setTitle(next);
      showTitle(documentId, next);
    });
    setProvider(created);
    setState(created.state);
    return () => {
      created.destroy();
      doc.destroy();
    };
  }, [documentId, router, showTitle, user.id]);

  const atRisk = state?.save !== 'saved' && state?.role !== 'viewer';
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [atRisk]);

  useEffect(() => {
    window.document.title = `${title || 'Untitled'} | Intellinote`;
  }, [title]);

  if (denied) return <Denied error={denied} base={`/w/${workspace.id}`} isMember={access.isMember} />;

  const isViewer = (state?.role ?? 'viewer') === 'viewer';
  const showHistory = view === 'history' && !isViewer;
  return (
    <div className="document">
      <header className="document-bar">
        <nav className="crumbs" aria-label="Location">
          {!access.isMember && <span>Shared with me</span>}
          {pathTo(tree.folders, known?.folderId).map((folder) => (
            <span key={folder.id}>{folder.name}</span>
          ))}
          <span aria-current="page">{titleOf({ title })}</span>
        </nav>
        {provider && <People provider={provider} userId={user.id} />}
        <Status state={state} isViewer={isViewer} />
        {!isViewer && (
          <button
            className="bar-button"
            aria-pressed={showHistory}
            title="Version history"
            onClick={() => setView(showHistory ? 'editor' : 'history')}
          >
            <History size={16} aria-hidden /> <span>History</span>
          </button>
        )}
        {access.canShare && (
          <button className="bar-button" title="Share this document" onClick={() => setSharing(true)}>
            <UserPlus size={16} aria-hidden /> <span>Share</span>
          </button>
        )}
      </header>
      {sharing && <ShareDialog documentId={documentId} title={title} onClose={() => setSharing(false)} />}

      {showHistory ? (
        <HistoryView documentId={documentId} title={title} onClose={() => setView('editor')} />
      ) : provider && everSynced ? (
        <EditorView
          documentId={documentId}
          provider={provider}
          editable={!isViewer}
          titleField={
            <TitleField
              ref={titleInput}
              documentId={documentId}
              title={title}
              readOnly={isViewer}
              onChange={(next) => {
                setTitle(next);
                showTitle(documentId, next);
              }}
            />
          }
        />
      ) : (
        <div className="desk">
          <p className="loading" role="status">
            {state?.status === 'offline' ? 'The server cannot be reached. Trying again…' : 'Opening document…'}
          </p>
        </div>
      )}
    </div>
  );
}

function TitleField({ ref, documentId, title, readOnly, onChange }) {
  const toast = useToast();
  const timer = useRef();
  const pending = useRef(null);

  const save = useRef(async () => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    const next = pending.current;
    pending.current = null;
    try {
      await api.patch(`/documents/${documentId}`, { title: next });
    } catch (error) {
      toast.error(error);
    }
  }).current;
  useEffect(() => () => void save(), [save]);

  return (
    <textarea
      ref={ref}
      className="title"
      aria-label="Document title"
      placeholder="Untitled"
      rows={1}
      maxLength={200}
      readOnly={readOnly}
      value={title}
      onChange={(event) => {
        const next = event.target.value.replace(/\n/g, ' ');
        onChange(next);
        pending.current = next;
        clearTimeout(timer.current);
        timer.current = setTimeout(save, 500);
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        window.document.querySelector('.ProseMirror')?.focus();
      }}
    />
  );
}

function People({ provider, userId }) {
  const [people, setPeople] = useState([]);
  useEffect(() => {
    const read = () => {
      const users = [...provider.awareness.getStates().values()].map((entry) => entry.user).filter(Boolean);
      const others = new Map(users.filter(({ id }) => id !== userId).map((entry) => [entry.id, entry]));
      setPeople([...others.values()]);
    };
    read();
    provider.awareness.on('change', read);
    return () => provider.awareness.off('change', read);
  }, [provider, userId]);

  if (!people.length) return null;
  return (
    <div className="people" role="group" aria-label="Also here">
      {people.slice(0, 5).map((person) => <Avatar key={person.id} user={person} />)}
      {people.length > 5 && <span className="more">+{people.length - 5}</span>}
    </div>
  );
}

function Status({ state, isViewer }) {
  const [Icon, text, isUrgent] = (() => {
    if (!state || (state.status === 'connecting' && !state.synced)) return [LoaderCircle, 'Connecting'];
    if (state.status !== 'connected') return [CloudOff, isViewer ? 'Offline' : 'Offline. Edits sync when you reconnect', true];
    if (isViewer) return [Eye, 'View only'];
    if (state.save === 'failed') return [CloudAlert, 'Not saved yet. Trying again', true];
    if (state.save === 'saving') return [LoaderCircle, 'Saving'];
    return [Check, 'Saved'];
  })();
  return (
    <span className="status" role="status">
      <Icon size={14} aria-hidden /> <span className={isUrgent ? '' : 'quiet'}>{text}</span>
    </span>
  );
}

function Denied({ error, base, isMember }) {
  const isArchived = error.code === 'ARCHIVED';
  return (
    <div className="page">
      <div className="empty">
        <h1>{isArchived ? 'This document is in the archive' : 'You cannot open this document'}</h1>
        <p>
          {isArchived
            ? isMember ? 'Restore it to keep writing.' : 'Ask the person who shared it to restore it.'
            : 'It was deleted, or you no longer have access to it.'}
        </p>
        <Link className="button" href={isArchived && isMember ? `${base}/archive` : base}>
          {isArchived && isMember ? 'Open archive' : 'Back to documents'}
        </Link>
      </div>
    </div>
  );
}

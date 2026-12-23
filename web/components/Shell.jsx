'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import {
  Archive, ChevronsUpDown, FilePlus2, Files, FileText, FolderPlus, LogOut, PanelLeft, PanelLeftClose, PanelLeftOpen,
  Plus, Search, Users, X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { titleOf } from '@/lib/format';
import { readSetting, saveSetting } from '@/lib/settings';
import { Avatar } from './Avatar';
import { Dialog, NameDialog } from './Dialog';
import { LogoMark } from './Logo';
import { Menu } from './Menu';
import { NewWorkspaceForm } from './NewWorkspaceForm';
import { SearchDialog } from './SearchDialog';
import { ThemeMenu } from './ThemeMenu';
import { TreeView } from './TreeView';
import { useWorkspace } from './WorkspaceProvider';

export function Shell({ children }) {
  const { user, workspace, workspaces, shared, canEdit, change, createDocument } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const { documentId: openDocument } = useParams();
  const base = `/w/${workspace.id}`;
  const [dialog, setDialog] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readSetting('sidebar', 'open') === 'collapsed');

  const toggleSidebar = useCallback(
    () =>
      setCollapsed((current) => {
        saveSetting('sidebar', current ? 'open' : 'collapsed');
        return !current;
      }),
    [],
  );

  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDialog('search');
      }
      if ((event.metaKey || event.ctrlKey) && event.key === '\\') {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebar]);

  const navLink = (href, label, Icon) => (
    <Link className="nav-item" href={href} title={label} aria-current={pathname === href ? 'page' : undefined}>
      <Icon size={16} aria-hidden /> <span className="label">{label}</span>
    </Link>
  );

  return (
    <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
      <button className="icon-button drawer-toggle" aria-label="Open sidebar" onClick={() => setDrawerOpen(true)}>
        <PanelLeft size={18} />
      </button>
      {drawerOpen && <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} />}

      <aside className={`sidebar ${drawerOpen ? 'open' : ''}`} aria-label="Workspace">
        <div className="sidebar-head">
          <Link href={base} className="logo" aria-label="Intellinote home">
            <LogoMark /> <span className="label">Intellinote</span>
          </Link>
          <button
            className="icon-button collapse-toggle"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={`${collapsed ? 'Expand' : 'Collapse'} sidebar (Ctrl + \\)`}
            onClick={toggleSidebar}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
          <button className="icon-button drawer-close" aria-label="Close sidebar" onClick={() => setDrawerOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <Menu
          className="workspace-switch"
          label={`Workspace: ${workspace.name}. Switch workspace`}
          items={[
            ...workspaces.map((item) => ({
              label: item.name,
              checked: item.id === workspace.id,
              onSelect: () => router.push(`/w/${item.id}`),
            })),
            'divider',
            { label: 'New workspace', icon: Plus, onSelect: () => setDialog('workspace') },
          ]}
        >
          <span className="workspace-initial" aria-hidden>{workspace.name[0].toUpperCase()}</span>
          <span className="label truncate">{workspace.name}</span>
          <ChevronsUpDown className="label" size={15} aria-hidden />
        </Menu>

        {canEdit && (
          <button className="nav-item new-document" title="New document" onClick={() => createDocument()}>
            <FilePlus2 size={16} aria-hidden /> <span className="label">New document</span>
          </button>
        )}
        <button className="nav-item" title="Search (Ctrl + K)" onClick={() => setDialog('search')}>
          <Search size={16} aria-hidden /> <span className="label">Search</span>
          <kbd className="label">Ctrl K</kbd>
        </button>
        {navLink(base, 'All documents', Files)}

        <div className="tree-head">
          <h2>Folders and documents</h2>
          {canEdit && (
            <button className="icon-button" aria-label="New folder" title="New folder" onClick={() => setDialog('folder')}>
              <FolderPlus size={16} />
            </button>
          )}
        </div>
        <TreeView />
        {shared.length > 0 && (
          <section className="shared label" aria-labelledby="shared">
            <h2 id="shared">Shared with me</h2>
            <ul>
              {shared.map((document) => (
                <li key={document.id} className="tree-row">
                  <Link
                    className="tree-label"
                    href={`${base}/d/${document.id}`}
                    title={`From ${document.workspaceName}`}
                    aria-current={document.id === openDocument ? 'page' : undefined}
                  >
                    <FileText size={15} aria-hidden />
                    <span className="truncate">{titleOf(document)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <nav className="sidebar-foot" aria-label="Workspace pages">
          {navLink(`${base}/archive`, 'Archive', Archive)}
          {navLink(`${base}/settings`, 'People and settings', Users)}
          <ThemeMenu className="nav-item"><span className="label">Appearance</span></ThemeMenu>
          <Menu
            className="nav-item"
            label={`Account: ${user.name}`}
            items={[
              {
                label: 'Sign out',
                icon: LogOut,
                onSelect: async () => {
                  await api.post('/auth/logout').catch(() => {});
                  router.replace('/login');
                },
              },
            ]}
          >
            <Avatar user={user} size={22} /> <span className="label truncate">{user.name}</span>
          </Menu>
        </nav>
      </aside>

      <main className="main">{children}</main>

      {dialog === 'search' && <SearchDialog onClose={() => setDialog(null)} />}
      {dialog === 'workspace' && (
        <Dialog title="New workspace" onClose={() => setDialog(null)}>
          <NewWorkspaceForm onCreated={(created) => router.push(`/w/${created.id}`)} />
        </Dialog>
      )}
      {dialog === 'folder' && (
        <NameDialog
          title="New folder"
          action="Create folder"
          onSave={(name) => change(() => api.post(`/workspaces/${workspace.id}/folders`, { name }))}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

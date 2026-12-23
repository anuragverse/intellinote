'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { titleOf } from '@/lib/format';
import { Dialog } from './Dialog';
import { useWorkspace } from './WorkspaceProvider';

export function SearchDialog({ onClose }) {
  const { workspace } = useWorkspace();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState({ query: '', results: [], error: '' });

  useEffect(() => {
    const wanted = query.trim();
    if (!wanted) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { results } = await api.get(
          `/workspaces/${workspace.id}/search?q=${encodeURIComponent(wanted)}`,
          { signal: controller.signal },
        );
        setFound({ query: wanted, results, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setFound({ query: wanted, results: [], error: error.message });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, workspace.id]);

  const shown = query.trim() ? found : { query: '', results: [], error: '' };
  return (
    <Dialog title="Search documents" onClose={onClose} className="search">
      <input
        type="search"
        autoFocus
        aria-label="Search titles and text"
        placeholder="Search titles and text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div aria-live="polite">
        {shown.error && <p className="field-error">{shown.error}</p>}
        {shown.query && !shown.error && shown.results.length === 0 && <p>No documents match “{shown.query}”.</p>}
      </div>
      <ul className="search-results">
        {shown.results.map((result) => (
          <li key={result.id}>
            <Link href={`/w/${workspace.id}/d/${result.id}`} onClick={onClose}>
              <strong>{titleOf(result)}</strong>
              {result.snippet && <span>{result.snippet}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

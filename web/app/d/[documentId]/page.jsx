'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

export default function DocumentLinkPage({ params }) {
  const { documentId } = use(params);
  const router = useRouter();
  const [failure, setFailure] = useState('');

  useEffect(() => {
    Promise.all([api.get('/workspaces'), api.get(`/documents/${documentId}`)]).then(
      ([{ workspaces }, { document }]) => {
        const home = workspaces.find(({ id }) => id === document.workspaceId) ?? workspaces[0];
        router.replace(home ? `/w/${home.id}/d/${documentId}` : '/w');
      },
      (error) => {
        if (error.status === 401) router.replace(`/login?next=/d/${documentId}`);
        else if ([400, 404].includes(error.status)) {
          setFailure('It was deleted, or it has not been shared with your account.');
        } else setFailure(error.message);
      },
    );
  }, [documentId, router]);

  if (!failure) return null;
  return (
    <main className="notice">
      <h1>You cannot open this document</h1>
      <p>{failure}</p>
      <Link className="button" href="/w">Go to your notes</Link>
    </main>
  );
}

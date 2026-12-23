'use client';

import { use } from 'react';
import { WorkspaceProvider } from '@/components/WorkspaceProvider';
import { Shell } from '@/components/Shell';

export default function WorkspaceLayout({ params, children }) {
  const { workspaceId } = use(params);
  return (
    <WorkspaceProvider key={workspaceId} workspaceId={workspaceId}>
      <Shell>{children}</Shell>
    </WorkspaceProvider>
  );
}

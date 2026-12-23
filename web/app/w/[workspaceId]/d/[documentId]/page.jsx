'use client';

import { use } from 'react';
import { DocumentScreen } from '@/components/DocumentScreen';

export default function DocumentPage({ params }) {
  const { documentId } = use(params);
  return <DocumentScreen key={documentId} documentId={documentId} />;
}

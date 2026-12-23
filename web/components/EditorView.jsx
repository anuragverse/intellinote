'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { api } from '@/lib/api';
import { buildExtensions, resolveRange, trackRange } from '@/lib/editor';
import { AiPanel } from './AiPanel';
import { MarginTabs } from './MarginTabs';
import { ImageBubble, TextBubble } from './Bubbles';
import { Toolbar } from './Toolbar';
import { useToast } from './Toast';
import { useWorkspace } from './WorkspaceProvider';

export function EditorView({ documentId, provider, editable, titleField }) {
  const { user, features } = useWorkspace();
  const toast = useToast();
  const sheet = useRef();
  const [uploads, setUploads] = useState(0);
  const [aiRequest, setAiRequest] = useState(null);

  const uploadRef = useRef(() => {});
  const editor = useEditor({
    extensions: buildExtensions({
      provider,
      user,
      onFiles: (files, position) => uploadRef.current(files, position),
    }),
    editable,
    immediatelyRender: false,
    editorProps: { attributes: { 'aria-label': 'Document', role: 'textbox', 'aria-multiline': 'true' } },
  });

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  const upload = useCallback(
    async (files, position) => {
      if (!features.images) {
        toast.show('Image uploads are off. Add the CLOUDINARY_ settings on the server.', 'error');
        return;
      }
      const tracked = trackRange(editor, { from: position, to: position });
      for (const file of files) {
        setUploads((count) => count + 1);
        try {
          const form = new FormData();
          form.append('image', file);
          const { image } = await api.post(`/documents/${documentId}/images`, form);
          if (editor.isDestroyed) return;
          const at = resolveRange(editor, tracked)?.to ?? editor.state.doc.content.size;
          editor.commands.insertContentAt(at, {
            type: 'image',
            attrs: { src: image.url, imageId: image.id, width: image.width, height: image.height, alt: '' },
          });
        } catch (error) {
          toast.error(error);
        } finally {
          setUploads((count) => count - 1);
        }
      }
    },
    [documentId, editor, features.images, toast],
  );
  useEffect(() => {
    uploadRef.current = upload;
  }, [upload]);

  const askAi = useCallback((request = {}) => setAiRequest({ ...request, key: Date.now() }), []);

  function writeBelow(event) {
    if (event.target !== event.currentTarget || !editor?.isEditable) return;
    event.preventDefault();
    const last = editor.state.doc.lastChild;
    const end = editor.state.doc.content.size;
    if (last?.type.name === 'paragraph' && last.content.size === 0) editor.commands.focus('end');
    else editor.chain().insertContentAt(end, { type: 'paragraph' }).focus('end').run();
  }

  if (!editor) return <div className="desk" />;
  return (
    <>
      {editable && (
        <Toolbar editor={editor} uploading={uploads > 0} onUpload={upload} onAskAi={() => askAi()} aiOpen={Boolean(aiRequest)} />
      )}
      <div className={`workspace-area ${aiRequest ? 'with-panel' : ''}`}>
        <div className="desk">
          <article className="sheet" ref={sheet}>
            {titleField}
            <EditorContent editor={editor} className="editor" />
            <div className="below" onMouseDown={writeBelow} />
            <MarginTabs editor={editor} provider={provider} sheet={sheet} userId={user.id} />
          </article>
          {editable && !aiRequest && <TextBubble editor={editor} onAskAi={askAi} />}
          {editable && !aiRequest && <ImageBubble editor={editor} onAskAi={askAi} />}
        </div>
        {aiRequest && editable && (
          <AiPanel editor={editor} documentId={documentId} request={aiRequest} onClose={() => setAiRequest(null)} />
        )}
      </div>
    </>
  );
}

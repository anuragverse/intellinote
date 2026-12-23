'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditorState } from '@tiptap/react';
import { LoaderCircle, X } from 'lucide-react';
import { api } from '@/lib/api';
import {
  findImage, insertMarkdownBelow, markdownToHtml, replaceWithMarkdown, resolveRange, selectedImage,
  setImageAlt, trackRange,
} from '@/lib/editor';
import { useToast } from './Toast';
import { useWorkspace } from './WorkspaceProvider';

const SELECTION_ACTIONS = { improve: 'Improve', grammar: 'Fix grammar', shorten: 'Shorten', expand: 'Expand' };
const DOCUMENT_ACTIONS = { summarize: 'Summarize', continue: 'Continue writing', tasks: 'List action items' };
const IMAGE_ACTIONS = { alt: 'Write alt text', describe: 'Describe', extract: 'Copy out text' };
const IDLE = { status: 'idle' };

export function AiPanel({ editor, documentId, request, onClose }) {
  const { features } = useWorkspace();
  const toast = useToast();
  const [prompt, setPrompt] = useState('');
  const [job, setJob] = useState(IDLE);
  const controller = useRef(null);
  const input = useRef();

  const target = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const { from, to } = state.selection;
      const imageId = selectedImage(state)?.imageId;
      if (imageId) return { type: 'image', imageId };
      const text = state.doc.textBetween(from, to, '\n');
      return text.trim() ? { type: 'selection', text } : { type: 'document' };
    },
  });

  const run = useCallback(
    async ({ action, text = '', imageId = null }) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      const { from, to } = editor.state.selection;
      const selection = imageId ? '' : editor.state.doc.textBetween(from, to, '\n');
      const base = {
        action,
        imageId,
        text,
        range: trackRange(editor, { from, to }),
        hasSelection: Boolean(selection.trim()) && !(action in DOCUMENT_ACTIONS),
      };
      setJob({ ...base, status: 'running' });
      try {
        const { text: result } = imageId
          ? await api.post(`/images/${imageId}/analyze`, { action, question: text }, { signal: current.signal })
          : await api.post(`/documents/${documentId}/ai`, { action, selection, prompt: text }, { signal: current.signal });
        setJob({ ...base, status: 'done', result });
      } catch (error) {
        if (!current.signal.aborted) setJob({ ...base, status: 'failed', message: error.message });
      }
    },
    [documentId, editor],
  );

  const handled = useRef(null);
  useEffect(() => {
    if (handled.current === request.key) return;
    handled.current = request.key;
    if (!features.ai) return;
    if (request.imageId && request.imageAction) run({ action: request.imageAction, imageId: request.imageId });
    else if (request.action) run({ action: request.action });
    else input.current?.focus();
  }, [request, features.ai, run]);
  useEffect(
    () => () => {
      controller.current?.abort();
      handled.current = null; // React remounts effects in development. Let the request start again.
    },
    [],
  );

  const html = useMemo(
    () => (job.status === 'done' && job.action !== 'alt' ? markdownToHtml(editor, job.result) : ''),
    [editor, job],
  );

  function apply(place) {
    if (place === 'alt') {
      if (!setImageAlt(editor, job.imageId, job.result)) return toast.show('That image is no longer in the document.', 'error');
      toast.show('Alt text saved');
    } else {
      const image = job.imageId && findImage(editor, job.imageId);
      const range = resolveRange(editor, job.range);
      if (place === 'replace') {
        if (!range || range.from === range.to) {
          return toast.show('The text you selected was deleted. Insert the answer below instead.', 'error');
        }
        replaceWithMarkdown(editor, range, job.result);
      } else {
        const end = editor.state.doc.content.size;
        const goesLast = job.action in DOCUMENT_ACTIONS;
        const at = image ? image.position + image.node.nodeSize : goesLast ? end : (range?.to ?? end);
        insertMarkdownBelow(editor, at, job.result);
      }
    }
    setJob(IDLE);
    setPrompt('');
  }

  const heading = { selection: 'the selected text', image: 'the selected image', document: 'this document' }[target.type];
  const actions = { selection: SELECTION_ACTIONS, image: IMAGE_ACTIONS, document: DOCUMENT_ACTIONS }[target.type];

  return (
    <aside className="ai-panel" aria-labelledby="ai-title">
      <header>
        <h2 id="ai-title">Ask AI</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={17} /></button>
      </header>

      {!features.ai ? (
        <p>AI is off. Add <code>GEMINI_API_KEY</code> to <code>server/.env</code> and restart the server.</p>
      ) : (
        <>
          <p className="ai-target">
            About <mark>{heading}</mark>
          </p>
          <div className="ai-actions">
            {Object.entries(actions).map(([action, label]) => (
              <button key={action} type="button" className="button small" disabled={job.status === 'running'}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => run({ action, imageId: target.imageId })}>
                {label}
              </button>
            ))}
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (prompt.trim()) run({ action: 'ask', text: prompt, imageId: target.imageId });
            }}
          >
            <label>
              {target.type === 'image' ? 'Or ask about the image' : 'Or write your own request'}
              <textarea
                ref={input}
                rows={3}
                maxLength={target.type === 'image' ? 1000 : 2000}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form.requestSubmit();
                  }
                }}
              />
            </label>
            <button className="button primary" disabled={!prompt.trim() || job.status === 'running'}>Ask</button>
          </form>

          <div className="ai-result" aria-live="polite">
            {job.status === 'running' && (
              <p className="ai-wait">
                <LoaderCircle className="spin" size={16} aria-hidden /> Working on it
                <button type="button" className="button small" onClick={() => { controller.current.abort(); setJob(IDLE); }}>
                  Stop
                </button>
              </p>
            )}
            {job.status === 'failed' && (
              <>
                <p className="field-error" role="alert">{job.message}</p>
                <button type="button" className="button small" onClick={() => run(job)}>Try again</button>
              </>
            )}
            {job.status === 'done' && (
              <>
                {job.action === 'alt' ? (
                  <p className="ai-answer">{job.result}</p>
                ) : (
                  // Built from the editor's own schema, so only its node types and attributes appear.
                  <div className="ai-answer editor-content" dangerouslySetInnerHTML={{ __html: html }} />
                )}
                <div className="ai-apply">
                  {job.action === 'alt' && <button type="button" className="button primary" onClick={() => apply('alt')}>Save alt text</button>}
                  {job.hasSelection && <button type="button" className="button primary" onClick={() => apply('replace')}>Replace selection</button>}
                  {job.action !== 'alt' && (
                    <button type="button" className={`button ${job.hasSelection ? '' : 'primary'}`} onClick={() => apply('below')}>
                      {job.action in DOCUMENT_ACTIONS ? 'Add to end' : 'Insert below'}
                    </button>
                  )}
                  <button type="button" className="button" onClick={() => setJob(IDLE)}>Discard</button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
}

'use client';

import { BubbleMenu } from '@tiptap/react/menus';
import { Sparkles } from 'lucide-react';
import { selectedImage } from '@/lib/editor';

// Phones show their own copy and paste menu above a selection, so ours goes below it.
const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
const options = { placement: isTouch ? 'bottom' : 'top', offset: isTouch ? 16 : 8, flip: !isTouch, shift: { padding: 8 } };

export function TextBubble({ editor, onAskAi }) {
  const action = (name, label) => (
    <button type="button" onClick={() => onAskAi({ action: name })}>{label}</button>
  );
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="textBubble"
      options={options}
      className="bubble"
      shouldShow={({ state, from, to, editor: current }) =>
        from !== to && !selectedImage(state) && current.isEditable && !current.isActive('codeBlock') &&
        state.doc.textBetween(from, to).trim().length > 0
      }
    >
      <Sparkles size={15} aria-hidden />
      {action('improve', 'Improve')}
      {action('grammar', 'Fix grammar')}
      {action('shorten', 'Shorten')}
      {action('expand', 'Expand')}
      <button type="button" onClick={() => onAskAi({})}>Ask…</button>
    </BubbleMenu>
  );
}

export function ImageBubble({ editor, onAskAi }) {
  const ask = (action, label) => (
    <button type="button" onClick={() => onAskAi({ imageId: selectedImage(editor.state)?.imageId, imageAction: action })}>
      {label}
    </button>
  );
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="imageBubble"
      options={options}
      className="bubble"
      shouldShow={({ state, editor: current }) => current.isEditable && Boolean(selectedImage(state)?.imageId)}
    >
      <Sparkles size={15} aria-hidden />
      {ask('alt', 'Write alt text')}
      {ask('describe', 'Describe')}
      {ask('extract', 'Copy out text')}
      {ask(null, 'Ask…')}
    </BubbleMenu>
  );
}

'use client';

import { useRef, useState } from 'react';
import { useEditorState } from '@tiptap/react';
import {
  Baseline, Ban, Bold, ChevronDown, Code, Highlighter, ImagePlus, Italic, Link2, List, ListChecks, ListOrdered, LoaderCircle,
  Minus, Pencil, Quote, Redo2, Sparkles, SquareCode, Strikethrough, Underline, Undo2,
} from 'lucide-react';
import { HIGHLIGHTS, insertDrawing, TEXT_COLORS } from '@/lib/editor';
import { Dialog } from './Dialog';
import { Menu } from './Menu';

const BLOCKS = [
  { label: 'Text', is: ['paragraph'], set: (chain) => chain.setParagraph() },
  ...[1, 2, 3].map((level) => ({
    label: `Heading ${level}`,
    is: ['heading', { level }],
    set: (chain) => chain.setHeading({ level }),
  })),
];

const MARKS = [
  ['bold', 'Bold', Bold, (chain) => chain.toggleBold()],
  ['italic', 'Italic', Italic, (chain) => chain.toggleItalic()],
  ['underline', 'Underline', Underline, (chain) => chain.toggleUnderline()],
  ['strike', 'Strikethrough', Strikethrough, (chain) => chain.toggleStrike()],
  ['code', 'Inline code', Code, (chain) => chain.toggleCode()],
];
const NODES = [
  ['bulletList', 'Bulleted list', List, (chain) => chain.toggleBulletList()],
  ['orderedList', 'Numbered list', ListOrdered, (chain) => chain.toggleOrderedList()],
  ['taskList', 'Task list', ListChecks, (chain) => chain.toggleTaskList()],
  ['blockquote', 'Quote', Quote, (chain) => chain.toggleBlockquote()],
  ['codeBlock', 'Code block', SquareCode, (chain) => chain.toggleCodeBlock()],
];

const colorItems = (editor, mark, names, current) => [
  ...Object.entries(names).map(([color, label]) => ({
    label,
    icon: () => <span className="swatch" data-swatch={`${mark}-${color}`} />,
    checked: current === color,
    onSelect: () => editor.chain().focus().setMark(mark, { color }).run(),
  })),
  { label: 'None', icon: Ban, checked: !current, onSelect: () => editor.chain().focus().unsetMark(mark).run() },
];

export function Toolbar({ editor, uploading, onUpload, onAskAi, aiOpen }) {
  const fileInput = useRef();
  const [linking, setLinking] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      block: BLOCKS.find(({ is }) => current.isActive(...is))?.label ?? 'Text',
      active: [...MARKS, ...NODES].map(([name]) => name).concat('link').filter((name) => current.isActive(name)),
      highlight: current.isActive('highlight') ? current.getAttributes('highlight').color : null,
      textColor: current.isActive('textColor') ? current.getAttributes('textColor').color : null,
      words: current.state.doc.textBetween(0, current.state.doc.content.size, ' ', ' ').match(/\S+/g)?.length ?? 0,
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
      canLink: !current.state.selection.empty || current.isActive('link'),
    }),
  });

  const button = ([name, label, Icon, command]) => (
    <button
      key={name}
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      aria-pressed={state.active.includes(name)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => command(editor.chain().focus()).run()}
    >
      <Icon size={16} />
    </button>
  );
  const step = (label, Icon, enabled, command) => (
    <button type="button" className="icon-button" aria-label={label} title={label} disabled={!enabled} onClick={command}>
      <Icon size={16} />
    </button>
  );

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <div className="toolbar-tools">
      {step('Undo', Undo2, state.canUndo, () => editor.chain().focus().undo().run())}
      {step('Redo', Redo2, state.canRedo, () => editor.chain().focus().redo().run())}
      <span className="gap" />
      <Menu
        className="block-menu"
        label={`Text style: ${state.block}`}
        items={BLOCKS.map(({ label, set }) => ({
          label,
          checked: label === state.block,
          onSelect: () => set(editor.chain().focus()).run(),
        }))}
      >
        {state.block} <ChevronDown size={14} aria-hidden />
      </Menu>
      {MARKS.map(button)}
      <button
        type="button"
        className="icon-button"
        aria-label="Link"
        title={state.canLink ? 'Link' : 'Select text to link'}
        aria-pressed={state.active.includes('link')}
        disabled={!state.canLink}
        onClick={() => setLinking(true)}
      >
        <Link2 size={16} />
      </button>
      <Menu className={`icon-button ${state.highlight ? 'is-on' : ''}`} label="Highlight text" items={colorItems(editor, 'highlight', HIGHLIGHTS, state.highlight)}>
        <Highlighter size={16} />
      </Menu>
      <Menu className={`icon-button ${state.textColor ? 'is-on' : ''}`} label="Text color" items={colorItems(editor, 'textColor', TEXT_COLORS, state.textColor)}>
        <Baseline size={16} />
      </Menu>
      <span className="gap" />
      {NODES.map(button)}
      {step('Divider', Minus, true, () => editor.chain().focus().setHorizontalRule().run())}
      <button type="button" className="draw-button" onClick={() => insertDrawing(editor)}>
        <Pencil size={15} aria-hidden /> Draw
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={uploading ? 'Uploading image' : 'Insert image'}
        title={uploading ? 'Uploading image' : 'Insert image'}
        disabled={uploading}
        onClick={() => fileInput.current.click()}
      >
        {uploading ? <LoaderCircle className="spin" size={16} /> : <ImagePlus size={16} />}
      </button>
      <input
        ref={fileInput}
        type="file"
        hidden
        multiple
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(event) => {
          onUpload([...event.target.files], editor.state.selection.to);
          event.target.value = '';
        }}
      />
      </div>
      <span className="word-count">{state.words} {state.words === 1 ? 'word' : 'words'}</span>
      <button type="button" className="ask-ai" aria-pressed={aiOpen} onMouseDown={(event) => event.preventDefault()} onClick={onAskAi}>
        <Sparkles size={15} aria-hidden /> <span className="wide-only">Ask</span> AI
      </button>
      {linking && <LinkDialog editor={editor} onClose={() => setLinking(false)} />}
    </div>
  );
}

function LinkDialog({ editor, onClose }) {
  const current = editor.getAttributes('link').href ?? '';
  const [href, setHref] = useState(current);
  const [error, setError] = useState('');
  const chain = () => editor.chain().focus().extendMarkRange('link');

  function save(event) {
    event.preventDefault();
    const url = /^[a-z][a-z\d+.-]*:/i.test(href.trim()) ? href.trim() : `https://${href.trim()}`;
    if (!URL.canParse(url) || !/^(https?|mailto|tel):/i.test(url)) {
      return setError('Enter a web address, such as example.com.');
    }
    onClose();
    chain().setLink({ href: url }).run();
  }

  return (
    <Dialog title={current ? 'Edit link' : 'Add link'} onClose={onClose}>
      <form onSubmit={save}>
        <label>
          Web address
          <input autoFocus required value={href} onChange={(event) => setHref(event.target.value)} placeholder="example.com" />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          {current && (
            <button type="button" className="button" onClick={() => { onClose(); chain().unsetLink().run(); }}>
              Remove link
            </button>
          )}
          <button className="button primary">Save link</button>
        </div>
      </form>
    </Dialog>
  );
}

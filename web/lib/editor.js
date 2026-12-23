import { Extension, generateHTML, Mark, mergeAttributes, Node } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder, Selection } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { uuidv4 } from 'lib0/random';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap';
import { DrawingView } from '@/components/DrawingView';

const NoteImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      imageId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-image-id'),
        renderHTML: ({ imageId }) => (imageId ? { 'data-image-id': imageId } : {}),
      },
    };
  },
});

export const HIGHLIGHTS = { yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink', orange: 'Orange' };
export const TEXT_COLORS = { blue: 'Blue', red: 'Red', green: 'Green', orange: 'Orange', purple: 'Purple' };

const colorMark = (name, tag, names) =>
  Mark.create({
    name,
    addAttributes: () => ({
      color: {
        default: Object.keys(names)[0],
        parseHTML: (element) => {
          const color = element.getAttribute(`data-${name}`);
          return color in names ? color : Object.keys(names)[0];
        },
        renderHTML: ({ color }) => ({ [`data-${name}`]: color }),
      },
    }),
    parseHTML: () => [{ tag: `${tag}[data-${name}]` }],
    renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
  });

const Drawing = Node.create({
  name: 'drawing',
  group: 'block',
  atom: true,
  addOptions: () => ({ provider: null }),
  addAttributes: () => ({
    drawingId: { default: null, parseHTML: (element) => element.getAttribute('data-drawing'), renderHTML: ({ drawingId }) => ({ 'data-drawing': drawingId }) },
    height: { default: 320, parseHTML: (element) => Number(element.getAttribute('data-height')) || 320, renderHTML: ({ height }) => ({ 'data-height': height }) },
  }),
  parseHTML: () => [{ tag: 'div[data-drawing]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes)],
  addNodeView: () => ReactNodeViewRenderer(DrawingView, { stopEvent: () => true }),
});

export function insertDrawing(editor) {
  const { $to } = editor.state.selection;
  const at = $to.depth > 0 ? $to.after(1) : $to.pos;
  return editor
    .chain()
    .insertContentAt(at, [{ type: 'drawing', attrs: { drawingId: uuidv4() } }, { type: 'paragraph' }])
    .run();
}

const contentExtensions = [
  colorMark('highlight', 'mark', HIGHLIGHTS),
  colorMark('textColor', 'span', TEXT_COLORS),
  StarterKit.configure({
    // Collaboration brings its own undo, which only reverts your own edits.
    undoRedo: false,
    // Every open copy would add its own trailing paragraph, and they would pile up.
    trailingNode: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, defaultProtocol: 'https' },
    dropcursor: { color: 'var(--pen)', width: 2 },
  }),
  NoteImage,
  TaskList,
  TaskItem.configure({ nested: true }),
  Markdown,
];

const ImageFiles = Extension.create({
  name: 'imageFiles',
  addOptions: () => ({ onFiles: () => {} }),
  addProseMirrorPlugins() {
    const { editor, options } = this;
    const imagesIn = (transfer) => [...(transfer?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    return [
      new Plugin({
        props: {
          handlePaste(view, event) {
            const files = imagesIn(event.clipboardData);
            // Office apps attach a picture of copied text. Prefer the text.
            if (!files.length || event.clipboardData.getData('text/plain')) return false;
            if (editor.isEditable) options.onFiles(files, view.state.selection.to);
            return true;
          },
          handleDrop(view, event, slice, moved) {
            const files = moved ? [] : imagesIn(event.dataTransfer);
            if (!files.length) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
            if (editor.isEditable) options.onFiles(files, at ?? view.state.doc.content.size);
            return true;
          },
        },
      }),
    ];
  },
});

/** Shows a stored version. The provider here is only a document, with no connection behind it. */
export const buildPreviewExtensions = (provider) => [
  ...contentExtensions,
  Drawing.configure({ provider }),
  Collaboration.configure({ document: provider.doc }),
];

export function buildExtensions({ provider, user, onFiles }) {
  return [
    ...contentExtensions,
    Placeholder.configure({ placeholder: 'Start writing, or paste an image' }),
    Selection.configure({ className: 'kept-selection' }),
    ImageFiles.configure({ onFiles }),
    Drawing.configure({ provider }),
    Collaboration.configure({ document: provider.doc }),
    CollaborationCaret.configure({
      provider,
      user: { id: user.id, name: user.name, color: user.color },
      render: ({ id, name, color }) => {
        const caret = document.createElement('span');
        caret.className = 'caret';
        caret.dataset.userId = id;
        caret.style.setProperty('--tab', color);
        const label = document.createElement('span');
        label.className = 'caret-name';
        label.textContent = name;
        caret.append(label);
        return caret;
      },
    }),
  ];
}

const binding = (editor) => ySyncPluginKey.getState(editor.state);

/** Plain positions go stale as soon as someone types earlier in the document. These do not. */
export function trackRange(editor, { from, to }) {
  const { type, binding: { mapping } } = binding(editor);
  return [from, to].map((position) => absolutePositionToRelativePosition(position, type, mapping));
}

export function resolveRange(editor, tracked) {
  const { doc, type, binding: { mapping } } = binding(editor);
  const [from, to] = tracked.map((position) =>
    relativePositionToAbsolutePosition(doc, type, position, mapping),
  );
  if (from === null || to === null || from > to) return null;
  return { from, to };
}

export const markdownToHtml = (editor, markdown) =>
  generateHTML(editor.markdown.parse(markdown), contentExtensions);

export function replaceWithMarkdown(editor, range, markdown) {
  const blocks = editor.markdown.parse(markdown).content ?? [];
  const from = editor.state.doc.resolve(range.from);
  const to = editor.state.doc.resolve(range.to);
  const isInline = blocks.length === 1 && blocks[0].type === 'paragraph';
  const content = isInline && from.sameParent(to) ? (blocks[0].content ?? []) : blocks;
  return editor.chain().focus().insertContentAt(range, content).run();
}

export function insertMarkdownBelow(editor, position, markdown) {
  const { doc } = editor.state;
  const resolved = doc.resolve(Math.min(position, doc.content.size));
  const at = resolved.depth > 0 ? resolved.after(1) : resolved.pos;
  return editor.chain().focus().insertContentAt(at, editor.markdown.parse(markdown).content ?? []).run();
}

export function findImage(editor, imageId) {
  let found = null;
  editor.state.doc.descendants((node, position) => {
    if (node.type.name === 'image' && node.attrs.imageId === imageId) found ??= { node, position };
    return !found;
  });
  return found;
}

export function setImageAlt(editor, imageId, alt) {
  const image = findImage(editor, imageId);
  if (!image) return false;
  return editor.commands.command(({ tr }) => {
    tr.setNodeAttribute(image.position, 'alt', alt);
    return true;
  });
}

export const selectedImage = (state) =>
  state.selection instanceof NodeSelection && state.selection.node.type.name === 'image'
    ? state.selection.node.attrs
    : null;

import * as Y from 'yjs';

const FRAGMENT = 'default';

const OBJECT_ID = /^[a-f\d]{24}$/i;

export function readContent(doc) {
  const lines = [];
  const imageIds = new Set();

  const visit = (node) => {
    if (node instanceof Y.XmlText) {
      return node
        .toDelta()
        .map(({ insert }) => (typeof insert === 'string' ? insert : ''))
        .join('');
    }
    if (node.nodeName === 'image') {
      const id = node.getAttribute('imageId');
      if (OBJECT_ID.test(id ?? '')) imageIds.add(id);
      const alt = node.getAttribute('alt');
      if (alt) lines.push(`[Image: ${alt}]`);
      return '';
    }
    if (node.nodeName === 'hardBreak') return '\n';

    let inline = '';
    for (const child of node.toArray()) inline += visit(child);
    if (inline.trim()) lines.push(inline);
    return '';
  };

  for (const child of doc.getXmlFragment(FRAGMENT).toArray()) visit(child);
  return { text: lines.join('\n'), imageIds: [...imageIds] };
}

const drawingNames = (doc) => [...doc.share.keys()].filter((name) => name.startsWith('drawing:'));

/**
 * Makes `doc` read like `source`. The old content is replaced with fresh copies as one ordinary
 * edit, because merging an older state into a CRDT would change nothing.
 */
export function replaceContent(doc, source, origin) {
  doc.transact(() => {
    const fragment = doc.getXmlFragment(FRAGMENT);
    fragment.delete(0, fragment.length);
    fragment.insert(0, source.getXmlFragment(FRAGMENT).toArray().map((node) => node.clone()));
    for (const name of drawingNames(source)) {
      const strokes = doc.getArray(name);
      strokes.delete(0, strokes.length);
      strokes.push(source.getArray(name).toArray());
    }
  }, origin);
}

const idOrNull = (value) => (value ? String(value) : null);

export const folderView = (folder) => ({
  id: String(folder._id),
  name: folder.name,
  parentId: idOrNull(folder.parent),
});

export const documentView = (document) => ({
  id: String(document._id),
  workspaceId: String(document.workspace),
  title: document.title,
  folderId: idOrNull(document.folder),
  archivedAt: document.archivedAt,
  editedAt: document.editedAt,
  editedBy: document.editedBy?.name ?? null,
});

export const imageView = (image) => ({
  id: String(image._id),
  url: image.url,
  width: image.width,
  height: image.height,
});

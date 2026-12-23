export function groupByParent({ folders, documents }) {
  const group = (items, key) => {
    const map = new Map();
    for (const item of items) map.set(item[key], [...(map.get(item[key]) ?? []), item]);
    return map;
  };
  return { folders: group(folders, 'parentId'), documents: group(documents, 'folderId') };
}

export function subtreeIds(folders, folderId) {
  const ids = new Set([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

export function pathTo(folders, folderId) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path = [];
  for (let folder = byId.get(folderId); folder; folder = byId.get(folder.parentId)) path.unshift(folder);
  return path;
}

interface Node {
  name: string;
  children: Map<string, Node>;
}

/** Draws zip paths as a folder tree, keeping the order the paths came in. */
export function treeLines(paths: string[]): string[] {
  const root: Node = { name: '', children: new Map() };
  for (const p of paths) {
    let at = root;
    for (const part of p.split('/')) {
      if (!at.children.has(part)) at.children.set(part, { name: part, children: new Map() });
      at = at.children.get(part)!;
    }
  }
  const out: string[] = [];
  const walk = (n: Node, prefix: string) => {
    const kids = [...n.children.values()];
    kids.forEach((k, i) => {
      const last = i === kids.length - 1;
      out.push(`${prefix}${last ? '└─' : '├─'} ${k.name}${k.children.size ? '/' : ''}`);
      walk(k, prefix + (last ? '   ' : '│  '));
    });
  };
  walk(root, '');
  return out;
}

/** A folder of the zip, for choosing what goes in: its subfolders and its files, in zip order. */
export interface TreeNode<T> {
  name: string;
  /** The folder's path in the zip, e.g. "Machine Verification/EPSON". */
  key: string;
  folders: TreeNode<T>[];
  files: { name: string; value: T }[];
}

/** Groups "Folder/Subfolder/File.jpg" paths into folders, keeping the order they came in. */
export function buildTree<T>(entries: { path: string; value: T }[]): TreeNode<T> {
  const root: TreeNode<T> = { name: '', key: '', folders: [], files: [] };
  for (const { path, value } of entries) {
    const parts = path.split('/');
    const file = parts.pop() ?? '';
    let at = root;
    for (const part of parts) {
      const key = at.key ? `${at.key}/${part}` : part;
      let next = at.folders.find((f) => f.key === key);
      if (!next) at.folders.push((next = { name: part, key, folders: [], files: [] }));
      at = next;
    }
    at.files.push({ name: file, value });
  }
  return root;
}

/** Every file under a folder, subfolders included. */
export function filesUnder<T>(n: TreeNode<T>): T[] {
  return [...n.files.map((f) => f.value), ...n.folders.flatMap(filesUnder)];
}

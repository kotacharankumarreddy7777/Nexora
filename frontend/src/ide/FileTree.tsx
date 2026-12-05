import React, { useState } from 'react';
import { ChevronDown, ChevronRight, File, Folder, FolderOpen } from 'lucide-react';
import type { TreeNode } from './agentClient';

function TreeItem({ node, depth, active, onOpen, onDropTo, draggingRef }: {
  node: TreeNode;
  depth: number;
  active: string;
  onOpen: (path: string) => void;
  onDropTo: (targetDir: string, draggedPath: string) => void;
  draggingRef: React.MutableRefObject<string | null>;
}) {
  const [open, setOpen] = useState(depth < 2);
  const indent = 14 + depth * 14;
  if (node.type === 'directory') {
    return (
      <div>
        <button
          className="tree-dir"
          style={{ paddingLeft: indent }}
          draggable
          onDragStart={() => { draggingRef.current = node.path; }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const src = draggingRef.current; if (src && src !== node.path) onDropTo(node.path, src); draggingRef.current = null; }}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {open ? <FolderOpen size={14} /> : <Folder size={14} />}
          <span>{node.name}</span>
        </button>
        {open && (node.children || []).map((c) => (
          <TreeItem key={c.path} node={c} depth={depth + 1} active={active} onOpen={onOpen} onDropTo={onDropTo} draggingRef={draggingRef} />
        ))}
      </div>
    );
  }
  return (
    <button
      className={'file-item tree-file ' + (active === node.path ? 'selected' : '')}
      style={{ paddingLeft: indent + 16 }}
      draggable
      onDragStart={() => { draggingRef.current = node.path; }}
      onDragEnd={() => { draggingRef.current = null; }}
      onClick={() => onOpen(node.path)}
      title={node.path}
    >
      <File size={13} />
      <span>{node.name}</span>
    </button>
  );
}

export function FileTree({ tree, active, onOpen, onDropTo }: {
  tree: TreeNode[];
  active: string;
  onOpen: (path: string) => void;
  onDropTo: (targetDir: string, draggedPath: string) => void;
}) {
  const draggingRef = React.useRef<string | null>(null);
  if (!tree.length) return <p className="muted" style={{ padding: '8px 6px', fontSize: 10 }}>Empty folder.</p>;
  return (
    <div>
      {tree.map((n) => (
        <TreeItem key={n.path} node={n} depth={0} active={active} onOpen={onOpen} onDropTo={onDropTo} draggingRef={draggingRef} />
      ))}
    </div>
  );
}

export function flattenFiles(tree: TreeNode[], out: string[] = []): string[] {
  for (const n of tree) {
    if (n.type === 'file') out.push(n.path);
    if (n.children) flattenFiles(n.children, out);
  }
  return out;
}

export function findNode(tree: TreeNode[], path: string): TreeNode | null {
  for (const n of tree) {
    if (n.path === path) return n;
    if (n.children) { const hit = findNode(n.children, path); if (hit) return hit; }
  }
  return null;
}

export function parentDir(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(0, idx) : '';
}

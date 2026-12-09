// Christmas-tree layout (D17). Pure: no DOM.
// Rows have capacity 1, 3, 5, … A child is never on its parent's row.
// A level wider than the row wraps into the next band. A trunk sits under the tree.

function rowCap(row) {
  return 2 * row + 1;
}

export function layoutTree(nodes, { xGap = 36, yGap = 56, pad = 48 } = {}) {
  const byId = new Map();
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n || n.id == null || byId.has(n.id)) continue;
    byId.set(n.id, { id: n.id, parentId: n.parentId ?? null, children: [] });
  }

  let root = null;
  for (const n of byId.values()) if (n.parentId == null && !root) root = n;
  for (const n of byId.values()) {
    if (n === root) continue;
    if (n.parentId != null && byId.has(n.parentId)) byId.get(n.parentId).children.push(n);
    else if (root) {
      // Orphan (parent missing or a second root): hang it under the star instead of dropping it.
      n.parentId = root.id;
      root.children.push(n);
    }
  }

  const emptyTrunk = { x: 140, y: 120, w: 28, h: 36 };
  if (!root) return { width: 320, height: 200, placed: [], trunk: emptyTrunk, rows: [] };

  for (const n of byId.values()) {
    n.children.sort((a, b) => String(a.id).localeCompare(String(b.id), 'pl'));
  }

  const rows = [];
  const rowOf = new Map();

  function place(node, minRow) {
    let r = Math.max(0, minRow);
    for (;;) {
      while (rows.length <= r) rows.push([]);
      const parentRow = node.parentId != null ? rowOf.get(node.parentId) : -1;
      if (r !== parentRow && rows[r].length < rowCap(r)) {
        rows[r].push(node);
        rowOf.set(node.id, r);
        return;
      }
      r += 1;
    }
  }

  place(root, 0);
  const queue = [root];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const parent = queue[qi];
    const parentRow = rowOf.get(parent.id);
    for (const child of parent.children) {
      place(child, parentRow + 1);
      queue.push(child);
    }
  }

  let maxCount = 1;
  for (const row of rows) maxCount = Math.max(maxCount, row.length);
  const width = pad * 2 + Math.max(1, maxCount - 1) * xGap;
  const placed = [];

  // Fewer crossings: order each row by its parents' x (parents always sit in earlier rows, already placed).
  const xOf = new Map();
  const orderOf = new Map();
  rows.forEach((row, r) => {
    row.forEach((n, i) => orderOf.set(n.id, i));
    if (r > 0) {
      row.sort((a, b) => (xOf.get(a.parentId) ?? 0) - (xOf.get(b.parentId) ?? 0) || orderOf.get(a.id) - orderOf.get(b.id));
    }
    const y = pad + r * yGap;
    const cap = rowCap(r);
    const rowWidth = Math.max(0, cap - 1) * xGap;
    const used = Math.max(0, row.length - 1) * xGap;
    const start = (width - rowWidth) / 2 + (rowWidth - used) / 2;
    row.forEach((node, i) => {
      const x = row.length === 1 ? width / 2 : start + i * xGap;
      xOf.set(node.id, x);
      placed.push({ id: node.id, parentId: node.parentId, x, y, row: r });
    });
  });

  const lastY = placed.reduce((m, p) => Math.max(m, p.y), pad);
  const trunk = { x: width / 2 - 14, y: lastY + yGap * 0.55, w: 28, h: 36 };
  return {
    width,
    height: trunk.y + trunk.h + pad,
    placed,
    trunk,
    rows: rows.map((row) => row.map((n) => n.id)),
  };
}

/**
 * Above `maxNodes`, keep depth <= maxDepth and give each kept leaf-of-the-cut a `hiddenCount`
 * (descendants not drawn). Returns the nodes unchanged when small enough. (D17)
 * @template {{id:any,parentId:any,depth?:number}} T
 * @param {T[]} nodes
 * @returns {{nodes:(T & {hiddenCount?:number})[], collapsed:boolean, hidden:number}}
 */
export function collapseDeep(nodes, { maxNodes = 2000, maxDepth = 3 } = {}) {
  if (!Array.isArray(nodes) || nodes.length <= maxNodes) return { nodes: nodes || [], collapsed: false, hidden: 0 };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depthOf = new Map();
  const depth = (n) => {
    if (depthOf.has(n.id)) return depthOf.get(n.id);
    // iterative walk up to avoid deep recursion
    const chain = [];
    let cur = n;
    let d = 0;
    while (cur) {
      if (depthOf.has(cur.id)) {
        d = depthOf.get(cur.id);
        break;
      }
      chain.push(cur);
      const parent = cur.parentId != null ? byId.get(cur.parentId) : null;
      if (!parent || chain.length > nodes.length) {
        d = -1;
        break;
      }
      cur = parent;
    }
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      d += 1;
      depthOf.set(chain[i].id, d);
    }
    return depthOf.get(n.id);
  };
  const kept = new Map();
  for (const n of nodes) if (depth(n) <= maxDepth) kept.set(n.id, { ...n, hiddenCount: 0 });
  let hidden = 0;
  for (const n of nodes) {
    if (kept.has(n.id)) continue;
    hidden += 1;
    // credit the ancestor at maxDepth
    let cur = n;
    while (cur && !kept.has(cur.id)) cur = cur.parentId != null ? byId.get(cur.parentId) : null;
    if (cur) kept.get(cur.id).hiddenCount += 1;
  }
  return { nodes: [...kept.values()], collapsed: true, hidden };
}

/**
 * G8: SVG for the node that conducts now, drawn inside its node group (centre 0,0). A thick ring plus the
 * label under the node (`below` px lower when a „+N” line sits there), in both the named and the „Tylko diody” view. `label` must already be escaped.
 */
export function holderMark(r, diodes, label, below = 0) {
  const ringR = r + (diodes ? 6 : 9);
  return `<circle class="holder-ring" r="${ringR}" /><text class="holder-label" y="${ringR + 13 + below}" text-anchor="middle">${label}</text>`;
}

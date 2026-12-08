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
  for (const n of byId.values()) {
    if (n.parentId != null && byId.has(n.parentId)) byId.get(n.parentId).children.push(n);
    else if (n.parentId == null) root = n;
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
  while (queue.length) {
    const parent = queue.shift();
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

  rows.forEach((row, r) => {
    const y = pad + r * yGap;
    const cap = rowCap(r);
    const rowWidth = Math.max(0, cap - 1) * xGap;
    const used = Math.max(0, row.length - 1) * xGap;
    const start = (width - rowWidth) / 2 + (rowWidth - used) / 2;
    row.forEach((node, i) => {
      const x = row.length === 1 ? width / 2 : start + i * xGap;
      placed.push({ id: node.id, x, y, row: r });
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

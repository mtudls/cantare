// Editable UI labels (D12). Only overrides are stored (<DATA_DIR>/labels.json); defaults live in public/js/labels.js.
import fs from 'node:fs';
import path from 'node:path';

export const FORBIDDEN = /pok[oó]j/i; // UI always says „kolędowanie”
const KEY_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const MAX_LEN = 240;
const MAX_KEYS = 400;

export function createLabels(dataDir) {
  const file = path.join(dataDir, 'labels.json');
  let overrides = {};
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved && typeof saved === 'object') overrides = saved;
  } catch {
    /* none yet */
  }

  function save() {
    fs.mkdirSync(dataDir, { recursive: true });
    const text = JSON.stringify(overrides);
    try {
      fs.writeFileSync(`${file}.tmp`, text, 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    } catch {
      fs.writeFileSync(file, text, 'utf8');
    }
  }

  return {
    get: () => ({ ...overrides }),
    /**
     * Apply {key: string|null}. null or '' resets to the default.
     * @returns {{ok:true}|{ok:false, error:string, key?:string}}
     */
    update(changes) {
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return { ok: false, error: 'BAD_BODY' };
      const next = { ...overrides };
      for (const [k, v] of Object.entries(changes)) {
        if (!KEY_RE.test(k)) return { ok: false, error: 'BAD_KEY', key: k };
        if (v === null || v === '') {
          delete next[k];
          continue;
        }
        if (typeof v !== 'string') return { ok: false, error: 'BAD_VALUE', key: k };
        const clean = v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_LEN);
        if (FORBIDDEN.test(clean)) return { ok: false, error: 'FORBIDDEN_WORD', key: k };
        next[k] = clean;
      }
      if (Object.keys(next).length > MAX_KEYS) return { ok: false, error: 'TOO_MANY' };
      overrides = next;
      save();
      return { ok: true };
    },
  };
}

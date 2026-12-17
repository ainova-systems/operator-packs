// Pure decisions for project-owned discovery. See references/discovery-contract.md > Repository items.
const inside = (path, root) => path === root || path.startsWith(root + '/');

function repoPath(value) {
  if (typeof value !== 'string' || /[\\:\0]/.test(value) || value.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error('Expected a repository-relative path: ' + value);
  }
  return value;
}

/**
 * Each root's direct children are potential items. The project identifies them by stable key,
 * nominates a folder's entry and routes each item from its own metadata. No document parser here.
 */
export function queueCandidates(files, {
  roots, archiveRoots = [], keyOf, isEntry, route, links = [], archivedKeys = [],
}) {
  const active = roots.map(repoPath).sort((a, b) => b.length - a.length);
  const archives = archiveRoots.map(repoPath);
  const items = new Map();
  for (const file of new Set(files)) {
    repoPath(file);
    if (archives.some((root) => inside(file, root))) continue;
    const root = active.find((dir) => file.startsWith(dir + '/'));
    if (!root) continue;
    const [name, child, nested] = file.slice(root.length + 1).split('/');
    const path = root + '/' + name;
    const kind = child ? 'folder' : 'file';
    if (!items.has(path)) {
      const key = keyOf(path, kind);
      if (key != null && (typeof key !== 'string' || !key.trim())) throw new Error('Invalid item key for ' + path);
      items.set(path, key == null ? null : { key, path, entries: [] });
    }
    const item = items.get(path);
    if (item && (!child || (!nested && isEntry(file, item.key)))) item.entries.push(file);
  }

  const held = new Set(archivedKeys);
  for (const link of links) {
    if (link.state === 'open' || (link.state === 'merged' && link.kind === 'delivery')) held.add(link.key);
  }
  const seen = new Set();
  const candidates = { intake: [], clarify: [] };
  for (const item of items.values()) {
    if (!item || held.has(item.key)) continue;
    const { key, path, entries } = item;
    if (seen.has(key)) throw new Error('Duplicate active queue key: ' + key);
    seen.add(key);
    if (entries.length !== 1) throw new Error(path + ' needs one entry file, found ' + entries.length);
    const record = { key, path, entry: entries[0] };
    const phase = route(record);
    if (phase == null) continue;
    if (phase !== 'intake' && phase !== 'clarify') throw new Error('Unknown queue route for ' + key);
    candidates[phase].push(record);
  }
  return candidates;
}

/** Apply after routing, including issue and hand-off requests. A pause leaves every PR route alone. */
export function admitQueueRequests(requests, { queueAdmission = 'open' } = {}, revision) {
  const selection = ({ subject }) => subject === 'queue' || subject === 'clarify-queue';
  if (queueAdmission === 'paused') return requests.filter((request) => !selection(request));
  if (queueAdmission !== 'open') throw new Error('queueAdmission must be open or paused');
  if (!revision) return requests;
  // A queued job may already have yielded to the pause under the old key.
  return requests.map((request) => selection(request) ? { ...request, key: request.key + ':admit-' + revision } : request);
}

/** Project maintenance can retry this read after a merge. The project owns the write and its guard. */
export function pendingArchives(links, { archivedKeys = [], pendingKeys = [] } = {}) {
  const handled = new Set([...archivedKeys, ...pendingKeys]);
  const pending = [];
  for (const { key, kind, state, pr, mergeCommit } of links) {
    if (kind !== 'delivery' || state !== 'merged' || handled.has(key)) continue;
    if (typeof key !== 'string' || !key.trim() || !Number.isInteger(pr) || pr < 1 ||
        typeof mergeCommit !== 'string' || !mergeCommit.trim()) {
      throw new Error('Archive needs a queue key, pull request number and confirmed merge commit');
    }
    pending.push({ key, pr, mergeCommit });
    handled.add(key);
  }
  return pending;
}

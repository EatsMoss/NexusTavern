/**
 * Pure isomorphic model for NexusTavern Lorebook organization metadata
 * (`coverImage`, `libraryFolder`, collapsible `sections`, nested/root `folders`,
 * and `entryPlacement`) stored losslessly inside native SillyTavern `worlds/*.json`
 * under `extensions.nexustavern`.
 */

export const NEXUSTAVERN_WORLD_EXT_VERSION = 1;

function cleanTitle(raw, fallback = '') {
  const trimmed = String(raw ?? '').trim().slice(0, 120);
  return trimmed || fallback;
}

function cleanId(raw) {
  return String(raw ?? '').trim().slice(0, 80);
}

export function createWorldOrgId(prefix = 'org') {
  const safePrefix = String(prefix || 'org').replace(/[^a-z0-9_-]/gi, '') || 'org';
  return `${safePrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeCoverImageDataUrl(raw) {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  if (/^data:image\/(webp|png|jpeg|jpg|gif|avif|svg\+xml)[;,]/i.test(str)) {
    return str;
  }
  return '';
}

/**
 * Extracts and normalizes `extensions.nexustavern` from `rawBookExtra` (or a raw world JSON doc),
 * optionally pruning orphaned entry placements against `validEntryUids`.
 */
export function extractWorldBookOrganization(rawBookExtra = {}, validEntryUids = null) {
  const extra = rawBookExtra && typeof rawBookExtra === 'object' ? rawBookExtra : {};
  const ext = extra.extensions && typeof extra.extensions === 'object' ? extra.extensions : {};
  const rawMeta =
    ext.nexustavern && typeof ext.nexustavern === 'object' ? ext.nexustavern : {};

  const libraryFolder = cleanTitle(rawMeta.libraryFolder, '');
  const libraryOrder =
    typeof rawMeta.libraryOrder === 'number' && Number.isFinite(rawMeta.libraryOrder)
      ? Math.max(0, Math.trunc(rawMeta.libraryOrder))
      : null;
  const libraryFolderOrder =
    libraryFolder &&
    typeof rawMeta.libraryFolderOrder === 'number' &&
    Number.isFinite(rawMeta.libraryFolderOrder)
      ? Math.max(0, Math.trunc(rawMeta.libraryFolderOrder))
      : null;
  const coverImage = sanitizeCoverImageDataUrl(rawMeta.coverImage);

  const seenSectionIds = new Set();
  const sections = [];
  if (Array.isArray(rawMeta.sections)) {
    for (const item of rawMeta.sections) {
      if (!item || typeof item !== 'object') continue;
      const id = cleanId(item.id);
      const title = cleanTitle(item.title ?? item.name, '');
      if (!id || !title || seenSectionIds.has(id)) continue;
      seenSectionIds.add(id);
      sections.push({
        id,
        title,
        collapsed: Boolean(item.collapsed),
      });
    }
  }

  const seenFolderIds = new Set();
  const folders = [];
  if (Array.isArray(rawMeta.folders)) {
    for (const item of rawMeta.folders) {
      if (!item || typeof item !== 'object') continue;
      const id = cleanId(item.id);
      const title = cleanTitle(item.title ?? item.name, '');
      if (!id || !title || seenFolderIds.has(id)) continue;
      seenFolderIds.add(id);
      const rawSecId = cleanId(item.sectionId);
      const sectionId = rawSecId && seenSectionIds.has(rawSecId) ? rawSecId : null;
      folders.push({
        id,
        title,
        sectionId,
        collapsed: Boolean(item.collapsed),
      });
    }
  }

  const folderById = new Map(folders.map((f) => [f.id, f]));
  const uidAllowSet = Array.isArray(validEntryUids)
    ? new Set(validEntryUids.map((u) => String(Number(u))))
    : validEntryUids instanceof Set
      ? new Set(Array.from(validEntryUids, (u) => String(Number(u))))
      : null;

  const entryPlacement = {};
  if (rawMeta.entryPlacement && typeof rawMeta.entryPlacement === 'object') {
    for (const [rawUid, rawTarget] of Object.entries(rawMeta.entryPlacement)) {
      const uidNum = Number(rawUid);
      if (!Number.isFinite(uidNum)) continue;
      const uidKey = String(Math.trunc(uidNum));
      if (uidAllowSet && !uidAllowSet.has(uidKey)) continue;
      if (!rawTarget || typeof rawTarget !== 'object') continue;

      const rawFolderId = cleanId(rawTarget.folderId);
      const rawSectionId = cleanId(rawTarget.sectionId);

      if (rawFolderId && folderById.has(rawFolderId)) {
        const folder = folderById.get(rawFolderId);
        entryPlacement[uidKey] = {
          sectionId: folder.sectionId || null,
          folderId: folder.id,
        };
      } else if (rawSectionId && seenSectionIds.has(rawSectionId)) {
        entryPlacement[uidKey] = {
          sectionId: rawSectionId,
          folderId: null,
        };
      }
    }
  }

  return {
    version: NEXUSTAVERN_WORLD_EXT_VERSION,
    libraryFolder,
    libraryOrder,
    libraryFolderOrder,
    coverImage,
    sections,
    folders,
    entryPlacement,
    treeOrder: Array.isArray(rawMeta.treeOrder) ? [...new Set(rawMeta.treeOrder.filter((key) => {
      if (typeof key !== 'string') return false;
      if (key.startsWith('section:')) return seenSectionIds.has(key.slice(8));
      if (key.startsWith('folder:')) return seenFolderIds.has(key.slice(7));
      return /^entry:\d+$/.test(key) && (!uidAllowSet || uidAllowSet.has(key.slice(6)));
    }))] : [],
  };
}

export function isWorldBookOrganizationEmpty(org) {
  if (!org || typeof org !== 'object') return true;
  return (
    !org.libraryFolder &&
    typeof org.libraryOrder !== 'number' &&
    typeof org.libraryFolderOrder !== 'number' &&
    !org.coverImage &&
    (!Array.isArray(org.sections) || org.sections.length === 0) &&
    (!Array.isArray(org.folders) || org.folders.length === 0) &&
    (!org.entryPlacement || Object.keys(org.entryPlacement).length === 0)
  );
}

/**
 * Merges an organization patch into `rawBookExtra` without touching any other
 * SillyTavern or third-party top-level or `extensions.*` properties.
 */
export function mergeWorldBookOrganizationIntoExtra(
  rawBookExtra = {},
  orgPatch = {},
  validEntryUids = null,
) {
  const safeExtra =
    rawBookExtra && typeof rawBookExtra === 'object' ? { ...rawBookExtra } : {};
  const currentOrg = extractWorldBookOrganization(safeExtra, validEntryUids);

  const mergedCandidate = {
    ...currentOrg,
    ...(orgPatch && typeof orgPatch === 'object' ? orgPatch : {}),
  };

  const normalized = extractWorldBookOrganization(
    {
      extensions: {
        nexustavern: mergedCandidate,
      },
    },
    validEntryUids,
  );

  const prevExtensions =
    safeExtra.extensions && typeof safeExtra.extensions === 'object'
      ? { ...safeExtra.extensions }
      : {};

  if (isWorldBookOrganizationEmpty(normalized)) {
    delete prevExtensions.nexustavern;
    if (Object.keys(prevExtensions).length === 0) {
      delete safeExtra.extensions;
    } else {
      safeExtra.extensions = prevExtensions;
    }
    return safeExtra;
  }

  safeExtra.extensions = {
    ...prevExtensions,
    nexustavern: normalized,
  };
  return safeExtra;
}

function compareBooksInScope(a, b) {
  const aHas = typeof a?.libraryOrder === 'number' && Number.isFinite(a.libraryOrder);
  const bHas = typeof b?.libraryOrder === 'number' && Number.isFinite(b.libraryOrder);
  if (aHas && bHas && a.libraryOrder !== b.libraryOrder) {
    return a.libraryOrder - b.libraryOrder;
  }
  if (aHas !== bHas) return aHas ? -1 : 1;
  return String(a?.name || '').localeCompare(String(b?.name || ''), undefined, {
    sensitivity: 'base',
  });
}

/**
 * Groups library lorebooks into named folders + ungrouped root books,
 * respecting custom `libraryOrder` (for books) and `libraryFolderOrder` / `folderOrderHints` (for folders).
 */
export function groupWorldsByLibraryFolder(
  worlds = [],
  emptyFolderNames = [],
  folderOrderHints = null,
) {
  const safeWorlds = Array.isArray(worlds) ? worlds : [];
  const hints = folderOrderHints && typeof folderOrderHints === 'object' ? folderOrderHints : {};
  const folderMap = new Map();
  const rootWorlds = [];

  const ensureBucket = (rawName) => {
    const clean = cleanTitle(rawName, '');
    if (!clean) return null;
    const key = clean.toLowerCase();
    if (!folderMap.has(key)) {
      const hintVal = hints[key];
      folderMap.set(key, {
        id: key,
        name: clean,
        order:
          typeof hintVal === 'number' && Number.isFinite(hintVal)
            ? Math.max(0, Math.trunc(hintVal))
            : null,
        items: [],
      });
    }
    return folderMap.get(key);
  };

  for (const name of Array.isArray(emptyFolderNames) ? emptyFolderNames : []) {
    ensureBucket(name);
  }

  for (const world of safeWorlds) {
    if (!world) continue;
    const folderName = cleanTitle(world.libraryFolder, '');
    if (folderName) {
      const bucket = ensureBucket(folderName);
      bucket.items.push(world);
      if (typeof world.libraryFolderOrder === 'number' && Number.isFinite(world.libraryFolderOrder)) {
        const wFolderOrd = Math.max(0, Math.trunc(world.libraryFolderOrder));
        if (bucket.order === null || wFolderOrd < bucket.order) {
          bucket.order = wFolderOrd;
        }
      }
    } else {
      rootWorlds.push(world);
    }
  }

  for (const bucket of folderMap.values()) {
    bucket.items.sort(compareBooksInScope);
  }
  rootWorlds.sort(compareBooksInScope);

  const folders = Array.from(folderMap.values()).sort((a, b) => {
    const aHas = typeof a.order === 'number' && Number.isFinite(a.order);
    const bHas = typeof b.order === 'number' && Number.isFinite(b.order);
    if (aHas && bHas && a.order !== b.order) {
      return a.order - b.order;
    }
    if (aHas !== bHas) return aHas ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return { folders, rootWorlds };
}

/**
 * Computes normalized `{ folderOrderMap, updates }` from a reordered library layout
 * (`folders: [{ name, items }]` + `rootWorlds`), emitting patches only for books whose
 * `libraryFolder`, `libraryOrder`, or `libraryFolderOrder` actually changed.
 */
export function buildLibraryLayoutUpdates({
  folders = [],
  rootWorlds = [],
  prevWorlds = [],
} = {}) {
  const prevByName = new Map();
  for (const w of Array.isArray(prevWorlds) ? prevWorlds : []) {
    if (w?.name) prevByName.set(w.name, w);
  }

  const folderOrderMap = {};
  const desiredByName = new Map();

  (Array.isArray(folders) ? folders : []).forEach((fld, folderIdx) => {
    const cleanFolder = cleanTitle(fld?.name, '');
    if (!cleanFolder) return;
    folderOrderMap[cleanFolder.toLowerCase()] = folderIdx;
    (Array.isArray(fld?.items) ? fld.items : []).forEach((book, itemIdx) => {
      if (!book?.name) return;
      desiredByName.set(book.name, {
        name: book.name,
        libraryFolder: cleanFolder,
        libraryOrder: itemIdx,
        libraryFolderOrder: folderIdx,
      });
    });
  });

  (Array.isArray(rootWorlds) ? rootWorlds : []).forEach((book, itemIdx) => {
    if (!book?.name) return;
    desiredByName.set(book.name, {
      name: book.name,
      libraryFolder: '',
      libraryOrder: itemIdx,
      libraryFolderOrder: null,
    });
  });

  const updates = [];
  for (const [name, nextMeta] of desiredByName.entries()) {
    const prev = prevByName.get(name);
    const prevFolder = cleanTitle(prev?.libraryFolder, '');
    const prevOrder =
      typeof prev?.libraryOrder === 'number' && Number.isFinite(prev.libraryOrder)
        ? prev.libraryOrder
        : null;
    const prevFolderOrder =
      prevFolder &&
      typeof prev?.libraryFolderOrder === 'number' &&
      Number.isFinite(prev.libraryFolderOrder)
        ? prev.libraryFolderOrder
        : null;

    if (
      prevFolder !== nextMeta.libraryFolder ||
      prevOrder !== nextMeta.libraryOrder ||
      prevFolderOrder !== nextMeta.libraryFolderOrder
    ) {
      updates.push(nextMeta);
    }
  }

  return { folderOrderMap, updates, desiredByName };
}

/**
 * Filters displayed entries without changing group totals or persisted collapse state.
 */
export function filterWorldEntryHierarchy(hierarchy, visibleUids) {
  const filterEntries = (entries) => entries.filter((entry) => visibleUids.has(Number(entry.uid)));
  const filterFolder = (folder) => ({ ...folder, entries: filterEntries(folder.entries) });
  return {
    sections: hierarchy.sections.map((section) => ({
      ...section,
      entries: filterEntries(section.entries),
      folders: section.folders.map(filterFolder).filter((folder) => folder.entries.length > 0),
    })).filter((section) => section.entries.length > 0 || section.folders.length > 0),
    rootFolders: hierarchy.rootFolders.map(filterFolder).filter((folder) => folder.entries.length > 0),
    rootEntries: filterEntries(hierarchy.rootEntries),
  };
}

/** Builds sections with nested folders, standalone folders and ungrouped entries. */
export function buildWorldEntryHierarchy(entries = [], organization = {}) {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const org = extractWorldBookOrganization(
    { extensions: { nexustavern: organization } },
    safeEntries.map((e) => e.uid),
  );

  const sectionNodes = new Map(
    org.sections.map((sec) => [sec.id, { ...sec, folders: [], entries: [] }]),
  );

  const folderNodes = new Map();
  const rootFolders = [];

  for (const fld of org.folders) {
    const node = { ...fld, entries: [] };
    folderNodes.set(fld.id, node);
    if (fld.sectionId && sectionNodes.has(fld.sectionId)) {
      sectionNodes.get(fld.sectionId).folders.push(node);
    } else {
      rootFolders.push(node);
    }
  }

  const rootEntries = [];
  for (const entry of safeEntries) {
    if (!entry) continue;
    const placement = org.entryPlacement[String(entry.uid)];
    if (placement?.folderId && folderNodes.has(placement.folderId)) {
      folderNodes.get(placement.folderId).entries.push(entry);
    } else if (placement?.sectionId && sectionNodes.has(placement.sectionId)) {
      sectionNodes.get(placement.sectionId).entries.push(entry);
    } else {
      rootEntries.push(entry);
    }
  }

  const enrichFolder = (fld) => ({
    ...fld,
    totalEntriesCount: fld.entries.length,
    enabledEntriesCount: fld.entries.filter((e) => !e.disable).length,
    allEntryUids: fld.entries.map((e) => e.uid),
  });

  const sections = Array.from(sectionNodes.values()).map((sec) => {
    const allEntries = [...sec.folders.flatMap((f) => f.entries), ...sec.entries];
    return {
      ...sec,
      folders: sec.folders.map(enrichFolder),
      totalEntriesCount: allEntries.length,
      enabledEntriesCount: allEntries.filter((e) => !e.disable).length,
      allEntryUids: allEntries.map((e) => e.uid),
    };
  });

  return {
    sections,
    rootFolders: rootFolders.map(enrichFolder),
    rootEntries,
  };
}


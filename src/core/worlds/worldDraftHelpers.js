/**
 * NexusTavern — Isomorphic Lorebook Draft Helpers (`localStorage` + `session.json`).
 *
 * Ensures unsaved Lorebook edits (entry edits from LoreEntryEditorSheet, toggles,
 * order, sections/folders, tree drag & drop, duplicates, deletes, bulk edits)
 * survive both browser reloads and full NexusTavern server restarts without
 * touching the lorebook `.json` file on disk until the user explicitly clicks Save,
 * while supporting 1-click Revert.
 */

import {
  normalizeLoreEntry,
  serializeLoreEntryToSt,
} from './worldInfoSerializer.js';
import {
  extractWorldBookOrganization,
  mergeWorldBookOrganizationIntoExtra,
} from './worldBookOrganization.js';

function normalizeComparableOrganization(org) {
  const safe = org && typeof org === 'object' ? org : {};
  const sections = (Array.isArray(safe.sections) ? safe.sections : []).map((s) => ({
    id: String(s?.id || ''),
    title: String(s?.title || ''),
  }));
  const folders = (Array.isArray(safe.folders) ? safe.folders : []).map((f) => ({
    id: String(f?.id || ''),
    title: String(f?.title || ''),
    sectionId: f?.sectionId || null,
  }));
  const entryPlacement = {};
  if (safe.entryPlacement && typeof safe.entryPlacement === 'object') {
    for (const key of Object.keys(safe.entryPlacement).sort()) {
      const val = safe.entryPlacement[key];
      if (!val || typeof val !== 'object') continue;
      entryPlacement[key] = {
        sectionId: val.sectionId || null,
        folderId: val.folderId || null,
      };
    }
  }
  const treeOrder = {};
  if (safe.treeOrder && typeof safe.treeOrder === 'object') {
    for (const key of Object.keys(safe.treeOrder).sort()) {
      const val = safe.treeOrder[key];
      if (Array.isArray(val)) treeOrder[key] = [...val];
    }
  }
  return { sections, folders, entryPlacement, treeOrder };
}

export function serializeWorldBookComparable(doc) {
  if (!doc) return '';
  const entries = (Array.isArray(doc.entries) ? doc.entries : []).map((e, idx) =>
    serializeLoreEntryToSt(normalizeLoreEntry(e, e?.uid ?? idx), e?.uid ?? idx),
  );
  const validUids = entries.map((e) => e.uid);
  const mergedExtra = mergeWorldBookOrganizationIntoExtra(
    doc.rawBookExtra || {},
    doc.organization || {},
    validUids,
  );
  const org = extractWorldBookOrganization(mergedExtra, validUids);
  return JSON.stringify({
    entries,
    organization: normalizeComparableOrganization(org),
  });
}

export function buildCompactWorldDraft(doc, updatedAtMs = Date.now()) {
  if (!doc || !doc.name) return null;
  const entries = (Array.isArray(doc.entries) ? doc.entries : []).map((e, idx) =>
    normalizeLoreEntry(e, e?.uid ?? idx),
  );
  const validUids = entries.map((e) => e.uid);
  const mergedExtra = mergeWorldBookOrganizationIntoExtra(
    doc.rawBookExtra || {},
    doc.organization || {},
    validUids,
  );
  const org = extractWorldBookOrganization(mergedExtra, validUids);
  return {
    bookName: String(doc.name).trim(),
    entries,
    organization: {
      sections: org.sections,
      folders: org.folders,
      entryPlacement: org.entryPlacement,
      treeOrder: org.treeOrder,
    },
    updatedAtMs,
  };
}

export function applyWorldDraftToDiskBook(diskBook, draft) {
  if (!diskBook) return null;
  if (!draft || draft.cleared || !draft.bookName || draft.bookName !== diskBook.name) {
    return diskBook;
  }
  const entries = Array.isArray(draft.entries)
    ? draft.entries.map((e, idx) => normalizeLoreEntry(e, e?.uid ?? idx))
    : Array.isArray(diskBook.entries)
      ? diskBook.entries
      : [];
  const validUids = entries.map((e) => e.uid);
  const orgPatch =
    draft.organization && typeof draft.organization === 'object'
      ? {
          sections: draft.organization.sections,
          folders: draft.organization.folders,
          entryPlacement: draft.organization.entryPlacement,
          treeOrder: draft.organization.treeOrder,
        }
      : {};
  const nextRawExtra = mergeWorldBookOrganizationIntoExtra(
    diskBook.rawBookExtra || {},
    orgPatch,
    validUids,
  );
  const nextOrg = extractWorldBookOrganization(nextRawExtra, validUids);
  return {
    ...diskBook,
    entries,
    rawBookExtra: nextRawExtra,
    organization: nextOrg,
  };
}

/**
 * Resolves the authoritative unsaved lorebook draft across `localStorage` (which may
 * contain either an active draft or a `{ cleared: true, updatedAtMs }` tombstone
 * written on Save/Revert) and the server's `session.json` (`worldDraft` +
 * `worldDraftUpdatedAtMs`), preventing stale drafts from resurrecting after Revert
 * while preserving drafts across full server restarts and reloads.
 */
export function resolveAuthoritativeWorldDraft({
  localRecord = null,
  serverDraft = null,
  serverDraftUpdatedAtMs = 0,
} = {}) {
  const hasLocal = Boolean(localRecord && typeof localRecord === 'object');
  const localTs = hasLocal ? Number(localRecord.updatedAtMs) || 0 : 0;
  const localDraft =
    hasLocal && !localRecord.cleared && localRecord.bookName
      ? localRecord
      : null;

  const validServerDraft =
    serverDraft &&
    typeof serverDraft === 'object' &&
    !serverDraft.cleared &&
    serverDraft.bookName
      ? serverDraft
      : null;
  const serverTs = Math.max(
    Number(validServerDraft?.updatedAtMs) || 0,
    Number(serverDraftUpdatedAtMs) || 0,
  );

  if (hasLocal && (validServerDraft || serverTs > 0)) {
    if (localTs >= serverTs) {
      return {
        draft: localDraft,
        source: 'local',
        needsServerSync: Boolean(
          (localDraft && !validServerDraft) ||
            (!localDraft && validServerDraft) ||
            localTs > serverTs,
        ),
        needsLocalSync: false,
      };
    }
    return {
      draft: validServerDraft,
      source: 'server',
      needsServerSync: false,
      needsLocalSync: true,
    };
  }

  if (hasLocal) {
    return {
      draft: localDraft,
      source: 'local',
      needsServerSync: Boolean(localDraft),
      needsLocalSync: false,
    };
  }

  if (validServerDraft) {
    return {
      draft: validServerDraft,
      source: 'server',
      needsServerSync: false,
      needsLocalSync: true,
    };
  }

  return {
    draft: null,
    source: 'none',
    needsServerSync: false,
    needsLocalSync: false,
  };
}

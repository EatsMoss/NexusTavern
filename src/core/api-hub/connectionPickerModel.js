import { collectGroupedMemberIds } from './modelGroups.js';

/** Pure connection labels, route normalization, and grouped model filtering. No DOM or network. */
function formatTokensShort(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1000000) return `${Number((n / 1000000).toFixed(1))}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

/**
 * Formats proxy-locked context badge (`LOCKED/MAX`, e.g. `200K/1M` or `128K`).
 * Returns `null` when the proxy does not report a locked context limit.
 */
export function formatContextBadge(lockedContextLength, maxContextLength = null) {
  const lockedStr = formatTokensShort(lockedContextLength);
  if (!lockedStr) return null;
  const lockedNum = Number(lockedContextLength);
  const maxNum = Number(maxContextLength);
  if (Number.isFinite(maxNum) && maxNum > lockedNum) {
    const maxStr = formatTokensShort(maxNum);
    if (maxStr && maxStr !== lockedStr) {
      return `${lockedStr}/${maxStr}`;
    }
  }
  return lockedStr;
}

const ROUTE_ACRONYM_MAP = {
  gcp: 'GCP',
  aws: 'AWS',
  ai: 'AI',
  oai: 'OAI',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  xai: 'xAI',
  glm: 'GLM',
  zai: 'Z.AI',
  nvidia: 'NVIDIA',
  groq: 'Groq',
  qwen: 'Qwen',
};

export const KNOWN_ROUTE_LABELS = {
  anthropic: 'Anthropic',
  'gcp/claude': 'GCP Claude',
  'aws/claude': 'AWS Claude',
  aws: 'AWS Bedrock',
  'google-ai': 'Google AI',
  'gcp/gemini': 'GCP Gemini',
  'vertex-ai': 'Vertex AI',
  vertex: 'Vertex Gemini',
  openai: 'OpenAI',
  'azure/openai': 'Azure OpenAI',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  xai: 'xAI (Grok)',
  mistral: 'Mistral',
  'mistral-ai': 'Mistral AI',
  glm: 'GLM (Z.AI)',
  zai: 'Z.AI (GLM)',
  moonshot: 'Moonshot (Kimi)',
  qwen: 'Qwen',
  groq: 'Groq',
  nvidia: 'NVIDIA',
  cohere: 'Cohere',
};

export function normalizePickerRouteId(rawPath = '') {
  let raw = String(rawPath || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).pathname || '';
    } catch {
      // keep raw
    }
  }
  raw = raw
    .replace(/[?#].*$/, '')
    .replace(/\/(?:v1|v1beta)\/(?:chat\/completions|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/\/(?:chat\/completions|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/\/(?:v1|v1beta)$/i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/^proxy\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return raw === 'proxy' ? '' : raw;
}

export function formatPickerRouteLabel(routeId = '') {
  const clean = normalizePickerRouteId(routeId);
  if (!clean) return '';
  if (KNOWN_ROUTE_LABELS[clean]) return KNOWN_ROUTE_LABELS[clean];
  return clean
    .split(/[/_-]+/)
    .filter(Boolean)
    .map((part) => ROUTE_ACRONYM_MAP[part] || part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatConnTypeLabel(type) {
  if (type === 'custom_endpoint') return 'Custom Endpoint';
  if (type === 'rp_proxy') return 'RP Proxy';
  if (type === 'oai_proxy') return 'OAI-Comp';
  if (type === 'official_api') return 'Official API';
  return 'Connection';
}

export function getConnDotState(conn) {
  if (!conn) return 'is-warn';
  if (conn.health?.state === 'offline') return 'is-dead';
  if (conn.hasKey && conn.aliveKeysCount === 0) return 'is-dead';
  if (conn.health?.state === 'degraded') return 'is-warn';
  if (conn.health?.state === 'online' || conn.isConfigured) return 'is-ok';
  return 'is-warn';
}

export function buildConnectionModelSections({ activeConn, connections, modelQuery, familyFilter, mergedCustomFamilies, routeLabelById }) {
  const q = modelQuery.trim().toLowerCase();
  const activeRouteFilterId = familyFilter.startsWith('route:')
    ? familyFilter.slice('route:'.length)
    : '';
  const activeCustomFam =
    !activeRouteFilterId && mergedCustomFamilies.find((cf) => cf.id === familyFilter)
      ? mergedCustomFamilies.find((cf) => cf.id === familyFilter)
      : null;

  const matchesModel = (m) => {
    if (familyFilter === 'starred' && !m.starred) return false;
    if (activeRouteFilterId) {
      if (String(m.routeId || '').toLowerCase() !== activeRouteFilterId) return false;
    } else if (activeCustomFam) {
      const needle = String(activeCustomFam.match || activeCustomFam.label || '').toLowerCase();
      const hay = `${m.id || ''} ${m.name || ''} ${m.routeId || ''}`.toLowerCase();
      if (needle && !hay.includes(needle)) return false;
    } else if (
      familyFilter !== 'all' &&
      familyFilter !== 'starred' &&
      familyFilter !== 'groups' &&
      m.family !== familyFilter
    ) {
      return false;
    }
    if (!q) return true;
    const routeLbl = m.routeId
      ? (routeLabelById.get(String(m.routeId).toLowerCase()) || formatPickerRouteLabel(m.routeId)).toLowerCase()
      : '';
    return (
      String(m.name || '').toLowerCase().includes(q) ||
      String(m.id || '').toLowerCase().includes(q) ||
      String(m.routeId || '').toLowerCase().includes(q) ||
      (routeLbl && routeLbl.includes(q))
    );
  };

  const currentList = (activeConn?.models || []).filter(matchesModel);
  const starred = currentList.filter((m) => m.starred);
  const regular = currentList.filter((m) => !m.starred);

  // A grouped model is shown once, inside its group, so the flat list never offers a second
  // row that would select only that member by accident.
  const groups = Array.isArray(activeConn?.modelGroups) ? activeConn.modelGroups : [];
  const groupedMemberIds = collectGroupedMemberIds(groups);
  const allModelsById = new Map((activeConn?.models || []).map((m) => [m.id, m]));
  const matchingById = new Map(currentList.map((m) => [m.id, m]));

  // Groups are listed on the unfiltered list and on their own tab. On a family/route/starred
  // tab they would contradict the filter the user just picked, so they stay out.
  const showGroups = familyFilter === 'all' || familyFilter === 'groups';
  const sections = showGroups
    ? groups
      .map((group) => {
        // Searching the group name brings the whole group; searching a model name brings
        // only that member, so the group never shows rows the query did not ask for.
        const labelMatches = Boolean(q) && String(group.label || '').toLowerCase().includes(q);
        const models = (Array.isArray(group.members) ? group.members : [])
          .map((id) => allModelsById.get(id))
          .filter(Boolean)
          .filter((m) => labelMatches || matchingById.has(m.id));
        return { group, models };
      })
      // A group disappears while nothing matches, instead of rendering an empty frame.
      .filter((section) => section.models.length > 0)
    : [];
  const ungrouped = regular.filter((m) => !groupedMemberIds.has(m.id));

  const others = [];
  if (q || familyFilter === 'starred' || activeCustomFam) {
    for (const conn of connections) {
      if (conn.id === activeConn?.id) continue;
      const matched = (conn.models || []).filter(matchesModel);
      if (matched.length > 0) {
        others.push({ conn, models: matched.slice(0, 15) });
      }
    }
  }

  return {
    // The Groups tab narrows the list down to groups only, so the flat sections stay empty
    // there; the tab exists to browse groups, not to mix them with every model.
    starredActiveModels: familyFilter === 'groups' ? [] : starred,
    regularActiveModels: familyFilter === 'groups' ? [] : ungrouped,
    groupSections: sections,
    otherProviderMatches: familyFilter === 'groups' ? [] : others,
  };

}

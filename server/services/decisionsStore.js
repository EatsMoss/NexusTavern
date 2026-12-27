import { randomUUID } from 'node:crypto';
import {
  checkProvider, DecisionError, decisionProviders, decisionState,
} from '../../src/core/api/decisionContract.js';
import { readApiHubStore, updateApiHubStore } from './apiHubStore.js';
import {
  deleteSecretValue, readRawSecretsServerOnly, setSecretValue, TYPESAFE_KEY_PREFIX,
} from './secretsStore.js';

// A decision save must never replace unreadable chat data with an empty store.
const strictRead = { strict: true };
const secretWrite = { ...strictRead, skipStatus: true };

function connection(store, id, provider) {
  if (!id) throw new DecisionError('Select a decision connection first.');
  const saved = store.decisionConnections?.find((item) => item.id === id);
  if (!saved) throw new DecisionError('Decision connection not found.', 404);
  checkProvider(saved.provider, provider);
  return saved;
}

export function readDecisionTarget(id, provider) {
  const store = readApiHubStore(strictRead);
  const selected = id === undefined ? store.activeDecisionConnectionId : id;
  const saved = connection(store, selected, provider);
  const target = {
    id: saved.id, provider: saved.provider, name: saved.name,
    defaultModel: saved.defaultModel ?? '',
  };
  if (saved.provider === 'chat') {
    return { ...target, chatConnectionId: saved.chatConnectionId ?? '' };
  }
  const apiKey = readRawSecretsServerOnly(strictRead)[saved.secretKey] || '';
  return { ...target, baseURL: saved.baseURL, apiKey };
}

export async function selectDecisionConnection(id, provider) {
  return decisionState(await updateApiHubStore((store) => ({
    activeDecisionConnectionId: connection(store, id, provider).id,
  }), strictRead));
}

export async function saveDecisionTarget(id, target) {
  let previousKey, secretKey, current;
  try {
    current = await updateApiHubStore(async (store) => {
      const records = store.decisionConnections ?? [];
      const previous = id === null ? null : connection(store, id, target?.provider);
      previousKey = previous?.secretKey;
      const active = store.activeDecisionConnectionId || '';
      if (!target) {
        return {
          decisionConnections: records.filter((item) => item.id !== id),
          activeDecisionConnectionId: active === id ? '' : active,
        };
      }

      const { provider, name, defaultModel, chatConnectionId, baseURL } = target;
      // Publish the new key before its reference. Keep the old key until commit.
      if (provider !== 'chat') {
        const prefix = provider === 'typesafe'
          ? TYPESAFE_KEY_PREFIX : `api_key_decision_${provider}_`;
        const key = prefix + randomUUID();
        await setSecretValue(key, target.apiKey, secretWrite);
        secretKey = key;
      }
      const next = {
        id: id ?? randomUUID(), provider, defaultModel,
        name: String(name || '').trim() || decisionProviders[provider].label,
        ...(provider === 'chat' ? { chatConnectionId } : { baseURL, secretKey }),
      };
      return {
        decisionConnections: previous ? records.with(records.indexOf(previous), next)
          : [...records, next],
        activeDecisionConnectionId: records.length ? active : next.id,
      };
    }, strictRead);
  } catch (error) {
    if (secretKey) {
      try {
        await deleteSecretValue(secretKey, secretWrite);
      } catch (cleanup) {
        // Keep the failed save first, even when the rollback also fails.
        throw new AggregateError([error, cleanup], error.message, { cause: cleanup });
      }
    }
    throw error;
  }

  const usesKey = (item) => item.secretKey === previousKey;
  if (previousKey && !current.decisionConnections.some(usesKey) &&
      !current.connections.some(({ keys }) => keys?.some(usesKey))) {
    await deleteSecretValue(previousKey, secretWrite);
  }
  return decisionState(current);
}

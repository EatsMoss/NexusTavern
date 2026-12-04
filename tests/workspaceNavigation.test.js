import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeWorkspacePages, resolveWorkspaceWidth } from '../src/core/session/workspaceNavigation.js';
import { sanitizeUiState } from '../src/core/session/sessionApi.js';
import { resolveLayoutMode } from '../src/core/hooks/viewportMath.js';
import { computeAdaptiveTomeGeometry } from '../src/core/hooks/adaptivePanesMath.js';

describe('workspace navigation', () => {
  it('accepts all six left destinations and only two right destinations', () => {
    for (const leftTab of ['characters', 'chats', 'media', 'extensions', 'usersettings', 'worldinfo']) {
      assert.deepEqual(normalizeWorkspacePages({ leftTab, rightTab: 'aiconfig' }), { leftTab, rightTab: 'aiconfig' });
      assert.equal(sanitizeUiState({ leftTab }).leftTab, leftTab);
    }
    assert.deepEqual(normalizeWorkspacePages({ leftTab: 'invalid', rightTab: 'invalid' }), {
      leftTab: 'chats', rightTab: 'selected',
    });
  });

  it('migrates previously selected Media and Plugins pages to the left tome', () => {
    for (const rightTab of ['media', 'extensions']) {
      assert.deepEqual(normalizeWorkspacePages({ leftTab: 'chats', rightTab }), {
        leftTab: rightTab, rightTab: 'selected',
      });
    }
  });

  it('reserves rail space before calculating docked tome widths', () => {
    const viewportWidth = resolveWorkspaceWidth(1920);
    assert.equal(viewportWidth, 1840);
    assert.equal(resolveLayoutMode(resolveWorkspaceWidth(1680)), 'medium');
    assert.equal(resolveLayoutMode(resolveWorkspaceWidth(1760)), 'expanded-dual');
    const geometry = computeAdaptiveTomeGeometry({ layoutMode: 'expanded-dual', viewportWidth });
    assert.ok(geometry.effectiveLeftWidth * 2 + 784 + 104 <= viewportWidth);
  });

  it('keeps rail sizing consistent with the UI token', () => {
    const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    assert.match(tokens, /--bb-workspace-nav-rail-width:\s*80px/);
  });
});
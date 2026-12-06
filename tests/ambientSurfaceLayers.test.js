import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveAmbientSurfaceCrop } from '../src/ui/atoms/AmbientStageLights/ambientSurfaceMath.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('ambient workspace surfaces', () => {
  it('copies the matching scene coordinates into each surface', () => {
    assert.deepEqual(resolveAmbientSurfaceCrop(
      { left: 0, top: 0, width: 1000, height: 800 },
      { left: 200, top: 100, width: 400, height: 200 }, 500, 400,
    ), { sx: 100, sy: 50, sw: 200, sh: 100, dx: 0, dy: 0, dw: 1, dh: 1 });
  });

  it('clips offscreen surfaces and rejects empty geometry', () => {
    const source = { left: 0, top: 0, width: 100, height: 100 };
    assert.deepEqual(resolveAmbientSurfaceCrop(source,
      { left: -50, top: 0, width: 100, height: 100 }, 100, 100),
    { sx: 0, sy: 0, sw: 50, sh: 100, dx: 0.5, dy: 0, dw: 0.5, dh: 1 });
    assert.equal(resolveAmbientSurfaceCrop(source, { left: 200, top: 0, width: 10, height: 10 }, 100, 100), null);
    assert.equal(resolveAmbientSurfaceCrop(source, { left: 0, top: 0, width: 0, height: 10 }, 100, 100), null);
  });

  it('isolates local lights below content and uses transparent scene rendering', () => {
    assert.match(read('ui/atoms/AmbientStageLights/AmbientStageLights.css'), /\.bb-ambient-surface-light\s*\{[^}]*z-index: -1;[^}]*pointer-events: none/);
    assert.match(read('ui/molecules/WorkspacePanel/WorkspacePanel.css'), /isolation: isolate/);
    assert.match(read('ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx'), /AmbientStageLights transparentBg/);
    assert.match(read('ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx'), /ambient=\{!leftPanelFrameless\}/);
    assert.match(read('app/AppShell/MobileCompactStage.jsx'), /backgroundLayer=\{<AmbientSurfaceLight \/>\}/);
    assert.doesNotMatch(read('ui/atoms/AmbientStageLights/AmbientSurfaceProvider.jsx'), /requestAnimationFrame|initAmbientGlPipeline/);
  });

  it('places shared ambient pixels above the navigation fill and below its buttons', () => {
    const rail = read('ui/organisms/NavigationRail/NavigationRail.jsx');
    assert.match(rail, /<nav[^>]*>\s*<AmbientSurfaceLight \/>/);
    assert.match(read('ui/organisms/NavigationRail/NavigationRail.css'), /\.bb-navigation-rail\s*\{[^}]*position: relative;[^}]*isolation: isolate/);
  });
});
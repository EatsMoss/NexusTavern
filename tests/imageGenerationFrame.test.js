import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('image generation surface reuses the shared loading atoms and is available in the UI kit', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [component, css, kit, sandbox] = await Promise.all([
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.jsx'),
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.css'),
    read('src/ui/index.js'), read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(component, /<TypingDots label="Generating image…"/);
  assert.match(component, /<ProgressIndicator variant="linear" size="sm" overlay="bottom"/);
  assert.match(component, /progress = null/);
  assert.match(component, /typeof progress === 'number' && Number.isFinite\(progress\)/);
  assert.match(component, /naturalWidth \/ image.naturalHeight/);
  assert.match(component, /!generating && \(controls \|\| leadingControls\)/);
  assert.match(component, /aria-busy=\{generating\}/);
  assert.match(component, /Number\.isFinite\(aspectRatio\)/);
  assert.match(component, /\{generating &&/);
  assert.doesNotMatch(component, /fetch\(|setInterval|setTimeout|dangerouslySetInnerHTML/);
  assert.match(css, /var\(--bb-control-radius\)/);
  assert.match(css, /linear-gradient\(transparent, var\(--bb-image-generation-scrim\)\)/);
  assert.match(css, /max-height: calc\(var\(--bb-msg-avatar-height, 120px\) \* 3\)/);
  assert.match(css, /\.bb-image-generation-frame__media\s*\{[^}]*width: 100%;/);
  assert.match(css, /:hover .bb-image-generation-frame__controls/);
  assert.match(css, /:has\(:focus-visible\) .bb-image-generation-frame__controls/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(kit, /export \{ ImageGenerationFrame \}/);
  assert.match(sandbox, /<ImageGenerationFrame generating aspectRatio=\{16 \/ 9\}/);
});

test('generated image height lock reuses M3 toggles, persists globally and does not flash disabled while saving', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [component, css, controls, card, viewport, center, workspace, sandbox] = await Promise.all([
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.jsx'),
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.css'),
    read('src/ui/molecules/ImageVariantControls/ImageVariantControls.jsx'),
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/features/chat/ChatViewport.jsx'), read('src/app/AppShell/CenterWorkspaceSheets.jsx'),
    read('src/features/comfyui/useComfyWorkspace.js'), read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(component, /limitHeight = true/);
  assert.match(component, /!limitHeight \? 'is-height-unlocked'/);
  assert.match(css, /\.bb-image-generation-frame\.is-height-unlocked \.bb-image-generation-frame__media\s*\{\s*max-height: none;/);
  assert.match(css, /\.bb-image-generation-frame__controls\s*\{[^}]*justify-content: flex-end;/);
  assert.ok(controls.indexOf("'frameLock'") < controls.indexOf('icon="seedRotation"'));
  assert.match(controls, /icon=\{limitHeight \? 'frameLock' : 'frameUnlock'\}/);
  assert.equal((controls.match(/busy=\{optionsBusy\}/g) || []).length, 2);
  assert.match(center, /imageSwipeOptionsDisabled=\{!comfyWorkspace\?\.ready\}/);
  assert.match(center, /imageSwipeOptionsBusy=\{Boolean\(comfyWorkspace\?\.busy\)\}/);
  assert.match(viewport, /imageSwipeOptionsBusy=\{imageSwipeOptionsBusy\}/);
  assert.match(card, /optionsBusy=\{imageSwipeOptionsBusy\}/);
  assert.match(card, /prev.imageSwipeOptionsBusy === next.imageSwipeOptionsBusy/);
  assert.match(workspace, /\['randomSeedOnSwipe', 'limitGeneratedImageHeight', 'generationAspectRatio'\].includes\(key\)/);
  assert.equal((card.match(/limitHeight=\{imageSwipeOptions\?\.limitGeneratedImageHeight !== false\}/g) || []).length, 3);
  assert.match(sandbox, /limitGeneratedImageHeight: true/);
});

test('image and placeholder share capped geometry and keep the final prompt spacing', async () => {
  const css = await fs.readFile(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.css', import.meta.url), 'utf8');
  assert.match(css, /\.bb-chat-msg-card__generated-image\s*\{[^}]*margin-bottom: var\(--bb-space-3\)/);
  assert.match(css, /\.bb-chat-msg-card__generated-image\s*\{[^}]*margin-top: var\(--bb-space-3\)/);
  assert.match(css, /\.bb-chat-msg-card__generated-image \.bb-chat-msg-card__attachments\s*\{\s*padding: 0;/);
  assert.match(css, /\.bb-chat-msg-card__generated-image \.bb-chat-msg-card__image\s*\{[^}]*height: 100%;/);
});

test('image controls hide after pointer focus, retain keyboard access and use stronger scrim and shared icon shadows', async () => {
  const [css, controlsCss] = await Promise.all([
    fs.readFile(new URL('../src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.css', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/ui/molecules/ImageVariantControls/ImageVariantControls.css', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(css, /:focus-within/);
  assert.match(css, /:has\(:focus-visible\) .bb-image-generation-frame__controls/);
  assert.match(css, /:hover .bb-image-generation-frame__controls/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(css, /--bb-image-generation-scrim-base: color-mix\(in srgb, var\(--bb-overlay-chip-bg\) 80%, black 20%\)/);
  assert.match(css, /--bb-image-generation-scrim: color-mix\(in srgb, var\(--bb-image-generation-scrim-base\) 50%, black 50%\)/);
  assert.equal((css.match(/background: linear-gradient\(transparent, var\(--bb-image-generation-scrim\)\)/g) || []).length, 2);
  assert.match(controlsCss, /\.bb-image-variant-controls button svg\s*\{\s*filter: drop-shadow\(var\(--bb-portrait-text-shadow\)\);/);
});

test('generated images fade in after loading with M3 tokens and respect reduced motion', async () => {
  const read = (file) => fs.readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [component, css, card, controlsCss] = await Promise.all([
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.jsx'),
    read('src/ui/molecules/ImageGenerationFrame/ImageGenerationFrame.css'),
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/ui/molecules/ImageVariantControls/ImageVariantControls.css'),
  ]);
  assert.match(component, /loadedMediaKey === mediaKey/);
  assert.match(component, /setLoadedMediaKey\(mediaKey\)/);
  assert.match(component, /previous: media.content/);
  assert.match(component, /image\?\.complete && image.naturalWidth > 0/);
  assert.match(component, /bb-image-generation-frame__previous" aria-hidden="true" inert/);
  assert.match(component, /onAnimationEnd=/);
  assert.match(card, /key=\{message.image \? `generated-image-\$\{currentSwipeVal\}-\$\{attIdx\}`/);
  assert.match(card, /mediaKey=\{srcUrl\}/);
  assert.match(card, /<img key=\{srcUrl\}/);
  assert.match(css, /has-media-transition \.bb-image-generation-frame__current\s*\{\s*opacity: 0;/);
  assert.match(css, /animation: bb-image-generation-fade-in var\(--md-sys-motion-duration-medium\)\s*var\(--md-sys-motion-easing-decelerate\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(controlsCss, /color:/);
});
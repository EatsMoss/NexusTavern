import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, transformWithEsbuild } from 'vite';
import { normalizeMessageDisclosureWidth } from '../src/core/messages/messageDisclosurePresentation.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
let server;
let MessageDecorator;
let ChatMessageCard;
let PearlescentShader;
let MessageRecapBox;
let DateSeparator;
let ModelIcon;
let Slider;
let ChatAndAiSection;
let runtime;
let originalConfig;
let mobileServer;
let MobileChatMessageCard;
let mobileRuntime;

before(async () => {
  server = await createServer({
    configFile: false,
    root,
    resolve: { alias: {
      '@core': fileURLToPath(new URL('../src/core', import.meta.url)),
      '@ui': fileURLToPath(new URL('../src/ui', import.meta.url)),
    } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
    logLevel: 'error',
  });
  ({ MessageDecorator } = await server.ssrLoadModule('/src/ui/molecules/MessageDecorator/MessageDecorator.jsx'));
  ({ ChatMessageCard } = await server.ssrLoadModule('/src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'));
  ({ PearlescentShader } = await server.ssrLoadModule('/src/ui/atoms/PearlescentShader/PearlescentShader.jsx'));
  ({ MessageRecapBox } = await server.ssrLoadModule('/src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx'));
  ({ DateSeparator } = await server.ssrLoadModule('/src/ui/atoms/DateSeparator/DateSeparator.jsx'));
  ({ ModelIcon } = await server.ssrLoadModule('/src/ui/atoms/ModelIcon/ModelIcon.jsx'));
  ({ Slider } = await server.ssrLoadModule('/src/ui/molecules/Slider/Slider.jsx'));
  ({ ChatAndAiSection } = await server.ssrLoadModule('/src/features/customization/sections/ChatAndAiSection.jsx'));
  runtime = await server.ssrLoadModule('/src/core/customization/customizationRuntimeStore.js');
  originalConfig = runtime.getCustomizationRuntimeSnapshot();
  mobileServer = await createServer({
    configFile: false,
    root,
    resolve: { alias: {
      '@core': fileURLToPath(new URL('../src/core', import.meta.url)),
      '@ui': fileURLToPath(new URL('../src/ui', import.meta.url)),
    } },
    plugins: [{
      name: 'mobile-viewport-fixture',
      enforce: 'pre',
      load(id) {
        if (id.replace(/\\/g, '/').endsWith('/src/core/hooks/useViewport.js')) {
          return 'export function useViewport() { return { isMobile: true }; }';
        }
        return null;
      },
    }],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
    logLevel: 'error',
  });
  ({ ChatMessageCard: MobileChatMessageCard } = await mobileServer.ssrLoadModule('/src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'));
  mobileRuntime = await mobileServer.ssrLoadModule('/src/core/customization/customizationRuntimeStore.js');
});

after(async () => {
  if (originalConfig) runtime.publishCustomizationRuntime(originalConfig);
  await Promise.all([server?.close(), mobileServer?.close()]);
});

const renderAnswer = (content) => React.createElement('section', { 'data-answer-surface': true }, content);
const renderMessageCard = (content, { isLast }) => React.createElement(PearlescentShader, {
  variant: isLast ? 'last-message' : 'message', intensity: isLast ? 0.34 : 0, lowGpu: true,
}, content);
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));
const answerMarkup = (markup) => {
  const match = markup.match(/<section data-answer-surface="true">([\s\S]*?)<\/section>/);
  assert.ok(match, 'The answer surface must be rendered');
  return match[1];
};
const rule = (css, selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf('}', start) + 1);
};

test('React composes author, independent Think, answer, recap and stationary controls in reading order', () => {
  const markup = render(ChatMessageCard, {
    message: {
      id: 'reading-feed', index: 2, sender: 'Group Speaker', isUser: false,
      text: '<think>Raw thoughts</think><story>Visible answer</story><recap>Scene summary</recap>',
      swipeId: 1, swipeCount: 3,
    },
    isLast: true,
    onSwipe() {},
    onSaveEdit() {},
    onInspectPortrait() {},
    charAvatarUrl: '/speaker.png',
    renderContentSurface: renderAnswer,
  });
  const surfaceStart = markup.indexOf('<section data-answer-surface');
  const surfaceEnd = markup.indexOf('</section>', surfaceStart);
  assert.ok(markup.indexOf('bb-chat-msg-card__header') < markup.indexOf('Reasoning finished'));
  assert.ok(markup.indexOf('Reasoning finished') < surfaceStart);
  assert.ok(surfaceEnd < markup.indexOf('Scene Recap'));
  assert.ok(markup.indexOf('Scene Recap') < markup.indexOf('<footer'));
  assert.match(markup, /Group Speaker/);
  assert.match(markup, /Open Group Speaker portrait/);
  assert.doesNotMatch(markup, /Quick-edit Think|Quick-edit scene recap/);
  assert.match(markup, /2 \/ 3/);
  assert.match(answerMarkup(markup), /Visible answer/);
  assert.doesNotMatch(answerMarkup(markup), /Raw thoughts|Scene summary|bb-recap-box|<header|<footer|<button/);
});

test('expanded shared Think and recap blocks expose independent editors outside the answer', () => {
  const think = render(MessageDecorator, {
    text: 'Answer', reasoning: 'Raw thoughts', defaultReasoningOpen: true,
    onSaveThink() {}, renderBodySurface: renderAnswer,
  });
  assert.match(think, /Quick-edit Think/);
  assert.doesNotMatch(answerMarkup(think), /Quick-edit Think|Raw thoughts/);
  const recap = render(MessageRecapBox, { recapText: 'Summary', open: true, onSaveRecap() {} });
  assert.match(recap, /Quick-edit scene recap/);
  assert.match(recap, /Summary/);
  const streaming = render(MessageRecapBox, { recapText: 'Summary', open: true, isStreaming: true, onSaveRecap() {} });
  assert.doesNotMatch(streaming, /Quick-edit scene recap/);
});

test('the preview answer renderer receives last-message status without wrapping author or controls', () => {
  for (const isLast of [false, true]) {
    const calls = [];
    const markup = render(ChatMessageCard, {
      message: { id: 'status', index: 1, text: 'Answer', swipeId: 0, swipeCount: 2 },
      isLast,
      onSwipe() {},
      renderContentSurface(content, flags) {
        calls.push(flags);
        return renderAnswer(content);
      },
    });
    assert.deepEqual(calls, [{ isLast }]);
    assert.doesNotMatch(answerMarkup(markup), /bb-chat-msg-card__avatar|<header|<footer/);
  }
});

test('default decorator remains cardless for Regex Preview and retains macro and RP formatting', () => {
  const markup = render(MessageDecorator, {
    text: '<think>Consider {{user}}</think><story>**{{char}}** says "Stay, {{user}}."</story><recap>Met {{user}}</recap>',
    userName: 'Alden', charName: 'Elowen', defaultReasoningOpen: true,
    overrideRegexScripts: [],
  });
  assert.match(markup, /Consider Alden/);
  assert.match(markup, /bb-decorator-bold[^>]*>Elowen/);
  assert.match(markup, /bb-decorator-quote/);
  assert.match(markup, /bb-message-decorator__answer/);
  assert.doesNotMatch(markup, /bb-pearl-shader|data-answer-surface|\{\{user\}\}|\{\{char\}\}/);
});

test('renders inline reasoning once and shows errors outside closed reasoning', () => {
  const markup = render(MessageDecorator, {
    text: '{% if user %}<think>{{description}}</think>Answer{% endif %}',
    reasoning: '{{user}}', userName: 'Alden', defaultReasoningOpen: true,
    macroContext: { charDescription: 'Literal {{user}}' },
    overrideRegexScripts: [],
  });
  assert.match(markup, /Literal \{\{user\}\}/);
  assert.match(markup, /Alden/);
  for (const field of ['text', 'reasoning']) {
    const invalid = render(MessageDecorator, {
      [field]: '{% if user %}', defaultReasoningOpen: false,
      overrideRegexScripts: [],
    });
    assert.match(invalid, /Template error:/);
  }
});

test('reasoning-only and recap-only messages do not create an empty answer effect', () => {
  for (const text of ['<think>Thinking only</think>', '<recap>Summary only</recap>']) {
    const markup = render(MessageDecorator, { text, renderBodySurface: renderAnswer });
    assert.match(markup, /bb-recap-box/);
    assert.doesNotMatch(markup, /data-answer-surface|bb-message-decorator__answer/);
  }
});

test('reasoning-only cards retain a shared reading disclosure and stationary controls on desktop and mobile', () => {
  try {
    for (const chatLayout of ['classic']) {
      for (const reasoningAutoExpand of [false, true]) {
        const config = { ...originalConfig, chatLayout,
          chatAndAi: { ...originalConfig.chatAndAi, reasoningAutoExpand },
        };
        runtime.publishCustomizationRuntime(config);
        mobileRuntime.publishCustomizationRuntime(config);
        for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
          for (const isLast of [false, true]) {
            for (const text of ['', ' \n ', '<think>Plan</think>', '<story></story>', '<p></p>']) {
              const markup = render(Component, {
                message: { id: 'reasoning-only', index: 2, text, reasoning: 'Plan',
                  reasoningDurationMs: 2100, swipeId: 1, swipeCount: 3 },
                isLast, onSwipe() {}, onSaveEdit() {}, renderContentSurface: renderAnswer,
              });
              assert.match(markup, new RegExp(`bb-chat-msg-card--${chatLayout}`));
              assert.match(markup, /bb-recap-box[^"<>]*bb-message-decorator__reasoning/);
              assert.match(markup, /Reasoning finished/);
              assert.match(markup, /2\.1s/);
              assert.match(markup, /2 \/ 3/);
              assert.match(markup, new RegExp(`aria-expanded="${reasoningAutoExpand}"`));
              assert.ok(markup.indexOf('bb-message-decorator__reasoning') < markup.indexOf('<footer'));
              assert.ok(markup.indexOf('<footer') < markup.indexOf('bb-chat-msg-card__swipes'));
              assert.doesNotMatch(markup, /bb-message-decorator__recap/);
              if (text !== '<p></p>') assert.doesNotMatch(markup, /data-answer-surface/);
            }
          }
        }
      }
    }
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
    mobileRuntime.publishCustomizationRuntime(originalConfig);
  }
});

test('waiting, thinking, live answer and live recap keep their own streaming presentation', () => {
  const waiting = render(MessageDecorator, { isStreaming: true, streamPhase: 'waiting', renderBodySurface: renderAnswer });
  assert.match(answerMarkup(waiting), /Waiting for response/);
  const thinking = render(MessageDecorator, { reasoning: '## Plan\nConsider the scene', isStreaming: true, renderBodySurface: renderAnswer });
  assert.match(thinking, /bb-recap-box--streaming/);
  assert.doesNotMatch(thinking, /data-answer-surface/);
  const answer = render(MessageDecorator, { text: 'The answer grows', reasoning: 'Plan', isStreaming: true, renderBodySurface: renderAnswer });
  assert.match(answerMarkup(answer), /bb-stream-word/);
  assert.doesNotMatch(answerMarkup(answer), /bb-recap-box/);
  const recap = render(MessageDecorator, { text: '<story>Finished answer</story><recap>New summary', isStreaming: true, renderBodySurface: renderAnswer });
  assert.match(answerMarkup(recap), /Finished/);
  assert.ok(recap.indexOf('</section>') < recap.indexOf('Writing recap'));
  assert.match(recap, /bb-recap-box--streaming/);
});

test('rich HTML, tables and stalled output stay inside the answer with unchanged sanitization', () => {
  const markup = render(MessageDecorator, {
    text: '<div><strong>Rich answer</strong><table><tr><td>Cell</td></tr></table></div>',
    reasoning: 'Independent thoughts',
    renderBodySurface: renderAnswer,
  });
  assert.match(answerMarkup(markup), /Rich answer/);
  assert.match(answerMarkup(markup), /<table/);
  assert.doesNotMatch(answerMarkup(markup), /Independent thoughts|bb-recap-box/);
  const stalled = render(MessageDecorator, { text: 'Waiting at the tail', isStreaming: true, streamStalled: true, renderBodySurface: renderAnswer });
  assert.match(answerMarkup(stalled), /bb-decorator-stall-dots/);
});

test('user variants and attachment-only messages retain their existing display behavior', () => {
  const user = render(ChatMessageCard, {
    message: { id: 'user', index: 3, sender: 'Alden', isUser: true, text: 'User variant', swipeId: 1, swipeCount: 2 },
    onSwipe() {}, onSaveEdit() {}, renderContentSurface: renderAnswer,
  });
  assert.match(answerMarkup(user), /User variant/);
  assert.match(user, /2 \/ 2/);
  assert.doesNotMatch(user, /Scene Recap/);
  const attachment = render(ChatMessageCard, {
    message: { id: 'file', index: 4, isUser: true, text: '', attachments: [{ name: 'notes.txt', url: '/notes.txt', type: 'text/plain' }] },
    renderContentSurface: renderAnswer,
  });
  assert.match(attachment, /notes.txt/);
  assert.doesNotMatch(attachment, /data-answer-surface/);
});

test('reasoning parse and auto-expand settings still govern the shared Think block', () => {
  try {
    runtime.publishCustomizationRuntime({ ...originalConfig, chatAndAi: { ...originalConfig.chatAndAi, reasoningAutoParse: false } });
    const unparsed = render(MessageDecorator, { text: '<think>Inline thoughts</think>Answer', renderBodySurface: renderAnswer });
    assert.doesNotMatch(unparsed, /Reasoning finished/);
    assert.match(answerMarkup(unparsed), /Inline thoughts/);
    runtime.publishCustomizationRuntime({ ...originalConfig, chatAndAi: { ...originalConfig.chatAndAi, reasoningAutoExpand: true } });
    const expanded = render(MessageDecorator, { text: 'Answer', reasoning: 'Expanded thoughts', renderBodySurface: renderAnswer });
    assert.match(expanded, /bb-recap-box--open/);
    assert.match(expanded, /Expanded thoughts/);
    assert.doesNotMatch(answerMarkup(expanded), /Expanded thoughts/);
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
  }
});

test('Classic pearlescence keeps the message background and frame when decorative layers are disabled', () => {
  const css = read('ui/atoms/PearlescentShader/PearlescentShader.css');
  const surface = rule(css, '.bb-pearl-shader--last-message');
  assert.match(surface, /background-color: var\(--bb-mes-card-bg, var\(--bb-page-card-bg\)\)/);
  assert.match(surface, /border: 1px solid/);
  assert.match(surface, /box-shadow: var\(--bb-inset-shadow\)/);
  assert.match(surface, /border-radius: var\(--bb-control-radius\)/);
  const decoration = rule(css, '.bb-pearl-shader--last-message > .bb-pearl-shader__fallback');
  assert.match(decoration, /opacity: var\(--bb-mes-bg-opacity/);
  assert.doesNotMatch(decoration, /mask-image:|mask-composite:/);
  assert.match(surface, /--bb-mes-backdrop-filter/);
  assert.match(rule(css, '.bb-pearl-shader--last-message.bb-pearl-shader--off'), /background-color: var\(--bb-mes-card-bg, var\(--bb-page-card-bg\)\)/);
  for (const props of [{ shaderStyle: 'off' }, { intensity: 0 }, { lowGpu: true }]) {
    const markup = render(PearlescentShader, { ...props, children: 'Answer' });
    assert.match(markup, /bb-pearl-shader--off/);
    assert.doesNotMatch(markup, /<canvas|bb-pearl-shader__fallback/);
    assert.match(markup, /Answer/);
  }
  assert.match(render(PearlescentShader, { lowGpu: true, intensity: 0.15 }), /--bb-pearl-intensity:0.15/);
  assert.doesNotMatch(read('features/customization/sections/LayoutAndSurfacesSection.jsx'), /showAnyAtmosphere\s*=\s*!lowGpu|disabled=\{lowGpu\}/);
  assert.doesNotMatch(read('features/customization/sections/AmbientStageLightsExpander.jsx'), /disabled=\{lowGpu\}/);
  assert.doesNotMatch(read('features/customization/sections/SplashTransitionExpander.jsx'), /disabled=\{lowGpu\}/);
  const fallback = css.slice(css.lastIndexOf('.bb-pearl-shader--last-message > .bb-pearl-shader__fallback {'));
  assert.match(fallback, /--bb-pearl-intensity/);
  assert.doesNotMatch(fallback.slice(0, fallback.indexOf('}') + 1), /--bb-page-card-bg|--bb-shader-base/);
  const shader = read('ui/atoms/PearlescentShader/PearlescentShader.jsx');
  assert.match(shader, /alpha: true,\s*premultipliedAlpha: false/);
  assert.match(shader, /gl_FragColor = vec4\(iridescent \+ crest \* u_pearlC, clamp\(caustic \* mask, 0\.0, 1\.0\)\)/);
});

test('boxed last messages delegate their background only to the live-tail shader shell', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCardBoxed.css');
  const card = rule(css, '.bb-chat-msg-card--classic.bb-chat-msg-card--boxed');
  assert.match(card, /background: var\(--bb-mes-card-bg, var\(--bb-page-card-bg\)\)/);
  assert.match(card, /backdrop-filter: var\(--bb-mes-backdrop-filter, none\)/);
  const tail = rule(css, '.bb-pearl-shader--last-message .bb-chat-msg-card--classic.bb-chat-msg-card--boxed.bb-chat-msg-card--last');
  assert.match(tail, /background: transparent/);
  assert.match(tail, /border-color: transparent/);
  assert.match(tail, /backdrop-filter: none/);
  const selectedTail = rule(css, '.bb-pearl-shader--last-message .bb-chat-msg-card--boxed.bb-chat-msg-card--last.bb-chat-msg-card--selected');
  assert.match(selectedTail, /background: color-mix\([^;]*transparent\)/);
  assert.doesNotMatch(css, /^\.bb-chat-msg-card--classic\.bb-chat-msg-card--boxed\.bb-chat-msg-card--last\s*\{/m);
  assert.doesNotMatch(css, /^\.bb-chat-msg-card--boxed\.bb-chat-msg-card--last\.bb-chat-msg-card--selected\s*\{/m);
});

test('reading rhythm keeps typography and author hierarchy with compact inter-message spacing', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
  const message = rule(css, '.bb-chat-msg-card');
  assert.match(message, /--bb-msg-line-height: 1\.65/);
  assert.match(message, /--bb-msg-paragraph-gap: 0\.8em/);
  assert.match(message, /--bb-msg-block-gap: var\(--bb-space-4\)/);
  const sender = rule(css, '.bb-chat-msg-card__sender');
  assert.match(sender, /font-family: var\(--bb-font-body\)/);
  assert.match(sender, /font-size: var\(--bb-body-size\)/);
  assert.doesNotMatch(sender, /--bb-headline-size/);
  const body = rule(read('ui/molecules/MessageDecorator/MessageDecorator.css'), '.bb-decorator-body');
  assert.match(body, /line-height: var\(--bb-msg-line-height, 1\.65\)/);
  assert.match(body, /gap: var\(--bb-msg-paragraph-gap, 0\.8em\)/);
  const viewport = read('features/chat/ChatViewport.css');
  assert.match(rule(viewport, '.bb-chat-viewport__stream'), /--bb-chat-feed-gap: var\(--bb-space-3\)/);
  assert.match(rule(viewport, '.bb-chat-viewport__track'), /gap: var\(--bb-chat-feed-gap\)/);
});

test('Think retains its secondary reading disclosure while Scene Recap and image prompts stay boxed', () => {
  const markup = render(MessageDecorator, {
    text: '<think>Thoughts</think><story>Answer</story><recap>Summary</recap>',
    defaultReasoningOpen: true, renderBodySurface: renderAnswer,
  });
  assert.equal((markup.match(/bb-recap-box--reading/g) || []).length, 1);
  assert.doesNotMatch(answerMarkup(markup), /bb-recap-box--reading/);
  assert.doesNotMatch(render(MessageRecapBox, { recapText: 'Image prompt' }), /bb-recap-box--reading/);
  const css = read('ui/molecules/MessageRecapBox/MessageRecapBox.css');
  const reading = rule(css, '.bb-recap-box.bb-recap-box--reading:is(.bb-recap-box--open, .bb-recap-box--streaming, :hover)');
  assert.match(reading, /width: fit-content/);
  assert.match(reading, /background: transparent/);
  assert.match(reading, /border: none/);
  assert.match(reading, /box-shadow: none/);
  assert.match(reading, /backdrop-filter: none/);
  assert.match(rule(css, '.bb-recap-box--reading .bb-recap-box__bar:focus-visible'), /outline: 1px solid/);
  assert.match(rule(css, '.bb-recap-box--reading .bb-recap-box__body'), /border-inline-start: 2px solid/);
});

test('collapsed reading disclosures retain duration and state without token counters or help', () => {
  for (const isStreaming of [false, true]) {
    const markup = render(MessageRecapBox, {
      variant: 'reading', recapText: 'Private reasoning', label: 'Reasoning finished',
      isStreaming, streamingLabel: 'Considering the scene', metaLabel: '2.4s',
    });
    assert.match(markup, /bb-recap-box--reading/);
    assert.match(markup, /aria-expanded="false"/);
    assert.match(markup, /bb-recap-box__meta[^>]*>2\.4s/);
    assert.doesNotMatch(markup, /bb-token-count-chip|bb-recap-box__help|Private reasoning/);
    assert.match(markup, isStreaming ? /aria-label="Considering the scene"/ : /aria-label="Reasoning finished"/);
  }
  const compressed = render(MessageRecapBox, {
    variant: 'reading', recapText: 'Summary', isCompressed: true,
  });
  assert.match(compressed, /Compressed/);
  assert.doesNotMatch(compressed, /bb-token-count-chip|bb-recap-box__help/);
});

test('expanded reading disclosures restore tokens, keyboard-accessible help and independent editing', () => {
  const markup = render(MessageRecapBox, {
    variant: 'reading', recapText: 'Independent summary', open: true, onSaveRecap() {},
  });
  assert.match(markup, /aria-expanded="true"/);
  assert.match(markup, /bb-token-count-chip/);
  assert.match(markup, /bb-recap-box__help[^>]*tabindex="0"/);
  assert.match(markup, /aria-label="Quick-edit scene recap"/);
  assert.match(markup, /Independent summary/);
});

test('default boxed consumers retain collapsed tokens, help and metadata badges', () => {
  const markup = render(MessageRecapBox, {
    recapText: 'Image prompt', label: 'Image Prompt', metaLabel: '2.4s',
  });
  assert.doesNotMatch(markup, /bb-recap-box--reading|bb-recap-box__meta/);
  assert.match(markup, /bb-token-count-chip/);
  assert.match(markup, /bb-recap-box__help/);
  assert.match(markup, /bb-m3-badge__label[^>]*>2\.4s/);
});

test('cards without explicit disclosure settings keep the committed full-width recap surface', () => {
  for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
    for (const actionsDisabled of [false, true]) {
      for (const isLast of [false, true]) {
        for (const reasoning of ['', 'Plan']) {
          const markup = render(Component, {
            message: { id: 'committed-recap', index: 2, text: '<story>Answer</story><recap>Summary</recap>', reasoning },
            isLast, actionsDisabled, onSwipe() {}, onSaveEdit() {},
            renderContentSurface: renderAnswer,
          });
          const recap = markup.indexOf('bb-message-decorator__recap');
          const footer = markup.slice(markup.indexOf('<footer'), markup.indexOf('</footer>'));
          assert.equal((markup.match(/bb-message-decorator__recap/g) || []).length, 1);
          assert.ok(markup.indexOf('</section>') < recap && recap < markup.indexOf('<footer'));
          assert.match(markup, /class="bb-recap-box bb-message-decorator__recap"/);
          const recapMarkup = markup.slice(markup.lastIndexOf('<div class="bb-recap-box', recap), markup.indexOf('<footer'));
          assert.match(recapMarkup, /bb-recap-box__bar/);
          assert.match(recapMarkup, /Scene Recap/);
          assert.match(recapMarkup, /bb-token-count-chip/);
          assert.match(recapMarkup, /bb-recap-box__help/);
          assert.match(recapMarkup, /bb-recap-box__chevron-wrap/);
          assert.doesNotMatch(recapMarkup, /bb-recap-box--reading|bb-recap-box--compact|bb-progress-status/);
          assert.doesNotMatch(footer, /bb-message-decorator__recap/);
          assert.match(footer, /bb-chat-msg-card__swipe-stepper/);
          assert.match(footer, /aria-label="Edit message"/);
          assert.doesNotMatch(answerMarkup(markup), /Plan|Summary|bb-recap-box/);
        }
      }
    }
  }
  const css = read('ui/molecules/MessageRecapBox/MessageRecapBox.css');
  const surface = rule(css, '.bb-recap-box');
  assert.match(surface, /width: 100%/);
  assert.match(surface, /border-radius: var\(--bb-control-radius, 8px\)/);
  assert.match(surface, /border: 1px solid var\(--bb-page-border-subtle, transparent\)/);
  assert.match(rule(css, '.bb-recap-box__bar'), /min-height: 32px;\s*padding: 4px 11px/);
  assert.match(rule(css, '.bb-recap-box__icon'), /width: 15px;\s*height: 15px/);
  const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.match(rule(mobile, '.bb-recap-box__bar'), /min-height: 44px;\s*gap: 10px;\s*padding: 7px 14px/);
  assert.match(rule(mobile, '.bb-recap-box__icon'), /width: 18px;\s*height: 18px/);
});

test('Scene Recap retains committed streaming, compression and macro behavior without a completion badge', () => {
  for (const disclosureVariant of ['boxed']) {
    const writing = render(MessageDecorator, {
      text: '<story>Answer</story><recap>{{char}} met {{user}}', isStreaming: true,
      charName: 'Aria', userName: 'Alden', disclosureVariant, renderBodySurface: renderAnswer,
    });
    assert.match(writing, /bb-recap-box--streaming bb-message-decorator__recap/);
    assert.match(writing, /Writing recap/);
    assert.match(writing, /bb-recap-box__chevron-wrap/);
    assert.ok(writing.indexOf('</section>') < writing.indexOf('bb-message-decorator__recap'));
    assert.doesNotMatch(writing, /bb-recap-box--reading|bb-recap-box--compact|bb-progress-status/);
    const compressed = render(MessageDecorator, {
      text: '<story>Answer</story><recap>Summary</recap>', isRecapCompressed: true, disclosureVariant,
    });
    assert.match(compressed, /bb-recap-box__chip--compressed/);
    assert.match(compressed, /bb-token-count-chip/);
    const expanded = render(MessageRecapBox, { recapText: 'Aria met Alden', open: true, onSaveRecap() {} });
    assert.match(expanded, /Aria met Alden/);
    assert.match(expanded, /aria-label="Quick-edit scene recap"/);
    assert.doesNotMatch(render(MessageDecorator, {
      text: '<story>Answer</story><recap>Summary</recap>', isUser: true, disclosureVariant,
    }), /bb-message-decorator__recap/);
  }
});

test('reading disclosures toggle by keyboard without intercepting help or edit controls', async () => {
  const source = read('ui/molecules/MessageRecapBox/MessageRecapBox.jsx');
  const { code } = await transformWithEsbuild(source.slice(source.indexOf('export function MessageRecapBox(')), 'recap-keyboard.jsx', {
    loader: 'jsx', format: 'cjs', jsx: 'transform',
  });
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, React,
    useState: (initial) => [initial, () => {}],
    useMemo: (compute) => compute(), useEffect: () => {}, useRef: (initial) => ({ current: initial }),
    estimateTextTokens: () => 5,
    normalizeMessageDisclosureWidth,
    Icon: () => null, Badge: () => null, TokenCountChip: () => null,
    Tooltip: () => null, Button: () => null, Textarea: () => null, OverlayScrollArea: () => null,
  });
  const opened = [];
  const tree = module.exports.MessageRecapBox({
    variant: 'reading', recapText: 'Summary', onOpenChange: (open) => opened.push(open),
  });
  const bar = React.Children.toArray(tree.props.children)[0];
  let prevented = 0;
  const currentTarget = {};
  const event = (key, target = currentTarget) => ({
    key, target, currentTarget, preventDefault() { prevented++; },
  });
  bar.props.onKeyDown(event('Enter'));
  bar.props.onKeyDown(event(' '));
  assert.deepEqual(opened, [true, true]);
  assert.equal(prevented, 2);
  for (const key of ['Enter', ' ']) bar.props.onKeyDown(event(key, {}));
  bar.props.onKeyDown(event('ArrowDown'));
  assert.equal(opened.length, 2);
  assert.equal(prevented, 2, 'Descendant controls retain their native keyboard behavior');
});

test('chat always uses full-width boxed reasoning and recap without wrapping the answer or controls', () => {
  for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
    for (const actionsDisabled of [false, true]) {
      for (const disclosureWidth of ['full-width', 'fit-content']) {
        for (const portraitScale of [50, 85, 100]) {
          for (const isLast of [false, true]) {
            const markup = render(Component, {
              message: { index: 3, sender: 'Aria', reasoning: 'Private plan',
                text: '<story>Visible answer</story><recap>Scene summary</recap>' },
              disclosureWidth, isLast, actionsDisabled, portraitScale,
              onSwipe() {}, onSaveEdit() {}, renderContentSurface: renderAnswer,
            });
            const blocks = markup.match(/<div class="bb-recap-box(?: |")[^>]+>/g) || [];
            assert.equal(blocks.length, 2);
            for (const block of blocks) {
              assert.match(block, /data-collapsed-width="full-width"/);
              assert.equal(block.includes('bb-recap-box--reading'), false);
            }
            const think = markup.indexOf('bb-message-decorator__reasoning');
            const answer = markup.indexOf('<section');
            const recap = markup.indexOf('bb-message-decorator__recap');
            assert.ok(think < answer && answer < recap && recap < markup.indexOf('<footer'));
            assert.doesNotMatch(answerMarkup(markup), /Private plan|Scene summary|bb-recap-box/);
            assert.match(markup, /bb-chat-msg-card__swipe-stepper/);
            assert.match(markup, /aria-label="Edit message"/);
          }
        }
      }
    }
  }
});

test('shared preview width preserves absent blocks, streaming state, compression and reasoning open defaults', () => {
  for (const disclosureVariant of ['boxed']) {
    for (const disclosureWidth of ['full-width', 'fit-content']) {
      const props = { disclosureVariant, disclosureWidth, renderBodySurface: renderAnswer };
      const plain = render(MessageDecorator, { ...props, text: 'Just the answer' });
      assert.doesNotMatch(plain, /bb-recap-box|data-collapsed-width/);
      for (const content of [
        { reasoning: 'Plan only', text: '' },
        { text: '<recap>Summary only</recap>' },
      ]) {
        const markup = render(MessageDecorator, { ...props, ...content });
        assert.equal((markup.match(/data-collapsed-width=/g) || []).length, 1);
        assert.doesNotMatch(markup, /data-answer-surface/);
      }
      const expanded = render(MessageDecorator, {
        ...props, reasoning: 'Independent plan', defaultReasoningOpen: true,
        text: '<story>Answer</story><recap>Summary</recap>', onSaveThink() {}, onSaveRecap() {},
      });
      assert.equal((expanded.match(/aria-expanded="true"/g) || []).length, 1);
      assert.equal((expanded.match(/aria-expanded="false"/g) || []).length, 1);
      assert.match(expanded, /aria-label="Quick-edit Think"/);
      const streaming = render(MessageDecorator, {
        ...props, text: '<story>Answer</story><recap>Partial summary',
        isStreaming: true, isRecapCompressed: true,
      });
      assert.match(streaming, /bb-recap-box--streaming/);
      assert.match(streaming, /Writing recap/);
      assert.match(streaming, new RegExp(`data-collapsed-width="${disclosureWidth}"`));
      const compressed = render(MessageDecorator, {
        ...props, text: '<story>Answer</story><recap>Summary</recap>', isRecapCompressed: true,
      });
      assert.match(compressed, /bb-recap-box__chip--compressed/);
      for (const open of [false, true]) {
        const block = render(MessageRecapBox, {
          variant: disclosureVariant, disclosureWidth, open, recapText: 'Summary', onSaveRecap() {},
        });
        assert.equal(block.includes('bb-recap-box--open'), open);
        assert.match(block, new RegExp(`aria-expanded="${open}"`));
        assert.equal(block.includes('bb-token-count-chip'), open || disclosureVariant === 'boxed');
        assert.equal(block.includes('Quick-edit scene recap'), open);
      }
    }
  }
  for (const disclosureWidth of [undefined, null, 'unknown']) {
    const markup = render(MessageDecorator, {
      disclosureWidth, reasoning: 'Plan', text: '<story>Answer</story><recap>Summary</recap>',
    });
    assert.equal((markup.match(/bb-recap-box--reading/g) || []).length, 1);
    assert.doesNotMatch(markup, /data-collapsed-width/);
  }
});

test('author headers use existing typography and can wrap without clipping controls or checkpoints', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
  for (const selector of ['.bb-chat-msg-card__header', '.bb-chat-msg-card__sender-wrap', '.bb-chat-msg-card__header-right']) {
    const declarations = rule(css, selector);
    assert.match(declarations, /flex-wrap: wrap/);
    assert.doesNotMatch(declarations, /(?:^|;)\s*(?:height|max-height):/);
  }
  const sender = rule(css, '.bb-chat-msg-card__sender');
  assert.match(sender, /font-size: var\(--bb-body-size\)/);
  assert.match(sender, /margin: 0/);
  assert.match(sender, /max-width: 100%/);
  assert.match(sender, /text-overflow: ellipsis/);
  const name = 'A long character name that must remain available when truncated';
  const markup = render(ChatMessageCard, {
    message: { index: 2, sender: name, text: 'Reply', isUser: false },
  });
  assert.match(markup, new RegExp(`<h3 class="bb-chat-msg-card__sender" title="${name}">${name}</h3>`));
});

test('user and AI author rows retain centered author lines and separate metadata at every portrait size', () => {
  for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
    for (let portraitScale = 50; portraitScale <= 100; portraitScale += 5) {
      for (const isUser of [false, true]) {
        for (const isLast of [false, true]) {
          const sender = isUser ? 'Élodie' : 'Анна';
          const markup = render(Component, {
            message: { id: 'aligned-author', index: 2, sender, isUser, text: 'Reply', time: '21:42' },
            portraitScale, isLast, dimmed: !isLast,
          });
          assert.match(markup, new RegExp(`bb-chat-msg-card--${isUser ? 'user' : 'ai'}`));
          assert.match(markup, new RegExp(`data-portrait-scale="${portraitScale}"`));
          assert.match(markup, new RegExp(`style="--bb-msg-portrait-scale:${portraitScale / 100}"`));
          assert.match(markup, /bb-chat-msg-card__avatar-rail[\s\S]*?bb-chat-msg-card__surface[\s\S]*?<header/);
          const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
          assert.match(header, /bb-chat-msg-card__sender-wrap[\s\S]*?bb-chat-msg-card__inline-avatar[\s\S]*?<div class="bb-chat-msg-card__author-line"><h3/);
          assert.match(header, /<\/h3><\/div><\/div><div class="bb-chat-msg-card__metadata">/);
          assert.match(header, />21:42<\/time>/);
          assert.match(header, new RegExp(`<h3 class="bb-chat-msg-card__sender" title="${sender}">${sender}</h3>`));
          assert.doesNotMatch(header, /style="[^"]*(?:top:|margin-top:|transform:|translate:)/);
        }
      }
    }
  }
});

test('the message surface receives the whole message on desktop and mobile and preserves last-message flags', () => {
  const calls = [];
  try {
    for (const chatLayout of ['classic']) {
      runtime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      for (const isLast of [false, true]) {
        const markup = render(ChatMessageCard, {
          message: { index: 2, sender: 'Speaker', text: 'Answer' }, isLast,
          renderContentSurface: renderAnswer,
          renderMessageSurface(content, flags) { calls.push({ type: content.type, flags }); return content; },
        });
        assert.match(answerMarkup(markup), /Answer/);
      }
    }
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
  }
  assert.deepEqual(calls, [
    { type: 'article', flags: { isLast: false } },
    { type: 'article', flags: { isLast: true } },
  ]);
  const viewport = read('features/chat/ChatViewport.jsx');
  assert.match(viewport, /const isLatest = isLast && !chatMetaStats.hasMoreNewer/);
  assert.match(viewport, /variant=\{isLatest \? 'last-message' : 'message'\}/);
  assert.match(viewport, /intensity=\{isLatest \? shaderIntensity : 0\}/);
  assert.match(viewport, /renderMessageSurface=\{renderMessageSurface\}/);
  assert.doesNotMatch(viewport, /renderContentSurface=/);
});

test('the viewport applies the shader only to the real chat tail, retaining the same element tree through pagination and history', async () => {
  const viewport = read('features/chat/ChatViewport.jsx');
  const start = viewport.indexOf('  const renderMessageSurface = useCallback(');
  const end = viewport.indexOf('  return (', start);
  assert.ok(start >= 0 && end > start);
  const { code } = await transformWithEsbuild(viewport.slice(start, end), 'message-surface.jsx', {
    loader: 'jsx', format: 'cjs', jsx: 'transform',
  });
  const content = React.createElement('article', { 'data-message-index': 4 }, 'Reply');
  const meta = { hasMoreNewer: false };
  const makeSurface = (options = {}) => vm.runInNewContext(`${code}\nrenderMessageSurface;`, {
    React, PearlescentShader, useCallback: (callback) => callback,
    chatMetaStats: meta, shaderStyle: 'nacre', shaderIntensity: 0.34,
    timelinesOpen: false, lowGpu: true, ...options,
  });
  const surface = makeSurface();
  for (const hasMoreNewer of [false, true]) {
    meta.hasMoreNewer = hasMoreNewer;
    for (const isLast of [false, true]) {
      const element = surface(content, { isLast });
      const isLatest = isLast && !hasMoreNewer;
      assert.equal(element.type, PearlescentShader);
      assert.equal(element.key, null);
      assert.equal(element.props.children, content);
      assert.equal(element.props.variant, isLatest ? 'last-message' : 'message');
      assert.equal(element.props.intensity, isLatest ? 0.34 : 0);
      const markup = renderToStaticMarkup(element);
      assert.match(markup, /<article data-message-index="4">Reply<\/article>/);
      assert.equal((markup.match(/class="bb-pearl-shader /g) || []).length, 1);
      if (!isLatest) assert.doesNotMatch(markup, /last-message|<canvas|__fallback/);
    }
  }
  meta.hasMoreNewer = false;
  for (const options of [{ shaderStyle: 'off' }, { shaderIntensity: 0 }]) {
    const element = makeSurface(options)(content, { isLast: true });
    const markup = renderToStaticMarkup(element);
    assert.equal(element.props.variant, 'last-message');
    assert.doesNotMatch(markup, /<canvas|__fallback/);
  }
  assert.equal(makeSurface({ timelinesOpen: true })(content, { isLast: true }).props.paused, true);
  for (const hasMoreNewer of [false, true]) {
    meta.hasMoreNewer = hasMoreNewer;
    for (const isLast of [false, true]) {
      const element = makeSurface()(content, { isLast });
      assert.equal(element.type, PearlescentShader);
      assert.equal(element.key, null);
      assert.equal(element.props.children, content);
      assert.equal(element.props.variant, isLast && !hasMoreNewer ? 'last-message' : 'message');
      assert.equal(element.props.intensity, isLast && !hasMoreNewer ? 0.34 : 0);
    }
  }
});

test('shared portrait sliders announce their label and percentage in flat and inline variants', () => {
  for (const variant of ['flat', 'inline']) {
    const markup = render(Slider, { label: 'Portrait scale', variant, unit: '%', min: 50, max: 100, value: 75 });
    assert.match(markup, /aria-label="Portrait scale" aria-valuetext="75%"/);
    assert.match(markup, /type="range"/);
  }
});

test('personalization renders only the requested saved portrait-size setting and updates its config key', () => {
  const patches = [];
  const props = { customization: { config: originalConfig, updateConfig: (patch) => patches.push(patch) },
    visibleKeys: new Set(['chat-portrait-scale']) };
  const markup = render(ChatAndAiSection, props);
  assert.match(markup, /Chat Portrait Size/);
  assert.match(markup, /type="range"[^>]*min="50"[^>]*max="100"[^>]*step="5"[^>]*aria-label="Chat Portrait Size"[^>]*aria-valuetext="85%"[^>]*value="85"/);
  assert.doesNotMatch(markup, /Hide Chat Portraits|Message Metadata &amp; Badges|Floating Avatar Animation|Chat Layout/);
  const tree = ChatAndAiSection(props);
  const group = tree.props.children.find((child) => child?.props?.title === 'Message Cards, Portraits & Touch');
  const slider = group.props.children.find((child) => child?.props?.label === 'Chat Portrait Size');
  slider.props.onChange(70);
  assert.deepEqual(patches, [{ chatPortraitScale: 70 }]);
});

test('Classic chat renders the same portrait sizing, boxed disclosures and inline controls in every message state', () => {
  for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
    for (const portraitScale of [50, 70, 85, 100]) {
      for (const isLast of [false, true]) {
        for (const message of [
          { text: 'Short reply', reasoning: 'Plan' },
          { text: 'Long reply.\n\n'.repeat(20) },
          { text: 'Persona reply', isUser: true },
          { text: 'System notice', isSystem: true },
          { text: '', reasoning: 'Thinking', isStreaming: true },
          { text: 'Live reply', isStreaming: true },
          { text: '<story>Answer</story><recap>Summary</recap>', reasoning: 'Plan' },
          { text: '<recap>Summary only</recap>' },
          { text: '', attachments: [{ url: '/note.txt', name: 'note.txt', kind: 'file' }] },
          { text: 'Plugin reply', plugin: { id: 'comfyui' } },
        ]) {
          const props = { message: { index: 3, sender: 'Speaker', swipeId: 1, swipeCount: 3, ...message },
            portraitScale, isLast, dimmed: !isLast, onSwipe() {}, onSaveEdit() {}, onManageCheckpoint() {},
            renderMessageSurface: renderMessageCard };
          const markup = render(Component, props);
          assert.match(markup, /bb-chat-msg-card--classic/);
          assert.match(markup, /bb-chat-msg-card--boxed/);
          assert.match(markup, new RegExp(`data-portrait-scale="${portraitScale}"`));
          assert.ok(markup.includes(`style="--bb-msg-portrait-scale:${portraitScale / 100}"`));
          assert.doesNotMatch(markup, /bb-chat-msg-card--header|bb-chat-msg-card--overlapping|data-controls-size|data-controls-placement|data-shrink-history|data-character-portrait-shape/);
          assert.equal((markup.match(/<article\b/g) || []).length, 1);
          assert.equal((markup.match(/<footer\b/g) || []).length, 1);
          assert.equal(markup.includes('aria-label="Edit message"'), message.plugin?.id !== 'comfyui');
          assert.match(markup, /bb-kebab-menu__trigger/);
          const blocks = markup.match(/<div class="bb-recap-box(?: |")[^>]+>/g) || [];
          for (const block of blocks) {
            assert.match(block, /data-collapsed-width="full-width"/);
            assert.doesNotMatch(block, /bb-recap-box--reading/);
          }
          assert.equal(markup.includes('bb-chat-msg-card--dimmed'), !isLast);
          assert.match(markup, isLast ? /bb-pearl-shader--last-message/ : /bb-pearl-shader--message /);
        }
      }
    }
  }
});

test('Classic cards retain streaming, attachment, user, system, plugin and multi-select message states', () => {
  try {
    const config = { ...originalConfig, chatPortraitScale: 85 };
    runtime.publishCustomizationRuntime(config);
    mobileRuntime.publishCustomizationRuntime(config);
    for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
      for (const isLast of [false, true]) {
        for (const message of [
          { text: 'User reply', isUser: true },
          { text: 'System notice', isSystem: true },
          { text: '', isStreaming: true, streamPhase: 'waiting' },
          { text: '', reasoning: 'Thinking', isStreaming: true },
          { text: 'Live reply', isStreaming: true },
          { text: '<recap>Recap only</recap>' },
          { text: '', attachments: [{ url: '/notes.txt', name: 'notes.txt', kind: 'file' }] },
          { text: 'Plugin reply', plugin: { id: 'other-plugin' } },
        ]) {
          const common = {
            message: { id: 'comparison', index: 4, sender: 'Speaker', ...message }, isLast,

            charAvatarUrl: '/character.png', userAvatarUrl: '/persona.png',
            onInspectPortrait() {}, onSwipe() {}, onSaveEdit() {},
          };
          const markup = render(Component, common);
          assert.match(markup, /bb-chat-msg-card--classic/);
          assert.match(markup, /bb-chat-msg-card--boxed/);
          assert.doesNotMatch(markup, /bb-chat-msg-card--header|bb-recap-box--reading/);
          assert.equal((markup.match(/<article\b/g) || []).length, 1);
          const selected = render(Component, { ...common, multiSelectActive: true, multiSelected: true });
          assert.match(selected, /bb-chat-msg-card--selected/);
          assert.doesNotMatch(selected, /Open Speaker portrait/);
        }
      }
    }
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
    mobileRuntime.publishCustomizationRuntime(originalConfig);
  }
});

test('shader activation and history transitions keep the message subtree at the same reconciliation position', async () => {
  const source = read('ui/atoms/PearlescentShader/PearlescentShader.jsx');
  const { code } = await transformWithEsbuild(source.slice(source.indexOf('export function PearlescentShader(')), 'shader-shell.jsx', {
    loader: 'jsx', format: 'cjs', jsx: 'transform',
  });
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, React, DEFAULT_SHADER_FPS: 28,
    useEffect: () => {}, useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
  });
  const content = React.createElement('article', null, 'Reply');
  for (const props of [
    { variant: 'last-message' },
    { variant: 'last-message', lowGpu: true },
    { variant: 'last-message', shaderStyle: 'off' },
    { variant: 'last-message', intensity: 0 },
    { variant: 'message', intensity: 0 },
    { variant: 'last-message' },
  ]) {
    const shell = module.exports.PearlescentShader({ ...props, children: content });
    assert.equal(shell.type, 'div');
    assert.equal(shell.key, null);
    const messageSlot = shell.props.children[1];
    assert.equal(messageSlot.type, 'div');
    assert.equal(messageSlot.key, null);
    assert.equal(messageSlot.props.className, 'bb-pearl-shader__content');
    assert.equal(messageSlot.props.children, content);
  }
});

test('waiting, reasoning-only, recap-only and attachment-only tails keep their complete message card', () => {
  for (const message of [
    { text: '', isStreaming: true, streamPhase: 'waiting' },
    { text: '', reasoning: 'Thinking', isStreaming: true },
    { text: '<think>Thinking only</think>' },
    { text: '<recap>Summary only</recap>' },
    { text: '', attachments: [{ name: 'notes.txt', url: '/notes.txt', kind: 'file' }] },
  ]) {
    const markup = render(ChatMessageCard, {
      message: { id: 'tail', index: 4, sender: 'Speaker', ...message },
      isLast: true, renderMessageSurface: renderMessageCard,
    });
    assert.match(markup, /<div class="bb-pearl-shader bb-pearl-shader--last-message/);
    assert.match(markup, /<header[^>]*>[\s\S]*?Speaker[\s\S]*?<\/header>/);
    assert.ok(markup.indexOf('<footer') > markup.indexOf('</header>'));
    assert.ok(markup.indexOf('<footer') < markup.indexOf('</article>'));
  }
});

test('portrait entry targets the existing header avatar and keeps its flight concealment', () => {
  for (const path of ['features/chat/useCharacterEnterTransition.js', 'ui/tokens/CharacterEnterShowcase.jsx']) {
    const source = read(path);
    assert.match(source, /querySelector(?:\?\.)?\([^)]*\.bb-chat-msg-card__inline-avatar/);
    assert.match(source, /else if \(inlineAvatar && inlineAvatar.getBoundingClientRect\(\).width > 0\)/);
    assert.match(source, /targetEl = inlineAvatar/);
    assert.match(source, /targetIsCircular: targetEl === inlineAvatar && Boolean\(targetEl.closest\('\.bb-chat-msg-card--header'\)\)/);
  }
  const viewport = read('features/chat/ChatViewport.css');
  assert.match(viewport, /is-portrait-flight-target-hidden \.bb-chat-msg-card__inline-avatar\s*\{\s*opacity: 0 !important/);
});

test('header portraits still open full artwork by click, Enter and Space without bubbling to message actions', () => {
  const source = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  const start = source.indexOf('  const handleAvatarClick =');
  const end = source.indexOf('  const totalSwipes =', start);
  const opened = [];
  const callbacks = vm.runInNewContext(`${source.slice(start, end)}\n({ click: handleAvatarClick, keydown: handleAvatarKeyDown });`, {
    canInspectPortrait: true, avatarSrc: '/character.png', senderLabel: 'Speaker', avatarFallback: 'SP',
    onInspectPortrait: (portrait) => opened.push(JSON.parse(JSON.stringify(portrait))),
  });
  const rect = { left: 10, right: 46, top: 20, bottom: 56 };
  let stopped = 0, prevented = 0;
  const event = (key) => ({
    key, currentTarget: { getBoundingClientRect: () => rect },
    stopPropagation: () => stopped++, preventDefault: () => prevented++,
  });
  callbacks.click(event());
  callbacks.keydown(event('Enter'));
  callbacks.keydown(event(' '));
  callbacks.keydown(event('ArrowDown'));
  assert.equal(opened.length, 3);
  assert.equal(stopped, 3);
  assert.equal(prevented, 2);
  for (const portrait of opened) assert.deepEqual(portrait, {
    src: '/character.png', alt: 'Speaker', fallbackText: 'SP', anchorRect: rect,
  });
  const card = source.slice(source.indexOf('  const inlineAvatar = ('), source.indexOf('  const cardElement ='));
  assert.match(card, /onClick=\{canInspectPortrait \? handleAvatarClick : undefined\}/);
  assert.match(card, /onKeyDown=\{canInspectPortrait \? handleAvatarKeyDown : undefined\}/);
  assert.match(card, /tabIndex=\{canInspectPortrait \? 0 : undefined\}/);
});

test('message metadata renders only time with semantic full timestamps in Classic cards', () => {
  const date = new Date();
  date.setHours(13, 7, 12, 0);
  const message = { index: 2, sender: 'Speaker', text: 'Reply', time: date.toISOString() };
  try {
    for (const chatLayout of ['classic']) {
      runtime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      const markup = render(ChatMessageCard, { message });
      assert.match(markup, /<time class="bb-chat-msg-card__pill bb-chat-msg-card__pill--time"/);
      assert.ok(markup.includes(`dateTime="${date.toISOString()}"`));
      assert.match(markup, /aria-label="[^"]*13:07:12[^"]*">13:07<\/time>/);
      assert.match(markup, /aria-label="Message #3 metadata\. Showing time\. Click to show time and tokens\."/);
      assert.doesNotMatch(markup, /<span class="bb-m3-tooltip-trigger/);
    }
    assert.equal(message.time, date.toISOString(), 'The raw timestamp must remain intact');
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
  }
});

test('yesterday and historical messages keep time-only headers and streaming still suppresses timestamps', () => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(23, 55, 0, 0);
  const message = { index: 2, sender: 'Speaker', text: 'Reply', time: yesterday.toISOString() };
  assert.match(render(ChatMessageCard, { message }), />23:55<\/time>/);
  const streaming = render(ChatMessageCard, { message: { ...message, isStreaming: true } });
  assert.doesNotMatch(streaming, /<time\b|Yesterday, 23:55/);
  assert.doesNotMatch(render(ChatMessageCard, { message: { ...message, time: 'Intro' } }), /<time\b/);
});

test('mobile sheet metadata shares the header formatter and preserves full-date M3 tooltip access', () => {
  const card = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  assert.match(card, /formatMessageTimestamp\(message.time\)/);
  assert.match(card, /<MessageMetadataButton[\s\S]*?timestamp=\{messageTimestamp\}[\s\S]*?tooltip=\{metadataTooltip\}/);
  assert.match(read('ui/molecules/MessageMetadataButton/MessageMetadataButton.jsx'), /<Tooltip content=\{tooltip\} placement="bottom" toggleOnTap=\{!cycleDisplay\}/);
  assert.doesNotMatch(card, /\{message.time\}|message\?\.time \? message.time/);
  const start = card.indexOf('const mobileSheetMetaSubtitle = [');
  const end = card.indexOf(';', start);
  const subtitle = new Function('messageTimestamp', 'isStreaming', `
    const msgNum = 3, message = { time: 'raw timestamp', tokens: 40 };
    const timerLabel = null, hasModelInfo = false;
    ${card.slice(start, end + 1)}
    return mobileSheetMetaSubtitle;
  `);
  assert.equal(subtitle({ label: '23:55' }, false), '#3 · 23:55');
  assert.equal(subtitle({ label: '23:55' }, true), '#3');
});

test('time follows the author and existing counter while the only kebab follows Edit on desktop and mobile', () => {
  try {
    for (const chatLayout of ['classic']) {
      runtime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      for (const isLast of [false, true]) {
        for (const isUser of [false, true]) {
          const markup = render(ChatMessageCard, {
            message: { index: 2, isUser, text: 'Reply', tokens: 184, durationMs: 3800, time: '21:42', swipeCount: 2 },
            isLast, onSaveEdit() {}, onSwipe() {}, onContinue() {}, onManageCheckpoint() {},
          });
          const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
          const footer = markup.slice(markup.indexOf('<footer'), markup.indexOf('</footer>'));
          assert.doesNotMatch(header, /bb-kebab-menu|__header-right/);
          assert.ok(header.indexOf('__metadata') > header.indexOf('__sender"'));
          if (chatLayout === 'header' && !isLast) {
            assert.ok(header.indexOf('__metadata') > header.indexOf('__header-num'));
          }
          assert.match(header, />21:42<\/time>/);
          assert.doesNotMatch(footer, /__metadata|__telemetry|<time\b/);
          assert.doesNotMatch(footer, /184 tok|3\.8s|__pill--tokens|__pill--timer/);
          assert.equal((markup.match(/class="bb-kebab-menu(?:\s[^"]*)?"/g) || []).length, 1);
          assert.match(footer, /aria-label="Edit message"[^>]*>[\s\S]*?<\/button><div class="bb-kebab-menu(?:\s[^"]*)?"/);
          assert.match(footer, /aria-haspopup="menu" aria-expanded="false"/);
        }
      }
    }
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
  }
});

test('metadata and menu remain available without a swipe bar, edit callback or text body', () => {
  for (const message of [
    { index: 0, text: 'Historical greeting', time: 'Intro' },
    { index: 3, isUser: true, text: 'User message', tokens: 12 },
    { index: 4, isUser: true, text: '', attachments: [{ name: 'notes.txt', url: '/notes.txt', type: 'text/plain' }] },
  ]) {
    const markup = render(ChatMessageCard, { message });
    const footer = markup.slice(markup.indexOf('<footer'), markup.indexOf('</footer>'));
    assert.doesNotMatch(footer, /bb-chat-msg-card__metadata/);
    assert.doesNotMatch(footer, /__pill--tokens|__pill--timer|telemetry-dot/);
    assert.match(footer, /bb-kebab-menu__trigger/);
    assert.doesNotMatch(footer, /aria-label="Edit message"|bb-chat-msg-card__swipe-stepper/);
  }
});

test('multi-select retains header time and checkbox without reserving an empty controls row', () => {
  const markup = render(ChatMessageCard, {
    message: { index: 2, text: 'Reply', time: '21:42', tokens: 184, swipeCount: 2 },
    multiSelectActive: true, multiSelected: true, onSaveEdit() {}, onSwipe() {}, onToggleMultiSelect() {},
  });
  const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
  const footer = markup.slice(markup.indexOf('<footer'), markup.indexOf('</footer>'));
  assert.match(header, /aria-label="Select message #3"/);
  assert.match(header, /bb-chat-msg-card__metadata/);
  assert.match(header, />21:42<\/time>/);
  assert.doesNotMatch(footer, /__metadata|<time\b/);
  assert.match(read('ui/organisms/ChatMessageCard/ChatMessageCard.css'), /\.bb-chat-msg-card__footer:empty\s*\{\s*display: none/);
  assert.doesNotMatch(footer, /184 tok/);
  assert.doesNotMatch(footer, /__swipes|checkbox/);
  assert.doesNotMatch(markup, /bb-kebab-menu|aria-label="Edit message"/);
});

test('streaming suppresses header time and disables Edit and kebab without moving controls', () => {
  const markup = render(ChatMessageCard, {
    message: { index: 2, text: 'Growing reply', isStreaming: true, time: '21:42', tokens: 184, durationMs: 3800 },
    isLast: true, onSaveEdit() {}, onSwipe() {},
  });
  const footer = markup.slice(markup.indexOf('<footer'), markup.indexOf('</footer>'));
  assert.doesNotMatch(markup.slice(markup.indexOf('<header'), markup.indexOf('</header>')), /<time\b/);
  assert.doesNotMatch(footer, /184 tok/);
  assert.doesNotMatch(footer, /<time\b|__pill--timer|21:42|3\.8s/);
  assert.match(footer, /<button[^>]*aria-disabled="true"[^>]*aria-label="Edit message"/);
  assert.match(footer, /<button[^>]*aria-disabled="true"[^>]*bb-kebab-menu__trigger/);
  assert.ok(markup.indexOf('<footer') > markup.lastIndexOf('bb-chat-msg-card__stream-inner'));
});

test('history controls remain visible and preserve mounted, keyboard-accessible controls on desktop and mobile and viewport', () => {
  try {
    for (const chatLayout of ['classic']) {
      runtime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      mobileRuntime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
        for (const isLast of [false, true]) {
          for (const isUser of [false, true]) {
            const markup = render(Component, {
              message: { id: 'hover-controls', index: 2, sender: 'Speaker', isUser,
                text: '<think>Thoughts</think><story>Reply</story><recap>Summary</recap>',
                time: '21:42', swipeId: 1, swipeCount: 3 },
              isLast, onSaveEdit() {}, onSwipe() {}, onManageCheckpoint() {},
            });
            const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
            const footer = markup.slice(markup.indexOf('<footer'), markup.indexOf('</footer>'));
            assert.equal(markup.includes('bb-chat-msg-card--last'), isLast);
            assert.match(header, />21:42<\/time>/);
            assert.match(footer, /bb-chat-msg-card__swipes /);
            assert.match(footer, /bb-chat-msg-card__swipe-stepper/);
            assert.match(footer, /2 \/ 3/);
            assert.match(footer, /aria-label="Edit message"/);
            assert.match(footer, /aria-label="Set checkpoint on this message"/);
            assert.match(footer, /bb-kebab-menu__trigger/);
            assert.doesNotMatch(footer, /<(?:footer|div|button)\b[^>]*\s(?:hidden\b|inert\b|aria-hidden="true"|tabindex="-1")/);
            assert.doesNotMatch(footer, /display:none|visibility:hidden|opacity:0/);
          }
        }
      }
    }
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
    mobileRuntime.publishCustomizationRuntime(originalConfig);
  }
});

test('always-visible history retains the existing open-menu signal and leaves editor and selection actions separate', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
  const source = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  const menu = read('ui/molecules/KebabMenu/KebabMenu.jsx');
  assert.doesNotMatch(css, /data-controls-placement|history-popup|:not\(:hover\):not\(:focus-within\)/);
  assert.match(menu, /parentEl\.setAttribute\('data-kebab-open', 'true'\)/);
  assert.match(menu, /parentEl\.removeAttribute\('data-kebab-open'\)/);
  assert.doesNotMatch(source, /onMouseEnter=|onMouseLeave=|setControlsVisible|setHovered/);
  const markup = render(ChatMessageCard, {
    message: { index: 2, text: 'Reply', time: '21:42' },
    multiSelectActive: true, onToggleMultiSelect() {},
  });
  assert.match(markup, /aria-label="Select message #3"/);
  assert.doesNotMatch(markup, /bb-chat-msg-card__swipes /);
  const editor = rule(css, '.bb-chat-msg-card__editor-actions');
  assert.doesNotMatch(editor, /opacity: 0|pointer-events: none|visibility: hidden/);
});

test('Gemini uses the theme-aware sparkle instead of the legacy MakerSuite logo', () => {
  const svg = read('ui/atoms/ModelIcon/icons/makersuite.svg');
  assert.match(svg, /viewBox="0 0 24 24"/);
  assert.match(svg, /fill="currentColor"/);
  assert.match(svg, /M20\.616 10\.835/);
  assert.doesNotMatch(svg, /<g\b|<!DOCTYPE|<script\b/);
  for (const model of ['gemini-2.5-pro', 'google/gemini-3-pro-preview']) {
    const markup = render(ModelIcon, { model });
    assert.match(markup, /data-model-icon="makersuite"/);
    assert.match(markup, /M20\.616 10\.835/);
  }
  for (const api of ['makersuite', 'google', 'google-ai']) {
    assert.match(render(ModelIcon, { api }), /M20\.616 10\.835/);
  }
});

test('the complete LobeHub baseline renders every brand without losing local fallbacks', async () => {
  const bundled = JSON.parse(read('core/models/modelIconsBundled.json'));
  assert.ok(Object.keys(bundled.icons).length >= 370);
  for (const key of Object.keys(bundled.icons)) {
    const markup = render(ModelIcon, { icon: key });
    assert.ok(markup.includes(`data-model-icon="${key}"`), key);
    assert.match(markup, /<svg\b[^>]*viewBox=/, key);
    assert.match(markup, /<(?:path|rect|circle|ellipse|polygon|polyline|line|use)\b/, key);
  }
  const { inferModelFamily } = await server.ssrLoadModule('/src/ui/atoms/ModelIcon/ModelIcon.jsx');
  for (const [model, key] of [['qwen3-235b', 'qwen'], ['gemma-3-27b', 'gemma'], ['kimi-k2', 'kimi'],
    ['meta-llama/llama-4', 'llamacpp'], ['bytedance/seed-1.6', 'bytedance'], ['newbrand-v1', 'newbrand']]) {
    assert.equal(inferModelFamily(model, '', { ...bundled.icons, newbrand: '<svg/>' }), key);
  }
  assert.match(render(ModelIcon, { model: 'unknown-model' }), /data-model-icon="generic"[\s\S]*<svg/);
});

test('color model icons preserve brand fills and gradients while mono rendering stays separate', () => {
  const color = render(ModelIcon, { model: 'gemini-3-pro', color: true });
  assert.match(color, /data-model-icon-variant="color"/);
  assert.match(color, /fill="#3186FF"/);
  assert.match(color, /<linearGradient/);
  const mono = render(ModelIcon, { model: 'gemini-3-pro' });
  assert.match(mono, /data-model-icon-variant="mono"/);
  assert.doesNotMatch(mono, /<linearGradient|#3186FF/);
  assert.match(render(ModelIcon, { model: 'unknown-model', color: true }), /data-model-icon-variant="mono"[\s\S]*<svg/);
});

test('every AI message places the model icon immediately after its author on desktop and mobile', () => {
  try {
    for (const chatLayout of ['classic']) {
      runtime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      mobileRuntime.publishCustomizationRuntime({ ...originalConfig, chatLayout });
      for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
        for (const isLast of [false, true]) {
          for (const isUser of [false, true]) {
            for (const model of ['claude-3-7-sonnet', 'unlisted-model', '']) {
              const markup = render(Component, {
                message: { id: 'model-message', index: 2, sender: 'Speaker', text: 'Reply',
                  time: '21:42', model, api: 'anthropic', isUser }, isLast,
              });
              const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
              const count = (header.match(/bb-chat-msg-card__model-badge/g) || []).length;
              assert.equal(count, !isUser ? 1 : 0);
              assert.doesNotMatch(header, /bb-chat-msg-card__model-group/);
              if (!isUser) {
                assert.match(header, /Speaker<\/h3><span class="bb-chat-msg-card__model-badge"/);
                assert.ok(header.indexOf('__model-badge') < header.indexOf('__metadata'));
                assert.ok(header.includes(`aria-label="Model: ${model || 'anthropic'}"`));
              }
            }
          }
        }
      }
    }
  } finally {
    runtime.publishCustomizationRuntime(originalConfig);
    mobileRuntime.publishCustomizationRuntime(originalConfig);
  }
});

test('message metadata passes duration and token speed together to the visible timer', async () => {
  const source = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  const formatter = source.slice(source.indexOf('function formatTimerBadge('), source.indexOf('function ChatMessageCardInner('));
  const start = source.indexOf('  const messageMetadata = ');
  const metadata = source.slice(start, source.indexOf('  const kebabItems = ', start));
  const { code } = await transformWithEsbuild(`${formatter}\n${metadata}`, 'visible-timer.jsx', {
    loader: 'jsx', format: 'cjs', jsx: 'transform',
  });
  for (const tokens of [184, undefined]) {
    const timerLabel = tokens ? '3.8s • 48 t/s' : '3.8s';
    const element = vm.runInNewContext(`${code}\nmessageMetadata;`, {
      React, MessageMetadataButton: ({ durationLabel }) => React.createElement('span', null, durationLabel),
      message: { tokens, durationMs: 3800 }, timerLabel,
      messageTimestamp: { label: '21:42' }, msgNum: 3,
      metadataTooltip: null, isEditing: false, isStreaming: false,
    });
    assert.match(renderToStaticMarkup(element), tokens ? /3\.8s • 48 t\/s/ : /3\.8s<\/span>/);
    const format = vm.runInNewContext(`${formatter}\nformatTimerBadge;`);
    assert.equal(format(3800, tokens), timerLabel);
  }
  assert.match(source, /durationLabel=\{timerLabel\}/);
});

test('model icon placement preserves streaming, multi-select, fallback and lorebook indicators', () => {
  for (const isLast of [false, true]) {
    for (const state of [{}, { isStreaming: true }, { multiSelectActive: true }]) {
      const markup = render(ChatMessageCard, {
        message: { index: 2, sender: 'Speaker', text: 'Reply', time: '21:42', model: 'claude-3-7-sonnet',
          ...state, fallbackInfo: { fromModel: 'gemini-2.5-pro', toModel: 'claude-3-7-sonnet' },
          worldInfoInfo: { count: 1, entries: [] } },
        isLast, multiSelectActive: state.multiSelectActive, onToggleMultiSelect() {},
      });
      const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
      assert.equal(header.includes('bb-chat-msg-card__model-badge'), true);
      assert.match(header, /bb-chat-msg-card__fallback-badge/);
      assert.match(header, /bb-chat-msg-card__lore-badge/);
      assert.equal(header.includes('<time'), !state.isStreaming);
    }
  }
  assert.doesNotMatch(render(ChatMessageCard, { isLast: true, message: { index: 2, text: 'Reply' } }), /bb-chat-msg-card__model-badge/);
});

test('Classic keeps full metadata in a hover, focus or touch tooltip without persisted collapse state', async () => {
  const source = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  const start = source.indexOf('  const metadataTooltip = (');
  const end = source.indexOf('  const mobileSheetMetaSubtitle', start);
  const { code } = await transformWithEsbuild(source.slice(start, end), 'message-metadata.jsx', {
    loader: 'jsx', format: 'cjs', jsx: 'transform',
  });
  const tooltip = (options = {}) => renderToStaticMarkup(vm.runInNewContext(`${code}\nmetadataTooltip;`, {
    React, ModelIcon,
    msgNum: 3, messageTimestamp: { fullLabel: 'December 25, 2026, 23:55:12 GMT' },
    message: { tokens: 184, model: 'claude-3-7-sonnet', api: 'anthropic' }, timerLabel: '3.8s • 48 t/s', isStreaming: false,
    hasModelInfo: true, modelTooltipText: 'claude-3-7-sonnet',
    showMetadataTokens: '1', showMetadataTimer: '1', ...options,
  }));
  const markup = tooltip();
  assert.match(markup, /bb-m3-tooltip-detail__head">Message #3/);
  assert.match(markup, /December 25, 2026, 23:55:12 GMT/);
  assert.match(markup, />Tokens<\/span>[\s\S]*?>184<\/span>/);
  assert.match(markup, /3\.8s • 48 t\/s/);
  assert.match(markup, />Model<\/span><span class="bb-m3-tooltip-detail__value bb-chat-msg-card__metadata-model"><span aria-hidden="true" data-model-icon="claude"/);
  assert.ok(markup.indexOf('data-model-icon') < markup.indexOf('>claude-3-7-sonnet</span>'));
  assert.doesNotMatch(markup, /bb-chat-msg-card__model-badge/);
  assert.doesNotMatch(tooltip({ isStreaming: true }), /3\.8s|>Speed</);
  assert.doesNotMatch(tooltip({ showMetadataTokens: '0', showMetadataTimer: '0' }), />Tokens<|>Speed</);
  assert.doesNotMatch(tooltip({ hasModelInfo: false }), /data-model-icon|>Model</);
  assert.match(tooltip({ message: { api: 'anthropic' }, modelTooltipText: 'anthropic' }), /data-model-icon="claude"/);
  assert.doesNotMatch(source, /telemetryCollapsed|TELEMETRY_STORAGE_KEY|telemetry-dot/);
  const header = source.slice(source.indexOf('<header'), source.indexOf('</header>'));
  assert.match(header, /\{messageMetadata\}/);
  assert.match(source, /<MessageMetadataButton[\s\S]*?tooltip=\{metadataTooltip\}[\s\S]*?cycleDisplay/);
  const metadata = read('ui/molecules/MessageMetadataButton/MessageMetadataButton.jsx');
  assert.match(metadata, /<Tooltip content=\{tooltip\} placement="bottom" toggleOnTap=\{!cycleDisplay\}/);
  assert.match(metadata, /event.stopPropagation\(\)/);
  assert.match(metadata, /<button\s+type="button"/);
  const shared = read('ui/atoms/Tooltip/Tooltip.jsx');
  assert.match(shared, /onMouseEnter:[\s\S]*?show\(e\)/);
  assert.match(shared, /onFocus:[\s\S]*?focus-visible[\s\S]*?show\(e\)/);
  assert.match(shared, /toggleOnTap && \(e.detail === 0 \|\| window.matchMedia/);
});

test('Last commit moves one cycling timestamp outside the author group on desktop and mobile', () => {
  for (const Component of [ChatMessageCard, MobileChatMessageCard]) {
    for (const actionsDisabled of [false, true]) {
      for (const isLast of [true, false]) {
        const markup = render(Component, {
          message: { id: 'metadata-position', index: 2, sender: 'Speaker', text: 'Reply',
            time: '21:42', tokens: 184, durationMs: 3800, model: 'claude-3-7-sonnet' },
          isLast, actionsDisabled,
          onSwipe() {}, onSaveEdit() {},
        });
        const header = markup.slice(markup.indexOf('<header'), markup.indexOf('</header>'));
        const timeIndex = header.indexOf('<time');
        assert.ok(timeIndex > header.indexOf('Speaker</h3>'));
        assert.equal((header.match(/<time\b/g) || []).length, 1);
        assert.equal(header.includes('data-metadata-display="time"'), true);
        assert.equal(header.includes('</div><div class="bb-chat-msg-card__metadata">'), true);
        assert.equal(header.includes('Click to show time and tokens'), true);
        assert.doesNotMatch(header, /184 tok|3\.8s/);
        assert.equal(header.includes('bb-chat-msg-card__model-badge'), true);
        assert.match(markup, /aria-label="Edit message"/);
      }
    }
  }
});

test('metadata model rows reuse M3 tooltip typography and spacing without inheriting hidden header badges', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
  const model = rule(css, '.bb-chat-msg-card__metadata-model');
  assert.match(model, /display: inline-flex/);
  assert.match(model, /align-items: center/);
  assert.match(model, /gap: var\(--bb-space-1\)/);
  assert.match(model, /min-width: 0/);
  assert.doesNotMatch(model, /background:|border:|font-size:|height:/);
  assert.match(css, /\[data-hide-model-icons='true'\] \.bb-chat-msg-card__model-badge/);
  assert.doesNotMatch(css, /\[data-hide-model-icons='true'\][^{}]*__metadata-model/);
  assert.match(read('features/customization/sections/ChatAndAiSection.jsx'), /Show the model emblem after each AI message author/);
});

test('calendar separators are centered, semantic and outside the latest card in stable message slots', () => {
  const markup = render(DateSeparator, { label: 'Yesterday', dateTime: '2026-12-25' });
  assert.match(markup, /role="separator" aria-label="Yesterday"/);
  assert.match(markup, /<time dateTime="2026-12-25">Yesterday<\/time>/);
  const css = read('ui/atoms/DateSeparator/DateSeparator.css');
  const separator = rule(css, '.bb-date-separator');
  assert.match(separator, /display: flex/);
  assert.match(separator, /gap: var\(--bb-space-3\)/);
  assert.match(separator, /font-size: var\(--bb-label-size\)/);
  assert.match(separator, /text-align: center/);
  assert.doesNotMatch(css, /position: absolute|(?:^|;)\s*(?:height|max-height):|overflow: hidden|box-shadow:|backdrop-filter:/);
  const viewport = read('features/chat/ChatViewport.jsx');
  assert.match(viewport, /const localDay = useLocalDay\(\)/);
  assert.match(viewport, /buildMessageDaySeparators\(messages, new Date\(localDay\)\)/);
  assert.match(viewport, /\[messages, localDay\]/);
  const slots = viewport.slice(viewport.indexOf('const isBranchAnchor ='), viewport.indexOf('<ScrollIndicator'));
  assert.match(slots, /key=\{mes.id\}/);
  assert.match(slots, /ref=\{isLast \? undefined : registerSlotNode\}/);
  assert.match(slots, /<DateSeparator[^>]*\/>[\s\S]*?\{cardElement\}/);
  assert.equal((slots.match(/\{cardElement\}/g) || []).length, 1);
  assert.doesNotMatch(slots, /<React.Fragment|<Fragment|key=\{[^}]*date/);
  assert.doesNotMatch(read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx'), /DateSeparator/);
});

test('metadata settings describe time-only headers and preserve optional tooltip details', () => {
  const settings = read('features/customization/sections/ChatAndAiSection.jsx');
  assert.match(settings, /Show send time in the header; full metadata appears on hover or touch/);
  assert.match(settings, /generation duration and tokens\/sec in message metadata tooltips/);
  assert.match(settings, /estimated token counts in message metadata tooltips/);
  const card = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  assert.match(card, /getMessageMetadataPrefsSnapshot/);
  assert.match(card, /ai\?\.showMessageTokens !== false/);
  assert.match(card, /ai\?\.showMessageTimer !== false/);
  assert.match(read('ui/organisms/ChatMessageCard/ChatMessageCard.css'), /\[data-hide-msg-timestamps='true'\] \.bb-chat-msg-card__telemetry/);
});

test('footer wraps metadata and right-aligned control groups without clipping or shrinking hit targets', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
  const footer = rule(css, '.bb-chat-msg-card__footer');
  const metadata = rule(css, '.bb-chat-msg-card__metadata');
  const controls = rule(css, '.bb-chat-msg-card__swipes');
  assert.match(footer, /justify-content: space-between/);
  assert.match(footer, /flex-wrap: wrap/);
  assert.match(metadata, /min-width: 0/);
  assert.match(metadata, /max-width: 100%/);
  assert.match(controls, /margin-inline-start: auto/);
  assert.match(controls, /flex-wrap: wrap/);
  assert.match(controls, /max-width: 100%/);
  for (const declarations of [footer, metadata, controls]) {
    assert.doesNotMatch(declarations, /overflow: hidden|(?:^|;)\s*(?:height|max-height):/);
  }
  assert.match(css, /\.bb-chat-msg-card__swipes-left,\s*\.bb-chat-msg-card__swipes-right\s*\{[^}]*flex-shrink: 0/);
  assert.match(rule(css, '.bb-chat-msg-card__ctrl-btn.bb-m3-btn--b2.bb-m3-btn--icon-only'), /width: 32px/);
  const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.match(rule(mobile, '.bb-chat-msg-card__ctrl-btn.bb-m3-btn--b2.bb-m3-btn--icon-only'), /width: 36px/);
  assert.doesNotMatch(mobile, /grid-template-columns: 1fr auto 1fr|justify-content: space-between/);
});

test('header metadata stays compact without nested horizontal padding and remains visible on mobile', () => {
  const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
  const telemetry = rule(css, '.bb-chat-msg-card__telemetry');
  assert.match(telemetry, /padding: 0;/);
  assert.match(telemetry, /margin: 0;/);
  assert.match(telemetry, /min-height: var\(--bb-space-6\)/);
  assert.match(rule(css, '.bb-chat-msg-card__pill'), /padding: 0;/);
  assert.match(rule(css, '.bb-chat-msg-card__metadata .bb-chat-msg-card__telemetry'), /justify-content: flex-start/);
  assert.doesNotMatch(css, /telemetry-dot/);
  const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.doesNotMatch(mobile, /\.bb-chat-msg-card__(?:telemetry|pill)\s*\{[^}]*padding/);
  assert.match(rule(mobile, '.bb-chat-msg-card__pill--time'), /display: inline-flex/);
});

test('reading disclosures reuse typography and spacing tokens while retaining mobile touch targets', () => {
  const css = read('ui/molecules/MessageRecapBox/MessageRecapBox.css');
  assert.match(rule(css, '.bb-recap-box--reading .bb-recap-box__toggle'), /font-size: var\(--bb-label-size\)/);
  assert.match(rule(css, '.bb-recap-box--reading .bb-recap-box__toggle'), /flex-wrap: wrap/);
  assert.match(rule(css, '.bb-recap-box__meta'), /font-size: var\(--bb-caption-size\)/);
  assert.doesNotMatch(rule(css, '.bb-recap-box__meta'), /background:|border:|border-radius:/);
  const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.match(rule(mobile, '.bb-recap-box--reading .bb-recap-box__bar'), /min-height: var\(--bb-touch-target-min\)/);
  const showcase = read('ui/tokens/AtomsMoleculesShowcase.jsx');
  assert.equal((showcase.match(/variant=\{demoDisclosureVariant\}/g) || []).length, 6);
  assert.equal((showcase.match(/disclosureWidth=\{demoDisclosureWidth\}/g) || []).length, 6);
  assert.match(showcase, /label="Image Prompt"/);
});

test('compact reading disclosure geometry preserves mobile hit targets, text size, scrolling and boxed consumers', () => {
  const css = read('ui/molecules/MessageRecapBox/MessageRecapBox.css');
  const bar = rule(css, '.bb-recap-box--reading .bb-recap-box__bar');
  assert.match(bar, /min-height: var\(--bb-msg-disclosure-height, var\(--bb-control-height-md\)\)/);
  assert.match(bar, /padding: calc\(var\(--bb-space-1\) \/ 2\) 0/);
  const body = rule(css, '.bb-recap-box--reading .bb-recap-box__body');
  assert.match(body, /padding: var\(--bb-msg-disclosure-body-padding, var\(--bb-space-2\)\) var\(--bb-space-3\)/);
  assert.match(body, /font-size: var\(--bb-label-size\)/);
  assert.match(body, /line-height: 1\.6/);
  assert.match(rule(css, '.bb-recap-box__body'), /max-height: 220px/);
  assert.match(rule(css, '.bb-recap-box__bar'), /min-height: 32px;\s*padding: 4px 11px/);
  assert.match(rule(css, '.bb-recap-box__body'), /padding: 8px 12px 10px/);
  const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.match(rule(mobile, '.bb-recap-box--reading .bb-recap-box__bar'), /min-height: var\(--bb-touch-target-min\)/);
  assert.match(rule(mobile, '.bb-recap-box__icon-btn.bb-m3-btn--b2.bb-m3-btn--icon-only'), /height: 34px/);
  assert.doesNotMatch(`${bar}\n${body}`, /(?:^|;)\s*(?:transform|scale|margin(?:-block(?:-start|-end)?)?)\s*:/);
});

test('timeline, Regex Preview and loading skeleton do not reintroduce an outer card', () => {
  const timeline = read('ui/organisms/TimelineTree/TimelineTree.jsx');
  assert.equal((timeline.match(/renderContentSurface=\{renderPreviewAnswerSurface\}/g) || []).length, 2);
  assert.doesNotMatch(timeline, /<PearlescentShader[\s\S]*?<ChatMessageCard[\s\S]*?<\/PearlescentShader>/);
  const timelineCss = read('ui/organisms/TimelineTree/TimelineTree.css');
  assert.doesNotMatch(rule(timelineCss, '.bb-tl-preview-anchor__slot'), /border:|box-shadow:|background:/);
  assert.match(rule(timelineCss, '.bb-tl-sheet-preview__card'), /border: none/);
  assert.match(rule(read('ui/organisms/RegexManager/RegexManager.css'), '.bb-rx-debug-card-preview'), /background: transparent;\s*border: none/);
  assert.match(rule(read('ui/atoms/Skeleton/Skeleton.css'), '.bb-skeleton-message'), /background: transparent;\s*border: none;\s*box-shadow: none/);
  const viewport = read('features/chat/ChatViewport.css');
  const pulse = viewport.slice(viewport.indexOf('@keyframes bb-branch-anchor-pulse'), viewport.indexOf('@keyframes bb-branch-tail-collapse'));
  assert.match(viewport, /slot--branch-anchor \.bb-chat-msg-card__sender/);
  assert.match(pulse, /color: var\(--bb-ink-accent/);
  assert.doesNotMatch(pulse, /box-shadow:|border-color:|transform:/);
});

test('effect settings keep persisted keys and describe message cards', () => {
  const settings = read('features/customization/sections/LayoutAndSurfacesSection.jsx');
  assert.match(settings, /label="Message Card & Border Opacity"/);
  assert.match(settings, /label="Message Card Backdrop Blur"/);
  assert.match(settings, /value=\{config.mesBgOpacity\}/);
  assert.match(settings, /config\.mesBackdropBlur/);
  assert.match(settings, /message card backgrounds and borders together/);
  assert.match(settings, /glow across the complete latest-message card/);
  assert.match(settings, /text and portraits stay opaque/);
});
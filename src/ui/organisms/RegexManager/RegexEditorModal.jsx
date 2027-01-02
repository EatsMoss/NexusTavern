import React, { useState, useId, useEffect, useMemo, useCallback } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { HelpTooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Input, Textarea } from '../../atoms/Input/Input.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import { InlineEditableTitle } from '../../molecules/InlineEditableTitle/InlineEditableTitle.jsx';
import { RegexPatternInput } from '../../molecules/RegexPatternInput/RegexPatternInput.jsx';
import { MessageDecorator } from '../../molecules/MessageDecorator/MessageDecorator.jsx';
import { UnsavedChangesBar } from '../../molecules/UnsavedChangesBar/UnsavedChangesBar.jsx';
import {
  SettingsGroup,
  SettingsCard,
} from '../../molecules/SettingsCard/SettingsCard.jsx';
import { EditorModal } from '../EditorModal/EditorModal.jsx';
import { UnsavedChangesModal } from '../UnsavedChangesModal/UnsavedChangesModal.jsx';
import { useViewport } from '@core/hooks/useViewport.js';
import { executeRegexOnBackend } from '@core/regex/regexApi.js';
import {
  REGEX_PLACEMENT,
  SUBSTITUTE_FIND_REGEX,
  normalizeRegexScript,
  shouldRunRegexScript,
  debugRegexScript,
} from '@core/regex/regexEngine.js';
import './RegexEditorSheet.css';

const APPLY_TO_OPTIONS = [
  {
    value: REGEX_PLACEMENT.AI_OUTPUT,
    label: 'AI Replies',
    shortLabel: 'AI',
    meta: 'Assistant',
  },
  {
    value: REGEX_PLACEMENT.USER_INPUT,
    label: 'User Messages',
    shortLabel: 'User',
    meta: 'You',
  },
  {
    value: REGEX_PLACEMENT.REASONING,
    label: 'Reasoning',
    shortLabel: 'Thoughts',
    meta: 'Thoughts',
  },
  {
    value: REGEX_PLACEMENT.WORLD_INFO,
    label: 'World Info',
    shortLabel: 'Lore',
    meta: 'Lorebook',
  },
  {
    value: REGEX_PLACEMENT.SLASH_COMMAND,
    label: 'Slash Commands',
    shortLabel: 'Slash',
    meta: 'Commands',
  },
];

const MODE_OPTIONS = [
  {
    value: 'display',
    label: 'Visual Only',
    shortLabel: 'Visual',
    meta: 'Chat view',
  },
  {
    value: 'prompt',
    label: 'Prompt Only',
    shortLabel: 'Prompt',
    meta: 'Sent to AI',
  },
  {
    value: 'permanent',
    label: 'Save to Chat',
    shortLabel: 'Saved',
    meta: 'Permanent',
  },
  {
    value: 'runOnEdit',
    label: 'Run on Edit',
    shortLabel: 'On Edit',
    meta: 'When edited',
  },
];

const SUBSTITUTE_OPTIONS = [
  { value: SUBSTITUTE_FIND_REGEX.NONE, label: 'Off', meta: 'Literal' },
  { value: SUBSTITUTE_FIND_REGEX.ESCAPED, label: 'Escaped {{char}} / {{user}}', meta: 'Safe' },
  { value: SUBSTITUTE_FIND_REGEX.RAW, label: 'Raw {{char}} / {{user}}', meta: 'Regex' },
];

function resolveSelectedModes(draft) {
  const md = Boolean(draft?.markdownOnly);
  const pr = Boolean(draft?.promptOnly);
  const modes = [];
  if (md) modes.push('display');
  if (pr) modes.push('prompt');
  if (!md && !pr) modes.push('permanent');
  if (draft?.runOnEdit) modes.push('runOnEdit');
  return modes;
}

function formatModeBadge(draft) {
  if (draft?.markdownOnly && draft?.promptOnly) return 'Visual + Prompt';
  if (draft?.markdownOnly) return 'Visual Only';
  if (draft?.promptOnly) return 'Prompt Only';
  return 'Save to Chat';
}

function formatDepthBadge(minDepth, maxDepth) {
  const hasMin = minDepth !== null && minDepth !== undefined;
  const hasMax = maxDepth !== null && maxDepth !== undefined;
  if (!hasMin && !hasMax) return '';
  if (hasMin && hasMax) return `Depth ${minDepth}–${maxDepth}`;
  if (hasMin) return `Depth ≥ ${minDepth}`;
  return `Depth ≤ ${maxDepth}`;
}

function serializeRegexDraftSnapshot(draft, trimText = '') {
  if (!draft) return '';
  const norm = normalizeRegexScript({
    ...draft,
    scriptName: String(draft.scriptName || '').trim(),
    trimStrings: String(trimText || '')
      .split(/\r?\n/)
      .filter((line) => line.length > 0),
  });
  return JSON.stringify({
    scriptName: norm.scriptName,
    findRegex: norm.findRegex,
    replaceString: norm.replaceString,
    trimStrings: norm.trimStrings,
    placement: [...(norm.placement || [])].sort((a, b) => a - b),
    disabled: Boolean(norm.disabled),
    markdownOnly: Boolean(norm.markdownOnly),
    promptOnly: Boolean(norm.promptOnly),
    runOnEdit: Boolean(norm.runOnEdit),
    substituteRegex: Number(norm.substituteRegex || 0),
    minDepth: norm.minDepth ?? null,
    maxDepth: norm.maxDepth ?? null,
    runOnBackend: Boolean(norm.runOnBackend),
  });
}

export function RegexEditorModal({
  open = false,
  script = null,
  isNew = false,
  scopeLabel = 'Global',
  charName = 'Character',
  userName = 'User',
  sampleSeedText = '',
  onClose,
  onSave,
}) {
  const { isMobile } = useViewport();
  const optionsId = useId();
  const [optionsCollapsed, setOptionsCollapsed] = useState(false);
  const [draft, setDraft] = useState(() => normalizeRegexScript({}));
  const [trimDraftText, setTrimDraftText] = useState('');
  const [baselineSnapshot, setBaselineSnapshot] = useState('');
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false);
  const [testInput, setTestInput] = useState('');
  const [testDepth, setTestDepth] = useState(0);
  const [rawPreview, setRawPreview] = useState(false);
  const [backendDebugState, setBackendDebugState] = useState({
    loading: false,
    error: '',
    result: null,
  });

  useEffect(() => {
    if (!open || !script) {
      setUnsavedPromptOpen(false);
      return;
    }
    const norm = normalizeRegexScript(script);
    const initialTrim = (norm.trimStrings || []).join('\n');
    setDraft(norm);
    setTrimDraftText(initialTrim);
    setBaselineSnapshot(serializeRegexDraftSnapshot(norm, initialTrim));
    setUnsavedPromptOpen(false);
    setRawPreview(false);
    setTestDepth(norm.minDepth ?? 0);
    setBackendDebugState({ loading: false, error: '', result: null });
    setTestInput((prev) =>
      prev.trim()
        ? prev
        : sampleSeedText ||
          `"*Careful around the ruins,*" {{char}} murmured to {{user}}.\n<status>HP: 94/100 | Location: Atrium</status>`,
    );
  }, [open, script, sampleSeedText]);

  const effectiveScript = useMemo(
    () =>
      normalizeRegexScript({
        ...draft,
        trimStrings: trimDraftText
          .split(/\r?\n/)
          .filter((line) => line.length > 0),
      }),
    [draft, trimDraftText],
  );

  const localDebugResult = useMemo(() => {
    if (!open) return null;
    const primaryPlacement =
      Array.isArray(effectiveScript.placement) && effectiveScript.placement.length > 0
        ? effectiveScript.placement[0]
        : REGEX_PLACEMENT.AI_OUTPUT;
    const depthEligible = shouldRunRegexScript(
      { ...effectiveScript, disabled: false },
      {
        placement: primaryPlacement,
        isMarkdown: Boolean(effectiveScript.markdownOnly),
        isPrompt: Boolean(effectiveScript.promptOnly) && !effectiveScript.markdownOnly,
        isPermanent: !effectiveScript.markdownOnly && !effectiveScript.promptOnly,
        depth: testDepth,
      },
    );

    if (!depthEligible) {
      const syntaxCheck = debugRegexScript(effectiveScript, '', { charName, userName });
      return {
        ...syntaxCheck,
        outputText: String(testInput ?? ''),
        changed: false,
        depthMatched: false,
        executedOn: 'browser',
      };
    }

    const res = debugRegexScript(effectiveScript, testInput, { charName, userName });
    return {
      ...res,
      depthMatched: true,
      executedOn: 'browser',
    };
  }, [open, effectiveScript, testInput, testDepth, charName, userName]);

  useEffect(() => {
    if (!open || !script || !effectiveScript.runOnBackend) {
      setBackendDebugState({ loading: false, error: '', result: null });
      return undefined;
    }

    let cancelled = false;
    setBackendDebugState((prev) => ({ ...prev, loading: true, error: '' }));

    const timer = setTimeout(async () => {
      try {
        const res = await executeRegexOnBackend({
          debug: true,
          script: effectiveScript,
          text: testInput,
          depth: testDepth,
          charName,
          userName,
        });
        if (cancelled) return;
        setBackendDebugState({ loading: false, error: '', result: res });
      } catch (err) {
        if (cancelled) return;
        setBackendDebugState({
          loading: false,
          error: err?.message || 'Backend execution failed',
          result: null,
        });
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, script, effectiveScript, testInput, testDepth, charName, userName]);

  const debugResult =
    effectiveScript.runOnBackend && backendDebugState.result
      ? backendDebugState.result
      : localDebugResult;

  const currentSnapshot = useMemo(
    () => (open && script ? serializeRegexDraftSnapshot(draft, trimDraftText) : ''),
    [open, script, draft, trimDraftText],
  );

  const isDirty = Boolean(
    open && baselineSnapshot && currentSnapshot && currentSnapshot !== baselineSnapshot,
  );
  const isRegexValid = !(debugResult && !debugResult.valid);

  const handleSave = useCallback(() => {
    if (!isRegexValid) return;
    const cleanScript = normalizeRegexScript({
      ...draft,
      scriptName: String(draft.scriptName || '').trim() || 'Untitled Rule',
      trimStrings: trimDraftText
        .split(/\r?\n/)
        .filter((line) => line.length > 0),
    });
    const cleanTrim = (cleanScript.trimStrings || []).join('\n');
    setDraft(cleanScript);
    setTrimDraftText(cleanTrim);
    setBaselineSnapshot(serializeRegexDraftSnapshot(cleanScript, cleanTrim));
    setUnsavedPromptOpen(false);
    onSave?.(cleanScript);
    onClose?.();
  }, [draft, trimDraftText, isRegexValid, onSave, onClose]);

  const handleDiscard = useCallback(() => {
    if (!script) return;
    const restored = normalizeRegexScript(script);
    const restoredTrim = (restored.trimStrings || []).join('\n');
    setDraft(restored);
    setTrimDraftText(restoredTrim);
    setBaselineSnapshot(serializeRegexDraftSnapshot(restored, restoredTrim));
  }, [script]);

  useEffect(() => {
    if (!open || !script) return undefined;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyS' || e.key?.toLowerCase() === 's')) {
        e.preventDefault();
        if ((isDirty || isNew) && isRegexValid) {
          e.stopPropagation();
          handleSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, script, isDirty, isNew, isRegexValid, handleSave]);

  if (!open || !script) return null;

  const selectedPlacements =
    Array.isArray(draft.placement) && draft.placement.length > 0
      ? draft.placement
      : [REGEX_PLACEMENT.AI_OUTPUT];
  const selectedModes = resolveSelectedModes(draft);
  const depthBadge = formatDepthBadge(draft.minDepth, draft.maxDepth);

  const handleRequestClose = () => {
    if (isDirty) {
      setUnsavedPromptOpen(true);
      return;
    }
    onClose?.();
  };

  const handleChangeApplyTo = (nextPlacements) => {
    const clean = Array.isArray(nextPlacements)
      ? nextPlacements.map((n) => Number(n)).filter((n) => Number.isInteger(n))
      : [];
    if (clean.length === 0) return;
    setDraft((prev) => ({ ...prev, placement: clean }));
  };

  const handleChangeModes = (nextModes) => {
    const nextList = Array.isArray(nextModes) ? nextModes : [];
    setDraft((prev) => {
      const prevModes = resolveSelectedModes(prev);
      const added = nextList.filter((m) => !prevModes.includes(m));
      const removed = prevModes.filter((m) => !nextList.includes(m));

      const nextRunOnEdit = nextList.includes('runOnEdit');
      let md = Boolean(prev.markdownOnly);
      let pr = Boolean(prev.promptOnly);

      if (added.includes('permanent')) {
        md = false;
        pr = false;
      } else {
        if (added.includes('display')) md = true;
        if (added.includes('prompt')) pr = true;
        if (removed.includes('display')) md = false;
        if (removed.includes('prompt')) pr = false;
        if (removed.includes('permanent') && !md && !pr) {
          md = true;
        }
      }

      return {
        ...prev,
        markdownOnly: md,
        promptOnly: pr,
        runOnEdit: nextRunOnEdit,
      };
    });
  };

  const showDirtyBar = isDirty || isNew;

  return (
    <>
      <EditorModal
        open={open}
        title={draft.scriptName ? draft.scriptName : isNew ? 'New Regex Rule' : 'Regex Rule'}
        onClose={handleRequestClose}
        widthStorageKey="regex-rule"
        className="bb-rx-editor-modal"
      >
        <div className="bb-rx-modal-surface">
          <div
            className={[
              'bb-rx-editor-sheet',
              !isMobile && optionsCollapsed ? 'has-collapsed-options' : '',
              showDirtyBar ? 'has-dirty-bar' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <header className="bb-rx-editor-sheet__header">
              {isMobile && (
                <Button
                  variant="b2"
                  size="sm"
                  icon="arrowLeft"
                  title="Back"
                  aria-label="Back"
                  onClick={handleRequestClose}
                />
              )}
              <span className="bb-rx-editor-sheet__icon" aria-hidden="true">
                <Icon name="regex" size={18} />
              </span>

              <div className="bb-rx-editor-sheet__head-main">
                <InlineEditableTitle
                  value={draft.scriptName || ''}
                  onChange={(val) => setDraft((prev) => ({ ...prev, scriptName: val }))}
                  placeholder={isNew ? 'New Regex Rule' : 'Untitled Rule'}
                  size="lg"
                  allowEmpty
                  clearable
                  editTooltip="Click to rename this regex rule"
                />
                <div className="bb-rx-editor-sheet__submeta">
                  <span>{scopeLabel}</span>
                  <span>·</span>
                  <span>{formatModeBadge(draft)}</span>
                  {depthBadge && (
                    <>
                      <span>·</span>
                      <Badge size="xs" variant="neutral" mono>
                        {depthBadge}
                      </Badge>
                    </>
                  )}
                  {draft.runOnBackend && (
                    <>
                      <span>·</span>
                      <Badge size="xs" variant="tonal" mono>
                        Backend
                      </Badge>
                    </>
                  )}
                </div>
              </div>

              <div className="bb-rx-editor-sheet__head-actions">
                <Switch
                  bare
                  size="sm"
                  checked={!draft.disabled}
                  onChange={(checked) => setDraft((prev) => ({ ...prev, disabled: !checked }))}
                  inlineLabel="Enabled"
                />
                {!isMobile && (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="sliders"
                    className="bb-rx-editor-sheet__options-toggle"
                    aria-expanded={!optionsCollapsed}
                    aria-controls={optionsId}
                    onClick={() => setOptionsCollapsed((collapsed) => !collapsed)}
                  >
                    {optionsCollapsed ? 'Show Options' : 'Hide Options'}
                  </Button>
                )}
                {!isMobile && (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="close"
                    title="Close editor"
                    aria-label="Close editor"
                    onClick={handleRequestClose}
                  />
                )}
              </div>
            </header>

            <div className="bb-rx-editor-sheet__body">
              <div className="bb-rx-editor-sheet__stage">
                <OverlayScrollArea
                  className="bb-rx-editor-sheet__stage-scroll"
                  viewportClassName="bb-rx-editor-sheet__stage-content"
                  disabled={isMobile}
                  watchValue={`${rawPreview}-${draft.findRegex?.length || 0}-${testInput.length}`}
                >
                  <section className="bb-rx-editor-sheet__field-block">
                    <div className="bb-rx-editor-sheet__field-head">
                      <span className="bb-rx-editor-sheet__field-label">Find Pattern</span>
                      <span className="bb-rx-editor-sheet__field-meta">
                        Supports <code>/pattern/flags</code> or plain regex
                      </span>
                    </div>
                    <RegexPatternInput
                      key={draft.id || 'rx-pattern'}
                      allowExpertToggle
                      value={draft.findRegex || ''}
                      onChange={(nextVal) => setDraft((prev) => ({ ...prev, findRegex: nextVal }))}
                      placeholder="e.g. <status>([\s\S]*?)<\/status>"
                    />
                  </section>

                  <section className="bb-rx-editor-sheet__field-block">
                    <div className="bb-rx-editor-sheet__field-head">
                      <span className="bb-rx-editor-sheet__field-label">Replace With</span>
                      <span className="bb-rx-editor-sheet__field-meta">
                        Supports <code>$1</code>, <code>{'{{match}}'}</code>, <code>{'{{char}}'}</code>,{' '}
                        <code>{'{{user}}'}</code> &amp; HTML
                      </span>
                    </div>
                    <Textarea
                      rows={5}
                      mono
                      spellCheck={false}
                      value={draft.replaceString ?? ''}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, replaceString: e.target.value }))
                      }
                      placeholder="Replacement text or HTML (leave empty to remove matched text)"
                    />
                  </section>

                  <section className="bb-rx-editor-sheet__test-section">
                    <div className="bb-rx-editor-sheet__test-header">
                      <div className="bb-rx-editor-sheet__test-title-row">
                        <Icon name="sparkles" size={15} />
                        <span className="bb-rx-editor-sheet__field-label">Live Test &amp; Preview</span>
                        {Boolean(draft.findRegex?.trim()) && debugResult?.valid && (
                          <Badge
                            counter
                            variant={debugResult.matchCount > 0 ? 'tonal' : 'neutral'}
                            size="sm"
                            mono
                          >
                            {debugResult.depthMatched === false
                              ? `Skipped at depth ${testDepth}`
                              : debugResult.matchCount > 0
                                ? `${debugResult.matchCount} match${debugResult.matchCount === 1 ? '' : 'es'}`
                                : 'No match'}
                          </Badge>
                        )}
                        {backendDebugState.loading ? (
                          <Badge variant="neutral" size="xs" mono>
                            Backend…
                          </Badge>
                        ) : debugResult?.valid && Boolean(draft.findRegex?.trim()) ? (
                          <Badge
                            variant={debugResult.executedOn === 'backend' ? 'tonal' : 'neutral'}
                            size="xs"
                            mono
                          >
                            {debugResult.executedOn === 'backend' ? 'Backend' : 'Browser'}
                            {typeof debugResult.elapsedMs === 'number'
                              ? ` · ${debugResult.elapsedMs}ms`
                              : ''}
                          </Badge>
                        ) : null}
                      </div>

                      <div className="bb-rx-editor-sheet__test-controls">
                        <div className="bb-rx-editor-sheet__depth-test">
                          <span>Test Depth</span>
                          <Input
                            size="sm"
                            type="number"
                            min={0}
                            mono
                            aria-label="Test message depth"
                            value={testDepth}
                            onChange={(e) =>
                              setTestDepth(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                            }
                          />
                        </div>
                        {sampleSeedText && (
                          <Button
                            variant="b2"
                            size="sm"
                            onClick={() => setTestInput(sampleSeedText)}
                          >
                            Use Last Message
                          </Button>
                        )}
                        <Button
                          variant="b2"
                          size="sm"
                          onClick={() => setRawPreview((v) => !v)}
                        >
                          {rawPreview ? 'Reading View' : 'Raw Text'}
                        </Button>
                      </div>
                    </div>

                    {backendDebugState.error && (
                      <div className="bb-rx-hint" role="alert">
                        Backend test error: {backendDebugState.error}
                      </div>
                    )}

                    <div className="bb-rx-editor-sheet__test-grid">
                      <div className="bb-rx-editor-sheet__test-col">
                        <span className="bb-rx-editor-sheet__field-meta">Sample Input</span>
                        <Textarea
                          rows={5}
                          mono
                          spellCheck={false}
                          value={testInput}
                          onChange={(e) => setTestInput(e.target.value)}
                          placeholder="Paste sample message text to test..."
                        />
                      </div>

                      <div className="bb-rx-editor-sheet__test-col">
                        <span className="bb-rx-editor-sheet__field-meta">
                          {rawPreview ? 'Raw Output' : 'Rendered Output'}
                        </span>
                        {rawPreview ? (
                          <OverlayScrollArea
                            viewportAs="pre"
                            viewportClassName="bb-rx-debug-raw-out"
                            variant="compact"
                            watchValue={debugResult?.outputText}
                          >
                            {debugResult?.outputText || '(Empty output)'}
                          </OverlayScrollArea>
                        ) : (
                          <OverlayScrollArea
                            className="bb-rx-editor-sheet__preview-surface"
                            viewportClassName="bb-rx-debug-card-preview"
                            variant="compact"
                            watchValue={debugResult?.outputText}
                          >
                            <MessageDecorator
                              text={debugResult?.outputText || ''}
                              userName={userName}
                              charName={charName}
                              overrideRegexScripts={[]}
                            />
                          </OverlayScrollArea>
                        )}
                      </div>
                    </div>
                  </section>
                </OverlayScrollArea>
              </div>

              <OverlayScrollArea
                className="bb-rx-editor-sheet__sidebar"
                viewportClassName="bb-rx-editor-sheet__sidebar-content"
                disabled={isMobile || optionsCollapsed}
                id={optionsId}
                inert={!isMobile && optionsCollapsed ? true : undefined}
                aria-hidden={!isMobile && optionsCollapsed ? true : undefined}
                watchValue={`${draft.id || ''}:${draft.runOnBackend}:${draft.minDepth ?? ''}:${draft.maxDepth ?? ''}`}
              >
                <SettingsGroup title="Targeting" icon="sliders" spacing="compact">
                  <SettingsCard icon={false} spacing="compact" title="Apply To">
                    <Dropdown
                      multiple
                      minSelected={1}
                      options={APPLY_TO_OPTIONS}
                      value={selectedPlacements}
                      onChange={handleChangeApplyTo}
                      searchable={false}
                      allowStars={false}
                      renderMultipleLabel={(opts) =>
                        opts.length === 1
                          ? opts[0].label
                          : opts.map((o) => o.shortLabel || o.label).join(' + ')
                      }
                    />
                  </SettingsCard>

                  <SettingsCard icon={false} spacing="compact" title="Mode">
                    <Dropdown
                      multiple
                      minSelected={1}
                      options={MODE_OPTIONS}
                      value={selectedModes}
                      onChange={handleChangeModes}
                      searchable={false}
                      allowStars={false}
                      renderMultipleLabel={(opts) =>
                        opts.length === 1
                          ? opts[0].label
                          : opts.map((o) => o.shortLabel || o.label).join(' + ')
                      }
                    />
                  </SettingsCard>
                </SettingsGroup>

                <SettingsGroup title="Depth & Execution" icon="sparkles" spacing="compact">
                  <SettingsCard
                    icon={false}
                    spacing="compact"
                    title="Message Depth"
                    tooltip={
                      <HelpTooltip
                        size={14}
                        ariaLabel="About Message Depth"
                        content="0 is the latest message, 1 is the previous message, and so on. Leave blank for no bound."
                      />
                    }
                  >
                    <div className="bb-rx-editor-sheet__depth-grid">
                      <Input
                        label="Min Depth"
                        size="sm"
                        type="number"
                        min={0}
                        mono
                        value={draft.minDepth ?? ''}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            minDepth:
                              e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                          }))
                        }
                        placeholder="0 (latest)"
                      />
                      <Input
                        label="Max Depth"
                        size="sm"
                        type="number"
                        min={0}
                        mono
                        value={draft.maxDepth ?? ''}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            maxDepth:
                              e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                          }))
                        }
                        placeholder="Unlimited"
                      />
                    </div>
                  </SettingsCard>

                  <SettingsCard
                    icon={false}
                    spacing="compact"
                    title="Run on Backend"
                    tooltip={
                      <HelpTooltip
                        size={14}
                        ariaLabel="About Run on Backend"
                        content="Offloads heavy or mass-wide regex execution (with depth rules) to an isolated server worker thread with timeout protection instead of running in the browser."
                      />
                    }
                    control={
                      <Switch
                        bare
                        size="sm"
                        checked={Boolean(draft.runOnBackend)}
                        onChange={(checked) =>
                          setDraft((prev) => ({ ...prev, runOnBackend: Boolean(checked) }))
                        }
                        aria-label="Run on Backend"
                      />
                    }
                  >
                    <span className="bb-rx-editor-sheet__backend-desc">
                      Offload display &amp; batch matching to the server worker to keep the browser responsive.
                    </span>
                  </SettingsCard>
                </SettingsGroup>

                <SettingsGroup title="Pattern Helpers" icon="regex" spacing="compact">
                  <SettingsCard icon={false} spacing="compact" title="Macros in Pattern">
                    <Dropdown
                      options={SUBSTITUTE_OPTIONS}
                      value={draft.substituteRegex}
                      onChange={(val) =>
                        setDraft((prev) => ({ ...prev, substituteRegex: Number(val) }))
                      }
                      searchable={false}
                      allowStars={false}
                    />
                  </SettingsCard>

                  <SettingsCard icon={false} spacing="compact" title="Trim from Match">
                    <Textarea
                      rows={3}
                      mono
                      value={trimDraftText}
                      onChange={(e) => setTrimDraftText(e.target.value)}
                      placeholder="One substring per line..."
                    />
                  </SettingsCard>
                </SettingsGroup>
              </OverlayScrollArea>
            </div>

            {showDirtyBar && (
              <UnsavedChangesBar
                className="bb-rx-editor-sheet__unsaved-bar"
                label={isNew ? 'Unsaved new regex rule' : 'Unsaved regex rule changes'}
                ariaLabel={isNew ? 'Unsaved new regex rule' : 'Unsaved regex rule changes'}
                saveLabel={isNew ? 'Create Rule' : 'Save Rule'}
                saveDisabled={!isRegexValid}
                onSave={handleSave}
                onDiscard={isNew ? handleRequestClose : handleDiscard}
              />
            )}
          </div>
        </div>
      </EditorModal>

      <UnsavedChangesModal
        open={unsavedPromptOpen}
        subtitle={`Regex Rule · ${scopeLabel}`}
        itemName={
          String(draft.scriptName || '').trim() || (isNew ? 'New Regex Rule' : 'Untitled Rule')
        }
        saveLabel="Save & Close"
        canSave={isRegexValid}
        cannotSaveReason={
          !isRegexValid
            ? 'Fix the regular expression syntax error before saving, or discard changes.'
            : ''
        }
        onCancel={() => setUnsavedPromptOpen(false)}
        onDiscard={() => {
          setUnsavedPromptOpen(false);
          onClose?.();
        }}
        onSave={handleSave}
      />
    </>
  );
}

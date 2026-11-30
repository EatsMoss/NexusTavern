import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { BrandLogo } from '../../atoms/BrandLogo/BrandLogo.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { ModuleNavCard } from '../../molecules/ModuleNavCard/ModuleNavCard.jsx';
import { SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { Modal } from '../Modal/Modal.jsx';
import { StImporterManager } from '../StImporterManager/StImporterManager.jsx';
import './WelcomeModal.css';

export const WELCOME_TOUR_STEPS = Object.freeze([
  Object.freeze({
    id: 'characters',
    stepNumber: 1,
    icon: 'addressCard',
    badgeLabel: 'Step 1 of 4 · Character Library',
    title: 'Your Characters Live Here',
    description:
      'Look here — all your characters and scenarios are stored in this library. You can browse cards, filter by tags, pin favorites, or create new characters anytime.',
    targetSelectors: ['#left-nav-panel', '.bb-compact-main'],
    preferredSide: 'right',
  }),
  Object.freeze({
    id: 'character-info',
    stepNumber: 2,
    icon: 'bookOpen',
    badgeLabel: 'Step 2 of 4 · Character Sheet',
    title: 'Character Information & Lore',
    description:
      'Over here is the character information sheet — inspect their description, personality, alternate greetings (Intros), lorebooks, and per-character bindings.',
    targetSelectors: ['#right-nav-panel', '.bb-compact-main'],
    preferredSide: 'left',
  }),
  Object.freeze({
    id: 'personas',
    stepNumber: 3,
    icon: 'user',
    badgeLabel: 'Step 3 of 4 · Player Personas',
    title: 'Your Player Personas',
    description:
      'Right here are your player personas. Right now you have the default player persona active — click this chip anytime to customize your name, avatar, backstory, or switch personas.',
    targetSelectors: [
      '.bb-persona-picker .bb-persona-chip',
      '.bb-persona-picker',
      '.bb-mobile-topbar__menu-btn',
      '.bb-chat-viewport__composer',
    ],
    preferredSide: 'top',
  }),
  Object.freeze({
    id: 'prompts',
    stepNumber: 4,
    icon: 'sliders',
    badgeLabel: 'Step 4 of 4 · Prompts & Presets',
    title: 'Prompts & AI Presets',
    description:
      "And here are your prompts and completion presets! That covers the essentials — you'll easily figure out the rest as you go.",
    targetSelectors: ['#right-nav-panel', '.bb-compact-main'],
    preferredSide: 'left',
  }),
]);

function queryFirstVisibleElement(selectors = []) {
  if (typeof document === 'undefined') return null;
  for (const sel of selectors) {
    if (!sel) continue;
    const nodes = document.querySelectorAll(sel);
    for (const el of nodes) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 12 && rect.height > 12) {
        return { element: el, rect };
      }
    }
  }
  return null;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function computeCoachmarkLayout(targetRect, preferredSide, vw, vh) {
  const cardWidth = Math.min(380, vw - 24);
  const approxCardHeight = 224;
  const margin = 16;

  if (!targetRect || vw <= 767) {
    return {
      spotlightStyle: targetRect
        ? {
            top: Math.max(4, Math.round(targetRect.top - 4)),
            left: Math.max(4, Math.round(targetRect.left - 4)),
            width: Math.min(vw - 8, Math.round(targetRect.width + 8)),
            height: Math.min(vh - 8, Math.round(targetRect.height + 8)),
          }
        : null,
      cardStyle: {
        left: Math.round((vw - cardWidth) / 2),
        bottom: 16,
        width: cardWidth,
      },
    };
  }

  const pad = 6;
  const spotTop = clamp(Math.round(targetRect.top - pad), 4, vh - 12);
  const spotLeft = clamp(Math.round(targetRect.left - pad), 4, vw - 12);
  const spotWidth = clamp(Math.round(targetRect.width + pad * 2), 24, vw - spotLeft - 4);
  const spotHeight = clamp(Math.round(targetRect.height + pad * 2), 24, vh - spotTop - 4);

  let left = Math.round((vw - cardWidth) / 2);
  let top = Math.round((vh - approxCardHeight) / 2);

  if (preferredSide === 'right') {
    const candidateLeft = spotLeft + spotWidth + margin;
    if (candidateLeft + cardWidth <= vw - 12) {
      left = candidateLeft;
      top = clamp(Math.round(spotTop + 36), 16, vh - approxCardHeight - 16);
    }
  } else if (preferredSide === 'left') {
    const candidateLeft = spotLeft - cardWidth - margin;
    if (candidateLeft >= 12) {
      left = candidateLeft;
      top = clamp(Math.round(spotTop + 36), 16, vh - approxCardHeight - 16);
    }
  } else if (preferredSide === 'top') {
    left = clamp(
      Math.round(spotLeft + spotWidth / 2 - cardWidth / 2),
      16,
      vw - cardWidth - 16,
    );
    const candidateTop = spotTop - approxCardHeight - margin;
    top =
      candidateTop >= 16
        ? candidateTop
        : clamp(spotTop + spotHeight + margin, 16, vh - approxCardHeight - 16);
  }

  return {
    spotlightStyle: {
      top: spotTop,
      left: spotLeft,
      width: spotWidth,
      height: spotHeight,
    },
    cardStyle: {
      top,
      left,
      width: cardWidth,
    },
  };
}

function WelcomeTourSpotlightPortal({
  activeTourStep,
  tourIdx,
  layout,
  onSkipToFinish,
  onBackToIntro,
  onSetTourIdx,
}) {
  const isLastTourStep = tourIdx >= WELCOME_TOUR_STEPS.length - 1;
  return createPortal(
    <div
      className="bb-welcome-tour-layer"
      role="dialog"
      aria-modal="true"
      aria-label={activeTourStep.title}
    >
      {layout.spotlightStyle ? (
        <div
          className="bb-welcome-tour__spotlight"
          style={layout.spotlightStyle}
          aria-hidden="true"
        />
      ) : (
        <div className="bb-welcome-tour__backdrop" aria-hidden="true" />
      )}

      <div className="bb-welcome-tour__card" style={layout.cardStyle || undefined}>
        <div className="bb-welcome-tour__card-top">
          <Badge variant="tonal" size="sm" icon={activeTourStep.icon}>
            {activeTourStep.badgeLabel}
          </Badge>
          <div className="bb-welcome-tour__dots" aria-hidden="true">
            {WELCOME_TOUR_STEPS.map((s, idx) => (
              <span
                key={s.id}
                className={`bb-welcome-tour__dot ${
                  idx === tourIdx ? 'is-active' : idx < tourIdx ? 'is-done' : ''
                }`.trim()}
              />
            ))}
          </div>
        </div>

        <div className="bb-welcome-tour__title">{activeTourStep.title}</div>
        <p className="bb-welcome-tour__desc">{activeTourStep.description}</p>

        <div className="bb-welcome-tour__footer">
          <Button variant="b2" size="sm" onClick={onSkipToFinish}>
            Skip Tour
          </Button>

          <div className="bb-welcome-tour__nav-btns">
            {tourIdx > 0 ? (
              <Button
                variant="b1"
                emphasis="outlined"
                size="sm"
                pill
                icon="arrowLeft"
                onClick={() => onSetTourIdx((i) => Math.max(0, i - 1))}
              >
                Back
              </Button>
            ) : (
              <Button
                variant="b1"
                emphasis="outlined"
                size="sm"
                pill
                icon="arrowLeft"
                onClick={onBackToIntro}
              >
                Intro
              </Button>
            )}

            <Button
              variant="b1"
              emphasis="filled"
              size="sm"
              pill
              icon={isLastTourStep ? 'check' : undefined}
              onClick={() => {
                if (isLastTourStep) {
                  onSkipToFinish();
                } else {
                  onSetTourIdx((i) => i + 1);
                }
              }}
            >
              {isLastTourStep ? 'Finish Tour' : 'Next'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * WelcomeModal — Pure M3 Solid Sheet onboarding dialog & interactive 4-step
 * workspace spotlight tour shown on a clean NexusTavern launch (or when only
 * the default `Nexus High` / `Nexus Assistant` starter cards are present).
 */
export function WelcomeModal({
  open = false,
  onClose,
  onStartEmpty,
  onCreatePersona,
  onFocusTourStep,
  importer = null,
}) {
  const [stage, setStage] = useState('intro');
  const [tourIdx, setTourIdx] = useState(0);
  const [layout, setLayout] = useState({ spotlightStyle: null, cardStyle: null });

  useEffect(() => {
    if (!open) {
      setStage('intro');
      setTourIdx(0);
    }
  }, [open]);

  const activeTourStep =
    stage === 'tour' ? WELCOME_TOUR_STEPS[tourIdx] || WELCOME_TOUR_STEPS[0] : null;

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined' || !activeTourStep) return;
    const hit = queryFirstVisibleElement(activeTourStep.targetSelectors);
    setLayout(
      computeCoachmarkLayout(
        hit?.rect || null,
        activeTourStep.preferredSide,
        window.innerWidth,
        window.innerHeight,
      ),
    );
  }, [activeTourStep]);

  useEffect(() => {
    if (!open || stage !== 'tour' || !activeTourStep) return undefined;
    onFocusTourStep?.(activeTourStep.id);

    const raf1 = requestAnimationFrame(measureTarget);
    const timer1 = setTimeout(measureTarget, 90);
    const timer2 = setTimeout(measureTarget, 240);

    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      cancelAnimationFrame(raf1);
      clearTimeout(timer1);
      clearTimeout(timer2);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [open, stage, activeTourStep, onFocusTourStep, measureTarget]);

  useEffect(() => {
    if (!open || stage !== 'tour') return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onFocusTourStep?.('finish');
        setStage('finish');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (tourIdx < WELCOME_TOUR_STEPS.length - 1) setTourIdx((i) => i + 1);
        else {
          onFocusTourStep?.('finish');
          setStage('finish');
        }
      } else if (e.key === 'ArrowLeft' && tourIdx > 0) {
        e.preventDefault();
        setTourIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, stage, tourIdx, onFocusTourStep]);

  const isImporting = Boolean(importer?.job?.running);
  const importCompleted = Boolean(
    importer?.lastReport &&
      !importer.lastReport.canceled &&
      Number(importer.lastReport.totals?.imported) > 0,
  );

  const handleStartTour = () => {
    setTourIdx(0);
    setStage('tour');
  };

  const handleSkipToFinish = () => {
    onFocusTourStep?.('finish');
    setStage('finish');
  };

  const handleOpenImportStep = () => {
    importer?.handleSetAllCategories?.(true);
    setStage('import');
  };

  const handleDismiss = () => {
    if (isImporting) return;
    if (onStartEmpty) onStartEmpty();
    else onClose?.();
  };

  if (!open) return null;

  if (stage === 'tour' && activeTourStep && typeof document !== 'undefined') {
    return (
      <WelcomeTourSpotlightPortal
        activeTourStep={activeTourStep}
        tourIdx={tourIdx}
        layout={layout}
        onSkipToFinish={handleSkipToFinish}
        onBackToIntro={() => setStage('intro')}
        onSetTourIdx={setTourIdx}
      />
    );
  }

  const modalTitle =
    stage === 'import'
      ? 'Import from SillyTavern'
      : stage === 'finish'
        ? 'Ready to Begin!'
        : 'Welcome to NexusTavern';

  const modalSubtitle =
    stage === 'import'
      ? 'Select your SillyTavern folder to migrate backgrounds, characters, personas, regex & chats'
      : stage === 'finish'
        ? 'Migrate your existing SillyTavern library or start fresh with the default cards'
        : 'Freely create, customize, and chat with AI characters';

  return (
    <Modal
      open={open}
      onClose={handleDismiss}
      title={modalTitle}
      subtitle={modalSubtitle}
      icon={stage === 'import' ? 'fileImport' : 'sparkles'}
      width={stage === 'import' ? 580 : 520}
      scrollWatchValue={stage}
      footer={
        stage === 'import' ? (
          <div className="bb-welcome-modal__footer-row">
            <Button
              variant="b1"
              emphasis="outlined"
              size="sm"
              pill
              icon="arrowLeft"
              disabled={isImporting}
              onClick={() => setStage('finish')}
            >
              Back
            </Button>
            <Button
              variant="b1"
              emphasis={importCompleted ? 'filled' : 'tonal'}
              size="sm"
              pill
              icon={importCompleted ? 'check' : undefined}
              disabled={isImporting}
              onClick={handleDismiss}
            >
              {importCompleted ? 'Finish Setup' : 'Close'}
            </Button>
          </div>
        ) : stage === 'finish' ? (
          <div className="bb-welcome-modal__footer-row">
            <Button
              variant="b2"
              size="sm"
              icon="arrowLeft"
              onClick={() => {
                setTourIdx(WELCOME_TOUR_STEPS.length - 1);
                setStage('tour');
              }}
            >
              Replay Tour
            </Button>
            <div className="bb-welcome-modal__footer-actions">
              <Button variant="b1" emphasis="outlined" size="sm" pill onClick={handleDismiss}>
                Start Fresh
              </Button>
              <Button
                variant="b1"
                emphasis="filled"
                size="sm"
                pill
                icon="fileImport"
                onClick={handleOpenImportStep}
              >
                Import from SillyTavern
              </Button>
            </div>
          </div>
        ) : (
          <div className="bb-welcome-modal__footer-row">
            <Button variant="b2" size="sm" onClick={handleSkipToFinish}>
              Skip Tour
            </Button>
            <div className="bb-welcome-modal__footer-actions">
              <Button variant="b1" emphasis="outlined" size="sm" pill onClick={handleDismiss}>
                Start Fresh
              </Button>
              <Button
                variant="b1"
                emphasis="filled"
                size="sm"
                pill
                icon="sparkles"
                onClick={handleStartTour}
              >
                Take Quick Tour
              </Button>
            </div>
          </div>
        )
      }
    >
      {stage === 'intro' ? (
        <div className="bb-welcome-modal">
          <div className="bb-welcome-modal__hero">
            <BrandLogo size={46} badge />
            <div className="bb-welcome-modal__hero-copy">
              <div className="bb-welcome-modal__hero-title">Welcome to NexusTavern!</div>
              <p className="bb-welcome-modal__hero-sub">
                In this app you can freely create and chat with characters. Would you like to take a
                quick 4-step tour around the workspace?
              </p>
            </div>
          </div>

          <div className="bb-welcome-modal__tour-preview">
            {WELCOME_TOUR_STEPS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="bb-welcome-modal__step-pill"
                onClick={() => {
                  setTourIdx(item.stepNumber - 1);
                  setStage('tour');
                }}
              >
                <span className="bb-welcome-modal__step-num">{item.stepNumber}</span>
                <Icon name={item.icon} size={14} />
                <span className="bb-welcome-modal__step-label">{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      ) : stage === 'finish' ? (
        <div className="bb-welcome-modal">
          <div className="bb-welcome-modal__hero">
            <BrandLogo size={42} badge />
            <div className="bb-welcome-modal__hero-copy">
              <div className="bb-welcome-modal__hero-title">You&apos;re All Set!</div>
              <p className="bb-welcome-modal__hero-sub">
                Would you like to transfer your existing data from SillyTavern or start fresh with
                the starter cards (<strong>Nexus High</strong> &amp;{' '}
                <strong>Nexus Assistant</strong>)?
              </p>
            </div>
          </div>

          <SettingsGroup title="Choose How to Start">
            <ModuleNavCard
              icon="fileImport"
              title="Transfer Data from SillyTavern"
              subtitle="Import your characters, tags, groups, personas, chat histories, backgrounds & global regex in one pass"
              badge="Migrate ST"
              badgeTone="active"
              onClick={handleOpenImportStep}
            />
            <ModuleNavCard
              icon="sparkles"
              title="Start Fresh"
              subtitle="Jump right into your workspace with the default player persona and starter characters"
              badge="Clean Start"
              onClick={handleDismiss}
            />
            {onCreatePersona && (
              <ModuleNavCard
                icon="user"
                title="Customize Player Persona"
                subtitle="Open the persona editor to set your player name, portrait, and roleplay description"
                onClick={() => onCreatePersona()}
              />
            )}
          </SettingsGroup>
        </div>
      ) : (
        <div className="bb-welcome-modal__importer-wrap">
          {importer ? (
            <StImporterManager
              collapsible={false}
              defaultOpen
              isLocalHost={importer.isLocalHost}
              canBrowseNative={importer.canBrowseNative}
              rootPath={importer.rootPath}
              onChangeRootPath={importer.handleChangeRootPath}
              onBrowseDirectory={importer.handleBrowseDirectory}
              onScanDirectory={() =>
                importer.handleScanDirectory(importer.rootPath, importer.selectedProfile)
              }
              onClearSavedState={importer.handleClearSavedState}
              browsing={importer.browsing}
              scanning={importer.scanning}
              scanSummary={importer.scanSummary}
              scanError={importer.scanError}
              selectedProfile={importer.selectedProfile}
              onSelectProfile={importer.handleSelectProfile}
              categories={importer.categories}
              onToggleCategory={importer.handleToggleCategory}
              onSetAllCategories={importer.handleSetAllCategories}
              conflictMode={importer.conflictMode}
              onChangeConflictMode={importer.setConflictMode}
              job={importer.job}
              lastReport={importer.lastReport}
              onStartImport={importer.handleStartImport}
              onCancelImport={importer.handleCancelImport}
              onDismissReport={importer.handleDismissReport}
            />
          ) : (
            <div className="bb-caption-text">SillyTavern Importer is initializing...</div>
          )}
        </div>
      )}
    </Modal>
  );
}
